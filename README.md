# f1-analytics

Formula 1 statistics and analytics on MotherDuck.

## Pipeline

`f1api.dev → Flight (f1_ingest) → raw → staging → analytics → Dive`

1. **Source** — the [f1api.dev](https://f1api.dev) REST API. Base URL is configured via `F1_BASE_URL` (see `.env.example`).
2. **Flight** — `flights/f1_ingest/flight.py` pulls API endpoints and lands them in `f1_analytics.raw` with minimal transformation. `chart.mmd` is the Flight Explainer chart (kept outside the source).
3. **raw** — `sql/raw/`: landing DDL / CTAS into `f1_analytics.raw`.
4. **staging** — `sql/staging/`: typed, deduplicated models named per source entity, promoted into `f1_analytics.staging`.
5. **analytics** — `sql/analytics/`: final serving tables in `f1_analytics.analytics`, tracked in `model_manifest.yml`.
6. **Dive** — `dives/f1_analytics_dive.tsx`: React Dive (default export) querying the analytics schema.

## Layout

```
f1-analytics/
├── README.md
├── .env                        # local only, gitignored — F1_BASE_URL
├── .env.example                # committed template: F1_BASE_URL only
├── flights/
│   └── f1_ingest/
│       ├── flight.py           # single-file Python job, def main()
│       ├── requirements.txt    # pinned deps (duckdb pinned to MotherDuck-supported version)
│       └── chart.mmd           # Flight Explainer mermaid chart
├── sql/
│   ├── raw/                    # raw landing DDL (minimal transformation)
│   ├── staging/                # typed, deduped, named per source entity
│   └── analytics/              # serving tables + model_manifest.yml
└── dives/
    └── f1_analytics_dive.tsx   # React Dive source (default export)
```

## Setup

```bash
motherduck login                                   # authenticate the CLI
cp .env.example .env                               # local config, never committed
motherduck flight push flights/f1_ingest          # publish the ingestion Flight
motherduck query --file sql/raw/<model>.sql        # run SQL models against f1_analytics
motherduck dive push dives/f1_analytics_dive.tsx   # publish the Dive
```

## Conventions

- Fully qualified object names: `"f1_analytics"."schema"."table"`.
- `raw` lands data with minimal transformation; typing, deduplication and naming happen in `staging`; `analytics` holds wide serving tables.
- No secrets, tokens, or keys in any committed file — `.env` is gitignored and only ever holds `F1_BASE_URL`.
