-- +goose Up
-- 自动评价时机：buyer_reviewed（等买家写完评价后再回评）或 confirmed（买家确认收货后即评价）。
ALTER TABLE account_task_settings ADD COLUMN rate_trigger VARCHAR(16) NOT NULL DEFAULT 'buyer_reviewed' AFTER auto_rate_enabled;

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN rate_trigger;
