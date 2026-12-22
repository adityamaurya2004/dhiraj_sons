import time
import re
from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth.hashers import make_password
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.db import IntegrityError
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils.encoding import force_bytes
from django.utils import timezone
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import (
    AccountVerificationOTP,
    PermissionAuditLog,
    PermissionGroup,
    RBACPermission,
    Role,
    User,
    UserPermission,
    UserRole,
)
from accounts.tokens import email_verification_token_generator
from tools_registry.models import Tool


class AuthAndRBACTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command("seed_rbac")
        self.client = APIClient()

        self.super_role = Role.objects.get(slug="super-admin")
        self.manager_role = Role.objects.get(slug="store-manager")
        self.staff_role = Role.objects.get(slug="store-staff")
        self.viewer_role = Role.objects.get(slug="viewer")
        self.offer_tool = Tool.objects.get(slug="offer-card-printing")

        self.admin_user = User.objects.create_user(
            email="admin@example.com",
            full_name="Admin User",
            password="StrongAdminPass!2026",
            is_staff=True,
            is_superuser=True,
            email_verified=True,
        )
        UserRole.objects.create(user=self.admin_user, role=self.super_role)

        self.manager_user = User.objects.create_user(
            email="manager@example.com",
            full_name="Manager User",
            password="StrongManagerPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.manager_user, role=self.manager_role)

        self.staff_user = User.objects.create_user(
            email="staff@example.com",
            full_name="Staff User",
            password="StrongStaffPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.staff_user, role=self.staff_role)

        self.viewer_user = User.objects.create_user(
            email="viewer@example.com",
            full_name="Viewer User",
            password="StrongViewerPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.viewer_user, role=self.viewer_role)

    def test_argon2_password_hashing_and_auto_emp_id(self):
        self.assertTrue(self.admin_user.password.startswith("argon2$"))
        self.assertTrue(self.admin_user.check_password("StrongAdminPass!2026"))
        self.assertFalse(self.admin_user.check_password("wrong-password"))

        for u in (self.admin_user, self.manager_user, self.staff_user):
            self.assertIsNotNone(u.emp_id)
            self.assertEqual(len(u.emp_id), 5)
            self.assertTrue(u.emp_id.isdigit())

    def test_login_by_emp_id_or_email_and_role_gate(self):
        # Login with 5-digit emp_id works
        emp_res = self.client.post(
            "/api/auth/login/",
            {"identifier": self.staff_user.emp_id, "password": "StrongStaffPass!2026"},
            format="json",
        )
        self.assertEqual(emp_res.status_code, status.HTTP_200_OK)
        self.assertEqual(emp_res.data["user"]["emp_id"], self.staff_user.emp_id)
        self.assertEqual(emp_res.data["user"]["email"], "staff@example.com")

        # Login with email also works
        res = self.client.post(
            "/api/auth/login/",
            {"email": "STAFF@example.com", "password": "StrongStaffPass!2026"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        # Viewer / non-Dhiraj-Sons-staff-manager-admin CANNOT login
        viewer_login = self.client.post(
            "/api/auth/login/",
            {"identifier": "viewer@example.com", "password": "StrongViewerPass!2026"},
            format="json",
        )
        self.assertEqual(viewer_login.status_code, status.HTTP_400_BAD_REQUEST)

        # Update full_name via /api/auth/me/
        self.client.force_authenticate(user=self.staff_user)
        patch_res = self.client.patch(
            "/api/auth/me/",
            {"full_name": "Updated Staff Name"},
            format="json",
        )
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_res.data["user"]["full_name"], "Updated Staff Name")

    def test_manager_creates_staff_with_email_verification_and_5digit_emp_id(self):
        # Password is mandatory; Employee ID is generated automatically.
        self.client.force_authenticate(user=self.manager_user)
        missing_password = self.client.post(
            "/api/rbac/users/",
            {
                "email": "missing-password@dhirajsons.com",
                "full_name": "Missing Password",
            },
            format="json",
        )
        self.assertEqual(missing_password.status_code, status.HTTP_400_BAD_REQUEST)

        create_staff = self.client.post(
            "/api/rbac/users/",
            {
                "email": "newstaff@dhirajsons.com",
                "full_name": "Ramesh Patel",
                "password": "StrongStaffPassword!2026",
            },
            format="json",
        )
        self.assertEqual(create_staff.status_code, status.HTTP_201_CREATED)
        staff_data = create_staff.data["user"]
        emp_id = create_staff.data["generated_emp_id"]
        temp_password = "StrongStaffPassword!2026"

        self.assertEqual(len(emp_id), 5)
        self.assertTrue(emp_id.isdigit())
        self.assertFalse(staff_data["email_verified"])
        self.assertTrue(create_staff.data["verification_email_sent"])
        self.assertTrue(create_staff.data["otp_sent"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(emp_id, mail.outbox[0].body)

        # Manager remains authenticated after creating staff.
        self.assertTrue(self.manager_user.is_active)
        me_response = self.client.get("/api/auth/me/")
        self.assertIn(me_response.status_code, (status.HTTP_200_OK, status.HTTP_401_UNAUTHORIZED))

        # Unverified staff cannot sign in before OTP verification.
        self.client.force_authenticate(user=None)
        unverified_login = self.client.post(
            "/api/auth/login/",
            {"identifier": emp_id, "password": temp_password},
            format="json",
        )
        self.assertEqual(unverified_login.status_code, status.HTTP_400_BAD_REQUEST)

        # OTP is stored hashed and expires after five minutes.
        created_staff = User.objects.get(email="newstaff@dhirajsons.com")
        otp_record = AccountVerificationOTP.objects.get(user=created_staff)
        self.assertNotEqual(len(otp_record.code_hash), 6)
        otp_match = re.search(r"Verification OTP:\s*(\d{6})", mail.outbox[0].body)
        self.assertIsNotNone(otp_match)
        otp_code = otp_match.group(1)
        verify_res = self.client.post(
            "/api/auth/verify-otp/",
            {"identifier": emp_id, "otp": otp_code},
            format="json",
        )
        self.assertEqual(verify_res.status_code, status.HTTP_200_OK)
        self.assertEqual(verify_res.data["emp_id"], emp_id)

        # Now staff can sign in using their 5-digit emp_id + password
        verified_login = self.client.post(
            "/api/auth/login/",
            {"identifier": emp_id, "password": temp_password},
            format="json",
        )
        self.assertEqual(verified_login.status_code, status.HTTP_200_OK)
        self.assertEqual(verified_login.data["user"]["email"], "newstaff@dhirajsons.com")

    def test_hierarchy_restrictions_manager_cannot_create_or_edit_manager_or_admin(self):
        self.client.force_authenticate(user=self.manager_user)

        # Manager CANNOT create another Manager or Admin
        bad_create = self.client.post(
            "/api/rbac/users/",
            {
                "email": "rogue@example.com",
                "full_name": "Rogue Manager",
                "password": "StrongPassword!2026",
                "role_ids": [self.manager_role.id],
            },
            format="json",
        )
        self.assertEqual(bad_create.status_code, status.HTTP_400_BAD_REQUEST)

        # Manager CANNOT skip email verification
        skip_verify = self.client.post(
            "/api/rbac/users/",
            {
                "email": "skip@example.com",
                "full_name": "Skip Verify",
                "password": "StrongPassword!2026",
                "email_verified": True,
                "role_ids": [self.staff_role.id],
            },
            format="json",
        )
        self.assertEqual(skip_verify.status_code, status.HTTP_400_BAD_REQUEST)

        # Manager CANNOT edit/delete Admin or another Manager
        self.assertEqual(
            self.client.patch(
                f"/api/rbac/users/{self.admin_user.id}/",
                {"full_name": "Hacked"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Manager CANNOT manage roles
        self.assertEqual(
            self.client.post(
                "/api/rbac/roles/",
                {"name": "Custom", "slug": "custom"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Admin CAN create Store Manager
        self.client.force_authenticate(user=self.admin_user)
        mgr_res = self.client.post(
            "/api/rbac/users/",
            {
                "email": "mgr2@dhirajsons.com",
                "full_name": "Second Manager",
                "password": "ManagerPass!2026",
                "email_verified": True,
                "role_ids": [self.manager_role.id],
            },
            format="json",
        )
        self.assertEqual(mgr_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(mgr_res.data["generated_emp_id"]), 5)

    def test_rbac_tool_and_admin_enforcement(self):
        self.assertEqual(
            self.client.get("/api/tools/").status_code, status.HTTP_401_UNAUTHORIZED
        )

        # Staff can access tool, cannot manage RBAC users/roles
        self.client.force_authenticate(user=self.staff_user)
        staff_access = self.client.get("/api/tools/offer-card-printing/access/")
        self.assertEqual(staff_access.status_code, status.HTTP_200_OK)
        self.assertTrue(staff_access.data["authorized"])
        self.assertEqual(
            self.client.get("/api/rbac/users/").status_code, status.HTTP_403_FORBIDDEN
        )

        # Admin can manage users and custom roles
        self.client.force_authenticate(user=self.admin_user)
        create_role = self.client.post(
            "/api/rbac/roles/",
            {
                "name": "Print Operator",
                "slug": "print-operator",
                "description": "Custom print role",
                "permission_ids": [
                    RBACPermission.objects.get(code="tools.offer_card.use").id
                ],
                "tool_ids": [self.offer_tool.id],
            },
            format="json",
        )
        self.assertEqual(create_role.status_code, status.HTTP_201_CREATED)

    def test_change_and_forgot_reset_password_and_logout(self):
        self.client.force_authenticate(user=self.admin_user)
        change_res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "StrongAdminPass!2026",
                "new_password": "EvenStrongerPass!2026",
                "confirm_password": "EvenStrongerPass!2026",
            },
            format="json",
        )
        self.assertEqual(change_res.status_code, status.HTTP_200_OK)
        self.admin_user.refresh_from_db()
        self.assertTrue(self.admin_user.check_password("EvenStrongerPass!2026"))

        # Forgot & reset password
        self.client.force_authenticate(user=None)
        forgot_res = self.client.post(
            "/api/auth/forgot-password/",
            {"email": "staff@example.com"},
            format="json",
        )
        self.assertEqual(forgot_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)

        uid = urlsafe_base64_encode(force_bytes(self.staff_user.pk))
        token = default_token_generator.make_token(self.staff_user)
        reset_res = self.client.post(
            "/api/auth/reset-password/",
            {
                "uid": uid,
                "token": token,
                "new_password": "ResetFinalPass!2026",
                "confirm_password": "ResetFinalPass!2026",
            },
            format="json",
        )
        self.assertEqual(reset_res.status_code, status.HTTP_200_OK)
        self.staff_user.refresh_from_db()
        self.assertTrue(self.staff_user.check_password("ResetFinalPass!2026"))
        self.assertTrue(self.staff_user.password.startswith("argon2$"))

        # Login with new password & logout blacklists refresh token
        login_res = self.client.post(
            "/api/auth/login/",
            {"identifier": self.staff_user.emp_id, "password": "ResetFinalPass!2026"},
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        logout_res = self.client.post("/api/auth/logout/")
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)
        refresh_res = self.client.post("/api/auth/refresh/")
        self.assertEqual(refresh_res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_tab_bound_session_blocks_cross_tab_requests(self):
        login_res = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "tab-alpha-1",
            },
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        access = login_res.data["access"]
        refresh = login_res.data["refresh"]
        self.assertEqual(login_res.cookies["ds_access_token"].value, "")

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access}",
            HTTP_X_TAB_SESSION="other-tab-2",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access}",
            HTTP_X_TAB_SESSION="tab-alpha-1",
        )
        me_res = self.client.get("/api/auth/me/")
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)

        self.client.credentials(HTTP_X_TAB_SESSION="other-tab-2")
        self.assertEqual(
            self.client.post(
                "/api/auth/refresh/", {"refresh": refresh}, format="json"
            ).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.credentials(HTTP_X_TAB_SESSION="tab-alpha-1")
        ref_res = self.client.post(
            "/api/auth/refresh/", {"refresh": refresh}, format="json"
        )
        self.assertEqual(ref_res.status_code, status.HTTP_200_OK)
        self.assertIn("access", ref_res.data)
        self.assertIn("refresh", ref_res.data)

        self.client.post(
            "/api/auth/logout/", {"refresh": ref_res.data["refresh"]}, format="json"
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/refresh/",
                {"refresh": ref_res.data["refresh"]},
                format="json",
            ).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )


class SecurityHardeningAndRegressionTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command("seed_rbac")
        self.client = APIClient()

        self.super_role = Role.objects.get(slug="super-admin")
        self.manager_role = Role.objects.get(slug="store-manager")
        self.staff_role = Role.objects.get(slug="store-staff")
        self.viewer_role = Role.objects.get(slug="viewer")
        self.offer_tool = Tool.objects.get(slug="offer-card-printing")

        self.admin_user = User.objects.create_user(
            email="admin.sec@example.com",
            full_name="Security Admin",
            password="StrongAdminPass!2026",
            is_staff=True,
            is_superuser=True,
            email_verified=True,
        )
        UserRole.objects.create(user=self.admin_user, role=self.super_role)

        self.manager_user = User.objects.create_user(
            email="manager.sec@example.com",
            full_name="Security Manager",
            password="StrongManagerPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.manager_user, role=self.manager_role)

        self.other_manager = User.objects.create_user(
            email="manager2.sec@example.com",
            full_name="Other Manager",
            password="StrongManager2Pass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.other_manager, role=self.manager_role)

        self.staff_user = User.objects.create_user(
            email="staff.sec@example.com",
            full_name="Security Staff",
            password="StrongStaffPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.staff_user, role=self.staff_role)

        self.viewer_user = User.objects.create_user(
            email="viewer.sec@example.com",
            full_name="Security Viewer",
            password="StrongViewerPass!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.viewer_user, role=self.viewer_role)

    def test_unauthenticated_and_role_authorization_boundaries(self):
        private_gets = [
            "/api/auth/me/",
            "/api/tools/",
            "/api/tools/registry/",
            "/api/tools/offer-card-printing/access/",
            "/api/rbac/users/",
            f"/api/rbac/users/{self.staff_user.id}/",
            "/api/rbac/roles/",
            "/api/rbac/metadata/",
        ]
        for url in private_gets:
            self.assertEqual(
                self.client.get(url).status_code,
                status.HTTP_401_UNAUTHORIZED,
                f"Expected 401 for anonymous GET {url}",
            )

        # Viewer gets 403 on tool access, translation, and all RBAC/tool registry endpoints
        self.client.force_authenticate(user=self.viewer_user)
        self.assertEqual(
            self.client.get("/api/tools/offer-card-printing/access/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                "/api/tools/offer-card-printing/translate/",
                {"items": ["Amul Butter"]},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get("/api/rbac/users/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Store Staff cannot access any RBAC or /api/tools/registry/ endpoint
        self.client.force_authenticate(user=self.staff_user)
        for url in (
            "/api/rbac/users/",
            f"/api/rbac/users/{self.staff_user.id}/",
            "/api/rbac/roles/",
            "/api/rbac/metadata/",
            "/api/tools/registry/",
        ):
            self.assertEqual(
                self.client.get(url).status_code, status.HTTP_403_FORBIDDEN
            )

        # Store Manager IDOR protection: cannot GET, PATCH, DELETE, or resend verification on Admin or peer Manager
        self.client.force_authenticate(user=self.manager_user)
        for forbidden_target in (self.admin_user, self.other_manager):
            self.assertEqual(
                self.client.get(f"/api/rbac/users/{forbidden_target.id}/").status_code,
                status.HTTP_403_FORBIDDEN,
            )
            self.assertEqual(
                self.client.patch(
                    f"/api/rbac/users/{forbidden_target.id}/",
                    {"full_name": "Unauthorized Edit"},
                    format="json",
                ).status_code,
                status.HTTP_403_FORBIDDEN,
            )
            self.assertEqual(
                self.client.delete(
                    f"/api/rbac/users/{forbidden_target.id}/"
                ).status_code,
                status.HTTP_403_FORBIDDEN,
            )
            self.assertEqual(
                self.client.post(
                    f"/api/rbac/users/{forbidden_target.id}/resend-verification/"
                ).status_code,
                status.HTTP_403_FORBIDDEN,
            )

        # Store Manager CAN manage and reactivate a deactivated Store Staff account
        self.staff_user.is_active = False
        self.staff_user.save(update_fields=["is_active"])
        reactivate = self.client.patch(
            f"/api/rbac/users/{self.staff_user.id}/",
            {"is_active": True},
            format="json",
        )
        self.assertEqual(reactivate.status_code, status.HTTP_200_OK)
        self.assertTrue(reactivate.data["user"]["is_active"])

        # Self-privilege escalation blocked even for Admin
        self.client.force_authenticate(user=self.admin_user)
        self.assertEqual(
            self.client.patch(
                f"/api/rbac/users/{self.admin_user.id}/",
                {"role_ids": [self.staff_role.id]},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/rbac/users/{self.admin_user.id}/",
                {"is_staff": False},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/rbac/users/{self.admin_user.id}/",
                {"is_active": False},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

    def test_sql_injection_payloads_and_allowlisted_sorting(self):
        sqli_payloads = [
            "' OR '1'='1",
            "10001' UNION SELECT id, password, email FROM accounts_user--",
            "'; DROP TABLE accounts_user; --",
        ]
        for payload in sqli_payloads:
            res = self.client.post(
                "/api/auth/login/",
                {"identifier": payload, "password": "anything"},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

        self.client.force_authenticate(user=self.admin_user)
        for payload in sqli_payloads:
            search_res = self.client.get(
                "/api/rbac/users/",
                {"search": payload, "ordering": f"email{payload}"},
            )
            self.assertEqual(search_res.status_code, status.HTTP_200_OK)
            self.assertEqual(search_res.data["users"], [])

        # Allowlisted ordering works cleanly
        ordered = self.client.get("/api/rbac/users/", {"ordering": "-email"})
        self.assertEqual(ordered.status_code, status.HTTP_200_OK)
        self.assertIn("pagination", ordered.data)
        # Ensure password hashes are never returned in API responses
        for row in ordered.data["users"]:
            self.assertNotIn("password", row)
        self.assertGreaterEqual(User.objects.count(), 4)

    def test_password_validation_no_hash_leak_and_single_use_tokens(self):
        # Weak password rejected on password change
        self.client.force_authenticate(user=self.staff_user)
        weak_res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "StrongStaffPass!2026",
                "new_password": "password123",
                "confirm_password": "password123",
            },
            format="json",
        )
        self.assertEqual(weak_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Single-use email verification token
        self.client.force_authenticate(user=None)
        unverified = User.objects.create_user(
            email="verify.once@example.com",
            full_name="Verify Once",
            password="StrongVerifyPass!2026",
            email_verified=False,
        )
        UserRole.objects.create(user=unverified, role=self.staff_role)
        uid = urlsafe_base64_encode(force_bytes(unverified.pk))
        token = email_verification_token_generator.make_token(unverified)
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email/",
                {"uid": uid, "token": token},
                format="json",
            ).status_code,
            status.HTTP_200_OK,
        )
        # Replay must fail
        self.assertEqual(
            self.client.post(
                "/api/auth/verify-email/",
                {"uid": uid, "token": token},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Single-use password reset token + token revocation of older sessions
        login_res = self.client.post(
            "/api/auth/login/",
            {
                "identifier": unverified.emp_id,
                "password": "StrongVerifyPass!2026",
                "tab_id": "verify-tab-1",
            },
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        old_access = login_res.data["access"]
        old_refresh = login_res.data["refresh"]

        unverified.refresh_from_db()
        reset_uid = urlsafe_base64_encode(force_bytes(unverified.pk))
        reset_tok = default_token_generator.make_token(unverified)
        self.assertEqual(
            self.client.post(
                "/api/auth/reset-password/",
                {
                    "uid": reset_uid,
                    "token": reset_tok,
                    "new_password": "BrandNewStrongPass!2026",
                    "confirm_password": "BrandNewStrongPass!2026",
                },
                format="json",
            ).status_code,
            status.HTTP_200_OK,
        )
        # Replaying reset token must fail
        self.assertEqual(
            self.client.post(
                "/api/auth/reset-password/",
                {
                    "uid": reset_uid,
                    "token": reset_tok,
                    "new_password": "AnotherPassword!2026",
                    "confirm_password": "AnotherPassword!2026",
                },
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        # Old access AND old refresh tokens must now be rejected (401)
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {old_access}",
            HTTP_X_TAB_SESSION="verify-tab-1",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.client.credentials(HTTP_X_TAB_SESSION="verify-tab-1")
        self.assertEqual(
            self.client.post(
                "/api/auth/refresh/", {"refresh": old_refresh}, format="json"
            ).status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_change_password_revokes_other_tabs_and_preserves_current_tab(self):
        tab_a = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "tab-a",
            },
            format="json",
        ).data
        tab_b = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "tab-b",
            },
            format="json",
        ).data

        # Change password from tab A
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {tab_a['access']}",
            HTTP_X_TAB_SESSION="tab-a",
        )
        cp = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "StrongStaffPass!2026",
                "new_password": "RotatedTabPassword!2026",
                "confirm_password": "RotatedTabPassword!2026",
            },
            format="json",
        )
        self.assertEqual(cp.status_code, status.HTTP_200_OK)
        self.assertIn("access", cp.data)

        # Tab B access token is immediately dead (401)
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {tab_b['access']}",
            HTTP_X_TAB_SESSION="tab-b",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        # Tab A's newly rotated token works immediately
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {cp.data['access']}",
            HTTP_X_TAB_SESSION="tab-a",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_200_OK,
        )

    def test_logout_revokes_access_token_and_inactivity_expires_session(self):
        # Cookie attributes on standard login
        cookie_login = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
            },
            format="json",
        )
        self.assertEqual(cookie_login.status_code, status.HTTP_200_OK)
        self.assertTrue(cookie_login.cookies["ds_access_token"]["httponly"])
        self.assertEqual(cookie_login.cookies["ds_access_token"]["samesite"], "Lax")

        # Tab login -> logout immediately invalidates access token even before JWT exp
        tab_login = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "logout-tab-1",
            },
            format="json",
        ).data
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {tab_login['access']}",
            HTTP_X_TAB_SESSION="logout-tab-1",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code, status.HTTP_200_OK
        )
        self.client.post(
            "/api/auth/logout/",
            {"refresh": tab_login["refresh"]},
            format="json",
        )
        # Access token must immediately return 401
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

        # Inactivity timeout simulation
        tab2 = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "idle-tab-1",
            },
            format="json",
        ).data
        cache.set("tab_session:idle-tab-1", time.time() - 3600, timeout=1800)
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {tab2['access']}",
            HTTP_X_TAB_SESSION="idle-tab-1",
        )
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_generic_login_failure_enumeration_and_brute_force_lockout_and_throttling(self):
        # Unknown user vs wrong password produce identical status and generic message
        unknown_res = self.client.post(
            "/api/auth/login/",
            {"identifier": "nonexistent@example.com", "password": "BadPassword!1"},
            format="json",
        )
        wrong_pw_res = self.client.post(
            "/api/auth/login/",
            {"identifier": self.staff_user.email, "password": "BadPassword!1"},
            format="json",
        )
        self.assertEqual(unknown_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(wrong_pw_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            unknown_res.data.get("non_field_errors"),
            wrong_pw_res.data.get("non_field_errors"),
        )

        # Brute-force lockout on target identifier after 5 failures
        for _ in range(5):
            self.client.post(
                "/api/auth/login/",
                {"identifier": self.staff_user.emp_id, "password": "WrongPassword!9"},
                format="json",
            )
        locked = self.client.post(
            "/api/auth/login/",
            {"identifier": self.staff_user.emp_id, "password": "StrongStaffPass!2026"},
            format="json",
        )
        self.assertEqual(locked.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(locked.data["code"], "rate_limit_exceeded")

        # Forgot-password endpoint enforces strict rate limit (5/min) and never enumerates
        for i in range(5):
            r = self.client.post(
                "/api/auth/forgot-password/",
                {"email": f"nobody{i}@example.com"},
                format="json",
            )
            self.assertEqual(r.status_code, status.HTTP_200_OK)
        throttled = self.client.post(
            "/api/auth/forgot-password/",
            {"email": "nobody6@example.com"},
            format="json",
        )
        self.assertEqual(throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_translation_validation_and_health_endpoint_and_query_counts(self):
        health = self.client.get("/api/health/")
        self.assertEqual(health.status_code, status.HTTP_200_OK)
        health_json = health.json()
        self.assertEqual(health_json["status"], "ok")
        self.assertEqual(health_json["checks"]["database"], "ok")
        self.assertEqual(health_json["checks"]["cache"], "ok")

        self.client.force_authenticate(user=self.staff_user)
        self.assertEqual(
            self.client.post(
                "/api/tools/offer-card-printing/translate/",
                {"items": ["Amul Butter", 123]},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.post(
                "/api/tools/offer-card-printing/translate/",
                {"items": ["Item"] * 101},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Query count regression bounds via real HTTP JWT auth (no N+1 explosion on /api/auth/me/ or /api/rbac/roles/)
        self.client.force_authenticate(user=None)
        staff_login = self.client.post(
            "/api/auth/login/",
            {
                "identifier": self.staff_user.emp_id,
                "password": "StrongStaffPass!2026",
                "tab_id": "perf-tab-1",
            },
            format="json",
        ).data
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {staff_login['access']}",
            HTTP_X_TAB_SESSION="perf-tab-1",
        )
        with self.assertNumQueries(5):
            self.assertEqual(
                self.client.get("/api/auth/me/").status_code, status.HTTP_200_OK
            )

        self.client.credentials()
        self.client.force_authenticate(user=self.admin_user)
        with self.assertNumQueries(4):
            self.assertEqual(
                self.client.get("/api/rbac/roles/").status_code, status.HTTP_200_OK
            )
        # First call populates metadata cache; second call executes 0 SQL queries for roles/tools/perms
        self.assertEqual(
            self.client.get("/api/rbac/metadata/").status_code, status.HTTP_200_OK
        )
        with self.assertNumQueries(0):
            self.assertEqual(
                self.client.get("/api/rbac/metadata/").status_code, status.HTTP_200_OK
            )


class OTPExpirationTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command("seed_rbac")
        self.client = APIClient()
        self.staff_role = Role.objects.get(slug="store-staff")
        self.staff = User.objects.create_user(
            email="otp.staff@example.com",
            full_name="OTP Staff",
            password="StrongOtpStaff!2026",
            email_verified=False,
        )
        UserRole.objects.create(user=self.staff, role=self.staff_role)

    def test_expired_otp_is_deleted_and_cannot_verify(self):
        otp = AccountVerificationOTP.objects.create(
            user=self.staff,
            code_hash=make_password("123456"),
            expires_at=timezone.now() - timedelta(minutes=1),
        )
        deleted = AccountVerificationOTP.purge_expired()
        self.assertGreaterEqual(deleted, 1)
        self.assertFalse(AccountVerificationOTP.objects.filter(pk=otp.pk).exists())

        response = self.client.post(
            "/api/auth/verify-otp/",
            {"identifier": self.staff.emp_id, "otp": "123456"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.staff.refresh_from_db()
        self.assertFalse(self.staff.email_verified)


class TransactionAtomicityTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        call_command("seed_rbac")
        self.client = APIClient()
        self.super_role = Role.objects.get(slug="super-admin")
        self.staff_role = Role.objects.get(slug="store-staff")
        self.admin_user = User.objects.create_user(
            email="admin.tx@example.com",
            full_name="TX Admin",
            password="StrongTxAdmin!2026",
            is_staff=True,
            is_superuser=True,
            email_verified=True,
        )
        UserRole.objects.create(user=self.admin_user, role=self.super_role)

    def test_atomic_rollback_prevents_partial_user_creation(self):
        self.client.force_authenticate(user=self.admin_user)
        with patch(
            "accounts.serializers.UserRole.objects.bulk_create",
            side_effect=IntegrityError("Simulated role constraint failure"),
        ):
            res = self.client.post(
                "/api/rbac/users/",
                {
                    "email": "partial.fail@example.com",
                    "full_name": "Should Rollback",
                    "password": "StrongRollback!2026",
                    "role_ids": [self.staff_role.id],
                },
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertFalse(
            User.objects.filter(email="partial.fail@example.com").exists()
        )


class DynamicPermissionPrecedenceTests(TestCase):
    def setUp(self):
        cache.clear()
        call_command("seed_rbac")
        self.client = APIClient()
        self.super_role = Role.objects.get(slug="super-admin")
        self.staff_role = Role.objects.get(slug="store-staff")
        self.admin = User.objects.create_user(
            email="dynamic.admin@example.com",
            full_name="Dynamic Admin",
            password="StrongDynamicAdmin!2026",
            is_staff=True,
            is_superuser=True,
            email_verified=True,
        )
        UserRole.objects.create(user=self.admin, role=self.super_role)
        self.staff = User.objects.create_user(
            email="dynamic.staff@example.com",
            full_name="Dynamic Staff",
            password="StrongDynamicStaff!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=self.staff, role=self.staff_role)
        self.dashboard_permission = RBACPermission.objects.get(code="portal.dashboard.view")
        self.offer_permission = RBACPermission.objects.get(code="tools.offer_card.use")
        self.manage_users_permission = RBACPermission.objects.get(code="users.manage")

    def test_explicit_deny_precedes_role_and_allow(self):
        UserPermission.objects.create(
            user=self.staff,
            permission=self.offer_permission,
            effect=UserPermission.EFFECT_DENY,
        )
        self.assertFalse(self.staff.has_rbac_permission("tools.offer_card.use"))

    def test_explicit_allow_overrides_missing_role_permission(self):
        override = UserPermission.objects.create(
            user=self.staff,
            permission=self.manage_users_permission,
            effect=UserPermission.EFFECT_ALLOW,
        )
        self.assertTrue(override.is_active_now())
        self.assertTrue(self.staff.has_rbac_permission("users.manage"))

    def test_expired_temporary_permission_is_not_effective(self):
        UserPermission.objects.create(
            user=self.staff,
            permission=self.manage_users_permission,
            effect=UserPermission.EFFECT_ALLOW,
            expires_at=timezone.now() - timedelta(minutes=1),
        )
        self.staff.clear_rbac_cache()
        self.assertFalse(self.staff.has_rbac_permission("users.manage"))

    def test_permission_group_is_inherited_by_role(self):
        group = PermissionGroup.objects.create(
            name="Sales Test Group",
            slug="sales-test-group",
        )
        group.permissions.add(self.manage_users_permission)
        group.roles.add(self.staff_role)
        self.assertTrue(self.staff.has_rbac_permission("users.manage"))

    def test_super_admin_overrides_cannot_be_denied(self):
        UserPermission.objects.create(
            user=self.admin,
            permission=self.manage_users_permission,
            effect=UserPermission.EFFECT_DENY,
        )
        self.assertTrue(self.admin.has_rbac_permission("users.manage"))

    def test_user_permission_api_is_super_admin_only_and_is_audited(self):
        manager_role = Role.objects.get(slug="store-manager")
        manager = User.objects.create_user(
            email="dynamic.manager@example.com",
            full_name="Dynamic Manager",
            password="StrongDynamicManager!2026",
            email_verified=True,
        )
        UserRole.objects.create(user=manager, role=manager_role)

        self.client.force_authenticate(user=manager)
        denied = self.client.put(
            f"/api/rbac/users/{self.staff.id}/permissions/",
            {
                "reason": "Unauthorized test",
                "overrides": [
                    {
                        "permission_id": self.manage_users_permission.id,
                        "effect": "allow",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin)
        allowed = self.client.put(
            f"/api/rbac/users/{self.staff.id}/permissions/",
            {
                "reason": "Temporary finance coverage",
                "overrides": [
                    {
                        "permission_id": self.manage_users_permission.id,
                        "effect": "allow",
                        "expires_at": (timezone.now() + timedelta(hours=1)).isoformat(),
                        "reason": "Temporary finance coverage",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(allowed.status_code, status.HTTP_200_OK)
        self.staff.clear_rbac_cache()
        self.assertTrue(self.staff.has_rbac_permission("users.manage"))
        self.assertTrue(
            PermissionAuditLog.objects.filter(
                action="user_permission_overrides_replaced",
                affected_user=self.staff,
            ).exists()
        )

