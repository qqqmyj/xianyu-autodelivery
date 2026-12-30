-- +goose Up
-- MySQL 初始表未对渠道类型建 CHECK 约束，保留编号对齐。
SELECT 1;

-- +goose Down
SELECT 1;
