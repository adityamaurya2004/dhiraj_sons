from rest_framework import serializers
from .models import Tool


class ToolSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tool
        fields = [
            "id",
            "slug",
            "name",
            "description",
            "category",
            "route_path",
            "icon",
            "required_permission",
            "is_active",
            "sort_order",
        ]
