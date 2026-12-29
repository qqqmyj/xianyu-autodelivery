-- +goose Up
-- 官方求花卡片在发货成功后即可推送，额外文字提醒默认关闭，避免与官方卡片重复打扰。
ALTER TABLE account_task_settings ALTER COLUMN auto_flower_delivery_hint SET DEFAULT 0;
UPDATE account_task_settings SET auto_flower_delivery_hint = 0;

-- +goose Down
ALTER TABLE account_task_settings ALTER COLUMN auto_flower_delivery_hint SET DEFAULT 1;
