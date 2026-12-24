"""Strict Pydantic extraction schemas + code-first coercion helpers.

Code resolves predictable quirks deterministically first (e.g. '2 D / 1 N',
'solo/friends', '₹12,999/-'). Only genuinely ambiguous fields get flagged for
the targeted Gemini structured-repair fallback.
"""

from __future__ import annotations

import re
from typing import Any

from pydantic import BaseModel, Field


class ExtractedTrip(BaseModel):
    title: str = Field(description="Trip title or destination route name")
    days: int | None = Field(default=None, description="Total trip days as an integer, or null if unlisted")
    nights: int | None = Field(default=None, description="Total trip nights as an integer, or null if unlisted")
    headline_price_inr: int | None = Field(
        default=None, description="Advertised starting price in INR integer, or null if unlisted"
    )
    start_city: str | None = Field(default=None, description="Departure hub or gateway city name if listed")
    stops: list[str] = Field(default_factory=list, description="Key Indian destination/city names visited")
    is_temple_pilgrimage: bool = Field(
        default=False, description="True ONLY if primary purpose is religious pilgrimage / temple hopping"
    )
    audience_pass: bool = Field(
        default=True,
        description="True for 20s/early 30s solo, bachelors, or friends group trips; False for family/kids/senior/honeymoon",
    )


class ExtractedTripsPayload(BaseModel):
    sample_trips: list[ExtractedTrip] = Field(default_factory=list)


class DeepBatchDate(BaseModel):
    date: str = Field(description="Upcoming departure date in YYYY-MM-DD format")
    status: str = Field(default="open", description="open, filling_fast, or waitlist")
    price_override: int | None = Field(default=None, description="Price in INR if batch differs from base")


class DeepItineraryDay(BaseModel):
    day: int
    title: str
    summary: str


class DeepTripDetail(BaseModel):
    title: str | None = None
    days: int | None = None
    nights: int | None = None
    headline_price_inr: int | None = None
    gst_included: bool | None = None
    sharing_tier: str | None = None
    start_city: str | None = None
    pickup_points: list[str] = Field(default_factory=list)
    meals_summary: str | None = None
    inclusions: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)
    upcoming_batches: list[DeepBatchDate] = Field(default_factory=list)
    itinerary: list[DeepItineraryDay] = Field(default_factory=list)
    group_size_min: int | None = None
    group_size_max: int | None = None


def parse_days_nights(raw_days: Any, raw_nights: Any = None) -> tuple[int | None, int | None, bool]:
    """Return (days, nights, resolved_cleanly)."""
    if isinstance(raw_days, int) and 1 <= raw_days <= 30:
        n = raw_nights if isinstance(raw_nights, int) and 0 <= raw_nights <= raw_days else max(0, raw_days - 1)
        return raw_days, n, True
    if raw_days is None:
        return None, None, True
    if isinstance(raw_days, str):
        text = raw_days.strip().upper()
        # Match patterns like "2 D / 1 N", "6N/7D", "7 DAYS 6 NIGHTS"
        d_match = re.search(r"(\d{1,2})\s*D(?:AYS?)?", text)
        n_match = re.search(r"(\d{1,2})\s*N(?:IGHTS?)?", text)
        if d_match:
            d = int(d_match.group(1))
            n = int(n_match.group(1)) if n_match else max(0, d - 1)
            if 1 <= d <= 30 and 0 <= n <= d:
                return d, n, True
        num_only = re.fullmatch(r"\d{1,2}", text)
        if num_only:
            d = int(num_only.group(0))
            if 1 <= d <= 30:
                return d, max(0, d - 1), True
    return None, None, False


def parse_price_inr(raw_price: Any) -> tuple[int | None, bool]:
    """Return (price_inr, resolved_cleanly)."""
    if raw_price is None:
        return None, True
    if isinstance(raw_price, (int, float)):
        val = int(round(raw_price))
        if 500 <= val <= 350000:
            return val, True
        return None, False
    if isinstance(raw_price, str):
        clean = raw_price.lower().replace(",", "").replace("₹", "").replace("rs.", "").replace("rs", "").strip()
        k_match = re.search(r"(\d+(?:\.\d+)?)\s*k\b", clean)
        if k_match:
            val = int(round(float(k_match.group(1)) * 1000))
            return (val, True) if 500 <= val <= 350000 else (None, False)
        digits = re.search(r"(\d{3,6})", clean)
        if digits:
            val = int(digits.group(1))
            return (val, True) if 500 <= val <= 350000 else (None, False)
    return None, False


def parse_audience_bool(raw_val: Any) -> tuple[bool | None, bool]:
    """Return (audience_pass, resolved_cleanly)."""
    if isinstance(raw_val, bool):
        return raw_val, True
    if isinstance(raw_val, str):
        low = raw_val.strip().lower()
        if any(k in low for k in ("family", "kids", "child", "senior", "honeymoon", "couple only")):
            return False, True
        if any(k in low for k in ("solo", "friend", "youth", "backpack", "bachelor", "group", "all", "true", "yes")):
            return True, True
        if low in ("false", "no"):
            return False, True
    return None, False


def coerce_extracted_trip(raw: dict[str, Any]) -> tuple[ExtractedTrip | None, bool]:
    """Attempt deterministic coercion first. Returns (trip, needs_llm_repair)."""
    title = str(raw.get("title") or "").strip()
    if not title:
        return None, False

    days, nights, days_ok = parse_days_nights(raw.get("days"), raw.get("nights"))
    price, price_ok = parse_price_inr(raw.get("headline_price_inr"))
    aud, aud_ok = parse_audience_bool(raw.get("audience_pass"))

    temple_raw = raw.get("is_temple_pilgrimage")
    temple = temple_raw if isinstance(temple_raw, bool) else str(temple_raw).strip().lower() in ("true", "yes", "1")

    stops_raw = raw.get("stops")
    stops = [str(s).strip() for s in stops_raw] if isinstance(stops_raw, list) else []

    needs_repair = not (days_ok and price_ok and aud_ok)
    trip = ExtractedTrip(
        title=title,
        days=days,
        nights=nights,
        headline_price_inr=price,
        start_city=str(raw["start_city"]).strip() if raw.get("start_city") else None,
        stops=stops,
        is_temple_pilgrimage=temple,
        audience_pass=True if aud is None else aud,
    )
    return trip, needs_repair
