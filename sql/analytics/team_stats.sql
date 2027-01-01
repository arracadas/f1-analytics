-- Analytics model: analytics.team_stats
-- Source: staging.teams
-- Grain: one row per team per season. constructors_championships / drivers_championships
-- are CUMULATIVE title counts as of that season (historical seasons retain their values) --
-- not points, and not the same as team_standings.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.analytics.team_stats (
    season                     INTEGER NOT NULL,
    team_id                    VARCHAR NOT NULL,  -- join key
    team_name                  VARCHAR NOT NULL,
    constructors_championships INTEGER NOT NULL,
    drivers_championships      INTEGER NOT NULL,
    first_appearance           INTEGER NOT NULL,  -- falls back to the season year when the API omits it (defunct teams)
    PRIMARY KEY (season, team_id),
    CHECK (constructors_championships >= 0),
    CHECK (drivers_championships >= 0)
);

COMMENT ON TABLE f1_analytics.analytics.team_stats IS 'Grain: one row per team per season. All-time championship title counts as of that season and first-appearance year.';

INSERT INTO f1_analytics.analytics.team_stats
SELECT
    season,
    team_id,
    team_name,
    constructors_championships,
    drivers_championships,
    COALESCE(first_appearance, season) AS first_appearance
FROM f1_analytics.staging.teams;

COMMIT;
