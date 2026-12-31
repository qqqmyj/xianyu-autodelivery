// ai_ops.go 为 AI 增强与运营增强端口提供数据库与通知 Outbox 适配。
package adapter

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"xianyu-go/internal/db"
	"xianyu-go/internal/engine"
	"xianyu-go/internal/notify"
	"xianyu-go/internal/server"
)

var errAIOpsNotReady = errors.New("AI 与运营增强服务未初始化")

// AIOps 实现 server.AIOpsPort，所有查询均按用户归属隔离。
type AIOps struct {
	store  *db.Store
	logger *slog.Logger
}

// NewAIOps 构造增强服务适配器。
func NewAIOps(store *db.Store, logger *slog.Logger) *AIOps {
	return &AIOps{store: store, logger: logger}
}

// ensureOwner 校验账号是否属于指定用户，防止跨用户读写模型配置与知识库。
func (a *AIOps) ensureOwner(ctx context.Context, userID int64, cookieID string) error {
	if a == nil || a.store == nil || a.store.Cookies == nil {
		return errAIOpsNotReady
	}
	owner, err := a.store.Cookies.GetOwnerID(ctx, strings.TrimSpace(cookieID))
	if err != nil {
		return err
	}
	if owner != userID {
		return errors.New("账号不存在或无权访问")
	}
	return nil
}

// GetAccountModel 读取账号级模型覆盖摘要，不返回密钥。
func (a *AIOps) GetAccountModel(ctx context.Context, userID int64, cookieID string) (*server.AccountModelSummary, error) {
	if err := a.ensureOwner(ctx, userID, cookieID); err != nil {
		return nil, err
	}
	cfg, err := a.store.AIReply.Get(ctx, cookieID)
	if err != nil {
		return nil, err
	}
	// 历史 base_url 列带有默认地址，只有 ai_protocol 非空才代表显式保存过账号级覆盖。
	if strings.TrimSpace(cfg.AIProtocol) == "" {
		return &server.AccountModelSummary{}, nil
	}
	return &server.AccountModelSummary{
		Model:            cfg.ModelName,
		BaseURL:          cfg.BaseURL,
		Protocol:         cfg.AIProtocol,
		APIKeyConfigured: strings.TrimSpace(cfg.APIKey) != "",
	}, nil
}

// SaveAccountModel 保存或清除账号级模型覆盖；ai_protocol 非空即代表显式启用账号覆盖。
func (a *AIOps) SaveAccountModel(ctx context.Context, userID int64, cookieID, model, baseURL, protocol, apiKey string, clearKey bool) error {
	if err := a.ensureOwner(ctx, userID, cookieID); err != nil {
		return err
	}
	return a.store.AIReply.SaveAccountModelOverride(ctx, cookieID, strings.TrimSpace(model), strings.TrimSpace(baseURL), strings.TrimSpace(protocol), strings.TrimSpace(apiKey), clearKey)
}

// Usage 读取账号最近若干天的 AI 用量。
func (a *AIOps) Usage(ctx context.Context, userID int64, cookieID string, days int) ([]db.AIUsageDailyRow, error) {
	if a == nil || a.store == nil || a.store.AIUsage == nil {
		return nil, errAIOpsNotReady
	}
	if cookieID != "" {
		if err := a.ensureOwner(ctx, userID, cookieID); err != nil {
			return nil, err
		}
	}
	return a.store.AIUsage.List(ctx, userID, cookieID, days)
}

// ListKnowledge 读取账号或商品绑定的结构化知识条目。
func (a *AIOps) ListKnowledge(ctx context.Context, userID int64, cookieID, itemID string) ([]db.AIItemKnowledgeRow, error) {
	if err := a.ensureOwner(ctx, userID, cookieID); err != nil {
		return nil, err
	}
	return a.store.AIItemKnowledge.List(ctx, userID, cookieID, itemID)
}

// SaveKnowledge 新增或更新结构化知识条目。
func (a *AIOps) SaveKnowledge(ctx context.Context, row db.AIItemKnowledgeRow) error {
	if err := a.ensureOwner(ctx, row.UserID, row.CookieID); err != nil {
		return err
	}
	row.Title = strings.TrimSpace(row.Title)
	row.Content = strings.TrimSpace(row.Content)
	if row.Title == "" || row.Content == "" {
		return errors.New("知识标题和内容不能为空")
	}
	if len([]rune(row.Content)) > 12000 {
		return errors.New("知识内容不能超过 12000 字")
	}
	return a.store.AIItemKnowledge.Save(ctx, row)
}

