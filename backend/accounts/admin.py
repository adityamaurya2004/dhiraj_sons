from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .models import RBACPermission, Role, User, UserRole


@admin.register(RBACPermission)
class RBACPermissionAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "tool")
    search_fields = ("code", "name")


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "is_system", "is_active")
    list_filter = ("is_system", "is_active")
    search_fields = ("name", "slug")
    filter_horizontal = ("permissions", "tools")


class UserRoleInline(admin.TabularInline):
    model = UserRole
    fk_name = "user"
    extra = 1


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ("emp_id", "email")
    list_display = (
        "emp_id",
        "email",
        "full_name",
        "email_verified",
        "is_active",
        "is_staff",
        "is_superuser",
    )
    list_filter = ("email_verified", "is_active", "is_staff", "is_superuser", "roles")
    search_fields = ("emp_id", "email", "full_name")
    readonly_fields = ("emp_id", "last_login", "created_at", "updated_at")
    inlines = (UserRoleInline,)
    filter_horizontal = ("direct_tools", "groups", "user_permissions")

    fieldsets = (
        (None, {"fields": ("emp_id", "email", "password")}),
        ("Profile", {"fields": ("full_name", "email_verified", "created_by")}),
        (
            "RBAC & Status",
            {
                "fields": (
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "direct_tools",
                )
            },
        ),
        ("Timestamps", {"fields": ("last_login", "created_at", "updated_at")}),
    )

    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "email",
                    "full_name",
                    "password1",
                    "password2",
                    "email_verified",
                    "is_active",
                ),
            },
        ),
    )
