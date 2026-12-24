"""Central configuration, paths, and domain normalization constants."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")

DATA_DIR = REPO_ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
ALERTS_DIR = DATA_DIR / "alerts"
DB_PATH = DATA_DIR / "atlas.duckdb"
OPERATORS_CATALOG_PATH = DATA_DIR / "operators_catalog.json"
PUBLIC_DATA_DIR = REPO_ROOT / "public" / "data"

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
GEMINI_FALLBACK_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite")
ALERT_WEBHOOK_URL = os.getenv("ALERT_WEBHOOK_URL", "").strip()
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_APP_PASSWORD = os.getenv("SMTP_APP_PASSWORD", "").strip()
ALERT_EMAIL_TO = os.getenv("ALERT_EMAIL_TO", "").strip()

HTTP_USER_AGENT = "WayfarersAtlasBot/0.1 (personal non-commercial travel map aggregator)"
HTTP_TIMEOUT = 15.0

STARTER_OPERATORS = ["zotrips", "wanderon", "justwravel", "tripcat", "nammatrip", "chalohoppo"]

# Normalized city/destination aliases (grounded in india-group-travel-domain skill)
CITY_ALIASES: dict[str, str] = {
    "bangalore": "bengaluru",
    "blr": "bengaluru",
    "bombay": "mumbai",
    "bom": "mumbai",
    "del": "delhi",
    "new delhi": "delhi",
    "hyd": "hyderabad",
    "cochin": "kochi",
    "ernakulam": "kochi",
    "cherrapunjee": "cherrapunji",
    "sohra": "cherrapunji",
    "swaraj dweep": "havelock",
    "havelock island": "havelock",
    "shaheed dweep": "neil",
    "neil island": "neil",
    "sri vijaya puram": "port_blair",
    "port blair": "port_blair",
    "alappuzha": "alleppey",
}

# Hard exclusion keywords for temple/pilgrimage-focused listings
TEMPLE_EXCLUDE_KEYWORDS = (
    "chardham",
    "char dham",
    "do dham",
    "kedarnath yatra",
    "badrinath yatra",
    "tirupati",
    "vaishno devi",
    "jyotirlinga",
    "sabarimala",
    "shirdi",
    "dharmasthala",
    "kukke subramanya",
    "kashi vishwanath yatra",
    "ayodhya pilgrimage",
    "pilgrimage tour",
    "temple tour",
    "darshan package",
)

# Hard exclusion keywords for family/kids-specific tours
FAMILY_EXCLUDE_KEYWORDS = (
    "family package",
    "family tour",
    "kids special",
    "senior citizen",
    "honeymoon package",
    "school picnic",
    "corporate outing only",
)


def normalize_place(raw: str) -> str:
    key = raw.strip().lower()
    return CITY_ALIASES.get(key, key.replace(" ", "_"))


def is_temple_pilgrimage(title: str, description: str = "") -> bool:
    haystack = f"{title} {description}".lower()
    return any(kw in haystack for kw in TEMPLE_EXCLUDE_KEYWORDS)


def passes_audience_gate(title: str, description: str = "") -> bool:
    haystack = f"{title} {description}".lower()
    return not any(kw in haystack for kw in FAMILY_EXCLUDE_KEYWORDS)
