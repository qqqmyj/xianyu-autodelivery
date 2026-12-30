-- +goose NO TRANSACTION
-- +goose Up
-- SQLite 不支持修改 CHECK 约束，重建通知渠道表以允许 PushPlus 渠道类型。
PRAGMA foreign_keys=OFF;
CREATE TABLE notification_channels_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('qq','ding_talk','dingtalk','feishu','feishu_app','lark','bark','email','webhook','wechat','telegram','pushplus')),
    config TEXT NOT NULL,
    enabled BOOLEAN DEFAULT TRUE,
    user_id INTEGER NOT NULL DEFAULT 1,
    event_types TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
INSERT INTO notification_channels_new (id, name, type, config, enabled, user_id, event_types, created_at, updated_at)
SELECT id, name, type, config, enabled, user_id, event_types, created_at, updated_at FROM notification_channels;
DROP TABLE notification_channels;
ALTER TABLE notification_channels_new RENAME TO notification_channels;
PRAGMA foreign_keys=ON;

-- +goose Down
PRAGMA foreign_keys=OFF;
CREATE TABLE notification_channels_rollback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('qq','ding_talk','dingtalk','feishu','feishu_app','lark','bark','email','webhook','wechat','telegram')),
    config TEXT NOT NULL,
    enabled BOOLEAN DEFAULT TRUE,
    user_id INTEGER NOT NULL DEFAULT 1,
    event_types TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
INSERT INTO notification_channels_rollback (id, name, type, config, enabled, user_id, event_types, created_at, updated_at)
SELECT id, name, type, config, enabled, user_id, event_types, created_at, updated_at FROM notification_channels WHERE type <> 'pushplus';
DROP TABLE notification_channels;
ALTER TABLE notification_channels_rollback RENAME TO notification_channels;
PRAGMA foreign_keys=ON;
