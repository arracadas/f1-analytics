-- Staging model: stg_constructors_standings -> f1_analytics.staging.constructors_standings
-- Source: f1_analytics.raw.constructors_standings (f1api.dev GET /api/{season}/constructors-championship)
-- Grain: one row per team per season. Natural key: (season, team_id).
-- Team names come from the join to staging.teams on (season, team_id).
-- Full rebuild every run.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.constructors_standings (
    season            INTEGER NOT NULL,
    classification_id INTEGER,
    team_id           VARCHAR NOT NULL,
    position          INTEGER NOT NULL,
    points            INTEGER NOT NULL,
    wins              INTEGER NOT NULL,
    PRIMARY KEY (season, team_id)
);

COMMENT ON TABLE f1_analytics.staging.constructors_standings IS 'Constructors'' championship standings per season, deduped from raw.constructors_standings. Join on (season, team_id).';

INSERT INTO f1_analytics.staging.constructors_standings
SELECT
    season::INTEGER,
    try_cast(classificationId AS INTEGER) AS classification_id,
    "teamId"::VARCHAR AS team_id,
    position::INTEGER,
    points::INTEGER,
    wins::INTEGER
FROM f1_analytics.raw.constructors_standings
QUALIFY row_number() OVER (PARTITION BY season, "teamId" ORDER BY "teamId") = 1;

COMMIT;
