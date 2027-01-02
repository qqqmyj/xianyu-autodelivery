package server

import (
	"context"
	"errors"
	"net/http"
	"strings"

	settingsapp "xianyu-go/internal/application/settings"
	"xianyu-go/internal/db"
)

// AIKnowledgeLearnPort 是 AI 从聊天记录学习常见问答的可选能力接口。
type AIKnowledgeLearnPort interface {
	// LearnKnowledge 读取账号历史聊天记录并返回提炼后的待确认问答候选。
	// chatLimit 与 perChatLimit 控制读取的会话数与每会话最近消息条数，传 0 时使用默认值。
	LearnKnowledge(ctx context.Context, cookieID string, chatLimit, perChatLimit int) ([]db.AIKnowledgeCandidate, error)
}

// aiKnowledgeLearnRequest 是触发 AI 聊天知识学习的 HTTP 请求 DTO。
type aiKnowledgeLearnRequest struct {
	CookieID string `json:"cookie_id"`
	// ChatLimit 是要读取的最近会话数量，缺省或 0 使用默认值，最大 60。
	ChatLimit int `json:"chat_limit"`
	// PerChatLimit 是每个会话读取的最近消息条数，缺省或 0 使用默认值，最大 30。
	PerChatLimit int `json:"per_chat_limit"`
}

// scanAIKnowledgeLearning 读取账号历史聊天记录，调用模型提炼常见问答并返回待确认列表。
func (s *Server) scanAIKnowledgeLearning(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	if s.aiPreview == nil {
		writeErr(w, http.StatusServiceUnavailable, "AI 服务尚未就绪")
		return
	}
	learnPort, ok := s.aiPreview.(AIKnowledgeLearnPort)
	if !ok {
		writeErr(w, http.StatusServiceUnavailable, "AI 学习服务尚未就绪")
		return
	}
	var req aiKnowledgeLearnRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	cookieID := strings.TrimSpace(req.CookieID)
	if cookieID == "" {
		writeErr(w, http.StatusBadRequest, "缺少账号标识")
		return
	}
	// 校验账号归属；尚未保存过 AI 配置时允许继续，后续可直接使用全局模型完成学习。
	if _, err := s.settingsApplication().GetAIReply(r.Context(), sess.UserID, cookieID); err != nil && !errors.Is(err, settingsapp.ErrConfigNotFound) {
		if writeSettingsAccountError(w, err) {
			return
		}
		writeInternalErr(w, r, http.StatusInternalServerError, "校验账号失败", err)
		return
	}
	rows, err := learnPort.LearnKnowledge(r.Context(), cookieID, req.ChatLimit, req.PerChatLimit)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	if rows == nil {
		rows = []db.AIKnowledgeCandidate{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
}
