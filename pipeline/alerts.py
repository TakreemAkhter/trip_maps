"""Simple, unmistakable failure alerting (console + alert file + optional webhook)."""

from __future__ import annotations

import datetime as dt
import smtplib
import traceback
from email.message import EmailMessage

import httpx

from .config import ALERTS_DIR, ALERT_EMAIL_TO, ALERT_WEBHOOK_URL, SMTP_APP_PASSWORD, SMTP_USER


def _utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def emit_failure_alert(stage: str, error: Exception | str, details: str = "") -> None:
    """Log failure loudly, write data/alerts/LATEST_ALERT.txt, and ping webhook if set."""
    ALERTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = _utc_now_iso()
    err_text = str(error)
    tb = traceback.format_exc() if isinstance(error, Exception) else ""
    if tb.strip() == "NoneType: None":
        tb = ""

    report_lines = [
        "=" * 68,
        f"[ALERT] WAYFARER'S ATLAS PIPELINE FAILURE — {stage.upper()}",
        f"Timestamp (UTC): {ts}",
        f"Error: {err_text}",
    ]
    if details:
        report_lines.append(f"Details: {details}")
    if tb:
        report_lines.extend(["--- Traceback ---", tb.strip()])
    report_lines.append("=" * 68)
    report = "\n".join(report_lines)

    # 1. Loud console output
    print(f"\n{report}\n", flush=True)

    # 2. Persistent alert files (easy for human check or scheduled-task watcher)
    latest_path = ALERTS_DIR / "LATEST_ALERT.txt"
    latest_path.write_text(report, encoding="utf-8")
    with (ALERTS_DIR / "alerts.log").open("a", encoding="utf-8") as fh:
        fh.write(report + "\n\n")

    # 3. Optional Gmail SMTP failure alert (zero extra packages; skipped once GitHub Actions handles alerts)
    if SMTP_USER and SMTP_APP_PASSWORD and ALERT_EMAIL_TO:
        msg = EmailMessage()
        msg["Subject"] = f"[Wayfarer's Atlas] Pipeline failed in '{stage}'"
        msg["From"] = SMTP_USER
        msg["To"] = ALERT_EMAIL_TO
        msg.set_content(report)
        try:
            with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=10) as smtp:
                smtp.login(SMTP_USER, SMTP_APP_PASSWORD)
                smtp.send_message(msg)
        except Exception as mail_err:
            print(f"[WARN] Could not send email alert: {mail_err}", flush=True)

    # 4. Optional free Discord / Slack webhook notification
    if ALERT_WEBHOOK_URL:
        payload = {"content": f"🚨 **Wayfarer's Atlas pipeline failed** in `{stage}`\n> {err_text[:400]}"}
        if "hooks.slack.com" in ALERT_WEBHOOK_URL:
            payload = {"text": payload["content"]}
        try:
            httpx.post(ALERT_WEBHOOK_URL, json=payload, timeout=10.0)
        except Exception as hook_err:
            print(f"[WARN] Could not send webhook alert: {hook_err}", flush=True)


def emit_warning(stage: str, message: str) -> None:
    """Non-fatal warning (e.g., 1 operator site timed out while others succeeded)."""
    ALERTS_DIR.mkdir(parents=True, exist_ok=True)
    line = f"[WARN] [{_utc_now_iso()}] [{stage}] {message}"
    print(line, flush=True)
    with (ALERTS_DIR / "warnings.log").open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def clear_latest_alert() -> None:
    """Remove LATEST_ALERT.txt after a clean full run."""
    latest = ALERTS_DIR / "LATEST_ALERT.txt"
    if latest.exists():
        latest.unlink()
