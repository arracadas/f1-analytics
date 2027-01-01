-- Analytics model: analytics.race_results
-- Sources: staging.race_results + staging.race_schedule + staging.drivers + staging.teams
-- Grain: one row per driver per race, including DNFs.
-- All joins on stable IDs: (season, round), (season, driver_id), (season, team_id).
-- position stays nullable here (DNF/DSQ/NC are real rows): no PK membership, no CHECK.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.analytics.race_results (
    season         INTEGER NOT NULL,
    "round"        INTEGER NOT NULL,
    driver_id      VARCHAR NOT NULL,
    race_name      VARCHAR NOT NULL,
    race_date      DATE NOT NULL,
    position       INTEGER,           -- nullable: null when no classified position (DNF, DSQ, NC)
    grid_position  INTEGER NOT NULL,  -- 0 = pit-lane start; baseline for net position change
    finishing_time VARCHAR,           -- raw API string: absolute '1:42:06.304' for the winner, gap '+8.481' otherwise (parsed into time_s/gap_s in staging)
    driver_name    VARCHAR NOT NULL,
    team_id        VARCHAR NOT NULL,
    team_name      VARCHAR NOT NULL,
    points         INTEGER NOT NULL,
    retired        BOOLEAN NOT NULL,
    PRIMARY KEY (season, "round", driver_id),
    CHECK ("round" > 0),
    CHECK (points >= 0)
);

COMMENT ON TABLE f1_analytics.analytics.race_results IS 'Grain: one row per driver per race (incl. DNFs). Serving table joining staging.race_results with schedule and driver/team attributes on stable IDs.';

INSERT INTO f1_analytics.analytics.race_results
SELECT
    rr.season,
    rr."round",
    rr.driver_id,
    rs.race_name,
    rs.race_date,
    rr.position,
    rr.grid_position,
    rr.finishing_time,
    d.driver_name,
    rr.team_id,
    t.team_name,
    rr.points,
    rr.retired
FROM f1_analytics.staging.race_results rr
JOIN f1_analytics.staging.race_schedule rs
  ON rs.season = rr.season AND rs."round" = rr."round"
JOIN f1_analytics.staging.drivers d
  ON d.season = rr.season AND d.driver_id = rr.driver_id
JOIN f1_analytics.staging.teams t
  ON t.season = rr.season AND t.team_id = rr.team_id;

COMMIT;
