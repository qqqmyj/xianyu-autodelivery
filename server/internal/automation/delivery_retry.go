package automation

import (
	"strings"

	"xianyu-go/internal/db"
)

// DeliveryRetryCategoryCount 是某类发货失败原因在中心列表里的计数。
type DeliveryRetryCategoryCount struct {
	// Key 是分类键，例如 network、stock、risk。
	Key string `json:"key"`
	// Label 是分类中文名。
	Label string `json:"label"`
	// Count 是该分类下的记录数。
	Count int `json:"count"`
}

// DeliveryRetryRow 是发货失败重试中心中的一条运行记录。
type DeliveryRetryRow struct {
	// RunID 是自动化运行主键，重试与忽略操作都按它定位。
	RunID int64 `json:"run_id"`
	// CookieID 是执行发货的账号标识。
	CookieID string `json:"cookie_id"`
	// OrderID 与 ItemID 是关联的订单和商品，可为空。
	OrderID string `json:"order_id"`
	ItemID  string `json:"item_id"`
	// ItemTitle 是商品标题，便于辨认订单。
	ItemTitle string `json:"item_title"`
	// Status 取 failed 或 needs_review。
	Status string `json:"status"`
	// Category 与 CategoryLabel 是失败原因分类键与中文名。
	Category      string `json:"category"`
	CategoryLabel string `json:"category_label"`
	// ErrorMessage 是脱敏后的失败或待核对原因。
	ErrorMessage string `json:"error_message"`
	// Attempts 是已经自动重试的次数，MaxAttempts 是自动重试上限。
	Attempts    int `json:"attempts"`
	MaxAttempts int `json:"max_attempts"`
	// NextRetryAt 是下一次自动重试的 Unix 秒时间，零表示立即可领或不再重试。
	NextRetryAt int64 `json:"next_retry_at"`
	// SentCount 是已确认完成的动作数量。
	SentCount int `json:"sent_count"`
	// Allowed 是当前记录允许的操作：retry（立即重试）、ignore（忽略）。
	Allowed []string `json:"allowed"`
	// UpdatedAt 是运行最后更新时间。
	UpdatedAt string `json:"updated_at"`
}

// DeliveryRetryStats 是发货失败重试中心的汇总统计。
type DeliveryRetryStats struct {
	// Total 是失败与待核对记录总数。
	Total int `json:"total"`
	// Retrying 是仍在自动重试中的失败记录数。
	Retrying int `json:"retrying"`
	// Exhausted 是自动重试次数已用完的失败记录数。
	Exhausted int `json:"exhausted"`
	// NeedsReview 是待人工核对的记录数。
	NeedsReview int `json:"needs_review"`
	// Deterministic 是一类不会自动重试的确定性失败（风控、库存、规则）记录数。
	Deterministic int `json:"deterministic"`
	// ByCategory 按固定顺序给出各分类计数。
	ByCategory []DeliveryRetryCategoryCount `json:"by_category"`
}

// DeliveryRetryCenterView 是发货失败重试中心的完整响应。
type DeliveryRetryCenterView struct {
	MaxAttempts int                `json:"max_attempts"`
	Stats       DeliveryRetryStats `json:"stats"`
	Rows        []DeliveryRetryRow `json:"rows"`
	// Events 是最近的操作与失败历史，按时间倒序。
	Events []db.DeliveryRetryEvent `json:"events,omitempty"`
	// Trend 是近 7 天失败数量走势，按日期升序。
	Trend []db.DeliveryRetryTrendDay `json:"trend,omitempty"`
	// Batch 描述当前可批量处理的数量，供前端按钮提示。
	Batch DeliveryRetryBatchCounts `json:"batch"`
}

// DeliveryRetryBatchCounts 是重试中心批量操作的候选数量。
type DeliveryRetryBatchCounts struct {
	// Retryable 是可立即重试的记录数。
	Retryable int `json:"retryable"`
	// Deterministic 是可忽略的确定性失败记录数。
	Deterministic int `json:"deterministic"`
}

// deliveryRetryCategoryOrder 固定分类展示顺序，前端筛选与统计都不依赖 map 遍历顺序。
var deliveryRetryCategoryOrder = []string{"network", "uncertain", "risk", "stock", "rule", "other"}

// deliveryRetryCategoryLabels 是分类键到中文名的映射。
var deliveryRetryCategoryLabels = map[string]string{
	"network":   "网络/离线",
	"uncertain": "结果不确定",
	"risk":      "平台风控",
	"stock":     "库存不足",
	"rule":      "规则/规格",
	"other":     "其他",
}

