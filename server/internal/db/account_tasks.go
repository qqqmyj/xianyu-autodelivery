package db

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// accountTaskMaxRetries 是账号自动任务在首次执行失败后允许继续尝试的最大次数。
const accountTaskMaxRetries = 5

// accountTaskMaxAttempts 是包含首次执行在内的账号自动任务最大执行次数。
const accountTaskMaxAttempts = accountTaskMaxRetries + 1

// 自动求小红花的触发时机：发货成功后立即求花，或等买家确认收货后再求花。
const (
	AutoFlowerTriggerDelivery  = "delivery"
	AutoFlowerTriggerConfirmed = "confirmed"
)

// 自动评价的触发时机：等买家写完评价后再回评，或买家确认收货后即评价。
const (
	RateTriggerBuyerReviewed = "buyer_reviewed"
	RateTriggerConfirmed     = "confirmed"
)

// normalizeAutoFlowerTrigger 将异常值收敛为默认「发货后求花」，兼容旧版本配置。
func normalizeAutoFlowerTrigger(trigger string) string {
	if trigger == AutoFlowerTriggerConfirmed {
		return AutoFlowerTriggerConfirmed
	}
	return AutoFlowerTriggerDelivery
}

// normalizeRateTrigger 把异常值收敛为「确认收货后即评价」；「买家评价后再回评」
// 只能通过显式写入或数据库列默认值（存量账号升级即默认）表达，零值构造回退旧行为。
func normalizeRateTrigger(trigger string) string {
	if trigger == RateTriggerBuyerReviewed {
		return RateTriggerBuyerReviewed
	}
	return RateTriggerConfirmed
}

// ErrAccountTaskRetryLimit 表示账号任务已经达到自动与人工共用的重试上限。
var ErrAccountTaskRetryLimit = errors.New("账号任务已达到最大重试次数")

// AccountTaskSettings 用于本次流程后续判断的账号任务设置
type AccountTaskSettings struct {
	CookieID        string `json:"account_id"`
	AutoRateEnabled bool   `json:"auto_rate_enabled"`
	// RateTrigger 表示评价时机：buyer_reviewed（等买家写完评价后再回评）或 confirmed（确认收货后即评价）。
	RateTrigger string `json:"rate_trigger"`
	// AutoFlowerEnabled 表示是否自动向买家索要小红花。
	AutoFlowerEnabled bool `json:"auto_flower_enabled"`
	// AutoFlowerTrigger 表示求花时机：delivery（发货成功后立即）或 confirmed（买家确认收货后）。
	AutoFlowerTrigger string `json:"auto_flower_trigger"`
	// AutoFlowerDeliveryHint 表示发货成功后是否立即在会话中提醒买家送小红花。
	AutoFlowerDeliveryHint bool `json:"auto_flower_delivery_hint"`
	// FlowerHintText 是发货成功后发送给买家的自定义求花提醒文案，空值使用默认文案。
	FlowerHintText string `json:"flower_hint_text"`
	// AutoReceiveFlowerEnabled 表示是否自动收下买家赠送的小红花（含批量补收）。
	AutoReceiveFlowerEnabled bool `json:"auto_receive_flower_enabled"`
	// FlowerThanksEnabled 表示收到买家小红花后是否在会话中自动回复感谢。
	FlowerThanksEnabled bool `json:"flower_thanks_enabled"`
	// FlowerThanksText 是收到小红花后的自定义感谢文案，空值使用默认文案。
	FlowerThanksText string `json:"flower_thanks_text"`
	// RateThanksEnabled 表示买家完成评价后是否在会话中自动回复感谢。
	RateThanksEnabled bool `json:"rate_thanks_enabled"`
	// RateThanksText 是买家评价后的自定义感谢文案，空值使用默认文案。
	RateThanksText string `json:"rate_thanks_text"`
	RateContent    string `json:"rate_content"`
	// RemindConfirmEnabled 表示是否在发货后自动调用官方「提醒收货」。
	RemindConfirmEnabled bool `json:"remind_confirm_enabled"`
	// RemindConfirmDelayHours 是发货后多少小时仍未确认收货才开始提醒，0 表示发货后立即提醒。
	RemindConfirmDelayHours int    `json:"remind_confirm_delay_hours"`
	AutoPolishEnabled       bool   `json:"auto_polish_enabled"`
	PolishTime              string `json:"polish_time"`
	LastRateScanAt          int64  `json:"last_rate_scan_at"`
	LastPolishDate          string `json:"last_polish_date"`
	LastPolishAt            int64  `json:"last_polish_at"`
}

