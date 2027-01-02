package automation

import (
	"context"
	"strings"
	"testing"
	"time"

	"xianyu-go/internal/db"
	"xianyu-go/internal/xianyu/mtop"
)

// fakeRemindConfirmClient 在通用账号任务替身上补充官方「提醒收货」能力并记录调用订单。
type fakeRemindConfirmClient struct {
	*fakeAccountTaskClient
	// calls 按调用顺序保存被提醒的订单号。
	calls []string
	// err 返回本次提醒失败原因；为空表示成功。
	err error
}

// RemindConfirm 记录一次提醒收货调用并返回预设结果。
func (f *fakeRemindConfirmClient) RemindConfirm(_ context.Context, _ string, orderID string) (*mtop.AccountTaskResult, error) {
	f.calls = append(f.calls, orderID)
	if f.err != nil {
		return nil, f.err
	}
	return &mtop.AccountTaskResult{Success: true, Message: "ok"}, nil
}

// seedShippedOrder 写入一笔已发货本地订单，并把发货时间覆盖为指定时刻。
func seedShippedOrder(t *testing.T, store *db.Store, orderID string, shippedAt time.Time) {
	t.Helper()
	sysShip := true
	if err := store.Orders.Upsert(context.Background(), orderID, db.OrderUpsertOpts{
		CookieID: "cid", OrderStatus: "shipped", SystemShipped: &sysShip,
	}); err != nil {
		t.Fatalf("写入已发货订单 %s: %v", orderID, err)
	}
	if _, err := store.DB.ExecContext(context.Background(), `UPDATE orders SET shipped_at=? WHERE order_id=?`,
		shippedAt.UTC().Format(time.RFC3339), orderID); err != nil {
		t.Fatalf("写入发货时间 %s: %v", orderID, err)
	}
}

// TestRemindConfirmManualBatchAndDailyIdempotent 验证手动批量提醒只提醒已发货未确认收货订单，且同一天同一订单不会重复提醒。
func TestRemindConfirmManualBatchAndDailyIdempotent(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	seedShippedOrder(t, store, "order-1", time.Now().Add(-2*time.Hour))
	client := &fakeRemindConfirmClient{fakeAccountTaskClient: &fakeAccountTaskClient{}}
	center := NewWithDependencies(store, testSenderProvider{sender: &testSender{}}, nil, CenterDependencies{AccountTaskClient: client})
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", RateContent: "交易愉快", PolishTime: "03:00",
		RemindConfirmEnabled: true, RemindConfirmDelayHours: 24,
	}); err != nil {
		t.Fatal(err)
	}
	summary, err := center.RunAccountTask(ctx, "cid", TaskRemindConfirm)
	if err != nil || summary.Success != 1 || len(client.calls) != 1 || client.calls[0] != "order-1" {
		t.Fatalf("首次手动提醒结果错误: summary=%+v calls=%v err=%v", summary, client.calls, err)
	}
	summary, err = center.RunAccountTask(ctx, "cid", TaskRemindConfirm)
	if err != nil || summary.Success != 0 || len(client.calls) != 1 {
		t.Fatalf("同日重复提醒应被跳过: summary=%+v calls=%v err=%v", summary, client.calls, err)
	}
	runs, err := store.AccountTasks.RecentRuns(ctx, "cid", 10)
	if err != nil || len(runs) != 1 || runs[0].TaskType != TaskRemindConfirm || runs[0].RunDate != beijingNow().Format("2006-01-02") {
		t.Fatalf("提醒运行记录错误: runs=%+v err=%v", runs, err)
	}
}

// TestRemindConfirmScanRespectsDelayAndManualOverride 验证定时扫描按发货后延迟小时数筛选，手动批量可忽略延迟立即提醒。
func TestRemindConfirmScanRespectsDelayAndManualOverride(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	seedShippedOrder(t, store, "old-order", time.Now().Add(-25*time.Hour))
	seedShippedOrder(t, store, "fresh-order", time.Now().Add(-1*time.Hour))
	client := &fakeRemindConfirmClient{fakeAccountTaskClient: &fakeAccountTaskClient{}}
	center := NewWithDependencies(store, testSenderProvider{sender: &testSender{}}, nil, CenterDependencies{AccountTaskClient: client})
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", RateContent: "交易愉快", PolishTime: "03:00",
		RemindConfirmEnabled: true, RemindConfirmDelayHours: 24,
	}); err != nil {
		t.Fatal(err)
	}
	center.scanAccountTasks(ctx)
	if len(client.calls) != 1 || client.calls[0] != "old-order" {
		t.Fatalf("定时扫描只应提醒发货满 24 小时的订单: calls=%v", client.calls)
	}
	summary, err := center.RunAccountTask(ctx, "cid", TaskRemindConfirm)
	if err != nil || summary.Success != 1 || len(client.calls) != 2 || client.calls[1] != "fresh-order" {
		t.Fatalf("手动批量应忽略延迟且跳过当天已提醒订单: summary=%+v calls=%v err=%v", summary, client.calls, err)
	}
}

// TestRemindConfirmPermanentFailureStopsSameDayRetry 验证平台明确拒绝（如当天已提醒）会记入不可重试失败并跳过同日再次扫描。
func TestRemindConfirmPermanentFailureStopsSameDayRetry(t *testing.T) {
	store, cleanup := newAutomationTestStore(t)
	defer cleanup()
	ctx := context.Background()
	seedShippedOrder(t, store, "order-1", time.Now().Add(-2*time.Hour))
	client := &fakeRemindConfirmClient{fakeAccountTaskClient: &fakeAccountTaskClient{}, err: &mtop.MTopResponseError{
		API: "mtop.taobao.idle.trade.merchant.batch.remind.confirm", Kind: mtop.MTopErrorBusiness,
		Ret: []string{"FAIL_BIZ_BAD_REQUEST::同一订单每天最多提醒一次"},
	}}
	center := NewWithDependencies(store, testSenderProvider{sender: &testSender{}}, nil, CenterDependencies{AccountTaskClient: client})
	if err := store.AccountTasks.Upsert(ctx, db.AccountTaskSettings{
		CookieID: "cid", RateContent: "交易愉快", PolishTime: "03:00",
		RemindConfirmEnabled: true, RemindConfirmDelayHours: 0,
	}); err != nil {
		t.Fatal(err)
	}
	first, err := center.RunAccountTask(ctx, "cid", TaskRemindConfirm)
	if err != nil || first.Failed != 1 {
		t.Fatalf("永久失败应计失败: summary=%+v err=%v", first, err)
	}
	second, err := center.RunAccountTask(ctx, "cid", TaskRemindConfirm)
	if err != nil || second.Failed != 0 || len(client.calls) != 1 {
		t.Fatalf("永久失败应阻止同日重试: summary=%+v calls=%v err=%v", second, client.calls, err)
	}
	runs, _ := store.AccountTasks.RecentRuns(ctx, "cid", 5)
	if len(runs) != 1 || !strings.HasPrefix(runs[0].ErrorMessage, db.NoRetryErrorPrefix) {
		t.Fatalf("永久失败原因未标记为不可重试: %+v", runs)
	}
}
