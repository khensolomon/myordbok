-- The app's count of its own use (worker/routes/counting.js, docs/usage.md):
-- the day's totals per site, worked out hourly from Analytics Engine by
-- worker/lib/usage-rollup.js. A row is one total: metric and key (devices
-- by platform, lookups, minutes, a feature's times, a country, a version,
-- an hour's sittings…). Only ever raised, never lowered.
CREATE TABLE usage_daily (
	site   TEXT    NOT NULL,            -- local, beta or live (USAGE_SITE)
	day    TEXT    NOT NULL,            -- 2026-12-23, UTC
	metric TEXT    NOT NULL,
	key    TEXT    NOT NULL DEFAULT '',
	n      INTEGER NOT NULL,
	PRIMARY KEY (site, day, metric, key)
);

-- The rollup's last run per site: when, whether it went through, and what it said.
CREATE TABLE usage_rollups (
	site    TEXT    PRIMARY KEY,
	ran_at  INTEGER NOT NULL,
	ok      INTEGER NOT NULL,
	message TEXT    NOT NULL DEFAULT '',
	rows    INTEGER NOT NULL DEFAULT 0
);
