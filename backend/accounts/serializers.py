import re
import secrets
import string
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.db import transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers

from tools_registry.models import Tool
from tools_registry.serializers import ToolSerializer
from .models import (
    ALLOWED_LOGIN_ROLE_SLUGS,
    PermissionAuditLog,
    PermissionGroup,
    RBACPermission,
    Role,
    User,
    UserPermission,
    UserRole,
)
from .tokens import email_verification_token_generator


def generate_temp_password(length: int = 10) -> str:
    """Generate a strong initial password satisfying Django's password validators."""
    alphabet = string.ascii_letters + string.digits + "!@#$%"
    while True:
        candidate = "".join(secrets.choice(alphabet) for _ in range(length))
        if (
            any(c.islower() for c in candidate)
            and any(c.isupper() for c in candidate)
            and any(c.isdigit() for c in candidate)
            and any(c in "!@#$%" for c in candidate)
        ):
            return candidate


class RBACPermissionSerializer(serializers.ModelSerializer):
    tool_slug = serializers.CharField(source="tool.slug", read_only=True)

    class Meta:
        model = RBACPermission
        fields = ["id", "code", "name", "description", "tool", "tool_slug"]


class RoleSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ["id", "name", "slug", "description", "is_system", "is_active"]


class RoleDetailSerializer(serializers.ModelSerializer):
    permissions = RBACPermissionSerializer(many=True, read_only=True)
    tools = ToolSerializer(many=True, read_only=True)
    permission_ids = serializers.PrimaryKeyRelatedField(
        queryset=RBACPermission.objects.all(),
        many=True,
        write_only=True,
        required=False,
        source="permissions",
    )
    tool_ids = serializers.PrimaryKeyRelatedField(
        queryset=Tool.objects.all(),
        many=True,
        write_only=True,
        required=False,
        source="tools",
    )
    user_count = serializers.SerializerMethodField()

    class Meta:
        model = Role
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "is_system",
            "is_active",
            "permissions",
            "tools",
            "permission_ids",
            "tool_ids",
            "user_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["is_system", "created_at", "updated_at"]

    def get_user_count(self, obj: Role) -> int:
        annotated = getattr(obj, "user_count_annotated", None)
        if annotated is not None:
            return int(annotated)
        return obj.users.count()

    def validate_slug(self, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned or not re.fullmatch(r"[a-z0-9-]+", cleaned):
            raise serializers.ValidationError(
                "Slug may only contain lowercase letters, numbers, and hyphens."
            )
        return cleaned

    def create(self, validated_data):
        permissions = validated_data.pop("permissions", [])
        tools = validated_data.pop("tools", [])
        with transaction.atomic():
            role = Role.objects.create(**validated_data)
            if permissions:
                role.permissions.set(permissions)
            if tools:
                role.tools.set(tools)
            return role

    def update(self, instance: Role, validated_data):
        if instance.slug == "super-admin" and validated_data.get("is_active") is False:
            raise serializers.ValidationError(
                {"is_active": "The system Super Admin role cannot be deactivated."}
            )
        if instance.is_system and "slug" in validated_data and validated_data["slug"] != instance.slug:
            raise serializers.ValidationError(
                {"slug": "System role slugs cannot be renamed."}
            )
        permissions = validated_data.pop("permissions", None)
        tools = validated_data.pop("tools", None)
        with transaction.atomic():
            for attr, val in validated_data.items():
                setattr(instance, attr, val)
            instance.save()
            if permissions is not None:
                instance.permissions.set(permissions)
            if tools is not None:
                instance.tools.set(tools)
            return instance


class PermissionGroupSerializer(serializers.ModelSerializer):
    permission_ids = serializers.PrimaryKeyRelatedField(
        queryset=RBACPermission.objects.all(),
        many=True,
        write_only=True,
        required=False,
        source="permissions",
    )
    role_ids = serializers.PrimaryKeyRelatedField(
        queryset=Role.objects.all(),
        many=True,
        write_only=True,
        required=False,
        source="roles",
    )
    user_ids = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        many=True,
        write_only=True,
        required=False,
        source="users",
    )
    permissions = RBACPermissionSerializer(many=True, read_only=True)
    roles = RoleSummarySerializer(many=True, read_only=True)

    class Meta:
        model = PermissionGroup
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "is_active",
            "permissions",
            "roles",
            "permission_ids",
            "role_ids",
            "user_ids",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate_slug(self, value: str) -> str:
        cleaned = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9-]+", cleaned):
            raise serializers.ValidationError(
                "Slug may only contain lowercase letters, numbers, and hyphens."
            )
        return cleaned

    def create(self, validated_data):
        permissions = validated_data.pop("permissions", [])
        roles = validated_data.pop("roles", [])
        users = validated_data.pop("users", [])
        with transaction.atomic():
            group = PermissionGroup.objects.create(**validated_data)
            group.permissions.set(permissions)
            group.roles.set(roles)
            group.users.set(users)
            return group

    def update(self, instance: PermissionGroup, validated_data):
        permissions = validated_data.pop("permissions", None)
        roles = validated_data.pop("roles", None)
        users = validated_data.pop("users", None)
        with transaction.atomic():
            for attr, value in validated_data.items():
                setattr(instance, attr, value)
            instance.save()
            if permissions is not None:
                instance.permissions.set(permissions)
            if roles is not None:
                instance.roles.set(roles)
            if users is not None:
                instance.users.set(users)
            return instance


