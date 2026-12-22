from django.urls import path
from .views import (
    RBACPermissionAuditView,
    RBACPermissionGroupDetailView,
    RBACPermissionGroupsView,
    RBACMetadataView,
    RBACResendVerificationView,
    RBACRoleDetailView,
    RBACRoleDuplicateView,
    RBACRolesView,
    RBACUserDetailView,
    RBACUserPermissionView,
    RBACUsersView,
)

urlpatterns = [
    path("users/", RBACUsersView.as_view(), name="rbac-users"),
    path("users/<uuid:user_id>/", RBACUserDetailView.as_view(), name="rbac-user-detail"),
    path(
        "users/<uuid:user_id>/permissions/",
        RBACUserPermissionView.as_view(),
        name="rbac-user-permissions",
    ),
    path(
        "users/<uuid:user_id>/resend-verification/",
        RBACResendVerificationView.as_view(),
        name="rbac-user-resend-verification",
    ),
    path("roles/", RBACRolesView.as_view(), name="rbac-roles"),
    path("roles/<int:role_id>/", RBACRoleDetailView.as_view(), name="rbac-role-detail"),
    path(
        "roles/<int:role_id>/duplicate/",
        RBACRoleDuplicateView.as_view(),
        name="rbac-role-duplicate",
    ),
    path("permission-groups/", RBACPermissionGroupsView.as_view(), name="rbac-permission-groups"),
    path(
        "permission-groups/<int:group_id>/",
        RBACPermissionGroupDetailView.as_view(),
        name="rbac-permission-group-detail",
    ),
    path("audit/", RBACPermissionAuditView.as_view(), name="rbac-permission-audit"),
    path("metadata/", RBACMetadataView.as_view(), name="rbac-metadata"),
]
