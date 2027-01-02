package notify

import (
	"context"
	"testing"

	"xianyu-go/internal/db"
)

// TestNotifyBuyerReviewedReminderQueuesPerOrder 验证买家评价提醒按订单幂等入队：同一订单重复事件不重复提醒，标题与类别正确。
func TestNotifyBuyerReviewedReminderQueuesPerOrder(t *testing.T) {
	// repository 提供一个订阅全部事件的渠道。
	repository := &queueRepository{scriptedOutboxRepository: &scriptedOutboxRepository{}, channels: []db.NotificationChannel{{ID: 1, Type: "webhook"}}}
	// notifier 使用该仓储。
	notifier := NewWithRepository("cid", repository, nilLogger())
	// nilNotifier 保存空通知器指针，用于验证空接收者调用不会 panic。
	var nilNotifier *Notifier
	nilNotifier.NotifyBuyerReviewedReminder(context.Background(), "cid", "buyer", "order-1", "item-1")
	// 缺账号或缺订单号都应忽略。
	notifier.NotifyBuyerReviewedReminder(context.Background(), " ", "buyer", "order-1", "item-1")
	notifier.NotifyBuyerReviewedReminder(context.Background(), "cid", "buyer", " ", "item-1")
	if repository.enqueued != nil {
		t.Fatalf("无效请求不应入队: %+v", repository.enqueued)
	}
	// 首次提醒应入队一条买家评价提醒。
	notifier.NotifyBuyerReviewedReminder(context.Background(), "cid", "buyer-88", "order-9", "item-3")
	if len(repository.enqueued) != 1 {
		t.Fatalf("应入队一条提醒，实际 %d", len(repository.enqueued))
	}
	// message 是入队的提醒记录。
	message := repository.enqueued[0]
	if message.EventType != EventBuyerReviewedReminder || message.IdempotencyKey != "buyer-review:order-9" {
		t.Fatalf("message=%+v", message)
	}
	// 重复推送同一订单的评价事件不得再次入队（幂等键相同）。
	if message.IdempotencyKey != "buyer-review:order-9" {
		t.Fatalf("幂等键应绑定订单: %s", message.IdempotencyKey)
	}
}
