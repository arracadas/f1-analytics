# F1 Analytics on MotherDuck: Flights + Dive Tutorial

A step-by-step tutorial for building a data and analytics application on **MotherDuck**: scheduled ingestion with **Flights**, layered modeling in SQL, and an interactive dashboard with **Dive**, all driven from a local project with **Vibe CLI**. The worked example is live Formula 1 data, but the pattern (external REST API → raw → staging → analytics → dashboard) applies to any data source. Revisit it whenever you build a data or analytics application on MotherDuck.

You are the architect: this tutorial gives you the structure, the architecture, and a ready-to-paste prompt for each step. Vibe CLI (with the MotherDuck skills and your live MotherDuck connection) writes the code.

---

## 1. Architecture: the MotherDuck stack

Three concerns, three MotherDuck-native layers:

```mermaid
flowchart TD
  subgraph Ingestion
    API["External F1 REST API"] --> Flight["Flight: f1_ingest (Python on MotherDuck compute)"]
    Flight --> Raw["f1_analytics.raw tables"]
  end
  subgraph Modeling
    Raw --> Transform["Flight: f1_transform (chains f1_ingest, runs sql/ models)"]
    Transform --> Staging["staging tables (typed, deduped)"]
    Staging --> Analytics["analytics tables (serving layer)"]
  end
  subgraph Serving
    Dive["MotherDuck Dive (React + useSQLQuery)"]
    Analytics --> Dive
    Dive --> Chat["Dive AI Chat (conversational layer)"]
  end
```

- **Ingestion**: a Flight is a single-file Python job that runs on MotherDuck compute on a schedule (or on demand). It is the only component that talks to the external API, stages each response as JSON, and bulk-loads it into `raw` tables. It holds no business logic.
- **Modeling**: SQL promoted in layers, executed by a second Flight. `f1_transform` always runs after `f1_ingest` (chained via `MD_RUN_FLIGHT`), clones this repo, and runs the `sql/` model files: `raw` keeps payloads as landed; `staging` types, dedupes, and normalizes; `analytics` holds the serving tables with keys, grains, and `CHECK` constraints. Every guarantee lives in SQL, not in application code.
- **Serving**: a Dive is a React dashboard querying the analytics tables with `useSQLQuery`; AI Chat gives the analytics a conversational layer over the same data and filters. No separate LLM layer to run or pay for.

