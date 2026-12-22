from django.urls import path
from .views import (
    AccessibleToolsListView,
    AllToolsRegistryView,
    OfferCardTranslateView,
    ToolAccessCheckView,
)

urlpatterns = [
    path("", AccessibleToolsListView.as_view(), name="accessible-tools"),
    path("registry/", AllToolsRegistryView.as_view(), name="tools-registry"),
    path(
        "offer-card-printing/translate/",
        OfferCardTranslateView.as_view(),
        name="offer-card-translate",
    ),
    path("<slug:slug>/access/", ToolAccessCheckView.as_view(), name="tool-access-check"),
]
