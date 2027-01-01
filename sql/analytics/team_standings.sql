-- Analytics model: analytics.team_standings
-- Sources: staging.constructors_standings + staging.teams
-- Grain: one row per team per season (constructors' championship).
-- points/wins are the OFFICIAL constructors' championship values from the API
-- (raw.constructors_standings), NOT derived by summing race results -- fastest-lap
-- and sprint points plus post-race penalties make the official table the source of truth.
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.analytics.team_standings (
    season    INTEGER NOT NULL,
    position  INTEGER NOT NULL,
    team_id   VARCHAR NOT NULL,  -- join key to team_stats and race_results
    team_name VARCHAR NOT NULL,
    points    INTEGER NOT NULL,
    wins      INTEGER NOT NULL,
    PRIMARY KEY (season, position),
    CHECK (position > 0),
    CHECK (points >= 0),
    CHECK (wins >= 0)
);

COMMENT ON TABLE f1_analytics.analytics.team_standings IS 'Grain: one row per team per season. Official constructors'' championship points ingested from the API, not derived.';

INSERT INTO f1_analytics.analytics.team_standings
SELECT
    cs.season,
    cs.position,
    cs.team_id,
    t.team_name,
    cs.points,
    cs.wins
FROM f1_analytics.staging.constructors_standings cs
JOIN f1_analytics.staging.teams t
  ON t.season = cs.season AND t.team_id = cs.team_id;

COMMIT;
