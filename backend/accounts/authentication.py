import time
from django.conf import settings
from django.core.cache import cache
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken


class CookieJWTAuthentication(JWTAuthentication):
    """Authenticate via Authorization Bearer header or HttpOnly access cookie.

    Enforces:
    - Tab-session isolation (`tab_id` claim == `X-Tab-Session` header)
    - Immediate cache-backed logout revocation (`tab_revoked:{sid}`)
    - Sliding inactivity timeout (`tab_session:{sid}` in cache)
    - Active/verified status and token_version (`tv`) revocation on password/role changes
    """

    def authenticate(self, request):
        header = self.get_header(request)
        if header is not None:
            raw_token = self.get_raw_token(header)
        else:
            raw_token = request.COOKIES.get(settings.JWT_ACCESS_COOKIE_NAME)

        if not raw_token:
            return None

        try:
            validated_token = self.get_validated_token(raw_token)
            token_tab_id = validated_token.get("tab_id")
            if token_tab_id:
                request_tab_id = request.headers.get("X-Tab-Session", "").strip()
                if request_tab_id != str(token_tab_id):
                    return None

            session_key = token_tab_id or validated_token.get("sid")
            if session_key:
                if cache.get(f"tab_revoked:{session_key}"):
                    return None
                if validated_token.get("idle_track"):
                    timeout_s = getattr(
                        settings, "PORTAL_INACTIVITY_TIMEOUT_SECONDS", 1800
                    )
                    last_seen = cache.get(f"tab_session:{session_key}")
                    now = time.time()
                    if last_seen is None or (now - float(last_seen)) > timeout_s:
                        return None
                    if (now - float(last_seen)) >= 30:
                        cache.set(
                            f"tab_session:{session_key}", now, timeout=timeout_s
                        )

            user = self.get_user(validated_token)
            if not user.is_active or not user.email_verified:
                return None

            token_version = validated_token.get("tv", 1)
            if int(token_version) != int(getattr(user, "token_version", 1)):
                return None

            return user, validated_token
        except (InvalidToken, AuthenticationFailed, ValueError, TypeError):
            return None
