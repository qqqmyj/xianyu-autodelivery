package engine

import (
	"context"
	"testing"
	"time"

	"xianyu-go/internal/db"
)

// sessionItemFixture 在角色夹具上补充本地会话商品恢复能力，模拟同一会话后续消息不带 itemId 的闲鱼推送。
type sessionItemFixture struct {
	*localOwnershipHandlerFixture
	// itemID 是本地会话已绑定且已确认属于本账号的商品 ID。
	itemID string
}

// ChatSessionItemID 返回本地会话恢复的商品 ID。
func (f *sessionItemFixture) ChatSessionItemID(_ context.Context, _, chatID string) (string, error) {
	if chatID != "chat-1" {
		return "", nil
	}
	return f.itemID, nil
}

// TestSameChatFollowupWithoutItemIDStillAutoReplies 验证首条带商品深链回复后，同会话后续不带 itemId 的消息仍可自动回复。
func TestSameChatFollowupWithoutItemIDStillAutoReplies(t *testing.T) {
	store, cleanup := newReplyStore(t)
	defer cleanup()
	ctx := context.Background()
	if _, err := store.DB.ExecContext(ctx, `INSERT INTO default_replies (cookie_id,enabled,reply_content) VALUES ('cid',1,'自动欢迎')`); err != nil {
		t.Fatal(err)
	}
	sender := &recordingSender{}
	reply := NewReplyService("cid", store, sender, nil, nil, nil)
	fixture := &sessionItemFixture{
		localOwnershipHandlerFixture: &localOwnershipHandlerFixture{
			roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}},
			owned:              true,
		},
		itemID: "item-1",
	}
	done := make(chan struct{}, 8)
	dispatcher := newMessageDispatcher(messageDispatcherConfig{
		CookieID: "cid", Reply: reply,
		CurrentCookie:  func() string { return "unb=self" },
		CurrentHandler: func() Handler { return fixture },
		BeginTask: func() (context.Context, func(), bool) {
			return context.Background(), func() { done <- struct{}{} }, true
		},
	})
	defer dispatcher.stop()
	frame := func(text, url, msgID string) map[string]any {
		return map[string]any{"1": map[string]any{
			"2": "chat-1@goofish",
			"10": map[string]any{
				"bizTag":          `{"messageId":"` + msgID + `"}`,
				"reminderContent": text,
				"senderUserId":    "buyer",
				"senderNick":      "买家",
				"reminderUrl":     url,
				"sessionType":     "1",
			},
		}}
	}
	waitTasks := func(count int) {
		t.Helper()
		for i := 0; i < count; i++ {
			select {
			case <-done:
			case <-time.After(8 * time.Second):
				t.Fatal("防抖回复任务超时未完成")
			}
		}
	}
	// 首条消息从商品详情页发起，深链带 itemId；自动回复链保存 seller 角色并发送欢迎语。
	dispatcher.handleMessageContext(ctx, frame("你好", "fleamarket://message_chat?itemId=item-1&peerUserId=buyer", "msg-1"))
	waitTasks(1)
	if len(sender.texts) != 1 {
		t.Fatalf("首条消息应触发一次自动回复，实际 %d", len(sender.texts))
	}
	if fixture.role.AccountRole != "seller" || fixture.role.RoleItemID != "item-1" {
		t.Fatalf(" seller 角色未保存: %+v", fixture.role)
	}
	// 同会话后续消息只带聊天深链，不带 itemId；应从本地会话恢复商品并继续回复。
	dispatcher.handleMessageContext(ctx, frame("人么", "fleamarket://message_chat?peerUserId=buyer", "msg-2"))
	waitTasks(1)
	if len(sender.texts) != 2 {
		t.Fatalf("同会话后续消息应触发第二次自动回复，实际 %d", len(sender.texts))
	}
	fixture.mu.Lock()
	defer fixture.mu.Unlock()
	if len(fixture.chats) != 2 || fixture.chats[1].ItemID != "item-1" {
		t.Fatalf("后续消息未恢复本地商品标识: %+v", fixture.chats)
	}
}

// TestChatSessionItemIDRequiresSellerRole 验证数据库只返回已绑定卖家角色的会话商品。
func TestChatSessionItemIDRequiresSellerRole(t *testing.T) {
	store, cleanup := newReplyStore(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.Chats.UpsertSession(ctx, db.ChatSession{CookieID: "cid", ChatID: "chat-1", ItemID: "item-1", BuyerID: "buyer"}); err != nil {
		t.Fatal(err)
	}
	got, err := store.Chats.SessionItemID(ctx, "cid", "chat-1")
	if err != nil || got != "" {
		t.Fatalf("未确认 seller 角色时不应恢复商品: got=%q err=%v", got, err)
	}
	if err := store.Chats.UpdateSessionRole(ctx, "cid", "chat-1", "item-1", "seller", "buyer", "self", "local_item"); err != nil {
		t.Fatal(err)
	}
	got, err = store.Chats.SessionItemID(ctx, "cid", "chat-1")
	if err != nil || got != "item-1" {
		t.Fatalf("已确认 seller 角色应恢复商品 item-1: got=%q err=%v", got, err)
	}
}
