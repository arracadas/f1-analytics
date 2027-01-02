"""f1_transform Flight: rebuild f1_analytics.staging and f1_analytics.analytics from raw.

Pipeline stage: f1_analytics.raw -> staging -> analytics (full CTAS-style rebuilds).

This Flight always depends on the upstream f1_ingest Flight: every run first
triggers it with MD_RUN_FLIGHT and polls MD_GET_FLIGHT_RUN until it SUCCEEDs,
so the serving tables are never rebuilt from stale raw data. The model SQL is
read from the GitHub repo at runtime (shallow clone), keeping sql/ the single
source of truth — model edits go live on the next run without a redeploy.

Config knobs (Flight config, exposed as environment variables; no CLI args):
  upstream_flight_id  UUID of the f1_ingest Flight
  season              optional; forwarded to the upstream run as a per-run
                      config override (e.g. backfill another season)
  repo_url            GitHub repo holding the sql/ models (must be public)
  repo_ref            branch/ref to clone (default "main")
"""

import os
import re
import subprocess
import time
import uuid
from pathlib import Path

import duckdb

DB = "f1_analytics"
DEFAULT_UPSTREAM_FLIGHT_ID = "cd4a4d66-9a5e-48e5-817c-67c529d9fb60"  # f1_ingest
DEFAULT_REPO_URL = "https://github.com/arracadas/f1-analytics.git"
DEFAULT_REPO_REF = "main"
CLONE_DIR = Path("/tmp/f1_transform_repo")

POLL_INTERVAL_SEC = 10
POLL_TIMEOUT_SEC = 1800  # upstream ingest of one season takes a couple of minutes
TERMINAL_STATUSES = ("SUCCEEDED", "FAILED", "CANCELLED")

UUID_RE = re.compile(r"[0-9a-fA-F-]{36}")
SEASON_RE = re.compile(r"[0-9]{4}")
REF_RE = re.compile(r"[A-Za-z0-9._/-]+")

ANALYTICS_TABLES = ("driver_standings", "team_stats", "team_standings", "race_results", "race_schedule")


def mark(step: str, status: str, **fields) -> None:
    """Flight Explainer progress line: @flight-run <step> <status> [k=v ...]"""
    parts = [f"@flight-run {step} {status}"]
    for key, value in fields.items():
        text = str(value)
        if " " in text or "=" in text:
            text = f'"{text}"'
        parts.append(f"{key}={text}")
    print(" ".join(parts), flush=True)


def read_config() -> dict:
    upstream = os.environ.get("upstream_flight_id", DEFAULT_UPSTREAM_FLIGHT_ID).strip()
    if not UUID_RE.fullmatch(upstream):
        raise ValueError(f"upstream_flight_id must be a UUID, got {upstream!r}")
    uuid.UUID(upstream)  # raises if malformed
    season = os.environ.get("season", "").strip()
    if season and not SEASON_RE.fullmatch(season):
        raise ValueError("season must be a 4-digit year, e.g. '2026'")
    repo_url = os.environ.get("repo_url", DEFAULT_REPO_URL).strip()
    if not repo_url.startswith("https://"):
        raise ValueError("repo_url must be an https:// URL")
    repo_ref = os.environ.get("repo_ref", DEFAULT_REPO_REF).strip()
    if not REF_RE.fullmatch(repo_ref):
        raise ValueError(f"invalid repo_ref: {repo_ref!r}")
    return {"upstream_flight_id": upstream, "season": season, "repo_url": repo_url, "repo_ref": repo_ref}


def run_upstream(con: duckdb.DuckDBPyConnection, flight_id: str, season: str) -> int:
    """Trigger the upstream Flight (async) and return its run_number."""
    if season:
        row = con.execute(
            "SELECT run_number FROM MD_RUN_FLIGHT(flight_id := ?::UUID, config := map(['season'], [?]))",
            [flight_id, season],
        ).fetchone()
    else:
        row = con.execute(
            "SELECT run_number FROM MD_RUN_FLIGHT(flight_id := ?::UUID)",
            [flight_id],
        ).fetchone()
    if not row:
        raise RuntimeError("MD_RUN_FLIGHT returned no run_number")
    return int(row[0])


def wait_upstream(con: duckdb.DuckDBPyConnection, flight_id: str, run_number: int) -> str:
    """Poll the upstream run until it reaches a terminal status."""
    deadline = time.time() + POLL_TIMEOUT_SEC
    while time.time() < deadline:
        row = con.execute(
            "SELECT status, exit_code FROM MD_GET_FLIGHT_RUN(flight_id := ?::UUID, run_number := ?)",
            [flight_id, run_number],
        ).fetchone()
        status = str(row[0]) if row else "UNKNOWN"
        if status in TERMINAL_STATUSES:
            if status != "SUCCEEDED":
                raise RuntimeError(f"upstream run {run_number} ended {status} (exit_code={row[1]})")
            return status
        time.sleep(POLL_INTERVAL_SEC)
    raise RuntimeError(f"upstream run {run_number} did not finish within {POLL_TIMEOUT_SEC}s")


def clone_repo(repo_url: str, repo_ref: str) -> Path:
    if CLONE_DIR.exists():
        subprocess.run(["rm", "-rf", str(CLONE_DIR)], check=True)
    subprocess.run(
        ["git", "clone", "--depth", "1", "--branch", repo_ref, repo_url, str(CLONE_DIR)],
        check=True,
        capture_output=True,
        text=True,
    )
    return CLONE_DIR


def model_files(repo_dir: Path) -> list:
    """Staging models first, then analytics, each sorted — a valid topological
    order because staging reads only raw and analytics reads only staging."""
    files = []
    for stage in ("staging", "analytics"):
        d = repo_dir / "sql" / stage
        if not d.is_dir():
            raise RuntimeError(f"missing model directory: {d}")
        files.extend(sorted(d.glob("*.sql")))
    return files


def main():
    mark("@flight", "running")
    con = None
    try:
        mark("config", "running")
        cfg = read_config()
        con = duckdb.connect(f"md:{DB}?attach_mode=single")
        mark("config", "ok", upstream=cfg["upstream_flight_id"], ref=cfg["repo_ref"])

        mark("upstream", "running")
        run_number = run_upstream(con, cfg["upstream_flight_id"], cfg["season"])
        final_status = wait_upstream(con, cfg["upstream_flight_id"], run_number)
        mark("upstream", "ok", run=run_number, upstream_status=final_status)

        mark("clone", "running")
        repo_dir = clone_repo(cfg["repo_url"], cfg["repo_ref"])
        files = model_files(repo_dir)
        mark("clone", "ok", models=len(files), ref=cfg["repo_ref"])

        mark("models", "running")
        for path in files:
            rel = path.relative_to(repo_dir).as_posix()
            con.execute(path.read_text())
            mark("models", "ok", effect=f"model:{rel}")

        mark("verify", "running")
        counts = {}
        for t in ANALYTICS_TABLES:
            counts[t] = con.execute(f'SELECT COUNT(*) FROM {DB}.analytics.{t}').fetchone()[0]
        if any(n == 0 for n in counts.values()):
            raise RuntimeError(f"validation failed, row counts: {counts}")
        total = sum(counts.values())
        print(f"analytics row counts: {counts}", flush=True)
        mark("verify", "ok", rows=total)

        mark("@flight", "ok")
    except Exception as exc:
        mark("@flight", "failed", error=str(exc))
        raise
    finally:
        if con is not None:
            con.close()


if __name__ == "__main__":
    main()