// DeleteKnowledge 删除结构化知识条目。
func (a *AIOps) DeleteKnowledge(ctx context.Context, userID, id int64, cookieID string) error {
	if err := a.ensureOwner(ctx, userID, cookieID); err != nil {
		return err
	}
	return a.store.AIItemKnowledge.Delete(ctx, userID, id, cookieID)
}

// DeliveryExceptions 返回当前用户的发货失败与待人工核对异常摘要。
func (a *AIOps) DeliveryExceptions(ctx context.Context, userID int64) ([]server.DeliveryException, error) {
	if a == nil || a.store == nil {
		return nil, errAIOpsNotReady
	}
	rows, err := a.store.DB.QueryContext(ctx,
		`SELECT e.id, e.cookie_id, COALESCE(e.order_id,''), COALESCE(e.item_id,''), e.status,
		        e.event_type, COALESCE(e.summary,''), COALESCE(e.reason,''), e.created_at
		   FROM automation_audit_events e JOIN cookies c ON c.id=e.cookie_id
		  WHERE c.user_id=? AND e.status IN ('failed','needs_review')
		  ORDER BY e.id DESC LIMIT 50`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []server.DeliveryException
	for rows.Next() {
		var item server.DeliveryException
		if err := rows.Scan(&item.ID, &item.CookieID, &item.OrderID, &item.ItemID, &item.Status,
			&item.EventType, &item.Summary, &item.Reason, &item.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// enqueueAccountAlert 将运营提醒写入账号已启用的通知渠道 outbox。
func (a *AIOps) enqueueAccountAlert(ctx context.Context, cookieID, eventType, body, idempotencyKey string) int {
	if a == nil || a.store == nil || a.store.Notifications == nil {
		return 0
	}
	channels, err := a.store.Notifications.AccountChannels(ctx, cookieID)
	if err != nil || len(channels) == 0 {
		return 0
	}
	messages := make([]db.NotificationOutboxInput, 0, len(channels))
	for _, ch := range channels {
		messages = append(messages, db.NotificationOutboxInput{
			ChannelID: ch.ID, EventType: eventType, Body: body, IdempotencyKey: idempotencyKey,
		})
	}
	if len(messages) == 0 {
		return 0
	}
	if err := a.store.Notifications.EnqueueOutbox(ctx, messages); err != nil {
		if a.logger != nil {
			a.logger.WarnContext(ctx, "运营提醒入队失败", "err", err)
		}
		return 0
	}
	return len(messages)
}

// CheckStockAlerts 检查用户所有启用账号的可用卡密库存并发出低库存预警。
func (a *AIOps) CheckStockAlerts(ctx context.Context, userID int64, threshold int64) (int, error) {
	if a == nil || a.store == nil {
		return 0, errAIOpsNotReady
	}
	if threshold <= 0 {
		threshold = 5
	}
	rows, err := a.store.DB.QueryContext(ctx, `SELECT id FROM cookies WHERE user_id=?`, userID)
	if err != nil {
		return 0, err
	}
	var accountIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil && strings.TrimSpace(id) != "" {
			accountIDs = append(accountIDs, id)
		}
	}
	rows.Close()
	// 读取每个数据卡密组的独立阈值；有配置时按卡密组分别预警，否则沿用全局聚合阈值。
	thresholds := map[int64]int64{}
	if a.store.CardStockThresholds != nil {
		if list, listErr := a.store.CardStockThresholds.List(ctx, userID); listErr == nil {
			thresholds = list
		}
	}
	if len(thresholds) > 0 {
		stocks, stocksErr := a.store.Cards.DataCardStocks(ctx, userID)
		if stocksErr != nil {
			return 0, stocksErr
		}
		count := 0
		for _, card := range stocks {
			effective := threshold
			if custom, ok := thresholds[card.CardID]; ok && custom > 0 {
				effective = custom
			}
			if card.Remaining > effective {
				continue
			}
			for _, accountID := range accountIDs {
				key := "card:" + strconv.FormatInt(card.CardID, 10)
				should, alertErr := a.store.StockAlerts.ShouldAlert(ctx, userID, accountID, "card", key, card.Remaining, 3600)
				if alertErr != nil || !should {
					continue
				}
				day := time.Now().Format("2006-01-02")
				count += a.enqueueAccountAlert(ctx, accountID, notify.EventManualInterventionRequired,
					fmt.Sprintf("【库存预警】卡密组「%s」仅剩 %d 条（阈值 %d），请及时补充。", card.Name, card.Remaining, effective),
					"stock-alert:"+accountID+":"+key+":"+day+":"+strconv.FormatInt(card.Remaining, 10))
				if markErr := a.store.StockAlerts.MarkAlerted(ctx, userID, accountID, "card", key, card.Remaining); markErr != nil && a.logger != nil {
					a.logger.WarnContext(ctx, "写入库存预警状态失败", "err", markErr)
				}
			}
		}
		return count, nil
	}
	stock, stockErr := a.store.Cards.AvailableDataStock(ctx, userID)
	if stockErr != nil || stock > threshold {
		return 0, nil
	}
	count := 0
	for _, accountID := range accountIDs {
		should, alertErr := a.store.StockAlerts.ShouldAlert(ctx, userID, accountID, "card", "all", stock, 3600)
		if alertErr != nil || !should {
			continue
		}
		day := time.Now().Format("2006-01-02")
		count += a.enqueueAccountAlert(ctx, accountID, notify.EventManualInterventionRequired,
			fmt.Sprintf("【库存预警】账号 %s 可用卡密仅剩 %d 条（阈值 %d），请及时补充。", accountID, stock, threshold),
			"stock-alert:"+accountID+":"+day+":"+strconv.FormatInt(stock, 10))
		if markErr := a.store.StockAlerts.MarkAlerted(ctx, userID, accountID, "card", "all", stock); markErr != nil && a.logger != nil {
			a.logger.WarnContext(ctx, "写入库存预警状态失败", "err", markErr)
		}
	}
	return count, nil
}

// RunOpsReminders 检查超时未确认收货与超时未付款订单并推送提醒。
func (a *AIOps) RunOpsReminders(ctx context.Context, userID int64, confirmDays, unpaidMinutes int) (int, error) {
	if a == nil || a.store == nil {
		return 0, errAIOpsNotReady
	}
	if confirmDays <= 0 {
		confirmDays = 7
	}
	if unpaidMinutes <= 0 {
		unpaidMinutes = 60
	}
	rows, err := a.store.DB.QueryContext(ctx,
		`SELECT o.cookie_id, COALESCE(o.order_status,''), COALESCE(o.created_at,''), COALESCE(o.shipped_at,'')
		   FROM orders o JOIN cookies c ON c.id=o.cookie_id
		  WHERE c.user_id=? AND o.deleted_at IS NULL`, userID)
	if err != nil {
		return 0, err
	}
	perAccount := map[string]int{}
	now := time.Now()
	for rows.Next() {
		var cookieID, status, createdText, shippedText string
		if err := rows.Scan(&cookieID, &status, &createdText, &shippedText); err != nil || strings.TrimSpace(cookieID) == "" {
			continue
		}
		if status == "shipped" && shippedText != "" {
			if shipped, ok := parseOpsTime(shippedText); ok && now.Sub(shipped) > time.Duration(confirmDays)*24*time.Hour {
				perAccount[cookieID+"|confirm"]++
			}
		}
		if (status == "created" || status == "wait_pay") && createdText != "" {
			if created, ok := parseOpsTime(createdText); ok && now.Sub(created) > time.Duration(unpaidMinutes)*time.Minute {
				perAccount[cookieID+"|unpaid"]++
			}
		}
	}
	rows.Close()
	count := 0
	day := now.Format("2006-01-02")
	for key, total := range perAccount {
		if total <= 0 {
			continue
		}
		parts := strings.Split(key, "|")
		cookieID, kind := parts[0], parts[1]
		if kind == "confirm" {
			count += a.enqueueAccountAlert(ctx, cookieID, notify.EventAutomationOrderPaid,
				fmt.Sprintf("【催确认收货】账号 %s 有 %d 笔订单发货已超 %d 天仍未确认收货。", cookieID, total, confirmDays),
				"confirm-reminder:"+cookieID+":"+day)
		} else {
			count += a.enqueueAccountAlert(ctx, cookieID, notify.EventAutomationOrderCreated,
				fmt.Sprintf("【未付款提醒】账号 %s 有 %d 笔订单拍下已超 %d 分钟仍未付款。", cookieID, total, unpaidMinutes),
				"unpaid-reminder:"+cookieID+":"+day)
		}
	}
	return count, nil
}

// parseOpsTime 兼容订单表历史时间格式（RFC3339、常见 SQL 时间文本与 Unix 秒）。
func parseOpsTime(value string) (time.Time, bool) {
	text := strings.TrimSpace(value)
	if text == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339, "2006-01-02 15:04:05", "2006-01-02T15:04:05", "2006-01-02"} {
		if parsed, err := time.Parse(layout, text); err == nil {
			return parsed, true
		}
	}
	if unix, err := strconv.ParseInt(text, 10, 64); err == nil {
		if unix > 1e12 {
			return time.UnixMilli(unix), true
		}
		return time.Unix(unix, 0), true
	}
	return time.Time{}, false
}

// ExportOrdersCSV 导出账号订单对账 CSV（UTF-8 BOM，便于手机与 Excel 打开）。
func (a *AIOps) ExportOrdersCSV(ctx context.Context, userID int64, cookieID string) ([]byte, error) {
	return a.ExportOrdersCSVFiltered(ctx, userID, db.OrderListFilter{CookieID: cookieID})
}

// ExportOrdersCSVFiltered 按筛选条件导出当前用户的订单对账 CSV。
func (a *AIOps) ExportOrdersCSVFiltered(ctx context.Context, userID int64, filter db.OrderListFilter) ([]byte, error) {
	if a == nil || a.store == nil {
		return nil, errAIOpsNotReady
	}
	if filter.CookieID != "" {
		if err := a.ensureOwner(ctx, userID, filter.CookieID); err != nil {
			return nil, err
		}
	}
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	writer := csv.NewWriter(&buf)
	_ = writer.Write([]string{"订单号", "账号", "商品标题", "商品ID", "买家ID", "规格", "数量", "金额", "状态", "已自动发货", "创建时间", "付款时间", "发货时间"})
	offset := 0
	for {
		pageFilter := filter
		pageFilter.UserID = userID
		pageFilter.Limit = 200
		pageFilter.Offset = offset
		rows, _, err := a.store.Orders.ListForUser(ctx, pageFilter)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			shipped := "否"
			if row.SystemShipped {
				shipped = "是"
			}
			_ = writer.Write([]string{row.OrderID, row.CookieID, row.ItemTitle, row.ItemID, row.BuyerID,
				strings.TrimSpace(row.SpecName + " " + row.SpecValue), row.Quantity, row.Amount, row.OrderStatus,
				shipped, row.CreatedAt, "", ""})
		}
		if len(rows) < 200 {
			break
		}
		offset += len(rows)
	}
	writer.Flush()
	return buf.Bytes(), writer.Error()
}

// ListPlugins 列出用户的全部预置与自定义 AI 插件。
func (a *AIOps) ListPlugins(ctx context.Context, userID int64) ([]db.AIPluginRow, error) {
	if a == nil || a.store == nil || a.store.AIPlugins == nil {
		return nil, errAIOpsNotReady
	}
	return a.store.AIPlugins.List(ctx, userID)
}

// GetPlugin 按主键读取一条 AI 插件，严格按用户隔离。
func (a *AIOps) GetPlugin(ctx context.Context, userID, id int64) (*db.AIPluginRow, error) {
	if a == nil || a.store == nil || a.store.AIPlugins == nil {
		return nil, errAIOpsNotReady
	}
	return a.store.AIPlugins.Get(ctx, userID, id)
}

// SavePlugin 新增或更新一条 AI 插件，禁止覆盖他人插件。
func (a *AIOps) SavePlugin(ctx context.Context, row *db.AIPluginRow, clearKey bool) error {
	if a == nil || a.store == nil || a.store.AIPlugins == nil || row == nil {
		return errAIOpsNotReady
	}
	clone := *row
	clone.UserID = row.UserID
	return a.store.AIPlugins.Save(ctx, &clone, clearKey)
}

// SetPluginEnabled 切换 AI 插件启用状态。
func (a *AIOps) SetPluginEnabled(ctx context.Context, userID, id int64, enabled bool) error {
	if a == nil || a.store == nil || a.store.AIPlugins == nil {
		return errAIOpsNotReady
	}
	return a.store.AIPlugins.SetEnabled(ctx, userID, id, enabled)
}

// DeletePlugin 删除用户的一条 AI 插件。
func (a *AIOps) DeletePlugin(ctx context.Context, userID, id int64) error {
	if a == nil || a.store == nil || a.store.AIPlugins == nil {
		return errAIOpsNotReady
	}
	return a.store.AIPlugins.Delete(ctx, userID, id)
}

// TestPlugin 试运行一条 AI 插件并返回紧凑 JSON 事实。
func (a *AIOps) TestPlugin(ctx context.Context, userID int64, row *db.AIPluginRow, args map[string]any) (string, error) {
	if a == nil || a.store == nil || a.store.AIPlugins == nil || row == nil {
		return "", errAIOpsNotReady
	}
	plugin := *row
	plugin.UserID = userID
	if row.ID > 0 {
		saved, err := a.store.AIPlugins.Get(ctx, userID, row.ID)
		if err != nil {
			return "", err
		}
		plugin = *saved
		if strings.TrimSpace(row.APIKey) != "" {
			plugin.APIKey = strings.TrimSpace(row.APIKey)
		}
	}
	return engine.ExecuteAIPluginForTest(ctx, plugin, args), nil
}

var _ server.AIOpsPort = (*AIOps)(nil)
