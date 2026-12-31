-- +goose Up
-- 发货失败重试中心操作历史、AI 回复审计、卡密组独立低库存阈值。
CREATE TABLE delivery_retry_events (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    run_id BIGINT NOT NULL,
    cookie_id VARCHAR(128) NOT NULL DEFAULT '',
    order_id VARCHAR(128) NOT NULL DEFAULT '',
    action VARCHAR(32) NOT NULL,
    note VARCHAR(512) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    INDEX idx_delivery_retry_events_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ai_reply_audits (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    cookie_id VARCHAR(128) NOT NULL,
    chat_id VARCHAR(128) NOT NULL DEFAULT '',
    buyer_id VARCHAR(128) NOT NULL DEFAULT '',
    item_id VARCHAR(128) NOT NULL DEFAULT '',
    user_text TEXT NOT NULL,
    reply_text TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    source VARCHAR(32) NOT NULL DEFAULT '',
    reason VARCHAR(512) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    INDEX idx_ai_reply_audits_user_time (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE card_stock_thresholds (
    user_id BIGINT NOT NULL,
    card_id BIGINT NOT NULL,
    threshold INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    UNIQUE KEY uq_card_stock_thresholds_scope (user_id, card_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- +goose Down
DROP TABLE card_stock_thresholds;
DROP TABLE ai_reply_audits;
DROP TABLE delivery_retry_events;
