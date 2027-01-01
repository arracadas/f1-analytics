-- Staging model: stg_race_results -> f1_analytics.staging.race_results
-- Source: f1_analytics.raw.race_results (f1api.dev GET /api/{season}/{round}/race, one row
--         per classification entry; the entry itself is the JSON column `result`)
-- Grain: one row per driver per race, including DNFs. Natural key: (season, round, driver_id).
-- Full rebuild every run.
--
-- API quirks handled here:
--   * position: JSON number for classified rows, null for DNF/DSQ/NC -> nullable INTEGER
--   * time: absolute 'H:MM:SS.mmm' for the winner, '+SS.mmm' gap for finishers,
--     '+N lap(s)' for lapped cars, 'DNF (n)' for non-finishers
--   * retired: string ('' = finished, else the retirement reason); mapped to BOOLEAN
--   * gridPosition: omitted for pit-lane starts -> 0 (0 means pit-lane start)
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.race_results (
    season         INTEGER NOT NULL,
    "round"        INTEGER NOT NULL,
    race_id        VARCHAR NOT NULL,
    position       INTEGER,            -- nullable: no classified position for DNF/DSQ/NC
    driver_id      VARCHAR NOT NULL,
    team_id        VARCHAR NOT NULL,
    grid_position  INTEGER NOT NULL,   -- 0 = pit-lane start
    points         INTEGER NOT NULL,
    finishing_time VARCHAR,            -- raw API string, kept as-is
    time_s         DOUBLE,              -- absolute seconds; for gap rows filled as winner_time + gap
    gap_s          DOUBLE,              -- seconds behind the winner; NULL for the winner
    retired        BOOLEAN NOT NULL,
    PRIMARY KEY (season, "round", driver_id)
);

COMMENT ON TABLE f1_analytics.staging.race_results IS 'One row per driver per race (incl. DNFs), exploded from raw.race_results JSON. Join on (season, round), (season, driver_id), (season, team_id).';

INSERT INTO f1_analytics.staging.race_results
WITH parsed AS (
    SELECT
        season::INTEGER AS season,
        "round"::INTEGER AS "round",
        race_id::VARCHAR AS race_id,
        try_cast(json_extract_string(result, '$.position') AS INTEGER) AS position,
        json_extract_string(result, '$.driverId') AS driver_id,
        json_extract_string(result, '$.teamId') AS team_id,
        COALESCE(try_cast(json_extract_string(result, '$.gridPosition') AS INTEGER), 0) AS grid_position,
        COALESCE(try_cast(json_extract_string(result, '$.points') AS INTEGER), 0) AS points,
        json_extract_string(result, '$.time') AS finishing_time,
        CASE
            WHEN regexp_matches(json_extract_string(result, '$.time'), '^\d+:\d{2}:\d{2}(\.\d+)?$')
            THEN string_split(json_extract_string(result, '$.time'), ':')[1]::DOUBLE * 3600
               + string_split(json_extract_string(result, '$.time'), ':')[2]::DOUBLE * 60
               + string_split(json_extract_string(result, '$.time'), ':')[3]::DOUBLE
        END AS abs_s,
        CASE
            WHEN json_extract_string(result, '$.time') LIKE '+%'
            THEN try_cast(substr(json_extract_string(result, '$.time'), 2) AS DOUBLE)
        END AS gap_s,
        COALESCE(nullif(json_extract_string(result, '$.retired'), '') IS NOT NULL, FALSE) AS retired
    FROM f1_analytics.raw.race_results
)
SELECT
    season,
    "round",
    race_id,
    position,
    driver_id,
    team_id,
    grid_position,
    points,
    finishing_time,
    COALESCE(abs_s, max(abs_s) OVER (PARTITION BY season, "round") + gap_s) AS time_s,
    gap_s,
    retired
FROM parsed
QUALIFY row_number() OVER (PARTITION BY season, "round", driver_id ORDER BY driver_id) = 1;

COMMIT;
