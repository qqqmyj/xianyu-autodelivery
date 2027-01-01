package runtime

import (
	"context"
	"log/slog"
	"time"

	"xianyu-go/internal/account"
)

// recentOrderSyncInterval 是后台轻量订单同步间隔：每轮只抓在线账号最近一页已售订单，兼顾时效与平台访问频率。
const recentOrderSyncInterval = 60 * time.Second

// recentOrderSyncPages 是每轮轻量同步最多读取的订单页数；一页 30 条足以覆盖当前时段的新订单与新收货状态。
const recentOrderSyncPages = 1

// recentOrderSyncScheduler 周期性对在线账号执行轻量订单同步。
// 正常订单由平台事件即时入库；当事件漏收或订单为手动发货时，本调度在一分钟内把新订单与收货状态补进本地库，
// 从而让桌面小组件、状态栏与今日看板的「今日单量」及时更新。
type recentOrderSyncScheduler struct {
	manager *account.Manager
	refresh func(ctx context.Context, accountID string, maxPages int) error
	logger  *slog.Logger
}

// Run 启动后先等待一个同步间隔，随后按固定周期执行，直到生命周期 Context 取消。
func (s *recentOrderSyncScheduler) Run(ctx context.Context) {
	if s == nil || s.manager == nil || s.refresh == nil {
		return
	}
	first := time.NewTimer(20 * time.Second)
	defer first.Stop()
	select {
	case <-ctx.Done():
		return
	case <-first.C:
	}
	s.syncOnlineAccounts(ctx)
	ticker := time.NewTicker(recentOrderSyncInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.syncOnlineAccounts(ctx)
		}
	}
}

// syncOnlineAccounts 遍历当前在线账号逐个同步最近订单；单账号失败只记日志，不影响其他账号。
func (s *recentOrderSyncScheduler) syncOnlineAccounts(ctx context.Context) {
	statuses := s.manager.RuntimeStatuses()
	for accountID, status := range statuses {
		if !status.Connected {
			continue
		}
		if ctx.Err() != nil {
			return
		}
		accountCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		if err := s.refresh(accountCtx, accountID, recentOrderSyncPages); err != nil && s.logger != nil {
			s.logger.WarnContext(ctx, "最近订单轻量同步失败", "account", accountID, "err", err)
		}
		cancel()
	}
}
