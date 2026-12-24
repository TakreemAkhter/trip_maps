# Wayfarer's Atlas — Data Pipeline

Simple, zero-cost Medallion-lite pipeline running locally in `.venv`:

```text
Bronze (data/raw/YYYY-MM-DD/...)  ──▶  Silver (Pydantic / alias & temple-family gates / optional Gemini)
                                  ──▶  Gold   (data/atlas.duckdb — append-new via content_hash)
                                  ──▶  Export (public/data/*.json consumed by the web app)
```

## Quick Run (Manual Trigger)

```powershell
# From e:\antigravity_project2\trip_maps
.\.venv\Scripts\python.exe -m pipeline.run_pipeline --mode all
```

Single stages: `--mode seed`, `--mode scrape`, `--mode advisories`, `--mode export`.

## Optional `.env` Secrets (Never Commit)

Copy `.env.example` → `.env`:
- `GEMINI_API_KEY` — Enables hash-cached Gemini extraction on fetched operator pages. Without it, the pipeline runs cleanly using deterministic HTML/RSS parsers.
- `ALERT_WEBHOOK_URL` — Optional Discord or Slack webhook notified immediately on failure.

## Failure Alerts

Any fatal failure:
1. Logs status + error in DuckDB table `pipeline_runs`.
2. Prints a boxed `[ALERT]` banner to console and exits with code `1`.
3. Writes `data/alerts/LATEST_ALERT.txt` and appends to `data/alerts/alerts.log`.
4. Posts to `ALERT_WEBHOOK_URL` if configured.

Non-fatal single-site errors (e.g., one operator timing out) log to `data/alerts/warnings.log` without killing the entire run.

## Optional Future Scheduling (Monthly / Every 2–3 Months)

No cloud infra needed until you want it. To schedule on Windows Task Scheduler later:

```powershell
# Action: Program = e:\antigravity_project2\trip_maps\.venv\Scripts\python.exe
# Arguments       = -m pipeline.run_pipeline --mode all
# Start in        = e:\antigravity_project2\trip_maps
```

On Linux / macOS cron (1st of every 2nd month at 07:00):

```cron
0 7 1 */2 * cd /path/to/trip_maps && ./.venv/bin/python -m pipeline.run_pipeline --mode all
```
