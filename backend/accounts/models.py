import secrets
import uuid
from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import IntegrityError, models
from django.db.models.signals import m2m_changed, post_delete, post_save
from django.dispatch import receiver
from django.utils import timezone

from tools_registry.models import Tool
from .managers import UserManager

ALLOWED_LOGIN_ROLE_SLUGS = {"super-admin", "store-manager", "store-staff"}


def generate_unique_emp_id() -> str:
    """Generate a unique 5-digit Employee ID (10000-99999) using CSPRNG."""
    for _ in range(100):
        candidate = str(secrets.randbelow(90000) + 10000)
        if not User.objects.filter(emp_id=candidate).exists():
            return candidate
    raise RuntimeError("Unable to generate a unique 5-digit Employee ID.")


class RBACPermission(models.Model):
    """Granular capability permission assigned to roles."""

    code = models.CharField(max_length=120, unique=True)
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    tool = models.ForeignKey(
        Tool,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="permissions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"


class Role(models.Model):
    """RBAC Role combining capability permissions and authorized portal tools."""

    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=80, unique=True)
    description = models.TextField(blank=True)
    permissions = models.ManyToManyField(
        RBACPermission,
        blank=True,
        related_name="roles",
    )
    tools = models.ManyToManyField(
        Tool,
        blank=True,
        related_name="roles",
    )
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class PermissionGroup(models.Model):
    """Reusable bundle of permissions assigned to roles or individual users."""

    name = models.CharField(max_length=120, unique=True)
    slug = models.SlugField(max_length=120, unique=True)
    description = models.TextField(blank=True)
    permissions = models.ManyToManyField(
        RBACPermission,
        blank=True,
        related_name="permission_groups",
    )
    roles = models.ManyToManyField(
        Role,
        blank=True,
        related_name="permission_groups",
    )
    users = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        blank=True,
        related_name="permission_groups",
    )
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class User(AbstractBaseUser, PermissionsMixin):
    """Portal user authenticated by email or 5-digit Employee ID with RBAC roles."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    emp_id = models.CharField(max_length=5, unique=True, null=True, blank=True)
    email = models.EmailField(unique=True, max_length=255)
    full_name = models.CharField(max_length=150)
    email_verified = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)
    is_staff = models.BooleanField(default=False)
    token_version = models.PositiveIntegerField(default=1)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_users",
    )
    roles = models.ManyToManyField(
        Role,
        through="UserRole",
        through_fields=("user", "role"),
        related_name="users",
        blank=True,
    )
    direct_tools = models.ManyToManyField(
        Tool,
        blank=True,
        related_name="direct_users",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["full_name", "email"]
        indexes = [
            models.Index(fields=["is_active", "email_verified"], name="user_active_verified_idx"),
            models.Index(fields=["full_name"], name="user_full_name_idx"),
        ]

    def __str__(self) -> str:
        emp_label = f" [{self.emp_id}]" if self.emp_id else ""
        return f"{self.full_name}{emp_label} <{self.email}>"

    def clear_rbac_cache(self) -> None:
        for attr in ("_cached_active_roles", "_cached_direct_tools", "_cached_all_perms"):
            if hasattr(self, attr):
                delattr(self, attr)
        if hasattr(self, "_cached_permission_resolution"):
            delattr(self, "_cached_permission_resolution")
        cache.delete(f"rbac:user:resolution:{self.pk}")

    def save(self, *args, **kwargs):
        if not self.emp_id:
            self.emp_id = generate_unique_emp_id()
            # Handle rare concurrent emp_id collision cleanly when inserting
            for attempt in range(5):
                try:
                    super().save(*args, **kwargs)
                    self.clear_rbac_cache()
                    return
                except IntegrityError as exc:
                    if attempt == 4 or "emp_id" not in str(exc).lower():
                        raise
                    self.emp_id = generate_unique_emp_id()
        else:
            super().save(*args, **kwargs)
            self.clear_rbac_cache()

    def get_active_roles(self) -> list[Role]:
        """Return active roles with permissions & tools prefetched once per User instance."""
        if not hasattr(self, "_cached_active_roles"):
            prefetched = getattr(self, "_prefetched_objects_cache", {})
            if "roles" in prefetched:
                self._cached_active_roles = [r for r in self.roles.all() if r.is_active]
            else:
                self._cached_active_roles = list(
                    self.roles.filter(is_active=True).prefetch_related(
                        "permissions", "tools"
                    )
                )
        return self._cached_active_roles

    def _get_direct_tools_list(self) -> list[Tool]:
        if not hasattr(self, "_cached_direct_tools"):
            prefetched = getattr(self, "_prefetched_objects_cache", {})
            if "direct_tools" in prefetched:
                self._cached_direct_tools = [
                    t for t in self.direct_tools.all() if t.is_active
                ]
            else:
                self._cached_direct_tools = list(self.direct_tools.filter(is_active=True))
        return self._cached_direct_tools

    def is_portal_admin(self) -> bool:
        if not self.is_active:
            return False
        if self.is_superuser:
            return True
        return any(r.slug == "super-admin" for r in self.get_active_roles())

    def is_store_manager(self) -> bool:
        if not self.is_active:
            return False
        return any(r.slug == "store-manager" for r in self.get_active_roles())

    def is_store_staff_only(self) -> bool:
        if self.is_superuser:
            return False
        role_slugs = {r.slug for r in self.get_active_roles()}
        return "store-staff" in role_slugs and not (
            {"super-admin", "store-manager"} & role_slugs
        )

    def can_login_to_portal(self) -> bool:
        """Only active, verified Dhiraj & Sons Staff, Store Managers, or Admins may sign in."""
        if not self.is_active or not self.email_verified:
            return False
        if self.is_superuser:
            return True
        return any(r.slug in ALLOWED_LOGIN_ROLE_SLUGS for r in self.get_active_roles())

    def get_effective_permissions(self) -> set[str]:
        return set(self.get_permission_resolution()["allowed"])

    def get_permission_resolution(self) -> dict[str, list[str]]:
        """
        Resolve permissions in this order:
        1. Super Admin protected privileges
        2. Explicit user deny
        3. Explicit user allow
        4. Permission groups
        5. Role permissions
        6. Default deny

        Temporary records stop applying at expires_at. The result is cached only
        on the instance; mutation signals invalidate this cache and Django cache.
        """
        if not self.is_active:
            return {"allowed": [], "denied": [], "inherited": [], "overrides": []}
        if hasattr(self, "_cached_permission_resolution"):
            return self._cached_permission_resolution
        cached = cache.get(f"rbac:user:resolution:{self.pk}")
        if cached is not None:
            self._cached_permission_resolution = cached
            return cached

        if self.is_superuser:
            all_codes = set(
                RBACPermission.objects.values_list("code", flat=True)
            )
            resolution = {
                "allowed": sorted(all_codes),
                "denied": [],
                "inherited": [],
                "overrides": [],
            }
            self._cached_permission_resolution = resolution
            return resolution

        role_codes = set()
        for role in self.get_active_roles():
            role_codes.update(permission.code for permission in role.permissions.all())

        group_codes = set()
        active_role_ids = [role.id for role in self.get_active_roles()]
        groups = (
            PermissionGroup.objects.filter(is_active=True)
            .filter(models.Q(roles__id__in=active_role_ids) | models.Q(users=self))
            .distinct()
            .prefetch_related("permissions")
        )
        for group in groups:
            group_codes.update(permission.code for permission in group.permissions.all())

        now = timezone.now()
        overrides = list(
            self.permission_overrides.select_related("permission").filter(
                models.Q(expires_at__isnull=True) | models.Q(expires_at__gt=now)
            )
        )
        denies = {
            override.permission.code
            for override in overrides
            if override.effect == UserPermission.EFFECT_DENY
        }
        allows = {
            override.permission.code
            for override in overrides
            if override.effect == UserPermission.EFFECT_ALLOW
        }
        denied = sorted(denies)
        allowed = sorted((role_codes | group_codes | allows) - denies)
        inherited = sorted((role_codes | group_codes) - denies)
        override_codes = sorted(allows | denies)

        resolution = {
            "allowed": allowed,
            "denied": denied,
            "inherited": inherited,
            "overrides": override_codes,
        }
        self._cached_permission_resolution = resolution
        cache.set(
            f"rbac:user:resolution:{self.pk}",
            resolution,
            timeout=300,
        )
        return resolution

    def has_rbac_permission(self, permission_code: str) -> bool:
        if not self.is_active:
            return False
        if self.is_superuser:
            return True
        return permission_code in self.get_effective_permissions()

    def get_accessible_tools(self) -> list[Tool]:
        if not self.is_active:
            return []
        if self.is_superuser:
            cached = cache.get("tools:active:all")
            if cached is None:
                cached = list(
                    Tool.objects.filter(is_active=True).order_by("sort_order", "name")
                )
                cache.set("tools:active:all", cached, timeout=300)
            return cached

        effective_perms = self.get_effective_permissions()
        tools_by_id: dict[int, Tool] = {}

        for tool in self._get_direct_tools_list():
            tools_by_id[tool.id] = tool

        for role in self.get_active_roles():
            for tool in role.tools.all():
                if not tool.is_active:
                    continue
                if (
                    not tool.required_permission
                    or tool.required_permission in effective_perms
                ):
                    tools_by_id[tool.id] = tool

        return sorted(tools_by_id.values(), key=lambda t: (t.sort_order, t.name))

    def has_tool_access(self, tool: Tool) -> bool:
        if not self.is_active or not tool.is_active:
            return False
        if self.is_superuser:
            return True
        if any(t.id == tool.id for t in self._get_direct_tools_list()):
            return True
        has_role_tool = any(
            any(t.id == tool.id for t in role.tools.all())
            for role in self.get_active_roles()
        )
        if not has_role_tool:
            return False
        if tool.required_permission:
            return self.has_rbac_permission(tool.required_permission)
        return True


class UserRole(models.Model):
    """Explicit join table tracking role assignment audit metadata."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="user_roles",
    )
    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name="user_roles",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_role_records",
    )
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "role")
        ordering = ["-assigned_at"]

    def __str__(self) -> str:
        return f"{self.user.email} -> {self.role.name}"


