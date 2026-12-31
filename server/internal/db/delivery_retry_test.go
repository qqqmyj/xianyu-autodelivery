package db

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

// seedDeliveryFailureRun 写入一条可被重试中心读取的失败或待核对运行，返回运行 ID。
func seedDeliveryFailureRun(t *testing.T, s *Store, uid int64, cookieID, orderID string) int64 {
	t.Helper()
	ctx := context.Background()
	cardID, cardErr := s.Cards.Create(ctx, &CardFull{Name: "重试卡密-" + orderID, Type: "text", TextContent: "C", Enabled: true, UserID: uid})
	if cardErr != nil {
		t.Fatalf("创建卡密失败: %v", cardErr)
	}
	ruleID, err := s.Automation.Create(ctx, AutomationRuleInput{
		UserID: uid, CookieID: cookieID, Name: "发货规则-" + orderID, ItemID: "item-1",
		TriggerType: "order_paid", Enabled: true,
		Actions: []AutomationActionInput{{ActionType: "send_card", CardID: cardID, DeliveryCount: 1, Enabled: true, SortOrder: 1}},
	})
	if err != nil {
		t.Fatalf("创建规则失败: %v", err)
	}
	runID, started, startErr := s.Automation.TryStartRun(ctx, AutomationRun{
		RuleID: ruleID, CookieID: cookieID, ItemID: "item-1", OrderID: orderID, TriggerType: "order_paid",
		TriggerKey:     "order_paid:" + orderID,
		RawEventJSON:   catchupRunSnapshot(cookieID, orderID, idempotentTailPlanJSON),
		LeaseExpiresAt: time.Now().Add(time.Minute).Unix(),
	})
	if startErr != nil || !started {
		t.Fatalf("创建运行失败: started=%v err=%v", started, startErr)
	}
	return runID
}

// updateDeliveryRun 用给定列值更新运行，供测试构造不同失败形态。
func updateDeliveryRun(t *testing.T, s *Store, runID int64, assignments string, args ...any) {
	t.Helper()
	if _, err := s.DB.ExecContext(context.Background(),
		`UPDATE automation_runs SET `+assignments+` WHERE id=?`, append(args, runID)...); err != nil {
		t.Fatalf("更新运行失败: %v", err)
	}
}

// TestDeliveryRetryCenter_ListAndRetry 验证列表读取、可重试条件的拒绝分支与重置代次预算。
func TestDeliveryRetryCenter_ListAndRetry(t *testing.T) {
	s, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	uid, cid := seedAccount(t, s)

	retryable := seedDeliveryFailureRun(t, s, uid, cid, "order-retryable")
	updateDeliveryRun(t, s, retryable, `status='failed', error_message=?, attempt_count=2, next_retry_at=?`, "请求超时", time.Now().Add(time.Hour).Unix())
	uncertain := seedDeliveryFailureRun(t, s, uid, cid, "order-uncertain")
	updateDeliveryRun(t, s, uncertain, `status='failed', error_message=?, action_started=1`, "向卡密接口请求的结果不确定")
	review := seedDeliveryFailureRun(t, s, uid, cid, "order-review")
	updateDeliveryRun(t, s, review, `status='needs_review', error_message=?`, "动作已执行但检查点保存失败")
	noRetry := seedDeliveryFailureRun(t, s, uid, cid, "order-noretry")
	updateDeliveryRun(t, s, noRetry, `status='failed', error_message=?`, NoRetryErrorPrefix+" 卡密接口错误")

	runs, err := s.Automation.ListDeliveryRetryRuns(ctx, uid, 50)
	if err != nil || len(runs) != 4 {
		t.Fatalf("应读取 4 条失败记录，实际 %d err=%v", len(runs), err)
	}
	// 其他用户不可见任何记录。
	if other, otherErr := s.Automation.ListDeliveryRetryRuns(ctx, uid+99, 50); otherErr != nil || len(other) != 0 {
		t.Fatalf("跨用户应不可见: %d %v", len(other), otherErr)
	}

	// 有执行迹象和结果不确定的记录禁止自动重试。
	if err := s.Automation.RetryFailedDeliveryRun(ctx, uid, uncertain); err == nil {
		t.Fatal("已执行外部动作的运行不应允许重试")
	}
	if err := s.Automation.RetryFailedDeliveryRun(ctx, uid, noRetry); err == nil {
		t.Fatal("no_retry 运行不应允许重试")
	}
	if err := s.Automation.RetryFailedDeliveryRun(ctx, uid, review); err == nil {
		t.Fatal("待人工核对记录不应走立即重试")
	}
	if err := s.Automation.RetryFailedDeliveryRun(ctx, uid+99, retryable); !errors.Is(err, ErrNotFound) {
		t.Fatalf("跨用户重试应返回 ErrNotFound，实际 %v", err)
	}

	// 安全失败运行重试后重置代次预算并立即可被恢复队列领取。
	if err := s.Automation.RetryFailedDeliveryRun(ctx, uid, retryable); err != nil {
		t.Fatalf("可重试运行重置失败: %v", err)
	}
	var attempt, nextRetry int64
	if err := s.DB.QueryRowContext(ctx, `SELECT attempt_count,next_retry_at FROM automation_runs WHERE id=?`, retryable).Scan(&attempt, &nextRetry); err != nil {
		t.Fatal(err)
	}
	if attempt != 0 || nextRetry != 0 {
		t.Fatalf("重试后应为 attempt=0 next_retry_at=0，实际 %d/%d", attempt, nextRetry)
	}
}

