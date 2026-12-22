"""Startup environment validation for Dhiraj & Sons Tools Portal."""
import logging
import os
from django.core.exceptions import ImproperlyConfigured

security_logger = logging.getLogger("security")


def validate_runtime_environment(
    *,
    debug: bool,
    secret_key: str,
    allowed_hosts: list[str],
    db_password: str,
    db_host: str,
) -> None:
    """Validate critical environment variables at startup without leaking secrets."""
    insecure_prefixes = ("dev-", "change-this")
    if not debug:
        if not secret_key or len(secret_key) < 32 or secret_key.startswith(insecure_prefixes):
            raise ImproperlyConfigured(
                "DJANGO_SECRET_KEY must be a strong random key (>=32 chars) when DJANGO_DEBUG=False."
            )
        if not allowed_hosts or "*" in allowed_hosts:
            raise ImproperlyConfigured(
                "DJANGO_ALLOWED_HOSTS must specify explicit hostnames (no wildcard '*') in production."
            )
        if not db_password:
            raise ImproperlyConfigured(
                "DB_PASSWORD must be configured in the environment when DJANGO_DEBUG=False."
            )
        if not db_host:
            raise ImproperlyConfigured(
                "DB_HOST must be configured in the environment when DJANGO_DEBUG=False."
            )
    else:
        if secret_key.startswith(insecure_prefixes):
            security_logger.warning(
                "Using development DJANGO_SECRET_KEY; set a unique strong key before deploying."
            )
