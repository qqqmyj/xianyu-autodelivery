package automation

import (
	"context"
	"strings"
	"testing"

	"xianyu-go/internal/db"
)

// TestSendFlowerThanksSendsOnceWithCustomText 验证收到小红花后按订单幂等回复自定义感谢文案。
func TestSendFlowerThanksSendsOnceWithCustomText(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", FlowerThanksEnabled: true, FlowerThanksText: "谢谢宝宝的小红花～",
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}
	task := Task{AccountID: "cid", OrderID: "flower-thanks-1", ChatID: "chat-1", BuyerID: "buyer-1"}
	settings, err := store.AccountTasks.Get(ctx, "cid")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	center.sendFlowerThanks(ctx, settings, task)
	if len(sender.texts) != 1 || sender.texts[0] != "谢谢宝宝的小红花～" {
		t.Fatalf("发送内容不符合预期: %v", sender.texts)
	}
	// 同一订单重复推送只回复一次。
	center.sendFlowerThanks(ctx, settings, task)
	if len(sender.texts) != 1 {
		t.Fatalf("同一订单重复回复感谢: %v", sender.texts)
	}
}

// TestSendFlowerThanksRespectsSwitchAndDefaultText 验证开关关闭不回复、空文案用默认、缺会话信息跳过。
func TestSendFlowerThanksRespectsSwitchAndDefaultText(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}

	// 开关关闭时不回复。
	settings, err := store.AccountTasks.Get(ctx, "cid")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	center.sendFlowerThanks(ctx, settings, Task{AccountID: "cid", OrderID: "ft-2", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 0 {
		t.Fatalf("开关关闭时不应回复: %v", sender.texts)
	}

	// 开启后空文案使用默认感谢。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", FlowerThanksEnabled: true,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	settings, err = store.AccountTasks.Get(ctx, "cid")
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	center.sendFlowerThanks(ctx, settings, Task{AccountID: "cid", OrderID: "ft-3", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 1 || sender.texts[0] != defaultFlowerThanksText {
		t.Fatalf("默认感谢文案不符合预期: %v", sender.texts)
	}

	// 缺少会话或买家标识时安全跳过。
	center.sendFlowerThanks(ctx, settings, Task{AccountID: "cid", OrderID: "ft-4"})
	if len(sender.texts) != 1 {
		t.Fatalf("缺少会话信息不应回复: %v", sender.texts)
	}
}

// TestSendBuyerReviewedThanksSendsOnceIndependently 验证买家评价后感谢回复独立于自动回评开关且按订单幂等。
func TestSendBuyerReviewedThanksSendsOnceIndependently(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	// 自动回评保持关闭，仅开启评价感谢：证明两者互相独立。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoRateEnabled: false, RateTrigger: db.RateTriggerBuyerReviewed,
		RateThanksEnabled: true, RateThanksText: "谢谢老板的好评呀～",
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}
	center.sendBuyerReviewedThanks(ctx, Task{AccountID: "cid", OrderID: "rt-1", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 1 || sender.texts[0] != "谢谢老板的好评呀～" {
		t.Fatalf("发送内容不符合预期: %v", sender.texts)
	}
	// 同一订单重复推送不重复回复。
	center.sendBuyerReviewedThanks(ctx, Task{AccountID: "cid", OrderID: "rt-1", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 1 {
		t.Fatalf("同一订单重复回复感谢: %v", sender.texts)
	}
	// 开关关闭时其他订单不回复。
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoRateEnabled: false, RateThanksEnabled: false,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	center.sendBuyerReviewedThanks(ctx, Task{AccountID: "cid", OrderID: "rt-2", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 1 {
		t.Fatalf("开关关闭时不应回复: %v", sender.texts)
	}
}

// TestSendBuyerReviewedThanksUsesDefaultText 验证评价感谢空文案回退默认文案。
func TestSendBuyerReviewedThanksUsesDefaultText(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", RateThanksEnabled: true,
	}); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	sender := &testSender{}
	center := &Center{store: store, senders: testSenderProvider{sender: sender}}
	center.sendBuyerReviewedThanks(ctx, Task{AccountID: "cid", OrderID: "rt-3", ChatID: "chat-1", BuyerID: "buyer-1"})
	if len(sender.texts) != 1 || !strings.Contains(sender.texts[0], "谢谢老板的好评") {
		t.Fatalf("默认评价感谢文案不符合预期: %v", sender.texts)
	}
}
