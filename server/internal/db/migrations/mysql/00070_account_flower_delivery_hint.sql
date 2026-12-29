-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_delivery_hint TINYINT(1) NOT NULL DEFAULT 1 AFTER auto_flower_enabled;
ALTER TABLE account_task_settings ADD COLUMN flower_hint_text TEXT NOT NULL DEFAULT '' AFTER auto_flower_delivery_hint;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN flower_hint_text;
ALTER TABLE account_task_settings DROP COLUMN auto_flower_delivery_hint;
