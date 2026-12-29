-- +goose Up
-- 官方求花卡片在发货成功后即可推送，额外文字提醒默认关闭，避免与官方卡片重复打扰。
UPDATE account_task_settings SET auto_flower_delivery_hint = 0;

-- +goose Down
-- 历史默认开启的文字提醒无法从已关闭状态自动区分，回滚仅保留结构不变。
