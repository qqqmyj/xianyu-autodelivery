-- +goose Up
ALTER TABLE account_task_settings ADD COLUMN auto_flower_delivery_hint INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_task_settings ADD COLUMN flower_hint_text TEXT NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN flower_hint_text;
ALTER TABLE account_task_settings DROP COLUMN auto_flower_delivery_hint;
