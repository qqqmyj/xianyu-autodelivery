package automation

import (
	"context"
	"testing"

	"xianyu-go/internal/db"
)

// TestAfterDeliveryFlowerHintSendsOnceWithCustomText 验证发货成功后按订单幂等发送自定义求花提醒。
func TestAfterDeliveryFlowerHintSendsOnceWithCustomText(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoFlowerEnabled: true, AutoFlowerDeliveryHint: true, FlowerHintText: "收到后送我小红花哦",
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}
	task := Task{AccountID: "cid", OrderID: "flower-hint-1", ChatID: "chat-1", BuyerID: "buyer-1"}
	if err := center.afterDeliveryFlowerHint(ctx, task); err != nil {
		t.Fatalf("afterDeliveryFlowerHint: %v", err)
	}
	if len(sender.texts) != 1 || sender.texts[0] != "收到后送我小红花哦" {
		t.Fatalf("发送内容不符合预期: %v", sender.texts)
	}
	if err := center.afterDeliveryFlowerHint(ctx, task); err != nil {
		t.Fatalf("重复调用: %v", err)
	}
	if len(sender.texts) != 1 {
		t.Fatalf("同一订单重复发送提醒: %v", sender.texts)
	}
}

// TestAfterDeliveryFlowerHintRespectsSwitchAndDefaultText 验证开关关闭时不发送，空文案使用默认提醒。
func TestAfterDeliveryFlowerHintRespectsSwitchAndDefaultText(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}

	// 自动求花关闭时，不发送发货提醒。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoFlowerEnabled: false, AutoFlowerDeliveryHint: true,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	if err := center.afterDeliveryFlowerHint(ctx, Task{
		AccountID: "cid", OrderID: "flower-hint-2", ChatID: "chat-1", BuyerID: "buyer-1",
	}); err != nil {
		t.Fatalf("afterDeliveryFlowerHint: %v", err)
	}
	if len(sender.texts) != 0 {
		t.Fatalf("自动求花关闭时不应发送: %v", sender.texts)
	}

	// 发货提醒关闭时，不发送提醒。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoFlowerEnabled: true, AutoFlowerDeliveryHint: false,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	if err := center.afterDeliveryFlowerHint(ctx, Task{
		AccountID: "cid", OrderID: "flower-hint-3", ChatID: "chat-1", BuyerID: "buyer-1",
	}); err != nil {
		t.Fatalf("afterDeliveryFlowerHint: %v", err)
	}
	if len(sender.texts) != 0 {
		t.Fatalf("发货提醒关闭时不应发送: %v", sender.texts)
	}

	// 空文案使用默认提醒。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoFlowerEnabled: true, AutoFlowerDeliveryHint: true,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	if err := center.afterDeliveryFlowerHint(ctx, Task{
		AccountID: "cid", OrderID: "flower-hint-4", ChatID: "chat-1", BuyerID: "buyer-1",
	}); err != nil {
		t.Fatalf("afterDeliveryFlowerHint: %v", err)
	}
	if len(sender.texts) != 1 || sender.texts[0] != defaultFlowerHintText {
		t.Fatalf("默认提醒文案不符合预期: %v", sender.texts)
	}
}
