package engine

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

// TestAIChatTranscriptWithoutItemID 验证 AI 在没有商品 ID 时直接读取本地真实聊天记录作为回答上下文。
func TestAIChatTranscriptWithoutItemID(t *testing.T) {
	store, cleanup := newReplyStore(t)
	defer cleanup()
	// ctx 是测试共用上下文。
	ctx := context.Background()
	if _, err := store.DB.ExecContext(ctx, `INSERT INTO chat_sessions (cookie_id,chat_id,buyer_id) VALUES ('cid','chat-1','buyer')`); err != nil {
		t.Fatal(err)
	}
	// rows 是会话中按时间顺序收发的真实聊天文本。
	rows := []struct {
		direction string
		content   string
		sent      int64
	}{
		{"incoming", "你好，这个还在吗？", 1000},
		{"outgoing", "在的，需要可以拍下", 2000},
		{"incoming", "支持网盘下载吗？", 3000},
		{"outgoing", "支持，拍下后自动发链接", 4000},
		{"incoming", "什么时候发？", 5000},
	}
	for _, row := range rows {
		if _, err := store.DB.ExecContext(ctx, `INSERT INTO chat_messages
			(cookie_id,chat_id,message_key,direction,sender_id,message_type,content,sent_at)
			VALUES ('cid','chat-1',?,?,?,?,?,?)`,
			fmt.Sprintf("k-%d", row.sent), row.direction, "buyer", "text", row.content, row.sent); err != nil {
			t.Fatal(err)
		}
	}
	// ai 使用真实数据库读取聊天上下文，不发起任何模型调用。
	ai := NewAIReplier("cid", store, slog.Default())
	// message 是刚到达、已落库的买家消息；不带任何商品 ID。
	message := ChatMessage{AccountID: "cid", ChatID: "chat-1", ItemID: "", SenderUserID: "buyer", Text: "什么时候发？"}
	history, _, isBargain, err := ai.conversationContext(ctx, message)
	if err != nil {
		t.Fatal(err)
	}
	if isBargain {
		t.Fatal("普通咨询不应判定为砍价")
	}
	if len(history) != 4 {
		t.Fatalf("应读到除当前消息外的 4 条聊天上下文，实际 %d: %+v", len(history), history)
	}
	if history[0].Role != "user" || history[0].Content != "你好，这个还在吗？" {
		t.Fatalf("首条上下文应为买家消息: %+v", history[0])
	}
	if history[1].Role != "assistant" || history[1].Content != "在的，需要可以拍下" {
		t.Fatalf("第二条上下文应为本方已发消息: %+v", history[1])
	}
	if history[3].Role != "assistant" || history[3].Content != "支持，拍下后自动发链接" {
		t.Fatalf("末尾上下文应保留此前本方回复: %+v", history[3])
	}
}

// TestItemFactsBlockWithoutItem 验证无商品资料时提示词不出现 0.00 元等误导信息。
func TestItemFactsBlockWithoutItem(t *testing.T) {
	block := itemFactsBlock("", 0, "")
	if !strings.Contains(block, "当前会话未关联具体商品资料") {
		t.Fatalf("无商品资料时应明确提示依据聊天上下文回答: %s", block)
	}
	if strings.Contains(block, "0.00") {
		t.Fatalf("无商品资料时不得出现虚构价格: %s", block)
	}
}
