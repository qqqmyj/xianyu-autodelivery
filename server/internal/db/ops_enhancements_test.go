package db

import (
	"context"
	"testing"
)

// TestCardStockThresholdsRoundTrip 验证卡密组独立阈值可写入、覆盖、读取与清除。
func TestCardStockThresholdsRoundTrip(t *testing.T) {
	store, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.CardStockThresholds.Set(ctx, 1, 9, 3); err != nil {
		t.Fatalf("写入阈值失败: %v", err)
	}
	if got, err := store.CardStockThresholds.Get(ctx, 1, 9); err != nil || got != 3 {
		t.Fatalf("读取阈值=%d err=%v，期望 3", got, err)
	}
	if err := store.CardStockThresholds.Set(ctx, 1, 9, 8); err != nil {
		t.Fatalf("覆盖阈值失败: %v", err)
	}
	if got, _ := store.CardStockThresholds.Get(ctx, 1, 9); got != 8 {
		t.Fatalf("覆盖后阈值=%d，期望 8", got)
	}
	if err := store.CardStockThresholds.Set(ctx, 1, 9, 0); err != nil {
		t.Fatalf("清除阈值失败: %v", err)
	}
	if got, _ := store.CardStockThresholds.Get(ctx, 1, 9); got != 0 {
		t.Fatalf("清除后阈值=%d，期望 0", got)
	}
}

// TestAIReplyAuditRecordAndFilter 验证 AI 回复审计可按账号与状态过滤并按时间倒序返回。
func TestAIReplyAuditRecordAndFilter(t *testing.T) {
	store, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	rows := []AIReplyAuditRow{
		{CookieID: "acc-1", ChatID: "chat-1", BuyerID: "buyer-1", UserText: "在吗", ReplyText: "在的", Status: "sent", Source: "AI"},
		{CookieID: "acc-1", ChatID: "chat-2", UserText: "降价", Status: "blocked", Source: "AI", Reason: "人工介入"},
		{CookieID: "acc-2", ChatID: "chat-3", UserText: "你好", ReplyText: "你好", Status: "sent", Source: "AI"},
	}
	for _, row := range rows {
		if err := store.AIReplyAudit.Record(ctx, 1, row); err != nil {
			t.Fatalf("写入审计失败: %v", err)
		}
	}
	all, err := store.AIReplyAudit.List(ctx, 1, "acc-1", "", 10)
	if err != nil || len(all) != 2 {
		t.Fatalf("按账号过滤应返回 2 条，got %d err=%v", len(all), err)
	}
	blocked, err := store.AIReplyAudit.List(ctx, 1, "acc-1", "blocked", 10)
	if err != nil || len(blocked) != 1 || blocked[0].Reason != "人工介入" {
		t.Fatalf("按状态过滤失败: %+v err=%v", blocked, err)
	}
}

// TestDeliveryRetryEventsAndTrend 验证重试事件写入、倒序读取与近 7 天趋势统计。
func TestDeliveryRetryEventsAndTrend(t *testing.T) {
	store, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.Automation.RecordDeliveryRetryEvent(ctx, 1, 42, "acc-1", "order-1", "failed", "超时"); err != nil {
		t.Fatalf("写入失败事件失败: %v", err)
	}
	if err := store.Automation.RecordDeliveryRetryEvent(ctx, 1, 42, "acc-1", "order-1", "retry", "用户立即重试"); err != nil {
		t.Fatalf("写入重试事件失败: %v", err)
	}
	events, err := store.Automation.ListDeliveryRetryEvents(ctx, 1, 10)
	if err != nil || len(events) != 2 || events[0].Action != "retry" {
		t.Fatalf("事件应按时间倒序返回: %+v err=%v", events, err)
	}
	trend, err := store.Automation.DeliveryRetryTrend(ctx, 1, 7)
	if err != nil || len(trend) != 7 {
		t.Fatalf("趋势应返回 7 天，got %d err=%v", len(trend), err)
	}
	if trend[6].Count != 1 {
		t.Fatalf("今日失败数应为 1，got %+v", trend[6])
	}
}

// TestDataCardStocksPerCard 验证每个启用数据卡密组的剩余数量分开统计。
func TestDataCardStocksPerCard(t *testing.T) {
	store, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	if ok, err := store.Users.Create(ctx, "stock-user", "stock@example.com", "password"); err != nil || !ok {
		t.Fatalf("创建用户失败: ok=%v err=%v", ok, err)
	}
	user, err := store.Users.GetByUsername(ctx, "stock-user")
	if err != nil {
		t.Fatalf("读取用户失败: %v", err)
	}
	if _, err := store.Cards.Create(ctx, &CardFull{Name: "组A", Type: "data", DataContent: "K1\nK2\n", Enabled: true, UserID: user.ID}); err != nil {
		t.Fatalf("创建卡密组失败: %v", err)
	}
	if _, err := store.Cards.Create(ctx, &CardFull{Name: "组B", Type: "data", DataContent: "K3\n", Enabled: true, UserID: user.ID}); err != nil {
		t.Fatalf("创建卡密组失败: %v", err)
	}
	stocks, err := store.Cards.DataCardStocks(ctx, user.ID)
	if err != nil || len(stocks) != 2 {
		t.Fatalf("应返回 2 个卡密组，got %+v err=%v", stocks, err)
	}
	if stocks[0].Remaining+stocks[1].Remaining != 3 {
		t.Fatalf("总剩余应为 3，got %+v", stocks)
	}
}
