package db

import (
	"context"
	"database/sql"
	"time"
)

// AIItemKnowledgeRow 是绑定到账号或具体商品的结构化知识条目。
type AIItemKnowledgeRow struct {
	ID        int64  `json:"id"`
	UserID    int64  `json:"-"`
	CookieID  string `json:"cookie_id"`
	ItemID    string `json:"item_id"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	CreatedAt int64  `json:"created_at"`
	UpdatedAt int64  `json:"updated_at"`
}

// AIItemKnowledgeStore 保存与检索商品级 AI 知识条目。
type AIItemKnowledgeStore struct {
	DB      *sql.DB
	Dialect Dialect
}

// List 返回指定账号的知识条目；itemID 非空时只包含该商品与全局条目（item_id=''）。
func (k *AIItemKnowledgeStore) List(ctx context.Context, userID int64, cookieID, itemID string) ([]AIItemKnowledgeRow, error) {
	query := `SELECT id, cookie_id, item_id, title, content, created_at, updated_at
	          FROM ai_item_knowledge WHERE user_id=? AND cookie_id=?`
	args := []any{userID, cookieID}
	if itemID != "" {
		query += ` AND (item_id='' OR item_id=?)`
		args = append(args, itemID)
	}
	query += ` ORDER BY updated_at DESC, id DESC`
	rows, err := k.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AIItemKnowledgeRow
	for rows.Next() {
		var item AIItemKnowledgeRow
		if err := rows.Scan(&item.ID, &item.CookieID, &item.ItemID, &item.Title, &item.Content, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.UserID = userID
		out = append(out, item)
	}
	return out, rows.Err()
}

// Save 新增或更新一条商品知识；ID 大于 0 时执行归属校验后的更新。
func (k *AIItemKnowledgeStore) Save(ctx context.Context, row AIItemKnowledgeRow) error {
	now := time.Now().Unix()
	if row.ID > 0 {
		_, err := k.DB.ExecContext(ctx,
			`UPDATE ai_item_knowledge SET item_id=?, title=?, content=?, updated_at=? WHERE id=? AND user_id=? AND cookie_id=?`,
			row.ItemID, row.Title, row.Content, now, row.ID, row.UserID, row.CookieID)
		return err
	}
	_, err := k.DB.ExecContext(ctx,
		`INSERT INTO ai_item_knowledge (user_id, cookie_id, item_id, title, content, created_at, updated_at)
		 VALUES (?,?,?,?,?,?,?)`, row.UserID, row.CookieID, row.ItemID, row.Title, row.Content, now, now)
	return err
}

// Delete 按归属删除一条商品知识。
func (k *AIItemKnowledgeStore) Delete(ctx context.Context, userID, id int64, cookieID string) error {
	_, err := k.DB.ExecContext(ctx, `DELETE FROM ai_item_knowledge WHERE id=? AND user_id=? AND cookie_id=?`, id, userID, cookieID)
	return err
}

// AIUsageDailyRow 是账号某一天的 AI 调用统计。
type AIUsageDailyRow struct {
	ID               int64  `json:"id"`
	UserID           int64  `json:"-"`
	CookieID         string `json:"cookie_id"`
	Day              string `json:"day"`
	Calls            int    `json:"calls"`
	PromptTokens     int    `json:"prompt_tokens"`
	CompletionTokens int    `json:"completion_tokens"`
	Failures         int    `json:"failures"`
	TotalLatencyMS   int64  `json:"total_latency_ms"`
}

// AIUsageStore 记录每日 AI 用量与失败率，供预算控制与成本面板使用。
type AIUsageStore struct {
	DB      *sql.DB
	Dialect Dialect
}

// Record 累加一次 AI 调用；failed 为 true 时只增加失败次数。
func (u *AIUsageStore) Record(ctx context.Context, userID int64, cookieID, day string, promptTokens, completionTokens int, latencyMS int64, failed bool) error {
	if userID <= 0 || day == "" {
		return nil
	}
	callInc, failInc := 1, 0
	if failed {
		callInc, failInc = 0, 1
	}
	_, err := u.DB.ExecContext(ctx,
		`INSERT INTO ai_usage_daily (user_id, cookie_id, day, calls, prompt_tokens, completion_tokens, failures, total_latency_ms)
		 VALUES (?,?,?,?,?,?,?,?)`+dialectUpsert(u.Dialect, []string{"user_id", "cookie_id", "day"}, map[string]string{
			"calls":              "EXCLUDED.calls + ai_usage_daily.calls",
			"prompt_tokens":      "EXCLUDED.prompt_tokens + ai_usage_daily.prompt_tokens",
			"completion_tokens":  "EXCLUDED.completion_tokens + ai_usage_daily.completion_tokens",
			"failures":           "EXCLUDED.failures + ai_usage_daily.failures",
			"total_latency_ms":   "EXCLUDED.total_latency_ms + ai_usage_daily.total_latency_ms",
		}), userID, cookieID, day, callInc, promptTokens, completionTokens, failInc, latencyMS)
	return err
}

// CallsOnDay 返回账号当天的成功调用次数。
func (u *AIUsageStore) CallsOnDay(ctx context.Context, userID int64, cookieID, day string) (int, error) {
	var calls int
	err := u.DB.QueryRowContext(ctx,
		`SELECT COALESCE(calls,0) FROM ai_usage_daily WHERE user_id=? AND cookie_id=? AND day=?`,
		userID, cookieID, day).Scan(&calls)
	if err == sql.ErrNoRows {
		return 0, nil
	}
	return calls, err
}

// List 返回账号最近 days 天的用量记录，按日期倒序。
func (u *AIUsageStore) List(ctx context.Context, userID int64, cookieID string, days int) ([]AIUsageDailyRow, error) {
	if days <= 0 || days > 90 {
		days = 14
	}
	query := `SELECT id, cookie_id, day, calls, prompt_tokens, completion_tokens, failures, total_latency_ms
	          FROM ai_usage_daily WHERE user_id=?`
	args := []any{userID}
	if cookieID != "" {
		query += ` AND cookie_id=?`
		args = append(args, cookieID)
	}
	query += ` ORDER BY day DESC LIMIT ?`
	args = append(args, days)
	rows, err := u.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AIUsageDailyRow
	for rows.Next() {
		var item AIUsageDailyRow
		if err := rows.Scan(&item.ID, &item.CookieID, &item.Day, &item.Calls, &item.PromptTokens, &item.CompletionTokens, &item.Failures, &item.TotalLatencyMS); err != nil {
			return nil, err
		}
		item.UserID = userID
		out = append(out, item)
	}
	return out, rows.Err()
}

// StockAlertState 记录某商品或卡密的库存预警状态，避免每次轮询重复推送。
type StockAlertState struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"-"`
	CookieID    string `json:"cookie_id"`
	TargetType  string `json:"target_type"`
	TargetKey   string `json:"target_key"`
	Remaining   int    `json:"remaining"`
	LastAlertAt int64  `json:"last_alert_at"`
}

