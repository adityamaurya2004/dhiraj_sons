"""Cache-backed DRF throttles (LocMemCache in single-node/dev, Redis-ready via CACHES)."""
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle, UserRateThrottle


class IPAnonRateThrottle(AnonRateThrottle):
    scope = "anon"


class AuthenticatedUserRateThrottle(UserRateThrottle):
    scope = "user"


class LoginAttemptRateThrottle(SimpleRateThrottle):
    """Strict IP-based rate limit for login attempts to mitigate brute-force attacks."""

    scope = "login"

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class PasswordResetRateThrottle(SimpleRateThrottle):
    """Strict IP-based rate limit for forgot/reset password & verification requests."""

    scope = "password_reset"

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class TokenRefreshRateThrottle(SimpleRateThrottle):
    scope = "token_refresh"

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class TranslationBurstRateThrottle(UserRateThrottle):
    """Protect the stateless translation endpoint from excessive batch calls."""

    scope = "translate"
