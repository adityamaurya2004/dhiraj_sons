from django.core.cache import cache
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasRBACPermission
from accounts.throttles import TranslationBurstRateThrottle
from .models import Tool
from .serializers import ToolSerializer
from .translator import translate_product_names


def _get_cached_active_tools() -> list[Tool]:
    cached = cache.get("tools:active:all")
    if cached is None:
        cached = list(Tool.objects.filter(is_active=True).order_by("sort_order", "name"))
        cache.set("tools:active:all", cached, timeout=300)
    return cached


class AccessibleToolsListView(APIView):
    """Return active tools the authenticated user is authorized to use."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        tools = request.user.get_accessible_tools()
        serializer = ToolSerializer(tools, many=True)
        return Response({"tools": serializer.data})


class ToolAccessCheckView(APIView):
    """Verify RBAC authorization for a specific tool slug."""

    permission_classes = [IsAuthenticated]

    def get(self, request, slug: str):
        active_tools = _get_cached_active_tools()
        tool = next((t for t in active_tools if t.slug == slug), None)
        if tool is None:
            tool = get_object_or_404(Tool, slug=slug, is_active=True)
        if not request.user.has_tool_access(tool):
            return Response(
                {
                    "authorized": False,
                    "detail": "You do not have permission to access this tool.",
                    "tool_slug": slug,
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(
            {
                "authorized": True,
                "tool": ToolSerializer(tool).data,
            }
        )


class OfferCardTranslateView(APIView):
    """Stateless English -> Hindi & Gujarati translation helper for Offer Card Printing."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [TranslationBurstRateThrottle]

    def post(self, request):
        active_tools = _get_cached_active_tools()
        tool = next(
            (t for t in active_tools if t.slug == "offer-card-printing"), None
        )
        if tool is None:
            tool = get_object_or_404(
                Tool, slug="offer-card-printing", is_active=True
            )
        if not request.user.has_tool_access(tool):
            return Response(
                {"detail": "You do not have permission to access Offer Card Printing."},
                status=status.HTTP_403_FORBIDDEN,
            )

        items = request.data.get("items", [])
        if not isinstance(items, list):
            return Response(
                {"detail": "'items' must be a list of product names."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(items) > 100:
            return Response(
                {"detail": "Please translate at most 100 product names per batch."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not all(isinstance(x, str) for x in items):
            return Response(
                {"detail": "Every item in 'items' must be a string."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        translations = translate_product_names(items)
        return Response({"translations": translations})


class AllToolsRegistryView(APIView):
    """Admin endpoint to inspect or create modular tools in the registry."""

    permission_classes = [IsAuthenticated, HasRBACPermission]
    required_permission = "tools.manage"

    def get(self, request):
        tools = Tool.objects.all()
        return Response({"tools": ToolSerializer(tools, many=True).data})

    def post(self, request):
        serializer = ToolSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            tool = serializer.save()
        return Response(ToolSerializer(tool).data, status=status.HTTP_201_CREATED)