// StockAlertStore 管理库存预警去重状态。
type StockAlertStore struct {
	DB      *sql.DB
	Dialect Dialect
}

// ShouldAlert 判断目标是否需要发送预警：库存低于阈值且冷却期内未推送过，或库存进一步下降。
func (s *StockAlertStore) ShouldAlert(ctx context.Context, userID int64, cookieID, targetType, targetKey string, remaining int64, cooldownSeconds int64) (bool, error) {
	if cooldownSeconds <= 0 {
		cooldownSeconds = 3600
	}
	var lastRemaining, lastAlertAt int64
	err := s.DB.QueryRowContext(ctx,
		`SELECT remaining, last_alert_at FROM stock_alert_state
		 WHERE user_id=? AND cookie_id=? AND target_type=? AND target_key=?`,
		userID, cookieID, targetType, targetKey).Scan(&lastRemaining, &lastAlertAt)
	if err == sql.ErrNoRows {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	now := time.Now().Unix()
	if remaining < lastRemaining {
		return true, nil
	}
	return now-lastAlertAt >= cooldownSeconds, nil
}

// MarkAlerted 写入本次库存预警时间。
func (s *StockAlertStore) MarkAlerted(ctx context.Context, userID int64, cookieID, targetType, targetKey string, remaining int64) error {
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO stock_alert_state (user_id, cookie_id, target_type, target_key, remaining, last_alert_at)
		 VALUES (?,?,?,?,?,?)`+dialectUpsert(s.Dialect, []string{"user_id", "cookie_id", "target_type", "target_key"}, map[string]string{
			"remaining":    "EXCLUDED.remaining",
			"last_alert_at": "EXCLUDED.last_alert_at",
		}), userID, cookieID, targetType, targetKey, remaining, now)
	return err
}
