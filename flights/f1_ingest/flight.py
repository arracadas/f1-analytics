"""f1_ingest Flight: load one Formula 1 season from f1api.dev into MotherDuck.

Pipeline stage: f1api.dev API -> f1_analytics.raw (landing, minimal transformation).

Config knobs (Flight config, exposed as environment variables; no CLI args):
  f1_base_url  API base URL (default https://f1api.dev/api, key-free)
  season       season year to load, e.g. "2026"

Every run stages the raw API responses as JSON under /tmp/f1_ingest/, bulk-loads
them with read_json_auto (one CTAS bootstrap + one INSERT ... SELECT per table),
and replaces the configured season's partition in f1_analytics.raw inside one
transaction, so reruns never duplicate rows.
"""

import json
import os
import re
import shutil
import time
from pathlib import Path

import duckdb
import requests

DB = "f1_analytics"
SCHEMA = "raw"
STAGE_DIR = Path("/tmp/f1_ingest")

PAGE_LIMIT = 500  # list endpoints paginate with limit/offset/total
REQUEST_TIMEOUT_SEC = 30
MAX_ATTEMPTS = 6  # retries on HTTP 429 (rate limit: 100 requests / 10 min / IP)

IDENTIFIER_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
SEASON_RE = re.compile(r"[0-9]{4}")

TABLES = ("drivers", "teams", "driver_standings", "constructors_standings", "race_schedule", "race_results")

# One bulk SELECT body per raw table, reading the staged response JSON under
# /tmp. {g} is the constant stage dir. The season value is always bound as a
# ? parameter by the caller; the bootstrap CTAS adds a NULL season column.
# sample_size=-1 makes type detection scan every staged file, so mixed-type
# fields (e.g. race position 1 vs "Accident") unify instead of failing the load.
BODIES = {
    "drivers": (
        "SELECT d.* FROM ("
        "  SELECT unnest(drivers) AS d"
        "  FROM read_json_auto('{g}/drivers/*.json', union_by_name=true, sample_size=-1)"
        ")"
    ),
    "teams": (
        "SELECT t.* FROM ("
        "  SELECT unnest(teams) AS t"
        "  FROM read_json_auto('{g}/teams/*.json', union_by_name=true, sample_size=-1)"
        ")"
    ),
    "driver_standings": (
        "SELECT s.* FROM ("
        "  SELECT unnest(drivers_championship) AS s"
        "  FROM read_json_auto('{g}/drivers_championship/*.json', union_by_name=true, sample_size=-1)"
        ")"
    ),
    "constructors_standings": (
        "SELECT s.* FROM ("
        "  SELECT unnest(constructors_championship) AS s"
        "  FROM read_json_auto('{g}/constructors_championship/*.json', union_by_name=true, sample_size=-1)"
        ")"
    ),
    "race_schedule": (
        "SELECT r.* FROM ("
        "  SELECT unnest(races) AS r"
        "  FROM read_json_auto('{g}/schedule/*.json', union_by_name=true, sample_size=-1)"
        ")"
    ),
    "race_results": (
        # one row per classified result; the payload is kept as JSON because
        # fields like position mix INT and string values ("Accident") across seasons
        "SELECT race_id, \"round\", to_json(res) AS result FROM ("
        "  SELECT j.races.raceId AS race_id, j.races.\"round\" AS \"round\","
        "         unnest(j.races.results) AS res"
        "  FROM read_json_auto('{g}/race/*.json', union_by_name=true, sample_size=-1) j"
        ")"
    ),
}


def load_select(table: str, stage_glob: str) -> str:
    return f"SELECT ?::INTEGER AS season, * FROM ({BODIES[table].format(g=stage_glob)})"


def check_identifier(name: str) -> str:
    """Validate an identifier before it is interpolated into DDL."""
    if not IDENTIFIER_RE.fullmatch(name):
        raise ValueError(f"invalid SQL identifier: {name!r}")
    return name


def mark(step: str, status: str, **fields) -> None:
    """Flight Explainer progress line: @flight-run <step> <status> [k=v ...]"""
    parts = [f"@flight-run {step} {status}"]
    for key, value in fields.items():
        text = str(value)
        if " " in text or "=" in text:
            text = f'"{text}"'
        parts.append(f"{key}={text}")
    print(" ".join(parts), flush=True)


def read_config() -> tuple:
    base_url = os.environ.get("f1_base_url", "https://f1api.dev/api").rstrip("/")
    season = os.environ.get("season", "").strip()
    if not base_url.startswith("https://"):
        raise ValueError("f1_base_url must be an https:// URL")
    if not SEASON_RE.fullmatch(season):
        raise ValueError("season must be a 4-digit year, e.g. '2026'")
    return base_url, season


