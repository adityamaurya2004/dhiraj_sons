from rest_framework.permissions import BasePermission


class HasRBACPermission(BasePermission):
    """Verify the authenticated user holds the view's required RBAC permission."""

    message = "You do not have permission to perform this action."

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False

        required = getattr(view, "required_permission", None)
        if not required:
            return True

        if isinstance(required, (list, tuple, set)):
            return any(user.has_rbac_permission(code) for code in required)
        return user.has_rbac_permission(required)


class HasAnyAdminRBACPermission(BasePermission):
    """Allow access to users who manage users or roles."""

    message = "RBAC administration privileges are required."

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        return (
            user.has_rbac_permission("users.manage")
            or user.has_rbac_permission("roles.manage")
        )


class IsProtectedSuperAdmin(BasePermission):
    """Only the protected Super Admin privilege may manage dynamic RBAC."""

    message = "Only a Super Admin can manage permissions and permission groups."

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.is_portal_admin()
        )
