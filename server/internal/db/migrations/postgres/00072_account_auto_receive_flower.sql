-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_receive_flower_enabled INTEGER NOT NULL DEFAULT 1;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_receive_flower_enabled;
