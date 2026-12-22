import hashlib
import logging
import re
import secrets
import time
from datetime import timedelta
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from config.middleware import get_client_ip
from config.pagination import StandardPortalPagination
from tools_registry.models import Tool
from tools_registry.serializers import ToolSerializer
from .models import (
    AccountVerificationOTP,
    PermissionAuditLog,
    PermissionGroup,
    RBACPermission,
    Role,
    User,
    UserPermission,
)
from .permissions import (
    HasAnyAdminRBACPermission,
    HasRBACPermission,
    IsProtectedSuperAdmin,
)
from .serializers import (
    ChangePasswordSerializer,
    ForgotPasswordSerializer,
    LoginSerializer,
    ProfileUpdateSerializer,
    RBACPermissionSerializer,
    RBACUserAdminSerializer,
    PermissionAuditLogSerializer,
    PermissionGroupSerializer,
    UserPermissionOverrideSerializer,
    ResetPasswordSerializer,
    RoleDetailSerializer,
    RoleSummarySerializer,
    UserSessionSerializer,
    VerifyAccountOTPSerializer,
    VerifyEmailSerializer,
)
from .throttles import (
    LoginAttemptRateThrottle,
    PasswordResetRateThrottle,
    TokenRefreshRateThrottle,
)
from .tokens import email_verification_token_generator

security_logger = logging.getLogger("security")

ALLOWED_USER_ORDERING = {
    "full_name": "full_name",
    "-full_name": "-full_name",
    "email": "email",
    "-email": "-email",
    "emp_id": "emp_id",
    "-emp_id": "-emp_id",
    "created_at": "created_at",
    "-created_at": "-created_at",
}


def _set_auth_cookies(response: Response, access: str, refresh: str | None = None):
    response.set_cookie(
        key=settings.JWT_ACCESS_COOKIE_NAME,
        value=access,
        httponly=True,
        secure=settings.JWT_COOKIE_SECURE,
        samesite=settings.JWT_COOKIE_SAMESITE,
        path="/",
    )
    if refresh is not None:
        response.set_cookie(
            key=settings.JWT_REFRESH_COOKIE_NAME,
            value=refresh,
            httponly=True,
            secure=settings.JWT_COOKIE_SECURE,
            samesite=settings.JWT_COOKIE_SAMESITE,
            path="/",
        )


def _clear_auth_cookies(response: Response):
    response.delete_cookie(settings.JWT_ACCESS_COOKIE_NAME, path="/")
    response.delete_cookie(settings.JWT_REFRESH_COOKIE_NAME, path="/")


def _login_lock_keys(identifier: str) -> tuple[str, str]:
    norm = identifier.strip().lower()
    ident_hash = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:24]
    return f"login_fail:{ident_hash}", f"login_lock:{ident_hash}"


def _clear_user_lockout(user: User) -> None:
    keys_to_clear: list[str] = []
    if user.email:
        keys_to_clear.extend(_login_lock_keys(user.email))
    if user.emp_id:
        keys_to_clear.extend(_login_lock_keys(user.emp_id))
    if keys_to_clear:
        cache.delete_many(keys_to_clear)


def _blacklist_user_outstanding_tokens(user: User) -> None:
    """Revoke all un-expired refresh tokens for a user in a single bulk insert."""
    now = timezone.now()
    outstanding = OutstandingToken.objects.filter(user=user, expires_at__gt=now)
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=tok) for tok in outstanding],
        ignore_conflicts=True,
    )


def _issue_session_tokens(
    user: User, tab_id: str | None = None, existing_sid: str | None = None
) -> tuple[str, str, str]:
    """Create access/refresh pair with token_version, idle tracking, and tab/session binding."""
    session_key = tab_id or existing_sid or secrets.token_urlsafe(12)
    tv = int(getattr(user, "token_version", 1))
    timeout_s = getattr(settings, "PORTAL_INACTIVITY_TIMEOUT_SECONDS", 1800)

    refresh = RefreshToken.for_user(user)
    refresh["tv"] = tv
    refresh["idle_track"] = 1
    if tab_id:
        refresh["tab_id"] = tab_id
    else:
        refresh["sid"] = session_key

    access_token = refresh.access_token
    access_token["tv"] = tv
    access_token["idle_track"] = 1
    if tab_id:
        access_token["tab_id"] = tab_id
    else:
        access_token["sid"] = session_key

    cache.set(f"tab_session:{session_key}", time.time(), timeout=timeout_s)
    cache.delete(f"tab_revoked:{session_key}")
    return str(access_token), str(refresh), session_key


