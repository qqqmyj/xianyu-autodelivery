-- +goose Up
-- AI 插件系统：预置插件与用户自定义 HTTP 插件，按用户隔离启停与密钥。
CREATE TABLE ai_plugins (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    description TEXT NOT NULL,
    icon VARCHAR(32) NOT NULL DEFAULT '🔌',
    kind VARCHAR(16) NOT NULL DEFAULT 'http',
    builtin_key VARCHAR(64) NOT NULL DEFAULT '',
    endpoint TEXT NOT NULL,
    method VARCHAR(16) NOT NULL DEFAULT 'GET',
    headers_json TEXT NOT NULL,
    params_json TEXT NOT NULL,
    result_path VARCHAR(256) NOT NULL DEFAULT '',
    api_key TEXT,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    is_builtin TINYINT(1) NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    UNIQUE KEY uk_ai_plugins_user_code (user_id, code),
    INDEX idx_ai_plugins_user (user_id, enabled),
    CONSTRAINT fk_ai_plugins_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- +goose Down
DROP TABLE ai_plugins;
