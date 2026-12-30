-- +goose Up
-- 扩展通知渠道类型约束，允许 PushPlus 多渠道推送。
ALTER TABLE notification_channels DROP CONSTRAINT IF EXISTS notification_channels_type_check;
ALTER TABLE notification_channels ADD CONSTRAINT notification_channels_type_check CHECK (type IN ('qq','ding_talk','dingtalk','feishu','feishu_app','lark','bark','email','webhook','wechat','telegram','pushplus'));

-- +goose Down
DELETE FROM notification_channels WHERE type = 'pushplus';
ALTER TABLE notification_channels DROP CONSTRAINT IF EXISTS notification_channels_type_check;
ALTER TABLE notification_channels ADD CONSTRAINT notification_channels_type_check CHECK (type IN ('qq','ding_talk','dingtalk','feishu','feishu_app','lark','bark','email','webhook','wechat','telegram'));