// AccountTaskRun 用于本次流程后续判断的账号任务运行
type AccountTaskRun struct {
	ID           int64  `json:"id"`
	RunKey       string `json:"run_key"`
	CookieID     string `json:"account_id"`
	TaskType     string `json:"task_type"`
	TargetID     string `json:"target_id"`
	RunDate      string `json:"run_date"`
	Status       string `json:"status"`
	SuccessCount int    `json:"success_count"`
	FailedCount  int    `json:"failed_count"`
	ErrorMessage string `json:"error_message"`
	// AttemptCount 是包含首次执行在内的累计执行次数，用于限制自动和人工重试。
	AttemptCount int   `json:"-"`
	NextRetryAt  int64 `json:"next_retry_at"`
	StartedAt    int64 `json:"started_at"`
	FinishedAt   int64 `json:"finished_at"`
}

// AccountTaskStore 用于本次流程后续判断的账号任务Store
type AccountTaskStore struct {
	DB      *sql.DB
	Dialect Dialect
}

// defaultAccountTaskSettings 封装default账号任务设置业务协调。
func defaultAccountTaskSettings(cookieID string) AccountTaskSettings {
	return AccountTaskSettings{CookieID: cookieID, RateTrigger: RateTriggerBuyerReviewed, AutoFlowerTrigger: AutoFlowerTriggerDelivery, AutoFlowerDeliveryHint: false, AutoReceiveFlowerEnabled: false, RateContent: "不错的买家，交易愉快", RemindConfirmDelayHours: 24, PolishTime: "03:00"}
}

// NormalizeRemindConfirmDelayHours 将异常延迟值收敛为默认 24 小时；0 表示发货后立即提醒，最大 168 小时。
func NormalizeRemindConfirmDelayHours(hours int) int {
	if hours < 0 || hours > 168 {
		return 24
	}
	return hours
}

// Get 读取当前值。
func (s *AccountTaskStore) Get(ctx context.Context, cookieID string) (AccountTaskSettings, error) {
	// result 用于本次流程后续判断的结果
	result := defaultAccountTaskSettings(cookieID)
	// rateEnabled、flowerEnabled、flowerHintEnabled、receiveFlowerEnabled、polishEnabled 用于本次流程后续判断的启用状态
	var rateEnabled, flowerEnabled, flowerHintEnabled, receiveFlowerEnabled, polishEnabled int
	var flowerThanksEnabled, rateThanksEnabled, remindEnabled int
	// err 用于本次流程后续判断的err
	err := s.DB.QueryRowContext(ctx, `SELECT auto_rate_enabled,rate_trigger,auto_flower_enabled,auto_flower_trigger,auto_flower_delivery_hint,auto_receive_flower_enabled,flower_hint_text,flower_thanks_enabled,flower_thanks_text,rate_thanks_enabled,rate_thanks_text,rate_content,remind_confirm_enabled,remind_confirm_delay_hours,auto_polish_enabled,polish_time,
		last_rate_scan_at,last_polish_date,last_polish_at FROM account_task_settings WHERE cookie_id=?`, cookieID).Scan(
		&rateEnabled, &result.RateTrigger, &flowerEnabled, &result.AutoFlowerTrigger, &flowerHintEnabled, &receiveFlowerEnabled, &result.FlowerHintText,
		&flowerThanksEnabled, &result.FlowerThanksText, &rateThanksEnabled, &result.RateThanksText,
		&result.RateContent, &remindEnabled, &result.RemindConfirmDelayHours, &polishEnabled, &result.PolishTime, &result.LastRateScanAt,
		&result.LastPolishDate, &result.LastPolishAt)
	if errors.Is(err, sql.ErrNoRows) {
		return result, nil
	}
	result.RateTrigger = normalizeRateTrigger(result.RateTrigger)
	result.AutoFlowerTrigger = normalizeAutoFlowerTrigger(result.AutoFlowerTrigger)
	result.AutoRateEnabled = rateEnabled != 0
	result.AutoFlowerEnabled = flowerEnabled != 0
	result.AutoFlowerDeliveryHint = flowerHintEnabled != 0
	result.AutoReceiveFlowerEnabled = receiveFlowerEnabled != 0
	result.FlowerThanksEnabled = flowerThanksEnabled != 0
	result.RateThanksEnabled = rateThanksEnabled != 0
	result.RemindConfirmEnabled = remindEnabled != 0
	result.RemindConfirmDelayHours = NormalizeRemindConfirmDelayHours(result.RemindConfirmDelayHours)
	result.AutoPolishEnabled = polishEnabled != 0
	return result, err
}

