package engine

import (
	"context"
	"time"

	"xianyu-go/internal/db"
)

// recordAIReplyAudit 写入一条 AI 回复审计，记录发出内容、拦截原因或转人工状态。
// 写入失败或未装配审计仓储时静默跳过，不得影响正常回复链路。
func recordAIReplyAudit(ctx context.Context, store *db.Store, cookieID string, m ChatMessage, res *ReplyResult, status, reason string) {
	if store == nil || store.AIReplyAudit == nil || cookieID == "" || store.Cookies == nil {
		return
	}
	userID, err := store.Cookies.GetOwnerID(ctx, cookieID)
	if err != nil || userID <= 0 {
		return
	}
	row := db.AIReplyAuditRow{
		CookieID: cookieID, ChatID: m.ChatID, BuyerID: m.SenderUserID, ItemID: m.ItemID,
		UserText: m.Text, Status: status, Reason: reason,
	}
	if res != nil {
		row.ReplyText = res.Text
		row.Source = res.Source
		if row.ReplyText == "" && res.ImageURL != "" {
			row.ReplyText = "[图片]"
		}
	}
	auditCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = store.AIReplyAudit.Record(auditCtx, userID, row)
}

// auditReply 是 ReplyService 的记录封装，仅在回复来源为 AI 时写入审计，避免关键词与默认回复刷量。
func (r *ReplyService) auditReply(ctx context.Context, m ChatMessage, res *ReplyResult, status, reason string) {
	if r == nil || r.store == nil || (res != nil && res.Source != "" && res.Source != "AI") {
		return
	}
	recordAIReplyAudit(ctx, r.store, r.cookieID, m, res, status, reason)
}
