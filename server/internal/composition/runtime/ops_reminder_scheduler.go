package runtime

import (
	"context"
	"log/slog"
	"strconv"
	"time"

	"xianyu-go/internal/adapter"
	"xianyu-go/internal/db"
)

// opsReminderScheduler 周期性检查低库存与超时订单并推送运营提醒。
type opsReminderScheduler struct {
	store  *db.Store
	ops    *adapter.AIOps
	logger *slog.Logger
}

// Run 每 30 分钟执行一次检查，直到生命周期 Context 取消。
func (s *opsReminderScheduler) Run(ctx context.Context) {
	if s == nil || s.store == nil || s.ops == nil {
		return
	}
	first := time.NewTimer(5 * time.Minute)
	defer first.Stop()
	select {
	case <-ctx.Done():
		return
	case <-first.C:
	}
	s.checkAll(ctx)
	ticker := time.NewTicker(30 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.checkAll(ctx)
		}
	}
}

// checkAll 遍历所有用户执行库存预警与运营提醒；单项失败只记录日志，不影响其他用户。
func (s *opsReminderScheduler) checkAll(ctx context.Context) {
	rows, err := s.store.DB.QueryContext(ctx, `SELECT DISTINCT user_id FROM cookies WHERE user_id>0`)
	if err != nil {
		return
	}
	var userIDs []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			userIDs = append(userIDs, id)
		}
	}
	rows.Close()
	getInt := func(key string, fallback int) int {
		value, err := s.store.Settings.Get(ctx, key)
		if err != nil || value == "" {
			return fallback
		}
		parsed, err := strconv.Atoi(value)
		if err != nil {
			return fallback
		}
		return parsed
	}
	threshold := int64(getInt("low_stock_threshold", 5))
	confirmDays := getInt("auto_confirm_reminder_days", 7)
	unpaidMinutes := getInt("unpaid_reminder_minutes", 60)
	for _, userID := range userIDs {
		if enabled, err := s.store.Settings.Get(ctx, "low_stock_notify_enabled"); err == nil && enabled == "true" {
			if _, err := s.ops.CheckStockAlerts(ctx, userID, threshold); err != nil && s.logger != nil {
				s.logger.WarnContext(ctx, "库存预警检查失败", "user_id", userID, "err", err)
			}
		}
		if _, err := s.ops.RunOpsReminders(ctx, userID, confirmDays, unpaidMinutes); err != nil && s.logger != nil {
			s.logger.WarnContext(ctx, "运营提醒检查失败", "user_id", userID, "err", err)
		}
	}
}
