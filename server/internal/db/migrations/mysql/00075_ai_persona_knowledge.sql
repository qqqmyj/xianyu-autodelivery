-- +goose NO TRANSACTION
-- +goose Up
-- MySQL TEXT 列不支持字面默认值，使用可空列并由应用层 COALESCE 兜底。
ALTER TABLE ai_reply_settings ADD COLUMN persona_id VARCHAR(64) NOT NULL DEFAULT 'warm_seller';
ALTER TABLE ai_reply_settings ADD COLUMN persona_custom TEXT NULL;
ALTER TABLE ai_reply_settings ADD COLUMN shop_knowledge TEXT NULL;
ALTER TABLE ai_reply_settings ADD COLUMN ai_temperature DOUBLE NOT NULL DEFAULT 0.7;
ALTER TABLE ai_reply_settings ADD COLUMN chat_context_limit INTEGER NOT NULL DEFAULT 16;

-- +goose Down
ALTER TABLE ai_reply_settings DROP COLUMN chat_context_limit;
ALTER TABLE ai_reply_settings DROP COLUMN ai_temperature;
ALTER TABLE ai_reply_settings DROP COLUMN shop_knowledge;
ALTER TABLE ai_reply_settings DROP COLUMN persona_custom;
ALTER TABLE ai_reply_settings DROP COLUMN persona_id;
