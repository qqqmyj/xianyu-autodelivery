package db

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// DeliveryRetryMaxAttempts 是发货失败运行允许被自动恢复队列重新领取的最大代次，
// 与 automation_runs 恢复查询中的 attempt_count 上限保持一致。
const DeliveryRetryMaxAttempts = 3

// DeliveryRetryRun 是发货失败重试中心展示的一条运行记录，字段均来自 automation_runs 及其关联表。
type DeliveryRetryRun struct {
	// RunID 是自动化运行主键。
	RunID int64
	// CookieID 是执行该发货的闲鱼账号标识。
	CookieID string
	// OrderID 与 ItemID 是关联的订单号与商品标识，可为空。
	OrderID string
	ItemID  string
	// TriggerType 是运行触发类型，例如 order_paid。
	TriggerType string
	// Status 取 failed 或 needs_review。
	Status string
	// SentCount 是运行已确认完成的动作数量。
	SentCount int
	// AttemptCount 是运行已被领取执行的代次。
	AttemptCount int
	// NextRetryAt 是自动恢复队列允许再次领取的 Unix 秒时间，零值表示立即可领。
	NextRetryAt int64
	// ActionStarted 表示当前动作是否已经开始执行外部调用。
	ActionStarted int
	// ErrorMessage 是运行终态的失败或待核对原因。
	ErrorMessage string
	// UpdatedAt 是运行最后更新时间（数据库时间字符串）。
	UpdatedAt string
	// ItemTitle 是商品标题，用于在中心列表里帮助辨认订单。
	ItemTitle string
}

// ListDeliveryRetryRuns 读取当前用户处于 failed/needs_review 的发货运行，按更新时间倒序返回。
func (a *AutomationRules) ListDeliveryRetryRuns(ctx context.Context, userID int64, limit int) ([]DeliveryRetryRun, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	rows, err := a.DB.QueryContext(ctx,
		`SELECT ar.id, ar.cookie_id, COALESCE(ar.order_id,''), COALESCE(ar.item_id,''), ar.trigger_type,
		        ar.status, ar.sent_count, ar.attempt_count, ar.next_retry_at, ar.action_started,
		        ar.error_message, ar.updated_at, COALESCE(ii.item_title,'')
		   FROM automation_runs ar
		   JOIN cookies c ON c.id = ar.cookie_id
		   LEFT JOIN item_info ii ON ii.cookie_id = ar.cookie_id AND ii.item_id = ar.item_id
		  WHERE c.user_id = ? AND ar.status IN ('failed','needs_review')
		  ORDER BY ar.updated_at DESC, ar.id DESC LIMIT ?`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DeliveryRetryRun{}
	for rows.Next() {
		var run DeliveryRetryRun
		if scanErr := rows.Scan(&run.RunID, &run.CookieID, &run.OrderID, &run.ItemID, &run.TriggerType,
			&run.Status, &run.SentCount, &run.AttemptCount, &run.NextRetryAt, &run.ActionStarted,
			&run.ErrorMessage, &run.UpdatedAt, &run.ItemTitle); scanErr != nil {
			return nil, scanErr
		}
		out = append(out, run)
	}
	return out, rows.Err()
}

// getDeliveryRetryRun 读取一条归属于 userID 的失败或待核对运行，找不到时返回 ErrNotFound。
func (a *AutomationRules) getDeliveryRetryRun(ctx context.Context, userID, runID int64) (DeliveryRetryRun, error) {
	var run DeliveryRetryRun
	err := a.DB.QueryRowContext(ctx,
		`SELECT ar.id, ar.cookie_id, COALESCE(ar.order_id,''), COALESCE(ar.item_id,''), ar.trigger_type,
		        ar.status, ar.sent_count, ar.attempt_count, ar.next_retry_at, ar.action_started,
		        ar.error_message, ar.updated_at, ''
		   FROM automation_runs ar JOIN cookies c ON c.id = ar.cookie_id
		  WHERE ar.id = ? AND c.user_id = ? AND ar.status IN ('failed','needs_review')`, runID, userID).
		Scan(&run.RunID, &run.CookieID, &run.OrderID, &run.ItemID, &run.TriggerType,
			&run.Status, &run.SentCount, &run.AttemptCount, &run.NextRetryAt, &run.ActionStarted,
			&run.ErrorMessage, &run.UpdatedAt, &run.ItemTitle)
	if errors.Is(err, sql.ErrNoRows) {
		return DeliveryRetryRun{}, ErrNotFound
	}
	if err != nil {
		return DeliveryRetryRun{}, err
	}
	return run, nil
}

// RetryFailedDeliveryRun 让一条安全可重试的失败运行立即重新进入恢复队列：
// 仅允许未执行过任何外部动作、未发送任何内容且未标记 no_retry 的 failed 运行，并重置代次预算。
func (a *AutomationRules) RetryFailedDeliveryRun(ctx context.Context, userID, runID int64) error {
	run, err := a.getDeliveryRetryRun(ctx, userID, runID)
	if err != nil {
		return err
	}
	if run.Status == "needs_review" {
		return errors.New("该记录需要人工核对，请到自动化异常中继续、重试或终止")
	}
	if run.ActionStarted != 0 || run.SentCount > 0 {
		return errors.New("该运行已执行过外部动作，为避免重复发货或重复扣费，不能自动重试")
	}
	if strings.HasPrefix(strings.TrimSpace(run.ErrorMessage), NoRetryErrorPrefix) {
		return errors.New("该失败涉及结果不确定的外部动作，已禁止自动重试，请先人工核对")
	}
	res, err := a.DB.ExecContext(ctx, `UPDATE automation_runs
		   SET attempt_count=0, next_retry_at=0, lease_expires_at=0, updated_at=CURRENT_TIMESTAMP
		 WHERE id=? AND status='failed' AND action_started=0 AND sent_count=0
		   AND cookie_id IN (SELECT id FROM cookies WHERE user_id=?)`, runID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrNotFound
	}
	_ = a.RecordDeliveryRetryEvent(ctx, userID, runID, run.CookieID, run.OrderID, "retry", "用户立即重试："+run.ErrorMessage)
	return nil
}

// IgnoreDeliveryRun 人工忽略一条失败或待核对记录：失败运行转为已忽略终态，待核对运行按终止处理。
func (a *AutomationRules) IgnoreDeliveryRun(ctx context.Context, userID, runID int64) error {
	run, err := a.getDeliveryRetryRun(ctx, userID, runID)
	if err != nil {
		return err
	}
	if run.Status == "needs_review" {
		return a.ResolveRunIssue(ctx, userID, runID, "cancel")
	}
	reason := []rune("已人工忽略：" + strings.TrimSpace(run.ErrorMessage))
	if len(reason) > 450 {
		reason = append(reason[:450], '…')
	}
	res, err := a.DB.ExecContext(ctx, `UPDATE automation_runs
		   SET status='canceled', action_started=0, next_retry_at=0, lease_expires_at=0, error_message=?, updated_at=CURRENT_TIMESTAMP
		 WHERE id=? AND status='failed' AND cookie_id IN (SELECT id FROM cookies WHERE user_id=?)`,
		string(reason), runID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrNotFound
	}
	_ = a.RecordDeliveryRetryEvent(ctx, userID, runID, run.CookieID, run.OrderID, "ignore", "用户忽略："+run.ErrorMessage)
	return nil
}