// TestDeliveryRetryCenter_Ignore 验证忽略失败运行与待核对运行分别收口为终态，且不再出现在中心列表。
func TestDeliveryRetryCenter_Ignore(t *testing.T) {
	s, cleanup := newTestDB(t)
	defer cleanup()
	ctx := context.Background()
	uid, cid := seedAccount(t, s)

	failed := seedDeliveryFailureRun(t, s, uid, cid, "order-ignore-failed")
	updateDeliveryRun(t, s, failed, `status='failed', error_message=?`, "常规失败原因")
	if err := s.Automation.IgnoreDeliveryRun(ctx, uid, failed); err != nil {
		t.Fatalf("忽略失败运行失败: %v", err)
	}
	var status, message string
	if err := s.DB.QueryRowContext(ctx, `SELECT status,error_message FROM automation_runs WHERE id=?`, failed).Scan(&status, &message); err != nil {
		t.Fatal(err)
	}
	if status != "canceled" || !strings.HasPrefix(message, "已人工忽略：") {
		t.Fatalf("忽略后应为 canceled 且带忽略前缀，实际 %q / %q", status, message)
	}

	review := seedDeliveryFailureRun(t, s, uid, cid, "order-ignore-review")
	updateDeliveryRun(t, s, review, `status='needs_review', sent_count=0, action_started=0, error_message=?`, "执行失败")
	if err := s.Automation.IgnoreDeliveryRun(ctx, uid, review); err != nil {
		t.Fatalf("忽略待核对运行失败: %v", err)
	}
	if err := s.DB.QueryRowContext(ctx, `SELECT status FROM automation_runs WHERE id=?`, review).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "canceled" {
		t.Fatalf("待核对忽略后应为 canceled，实际 %q", status)
	}
	if runs, err := s.Automation.ListDeliveryRetryRuns(ctx, uid, 50); err != nil || len(runs) != 0 {
		t.Fatalf("忽略后中心列表应为空，实际 %d err=%v", len(runs), err)
	}
	if err := s.Automation.IgnoreDeliveryRun(ctx, uid+99, failed); !errors.Is(err, ErrNotFound) {
		t.Fatalf("跨用户忽略应返回 ErrNotFound，实际 %v", err)
	}
}

// TestDeliveryRetryDelay 验证指数退避随代次递增。
func TestDeliveryRetryDelay(t *testing.T) {
	if d0, d1, d2, d3 := deliveryRetryDelay(0), deliveryRetryDelay(1), deliveryRetryDelay(2), deliveryRetryDelay(3); d0 != time.Minute || d1 <= d0 || d2 <= d1 || d3 <= d2 {
		t.Fatalf("退避应逐级递增，实际 %v/%v/%v/%v", d0, d1, d2, d3)
	}
}
