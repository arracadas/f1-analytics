-- Staging model: stg_drivers -> f1_analytics.staging.drivers
-- Source: f1_analytics.raw.drivers (f1api.dev GET /api/{season}/drivers)
-- Grain: one row per driver per season. Natural key: (season, driver_id).
-- Full rebuild every run: recreate the table, then insert, in one transaction.
BEGIN;

CREATE OR REPLACE TABLE f1_analytics.staging.drivers (
    season      INTEGER NOT NULL,
    driver_id   VARCHAR NOT NULL,  -- stable API key, e.g. 'max_verstappen'; join key across all tables
    name        VARCHAR NOT NULL,
    surname     VARCHAR NOT NULL,
    driver_name VARCHAR NOT NULL,  -- display form: name + surname
    nationality VARCHAR,
    birthday    DATE,              -- defensive parse: API mixes ISO '2006-08-25' and 'DD/MM/YYYY' '15/02/1998'
    number      INTEGER,           -- nullable: API omits it for some drivers
    short_name  VARCHAR,
    url         VARCHAR,
    image       VARCHAR,
    team_id     VARCHAR,           -- stable API key of the driver's team this season
    PRIMARY KEY (season, driver_id)
);

COMMENT ON TABLE f1_analytics.staging.drivers IS 'One row per driver per season, typed and deduped from raw.drivers. Join on (season, driver_id).';

INSERT INTO f1_analytics.staging.drivers
SELECT
    season::INTEGER,
    "driverId"::VARCHAR AS driver_id,
    name::VARCHAR,
    surname::VARCHAR,
    trim(name || ' ' || surname)::VARCHAR AS driver_name,
    nationality::VARCHAR,
    COALESCE(try_strptime(birthday, '%Y-%m-%d'), try_strptime(birthday, '%d/%m/%Y'))::DATE AS birthday,
    try_cast(number AS INTEGER),
    "shortName"::VARCHAR AS short_name,
    url::VARCHAR,
    image::VARCHAR,
    "teamId"::VARCHAR AS team_id
FROM f1_analytics.raw.drivers
QUALIFY row_number() OVER (PARTITION BY season, "driverId" ORDER BY "driverId") = 1;

COMMIT;