def api_get(session: requests.Session, base_url: str, path: str, params=None):
    """GET one API page as JSON, retrying on 429 within the rate-limit window."""
    url = f"{base_url}/{path.lstrip('/')}"
    resp = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        resp = session.get(url, params=params, timeout=REQUEST_TIMEOUT_SEC)
        if resp.status_code == 429:
            retry_after = resp.headers.get("Retry-After")
            wait = float(retry_after) if retry_after else 60.0
            print(f"rate limited (429) on {path}, waiting {wait:.0f}s (attempt {attempt}/{MAX_ATTEMPTS})", flush=True)
            time.sleep(wait)
            continue
        resp.raise_for_status()
        return resp.json()
    resp.raise_for_status()


def stage_response(stage_name: str, filename: str, payload: dict) -> None:
    stage = STAGE_DIR / stage_name
    stage.mkdir(parents=True, exist_ok=True)
    (stage / filename).write_text(json.dumps(payload))


def fetch_paginated(session, base_url, path, key, stage_name, start_page=0):
    """Fetch a list endpoint page by page until `total` is covered.

    Every raw response is staged as JSON under /tmp/f1_ingest/<stage_name>/.
    Returns the list of response payloads.
    """
    payloads = []
    offset = 0
    page = start_page
    while True:
        payload = api_get(session, base_url, path, params={"limit": PAGE_LIMIT, "offset": offset})
        stage_response(stage_name, f"{page:04d}.json", payload)
        payloads.append(payload)
        items = payload.get(key) or []
        if isinstance(items, dict):
            items = [items]
        total = int(payload.get("total", len(items)))
        page += 1
        offset += PAGE_LIMIT
        if offset >= total or not items:
            break
    return payloads





def load_raw(con: duckdb.DuckDBPyConnection, season: str) -> dict:
    """Replace the season partition in every raw table inside one transaction."""
    season_int = int(season)
    stage_glob = str(STAGE_DIR)
    counts = {}
    con.execute("BEGIN")
    try:
        con.execute(f"CREATE SCHEMA IF NOT EXISTS {check_identifier(SCHEMA)}")
        for table in TABLES:
            t = check_identifier(table)
            body_sql = BODIES[table].format(g=stage_glob)
            con.execute(
                f"CREATE TABLE IF NOT EXISTS {SCHEMA}.{t} AS "
                f"SELECT CAST(NULL AS INTEGER) AS season, * FROM ({body_sql}) WHERE 1=0"
            )
            con.execute(f"DELETE FROM {SCHEMA}.{t} WHERE season = ?", [season_int])
            con.execute(
                f"INSERT INTO {SCHEMA}.{t} SELECT ?::INTEGER AS season, * FROM ({body_sql})",
                [season_int],
            )
            counts[t] = con.execute(
                f"SELECT COUNT(*) FROM {SCHEMA}.{t} WHERE season = ?", [season_int]
            ).fetchone()[0]
            mark("load", "ok", effect=f"table:{DB}.{SCHEMA}.{t}", rows=counts[t])
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise
    return counts


def main():
    mark("@flight", "running")
    con = None
    try:
        mark("config", "running")
        base_url, season = read_config()
        for ident in (DB, SCHEMA, *TABLES):
            check_identifier(ident)
        con = duckdb.connect(f"md:{DB}?attach_mode=single")
        mark("config", "ok", season=season)

        session = requests.Session()

        # every endpoint is season-scoped: /api/{season}/... so any season can load
        shutil.rmtree(STAGE_DIR, ignore_errors=True)
        STAGE_DIR.mkdir(parents=True, exist_ok=True)

        mark("lists", "running")
        fetch_paginated(session, base_url, f"{season}/drivers", "drivers", "drivers")
        fetch_paginated(session, base_url, f"{season}/teams", "teams", "teams")
        fetch_paginated(session, base_url, f"{season}/drivers-championship", "drivers_championship", "drivers_championship")
        mark("lists", "ok")

        mark("cstandings", "running")
        fetch_paginated(session, base_url, f"{season}/constructors-championship", "constructors_championship", "constructors_championship")
        mark("cstandings", "ok")

        mark("schedule", "running")
        schedule = fetch_paginated(session, base_url, season, "races", "schedule")
        rounds = sorted(
            {int(r["round"]) for p in schedule for r in (p.get("races") or []) if isinstance(r, dict) and r.get("round")}
        )
        if not rounds:
            raise RuntimeError(f"no races found in schedule for season {season}")
        mark("schedule", "ok", rows=len(rounds))

        mark("races", "running")
        pages = 0
        for rnd in rounds:
            payloads = fetch_paginated(session, base_url, f"{season}/{rnd}/race", "races", "race", start_page=pages)
            pages += len(payloads)
        mark("races", "ok", rows=len(rounds), pages=pages)

        mark("load", "running")
        counts = load_raw(con, season)

        mark("verify", "running")
        if counts["drivers"] == 0 or counts["race_schedule"] == 0:
            raise RuntimeError(f"validation failed, row counts: {counts}")
        total = sum(counts.values())
        print(f"season={season} row counts: {counts}", flush=True)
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
