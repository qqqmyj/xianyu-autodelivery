-- +goose Up
-- AI 增强：工具调用、每日预算、流式输出、账号级协议覆盖；以及商品知识库、用量统计、库存预警状态。
ALTER TABLE ai_reply_settings ADD COLUMN ai_tools_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ai_reply_settings ADD COLUMN ai_daily_budget INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_reply_settings ADD COLUMN ai_stream_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_reply_settings ADD COLUMN ai_protocol TEXT NOT NULL DEFAULT '';

CREATE TABLE ai_item_knowledge (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cookie_id TEXT NOT NULL,
    item_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX idx_ai_item_knowledge_scope ON ai_item_knowledge(user_id, cookie_id, item_id);

CREATE TABLE ai_usage_daily (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cookie_id TEXT NOT NULL,
    day TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    total_latency_ms BIGINT NOT NULL DEFAULT 0,
    UNIQUE(user_id, cookie_id, day)
);
CREATE INDEX idx_ai_usage_daily_user_day ON ai_usage_daily(user_id, day);

CREATE TABLE stock_alert_state (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cookie_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_key TEXT NOT NULL,
    remaining INTEGER NOT NULL DEFAULT 0,
    last_alert_at BIGINT NOT NULL DEFAULT 0,
    UNIQUE(user_id, cookie_id, target_type, target_key)
);
CREATE INDEX idx_stock_alert_state_scope ON stock_alert_state(user_id, cookie_id);

-- +goose Down
DROP TABLE stock_alert_state;
DROP TABLE ai_usage_daily;
DROP TABLE ai_item_knowledge;
ALTER TABLE ai_reply_settings DROP COLUMN ai_protocol;
ALTER TABLE ai_reply_settings DROP COLUMN ai_stream_enabled;
ALTER TABLE ai_reply_settings DROP COLUMN ai_daily_budget;
ALTER TABLE ai_reply_settings DROP COLUMN ai_tools_enabled;
