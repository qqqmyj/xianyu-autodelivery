-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_enabled INTEGER NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_flower_enabled;
