from django.core.management.base import BaseCommand

from accounts.models import AccountVerificationOTP


class Command(BaseCommand):
    help = "Delete expired account verification OTP records."

    def handle(self, *args, **options):
        deleted = AccountVerificationOTP.purge_expired()
        self.stdout.write(
            self.style.SUCCESS(f"Deleted {deleted} expired account verification OTP(s).")
        )
