package automation

import (
	"context"
	"testing"

	"xianyu-go/internal/db"
	"xianyu-go/internal/xianyu/mtop"
)

// afterDeliveryFlowerClient 是本测试使用的求花客户端替身，记录每个订单的官方求花调用次数。
type afterDeliveryFlowerClient struct {
	orders []string
}

func (f *afterDeliveryFlowerClient) RequireFlower(_ context.Context, _, orderID string) (*mtop.AccountTaskResult, error) {
	f.orders = append(f.orders, orderID)
	return &mtop.AccountTaskResult{Success: true}, nil
}

func (f *afterDeliveryFlowerClient) RateBuyer(context.Context, string, string, string) (*mtop.AccountTaskResult, error) {
	return &mtop.AccountTaskResult{Success: true}, nil
}

func (f *afterDeliveryFlowerClient) FetchAllItems(context.Context, string, int, int) (*mtop.ItemListResult, error) {
	return &mtop.ItemListResult{}, nil
}

func (f *afterDeliveryFlowerClient) PolishItem(context.Context, string, string) (*mtop.AccountTaskResult, error) {
	return &mtop.AccountTaskResult{Success: true}, nil
}

// TestAfterDeliveryFlowerRequestsOfficialCardImmediately 验证发货成功后立即推送官方求花卡片，
// 且后续定时任务与发货后重复回调不会为同一订单重复求花。
func TestAfterDeliveryFlowerRequestsOfficialCardImmediately(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", AutoFlowerEnabled: true, AutoFlowerDeliveryHint: false,
	}); err != nil {
		t.Fatalf("Upsert settings: %v", err)
	}
	flower := &afterDeliveryFlowerClient{}
	sender := &testSender{}
	center := &Center{
		store:   store,
		senders: testSenderProvider{sender: sender},
		taskRunner: accountTaskCoordinator{
			repository: newStoreAccountTaskRepository(store),
			client:     func() AccountTaskClient { return flower },
		},
	}
	task := Task{AccountID: "cid", OrderID: "shipped-order-1", ChatID: "chat-1", BuyerID: "buyer-1"}
	if err := center.afterDeliveryFlower(ctx, task); err != nil {
		t.Fatalf("afterDeliveryFlower: %v", err)
	}
	if len(flower.orders) != 1 || flower.orders[0] != "shipped-order-1" {
		t.Fatalf("发货成功后应立即推送官方求花卡片: %v", flower.orders)
	}
	if len(sender.texts) != 0 {
		t.Fatalf("默认不发送额外文字提醒: %v", sender.texts)
	}
	// 重复回调与确认收货后的定时扫描都不得重复求花。
	if err := center.afterDeliveryFlower(ctx, task); err != nil {
		t.Fatalf("重复调用: %v", err)
	}
	summary, err := center.taskRunner.runAutoFlower(ctx, db.AccountTaskSettings{CookieID: "cid"})
	if err != nil {
		t.Fatalf("runAutoFlower: %v", err)
	}
	if len(flower.orders) != 1 || summary.Found != 0 {
		t.Fatalf("同一订单重复求花: calls=%v summary=%+v", flower.orders, summary)
	}
}
