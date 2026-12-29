-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_receive_flower_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER auto_flower_enabled;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN auto_receive_flower_enabled;
