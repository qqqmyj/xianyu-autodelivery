package db

import (
	"context"
	"time"
)

// DeliveryRetryEvent 是重试中心记录的一次操作或失败事件。
type DeliveryRetryEvent struct {
	ID        int64  `json:"id"`
	RunID     int64  `json:"run_id"`
	CookieID  string `json:"cookie_id"`
	OrderID   string `json:"order_id"`
	Action    string `json:"action"`
	Note      string `json:"note"`
	CreatedAt int64  `json:"created_at"`
}

// DeliveryRetryTrendDay 是某个自然日的失败记录数，用于近 7 天趋势。
type DeliveryRetryTrendDay struct {
	Day   string `json:"day"`
	Count int    `json:"count"`
}

// RecordDeliveryRetryEvent 记录一条重试中心事件；失败只返回错误，由调用方决定是否忽略。
func (a *AutomationRules) RecordDeliveryRetryEvent(ctx context.Context, userID, runID int64, cookieID, orderID, action, note string) error {
	if a == nil || a.DB == nil {
		return nil
	}
	_, err := a.DB.ExecContext(ctx,
		`INSERT INTO delivery_retry_events (user_id, run_id, cookie_id, order_id, action, note, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		userID, runID, cookieID, orderID, action, note, time.Now().Unix())
	return err
}

// ListDeliveryRetryEvents 读取当前用户最近的重试中心事件，按时间倒序。
func (a *AutomationRules) ListDeliveryRetryEvents(ctx context.Context, userID int64, limit int) ([]DeliveryRetryEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := a.DB.QueryContext(ctx,
		`SELECT id, run_id, COALESCE(cookie_id,''), COALESCE(order_id,''), action, COALESCE(note,''), created_at
		   FROM delivery_retry_events WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]DeliveryRetryEvent, 0, limit)
	for rows.Next() {
		var e DeliveryRetryEvent
		if scanErr := rows.Scan(&e.ID, &e.RunID, &e.CookieID, &e.OrderID, &e.Action, &e.Note, &e.CreatedAt); scanErr != nil {
			return nil, scanErr
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// DeliveryRetryTrend 统计最近 days 天进入失败中心的事件数量，按日期升序返回连续的自然日序列。
func (a *AutomationRules) DeliveryRetryTrend(ctx context.Context, userID int64, days int) ([]DeliveryRetryTrendDay, error) {
	if days <= 0 || days > 30 {
		days = 7
	}
	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	start := today.AddDate(0, 0, -(days - 1))
	rows, err := a.DB.QueryContext(ctx,
		`SELECT created_at FROM delivery_retry_events
		  WHERE user_id = ? AND action IN ('failed','auto_failed') AND created_at >= ?`, userID, start.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	buckets := make(map[string]int, days)
	for rows.Next() {
		var ts int64
		if scanErr := rows.Scan(&ts); scanErr != nil {
			return nil, scanErr
		}
		key := time.Unix(ts, 0).In(now.Location()).Format("2006-01-02")
		buckets[key]++
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]DeliveryRetryTrendDay, 0, days)
	for i := 0; i < days; i++ {
		day := start.AddDate(0, 0, i).Format("2006-01-02")
		out = append(out, DeliveryRetryTrendDay{Day: day, Count: buckets[day]})
	}
	return out, nil
}
