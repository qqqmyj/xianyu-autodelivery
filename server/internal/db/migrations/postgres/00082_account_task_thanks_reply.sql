-- +goose Up
-- 收到小红花后自动回复感谢：flower_thanks_enabled 开关 + flower_thanks_text 自定义文案。
-- 买家评价后自动回复感谢：rate_thanks_enabled 开关 + rate_thanks_text 自定义文案。
ALTER TABLE account_task_settings ADD COLUMN flower_thanks_enabled SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE account_task_settings ADD COLUMN flower_thanks_text VARCHAR(500) NOT NULL DEFAULT '';
ALTER TABLE account_task_settings ADD COLUMN rate_thanks_enabled SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE account_task_settings ADD COLUMN rate_thanks_text VARCHAR(500) NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE account_task_settings DROP COLUMN flower_thanks_text;
ALTER TABLE account_task_settings DROP COLUMN flower_thanks_enabled;
ALTER TABLE account_task_settings DROP COLUMN rate_thanks_text;
ALTER TABLE account_task_settings DROP COLUMN rate_thanks_enabled;