// ClassifyDeliveryFailure 将失败原因归类；autoRetryable 表示这类失败是否允许被自动恢复队列重试，
// 风控敏感词、库存不足、规则或规格不匹配等确定性失败不自动重试，需修复后由用户手动重试。
func ClassifyDeliveryFailure(status, errMsg string) (key, label string, autoRetryable bool) {
	msg := strings.TrimSpace(errMsg)
	// 待人工核对，或错误已明确说明外部结果不确定，一律归入不确定类。
	if status == "needs_review" || strings.HasPrefix(msg, db.NoRetryErrorPrefix) ||
		containsAnyKeyword(msg, "结果不确定", "人工核对", "请先核对", "禁止自动重放", "无法确认") {
		return "uncertain", deliveryRetryCategoryLabels["uncertain"], false
	}
	switch {
	case containsAnyKeyword(msg, "敏感词", "违禁", "风控", "审核", "被限制", "违规"):
		return "risk", deliveryRetryCategoryLabels["risk"], false
	case containsAnyKeyword(msg, "库存", "卡密不足", "卡密已用完", "无可用卡密", "没有可用卡密", "卡组为空", "卡密已售完"):
		return "stock", deliveryRetryCategoryLabels["stock"], false
	case containsAnyKeyword(msg, "未匹配", "规则不存在", "已停用", "规格", "不支持该商品", "无可用规则"):
		return "rule", deliveryRetryCategoryLabels["rule"], false
	case containsAnyKeyword(msg, "WebSocket", "websocket", "在线", "网络", "超时", "timeout", "连接", "EOF", "暂时不可用", "离线"):
		return "network", deliveryRetryCategoryLabels["network"], true
	default:
		return "other", deliveryRetryCategoryLabels["other"], true
	}
}

// DeliveryRetryAllowed 计算一条记录允许的操作；重试必须满足未执行外部动作、未发送内容且不属于结果不确定。
func DeliveryRetryAllowed(status string, actionStarted, sentCount int, errMsg string, autoRetryable bool) []string {
	if status == "needs_review" {
		return []string{"ignore"}
	}
	noRetry := strings.HasPrefix(strings.TrimSpace(errMsg), db.NoRetryErrorPrefix)
	if status == "failed" && actionStarted == 0 && sentCount == 0 && !noRetry && autoRetryable {
		return []string{"retry", "ignore"}
	}
	return []string{"ignore"}
}

// containsAnyKeyword 判断文本是否包含任一关键词。
func containsAnyKeyword(text string, keywords ...string) bool {
	for _, keyword := range keywords {
		if strings.Contains(text, keyword) {
			return true
		}
	}
	return false
}

// BuildDeliveryRetryCenterView 由运行记录构造重试中心视图，包含分类、允许操作与汇总统计。
func BuildDeliveryRetryCenterView(runs []db.DeliveryRetryRun) *DeliveryRetryCenterView {
	view := &DeliveryRetryCenterView{
		MaxAttempts: db.DeliveryRetryMaxAttempts,
		Rows:        make([]DeliveryRetryRow, 0, len(runs)),
	}
	counts := make(map[string]int, len(deliveryRetryCategoryOrder))
	for _, run := range runs {
		key, label, autoRetryable := ClassifyDeliveryFailure(run.Status, run.ErrorMessage)
		allowed := DeliveryRetryAllowed(run.Status, run.ActionStarted, run.SentCount, run.ErrorMessage, autoRetryable)
		row := DeliveryRetryRow{
			RunID: run.RunID, CookieID: run.CookieID, OrderID: run.OrderID, ItemID: run.ItemID,
			ItemTitle: run.ItemTitle, Status: run.Status, Category: key, CategoryLabel: label,
			ErrorMessage: run.ErrorMessage, Attempts: run.AttemptCount, MaxAttempts: db.DeliveryRetryMaxAttempts,
			NextRetryAt: run.NextRetryAt, SentCount: run.SentCount, Allowed: allowed, UpdatedAt: run.UpdatedAt,
		}
		view.Rows = append(view.Rows, row)
		counts[key]++
		view.Stats.Total++
		// 自动重试是否耗尽由代次上限判定，已达上限的失败记录需要人工介入。
		if run.Status == "needs_review" {
			view.Stats.NeedsReview++
		} else if run.AttemptCount >= db.DeliveryRetryMaxAttempts {
			view.Stats.Exhausted++
		} else if autoRetryable {
			view.Stats.Retrying++
		} else {
			view.Stats.Deterministic++
		}
	}
	for _, key := range deliveryRetryCategoryOrder {
		view.Stats.ByCategory = append(view.Stats.ByCategory, DeliveryRetryCategoryCount{
			Key: key, Label: deliveryRetryCategoryLabels[key], Count: counts[key],
		})
	}
	for _, row := range view.Rows {
		for _, action := range row.Allowed {
			if action == "retry" {
				view.Batch.Retryable++
				break
			}
		}
		if row.Status == "failed" && (row.Category == "risk" || row.Category == "stock" || row.Category == "rule") {
			view.Batch.Deterministic++
		}
	}
	return view
}
