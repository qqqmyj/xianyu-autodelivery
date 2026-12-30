-- +goose NO TRANSACTION
-- +goose Up
-- 全能 AI 开关：开启后所有买家消息优先直连用户大模型，不受关键词、店铺模板或商品资料限制。
ALTER TABLE ai_reply_settings ADD COLUMN ai_omni_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- +goose Down
ALTER TABLE ai_reply_settings DROP COLUMN ai_omni_enabled;