class UserPermissionOverrideSerializer(serializers.ModelSerializer):
    permission_id = serializers.PrimaryKeyRelatedField(
        source="permission",
        queryset=RBACPermission.objects.all(),
    )

    class Meta:
        model = UserPermission
        fields = [
            "id",
            "permission_id",
            "effect",
            "expires_at",
            "reason",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate_effect(self, value: str) -> str:
        if value not in {UserPermission.EFFECT_ALLOW, UserPermission.EFFECT_DENY}:
            raise serializers.ValidationError("Effect must be allow or deny.")
        return value


class PermissionAuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True)
    affected_user_email = serializers.EmailField(
        source="affected_user.email", read_only=True
    )
    affected_role_name = serializers.CharField(
        source="affected_role.name", read_only=True
    )

    class Meta:
        model = PermissionAuditLog
        fields = [
            "id",
            "action",
            "actor_email",
            "affected_user_email",
            "affected_role_name",
            "previous_state",
            "new_state",
            "reason",
            "created_at",
        ]


class UserSessionSerializer(serializers.ModelSerializer):
    """Safe authenticated user payload with 5-digit emp_id, verification status, and RBAC data."""

    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()
    tools = serializers.SerializerMethodField()
    direct_tool_ids = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "emp_id",
            "email",
            "full_name",
            "email_verified",
            "is_active",
            "is_staff",
            "is_superuser",
            "roles",
            "permissions",
            "tools",
            "direct_tool_ids",
            "created_at",
            "last_login",
        ]

    def get_roles(self, obj: User):
        return RoleSummarySerializer(obj.get_active_roles(), many=True).data

    def get_permissions(self, obj: User):
        return sorted(obj.get_effective_permissions())

    def get_tools(self, obj: User):
        return ToolSerializer(obj.get_accessible_tools(), many=True).data

    def get_direct_tool_ids(self, obj: User) -> list[int]:
        return [tool.id for tool in obj._get_direct_tools_list()]


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField(required=False, allow_blank=False)
    email = serializers.CharField(required=False, allow_blank=False)
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        raw_identifier = (
            attrs.get("identifier") or attrs.get("email") or ""
        ).strip()
        password = attrs["password"]

        if not raw_identifier:
            raise serializers.ValidationError(
                "Please enter your 5-digit Employee ID or Email Address."
            )

        if len(raw_identifier) > 254:
            raise serializers.ValidationError(
                "Invalid Employee ID / Email or password."
            )

        if raw_identifier.isdigit() and len(raw_identifier) == 5:
            user = User.objects.filter(emp_id=raw_identifier).first()
        else:
            user = User.objects.filter(email=raw_identifier.lower()).first()

        if user is None or not user.check_password(password):
            raise serializers.ValidationError(
                "Invalid Employee ID / Email or password."
            )

        if not user.is_active:
            raise serializers.ValidationError(
                "This account has been deactivated. Contact your store manager or administrator."
            )

        # Enforce strict Dhiraj & Sons role gate (only Staff, Store Manager, or Admin)
        has_allowed_role = user.is_superuser or user.roles.filter(
            is_active=True, slug__in=ALLOWED_LOGIN_ROLE_SLUGS
        ).exists()
        if not has_allowed_role:
            raise serializers.ValidationError(
                "Only authorized Dhiraj & Sons Staff, Store Managers, and Administrators can sign in."
            )

        if not user.email_verified:
            raise serializers.ValidationError(
                "Email not verified yet. Enter the 6-digit OTP sent to your email before signing in."
            )

        attrs["user"] = user
        return attrs


class VerifyAccountOTPSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254)
    otp = serializers.RegexField(regex=r"^\d{6}$", max_length=6, min_length=6)

    def validate(self, attrs):
        identifier = attrs["identifier"].strip()
        if identifier.isdigit() and len(identifier) == 5:
            user = User.objects.filter(emp_id=identifier).first()
        else:
            user = User.objects.filter(email=identifier.lower()).first()
        if user is None or not user.is_active:
            raise serializers.ValidationError("Invalid or expired verification OTP.")
        attrs["user"] = user
        return attrs


class VerifyEmailSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id, is_active=True)
        except Exception:
            raise serializers.ValidationError(
                "Invalid or expired email verification link."
            )

        if not email_verification_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError(
                "Invalid or expired email verification link."
            )

        attrs["user"] = user
        return attrs


class ProfileUpdateSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(max_length=150, min_length=2)

    class Meta:
        model = User
        fields = ["full_name"]

    def validate_full_name(self, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise serializers.ValidationError("Full name must be at least 2 characters.")
        return cleaned


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        user: User = self.context["request"].user
        if not user.check_password(attrs["current_password"]):
            raise serializers.ValidationError(
                {"current_password": "Current password is incorrect."}
            )
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError(
                {"confirm_password": "New passwords do not match."}
            )
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError(
                {"new_password": "New password must differ from the current password."}
            )
        validate_password(attrs["new_password"], user=user)
        return attrs


class ForgotPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value: str) -> str:
        return value.strip().lower()


class ResetPasswordSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError(
                {"confirm_password": "Passwords do not match."}
            )
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id, is_active=True)
        except Exception:
            raise serializers.ValidationError("Invalid or expired password reset link.")

        if not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError("Invalid or expired password reset link.")

        validate_password(attrs["new_password"], user=user)
        attrs["user"] = user
        return attrs


