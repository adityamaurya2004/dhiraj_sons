from django.contrib import admin
from .models import Tool


@admin.register(Tool)
class ToolAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "category", "route_path", "required_permission", "is_active", "sort_order")
    list_filter = ("category", "is_active")
    search_fields = ("name", "slug", "description")
    ordering = ("sort_order", "name")
