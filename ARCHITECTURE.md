# Architecture — Wayfarer's Atlas

> **Live Site:** https://trip-maps.akhtertakreem.workers.dev  
> **Companion:** [README.md](./README.md) (setup, manual data refresh, and trade-offs summary)

This document captures **how Wayfarer's Atlas is architected**, the design decisions and trade-offs behind each layer, how LLM reliability and data quality are enforced, and how the app deploys at **$0/month**.

---

## 1. System Goals & Constraints

- **Product Goal:** Replace scattered operator-first tour lists with a **destination-first interactive map of India** curated strictly for solo travelers and friend groups in their 20s–early 30s (zero family tours, zero temple/pilgrimage packages, zero checkout clutter).
- **Engineering Constraints:**
  - **$0/month operating cost** using open-source tooling, local DuckDB, free-tier Gemini API (offline only), and free static edge hosting.
  - **Portfolio-grade reliability:** typed LLM extraction, automated data-quality gates, CI contract checks, and repeatable asset pipelines.
  - **No unnecessary infrastructure:** zero always-on database server, zero backend API, zero exposed browser secrets.

---

## 2. System Overview (Offline Medallion-Lite + Edge Static Serving)

```mermaid
flowchart TB
    subgraph Pipeline["Offline Python Pipeline (Local .venv, $0/mo)"]
        Ops["24 Cataloged Tour Operators"]
        Hazards["Free Hazard Feeds\n(Google News RSS + USGS GeoJSON)"]
        Bronze["Bronze: Immutable Raw Payloads\n(data/raw/YYYY-MM-DD)"]
        Silver["Silver: Gemini Structured ETL\nresponse_schema · 2-Retry Backoff\n3-Model Fallback · Repair Call"]
        DQ["9-Point Data Quality Gate\n(test_data_quality.py)"]
        Gold["Gold: Local DuckDB\nM:N trip_stops · SCD2-lite snapshots\ncontent_hash · llm_cache"]
        Export["Static Exporter\n(export.py)"]
        Ops --> Bronze
        Hazards --> Bronze
        Bronze --> Silver --> DQ --> Gold --> Export
    end

    subgraph Edge["Cloudflare Workers Static Assets ($0/mo)"]
        JSON["public/data/*.json\n(~410 KB read bundle)"]
        Assets["Compressed Map & Postcards\n(3.16 MB total dist/)"]
        CI["Workers Builds CI\nnpm run ci + wrangler deploy"]
        CDN["Global Edge CDN\n(India PoPs · _headers caching)"]
        Export --> JSON
        JSON --> CI
        Assets --> CI
        CI --> CDN
    end

    subgraph Client["Responsive Web PWA (React + TypeScript + Vite)"]
        Map["Hybrid Map Layer\nBase + 10 Lazy LOD Tiles\nSVG Routes · Touch Pinch/Zoom"]
        HUD["Modular Inspector HUD\n6 Core Signals · Circuit Grouping\nCompare Mode"]
        CDN --> Map
        CDN --> HUD
        Map <--> HUD
    end
```

### Why Separate Offline OLAP from Edge Delivery?
A browser cannot query a local `.duckdb` file directly. Treating **DuckDB as the write/analytics source of truth** and exporting compact, **document-shaped static JSON** gives:
- SQL analytics, clean relational modeling, and price/batch history locally.
- Instant, join-free NoSQL-like reads in the browser.
- `$0/mo` hosting with zero database operations and instant global edge caching.

---

## 3. Data Pipeline, AI Reliability & Quality Gates

### 3.1 Medallion-Lite Layers
- **Bronze (`data/raw/`):** Saves raw HTML, RSS XML, and API JSON dated by run. Allows re-parsing when schemas evolve without re-scraping operator websites.
- **Silver (`pipeline/scraper.py`, `pipeline/deep_scrape.py`, `pipeline/schemas.py`):**
  - Enforces typed JSON extraction via Gemini **`response_schema`** mapped directly to Pydantic models (`ExtractedTrip`, `DeepTripDetail`).
  - **Code-first coercion** handles predictable quirks deterministically (`'2 D / 1 N'`, `'solo/friends'`, bare JSON arrays) before spending an extra LLM call.
  - **Targeted LLM repair fallback** runs *only* on items that fail deterministic coercion.
  - **Retry & fallback chain:** 2 retries with backoff (`2s → 5s`) per model, stepping through `gemini-3.5-flash-lite → 2.5-flash → 2.5-flash-lite` to survive transient `503`/`429` spikes.
  - **Hash-gated `llm_cache`:** Unchanged pages are never sent to Gemini twice.
