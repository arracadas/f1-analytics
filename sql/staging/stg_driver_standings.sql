-- Staging model: stg_driver_standings -> f1_analytics.staging.driver_standings
-- Source: f1_analytics.raw.driver_standings (f1api.dev GET /api/{season}/drivers-championship)
-- Grain: one row per driver per season. Natural key: (season, driver_id).
-- Names are NOT taken from the embedded structs here; analytics joins on
-- (season, driver_id) / (season, team_id) into staging.drivers / staging.teams.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.driver_standings (
    season            INTEGER NOT NULL,
    classification_id INTEGER,
    driver_id         VARCHAR NOT NULL,
    team_id           VARCHAR NOT NULL,
    position          INTEGER NOT NULL,
    points            INTEGER NOT NULL,
    wins              INTEGER NOT NULL,
    PRIMARY KEY (season, driver_id)
);

COMMENT ON TABLE f1_analytics.staging.driver_standings IS 'Driver championship standings per season, deduped from raw.driver_standings. Join on (season, driver_id) / (season, team_id).';

INSERT INTO f1_analytics.staging.driver_standings
SELECT
    season::INTEGER,
    try_cast(classificationId AS INTEGER) AS classification_id,
    "driverId"::VARCHAR AS driver_id,
    "teamId"::VARCHAR AS team_id,
    position::INTEGER,
    points::INTEGER,
    wins::INTEGER
FROM f1_analytics.raw.driver_standings
QUALIFY row_number() OVER (PARTITION BY season, "driverId" ORDER BY "driverId") = 1;

COMMIT;
