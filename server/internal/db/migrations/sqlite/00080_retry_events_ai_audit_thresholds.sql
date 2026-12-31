-- +goose Up
-- 发货失败重试中心操作历史、AI 回复审计、卡密组独立低库存阈值。
CREATE TABLE delivery_retry_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    run_id INTEGER NOT NULL,
    cookie_id TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_delivery_retry_events_user ON delivery_retry_events(user_id, created_at);

CREATE TABLE ai_reply_audits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    cookie_id TEXT NOT NULL,
    chat_id TEXT NOT NULL DEFAULT '',
    buyer_id TEXT NOT NULL DEFAULT '',
    item_id TEXT NOT NULL DEFAULT '',
    user_text TEXT NOT NULL DEFAULT '',
    reply_text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_reply_audits_user_time ON ai_reply_audits(user_id, created_at);

CREATE TABLE card_stock_thresholds (
    user_id INTEGER NOT NULL,
    card_id INTEGER NOT NULL,
    threshold INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    UNIQUE(user_id, card_id)
);

-- +goose Down
DROP TABLE card_stock_thresholds;
DROP TABLE ai_reply_audits;
DROP TABLE delivery_retry_events;