- **Gold (`pipeline/db.py`, `pipeline/backfill_stops.py`):**
  - Local DuckDB warehouse with **content-hash SCD2-lite snapshots** (`trip_snapshots`) — inserts only when a trip is new or its hash changes.
  - Idempotent **`backfill_stops.py`** scans every active trip's title + latest itinerary on each run so multi-stop circuits stay linked to all matching map pins in natural route order (currently **133** active trips across **28** destinations with zero orphan pins).
  - Full audit log in `pipeline_runs`; non-fatal per-site failures log warnings without aborting the entire run.
- **Serving Export (`pipeline/export.py`):** Emits 4 compact JSON bundles consumed by the frontend (`atlas-meta.json`, `destinations.json`, `trips.json`, `advisories.json`).

### 3.2 Real Failure Mode & 3-Layer Hardening
Early deep-scraping matched generic seasonal URL words (`december`, `xmas`, `new`, `year`), causing a *Spiti Valley* listing to pull a *Vietnam* itinerary (`Ho Chi Minh City`). Hardened permanently across 3 layers:
1. **Strict URL token matching (`deep_scrape.py`):** Expanded promo/season `STOP_WORDS`, required **≥1 exact geographic stop match**, and rejected international URLs prior to fetching.
2. **Post-extraction coherence guard:** Rejects mismatched itineraries before writing to DuckDB.
3. **Automated 9-point DQ Gate (`test_data_quality.py`):**
   - Duplicate `trip_key` detection
   - Sane INR price bounds & `est_total_price >= headline_price`
   - Valid duration & URL checks
   - Temple/pilgrimage & family-tour scrub verification
   - **International leak detector** (Vietnam, Bali, Dubai, Baku, Almaty, etc.)
   - **Title/stops ↔ itinerary geographic coherence**
   - **Extreme price-jump alert** (`>120%`)
   - **Zero-trip / orphan map pin check** (fails if any destination pin has 0 standalone or circuit trips)
   - **Missing `trip_stops` link check** (fails if any trip's title/itinerary mentions a known map pin absent from `trip_stops`)

---

## 4. Relational Domain Model (DuckDB)

Designed explicitly around **circuits** and **true door-to-door trip reality** rather than rigid 1:1 listings:

| Table | Purpose & Key Design Choice |
| :--- | :--- |
| **`regions`** | Zoomable geographic clusters (`ladakh`, `himachal`, `uttarakhand`, `east_rajasthan`, `gujarat_rajasthan`, `konkan_goa`, `karnataka_highlands`, `kerala`, `northeast`, `andaman`). |
| **`departure_hubs`** | Active metro starting points (`bengaluru`, `delhi`, `mumbai`, `hyderabad`) rendered as castle icons with waving flags. |
| **`destinations`** | Clickable map nodes with ideal duration, biome/vibe tags, seasonal flags, and food reputation (`food_famous`, `food_style`, `signature_dishes`). |
| **`destination_seasons`** | Month-by-month (`1–12`) `weather_status` and `crowd_level` powering honest best-time filtering. |
| **`hub_reachability`** | Approx. travel hours, mode (`bus`/`train`/`flight`/`flight+ferry`), and round-trip reach cost band from each hub — kept distinct from tour fees. |
| **`operators`** | Catalog of 24 Indian solo/friends operators (pan-India, regional, start model, trust notes). |
| **`trips`** | Includes `trip_scope` (`single_spot` \| `multi_spot_circuit`), `start_type` (`major_hub` \| `gateway_city` \| `on_site`), `is_temple_pilgrimage`, and `audience_pass`. |
| **`trip_stops`** *(M:N)* | **Replaces rigid `1:1 Trip → Destination`:** orders every stop in multi-day circuits so standalone weekend trips (*Munnar 2–3D*) and full circuits (*Kerala 8D*) share the exact same map nodes. |
| **`trip_snapshots`** | Append-only history keyed by `(trip_id, content_hash)` — preserves price/itinerary changes without duplicate bloat. |
| **`live_advisories`** | Free hazard alerts (USGS Earthquakes + Google News RSS) with source URL, timestamp, past-month headline guard, and expiry. |
| **`llm_cache` / `pipeline_runs`** | Quota protection, deterministic re-ingestion, and per-run observability. |

---

## 5. Frontend Map & Performance Strategy

- **Hybrid Layered Map (`src/components/AtlasMap.tsx`):**
  - Sunlit pixel-art India base map (`1024×1024`) with intact northern borders & islands.
  - **Progressive Regional LOD:** 10 coordinate-matched `1024×1024` regional detail tiles lazy-loaded *only* when `zoom >= 1.25` and overlapping the viewport, crossfading smoothly (`zoom 1.32 → 1.74`) with feathered edge masks.
  - **Non-duplicated vector landmarks (`MapGeoDetails.tsx`):** Waterfalls and mountain passes fade in at `zoom >= 1.55` without drawing clashing river lines over the painted map.
  - **Full gesture support:** Mouse wheel zoom, drag-to-pan, and multi-touch **pinch-to-zoom** anchored to the finger midpoint (works smoothly on iOS/Android, including when pinching across pins).
  - **Lightweight ambient motion:** Pure CSS curved ocean waves and closed-loop patrolling boats (`prefers-reduced-motion` compliant).
- **Asset Optimization:** Re-encoded postcards (`960×540 q84`) and older regional tiles (`1024×1024 q84`) — cut total production `dist/` from **`10.55 MB → 3.16 MB` (-70%)** with crisp visual fidelity preserved.
- **PWA Shell:** Network-first service worker (`public/sw.js`) caches the app shell for offline fallback while always pulling fresh trip JSON when online.

---

## 6. Deployment, Caching & Cost Strategy

- **Host:** **Cloudflare Workers Static Assets** (`wrangler.jsonc`, `"not_found_handling": "single-page-application"`, no Worker script entry point).
  - **Cost:** `$0/month` — static asset requests, storage, and bandwidth are free and unlimited on Cloudflare's free tier (up to 20,000 files, 25 MiB/file; this app ships 28 files, max ~290 KB).
  - **Performance:** Global edge PoPs including India (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai) with HTTP/3 and Brotli.
- **Cache Policy (`public/_headers`):**
  - `/assets/*` → `public, max-age=2592000` (30 days for instant repeat loads)
  - `/data/*` & `/sw.js` → `public, max-age=300, must-revalidate` (5 min so refreshed trips appear quickly)
  - Security headers (`nosniff`, `DENY`, `strict-origin-when-cross-origin`)
- **CI/CD & Data Refresh Flow:**
  1. Run offline Python/DuckDB/Gemini refresh locally (manual, every 1–3 months).
  2. Verify `[DQ PASS]` (`pipeline/test_data_quality.py`) and `npm run ci` (`validate-data.mjs` + `tsc --noEmit` + `vite build`).
  3. Commit & push updated `public/data/*.json` to `main`.
  4. **Cloudflare Workers Builds** automatically runs `npm run ci` and deploys `dist/` via `npx wrangler deploy`.
- **Scaling Escape Hatch:** Reserved `$100` cloud credits are intentionally untouched. Only needed later if (a) unattended scraping gets blocked on free runners (small scheduled Cloud Run Job), or (b) future multi-user features require a live backend/database.

---

## 7. Key Architectural Trade-Offs

| Area | Chosen | Rejected / Deferred | Rationale |
| :--- | :--- | :--- | :--- |
| **Database** | Local DuckDB → Static JSON | Postgres / MongoDB / GraphQL | Zero server cost, SQL analytical power, fast nested browser reads for a read-only app. |
| **AI Placement** | Offline ETL only | Browser-side LLM calls | Instant UX, zero key exposure, hash-cached free-tier usage. |
| **Platform** | Responsive Web PWA | Native Android app (v1) | Zero install friction for sharing links in friend groups; larger desktop comparison canvas. |
| **Hosting** | Cloudflare Workers Static Assets | Cloud VM / paid storage egress | Unlimited free static requests, stronger India edge speed, saves cloud credits. |
| **Trip Model** | M:N `trip_stops` + `start_type` | `1:1 Trip → Destination` | Accurately represents both standalone weekend trips and multi-day combined circuits. |
