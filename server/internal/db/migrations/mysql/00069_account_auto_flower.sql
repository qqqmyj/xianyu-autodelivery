-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_enabled TINYINT(1) NOT NULL DEFAULT 0 AFTER auto_rate_enabled;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_flower_enabled;
