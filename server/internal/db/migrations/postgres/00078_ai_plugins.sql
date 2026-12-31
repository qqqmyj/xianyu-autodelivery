-- +goose Up
-- AI 插件系统：预置插件与用户自定义 HTTP 插件，按用户隔离启停与密钥。
CREATE TABLE ai_plugins (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '🔌',
    kind TEXT NOT NULL DEFAULT 'http',
    builtin_key TEXT NOT NULL DEFAULT '',
    endpoint TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL DEFAULT 'GET',
    headers_json TEXT NOT NULL DEFAULT '{}',
    params_json TEXT NOT NULL DEFAULT '[]',
    result_path TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    UNIQUE(user_id, code)
);
CREATE INDEX idx_ai_plugins_user ON ai_plugins(user_id, enabled);

-- +goose Down
DROP TABLE ai_plugins;