// Upsert 封装Upsert业务协调。
func (s *AccountTaskStore) Upsert(ctx context.Context, settings AccountTaskSettings) error {
	settings.RateContent = strings.TrimSpace(settings.RateContent)
	if settings.RateContent == "" {
		settings.RateContent = "不错的买家，交易愉快"
	}
	settings.FlowerHintText = strings.TrimSpace(settings.FlowerHintText)
	settings.FlowerThanksText = strings.TrimSpace(settings.FlowerThanksText)
	settings.RateThanksText = strings.TrimSpace(settings.RateThanksText)
	settings.RateTrigger = normalizeRateTrigger(settings.RateTrigger)
	settings.AutoFlowerTrigger = normalizeAutoFlowerTrigger(settings.AutoFlowerTrigger)
	settings.RemindConfirmDelayHours = NormalizeRemindConfirmDelayHours(settings.RemindConfirmDelayHours)
	if settings.PolishTime == "" {
		settings.PolishTime = "03:00"
	}
	// now 用于本次流程后续判断的now
	now := time.Now().UTC().Unix()
	// query 用于本次流程后续判断的查询
	query := `INSERT INTO account_task_settings
		(cookie_id,auto_rate_enabled,rate_trigger,auto_flower_enabled,auto_flower_trigger,auto_flower_delivery_hint,auto_receive_flower_enabled,flower_hint_text,flower_thanks_enabled,flower_thanks_text,rate_thanks_enabled,rate_thanks_text,rate_content,remind_confirm_enabled,remind_confirm_delay_hours,auto_polish_enabled,polish_time,last_rate_scan_at,last_polish_date,last_polish_at,created_at,updated_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)` + dialectUpsert(s.Dialect, []string{"cookie_id"}, map[string]string{
		"auto_rate_enabled": "EXCLUDED.auto_rate_enabled", "rate_trigger": "EXCLUDED.rate_trigger",
		"auto_flower_enabled":       "EXCLUDED.auto_flower_enabled",
		"auto_flower_trigger":       "EXCLUDED.auto_flower_trigger",
		"auto_flower_delivery_hint": "EXCLUDED.auto_flower_delivery_hint", "auto_receive_flower_enabled": "EXCLUDED.auto_receive_flower_enabled",
		"flower_hint_text":      "EXCLUDED.flower_hint_text",
		"flower_thanks_enabled": "EXCLUDED.flower_thanks_enabled", "flower_thanks_text": "EXCLUDED.flower_thanks_text",
		"rate_thanks_enabled": "EXCLUDED.rate_thanks_enabled", "rate_thanks_text": "EXCLUDED.rate_thanks_text",
		"rate_content":           "EXCLUDED.rate_content",
		"remind_confirm_enabled": "EXCLUDED.remind_confirm_enabled", "remind_confirm_delay_hours": "EXCLUDED.remind_confirm_delay_hours",
		"auto_polish_enabled": "EXCLUDED.auto_polish_enabled", "polish_time": "EXCLUDED.polish_time",
		"updated_at": "EXCLUDED.updated_at",
	})
	// err 用于本次流程后续判断的err
	_, err := s.DB.ExecContext(ctx, query, settings.CookieID, boolInt(settings.AutoRateEnabled), settings.RateTrigger,
		boolInt(settings.AutoFlowerEnabled), settings.AutoFlowerTrigger, boolInt(settings.AutoFlowerDeliveryHint), boolInt(settings.AutoReceiveFlowerEnabled),
		settings.FlowerHintText, boolInt(settings.FlowerThanksEnabled), settings.FlowerThanksText,
		boolInt(settings.RateThanksEnabled), settings.RateThanksText,
		settings.RateContent,
		boolInt(settings.RemindConfirmEnabled), settings.RemindConfirmDelayHours,
		boolInt(settings.AutoPolishEnabled), settings.PolishTime, settings.LastRateScanAt, settings.LastPolishDate,
		settings.LastPolishAt, now, now)
	return err
}

