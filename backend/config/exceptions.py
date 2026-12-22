"""Centralized DRF exception handler ensuring consistent JSON errors without stack leaks."""
import logging
from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from django.db import DatabaseError, IntegrityError
from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import APIException, Throttled
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

error_logger = logging.getLogger("app.errors")


def custom_exception_handler(exc, context):
    """Normalize DRF, Django validation, and database exceptions into safe JSON responses."""
    response = drf_exception_handler(exc, context)
    request = context.get("request")
    request_id = getattr(request, "request_id", None)

    if response is not None:
        if isinstance(exc, Throttled):
            wait_seconds = int(exc.wait) if exc.wait else None
            payload = {
                "detail": (
                    f"Too many requests. Please try again in {wait_seconds} seconds."
                    if wait_seconds
                    else "Too many requests. Please try again shortly."
                ),
                "code": "rate_limit_exceeded",
            }
            if wait_seconds is not None:
                payload["retry_after"] = wait_seconds
            response.data = payload
        elif isinstance(response.data, dict):
            response.data.setdefault("code", getattr(exc, "default_code", "error"))
        elif isinstance(response.data, list):
            first_msg = str(response.data[0]) if response.data else "Request failed."
            response.data = {
                "detail": first_msg,
                "errors": response.data,
                "code": getattr(exc, "default_code", "error"),
            }
        if request_id and isinstance(response.data, dict):
            response.data["request_id"] = request_id
        return response

    if isinstance(exc, (Http404, ObjectDoesNotExist)):
        return Response(
            {
                "detail": "Requested resource was not found.",
                "code": "not_found",
                **({"request_id": request_id} if request_id else {}),
            },
            status=status.HTTP_404_NOT_FOUND,
        )

    if isinstance(exc, DjangoValidationError):
        detail_msg = exc.messages[0] if getattr(exc, "messages", None) else "Invalid input."
        return Response(
            {
                "detail": detail_msg,
                "code": "validation_error",
                **({"request_id": request_id} if request_id else {}),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    if isinstance(exc, IntegrityError):
        error_logger.warning(
            "Database integrity constraint triggered",
            extra={"request_id": request_id},
            exc_info=False,
        )
        return Response(
            {
                "detail": "A record with conflicting or duplicate details already exists.",
                "code": "conflict",
                **({"request_id": request_id} if request_id else {}),
            },
            status=status.HTTP_409_CONFLICT,
        )

    if isinstance(exc, DatabaseError):
        error_logger.exception(
            "Database error during API request",
            extra={"request_id": request_id},
        )
        return Response(
            {
                "detail": "A temporary database error occurred. Please try again.",
                "code": "database_error",
                **({"request_id": request_id} if request_id else {}),
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    if isinstance(exc, APIException):
        return Response(
            {
                "detail": str(exc.detail),
                "code": getattr(exc, "default_code", "api_error"),
                **({"request_id": request_id} if request_id else {}),
            },
            status=exc.status_code,
        )

    error_logger.exception(
        "Unhandled server exception",
        extra={"request_id": request_id},
    )
    return Response(
        {
            "detail": "An unexpected internal error occurred. Please try again later.",
            "code": "internal_server_error",
            **({"request_id": request_id} if request_id else {}),
        },
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
