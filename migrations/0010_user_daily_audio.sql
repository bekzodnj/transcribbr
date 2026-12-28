-- Track per-user daily audio seconds instead of enforcing a daily request count.
-- day/day_calls are kept for legacy rows and history.
ALTER TABLE user_monthly_usage ADD COLUMN day_seconds INTEGER NOT NULL DEFAULT 0;
