"""Ensure Windows PostgreSQL client libraries (libpq.dll) are discoverable by psycopg."""
import os
from pathlib import Path


def configure_windows_libpq() -> None:
    if os.name != "nt":
        return

    pg_root = Path(r"C:\Program Files\PostgreSQL")
    if not pg_root.exists():
        return

    for version_dir in sorted(pg_root.iterdir(), reverse=True):
        bin_dir = version_dir / "bin"
        if (bin_dir / "libpq.dll").exists():
            bin_str = str(bin_dir)
            if bin_str not in os.environ.get("PATH", ""):
                os.environ["PATH"] = f"{bin_str};{os.environ.get('PATH', '')}"
            if hasattr(os, "add_dll_directory"):
                try:
                    os.add_dll_directory(bin_str)
                except OSError:
                    pass
            break
