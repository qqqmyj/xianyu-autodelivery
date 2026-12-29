-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_trigger VARCHAR(16) NOT NULL DEFAULT 'delivery' AFTER auto_flower_enabled;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_flower_trigger;
