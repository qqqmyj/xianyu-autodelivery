-- +goose Up
-- 全场景客服并入全能 AI：历史 full_service 账号统一开启 ai_omni_enabled，行为升级为全能 AI。
UPDATE ai_reply_settings SET ai_omni_enabled = TRUE WHERE ai_mode = 'full_service' AND ai_omni_enabled = FALSE;

-- +goose Down
-- 仅升级标记，不恢复为旧模式，避免覆盖用户后续设置。
SELECT 1;
