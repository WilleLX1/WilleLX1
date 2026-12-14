CREATE TABLE analytics_hourly (
  bucket TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('page_view', 'github_click', 'cv_click')),
  page TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (bucket, event, page)
) WITHOUT ROWID;

CREATE TABLE analytics_daily (
  day TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('page_view', 'github_click', 'cv_click')),
  page TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (day, event, page)
) WITHOUT ROWID;

CREATE TABLE traffic_daily (
  day TEXT NOT NULL,
  dimension TEXT NOT NULL CHECK (dimension IN ('country', 'source', 'device', 'os', 'browser')),
  category TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (day, dimension, category)
) WITHOUT ROWID;

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hourly_days INTEGER NOT NULL CHECK (hourly_days BETWEEN 1 AND 30),
  daily_days INTEGER NOT NULL CHECK (daily_days BETWEEN hourly_days AND 180),
  collection_enabled INTEGER NOT NULL CHECK (collection_enabled IN (0, 1)),
  last_cleanup TEXT
);

INSERT INTO settings (id, hourly_days, daily_days, collection_enabled)
VALUES (1, 30, 180, 1);
