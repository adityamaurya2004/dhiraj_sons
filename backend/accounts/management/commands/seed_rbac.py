import os
from django.core.management.base import BaseCommand
from django.db import transaction

from accounts.models import RBACPermission, Role, User, UserRole
from tools_registry.models import Tool


class Command(BaseCommand):
    help = "Seed modular tools, RBAC permissions, and default roles for Dhiraj & Sons Portal."

    def add_arguments(self, parser):
        parser.add_argument(
            "--with-demo-users",
            action="store_true",
            help="Create local development accounts (admin, manager, staff) if they do not exist.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        offer_card_tool, _ = Tool.objects.update_or_create(
            slug="offer-card-printing",
            defaults={
                "name": "Offer Card Printing",
                "description": (
                    "Import product sheets from Excel or enter items manually to generate "
                    "black-and-white multilingual A4 offer cards with auto discount and per-unit pricing."
                ),
                "category": "TOOLS",
                "route_path": "/tools/offer-card-printing",
                "icon": "Printer",
                "required_permission": "tools.offer_card.use",
                "is_active": True,
                "sort_order": 10,
            },
        )

        permission_specs = [
            (
                "portal.dashboard.view",
                "View Dashboard",
                "Access the main portal dashboard and overview.",
                None,
            ),
            (
                "tools.offer_card.use",
                "Use Offer Card Printing",
                "Access Offer Card Printing workspace, Excel import, and A4 PDF printing.",
                offer_card_tool,
            ),
            (
                "users.manage",
                "Manage Users",
                "Create, edit, activate/deactivate authorized store accounts.",
                None,
            ),
            (
                "roles.manage",
                "Manage Roles & Permissions",
                "Create and modify RBAC roles, permissions, and tool access policies.",
                None,
            ),
            (
                "tools.manage",
                "Manage Tool Registry",
                "Register or configure modular portal tools.",
                None,
            ),
        ]

        perms_by_code: dict[str, RBACPermission] = {}
        for code, name, desc, tool in permission_specs:
            perm, _ = RBACPermission.objects.update_or_create(
                code=code,
                defaults={"name": name, "description": desc, "tool": tool},
            )
            perms_by_code[code] = perm

        role_specs = [
            {
                "slug": "super-admin",
                "name": "Super Admin",
                "description": "Full portal authority: manage Store Managers, Store Staff, roles, and all tools.",
                "permissions": list(perms_by_code.values()),
                "tools": [offer_card_tool],
                "is_system": True,
            },
            {
                "slug": "store-manager",
                "name": "Store Manager",
                "description": "Manage Store Staff accounts and access Offer Card Printing.",
                "permissions": [
                    perms_by_code["portal.dashboard.view"],
                    perms_by_code["tools.offer_card.use"],
                    perms_by_code["users.manage"],
                ],
                "tools": [offer_card_tool],
                "is_system": True,
            },
            {
                "slug": "store-staff",
                "name": "Store Staff",
                "description": "Access Dashboard and assigned store tools such as Offer Card Printing.",
                "permissions": [
                    perms_by_code["portal.dashboard.view"],
                    perms_by_code["tools.offer_card.use"],
                ],
                "tools": [offer_card_tool],
                "is_system": True,
            },
            {
                "slug": "viewer",
                "name": "Viewer",
                "description": "Non-staff restricted role (cannot sign in to the store portal).",
                "permissions": [perms_by_code["portal.dashboard.view"]],
                "tools": [],
                "is_system": True,
            },
        ]

        roles_by_slug: dict[str, Role] = {}
        for spec in role_specs:
            role, _ = Role.objects.update_or_create(
                slug=spec["slug"],
                defaults={
                    "name": spec["name"],
                    "description": spec["description"],
                    "is_system": spec["is_system"],
                    "is_active": True,
                },
            )
            role.permissions.set(spec["permissions"])
            role.tools.set(spec["tools"])
            roles_by_slug[spec["slug"]] = role

        self.stdout.write(self.style.SUCCESS("Seeded tools, permissions, and RBAC roles."))

        admin_email = os.getenv("PORTAL_ADMIN_EMAIL", "").strip().lower()
        admin_password = os.getenv("PORTAL_ADMIN_PASSWORD", "")
        if admin_email and admin_password:
            admin_user, created = User.objects.get_or_create(
                email=admin_email,
                defaults={
                    "full_name": "Dhiraj & Sons Administrator",
                    "is_staff": True,
                    "is_superuser": True,
                    "is_active": True,
                    "email_verified": True,
                },
            )
            if created:
                admin_user.set_password(admin_password)
                admin_user.save()
                UserRole.objects.get_or_create(
                    user=admin_user, role=roles_by_slug["super-admin"]
                )
                self.stdout.write(self.style.SUCCESS(f"Created admin user: {admin_email}"))

        if options["with_demo_users"]:
            demo_accounts = [
                (
                    "10001",
                    "admin@dhirajsons.local",
                    "Dhiraj Admin",
                    "DhirajAdmin@2026!",
                    roles_by_slug["super-admin"],
                    True,
                    True,
                ),
                (
                    "10002",
                    "manager@dhirajsons.local",
                    "Dhiraj Store Manager",
                    "DhirajManager@2026!",
                    roles_by_slug["store-manager"],
                    False,
                    False,
                ),
                (
                    "10003",
                    "staff@dhirajsons.local",
                    "Store Counter Staff",
                    "DhirajStaff@2026!",
                    roles_by_slug["store-staff"],
                    False,
                    False,
                ),
            ]
            for emp_id, email, full_name, pwd, role, is_staff, is_super in demo_accounts:
                user, created = User.objects.get_or_create(
                    email=email,
                    defaults={
                        "emp_id": emp_id,
                        "full_name": full_name,
                        "is_staff": is_staff,
                        "is_superuser": is_super,
                        "is_active": True,
                        "email_verified": True,
                    },
                )
                updated_fields = []
                if created:
                    user.set_password(pwd)
                    updated_fields.append("password")
                if not user.email_verified:
                    user.email_verified = True
                    updated_fields.append("email_verified")
                if user.emp_id != emp_id and not User.objects.filter(emp_id=emp_id).exists():
                    user.emp_id = emp_id
                    updated_fields.append("emp_id")
                if updated_fields:
                    user.save()
                UserRole.objects.get_or_create(user=user, role=role)
            self.stdout.write(
                self.style.SUCCESS(
                    "Demo RBAC users ready (admin 10001 / manager 10002 / staff 10003)."
                )
            )
