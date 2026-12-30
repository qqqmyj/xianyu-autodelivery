-- +goose NO TRANSACTION
-- +goose Up
-- 角色卡、店铺知识与回答参数：让 AI 以指定人设、真实时间和商家资料回答买家。
ALTER TABLE ai_reply_settings ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'warm_seller';
ALTER TABLE ai_reply_settings ADD COLUMN persona_custom TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_reply_settings ADD COLUMN shop_knowledge TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_reply_settings ADD COLUMN ai_temperature REAL NOT NULL DEFAULT 0.7;
ALTER TABLE ai_reply_settings ADD COLUMN chat_context_limit INTEGER NOT NULL DEFAULT 16;

-- +goose Down
ALTER TABLE ai_reply_settings DROP COLUMN chat_context_limit;
ALTER TABLE ai_reply_settings DROP COLUMN ai_temperature;
ALTER TABLE ai_reply_settings DROP COLUMN shop_knowledge;
ALTER TABLE ai_reply_settings DROP COLUMN persona_custom;
ALTER TABLE ai_reply_settings DROP COLUMN persona_id;
