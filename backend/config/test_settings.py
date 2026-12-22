"""Test-only settings using in-memory DB when running automated tests without live Postgres."""
import os
from .settings import *  # noqa: F401, F403

os.environ.setdefault("DISABLE_EXTERNAL_TRANSLATE", "1")

ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "dhiraj-sons-test-cache",
    }
}

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
