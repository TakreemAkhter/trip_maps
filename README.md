# Wayfarer's Atlas

**Live site:** https://trip-maps.akhtertakreem.workers.dev · **Architecture deep-dive:** [ARCHITECTURE.md](./ARCHITECTURE.md)

A **destination-first interactive map of India** for solo travelers and friend groups in their 20s and early 30s — built with a sunlit GBA/DS pixel-art overworld, zero backend servers, and an offline **DuckDB + Gemini** Medallion-lite data pipeline.

Instead of Googling scattered operator sites (ZoTrips/Zostel, JustWravel, Capture A Trip, ChaloHoppo, NammaTrip, etc.) and comparing apples to oranges, you search **by place on the map**, check season/crowd/disruption signals, compare true estimated costs (+5% GST, sharing tier, and reachability from your city), and inspect full day-by-day itineraries side by side.

> Strictly curated for **20s–early 30s solo & friends groups** — zero family tours, zero temple/pilgrimage packages, zero checkout/monetization clutter.

---

## Key Features

- **Live disaster & safety news:** Regional disruption alerts sourced from **USGS Earthquakes** and **Google News RSS** (storms, floods, landslides, protests, roadblocks) with source links and past-month filtering.
- **Month switcher & best time to visit:** Pick the month you're traveling to see honest weather (`Peak` / `Mixed` / `Off-Season`) and crowd levels directly on the map, plus a **Best Time** filter.
- **Distance & how to reach from major cities:** Select your starting hub (**Bengaluru, Delhi, Mumbai, Hyderabad**) to see travel time, mode (flight/train/bus/ferry), and estimated round-trip reach cost separately from the tour fee.
- **Side-by-side operator cost comparison:** Compare 2–3 trips across operators with true estimated totals (base fee, sharing tier, `+5% GST`, reach cost, inclusions/exclusions, and day-by-day itineraries).
- **Solo, adventure & vibe filters:** Filter trips by travel style (`Solo`, `Adventure`, `Friends`, `Coast`, `Peaks`, `Road Trip`, `Islands`, `Offbeat`) — with multi-stop circuits highlighted straight on the map.
- **Local food recommendations:** Highlights food-famous destinations with regional culinary styles and signature dishes.

---

## Live Architecture

The core design decision is **separating an offline AI/OLAP pipeline from a $0/mo static edge frontend**:

```mermaid
flowchart LR
    subgraph Offline["Offline Pipeline (Local Python + .venv)"]
        A["24 Cataloged Operators\n+ USGS / Google News RSS"] --> B["Bronze: Raw HTML / XML\n(data/raw/YYYY-MM-DD)"]
        B --> C["Silver: Gemini Structured ETL\nresponse_schema + Pydantic\n2-Retry Backoff & 3-Model Fallback"]
        C --> D["Targeted LLM Repair\n+ Geo-Coherence Reject Guard"]
        D --> E["Gold: Local DuckDB\nM:N trip_stops · SCD2-lite\ncontent_hash · llm_cache"]
        E --> F["9-Point DQ Gate\ntest_data_quality.py"]
    end

    subgraph Edge["Static Delivery ($0/mo)"]
        F -->|"export.py"| G["public/data/*.json\n(~410 KB)"]
        G -->|"git push main"| H["Cloudflare Workers Builds\nnpm run ci"]
        H --> I["Global Edge CDN\nReact + Vite + PWA"]
    end
```

---

## Engineering & AI Reliability Highlights

What makes this more than a static map demo:

1. **Resilient LLM Structured Extraction (`pipeline/scraper.py`, `pipeline/schemas.py`)**
   - Uses Gemini `response_schema` paired with **Pydantic deterministic coercion** (normalizing messy strings like `'2 D / 1 N'` or `'solo/friends'` in code first).
   - **2 retries with backoff (`2s → 5s`)** and a **3-model fallback chain** (`gemini-3.5-flash-lite → 2.5-flash → 2.5-flash-lite`) to survive free-tier `503` spikes.
   - When deterministic coercion still fails, falls back to a **targeted structured LLM repair call** rather than dropping the record silently.
   - Hash-gated **`llm_cache`** table in DuckDB avoids paying/burning quota twice on unchanged pages.

