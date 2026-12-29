-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_trigger TEXT NOT NULL DEFAULT 'delivery';

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_flower_trigger;
