package adapter

import (
	"context"

	"xianyu-go/internal/automation"
	"xianyu-go/internal/db"
)

// DeliveryRetryCenter 汇总当前用户的发货失败与待核对运行，返回原因分类、统计与允许操作。
func (a *AIOps) DeliveryRetryCenter(ctx context.Context, userID int64) (*automation.DeliveryRetryCenterView, error) {
	if a == nil || a.store == nil || a.store.Automation == nil {
		return nil, errAIOpsNotReady
	}
	runs, err := a.store.Automation.ListDeliveryRetryRuns(ctx, userID, 200)
	if err != nil {
		return nil, err
	}
	view := automation.BuildDeliveryRetryCenterView(runs)
	// 历史与趋势属于展示增强，读取失败不影响中心主体列表。
	if events, eventErr := a.store.Automation.ListDeliveryRetryEvents(ctx, userID, 50); eventErr == nil {
		view.Events = events
	}
	if trend, trendErr := a.store.Automation.DeliveryRetryTrend(ctx, userID, 7); trendErr == nil {
		view.Trend = trend
	}
	return view, nil
}

// RetryDeliveryRun 让一条安全可重试的失败运行立即重新进入恢复队列。
func (a *AIOps) RetryDeliveryRun(ctx context.Context, userID, runID int64) error {
	if a == nil || a.store == nil || a.store.Automation == nil {
		return errAIOpsNotReady
	}
	return a.store.Automation.RetryFailedDeliveryRun(ctx, userID, runID)
}

// IgnoreDeliveryRun 人工忽略一条失败或待核对运行。
func (a *AIOps) IgnoreDeliveryRun(ctx context.Context, userID, runID int64) error {
	if a == nil || a.store == nil || a.store.Automation == nil {
		return errAIOpsNotReady
	}
	return a.store.Automation.IgnoreDeliveryRun(ctx, userID, runID)
}

// RetryAllDeliveryRuns 批量立即重试当前所有满足安全条件的失败运行，返回重试与跳过数量。
func (a *AIOps) RetryAllDeliveryRuns(ctx context.Context, userID int64) (int, int, error) {
	if a == nil || a.store == nil || a.store.Automation == nil {
		return 0, 0, errAIOpsNotReady
	}
	runs, err := a.store.Automation.ListDeliveryRetryRuns(ctx, userID, 200)
	if err != nil {
		return 0, 0, err
	}
	view := automation.BuildDeliveryRetryCenterView(runs)
	retried, skipped := 0, 0
	for _, row := range view.Rows {
		allowed := false
		for _, action := range row.Allowed {
			if action == "retry" {
				allowed = true
				break
			}
		}
		if !allowed {
			continue
		}
		if retryErr := a.store.Automation.RetryFailedDeliveryRun(ctx, userID, row.RunID); retryErr != nil {
			skipped++
			continue
		}
		retried++
	}
	return retried, skipped, nil
}

// IgnoreAllDeterministicRuns 批量忽略风控、库存、规则类确定性失败；返回忽略与跳过数量。
func (a *AIOps) IgnoreAllDeterministicRuns(ctx context.Context, userID int64) (int, int, error) {
	if a == nil || a.store == nil || a.store.Automation == nil {
		return 0, 0, errAIOpsNotReady
	}
	runs, err := a.store.Automation.ListDeliveryRetryRuns(ctx, userID, 200)
	if err != nil {
		return 0, 0, err
	}
	view := automation.BuildDeliveryRetryCenterView(runs)
	ignored, skipped := 0, 0
	for _, row := range view.Rows {
		deterministic := row.Status == "failed" && (row.Category == "risk" || row.Category == "stock" || row.Category == "rule")
		if !deterministic {
			continue
		}
		if ignoreErr := a.store.Automation.IgnoreDeliveryRun(ctx, userID, row.RunID); ignoreErr != nil {
			skipped++
			continue
		}
		ignored++
	}
	return ignored, skipped, nil
}

// ListAIReplyAudits 查询当前用户的 AI 回复审计记录。
func (a *AIOps) ListAIReplyAudits(ctx context.Context, userID int64, cookieID, status string, limit int) ([]db.AIReplyAuditRow, error) {
	if a == nil || a.store == nil || a.store.AIReplyAudit == nil {
		return []db.AIReplyAuditRow{}, nil
	}
	return a.store.AIReplyAudit.List(ctx, userID, cookieID, status, limit)
}

// CardStockThreshold 读取卡密组单独设置的低库存阈值。
func (a *AIOps) CardStockThreshold(ctx context.Context, userID, cardID int64) (int64, error) {
	if a == nil || a.store == nil || a.store.CardStockThresholds == nil {
		return 0, nil
	}
	return a.store.CardStockThresholds.Get(ctx, userID, cardID)
}

// SetCardStockThreshold 设置卡密组低库存阈值，0 表示回退全局阈值。
func (a *AIOps) SetCardStockThreshold(ctx context.Context, userID, cardID, threshold int64) error {
	if a == nil || a.store == nil || a.store.CardStockThresholds == nil {
		return errAIOpsNotReady
	}
	return a.store.CardStockThresholds.Set(ctx, userID, cardID, threshold)
}