2. **Real-World Failure Mode Caught & Hardened (`pipeline/deep_scrape.py`, `pipeline/test_data_quality.py`)**
   - An early URL matcher matched seasonal tokens (`december`, `xmas`, `new`, `year`) and attached a *Vietnam* itinerary (`Ho Chi Minh City`) to a *Spiti Valley* listing.
   - Fixed with a **3-layer defense**:
     1. Strict `STOP_WORDS` + **≥1 exact geographic stop token** required + international URL blocklist before fetching.
     2. Post-extraction **geo-coherence reject guard** before writing to DuckDB.
     3. **7-point automated Data Quality gate** (`test_data_quality.py`), including international leak detection, title/stop ↔ itinerary coherence, and extreme price-jump warnings (`>120%`).

3. **Domain-Accurate Relational Data Model (`pipeline/db.py`, `pipeline/dedup.py`)**
   - **Many-to-many `trip_stops`** (never `1:1 Trip → Destination`) so both 2–3 day weekend trips (*Wayanad*, *Varkala*, *Alleppey*, *Munnar*) and 8-day combined circuits render cleanly on the same zoomable nodes.
   - **Explicit `start_type` (`major_hub` vs. `gateway_city` vs. `on_site`)** separating metro departures (`BLR`, `DEL`, `BOM`, `HYD`) from regional launch towns (*Shimla*, *Kochi*, *Port Blair*, *Leh*).
   - **Append-new-only `trip_snapshots`** keyed on `content_hash` (SCD2-lite) tracks real price/batch changes without duplicating rows across runs.
   - **Pan-India fuzzy deduplicator** collapsing overlapping packages per operator, edition bucket, duration, and stop set.

4. **Progressive Regional LOD Map (`src/components/AtlasMap.tsx`)**
   - Crisp pixel-art India base map (`1024×1024`) layered with **10 lazy-loaded, coordinate-matched regional high-res tiles** that crossfade in at `zoom >= 1.25` via `.region-lod-fade` edge masks.
   - Dynamic hover-to-update pin pricing, curved SVG ocean waves, smooth closed-oval sailing boats, waving hub castle flags, and mobile-first draggable bottom sheet (`prefers-reduced-motion` compliant).

5. **Automated Guardrails (`.github/workflows/ci.yml`, `scripts/validate-data.mjs`)**
   - `npm run ci` validates JSON schema/foreign keys, runs `tsc --noEmit`, and executes the Vite production build on every push and Cloudflare deploy.

---

## Key Architectural Trade-Offs

| Decision | Choice | Why Not the Alternative? |
| :--- | :--- | :--- |
| **Database** | Local **DuckDB** (OLAP) → static nested **JSON** | Gives SQL analytics, clean M:N joins, and instant NoSQL-like browser reads at **$0/mo** — no Postgres, MongoDB, or GraphQL server needed for a read-only discovery app. |
| **Hosting** | **Cloudflare Pages** ($0/mo) | Unlimited free bandwidth, strong India edge PoPs, Brotli/HTTP3, custom `_headers`, and free private/public GitHub repo support. Beats burning cloud credits on static egress. |
| **Platform** | **Responsive Web PWA** | Instant WhatsApp link-sharing for friend groups + larger desktop canvas for comparing itineraries; installable on Android/iOS with zero Play Store friction. |
| **AI Placement** | **Offline ETL only** (never client-side) | Keeps latency instant, cost at `$0`, and API keys completely off the browser and public repo. |

---

## Repository Structure

```text
.
├── src/                    # React + TypeScript + Vite + Tailwind v4 frontend
│   ├── components/         # AtlasMap, LocationPanel, TripModals, TopHudBar, PixelSprites
│   ├── lib/                # Formatting & optional muted-by-default Web Audio SFX
│   └── types/              # Locked frontend data contract types
├── public/
│   ├── assets/             # Base map, 10 regional LOD tiles, 6 postcards (compressed)
│   ├── data/               # Exported static JSON consumed by the app (~410 KB)
│   ├── _headers            # Cloudflare Pages cache & security headers
│   ├── manifest.webmanifest
│   └── sw.js               # Network-first PWA offline shell cache
├── pipeline/               # Python ETL, DuckDB warehouse, Gemini extraction & DQ suite
│   ├── run_pipeline.py     # Manual CLI entrypoint
│   ├── db.py               # DuckDB schema (trip_stops, trip_snapshots, llm_cache)
│   ├── scraper.py          # Operator extraction + retry/fallback/repair
│   ├── deep_scrape.py      # Deep URL matcher, batch dates, pickup points & itineraries
│   ├── advisories.py       # USGS earthquakes + Google News RSS (past-month guard)
│   ├── dedup.py            # Pan-India overlapping circuit deduplicator
│   ├── schemas.py          # Pydantic schemas & code-first coercion
│   ├── export.py           # DuckDB -> public/data/*.json exporter
│   └── test_data_quality.py # 9-point automated DQ gate
├── data/
│   └── operators_catalog.json  # Curated catalog of 24 Indian group-trip operators
└── scripts/
    └── validate-data.mjs   # CI foreign-key & contract validator
```