**Project reference:** this build began as a rebuild of the [F1 AI Agent](https://github.com/Anwesh43/f1_ai_agent), a Chainlit + pydantic_ai chat app that re-fetched the API in memory for every question. The component-by-component mapping from that app to this stack is kept in that repo rather than repeated here; the tutorial stands on its own.


**Why this is a strict upgrade:** the agent no longer burns API calls per question, answers are computed with SQL over durable data, the "chat about F1" experience survives as Dive AI Chat, and the whole pipeline is versioned and schedulable.

---

## 2. Prerequisites

- Vibe CLI installed, with the MotherDuck skills added and a **live MotherDuck connection**.
- Both guides reachable: the Dive guide (`get_dive_guide`) and the Flight guide (`get_flight_guide`) via MotherDuck MCP/CLI. Vibe CLI must call these before writing Dive or Flight code; they define the current runtime contract.
- The F1 API base URL: `https://f1api.dev/api` (free and key-free). If your data source needs a key, create a **MotherDuck Flight secret** in the MotherDuck UI (Settings, Secrets) so the value never passes through chat.
- Scope for this build: **driver standings, team stats, race results, race schedule** (all keyed by season).

---

## 3. Local project structure

Create the repo skeleton so every artifact Vibe CLI generates has a home. Follow the Dives-as-code and Flight conventions the skills prescribe (a Mermaid `chart.mmd` per Flight, standalone SQL files per model, one Dive source file):

```text
f1-motherduck-analytics/
├── README.md
├── .env                        # F1_BASE_URL (local reference only)
├── flights/
│   ├── f1_ingest/
│   │   ├── main.py             # single-file Python job, def main() (GitHub-synced entrypoint)
│   │   ├── requirements.txt    # pinned deps incl. duckdb version from get_flight_guide
│   │   └── chart.mmd           # Flight Explainer mermaid (lives outside main.py)
│   └── f1_transform/
│       ├── main.py             # chains f1_ingest, then runs sql/staging + sql/analytics
│       ├── requirements.txt    # pinned duckdb only (git is preinstalled)
│       └── chart.mmd           # Flight Explainer mermaid
├── sql/
│   ├── raw/                    # raw landing DDL (minimal transformation)
│   ├── staging/                # typed, deduped, named per source entity
│   └── analytics/              # final serving tables + model_manifest.yml
└── dives/
    └── f1_analytics_dive.tsx   # React Dive source (default export)
```

---

## 4. Data model

Three lifecycle stages, four business entities. **Raw** lands API payloads minimally transformed; **staging** types and dedupes them; **analytics** holds the serving tables the Dive queries.

### Lineage: API endpoint → raw → staging → analytics

| f1api.dev endpoint (verified live) | Raw table | Staging table | Analytics table |
|---|---|---|---|
| `GET /api/{season}/drivers` | `raw.drivers` | `staging.drivers` | (feeds joins) |
| `GET /api/{season}/teams` | `raw.teams` | `staging.teams` | (feeds joins) |
| `GET /api/{season}/drivers-championship` | `raw.driver_standings` | `staging.driver_standings` | `analytics.driver_standings` |
| `GET /api/{season}/teams` (championship fields) | `raw.teams` | `staging.teams` | `analytics.team_stats` |
| `GET /api/{season}/constructors-championship` | `raw.constructors_standings` | `staging.constructors_standings` | `analytics.team_standings` |
| `GET /api/{season}/{round}/race` (loop rounds) | `raw.race_results` | `staging.race_results` | `analytics.race_results` |
| `GET /api/{season}` (races array with schedule) | `raw.race_schedule` | `staging.race_schedule` | `analytics.race_schedule` |


Response keys: `drivers`, `teams`, `drivers_championship`, and `results` (inside the `races` object for a single-round call). The team debut field is `firstAppearance` (a December 2026 API migration fixed the old typo the original repo read as `firstAppeareance`).

### Analytics entities and relationships

```mermaid
erDiagram
  TEAM_STATS ||--o{ DRIVER_STANDINGS : "season + team_id"
  DRIVER_STANDINGS ||--o{ RACE_RESULTS : "season + driver_id"
  RACE_SCHEDULE ||--o{ RACE_RESULTS : "season + round"
  TEAM_STANDINGS {
    integer season
    integer position
    varchar team_id
    varchar team_name
    integer points
    integer wins
  }
  DRIVER_STANDINGS {
    integer season
    integer position
    varchar driver_id
    varchar driver_name
    varchar team_id
    varchar team_name
    integer points
  }
  TEAM_STATS {
    integer season
    varchar team_id
    varchar team_name
    integer constructors_championships
    integer drivers_championships
    integer first_appearance
  }
  RACE_RESULTS {
    integer season
    integer round
    varchar race_name
    date race_date
    integer position
    integer grid_position
    varchar finishing_time
    varchar driver_id
    varchar driver_name
    varchar team_id
    varchar team_name
    integer points
    boolean retired
  }
  RACE_SCHEDULE {
    integer season
    integer round
    varchar race_name
    varchar circuit
    date race_date
    varchar completed_flag
  }
```

### Table specifications

**`analytics.driver_standings`** — grain: one row per driver per season.

**Join on stable IDs, not names.** Every table carries the API's stable keys (`driver_id`, `team_id`) alongside the display names. All joins run on `(season, driver_id)` / `(season, team_id)`; names are attributes, never join keys — driver and team name spellings drift between endpoints and seasons.


| Column       | Type    | Rules                                        |
| ------------ | ------- | -------------------------------------------- |
| season       | INTEGER | NOT NULL, part of PK                         |
| position     | INTEGER | NOT NULL, `CHECK (position > 0)`, part of PK |
| driver\_id   | VARCHAR | NOT NULL, join key (e.g. `max_verstappen`)   |
| driver\_name | VARCHAR | NOT NULL                                     |
| team\_id     | VARCHAR | NOT NULL, join key                           |
| team\_name   | VARCHAR | NOT NULL                                     |
| points       | INTEGER | NOT NULL, `CHECK (points >= 0)`              |


**`analytics.team_stats`** — grain: one row per team per season. `constructors_championships` and `drivers_championships` are cumulative counts as of that season, so historical seasons retain their values.


| Column                      | Type    | Rules                    |
| --------------------------- | ------- | ------------------------ |
| season                      | INTEGER | NOT NULL, part of PK     |
| team\_id                    | VARCHAR | NOT NULL, join key       |
| team\_name                  | VARCHAR | NOT NULL                 |
| constructors\_championships | INTEGER | NOT NULL, `CHECK (>= 0)` |
| drivers\_championships      | INTEGER | NOT NULL, `CHECK (>= 0)` |
| first\_appearance           | INTEGER | NOT NULL                 |


Note: the live API returns `firstAppearance` (a December 2026 migration fixed the old typo the original repo read as `firstAppeareance`); use the corrected field name.

**`analytics.team_standings`** — grain: one row per team per season. This is the constructors' championship: official team points from the API, not derived by summing race results (fastest-lap and sprint points, plus post-race penalties, make the official table the source of truth). Do not confuse with `team_stats.championships`, which is the all-time count of titles won, not points.


| Column     | Type    | Rules                                                 |
| ---------- | ------- | ----------------------------------------------------- |
| season     | INTEGER | NOT NULL, part of PK                                  |
| position   | INTEGER | NOT NULL, `CHECK (position > 0)`, part of PK          |
| team\_id   | VARCHAR | NOT NULL, join key to `team_stats` and `race_results` |
| team\_name | VARCHAR | NOT NULL                                              |
| points     | INTEGER | NOT NULL, `CHECK (points >= 0)`                       |
| wins       | INTEGER | NOT NULL, `CHECK (wins >= 0)`                         |


**`analytics.race_results`** — grain: one row per driver per race (including DNFs).


| Column          | Type    | Rules                                                                                                                                                                 |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| season          | INTEGER | NOT NULL, part of PK                                                                                                                                                  |
| round           | INTEGER | NOT NULL, `CHECK (round > 0)`, part of PK                                                                                                                             |
| driver\_id      | VARCHAR | NOT NULL, join key, part of PK: `PRIMARY KEY (season, round, driver_id)`                                                                                              |
| race\_name      | VARCHAR | NOT NULL                                                                                                                                                              |
| race\_date      | DATE    | NOT NULL                                                                                                                                                              |
| position        | INTEGER | **nullable**: the API returns `null` when a car has no classified position (DNF, DSQ, NC)                                                                             |
| grid\_position  | INTEGER | NOT NULL (0 means pit-lane start); baseline for net position change                                                                                                   |
| finishing\_time | VARCHAR | raw API string: absolute `1:42:06.304` for the winner, gap `+8.481` for everyone else; parse in staging into `time_s DOUBLE` (absolute) and `gap_s DOUBLE` (nullable) |
| driver\_name    | VARCHAR | NOT NULL                                                                                                                                                              |
| team\_id        | VARCHAR | NOT NULL, join key                                                                                                                                                    |
| team\_name      | VARCHAR | NOT NULL                                                                                                                                                              |
| points          | INTEGER | NOT NULL, `CHECK (points >= 0)`                                                                                                                                       |
| retired         | BOOLEAN | NOT NULL, from the API's `retired` flag (the API has no status string)                                                                                                |


Note: do NOT put `position` in the primary key or add `CHECK (position > 0)` here — unclassified rows are real rows. Keep those constraints on `driver_standings` only, where positions are always classified.

**`analytics.race_schedule`** — grain: one row per race per season.


| Column          | Type               | Rules                                           |
| --------------- | ------------------ | ----------------------------------------------- |
| season          | INTEGER            | NOT NULL, part of PK with round                 |
| round           | INTEGER            | NOT NULL                                        |
| race\_name      | VARCHAR            | NOT NULL                                        |
| circuit         | VARCHAR            | NOT NULL                                        |
| race\_date      | DATE               | NOT NULL                                        |
| completed\_flag | VARCHAR or BOOLEAN | derived in staging: `race_date <= current_date` |


### Staging and raw rules

- **Staging** mirrors the four source entities one-for-one (`staging.drivers`, `staging.teams`, `staging.driver_standings`, `staging.race_results`, `staging.race_schedule`): explicit types, `NOT NULL` on essential columns, dedupe on natural keys, carry the stable `driver_id`/`team_id` keys through. Keep the source's extra attributes (driver nationality, birthday, number, shortName, url, image) here for future Dive sections.
- **Parse source dates defensively.** The live API returns inconsistent date formats — the same `drivers` response mixes ISO (`"2006-08-25"`) with `DD/MM/YYYY` (`"15/02/1998"`). Staging must try both formats and standardize to `DATE`; never cast a source date with a single format assumption.
- **Raw** keeps API responses as landed (JSON payloads or loosely typed columns) with a `season` column and a load timestamp; no business logic.
- Joins happen on the stable `driver_id`/`team_id` keys carried through staging, so analytics joins are clean by construction; name normalization is presentation, not integrity.

### Key measures the model must answer

These four questions are the acceptance tests for the analytics layer; each must run as a single query against the analytics tables.

**1. Championship leaders and totals (constructors and drivers):**

```sql
SELECT team_name, points FROM analytics.team_standings
WHERE season = 2026 AND position = 1;
SELECT driver_name, team_name, points FROM analytics.driver_standings
WHERE season = 2026 AND position = 1;
```

**2. Final positions by team and driver, race by race:** one query per race from `analytics.race_results`, ordered by round then position (`NULLS LAST` so DNFs sort after classified finishers).

**3. Podium finishers per race, with times:** `position <= 3` per round. Times in minutes come from the staging-parsed `time_s / 60.0` (winner, absolute) and `gap_s / 60.0` (rest, behind the winner).

**4. Net position change from grid to finish, per car per race:** `grid_position - position`, positive = places gained, restricted to classified finishers (`position IS NOT NULL`); retired cars have no net change by definition.

---

## 5. The plan at a glance


| Step | Skill route                | Output                                                                          |
| ---- | -------------------------- | ------------------------------------------------------------------------------- |
| 0    | `motherduck-explore`      | `f1_analytics` database created and verified                                     |
| 0b   | project scaffold           | Local git repo with flights/, sql/, dives/ structure                            |
| 1    | `motherduck-create-flight` | `f1_ingest` Flight (incl. constructors' championship) deployed, run, logs verified |
| 2    | `motherduck-create-flight` | Weekly cron ACTIVE on `f1_transform` (the pipeline entrypoint)                 |
| 3    | `motherduck-model-data`   | raw → staging → analytics SQL files and tables                                   |
| 4    | `motherduck-create-flight` | `f1_transform` Flight chained after `f1_ingest`; weekly cron moved to it        |
| 5    | `motherduck-query`        | Serving queries validated (grain, row counts, joins)                              |
| 6    | `motherduck-manage-guides` | F1 analytics Guide in MotherDuck powering ad-hoc queries                       |
| 7    | `motherduck-create-dive` | Draft Dive saved, all sections rendering                                        |
| 8    | Dive AI Chat               | Conversational layer validated on the published questions                       |
| 9    | `motherduck-create-dive` | Draft promoted to Ready                                                         |


---

## Step 0. Bootstrap the database

Prompt for Vibe CLI:

> Explore my MotherDuck account and create a database named `f1_analytics` with schemas `raw`, `staging`, and `analytics`. Use the `motherduck-explore` skill. Confirm the database exists and report the schemas.

**Validation:** the response lists the three schemas. Data placement matters: keep raw landing minimal, do typing and dedup in staging, and business logic in analytics (the load-data skill's lifecycle rule).

---

## Step 0b. Scaffold the local project

Do this **before** Step 1: the Flight Explainer requires `chart.mmd` to live outside `main.py`, the modeling step requires standalone SQL files per model, and the Dive source needs a home. The scaffold is your version-controlled source of truth; deployment still happens through Vibe CLI's live MotherDuck connection (the files are what it reads to call `create_flight`, run the SQL, and `save_dive`).

Prompt for Vibe CLI:

> Scaffold a local project named `f1-motherduck-analytics` following the structure in section 3 of this tutorial: `flights/f1_ingest/` (empty `main.py`, `requirements.txt`, `chart.mmd` placeholder), `sql/raw/`, `sql/staging/`, `sql/analytics/`, `dives/`, plus a `README.md` describing the pipeline (f1api.dev → Flight → raw → staging → analytics → Dive) and a `.env.example` containing only `F1_BASE_URL=https://f1api.dev/api`. No secrets, no tokens, no keys in any committed file. Initialize git and make an initial commit.

**Validation:** the tree matches section 3, `git log` shows the initial commit, and `grep -ri "token\|key\|secret" .` (excluding `.git`) finds nothing sensitive.

---

## Step 1. Build and validate the ingestion Flight

This Flight is the only component that talks to the F1 API: one scheduled Python job that lands every endpoint into raw.

Prompt for Vibe CLI:

> Read the Flight guide with `get_flight_guide` first. Then create a Flight named `f1_ingest` following the `motherduck-create-flight` skill. Requirements:
>
> 1. Single-file Python with `def main()` and `if __name__ == "__main__": main()`. No CLI arguments; all knobs come from `config` (define `f1_base_url` and `season` there).
> 2. Call `get_flight_guide` for the pinned `duckdb` version and put it in `requirements_txt` along with a pinned `requests`.
> 3. Fetch from the F1 API (free and key-free: base URL `https://f1api.dev/api`, no auth). Verified endpoints, all driven by the `season` config key: `GET /api/{season}/drivers` (key `drivers`), `GET /api/{season}/teams` (key `teams`, includes championship counts and `firstAppearance`), `GET /api/{season}/drivers-championship` (key `drivers_championship`, with position, points, wins, `driverId`, `teamId`), `GET /api/{season}/constructors-championship` (key `constructors_championship`, with position, points, wins, `teamId`), `GET /api/{season}` (key `races`, the full schedule with per-session date/time — one call for the whole calendar), and `GET /api/{season}/{round}/race` per round (key `races`, with `results` inside — loop rounds 1..N to load all races). Respect the rate limit: 100 requests per 10 minutes per IP, so stay sequential — one season is \~27 calls, well inside the window. Handle pagination on list endpoints (`limit`/`offset`/`total`; raise the limit and loop pages until `total` is covered). Stage every response as JSON under `/tmp/`, then bulk-load with `read_json_auto` in one CTAS or `INSERT ... SELECT` per table. No row-by-row inserts.
> 4. Connect with `duckdb.connect("md:f1_analytics?attach_mode=single")`. The runtime injects `MOTHERDUCK_TOKEN`; never hardcode a token.
> 5. Land raw tables minimally transformed: `raw.drivers`, `raw.teams`, `raw.driver_standings`, `raw.constructors_standings`, `raw.race_results`, `raw.race_schedule`. Make the run replayable: replace the season partition in one transaction (delete season + insert season), so a rerun never duplicates rows.
> 6. Validate every config-supplied identifier against the pattern `[A-Za-z_][A-Za-z0-9_]*` before using it in DDL; bind data values as `?` parameters.
> 7. Include the Flight Explainer: a separate `chart.mmd` file plus a `mark()` helper that prints `@flight-run <step> <status>` lines.
> 8. Do NOT set a schedule yet. Deploy, then run it on demand and show me the logs.

If the API requires a key: create the secret in the MotherDuck UI yourself (Settings, Secrets), tell Vibe CLI only the secret's *name*, and have it read the namespaced `<secret>_<PARAM>` key in the Flight.

**Validation:** Vibe CLI returns the Flight ID and a `run_number`; `get_flight_logs` shows successful `@flight-run` marks end to end. Then in SQL:

```sql
SELECT 'drivers' AS t, COUNT(*) FROM f1_analytics.raw.drivers
UNION ALL SELECT 'teams', COUNT(*) FROM f1_analytics.raw.teams
UNION ALL SELECT 'driver_standings', COUNT(*) FROM f1_analytics.raw.driver_standings
UNION ALL SELECT 'constructors_standings', COUNT(*) FROM f1_analytics.raw.constructors_standings
UNION ALL SELECT 'race_results', COUNT(*) FROM f1_analytics.raw.race_results
UNION ALL SELECT 'race_schedule', COUNT(*) FROM f1_analytics.raw.race_schedule;
```

Sanity anchor on the constructors' table:

```sql
SELECT "teamId", points, wins FROM f1_analytics.raw.constructors_standings
WHERE season = 2026 ORDER BY points DESC LIMIT 3;
```

For season 2026 the top rows must be Mercedes 736 points (13 wins), Ferrari 545 (2), Red Bull 485 (5) — verified against the official 2026 final table.

Run the Flight a second time and confirm counts are unchanged (idempotency proof).

---

## Step 2. Schedule the refresh

The weekly cron belongs on the pipeline entrypoint — `f1_transform` (created in Step 4), which chains `f1_ingest`, so one scheduled run covers ingest + models. Do this after Step 4; `f1_ingest` itself stays unscheduled and available on demand:

> Set `schedule_cron` on `f1_transform` to run weekly (Monday) during the season — e.g. `0 6 * 3-12 1` for Mondays 06:00 UTC, March–December — with `update_flight(schedule_cron = ...)` per the Flight guide, and confirm the cron is UTC. Leave `f1_ingest` without a schedule.

Standings and results change between race weekends; a weekly refresh is plenty, and on-demand runs remain available for any future one-off loads (e.g. a season backfill).

**Refresh mode: partition replacement, not incremental append.** Each run reloads the whole configured season: delete that season's rows and re-insert them in one transaction. For F1 this beats incremental loading for two reasons: the data is tiny (hundreds of rows per season, so a full partition swap is instant), and F1 rows are *mutable*: race results get corrected, penalties reclassify finishers, and standings are recomputed wholesale. An append-only incremental load would miss updated rows and duplicate corrected ones. Partition replacement is both idempotent and correct by construction.

---

## Step 3. Model the data

Types and guarantees live in SQL, not in application code: typed columns, `NOT NULL`, keys, and `CHECK` constraints replace data classes, and the grain is declared as a comment on every table.

Prompt for Vibe CLI:

> Using the `motherduck-model-data` skill, promote `f1_analytics.raw` into staging and analytics tables following the data model in section 4. Author each model as a standalone SQL file under `sql/` with a `model_manifest.yml` recording dependencies and materialization. Rules:
>
> - Staging (`staging.drivers`, `staging.teams`, `staging.race_results`, `staging.race_schedule`): explicit types, `NOT NULL` where the column is essential, dedupe on natural keys, carry the stable `driver_id`/`team_id` API keys through, and parse source dates defensively (the API mixes ISO and `DD/MM/YYYY` formats for birthdays).
> - Analytics, one file per table, following the column specs in section 4:
>   - `analytics.driver_standings` (season, position, driver\_id, driver\_name, team\_id, team\_name, points) with `PRIMARY KEY (season, position)` and a comment stating the grain: one row per driver per season.
>   - `analytics.team_stats` (season, team\_id, team\_name, constructors\_championships, drivers\_championships, first\_appearance) with `PRIMARY KEY (season, team_id)`.
>   - `analytics.team_standings` (season, position, team\_id, team\_name, points, wins) with `PRIMARY KEY (season, position)` — official constructors' championship points, ingested, not derived.
>   - `analytics.race_results` (season, round, race\_name, race\_date, position, grid\_position, finishing\_time, driver\_id, driver\_name, team\_id, team\_name, points, retired). In staging, parse `finishing_time` into `time_s` (absolute seconds) and `gap_s` (seconds behind the winner; null for the winner).
>   - `analytics.race_schedule` (season, round, race\_name, circuit, race\_date, session times).
> - Use `CHECK` constraints for sanity (position &gt; 0, points &gt;= 0). Add keys only where integrity needs them.
> - Materialize everything as a full CTAS rebuild (F1 data is tiny and republished per race; no incremental logic).
> - Run the models and verify grain and row counts per the skill's workflow.

Keep the source's richer attributes (driver nationality, birthday, number, shortName, url, image) in staging for future Dive sections; analytics keeps only what the current Dive needs.

**Validation:** per the skill, verify grain and counts:

```sql
SELECT season, COUNT(*) AS rows, COUNT(DISTINCT position) AS positions
FROM f1_analytics.analytics.driver_standings GROUP BY 1;
```

Rows must equal positions (one driver per position per season).

---

## Step 4. Add the transform Flight (f1_transform)

The model files in `sql/` need a runner, and the pipeline should have a single entrypoint: ingest + transform. Add a second Flight that **always depends on the first**: every run triggers `f1_ingest` via `MD_RUN_FLIGHT`, polls `MD_GET_FLIGHT_RUN` until it SUCCEEDs, then executes the model files. Reading the SQL from the git repo at runtime (shallow clone of the public repo) keeps `sql/` the single source of truth — a model edit goes live on the next run without redeploying the Flight.

Prompt for Vibe CLI:

> Read the Flight guide with `get_flight_guide` first. Create a second Flight named `f1_transform` in `flights/f1_transform/` (single-file `main.py` with `def main()` and `if __name__ == "__main__": main()`, `requirements.txt` with only the pinned `duckdb` — `git` is preinstalled in the runtime — a `chart.mmd` Flight Explainer, and no schedule yet). Requirements:
>
> 1. No CLI arguments; all knobs come from `config`: `upstream_flight_id` (the `f1_ingest` Flight UUID), an optional `season` (forwarded to the upstream run as a per-run config override, e.g. for season backfills), `repo_url` (this public GitHub repo), and `repo_ref` (`main`). Validate config-supplied identifiers before using them.
> 2. Each run: connect with `duckdb.connect("md:f1_analytics?attach_mode=single")`, then trigger the upstream Flight with `MD_RUN_FLIGHT(flight_id := ?::UUID, config := map(['season'], [?]))` (omit `config` entirely when no season override is set) and poll `MD_GET_FLIGHT_RUN(flight_id := ?::UUID, run_number := ?)` every ~10s until it reaches a terminal status. If the upstream run FAILED/CANCELLED or the poll times out, fail this run too. Only then `git clone --depth 1 --branch <ref>` the repo into `/tmp/` and execute `sql/staging/*.sql` then `sql/analytics/*.sql` (each sorted). Every model file is a transactional full rebuild, so the whole run is idempotent.
> 3. Keep the `mark()` Flight Explainer helper (`@flight-run <step> <status>` lines) with steps config → upstream → clone → models → verify, and a verify step that asserts every `analytics` table is non-empty and prints per-table row counts.
> 4. Deploy without a schedule, run once on demand, and show the logs.
> 5. Set the weekly cron on `f1_transform` — `update_flight(schedule_cron = "0 6 * 3-12 1")` — so there is exactly one scheduled entrypoint and it runs the full pipeline; `f1_ingest` keeps no schedule (on-demand only, e.g. for season backfills). Confirm the cron is UTC.

**Validation:** the run logs show `@flight-run upstream ok ... upstream_status=SUCCEEDED` (the chained `f1_ingest` run), then one `models ok effect=model:sql/...` line per model file, then `verify ok` with row counts (e.g. `race_results` ≈ 1.9k rows across four seasons). `list_flights` shows the schedule ACTIVE on `f1_transform` and no schedule on `f1_ingest`. Run it a second time and confirm the counts are unchanged.

---

## Step 5. Validate the serving queries

A good Dive starts with a correct query (the create-dive skill's rule). Have Vibe CLI write and run the exact queries the Dive will use, against fully qualified names:

> Using `motherduck-query`, write and validate the serving queries for the Dive: (1) season leaderboard with team championship counts joined in, (2) constructors' standings for the season, (3) points-by-round trend for the top 5 drivers, (4) race schedule with completed/remaining status, (5) latest race results. Check joins, grain, and latency.

**Validation:** each query returns sane rows; `driver_standings.team_id` joins `team_stats.team_id` with zero unmatched rows; `team_standings` for 2026 shows Mercedes on 736 points, Ferrari 545 (cross-checked against the official 2026 constructors' final table).

---

## Step 6. Create the F1 analytics Guide in MotherDuck

Before building the Dive, capture the data model as a MotherDuck **Guide** so ad-hoc queries (and later the Dive's AI Chat) are answered against the same definitions instead of re-derived each time. Per the `motherduck-manage-guides` skill: put domain knowledge under a shallow descriptive topic, default new Guides to `access = 'user'`, and attach `references` to the catalog objects the Guide governs so agents discover it at the right time.

Prompt for Vibe CLI:

> Using the `motherduck-manage-guides` skill, create a Guide titled "F1 analytics data model" under topic `f1-analytics` with `access = 'user'`. Attach catalog references to the `f1_analytics` database and its `staging`/`analytics` tables, plus the `f1_ingest` and `f1_transform` Flights. The Guide must contain: (1) the endpoint → raw → staging → analytics lineage from section 4; (2) table grains and keys — `driver_standings`/`team_standings` PK `(season, position)`, `team_stats` PK `(season, team_id)`, `race_results` PK `(season, round, driver_id)` with **nullable** `position` (DNF/DSQ/NC are real rows), `race_schedule` PK `(season, round)`; (3) the join rule — always join on `(season, driver_id)` / `(season, team_id)`, never on names; (4) business definitions — Grand Prix points 25-18-15-12-10-8-6-4-2-1, sprint points 8-7-6-5-4-3-2-1 on sprint weekends, fastest-lap bonus point abolished from 2025 (it existed 2019–2024, which is why summing historical race results can drift from the official standings), the shortened-race points scale, `team_standings.points` is the official constructors' table (ingested, not derived), `team_stats` championship counts are all-time titles, `retired`, `grid_position = 0` (pit-lane start), `time_s`/`gap_s` semantics, `completed_flag`; (5) conventions — always filter by `season`, fully qualified `"f1_analytics"."analytics"."table"` names, read-only ad-hoc queries; (6) the four validated example queries from section 4. Validate every referenced object and every SQL snippet against the live database before saving.

**Validation:** `list_guides` shows the `f1-analytics` topic, `get_guide` returns the content with references resolving to the `f1_analytics` tables, and `get_query_guide` surfaces the Guide when answering a data question.

---

## Step 7. Build the Dive

Now the serving layer: an interactive dashboard over the analytics tables.

Prompt for Vibe CLI:

> Call `get_dive_guide` first, then create a new Dive named `F1 Analytics` following the `motherduck-create-dive` skill, starting from its feature-complete template and deleting what is not needed. Contract:
>
> - React with a default export, queries via `useSQLQuery` (TanStack Query v5 semantics: `isPending` for first-load skeletons, `isFetching` for refetch cues), fully qualified `"f1_analytics"."analytics"."table"` names, no browser-side secrets.
> - `REQUIRED_DATABASES` declared so viewers get `f1_analytics` attached.
> - A season control stored with `useDiveState` so it survives refresh and shared links.
> - One query per section, each with its own loading skeleton, empty state, and `role="alert"` error state:
>   1. KPI row: championship leader and points, points gap to P2, races completed vs remaining.
>   2. Driver standings table (season control), with team championships joined.
>   3. Constructors' standings table (season control): team, points, wins, position.
>   4. Line chart: cumulative points by round for the top 5 drivers.
>   5. Race results for the latest completed round.
>   6. Race schedule with a completed/upcoming indicator.
> - A "data as of" freshness line, plain-language titles with units, responsive layout from \~320px to wide, and light/dark themes from one token object per theme.
> - Export controls (`exportAs`) on the standings table.
> - Save as Draft. Do not promote to Ready yet.

**Validation:** `save_dive` returns a URL and version; every section renders with real data in both themes, and the season control actually filters all sections.

---

## Step 8. Add the conversational layer

The Dive's **AI Chat** turns the dashboard into a conversational analytics surface: it sees the Dive's queries, data, and current filters, so it can answer questions with SQL over the durable tables instead of refetching an API per question. This is why Step 7's plain-language titles and the Dive description matter: they are what the chat reasons over.

**Before relying on it:** verify AI Chat is enabled for your MotherDuck workspace — it is a plan/organization feature, not a property of the Dive itself. If it is disabled, the Dive works normally and you lose only the conversational layer; check with your workspace settings rather than debugging the Dive. Ask it the kinds of questions a dashboard viewer would ask:

- "Who is leading the championship and by how many points?"
- "Compare the top two drivers' points progression this season."
- "Which team has the most constructors' championships in the standings?"

No separate LLM API key and no agent process to run: the conversational layer is a feature of the Dive.

---

## Step 9. Publish

> Validate the Dive once more end to end (both themes, empty/error states, exports), then promote it from Draft to Ready.

Only an admin can mark a Dive Endorsed; a Ready Dive is your finished product. If you later want teammates to trigger `f1_transform` from a button (which chains the ingest), that is the Dive write-back pattern (`useRunFlight` plus a `RUN` grant on the Flight), but it is optional and out of scope here.

---

## 6. Things that will bite you (and the rule that saves you)

- **Always let Vibe CLI call `get_dive_guide` / `get_flight_guide` before writing or saving anything.** They define the current component API, pinned client versions, and runtime limits; code written from memory drifts.
- **Unpinned `duckdb` in `requirements_txt`** is the classic Flight failure: connect fails at runtime. Pin what the guide names.
- **Never hardcode the MotherDuck token or an API key** in Flight source or config. Tokens are injected; API keys live in MotherDuck UI secrets.
- **Deploy Flights without a schedule first.** Schedule only after a validated run and inspected logs.
- **GitHub Sync for Flights:** link a Flight to its repo folder with `CALL md_link_flight_to_github(flight_id := '<uuid>', github := 'owner/repo@main:flights/f1_ingest', include_config := true, include_schedule := false)` (see the Flight guide). Every push that changes the folder deploys a new version, and each version records the commit in `origin.github` plus a check run on that commit; synced fields (source, requirements, chart, and config/schedule when included) can no longer be edited via `update_flight`. The synced folder must contain the entrypoint `main.py`, `requirements.txt`, `flight.metadata.json` and `chart.mmd`. Keep `include_schedule := false` if you want the cron to stay toggleable in the console. Since synced code runs with the Flight owner's MotherDuck access, only merge reviewed PRs.
- **Idempotency over append:** a scheduled Flight that appends will duplicate your standings every day. Replace the season partition in one transaction.
- **Grain before gloss:** a beautiful Dive over a table with duplicate positions is worse than no dashboard at all.
- **Never join on names.** Driver and team name spellings drift between API endpoints and seasons; the stable `driver_id`/`team_id` keys exist precisely so joins survive that drift.
- **Source dates are inconsistent.** The API mixes ISO and `DD/MM/YYYY` in the same field; parse defensively in staging or birthdays and race dates silently fail to cast.
- **Respect the API rate limit.** f1api.dev allows 100 requests per 10 minutes per IP, enforced by a firewall that answers `429` with no JSON body. Stay sequential, stage responses to `/tmp/`, and never loop driver-by-driver when a season-level endpoint exists — the teams endpoint is one call for all ten teams.
- **Unclassified results are rows too.** A `position` of `null` (DNF, DSQ) is valid data; key `race_results` on `(season, round, driver_id)`, never on position.

## 7. Where to go next

- Add a **write-back button** that reruns `f1_transform` from the Dive (`useRunFlight`) for an instant refresh after a race — it chains `f1_ingest`, so one click refreshes the whole pipeline.
- Add **lap times and pit stops** to raw and staging, and a strategy section to the Dive.
- Move from a personal Dive to the **embedded Dive / CFA** path (`motherduck-build-cfa-app`) if this ever becomes a multi-customer product: per-customer databases, service accounts, and embed sessions.