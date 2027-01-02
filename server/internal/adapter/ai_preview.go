// ai_preview.go 为设置页提供只读 AI 试问适配器，复用真实 AI 回复链路但不写入买家会话。
package adapter

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"xianyu-go/internal/db"
	"xianyu-go/internal/engine"
)

// AIPreview 把数据库仓储与 AI 回复引擎桥接成设置页试问 Port。
type AIPreview struct {
	// store 保存只读配置与商品资料所需的数据库聚合入口。
	store *db.Store
	// logger 透传给 AI 引擎记录上游异常。
	logger *slog.Logger
}

// NewAIPreview 构造设置页试问适配器。
func NewAIPreview(store *db.Store, logger *slog.Logger) *AIPreview {
	return &AIPreview{store: store, logger: logger}
}

// Preview 按账号当前角色卡、店铺知识和模型配置生成试问回复。
func (p *AIPreview) Preview(ctx context.Context, cookieID, question string) (string, error) {
	if p == nil || p.store == nil {
		return "", errors.New("AI 试问服务未初始化")
	}
	result, err := engine.PreviewReply(ctx, p.store, cookieID, question, p.logger)
	if err != nil {
		return "", err
	}
	if result == nil || strings.TrimSpace(result.Text) == "" {
		return "", errors.New("当前设置下 AI 未生成回复，请确认已启用 AI 并配置模型密钥")
	}
	return result.Text, nil
}

// LearnKnowledge 读取账号历史聊天记录并调用模型提炼待确认的常见问答，不写入数据库。
// chatLimit 与 perChatLimit 控制读取的会话数与每会话最近消息条数，传 0 时使用默认值。
func (p *AIPreview) LearnKnowledge(ctx context.Context, cookieID string, chatLimit, perChatLimit int) ([]db.AIKnowledgeCandidate, error) {
	if p == nil || p.store == nil {
		return nil, errors.New("AI 学习服务未初始化")
	}
	return engine.LearnChatKnowledge(ctx, p.store, cookieID, chatLimit, perChatLimit, p.logger)
}

// PreviewStream 在设置页试问时逐段回调模型输出，返回完整回复文本。
func (p *AIPreview) PreviewStream(ctx context.Context, cookieID, question string, onDelta func(string)) (string, error) {
	if p == nil || p.store == nil {
		return "", errors.New("AI 试问服务未初始化")
	}
	result, err := engine.PreviewReplyStream(ctx, p.store, cookieID, question, onDelta, p.logger)
	if err != nil {
		return "", err
	}
	if result == nil || strings.TrimSpace(result.Text) == "" {
		return "", errors.New("当前设置下 AI 未生成回复，请确认已启用 AI 并配置模型密钥")
	}
	return result.Text, nil
}
