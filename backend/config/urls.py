import time
from django.contrib import admin
from django.core.cache import cache
from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.urls import include, path

_PROCESS_START = time.monotonic()


def health_check(_request):
    """Lightweight availability, database, and cache readiness probe (no secrets exposed)."""
    db_ok = False
    db_latency_ms = None
    cache_ok = False

    t0 = time.monotonic()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        db_ok = True
        db_latency_ms = round((time.monotonic() - t0) * 1000, 2)
    except DatabaseError:
        db_ok = False

    try:
        cache.set("_health_probe", "ok", timeout=10)
        cache_ok = cache.get("_health_probe") == "ok"
    except Exception:
        cache_ok = False

    healthy = db_ok and cache_ok
    status_code = 200 if healthy else 503
    return JsonResponse(
        {
            "status": "ok" if healthy else "degraded",
            "service": "dhiraj-sons-portal-backend",
            "checks": {
                "database": "ok" if db_ok else "unavailable",
                "cache": "ok" if cache_ok else "unavailable",
            },
            "db_latency_ms": db_latency_ms,
            "uptime_seconds": round(time.monotonic() - _PROCESS_START, 1),
        },
        status=status_code,
    )


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health_check, name="health-check"),
    path("api/auth/", include("accounts.auth_urls")),
    path("api/rbac/", include("accounts.rbac_urls")),
    path("api/tools/", include("tools_registry.urls")),
]
