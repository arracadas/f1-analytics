-- Staging model: stg_race_schedule -> f1_analytics.staging.race_schedule
-- Source: f1_analytics.raw.race_schedule (f1api.dev GET /api/{season}, key `races`)
-- Grain: one row per race per season. Natural key: (season, round).
-- Session times (fp1/fp2/fp3/qualy/sprint) are kept as date+time pairs.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.race_schedule (
    season             INTEGER NOT NULL,
    "round"            INTEGER NOT NULL,
    race_id            VARCHAR NOT NULL,
    race_name          VARCHAR NOT NULL,
    championship_id    VARCHAR,
    laps               INTEGER,
    url                VARCHAR,
    circuit_id         VARCHAR NOT NULL,
    circuit_name       VARCHAR NOT NULL,
    circuit_country    VARCHAR,
    circuit_city       VARCHAR,
    race_date          DATE NOT NULL,
    race_time          VARCHAR,          -- 'HH:MM:SSZ', UTC
    fp1_date           DATE, fp1_time           VARCHAR,
    fp2_date           DATE, fp2_time           VARCHAR,
    fp3_date           DATE, fp3_time           VARCHAR,
    qualy_date         DATE, qualy_time         VARCHAR,
    sprint_qualy_date  DATE, sprint_qualy_time  VARCHAR,
    sprint_race_date   DATE, sprint_race_time   VARCHAR,
    completed_flag     BOOLEAN NOT NULL,   -- race_date <= current_date
    PRIMARY KEY (season, "round")
);

COMMENT ON TABLE f1_analytics.staging.race_schedule IS 'One row per race per season from raw.race_schedule, with session times flattened. Join on (season, round).';

INSERT INTO f1_analytics.staging.race_schedule
SELECT
    season::INTEGER,
    "round"::INTEGER AS "round",
    raceId::VARCHAR AS race_id,
    raceName::VARCHAR AS race_name,
    championshipId::VARCHAR,
    try_cast(laps AS INTEGER),
    url::VARCHAR,
    circuit.circuitId::VARCHAR AS circuit_id,
    circuit.circuitName::VARCHAR AS circuit_name,
    circuit.country::VARCHAR AS circuit_country,
    circuit.city::VARCHAR AS circuit_city,
    schedule.race.date::DATE AS race_date,
    schedule.race.time::VARCHAR AS race_time,
    schedule.fp1.date AS fp1_date,         schedule.fp1.time::VARCHAR AS fp1_time,
    schedule.fp2.date AS fp2_date,         schedule.fp2.time::VARCHAR AS fp2_time,
    schedule.fp3.date AS fp3_date,         schedule.fp3.time::VARCHAR AS fp3_time,
    schedule.qualy.date AS qualy_date,     schedule.qualy.time::VARCHAR AS qualy_time,
    schedule.sprintQualy.date AS sprint_qualy_date,   schedule.sprintQualy.time::VARCHAR AS sprint_qualy_time,
    schedule.sprintRace.date AS sprint_race_date,     schedule.sprintRace.time::VARCHAR AS sprint_race_time,
    (schedule.race.date::DATE <= current_date) AS completed_flag
FROM f1_analytics.raw.race_schedule
QUALIFY row_number() OVER (PARTITION BY season, "round" ORDER BY "round") = 1;

COMMIT;
