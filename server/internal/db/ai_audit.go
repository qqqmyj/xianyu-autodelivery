package db

import (
	"context"
	"database/sql"
	"time"
)

// AIReplyAuditRow 是一条 AI 自动回复审计记录，记录发出内容、拦截原因或转人工状态。
type AIReplyAuditRow struct {
	ID        int64  `json:"id"`
	CookieID  string `json:"cookie_id"`
	ChatID    string `json:"chat_id"`
	BuyerID   string `json:"buyer_id"`
	ItemID    string `json:"item_id"`
	UserText  string `json:"user_text"`
	ReplyText string `json:"reply_text"`
	Status    string `json:"status"`
	Source    string `json:"source"`
	Reason    string `json:"reason"`
	CreatedAt int64  `json:"created_at"`
}

// AIReplyAuditStore 保存 AI 回复审计记录，供设置页回溯。
type AIReplyAuditStore struct {
	DB *sql.DB
}

// RecordAIReplyAudit 写入一条 AI 回复审计；content 超长时截断，避免单条记录过大。
func (s *AIReplyAuditStore) Record(ctx context.Context, userID int64, row AIReplyAuditRow) error {
	if s == nil || s.DB == nil {
		return nil
	}
	if row.CreatedAt == 0 {
		row.CreatedAt = time.Now().Unix()
	}
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO ai_reply_audits
		   (user_id, cookie_id, chat_id, buyer_id, item_id, user_text, reply_text, status, source, reason, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		userID, row.CookieID, row.ChatID, row.BuyerID, row.ItemID,
		truncateAuditText(row.UserText, 1000), truncateAuditText(row.ReplyText, 2000),
		row.Status, row.Source, truncateAuditText(row.Reason, 300), row.CreatedAt)
	return err
}

// List 查询当前用户最近的 AI 回复审计，可按状态过滤。
func (s *AIReplyAuditStore) List(ctx context.Context, userID int64, cookieID, status string, limit int) ([]AIReplyAuditRow, error) {
	if s == nil || s.DB == nil {
		return []AIReplyAuditRow{}, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `SELECT id, cookie_id, COALESCE(chat_id,''), COALESCE(buyer_id,''), COALESCE(item_id,''),
	                 COALESCE(user_text,''), COALESCE(reply_text,''), status, COALESCE(source,''), COALESCE(reason,''), created_at
	            FROM ai_reply_audits WHERE user_id = ?`
	args := []any{userID}
	if cookieID != "" {
		query += " AND cookie_id = ?"
		args = append(args, cookieID)
	}
	if status != "" {
		query += " AND status = ?"
		args = append(args, status)
	}
	query += " ORDER BY created_at DESC, id DESC LIMIT ?"
	args = append(args, limit)
	rows, err := s.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AIReplyAuditRow, 0, limit)
	for rows.Next() {
		var row AIReplyAuditRow
		if scanErr := rows.Scan(&row.ID, &row.CookieID, &row.ChatID, &row.BuyerID, &row.ItemID,
			&row.UserText, &row.ReplyText, &row.Status, &row.Source, &row.Reason, &row.CreatedAt); scanErr != nil {
			return nil, scanErr
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// truncateAuditText 按字符截断审计文本。
func truncateAuditText(text string, maxRunes int) string {
	runes := []rune(text)
	if len(runes) <= maxRunes {
		return text
	}
	return string(runes[:maxRunes]) + "…"
}

// CardStockThresholdStore 保存每个卡密组单独设置的低库存阈值。
type CardStockThresholdStore struct {
	DB *sql.DB
}

// Set 写入卡密组阈值；threshold 为 0 表示清除单独设置，回退到全局阈值。
func (s *CardStockThresholdStore) Set(ctx context.Context, userID, cardID, threshold int64) error {
	if s == nil || s.DB == nil {
		return nil
	}
	if threshold <= 0 {
		_, err := s.DB.ExecContext(ctx, `DELETE FROM card_stock_thresholds WHERE user_id=? AND card_id=?`, userID, cardID)
		return err
	}
	now := time.Now().Unix()
	res, err := s.DB.ExecContext(ctx,
		`UPDATE card_stock_thresholds SET threshold=?, updated_at=? WHERE user_id=? AND card_id=?`,
		threshold, now, userID, cardID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		return nil
	}
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO card_stock_thresholds (user_id, card_id, threshold, updated_at) VALUES (?, ?, ?, ?)`,
		userID, cardID, threshold, now)
	return err
}

// Get 读取卡密组阈值，未设置返回 0。
func (s *CardStockThresholdStore) Get(ctx context.Context, userID, cardID int64) (int64, error) {
	if s == nil || s.DB == nil {
		return 0, nil
	}
	var threshold int64
	err := s.DB.QueryRowContext(ctx,
		`SELECT threshold FROM card_stock_thresholds WHERE user_id=? AND card_id=?`, userID, cardID).Scan(&threshold)
	if err != nil {
		return 0, nil
	}
	return threshold, nil
}

// List 返回当前用户全部卡密组阈值配置。
func (s *CardStockThresholdStore) List(ctx context.Context, userID int64) (map[int64]int64, error) {
	out := map[int64]int64{}
	if s == nil || s.DB == nil {
		return out, nil
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT card_id, threshold FROM card_stock_thresholds WHERE user_id=?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var cardID, threshold int64
		if scanErr := rows.Scan(&cardID, &threshold); scanErr != nil {
			return nil, scanErr
		}
		out[cardID] = threshold
	}
	return out, rows.Err()
}