> Local-only files intentionally excluded via `.gitignore`: `.env`, `*.duckdb`, `data/raw/`, `data/cache/`, `data/alerts/`.

---

## Local Development

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run ci       # validate:data && typecheck && production build
```

---

## Manual Data Refresh → Live Site Workflow

Refreshes are run **manually from your laptop** (every 1–3 months) — no paid cron infrastructure needed.

### 1. One-time Python environment setup

```powershell
python -m venv .venv
.\.venv\Scripts\pip.exe install -r pipeline\requirements.txt
```

Create a local `.env` file (never committed):

```env
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite
# Optional local failure email alerts (Gmail App Password):
# ALERT_EMAIL_TO=...
# ALERT_SMTP_USER=...
# ALERT_SMTP_PASS=...
```

### 2. Run a refresh locally

```powershell
# Full refresh across all 24 operators + advisories + dedup + JSON export
.\.venv\Scripts\python.exe -m pipeline.run_pipeline --mode all --all-operators --data-mode live

# Fetch deeper trip-page details (exact URLs, batch dates, pickups, itineraries)
.\.venv\Scripts\python.exe -m pipeline.run_pipeline --mode deep --max-pages 40
.\.venv\Scripts\python.exe -m pipeline.run_pipeline --mode dedup --data-mode live
.\.venv\Scripts\python.exe -m pipeline.run_pipeline --mode export --data-mode live

# Verify the 7-point Data Quality gate passes
.\.venv\Scripts\python.exe -m pipeline.test_data_quality

# Verify frontend contract, types & build
npm run ci
```

*(Individual stages are also supported: `--mode seed`, `scrape`, `ingest`, `deep`, `dedup`, `advisories`, `export`.)*

### 3. How the refreshed data reaches your live website

Your laptop **never connects directly to Cloudflare**. It simply exports 4 updated JSON files into `public/data/`, and Git triggers the deploy automatically:

```bash
git add public/data/
git commit -m "chore(data): refresh trip batches and advisories"
git push origin main
```

1. **GitHub** receives the updated `public/data/*.json` commit on `main`.
2. **Cloudflare Pages** detects the push automatically, runs `npm run ci`, and publishes `dist/` to its global edge CDN in ~30 seconds.
3. Because `public/_headers` sets `Cache-Control: public, max-age=300` on `/data/*`, visitors see updated prices, dates, and advisories within 5 minutes while static map images stay cached for 30 days.

*(Optional direct deploy without Git push: `npx wrangler pages deploy dist --project-name=wayfarers-atlas`.)*

---

## Cloudflare Deployment Setup (Workers Static Assets, $0/mo)

1. Push this repo to GitHub.
2. In **Cloudflare Dashboard → Workers & Pages → + Create application → From Git repository → Continue with GitHub**, select the repo.
3. Configure:
   - **Build command:** `npm run ci`
   - **Deploy command:** `npx wrangler deploy` *(reads `wrangler.jsonc`, which serves `./dist` as static assets)*
   - **Preview command:** `npx wrangler preview` *(satisfies the form; stays unused while Preview builds is OFF)*
   - **Environment variables:** *(none needed — Gemini runs strictly offline)*
4. Deploy. Every push to `main` validates data, builds, and updates your live `*.workers.dev` HTTPS PWA automatically. *(And `public/_headers` is honored automatically for 30-day asset caching and 5-minute JSON freshness.)*

---

## Current Dataset Snapshot

- **4** major departure hubs (`Bengaluru`, `Delhi`, `Mumbai`, `Hyderabad`)
- **10** zoomable regions with coordinate-matched high-res LOD tiles
- **28** curated destinations across mainland India & Andaman Islands
- **24** cataloged operators (`16` active in latest static-HTML pass)
- **133** deduplicated solo/friends trips · **12** regional disruption advisories
