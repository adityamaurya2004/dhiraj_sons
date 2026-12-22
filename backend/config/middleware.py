"""Structured request logging and security headers middleware without DB writes."""
import logging
import time
import uuid
from django.conf import settings
from django.core.cache import cache

request_logger = logging.getLogger("app.requests")
security_logger = logging.getLogger("security")


def get_client_ip(request) -> str:
    """Resolve client IP without trusting spoofable X-Forwarded-For unless proxies are enabled."""
    num_proxies = int(getattr(settings, "REST_FRAMEWORK", {}).get("NUM_PROXIES", 0) or 0)
    if num_proxies > 0 or getattr(settings, "SECURE_PROXY_SSL_HEADER", None):
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if forwarded:
            parts = [p.strip() for p in forwarded.split(",") if p.strip()]
            if parts:
                idx = max(0, len(parts) - max(1, num_proxies))
                return parts[idx][:64]
    return (request.META.get("REMOTE_ADDR") or "unknown")[:64]


class RequestLoggingAndSecurityMiddleware:
    """Attach X-Request-ID, log structured request metrics, and enforce safe headers."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not cache.get("otp:expired:purge:last_run"):
            try:
                from accounts.models import AccountVerificationOTP
                AccountVerificationOTP.purge_expired()
            except Exception:
                pass
            cache.set("otp:expired:purge:last_run", "1", timeout=60)
        raw_req_id = request.headers.get("X-Request-ID", "").strip()
        if raw_req_id and len(raw_req_id) <= 64 and raw_req_id.replace("-", "").isalnum():
            request_id = raw_req_id
        else:
            request_id = uuid.uuid4().hex[:16]

        request.request_id = request_id
        start = time.monotonic()

        response = self.get_response(request)

        duration_ms = round((time.monotonic() - start) * 1000, 2)
        response["X-Request-ID"] = request_id
        response["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"

        if request.path.startswith("/api/"):
            # Never log credentials, query tokens, cookies, or Authorization headers
            user = getattr(request, "user", None)
            actor_label = (
                f"emp:{user.emp_id}"
                if user and getattr(user, "is_authenticated", False) and getattr(user, "emp_id", None)
                else "anon"
            )
            client_ip = get_client_ip(request)
            request_logger.info(
                "request_id=%s method=%s path=%s status=%s duration_ms=%.2f actor=%s ip=%s",
                request_id,
                request.method,
                request.path,
                response.status_code,
                duration_ms,
                actor_label,
                client_ip,
            )

            if response.status_code in (401, 403, 429):
                security_logger.warning(
                    "security_event status=%s method=%s path=%s actor=%s ip=%s request_id=%s",
                    response.status_code,
                    request.method,
                    request.path,
                    actor_label,
                    client_ip,
                    request_id,
                )

        return response