class AccountVerificationOTP(models.Model):
    """Short-lived 6-digit account verification OTP; only its hash is stored."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="verification_otp",
    )
    code_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["expires_at", "created_at"]),
        ]

    @classmethod
    def purge_expired(cls) -> int:
        deleted, _ = cls.objects.filter(expires_at__lte=timezone.now()).delete()
        return deleted

    def set_code(self, code: str) -> None:
        self.code_hash = make_password(code)

    def matches(self, code: str) -> bool:
        return check_password(code, self.code_hash)

    def is_expired(self) -> bool:
        return self.expires_at <= timezone.now()


class UserPermission(models.Model):
    """Explicit user-level allow or deny override for a permission."""

    EFFECT_ALLOW = "allow"
    EFFECT_DENY = "deny"
    EFFECT_CHOICES = (
        (EFFECT_ALLOW, "Allow"),
        (EFFECT_DENY, "Deny"),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="permission_overrides",
    )
    permission = models.ForeignKey(
        RBACPermission,
        on_delete=models.CASCADE,
        related_name="user_overrides",
    )
    effect = models.CharField(max_length=5, choices=EFFECT_CHOICES)
    expires_at = models.DateTimeField(null=True, blank=True)
    reason = models.CharField(max_length=255, blank=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="granted_permission_overrides",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        unique_together = ("user", "permission")
        indexes = [
            models.Index(fields=["user", "effect", "expires_at"]),
        ]

    def is_active_now(self) -> bool:
        return self.expires_at is None or self.expires_at > timezone.now()


class PermissionAuditLog(models.Model):
    """Immutable application audit trail for permission and role changes."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="permission_audit_actions",
    )
    affected_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="permission_audit_entries",
    )
    affected_role = models.ForeignKey(
        Role,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="permission_audit_entries",
    )
    action = models.CharField(max_length=80)
    previous_state = models.JSONField(default=dict)
    new_state = models.JSONField(default=dict)
    reason = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["action", "created_at"]),
            models.Index(fields=["affected_user", "created_at"]),
            models.Index(fields=["affected_role", "created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.action} at {self.created_at.isoformat()}"


@receiver([post_save, post_delete], sender=RBACPermission)
def invalidate_perm_cache(**_kwargs) -> None:
    cache.delete("rbac:all_permission_codes")
    cache.delete("rbac:metadata:permissions")


@receiver([post_save, post_delete], sender=Role)
@receiver(m2m_changed, sender=Role.permissions.through)
@receiver(m2m_changed, sender=Role.tools.through)
def invalidate_role_cache(**_kwargs) -> None:
    cache.delete("rbac:metadata:roles")


@receiver([post_save, post_delete], sender=UserPermission)
def invalidate_user_permission_cache(instance=None, **_kwargs) -> None:
    if instance is not None:
        cache.delete(f"rbac:user:resolution:{instance.user_id}")
        instance.user.clear_rbac_cache()
    cache.delete("rbac:metadata:permissions")


@receiver([post_save, post_delete], sender=PermissionGroup)
@receiver(m2m_changed, sender=PermissionGroup.permissions.through)
@receiver(m2m_changed, sender=PermissionGroup.roles.through)
@receiver(m2m_changed, sender=PermissionGroup.users.through)
def invalidate_permission_group_cache(instance=None, **_kwargs) -> None:
    cache.delete("rbac:metadata:permission-groups")