// Enabled 封装启用状态业务协调。
func (s *AccountTaskStore) Enabled(ctx context.Context) ([]AccountTaskSettings, error) {
	// rows、err 用于本次流程后续判断的rows、err
	rows, err := s.DB.QueryContext(ctx, `SELECT s.cookie_id,s.auto_rate_enabled,s.rate_trigger,s.auto_flower_enabled,s.auto_flower_trigger,s.auto_flower_delivery_hint,s.auto_receive_flower_enabled,s.flower_hint_text,s.flower_thanks_enabled,s.flower_thanks_text,s.rate_thanks_enabled,s.rate_thanks_text,s.rate_content,s.remind_confirm_enabled,s.remind_confirm_delay_hours,s.auto_polish_enabled,s.polish_time,
		s.last_rate_scan_at,s.last_polish_date,s.last_polish_at
		FROM account_task_settings s JOIN cookies c ON c.id=s.cookie_id
		WHERE s.auto_rate_enabled=1 OR s.auto_flower_enabled=1 OR s.auto_receive_flower_enabled=1 OR s.remind_confirm_enabled=1 OR s.auto_polish_enabled=1 ORDER BY s.cookie_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// result 用于本次流程后续判断的结果
	var result []AccountTaskSettings
	for rows.Next() {
		// row 用于本次流程后续判断的row
		var row AccountTaskSettings
		// rate、flower、flowerHint、receiveFlower、polish 用于本次流程后续判断的启用状态
		var rate, flower, flowerHint, receiveFlower, polish int
		var flowerThanks, rateThanks, remindEnabled int
		if // err 用于本次流程后续判断的err
		err := rows.Scan(&row.CookieID, &rate, &row.RateTrigger, &flower, &row.AutoFlowerTrigger, &flowerHint, &receiveFlower, &row.FlowerHintText,
			&flowerThanks, &row.FlowerThanksText, &rateThanks, &row.RateThanksText, &row.RateContent, &remindEnabled, &row.RemindConfirmDelayHours, &polish, &row.PolishTime,
			&row.LastRateScanAt, &row.LastPolishDate, &row.LastPolishAt); err != nil {
			return nil, err
		}
		row.RateTrigger = normalizeRateTrigger(row.RateTrigger)
		row.AutoFlowerTrigger = normalizeAutoFlowerTrigger(row.AutoFlowerTrigger)
		row.AutoRateEnabled, row.AutoFlowerEnabled, row.AutoFlowerDeliveryHint, row.AutoReceiveFlowerEnabled, row.AutoPolishEnabled = rate != 0, flower != 0, flowerHint != 0, receiveFlower != 0, polish != 0
		row.FlowerThanksEnabled, row.RateThanksEnabled = flowerThanks != 0, rateThanks != 0
		row.RemindConfirmEnabled = remindEnabled != 0
		row.RemindConfirmDelayHours = NormalizeRemindConfirmDelayHours(row.RemindConfirmDelayHours)
		result = append(result, row)
	}
	return result, rows.Err()
}

// DueAutoRateOrderIDs 返回按「确认收货后即评价」时机可消费的本地订单号，保留旧调用方语义。
// 它只读取本地 orders 表，绝不为了发现待评价订单向平台发起列表请求。
func (s *AccountTaskStore) DueAutoRateOrderIDs(ctx context.Context, cookieID string, limit int) ([]string, error) {
	return s.DueAutoRateOrderIDsByTrigger(ctx, cookieID, limit, RateTriggerConfirmed)
}

// DueAutoRateOrderIDsByTrigger 按评价时机读取尚可由本地自动评价任务消费的订单号。
// buyer_reviewed 模式要求本地已记录买家评价事实（BUYER_RATE_SELLER 事件写入 buyer_reviewed_at），
// 确保买家写完评价后才回评；confirmed 模式保持买家确认收货后即评价的原有行为。
func (s *AccountTaskStore) DueAutoRateOrderIDsByTrigger(ctx context.Context, cookieID string, limit int, trigger string) ([]string, error) {
	extra := ""
	if normalizeRateTrigger(trigger) == RateTriggerBuyerReviewed {
		extra = " AND COALESCE(o.buyer_reviewed_at,'')<>''"
	}
	return s.dueOrderTaskIDs(ctx, cookieID, "auto_rate", limit, extra)
}

// DueAutoFlowerOrderIDs 返回默认「发货后求花」模式下可消费的本地订单号。
func (s *AccountTaskStore) DueAutoFlowerOrderIDs(ctx context.Context, cookieID string, limit int) ([]string, error) {
	return s.DueAutoFlowerOrderIDsByTrigger(ctx, cookieID, limit, AutoFlowerTriggerDelivery)
}

// DueAutoFlowerOrderIDsByTrigger 按求花时机读取尚可由本地自动求小红花任务消费的订单号。
// delivery 模式消费已发货或已确认收货的订单；confirmed 模式只消费已确认收货的订单。
// 它只读取本地 orders 表，并以独立的 auto_flower 运行记录做幂等与重试退避。
func (s *AccountTaskStore) DueAutoFlowerOrderIDsByTrigger(ctx context.Context, cookieID string, limit int, trigger string) ([]string, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	statusList := "('shipped','3','completed','4','11')"
	timeExpr := "COALESCE(NULLIF(o.completed_at,''), NULLIF(o.shipped_at,''), '')"
	if normalizeAutoFlowerTrigger(trigger) == AutoFlowerTriggerConfirmed {
		statusList = completedStatusSQLList()
		timeExpr = "o.completed_at"
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT o.order_id FROM orders o
		WHERE o.cookie_id=? AND o.deleted_at IS NULL AND o.order_status IN `+statusList+`
		AND `+timeExpr+`<>''
		AND NOT EXISTS (SELECT 1 FROM account_task_runs r
			WHERE r.cookie_id=o.cookie_id AND r.task_type='auto_flower' AND r.target_id=o.order_id
			AND (r.status<>'failed' OR r.attempt_count>=? OR r.error_message LIKE ? OR r.next_retry_at>?))
		ORDER BY `+timeExpr+`,o.order_id LIMIT ?`,
		cookieID, accountTaskMaxAttempts, NoRetryErrorPrefix+"%", time.Now().UTC().Unix(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	orderIDs := make([]string, 0)
	for rows.Next() {
		var orderID string
		if err := rows.Scan(&orderID); err != nil {
			return nil, err
		}
		orderIDs = append(orderIDs, orderID)
	}
	return orderIDs, rows.Err()
}

// DueReceiveFlowerOrderIDs 返回尚可由收花任务尝试的本地订单号。
// includeShipped=false 时只扫描已确认收货订单（定时自动补收，避免刚发货就向平台试探）；
// includeShipped=true 时同时包含已发货订单（用户主动批量收花）。
// 平台没有列出待收红花的接口，因此用 receive_flower 运行记录逐单做幂等与重试退避。
func (s *AccountTaskStore) DueReceiveFlowerOrderIDs(ctx context.Context, cookieID string, limit int, includeShipped bool) ([]string, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	statusList := completedStatusSQLList()
	timeExpr := "o.completed_at"
	if includeShipped {
		statusList = "('shipped','3','completed','4','11')"
		timeExpr = "COALESCE(NULLIF(o.completed_at,''), NULLIF(o.shipped_at,''), '')"
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT o.order_id FROM orders o
		WHERE o.cookie_id=? AND o.deleted_at IS NULL AND o.order_status IN `+statusList+`
		AND `+timeExpr+`<>''
		AND NOT EXISTS (SELECT 1 FROM account_task_runs r
			WHERE r.cookie_id=o.cookie_id AND r.task_type='receive_flower' AND r.target_id=o.order_id
			AND (r.status<>'failed' OR r.attempt_count>=? OR r.error_message LIKE ? OR r.next_retry_at>?))
		ORDER BY `+timeExpr+`,o.order_id LIMIT ?`,
		cookieID, accountTaskMaxAttempts, NoRetryErrorPrefix+"%", time.Now().UTC().Unix(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	orderIDs := make([]string, 0)
	for rows.Next() {
		var orderID string
		if err := rows.Scan(&orderID); err != nil {
			return nil, err
		}
		orderIDs = append(orderIDs, orderID)
	}
	return orderIDs, rows.Err()
}

// dueOrderTaskIDs 按任务类型读取本地已确认收货且尚未完成该任务的候选订单。
// extraWhere 用于追加评价时机等附加门控条件（如要求买家已评价）。
func (s *AccountTaskStore) dueOrderTaskIDs(ctx context.Context, cookieID, taskType string, limit int, extraWhere string) ([]string, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	// rows、err 分别保存按确认收货时间排序的本地候选订单和查询错误。
	rows, err := s.DB.QueryContext(ctx, `SELECT o.order_id FROM orders o
		WHERE o.cookie_id=? AND o.deleted_at IS NULL AND o.order_status IN `+completedStatusSQLList()+` AND o.completed_at<>''`+extraWhere+`
		AND NOT EXISTS (SELECT 1 FROM account_task_runs r
			WHERE r.cookie_id=o.cookie_id AND r.task_type=? AND r.target_id=o.order_id
			AND (r.status<>'failed' OR r.attempt_count>=? OR r.error_message LIKE ? OR r.next_retry_at>?))
		ORDER BY o.completed_at,o.order_id LIMIT ?`, cookieID, taskType, accountTaskMaxAttempts, NoRetryErrorPrefix+"%", time.Now().UTC().Unix(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// orderIDs 保存本轮允许尝试该任务的本地已确认收货订单标识。
	orderIDs := make([]string, 0)
	for rows.Next() {
		// orderID 保存当前已确认收货订单的稳定业务标识。
		var orderID string
		// err 保存读取当前订单标识时的数据库扫描错误。
		if err := rows.Scan(&orderID); err != nil {
			return nil, err
		}
		orderIDs = append(orderIDs, orderID)
	}
	return orderIDs, rows.Err()
}

// RemindConfirmOrder 是自动提醒收货的本地候选订单及其发货时间。
type RemindConfirmOrder struct {
	// OrderID 是订单号。
	OrderID string
	// ShippedAt 是本地记录的发货时间（RFC3339 文本），用于判断是否已满延迟小时数。
	ShippedAt string
}

// DueRemindConfirmOrders 返回已发货、尚未确认收货且当天还没有成功/待重试提醒记录的订单。
// day 是北京时间业务日期（YYYY-MM-DD），同一订单同一天只允许一条提醒运行记录，与平台「每天最多提醒一次」一致。
func (s *AccountTaskStore) DueRemindConfirmOrders(ctx context.Context, cookieID string, limit int, day string) ([]RemindConfirmOrder, error) {
	if limit <= 0 || limit > 200 {
		limit = 200
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT o.order_id, COALESCE(o.shipped_at,'') FROM orders o
		WHERE o.cookie_id=? AND o.deleted_at IS NULL AND o.order_status IN ('shipped','3')
		AND COALESCE(o.shipped_at,'')<>'' AND COALESCE(o.completed_at,'')=''
		AND NOT EXISTS (SELECT 1 FROM account_task_runs r
			WHERE r.cookie_id=o.cookie_id AND r.task_type='remind_confirm' AND r.target_id=o.order_id AND r.run_date=?
			AND (r.status<>'failed' OR r.attempt_count>=? OR r.error_message LIKE ? OR r.next_retry_at>?))
		ORDER BY o.shipped_at, o.order_id LIMIT ?`,
		cookieID, day, accountTaskMaxAttempts, NoRetryErrorPrefix+"%", time.Now().UTC().Unix(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]RemindConfirmOrder, 0)
	for rows.Next() {
		var item RemindConfirmOrder
		if err := rows.Scan(&item.OrderID, &item.ShippedAt); err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

// ClaimRun creates a run or atomically reclaims a due failed run.
// ClaimRun 封装Claim运行业务协调。
func (s *AccountTaskStore) ClaimRun(ctx context.Context, run AccountTaskRun, now int64) (bool, error) {
	return s.claimRun(ctx, run, now, false)
}

// ClaimRunImmediately creates a run or immediately reclaims a failed run. It is
// intended for an explicit user retry; scheduled workers should keep using
// ClaimRun so repeated platform failures still honor their retry delay.
// ClaimRunImmediately 封装Claim运行Immediately业务协调。
func (s *AccountTaskStore) ClaimRunImmediately(ctx context.Context, run AccountTaskRun, now int64) (bool, error) {
	return s.claimRun(ctx, run, now, true)
}

// claimRun 封装claim运行业务协调。
func (s *AccountTaskStore) claimRun(ctx context.Context, run AccountTaskRun, now int64, immediate bool) (bool, error) {
	// retryCondition 限制累计执行次数、冷却时间，并排除已明确标记为永久失败的运行记录。
	retryCondition := "attempt_count<? AND next_retry_at<=? AND error_message NOT LIKE ?"
	// args 保存更新时间、运行键、最大执行次数、当前时间和永久失败前缀参数。
	args := []any{now, run.RunKey, accountTaskMaxAttempts, now, NoRetryErrorPrefix + "%"}
	if immediate {
		retryCondition = "attempt_count<? AND error_message NOT LIKE ?"
		args = []any{now, run.RunKey, accountTaskMaxAttempts, NoRetryErrorPrefix + "%"}
	}
	// res、err 用于本次流程后续判断的res、err
	res, err := s.DB.ExecContext(ctx, `UPDATE account_task_runs SET status='running',attempt_count=attempt_count+1,started_at=?,finished_at=0,error_message=''
		WHERE run_key=? AND status='failed' AND `+retryCondition, args...)
	if err != nil {
		return false, err
	}
	if // n 用于本次流程后续判断的n
	n, _ := res.RowsAffected(); n > 0 {
		return true, nil
	}
	// query 用于本次流程后续判断的查询
	query := dialectInsertIgnorePrefix(s.Dialect) + ` INTO account_task_runs
		(run_key,cookie_id,task_type,target_id,run_date,status,success_count,failed_count,error_message,attempt_count,next_retry_at,started_at,finished_at)
		VALUES(?,?,?,?,?,'running',0,0,'',1,0,?,0)` + dialectInsertIgnore(s.Dialect, []string{"run_key"})
	res, err = s.DB.ExecContext(ctx, query, run.RunKey, run.CookieID, run.TaskType, run.TargetID, run.RunDate, now)
	if err != nil {
		return false, err
	}
	// n 用于本次流程后续判断的n
	n, _ := res.RowsAffected()
	if n == 0 && immediate {
		// attemptCount、status 保存人工重试未抢占时的累计次数和运行状态，用于判断是否达到上限。
		var (
			attemptCount int
			status       string
		)
		// queryErr 保存读取人工重试状态时的数据库错误。
		if queryErr := s.DB.QueryRowContext(ctx, `SELECT attempt_count,status FROM account_task_runs WHERE run_key=?`, run.RunKey).Scan(&attemptCount, &status); queryErr != nil && !errors.Is(queryErr, sql.ErrNoRows) {
			return false, queryErr
		}
		if status == "failed" && attemptCount >= accountTaskMaxAttempts {
			return false, ErrAccountTaskRetryLimit
		}
	}
	return n > 0, nil
}

// FinishRun 封装Finish运行业务协调。
func (s *AccountTaskStore) FinishRun(ctx context.Context, runKey, status string, success, failed int, message string, nextRetryAt int64) error {
	// err 用于本次流程后续判断的err
	_, err := s.DB.ExecContext(ctx, `UPDATE account_task_runs SET status=?,success_count=?,failed_count=?,error_message=?,next_retry_at=CASE WHEN ?='failed' AND attempt_count>=? THEN 0 ELSE ? END,finished_at=? WHERE run_key=?`,
		status, success, failed, message, status, accountTaskMaxAttempts, nextRetryAt, time.Now().UTC().Unix(), runKey)
	return err
}

// MarkRateScan 封装MarkRateScan业务协调。
func (s *AccountTaskStore) MarkRateScan(ctx context.Context, cookieID string, at int64) error {
	// err 用于本次流程后续判断的err
	_, err := s.DB.ExecContext(ctx, `UPDATE account_task_settings SET last_rate_scan_at=?,updated_at=? WHERE cookie_id=?`, at, at, cookieID)
	return err
}

// MarkPolished 封装MarkPolished业务协调。
func (s *AccountTaskStore) MarkPolished(ctx context.Context, cookieID, date string, at int64) error {
	// err 用于本次流程后续判断的err
	_, err := s.DB.ExecContext(ctx, `UPDATE account_task_settings SET last_polish_date=?,last_polish_at=?,updated_at=? WHERE cookie_id=?`, date, at, at, cookieID)
	return err
}

// RecentRuns 封装Recent运行记录业务协调。
func (s *AccountTaskStore) RecentRuns(ctx context.Context, cookieID string, limit int) ([]AccountTaskRun, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	// rows、err 用于本次流程后续判断的rows、err
	rows, err := s.DB.QueryContext(ctx, `SELECT id,run_key,cookie_id,task_type,target_id,run_date,status,success_count,failed_count,
		error_message,attempt_count,next_retry_at,started_at,finished_at FROM account_task_runs WHERE cookie_id=? ORDER BY id DESC LIMIT ?`, cookieID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// result 用于本次流程后续判断的结果
	var result []AccountTaskRun
	for rows.Next() {
		// row 用于本次流程后续判断的row
		var row AccountTaskRun
		if // err 用于本次流程后续判断的err
		err := rows.Scan(&row.ID, &row.RunKey, &row.CookieID, &row.TaskType, &row.TargetID, &row.RunDate,
			&row.Status, &row.SuccessCount, &row.FailedCount, &row.ErrorMessage, &row.AttemptCount, &row.NextRetryAt,
			&row.StartedAt, &row.FinishedAt); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	return result, rows.Err()
}

// boolInt 封装boolInt业务协调。
func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
