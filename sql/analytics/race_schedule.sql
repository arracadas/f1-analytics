-- Analytics model: analytics.race_schedule
-- Source: staging.race_schedule
-- Grain: one row per race per season.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.analytics.race_schedule (
    season         INTEGER NOT NULL,
    "round"        INTEGER NOT NULL,
    race_name      VARCHAR NOT NULL,
    circuit        VARCHAR NOT NULL,  -- circuit name
    race_date      DATE NOT NULL,
    completed_flag BOOLEAN NOT NULL,  -- derived in staging: race_date <= current_date
    PRIMARY KEY (season, "round"),
    CHECK ("round" > 0)
);

COMMENT ON TABLE f1_analytics.analytics.race_schedule IS 'Grain: one row per race per season. Session-level detail lives in staging.race_schedule.';

INSERT INTO f1_analytics.analytics.race_schedule
SELECT
    season,
    "round",
    race_name,
    circuit_name AS circuit,
    race_date,
    completed_flag
FROM f1_analytics.staging.race_schedule;

COMMIT;
