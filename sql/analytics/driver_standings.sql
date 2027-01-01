-- Analytics model: analytics.driver_standings
-- Sources: staging.driver_standings + staging.drivers + staging.teams
-- Grain: one row per driver per season (driver championship standings).
-- All joins on stable IDs: (season, driver_id) and (season, team_id); names are attributes.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.analytics.driver_standings (
    season      INTEGER NOT NULL,
    position    INTEGER NOT NULL,
    driver_id   VARCHAR NOT NULL,  -- join key, e.g. 'max_verstappen'
    driver_name VARCHAR NOT NULL,
    team_id     VARCHAR NOT NULL,  -- join key
    team_name   VARCHAR NOT NULL,
    points      INTEGER NOT NULL,
    PRIMARY KEY (season, position),
    CHECK (position > 0),
    CHECK (points >= 0)
);

COMMENT ON TABLE f1_analytics.analytics.driver_standings IS 'Grain: one row per driver per season. Driver championship standings; positions are always classified.';

INSERT INTO f1_analytics.analytics.driver_standings
SELECT
    ds.season,
    ds.position,
    ds.driver_id,
    d.driver_name,
    ds.team_id,
    t.team_name,
    ds.points
FROM f1_analytics.staging.driver_standings ds
JOIN f1_analytics.staging.drivers d
  ON d.season = ds.season AND d.driver_id = ds.driver_id
JOIN f1_analytics.staging.teams t
  ON t.season = ds.season AND t.team_id = ds.team_id;

COMMIT;