class RBACUserAdminSerializer(serializers.ModelSerializer):
    roles = RoleSummarySerializer(many=True, read_only=True)
    direct_tools = ToolSerializer(many=True, read_only=True)
    created_by_email = serializers.EmailField(
        source="created_by.email", read_only=True
    )
    role_ids = serializers.PrimaryKeyRelatedField(
        queryset=Role.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    direct_tool_ids = serializers.PrimaryKeyRelatedField(
        queryset=Tool.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    password = serializers.CharField(
        write_only=True,
        required=False,
        allow_blank=True,
        trim_whitespace=False,
    )

    class Meta:
        model = User
        fields = [
            "id",
            "emp_id",
            "email",
            "full_name",
            "email_verified",
            "is_active",
            "is_staff",
            "is_superuser",
            "created_by_email",
            "roles",
            "direct_tools",
            "role_ids",
            "direct_tool_ids",
            "password",
            "created_at",
            "last_login",
        ]
        read_only_fields = [
            "id",
            "emp_id",
            "is_superuser",
            "created_by_email",
            "created_at",
            "last_login",
        ]

    def validate_email(self, value: str) -> str:
        return value.strip().lower()

    def validate(self, attrs):
        actor: User = self.context["request"].user
        actor_is_admin = actor.is_portal_admin()
        is_create = self.instance is None

        if not is_create and self.instance.pk == actor.pk:
            if (
                "role_ids" in attrs
                or "direct_tool_ids" in attrs
                or ("is_staff" in attrs and attrs["is_staff"] != self.instance.is_staff)
            ):
                raise serializers.ValidationError(
                    "You cannot modify your own assigned roles or privileges."
                )
            if attrs.get("is_active") is False:
                raise serializers.ValidationError(
                    {"is_active": "You cannot deactivate your own active account."}
                )

        # Enforce Admin -> Store Manager -> Store Staff creation/edit hierarchy
        requested_roles = attrs.get("role_ids")
        if not actor_is_admin:
            if not is_create and "email" in attrs and attrs["email"] != self.instance.email:
                raise serializers.ValidationError(
                    {"email": "Store Managers cannot change an account's email address."}
                )
            # Store Manager can ONLY assign Store Staff role, never Admin/Manager or is_staff
            if attrs.get("is_staff"):
                raise serializers.ValidationError(
                    {"is_staff": "Only an Administrator can grant admin staff privileges."}
                )
            if attrs.get("email_verified") is True and (
                is_create or not self.instance.email_verified
            ):
                raise serializers.ValidationError(
                    {
                        "email_verified": (
                            "Store Managers cannot skip email verification; the staff member must verify via email."
                        )
                    }
                )
            staff_role = Role.objects.filter(slug="store-staff", is_active=True).first()
            if staff_role is None:
                raise serializers.ValidationError("Store Staff role is not configured.")

            if is_create:
                if requested_roles:
                    invalid = [r.name for r in requested_roles if r.slug != "store-staff"]
                    if invalid:
                        raise serializers.ValidationError(
                            {
                                "role_ids": (
                                    "Store Managers can only create Store Staff accounts."
                                )
                            }
                        )
                attrs["role_ids"] = [staff_role]
            elif requested_roles is not None:
                invalid = [r.name for r in requested_roles if r.slug != "store-staff"]
                if invalid or len(requested_roles) == 0:
                    raise serializers.ValidationError(
                        {"role_ids": "Store Managers can only manage Store Staff roles."}
                    )

            # Store Managers cannot grant extra direct tools outside role policy unless already allowed
            attrs.pop("direct_tool_ids", None)
        else:
            if is_create and (not requested_roles or len(requested_roles) == 0):
                raise serializers.ValidationError(
                    {"role_ids": "Select at least one role (e.g. Store Manager or Store Staff)."}
                )

        raw_password = attrs.get("password")
        if raw_password is not None:
            raw_password = raw_password.strip() if raw_password == "" else raw_password

        if is_create:
            if not raw_password:
                raise serializers.ValidationError(
                    {"password": "A password is required when creating an account."}
                )
            temp_user = User(
                email=attrs.get("email", ""),
                full_name=attrs.get("full_name", ""),
            )
            validate_password(raw_password, user=temp_user)
            attrs["password"] = raw_password
        else:
            if raw_password:
                validate_password(raw_password, user=self.instance)
                attrs["password"] = raw_password
            else:
                attrs.pop("password", None)

        return attrs

    def create(self, validated_data):
        role_ids = validated_data.pop("role_ids", [])
        direct_tool_ids = validated_data.pop("direct_tool_ids", [])
        validated_data.pop("_generated_password", None)
        password = validated_data.pop("password")
        actor: User = self.context["request"].user

        # Store Manager-created staff always start unverified; Admin may choose verified status
        if not actor.is_portal_admin():
            validated_data["email_verified"] = False
            validated_data["is_staff"] = False
        else:
            validated_data.setdefault("email_verified", False)

        with transaction.atomic():
            user = User.objects.create_user(
                password=password, created_by=actor, **validated_data
            )
            if role_ids:
                UserRole.objects.bulk_create(
                    [UserRole(user=user, role=role, assigned_by=actor) for role in role_ids]
                )
            if direct_tool_ids:
                user.direct_tools.set(direct_tool_ids)
            user.clear_rbac_cache()

        # Password is returned only for the current creation response; it is never persisted separately.
        user._initial_plain_password = password
        return user

    def update(self, instance: User, validated_data):
        role_ids = validated_data.pop("role_ids", None)
        direct_tool_ids = validated_data.pop("direct_tool_ids", None)
        password = validated_data.pop("password", None)
        actor: User = self.context["request"].user

        email_changed = (
            "email" in validated_data and validated_data["email"] != instance.email
        )
        deactivated = validated_data.get("is_active") is False and instance.is_active
        privilege_changed = (
            role_ids is not None
            or direct_tool_ids is not None
            or (
                "is_staff" in validated_data
                and validated_data["is_staff"] != instance.is_staff
            )
        )
        should_revoke = bool(password or deactivated or privilege_changed or email_changed)

        with transaction.atomic():
            for attr, value in validated_data.items():
                setattr(instance, attr, value)

            if email_changed:
                instance.email_verified = False

            if password:
                instance.set_password(password)

            if should_revoke:
                instance.token_version = int(getattr(instance, "token_version", 1)) + 1

            instance.save()

            if role_ids is not None:
                UserRole.objects.filter(user=instance).delete()
                if role_ids:
                    UserRole.objects.bulk_create(
                        [
                            UserRole(user=instance, role=role, assigned_by=actor)
                            for role in role_ids
                        ]
                    )
            if direct_tool_ids is not None:
                instance.direct_tools.set(direct_tool_ids)

            instance.clear_rbac_cache()

        instance._should_revoke_tokens = should_revoke
        return instance