def send_account_verification_otp(user: User) -> str:
    """Create a one-time 6-digit OTP, store only its hash, and email it."""
    AccountVerificationOTP.purge_expired()
    code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = timezone.now() + timedelta(minutes=5)
    otp, _ = AccountVerificationOTP.objects.update_or_create(
        user=user,
        defaults={"expires_at": expires_at, "attempts": 0},
    )
    otp.set_code(code)
    otp.save(update_fields=["code_hash", "expires_at", "attempts", "updated_at"])

    role_names = ", ".join(user.roles.values_list("name", flat=True)) or "Portal Member"
    subject = "Dhiraj & Sons Portal — 6-Digit Verification OTP"
    message = (
        f"Hello {user.full_name},\n\n"
        f"Your Dhiraj & Sons Tools Portal account ({role_names}) has been created.\n\n"
        f"5-Digit Employee ID: {user.emp_id}\n"
        f"Email Address: {user.email}\n"
        f"Verification OTP: {code}\n"
        f"This OTP is valid for 5 minutes and can be used only once.\n"
    )
    send_mail(
        subject=subject,
        message=message,
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )
    return code


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginAttemptRateThrottle]

    def post(self, request):
        raw_identifier = str(
            request.data.get("identifier") or request.data.get("email") or ""
        ).strip()
        raw_tab_id = request.data.get("tab_id")
        tab_id = str(raw_tab_id or "").strip()
        if tab_id and (len(tab_id) > 128 or any(ord(ch) < 32 for ch in tab_id)):
            raise ValidationError({"tab_id": "Invalid tab session identifier."})

        client_ip = get_client_ip(request)
        if raw_identifier:
            fail_key, lock_key = _login_lock_keys(raw_identifier)
            if cache.get(lock_key):
                security_logger.warning("login_locked_out ip=%s", client_ip)
                raise Throttled(
                    wait=settings.LOGIN_LOCKOUT_SECONDS,
                    detail="Too many failed login attempts. Please wait before trying again.",
                )
        else:
            fail_key, lock_key = None, None

        serializer = LoginSerializer(data=request.data, context={"request": request})
        try:
            serializer.is_valid(raise_exception=True)
        except ValidationError:
            if fail_key and lock_key:
                lockout_secs = getattr(settings, "LOGIN_LOCKOUT_SECONDS", 900)
                max_attempts = getattr(settings, "LOGIN_MAX_FAILED_ATTEMPTS", 5)
                fails = int(cache.get(fail_key) or 0) + 1
                cache.set(fail_key, fails, timeout=lockout_secs)
                if fails >= max_attempts:
                    cache.set(lock_key, 1, timeout=lockout_secs)
                    security_logger.warning(
                        "login_lockout_triggered ip=%s attempts=%s",
                        client_ip,
                        fails,
                    )
            security_logger.warning("login_failed ip=%s", client_ip)
            raise

        user: User = serializer.validated_data["user"]
        _clear_user_lockout(user)
        if fail_key and lock_key:
            cache.delete_many([fail_key, lock_key])

        user.last_login = timezone.now()
        user.save(update_fields=["last_login"])

        access, refresh_str, _session_key = _issue_session_tokens(
            user, tab_id=tab_id or None
        )
        security_logger.info(
            "login_success emp_id=%s ip=%s mode=%s",
            user.emp_id,
            client_ip,
            "tab" if tab_id else "cookie",
        )

        payload = {
            "user": UserSessionSerializer(user).data,
            "access": access,
        }
        if tab_id:
            payload["refresh"] = refresh_str
            payload["tab_id"] = tab_id

        response = Response(payload, status=status.HTTP_200_OK)
        if tab_id:
            _clear_auth_cookies(response)
        else:
            _set_auth_cookies(response, access=access, refresh=refresh_str)
        return response


class VerifyAccountOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        AccountVerificationOTP.purge_expired()
        serializer = VerifyAccountOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]

        with transaction.atomic():
            locked_user = User.objects.select_for_update().get(pk=user.pk)
            try:
                otp = AccountVerificationOTP.objects.select_for_update().get(user=locked_user)
            except AccountVerificationOTP.DoesNotExist:
                return Response(
                    {"detail": "Invalid or expired verification OTP."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if otp.is_expired():
                otp.delete()
                return Response(
                    {"detail": "Invalid or expired verification OTP."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if otp.attempts >= 5:
                otp.delete()
                return Response(
                    {"detail": "Too many invalid attempts. Ask for a new OTP."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if not otp.matches(str(request.data.get("otp", ""))):
                otp.attempts += 1
                otp.save(update_fields=["attempts", "updated_at"])
                return Response(
                    {"detail": "Invalid or expired verification OTP."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if locked_user.email_verified:
                otp.delete()
                return Response(
                    {"detail": "This account is already verified."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            locked_user.email_verified = True
            locked_user.save(update_fields=["email_verified", "updated_at"])
            otp.delete()

        security_logger.info(
            "account_verified_by_otp emp_id=%s ip=%s",
            locked_user.emp_id,
            get_client_ip(request),
        )
        return Response(
            {
                "detail": "Account verified successfully. You may now sign in.",
                "emp_id": locked_user.emp_id,
                "email": locked_user.email,
                "full_name": locked_user.full_name,
            },
            status=status.HTTP_200_OK,
        )


class VerifyEmailView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user: User = serializer.validated_data["user"]

        with transaction.atomic():
            locked_user = User.objects.select_for_update().get(pk=user.pk)
            if locked_user.email_verified:
                return Response(
                    {"detail": "Invalid or expired email verification link."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            locked_user.email_verified = True
            locked_user.save(update_fields=["email_verified", "updated_at"])

        security_logger.info(
            "email_verified emp_id=%s ip=%s",
            locked_user.emp_id,
            get_client_ip(request),
        )
        return Response(
            {
                "detail": "Email verified successfully. You may now sign in to the portal.",
                "emp_id": locked_user.emp_id,
                "email": locked_user.email,
                "full_name": locked_user.full_name,
            },
            status=status.HTTP_200_OK,
        )


class CookieTokenRefreshView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [TokenRefreshRateThrottle]

    def _unauthorized(self, detail: str) -> Response:
        response = Response({"detail": detail}, status=status.HTTP_401_UNAUTHORIZED)
        _clear_auth_cookies(response)
        return response

    def post(self, request):
        refresh_token = request.data.get("refresh") or request.COOKIES.get(
            settings.JWT_REFRESH_COOKIE_NAME
        )

        if not refresh_token:
            return Response(
                {"detail": "Refresh token is missing."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        try:
            incoming = RefreshToken(refresh_token)
        except TokenError:
            return self._unauthorized("Session expired. Please sign in again.")

        token_tab_id = incoming.get("tab_id")
        if token_tab_id:
            request_tab_id = request.headers.get("X-Tab-Session", "").strip()
            if request_tab_id != str(token_tab_id):
                return Response(
                    {"detail": "Tab session mismatch. Please sign in again."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )

        session_key = token_tab_id or incoming.get("sid")
        if session_key:
            if cache.get(f"tab_revoked:{session_key}"):
                return self._unauthorized("Session signed out. Please sign in again.")
            if incoming.get("idle_track"):
                timeout_s = getattr(
                    settings, "PORTAL_INACTIVITY_TIMEOUT_SECONDS", 1800
                )
                last_seen = cache.get(f"tab_session:{session_key}")
                if last_seen is None or (time.time() - float(last_seen)) > timeout_s:
                    return self._unauthorized(
                        "Session timed out due to inactivity. Please sign in again."
                    )

        user_id = incoming.get("user_id")
        user = User.objects.filter(pk=user_id).only(
            "id", "is_active", "email_verified", "token_version"
        ).first()
        if (
            user is None
            or not user.is_active
            or not user.email_verified
            or int(incoming.get("tv", 1)) != int(user.token_version)
        ):
            return self._unauthorized("Session revoked or expired. Please sign in again.")

        serializer = TokenRefreshSerializer(data={"refresh": refresh_token})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError:
            return self._unauthorized("Session expired. Please sign in again.")

        data = serializer.validated_data
        access = data["access"]
        new_refresh = data.get("refresh")
        timeout_s = getattr(settings, "PORTAL_INACTIVITY_TIMEOUT_SECONDS", 1800)

        if session_key:
            cache.set(f"tab_session:{session_key}", time.time(), timeout=timeout_s)

        if new_refresh:
            rotated = RefreshToken(new_refresh)
            rotated["tv"] = int(user.token_version)
            if incoming.get("idle_track"):
                rotated["idle_track"] = 1
            if token_tab_id:
                rotated["tab_id"] = str(token_tab_id)
            elif session_key:
                rotated["sid"] = str(session_key)

            new_access = rotated.access_token
            new_access["tv"] = int(user.token_version)
            if incoming.get("idle_track"):
                new_access["idle_track"] = 1
            if token_tab_id:
                new_access["tab_id"] = str(token_tab_id)
            elif session_key:
                new_access["sid"] = str(session_key)

            access = str(new_access)
            new_refresh = str(rotated)

        if token_tab_id:
            response = Response(
                {"access": access, "refresh": new_refresh},
                status=status.HTTP_200_OK,
            )
            _clear_auth_cookies(response)
            return response

        response = Response({"access": access}, status=status.HTTP_200_OK)
        _set_auth_cookies(response, access=access, refresh=new_refresh)
        return response


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        refresh_token = request.data.get("refresh") or request.COOKIES.get(
            settings.JWT_REFRESH_COOKIE_NAME
        )
        session_keys: set[str] = set()
        header_tab = request.headers.get("X-Tab-Session", "").strip()
        if header_tab:
            session_keys.add(header_tab)

        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                for key_claim in ("tab_id", "sid"):
                    val = token.get(key_claim)
                    if val:
                        session_keys.add(str(val))
                token.blacklist()
            except TokenError:
                pass

        auth_header = request.headers.get("Authorization", "")
        raw_access = (
            auth_header[7:].strip()
            if auth_header.startswith("Bearer ")
            else request.COOKIES.get(settings.JWT_ACCESS_COOKIE_NAME)
        )
        if raw_access:
            try:
                access_tok = AccessToken(raw_access)
                for key_claim in ("tab_id", "sid"):
                    val = access_tok.get(key_claim)
                    if val:
                        session_keys.add(str(val))
            except TokenError:
                pass

        revoke_ttl = int(
            settings.SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"].total_seconds()
        ) + 60
        for session_key in session_keys:
            cache.set(f"tab_revoked:{session_key}", 1, timeout=revoke_ttl)
            cache.delete(f"tab_session:{session_key}")

        security_logger.info("logout_success ip=%s", get_client_ip(request))
        response = Response(
            {"detail": "Signed out successfully."}, status=status.HTTP_200_OK
        )
        _clear_auth_cookies(response)
        return response


class MeProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({"user": UserSessionSerializer(request.user).data})

    def patch(self, request):
        serializer = ProfileUpdateSerializer(
            request.user, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {
                "detail": "Profile updated successfully.",
                "user": UserSessionSerializer(request.user).data,
            }
        )


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            user.set_password(serializer.validated_data["new_password"])
            user.token_version = int(getattr(user, "token_version", 1)) + 1
            user.save(update_fields=["password", "token_version", "updated_at"])
            _blacklist_user_outstanding_tokens(user)

        _clear_user_lockout(user)
        security_logger.info(
            "password_changed emp_id=%s ip=%s",
            user.emp_id,
            get_client_ip(request),
        )

        # Keep the current tab/session logged in cleanly while revoking all other tabs/tokens
        tab_id = request.headers.get("X-Tab-Session", "").strip()
        payload = {"detail": "Password changed successfully."}
        if tab_id:
            access, refresh_str, _ = _issue_session_tokens(user, tab_id=tab_id)
            payload["access"] = access
            payload["refresh"] = refresh_str
            return Response(payload, status=status.HTTP_200_OK)

        response = Response(payload, status=status.HTTP_200_OK)
        if settings.JWT_ACCESS_COOKIE_NAME in request.COOKIES:
            access, refresh_str, _ = _issue_session_tokens(user, tab_id=None)
            _set_auth_cookies(response, access=access, refresh=refresh_str)
        return response


class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        user = User.objects.filter(email=email, is_active=True).first()
        security_logger.info(
            "password_reset_requested matched=%s ip=%s",
            bool(user),
            get_client_ip(request),
        )
        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_url = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"

            subject = "Dhiraj & Sons Portal — Password Reset Request"
            message = (
                f"Hello {user.full_name} (Employee ID: {user.emp_id}),\n\n"
                f"We received a request to reset your Dhiraj & Sons Tools Portal password.\n"
                f"Use the link below within 1 hour to set a new password:\n\n"
                f"{reset_url}\n\n"
                f"If you did not request this change, you can safely ignore this email."
            )
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )

        return Response(
            {
                "detail": (
                    "If an active account exists for that email address, "
                    "a password reset link has been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


class ResetPasswordView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user: User = serializer.validated_data["user"]
        raw_token = serializer.validated_data["token"]

        with transaction.atomic():
            locked_user = User.objects.select_for_update().get(pk=user.pk)
            if not default_token_generator.check_token(locked_user, raw_token):
                return Response(
                    {"detail": "Invalid or expired password reset link."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            locked_user.set_password(serializer.validated_data["new_password"])
            locked_user.token_version = int(getattr(locked_user, "token_version", 1)) + 1
            locked_user.save(update_fields=["password", "token_version", "updated_at"])
            _blacklist_user_outstanding_tokens(locked_user)

        _clear_user_lockout(locked_user)
        security_logger.info(
            "password_reset_completed emp_id=%s ip=%s",
            locked_user.emp_id,
            get_client_ip(request),
        )
        return Response(
            {"detail": "Password has been reset successfully. You may now sign in."},
            status=status.HTTP_200_OK,
        )


class RBACUsersView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "users.manage"

    def get(self, request):
        if request.user.is_portal_admin():
            queryset = (
                User.objects.prefetch_related("roles", "direct_tools")
                .select_related("created_by")
                .all()
            )
        else:
            # Store Managers only see Store Staff accounts (excluding Admin/Manager accounts)
            queryset = (
                User.objects.filter(roles__slug="store-staff", is_superuser=False)
                .exclude(roles__slug__in=["super-admin", "store-manager"])
                .prefetch_related("roles", "direct_tools")
                .select_related("created_by")
                .distinct()
            )

        search = request.query_params.get("search", "").strip()[:100]
        if search:
            queryset = queryset.filter(
                Q(full_name__icontains=search)
                | Q(email__icontains=search)
                | Q(emp_id__icontains=search)
            )

        ordering_param = request.query_params.get("ordering", "full_name").strip()
        queryset = queryset.order_by(ALLOWED_USER_ORDERING.get(ordering_param, "full_name"))

        paginator = StandardPortalPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return Response(
            {
                "users": RBACUserAdminSerializer(page, many=True).data,
                "pagination": {
                    "count": paginator.page.paginator.count,
                    "page": paginator.page.number,
                    "page_size": paginator.get_page_size(request),
                    "num_pages": paginator.page.paginator.num_pages,
                },
            }
        )

    def post(self, request):
        serializer = RBACUserAdminSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        user: User = serializer.save()
        initial_plain = getattr(user, "_initial_plain_password", None)

        # Send email AFTER DB transaction commits to keep DB transactions fast & non-blocking
        otp_sent = False
        if not user.email_verified:
            send_account_verification_otp(user)
            otp_sent = True

        security_logger.info(
            "rbac_user_created actor_emp=%s target_emp=%s ip=%s",
            request.user.emp_id,
            user.emp_id,
            get_client_ip(request),
        )
        payload = {
            "user": RBACUserAdminSerializer(user).data,
            "generated_emp_id": user.emp_id,
            "generated_password": initial_plain,
            "verification_email_sent": not user.email_verified,
            "otp_sent": otp_sent,
            "otp_expires_minutes": 5,
        }

        return Response(payload, status=status.HTTP_201_CREATED)


def _ensure_actor_can_manage_target(actor: User, target_user: User) -> Response | None:
    if actor.is_portal_admin():
        return None
    if not target_user.is_store_staff_only():
        return Response(
            {
                "detail": (
                    "Store Managers can only manage Store Staff accounts. "
                    "Contact an Administrator for Manager or Admin changes."
                )
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


class RBACUserDetailView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "users.manage"

    def get(self, request, user_id):
        target_user = get_object_or_404(
            User.objects.prefetch_related("roles", "direct_tools").select_related(
                "created_by"
            ),
            pk=user_id,
        )
        denied = _ensure_actor_can_manage_target(request.user, target_user)
        if denied is not None:
            return denied
        return Response({"user": RBACUserAdminSerializer(target_user).data})

    def patch(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        denied = _ensure_actor_can_manage_target(request.user, target_user)
        if denied is not None:
            return denied

        if target_user.pk == request.user.pk:
            if (
                "role_ids" in request.data
                or "direct_tool_ids" in request.data
                or "is_staff" in request.data
            ):
                return Response(
                    {"detail": "You cannot modify your own assigned roles or privileges."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if request.data.get("is_active") is False:
                return Response(
                    {"detail": "You cannot deactivate your own active account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            locked_target = get_object_or_404(
                User.objects.select_for_update(), pk=user_id
            )
            serializer = RBACUserAdminSerializer(
                locked_target,
                data=request.data,
                partial=True,
                context={"request": request},
            )
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()
            if getattr(updated, "_should_revoke_tokens", False):
                _blacklist_user_outstanding_tokens(updated)

        if request.data.get("password"):
            _clear_user_lockout(updated)

        security_logger.info(
            "rbac_user_updated actor_emp=%s target_emp=%s ip=%s",
            request.user.emp_id,
            updated.emp_id,
            get_client_ip(request),
        )
        return Response({"user": RBACUserAdminSerializer(updated).data})

    def delete(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        denied = _ensure_actor_can_manage_target(request.user, target_user)
        if denied is not None:
            return denied

        if target_user.pk == request.user.pk:
            return Response(
                {"detail": "You cannot delete your own account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if target_user.is_superuser:
            return Response(
                {"detail": "Superuser accounts cannot be deleted via this endpoint."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        target_emp = target_user.emp_id
        with transaction.atomic():
            locked_target = get_object_or_404(
                User.objects.select_for_update(), pk=user_id
            )
            _blacklist_user_outstanding_tokens(locked_target)
            locked_target.delete()

        security_logger.info(
            "rbac_user_deleted actor_emp=%s target_emp=%s ip=%s",
            request.user.emp_id,
            target_emp,
            get_client_ip(request),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RBACResendVerificationView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "users.manage"
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        denied = _ensure_actor_can_manage_target(request.user, target_user)
        if denied is not None:
            return denied

        if target_user.email_verified:
            return Response(
                {"detail": "This account's email is already verified."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        send_account_verification_otp(target_user)
        payload = {
            "detail": f"6-digit verification OTP sent to {target_user.email}.",
            "otp_expires_minutes": 5,
        }
        return Response(payload, status=status.HTTP_200_OK)


class RBACRolesView(APIView):
    permission_classes = [IsAuthenticated, HasAnyAdminRBACPermission]

    def get(self, request):
        base_qs = Role.objects.prefetch_related("permissions__tool", "tools").annotate(
            user_count_annotated=Count("users", distinct=True)
        )
        if request.user.is_portal_admin():
            roles = base_qs.all()
        else:
            roles = base_qs.filter(slug="store-staff")
        return Response({"roles": RoleDetailSerializer(roles, many=True).data})

    def post(self, request):
        if not request.user.has_rbac_permission("roles.manage"):
            return Response(
                {"detail": "You do not have permission to create roles."},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = RoleDetailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = serializer.save()
        PermissionAuditLog.objects.create(
            actor=request.user,
            affected_role=role,
            action="role_created",
            previous_state={},
            new_state=RoleDetailSerializer(role).data,
            reason=str(request.data.get("reason", "")).strip()[:255],
        )
        security_logger.info(
            "rbac_role_created actor_emp=%s role_slug=%s ip=%s",
            request.user.emp_id,
            role.slug,
            get_client_ip(request),
        )
        return Response(
            {"role": RoleDetailSerializer(role).data},
            status=status.HTTP_201_CREATED,
        )


class RBACRoleDetailView(APIView):
    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "roles.manage"

    def patch(self, request, role_id):
        with transaction.atomic():
            role = get_object_or_404(Role.objects.select_for_update(), pk=role_id)
            previous = RoleDetailSerializer(role).data
            serializer = RoleDetailSerializer(role, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()
            PermissionAuditLog.objects.create(
                actor=request.user,
                affected_role=updated,
                action="role_updated",
                previous_state=previous,
                new_state=RoleDetailSerializer(updated).data,
                reason=str(request.data.get("reason", "")).strip()[:255],
            )

        security_logger.info(
            "rbac_role_updated actor_emp=%s role_slug=%s ip=%s",
            request.user.emp_id,
            updated.slug,
            get_client_ip(request),
        )
        return Response({"role": RoleDetailSerializer(updated).data})

    def delete(self, request, role_id):
        with transaction.atomic():
            role = get_object_or_404(Role.objects.select_for_update(), pk=role_id)
            if role.is_system:
                return Response(
                    {"detail": "System roles cannot be deleted."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            role_slug = role.slug
            previous = RoleDetailSerializer(role).data
            role.delete()
            PermissionAuditLog.objects.create(
                actor=request.user,
                action="role_deleted",
                previous_state=previous,
                new_state={},
                reason=str(request.data.get("reason", "")).strip()[:255],
            )

        security_logger.info(
            "rbac_role_deleted actor_emp=%s role_slug=%s ip=%s",
            request.user.emp_id,
            role_slug,
            get_client_ip(request),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RBACMetadataView(APIView):
    """Return assignable roles, permissions, and tools scoped to the actor's hierarchy."""

    permission_classes = [IsAuthenticated, HasAnyAdminRBACPermission]

    def get(self, request):
        is_admin = request.user.is_portal_admin()

        perms_data = cache.get("rbac:metadata:permissions")
        if perms_data is None:
            permissions = RBACPermission.objects.select_related("tool").all()
            perms_data = RBACPermissionSerializer(permissions, many=True).data
            cache.set("rbac:metadata:permissions", perms_data, timeout=300)

        tools_data = cache.get("rbac:metadata:tools")
        if tools_data is None:
            tools = Tool.objects.all()
            tools_data = ToolSerializer(tools, many=True).data
            cache.set("rbac:metadata:tools", tools_data, timeout=300)

        all_active_roles_data = cache.get("rbac:metadata:roles")
        if all_active_roles_data is None:
            all_active_roles = Role.objects.filter(is_active=True)
            all_active_roles_data = RoleSummarySerializer(all_active_roles, many=True).data
            cache.set("rbac:metadata:roles", all_active_roles_data, timeout=300)

        if is_admin:
            assignable_roles = [
                r for r in all_active_roles_data if r.get("slug") != "viewer"
            ]
        else:
            assignable_roles = [
                r for r in all_active_roles_data if r.get("slug") == "store-staff"
            ]

        return Response(
            {
                "is_portal_admin": is_admin,
                "can_manage_roles": request.user.has_rbac_permission("roles.manage"),
                "assignable_roles": assignable_roles,
                "permissions": perms_data,
                "tools": tools_data,
            }
        )


class RBACUserPermissionView(APIView):
    """Inspect and replace a user's explicit permission overrides."""

    permission_classes = [IsAuthenticated, IsProtectedSuperAdmin]

    def get(self, request, user_id):
        target = get_object_or_404(User, pk=user_id)
        resolution = target.get_permission_resolution()
        overrides = target.permission_overrides.select_related("permission").all()
        role_codes = sorted(
            set(
                code
                for role in target.get_active_roles()
                for code in role.permissions.values_list("code", flat=True)
            )
        )
        return Response(
            {
                "user": RBACUserAdminSerializer(target).data,
                "resolution": resolution,
                "role_permissions": role_codes,
                "overrides": UserPermissionOverrideSerializer(overrides, many=True).data,
            }
        )

    def put(self, request, user_id):
        target = get_object_or_404(User.objects.select_for_update(), pk=user_id)
        if target.is_superuser:
            return Response(
                {"detail": "Super Admin privileges are protected and cannot be overridden."},
                status=status.HTTP_403_FORBIDDEN,
            )

        payload = request.data
        if not isinstance(payload, dict) or not isinstance(payload.get("overrides"), list):
            raise ValidationError({"overrides": "A list of permission overrides is required."})

        reason = str(payload.get("reason", "")).strip()[:255]
        previous = list(
            target.permission_overrides.values(
                "permission_id", "effect", "expires_at", "reason"
            )
        )
        normalized = {}
        for item in payload["overrides"]:
            if not isinstance(item, dict):
                raise ValidationError({"overrides": "Each override must be an object."})
            serializer = UserPermissionOverrideSerializer(data=item)
            serializer.is_valid(raise_exception=True)
            permission = serializer.validated_data["permission"]
            normalized[permission.id] = {
                "permission": permission,
                "effect": serializer.validated_data["effect"],
                "expires_at": serializer.validated_data.get("expires_at"),
                "reason": serializer.validated_data.get("reason", reason),
            }

        with transaction.atomic():
            locked_target = get_object_or_404(
                User.objects.select_for_update(), pk=target.pk
            )
            locked_target.permission_overrides.all().delete()
            for permission_id, values in normalized.items():
                UserPermission.objects.create(
                    user=locked_target,
                    granted_by=request.user,
                    **values,
                )
            locked_target.clear_rbac_cache()
            locked_target.token_version += 1
            locked_target.save(update_fields=["token_version", "updated_at"])
            PermissionAuditLog.objects.create(
                actor=request.user,
                affected_user=locked_target,
                action="user_permission_overrides_replaced",
                previous_state={"overrides": previous},
                new_state={"overrides": payload["overrides"]},
                reason=reason,
            )
            _blacklist_user_outstanding_tokens(locked_target)

        security_logger.info(
            "rbac_user_permissions_updated actor_emp=%s target_emp=%s ip=%s",
            request.user.emp_id,
            locked_target.emp_id,
            get_client_ip(request),
        )
        return Response({"detail": "User permission overrides updated."})


class RBACPermissionGroupsView(APIView):
    permission_classes = [IsAuthenticated, IsProtectedSuperAdmin]

    def get(self, request):
        groups = PermissionGroup.objects.prefetch_related(
            "permissions", "roles", "users"
        ).all()
        return Response(
            {
                "groups": PermissionGroupSerializer(groups, many=True).data,
            }
        )

    def post(self, request):
        serializer = PermissionGroupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            group = serializer.save()
            PermissionAuditLog.objects.create(
                actor=request.user,
                action="permission_group_created",
                previous_state={},
                new_state=PermissionGroupSerializer(group).data,
                reason=str(request.data.get("reason", "")).strip()[:255],
            )
        return Response(
            {"group": PermissionGroupSerializer(group).data},
            status=status.HTTP_201_CREATED,
        )


class RBACPermissionGroupDetailView(APIView):
    permission_classes = [IsAuthenticated, IsProtectedSuperAdmin]

    def patch(self, request, group_id):
        with transaction.atomic():
            group = get_object_or_404(
                PermissionGroup.objects.select_for_update().prefetch_related(
                    "permissions", "roles", "users"
                ),
                pk=group_id,
            )
            previous = PermissionGroupSerializer(group).data
            serializer = PermissionGroupSerializer(group, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()
            PermissionAuditLog.objects.create(
                actor=request.user,
                action="permission_group_updated",
                previous_state=previous,
                new_state=PermissionGroupSerializer(updated).data,
                reason=str(request.data.get("reason", "")).strip()[:255],
            )
        return Response({"group": PermissionGroupSerializer(updated).data})

    def delete(self, request, group_id):
        with transaction.atomic():
            group = get_object_or_404(PermissionGroup.objects.select_for_update(), pk=group_id)
            previous = PermissionGroupSerializer(group).data
            group.delete()
            PermissionAuditLog.objects.create(
                actor=request.user,
                action="permission_group_deleted",
                previous_state=previous,
                new_state={},
                reason=str(request.data.get("reason", "")).strip()[:255],
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RBACRoleDuplicateView(APIView):
    permission_classes = [IsAuthenticated, IsProtectedSuperAdmin]

    def post(self, request, role_id):
        source = get_object_or_404(Role, pk=role_id)
        requested_name = str(request.data.get("name", f"{source.name} Copy")).strip()
        if not requested_name:
            raise ValidationError({"name": "Role name is required."})
        slug = re.sub(r"[^a-z0-9]+", "-", requested_name.lower()).strip("-")
        if not slug:
            raise ValidationError({"name": "A valid role slug could not be generated."})
        if Role.objects.filter(slug=slug).exists():
            raise ValidationError({"name": "A role with this generated slug already exists."})

        with transaction.atomic():
            duplicate = Role.objects.create(
                name=requested_name,
                slug=slug,
                description=source.description,
                is_system=False,
                is_active=source.is_active,
            )
            duplicate.permissions.set(source.permissions.all())
            duplicate.tools.set(source.tools.all())
            PermissionAuditLog.objects.create(
                actor=request.user,
                affected_role=duplicate,
                action="role_duplicated",
                previous_state={"source_role_id": source.id},
                new_state=RoleDetailSerializer(duplicate).data,
                reason=str(request.data.get("reason", "")).strip()[:255],
            )
        return Response(
            {"role": RoleDetailSerializer(duplicate).data},
            status=status.HTTP_201_CREATED,
        )


class RBACPermissionAuditView(APIView):
    permission_classes = [IsAuthenticated, IsProtectedSuperAdmin]

    def get(self, request):
        queryset = PermissionAuditLog.objects.select_related(
            "actor", "affected_user", "affected_role"
        ).all()
        user_id = request.query_params.get("user_id")
        role_id = request.query_params.get("role_id")
        if user_id:
            queryset = queryset.filter(affected_user_id=user_id)
        if role_id:
            try:
                queryset = queryset.filter(affected_role_id=int(role_id))
            except (TypeError, ValueError):
                raise ValidationError({"role_id": "Invalid role ID."})
        paginator = StandardPortalPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return Response(
            {
                "audit": PermissionAuditLogSerializer(page, many=True).data,
                "pagination": {
                    "count": paginator.page.paginator.count,
                    "page": paginator.page.number,
                    "page_size": paginator.get_page_size(request),
                    "num_pages": paginator.page.paginator.num_pages,
                },
            }
        )
