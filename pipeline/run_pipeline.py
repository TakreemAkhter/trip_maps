"""Manual CLI entrypoint for the Wayfarer's Atlas data pipeline.

Usage (from repo root with .venv active):
    python -m pipeline.run_pipeline --mode all
    python -m pipeline.run_pipeline --mode seed
    python -m pipeline.run_pipeline --mode advisories
    python -m pipeline.run_pipeline --mode scrape
    python -m pipeline.run_pipeline --mode export
"""

from __future__ import annotations

import argparse
import sys

from .advisories import fetch_and_store_advisories
from .alerts import clear_latest_alert, emit_failure_alert
from .backfill_stops import backfill_trip_stops
from .config import GEMINI_API_KEY
from .db import connect
from .dedup import deduplicate_trips
from .deep_scrape import deep_scrape_trip_pages
from .export import export_frontend_bundle
from .ingest_extracted import ingest_gemini_extractions
from .scraper import scrape_starter_operators
from .seed_from_json import seed_warehouse


def main() -> int:
    parser = argparse.ArgumentParser(description="Wayfarer's Atlas local DuckDB pipeline")
    parser.add_argument(
        "--mode",
        choices=["seed", "advisories", "scrape", "ingest", "deep", "dedup", "export", "all"],
        default="all",
        help="Pipeline stage(s) to execute (default: all)",
    )
    parser.add_argument(
        "--max-pages",
        type=int,
        default=40,
        help="Max trip-detail pages to fetch during --mode deep (default: 40).",
    )
    parser.add_argument(
        "--all-operators",
        action="store_true",
        help="Scrape all 24 cataloged operators instead of only the 6 starter seeds.",
    )
    parser.add_argument(
        "--data-mode",
        choices=["mock", "live"],
        default="mock",
        help="Label emitted in atlas-meta.json (switch to 'live' once full operator parsers run).",
    )
    args = parser.parse_args()

    print(
        f"[INFO] Wayfarer's Atlas pipeline starting | mode={args.mode} "
        f"| scope={'ALL 24' if args.all_operators else 'STARTER 6'} "
        f"| gemini={'ON' if GEMINI_API_KEY else 'OFF (deterministic fallback)'}"
    )

    con = connect()
    had_failure = False

    try:
        if args.mode in ("seed", "all"):
            stats = seed_warehouse(con)
            print(f"[OK] seed       -> {stats}")

        if args.mode in ("scrape", "all"):
            stats = scrape_starter_operators(con, all_operators=args.all_operators)
            print(f"[OK] scrape     -> {stats}")

        if args.mode in ("ingest", "all"):
            stats = ingest_gemini_extractions(con)
            print(f"[OK] ingest     -> {stats}")

        if args.mode in ("dedup", "ingest", "all"):
            stats = deduplicate_trips(con)
            print(f"[OK] dedup      -> {stats}")

        if args.mode in ("deep",):
            stats = deep_scrape_trip_pages(con, max_pages=args.max_pages)
            print(f"[OK] deep       -> {stats}")

        if args.mode in ("dedup", "ingest", "deep", "all"):
            bf = backfill_trip_stops(con)
            print(f"[OK] backfill   -> {bf}")

        if args.mode in ("advisories", "all"):
            stats = fetch_and_store_advisories(con)
            print(f"[OK] advisories -> {stats}")

        if args.mode in ("export", "all"):
            stats = export_frontend_bundle(con, data_mode=args.data_mode)
            print(f"[OK] export     -> {stats}")

        clear_latest_alert()
        print("[OK] Pipeline completed cleanly.")
    except Exception as exc:
        had_failure = True
        emit_failure_alert(args.mode, exc, details="Check DuckDB table `pipeline_runs` and data/alerts/alerts.log")
    finally:
        con.close()

    return 1 if had_failure else 0


if __name__ == "__main__":
    sys.exit(main())
