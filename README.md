# f1-analytics

Formula 1 statistics and analytics on MotherDuck.

## Pipeline

`f1api.dev → Flight (f1_ingest) → raw → Flight (f1_transform) → staging → analytics → Dive`

1. **Source** — the [f1api.dev](https://f1api.dev) REST API. Base URL is configured via `F1_BASE_URL` (see `.env.example`).
2. **Ingest Flight** — `flights/f1_ingest/main.py` pulls the API endpoints and lands them in `f1_analytics.raw` with minimal transformation. `chart.mmd` is the Flight Explainer chart (kept outside the source). Both flights are GitHub-synced (`github_link` set via `md_link_flight_to_github`), so source changes deploy from pushes to this repo.
3. **raw** — landed by `f1_ingest` itself (bootstrap CTAS + INSERT from staged JSON); `sql/raw/` is intentionally empty of SQL files.
4. **Transform Flight** — `flights/f1_transform/main.py` always chains after `f1_ingest` (`MD_RUN_FLIGHT` + poll), clones this repo, and runs the model files in `sql/`.
5. **staging** — `sql/staging/`: typed, deduplicated models named per source entity, promoted into `f1_analytics.staging`.
6. **analytics** — `sql/analytics/`: final serving tables in `f1_analytics.analytics`, tracked in `model_manifest.yml`.
7. **Dive** — `dives/f1_analytics_dive.tsx` (F1 Analytics) and `dives/f1_race_results_dive.tsx` (F1 Race Results): React Dives (default export) querying the analytics schema.
8. **assets** — circuit images from `docs/f1_circuits/` loaded into `f1_analytics.assets.circuit_images` (BLOB) by `scripts/load_circuit_images.py`; the race-results Dive renders them inline as `data:` URIs (external images are blocked in the Dive runtime).

The weekly Monday 06:00 UTC cron (`0 6 * 3-12 1`, UTC) lives on `f1_transform`, so a scheduled run covers the whole pipeline. It is metadata-only — toggle it in the MotherDuck console or with `update_flight(schedule_cron = ...)`; no redeploy. Currently **disabled** until the season starts in mid-March. Run on demand with `motherduck flight run flights/f1_transform`; backfill a season with `motherduck flight run flights/f1_ingest --config '{"season":"YYYY"}'`.

## Layout

```
f1-analytics/
├── README.md
├── .env                        # local only, gitignored — F1_BASE_URL
├── .env.example                # committed template: F1_BASE_URL only
├── flights/
│   ├── f1_ingest/
│   │   ├── main.py             # single-file Python job, def main() (GitHub-synced entrypoint)
│   │   ├── requirements.txt    # pinned deps (duckdb pinned to MotherDuck-supported version)
│   │   └── chart.mmd           # Flight Explainer mermaid chart
│   └── f1_transform/
│       ├── main.py             # chains f1_ingest, runs sql/staging + sql/analytics from this repo
│       ├── requirements.txt    # pinned duckdb only
│       └── chart.mmd           # Flight Explainer mermaid chart
├── sql/
│   ├── raw/                    # raw landing DDL (minimal transformation)
│   ├── staging/                # typed, deduped, named per source entity
│   └── analytics/              # serving tables + model_manifest.yml
├── scripts/
│   └── load_circuit_images.py  # emits SQL to load docs/f1_circuits PNGs into assets.circuit_images
├── docs/
│   ├── f1-analytics-on-motherduck-tutorial.md
│   └── f1_circuits/            # one PNG per circuit (+ dummy.png)
└── dives/
    ├── f1_analytics_dive.tsx       # F1 Analytics Dive source (default export)
    └── f1_race_results_dive.tsx    # F1 Race Results Dive source (default export)
```

## Setup

```bash
motherduck login                                   # authenticate the CLI
cp .env.example .env                               # local config, never committed
motherduck flight push flights/f1_ingest          # publish the ingestion Flight
motherduck flight push flights/f1_transform       # publish the transform Flight (chained)
motherduck flight run flights/f1_transform        # run the full pipeline on demand (raw → staging → analytics)
python scripts/load_circuit_images.py > /tmp/circuit_images.sql
motherduck query --database f1_analytics --file /tmp/circuit_images.sql   # load circuit images into assets
motherduck dive push dives/f1_analytics_dive.tsx   # publish the Dives
```

## Conventions

- Fully qualified object names: `"f1_analytics"."schema"."table"`.
- `raw` lands data with minimal transformation; typing, deduplication and naming happen in `staging`; `analytics` holds wide serving tables.
- No secrets, tokens, or keys in any committed file — `.env` is gitignored and only ever holds `F1_BASE_URL`.
