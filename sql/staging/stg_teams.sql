-- Staging model: stg_teams -> f1_analytics.staging.teams
-- Source: f1_analytics.raw.teams (f1api.dev GET /api/{season}/teams)
-- Grain: one row per team per season. Natural key: (season, team_id).
-- Full rebuild every run: recreate the table, then insert, in one transaction.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.teams (
    season                     INTEGER NOT NULL,
    team_id                    VARCHAR NOT NULL,  -- stable API key; join key across all tables
    team_name                  VARCHAR NOT NULL,
    team_nationality           VARCHAR,
    first_appearance           INTEGER,         -- year; API omits it for some defunct teams
    constructors_championships INTEGER NOT NULL,  -- NULL in the API means zero titles
    drivers_championships      INTEGER NOT NULL,  -- NULL in the API means zero titles
    url                        VARCHAR,
    PRIMARY KEY (season, team_id)
);

COMMENT ON TABLE f1_analytics.staging.teams IS 'One row per team per season, typed and deduped from raw.teams. Join on (season, team_id).';

INSERT INTO f1_analytics.staging.teams
SELECT
    season::INTEGER,
    "teamId"::VARCHAR AS team_id,
    teamName::VARCHAR AS team_name,
    teamNationality::VARCHAR,
    try_cast("firstAppearance" AS INTEGER) AS first_appearance,
    COALESCE(try_cast("constructorsChampionships" AS INTEGER), 0) AS constructors_championships,
    COALESCE(try_cast("driversChampionships" AS INTEGER), 0) AS drivers_championships,
    url::VARCHAR
FROM f1_analytics.raw.teams
QUALIFY row_number() OVER (PARTITION BY season, "teamId" ORDER BY "teamId") = 1;

COMMIT;
