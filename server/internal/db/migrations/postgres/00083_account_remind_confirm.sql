-- +goose Up
-- 自动提醒收货：remind_confirm_enabled 开关 + remind_confirm_delay_hours 发货后延迟小时数（0 表示发货后立即）。
ALTER TABLE account_task_settings ADD COLUMN remind_confirm_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE account_task_settings ADD COLUMN remind_confirm_delay_hours INTEGER NOT NULL DEFAULT 24;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN remind_confirm_delay_hours;
ALTER TABLE account_task_settings DROP COLUMN remind_confirm_enabled;
