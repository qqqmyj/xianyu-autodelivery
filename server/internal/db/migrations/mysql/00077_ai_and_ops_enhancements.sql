-- +goose Up
-- AI 增强：工具调用、每日预算、流式输出、账号级协议覆盖；以及商品知识库、用量统计、库存预警状态。
ALTER TABLE ai_reply_settings ADD COLUMN ai_tools_enabled TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE ai_reply_settings ADD COLUMN ai_daily_budget INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_reply_settings ADD COLUMN ai_stream_enabled TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE ai_reply_settings ADD COLUMN ai_protocol VARCHAR(32) NOT NULL DEFAULT '';

CREATE TABLE ai_item_knowledge (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    cookie_id VARCHAR(128) NOT NULL,
    item_id VARCHAR(128) NOT NULL DEFAULT '',
    title VARCHAR(128) NOT NULL,
    content TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    INDEX idx_ai_item_knowledge_scope (user_id, cookie_id, item_id),
    CONSTRAINT fk_ai_item_knowledge_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_usage_daily (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    cookie_id VARCHAR(128) NOT NULL,
    day VARCHAR(16) NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    total_latency_ms BIGINT NOT NULL DEFAULT 0,
    UNIQUE KEY uq_ai_usage_daily_scope (user_id, cookie_id, day),
    INDEX idx_ai_usage_daily_user_day (user_id, day),
    CONSTRAINT fk_ai_usage_daily_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE stock_alert_state (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    cookie_id VARCHAR(128) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_key VARCHAR(128) NOT NULL,
    remaining INTEGER NOT NULL DEFAULT 0,
    last_alert_at BIGINT NOT NULL DEFAULT 0,
    UNIQUE KEY uq_stock_alert_state_scope (user_id, cookie_id, target_type, target_key),
    INDEX idx_stock_alert_state_scope2 (user_id, cookie_id),
    CONSTRAINT fk_stock_alert_state_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- +goose Down
DROP TABLE stock_alert_state;
DROP TABLE ai_usage_daily;
DROP TABLE ai_item_knowledge;
ALTER TABLE ai_reply_settings DROP COLUMN ai_protocol;
ALTER TABLE ai_reply_settings DROP COLUMN ai_stream_enabled;
ALTER TABLE ai_reply_settings DROP COLUMN ai_daily_budget;
ALTER TABLE ai_reply_settings DROP COLUMN ai_tools_enabled;
