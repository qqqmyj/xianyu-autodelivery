package automation

import (
	"context"
	"strings"
	"testing"
)

// buyerReviewedReminderProbe 记录自动化中心是否在买家评价事件到达时发送事实提醒。
type buyerReviewedReminderProbe struct {
	// reminders 保存每次提醒收到的账号、买家、订单与商品标识。
	reminders []string
	// calls 保存提醒入口被调用的次数。
	calls int
}

// NotifyAutomationRun 记录旧版统一通知入口，满足 Notifier 兼容接口。
func (p *buyerReviewedReminderProbe) NotifyAutomationRun(context.Context, int64, string, string, string, string, string, string) {}

// NotifyBuyerReviewedReminder 记录买家评价事实提醒。
func (p *buyerReviewedReminderProbe) NotifyBuyerReviewedReminder(_ context.Context, accountID, buyerID, orderID, itemID string) {
	p.calls++
	p.reminders = append(p.reminders, accountID+"/"+buyerID+"/"+orderID+"/"+itemID)
}

// TestBuyerReviewedReminderDeliveredOnEvent 验证买家评价事件到达即发提醒：与自动回评设置解耦，通知器缺失时安全跳过。
func TestBuyerReviewedReminderDeliveredOnEvent(t *testing.T) {
	// probe 保存提醒探针。
	probe := &buyerReviewedReminderProbe{}
	// delivery 是使用探针的通知协调器。
	delivery := deliveryNotifier{current: func() Notifier { return probe }}
	delivery.notifyBuyerReviewedReminder(context.Background(), "cid", "buyer-1", "order-1", "item-1")
	if probe.calls != 1 || len(probe.reminders) != 1 || probe.reminders[0] != "cid/buyer-1/order-1/item-1" {
		t.Fatalf("reminders=%v calls=%d", probe.reminders, probe.calls)
	}
	// nilDelivery 模拟未注入通知器的部署：不得 panic。
	var nilDelivery deliveryNotifier
	nilDelivery.notifyBuyerReviewedReminder(context.Background(), "cid", "buyer", "order", "item")
	// notifiable 返回不实现提醒能力的旧版通知器：类型断言失败时安全跳过。
	var legacy Notifier = legacyOnlyNotifier{}
	plain := deliveryNotifier{current: func() Notifier { return legacy }}
	plain.notifyBuyerReviewedReminder(context.Background(), "cid", "buyer", "order", "item")
	if probe.calls != 1 {
		t.Fatalf("旧版通知器不应触发提醒，calls=%d", probe.calls)
	}
	// reminder 描述文案应包含买家与订单事实。
	if !strings.Contains(probe.reminders[0], "order-1") {
		t.Fatalf("提醒应携带订单事实: %v", probe.reminders)
	}
}

// legacyOnlyNotifier 是只实现基础终态通知的旧版通知器。
type legacyOnlyNotifier struct{}

// NotifyAutomationRun 实现基础终态通知入口。
func (legacyOnlyNotifier) NotifyAutomationRun(context.Context, int64, string, string, string, string, string, string) {}
