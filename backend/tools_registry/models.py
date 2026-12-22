from django.core.cache import cache
from django.db import models
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver


class Tool(models.Model):
    """Modular business tool registered in the Dhiraj & Sons portal."""

    slug = models.SlugField(max_length=64, unique=True)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=64, default="TOOLS", db_index=True)
    route_path = models.CharField(max_length=200)
    icon = models.CharField(max_length=64, default="Printer")
    required_permission = models.CharField(max_length=120, blank=True, default="")
    is_active = models.BooleanField(default=True, db_index=True)
    sort_order = models.PositiveIntegerField(default=10)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "name"]
        indexes = [
            models.Index(fields=["is_active", "sort_order"], name="tool_active_sort_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.slug})"


@receiver([post_save, post_delete], sender=Tool)
def invalidate_tool_cache(**_kwargs) -> None:
    cache.delete("tools:active:all")
    cache.delete("rbac:metadata:tools")
