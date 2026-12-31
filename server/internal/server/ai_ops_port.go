package server

import (
	"context"

	"xianyu-go/internal/automation"
	"xianyu-go/internal/db"
)

// AccountModelSummary 是账号级模型覆盖的非敏感摘要；永不返回 API Key 明文。
type AccountModelSummary struct {
	// Model 是账号级模型名覆盖，空表示沿用全局配置。
	Model string `json:"model"`
	// BaseURL 是账号级模型地址覆盖，空表示沿用全局配置。
	BaseURL string `json:"base_url"`
	// Protocol 是账号级协议覆盖，空表示沿用全局配置。
	Protocol string `json:"protocol"`
	// APIKeyConfigured 表示账号是否单独配置了模型密钥。
	APIKeyConfigured bool `json:"api_key_configured"`
}

// DeliveryException 是发货异常兜底看板中的一条待处理异常摘要。
type DeliveryException struct {
	// ID 是审计事件主键。
	ID int64 `json:"id"`
	// CookieID 是账号标识。
	CookieID string `json:"cookie_id"`
	// OrderID 是关联订单号，可为空。
	OrderID string `json:"order_id"`
	// ItemID 是关联商品标识，可为空。
	ItemID string `json:"item_id"`
	// Status 是失败或待人工核对状态。
	Status string `json:"status"`
	// EventType 是审计事件类型。
	EventType string `json:"event_type"`
	// Summary 是不含敏感内容的摘要。
	Summary string `json:"summary"`
	// Reason 是脱敏后的失败原因。
	Reason string `json:"reason"`
	// CreatedAt 是 Unix 秒时间戳。
	CreatedAt int64 `json:"created_at"`
}

// AIOpsPort 定义 AI 增强与运营增强所需的只读/写入能力，由 adapter 层实现。
type AIOpsPort interface {
	// GetAccountModel 读取账号级模型覆盖摘要。
	GetAccountModel(ctx context.Context, userID int64, cookieID string) (*AccountModelSummary, error)
	// SaveAccountModel 保存或清除账号级模型覆盖。
	SaveAccountModel(ctx context.Context, userID int64, cookieID, model, baseURL, protocol, apiKey string, clearKey bool) error
	// Usage 读取账号最近若干天的 AI 用量统计。
	Usage(ctx context.Context, userID int64, cookieID string, days int) ([]db.AIUsageDailyRow, error)
	// ListKnowledge 读取账号或商品绑定的结构化知识条目。
	ListKnowledge(ctx context.Context, userID int64, cookieID, itemID string) ([]db.AIItemKnowledgeRow, error)
	// SaveKnowledge 新增或更新一条结构化知识。
	SaveKnowledge(ctx context.Context, row db.AIItemKnowledgeRow) error
	// DeleteKnowledge 删除一条结构化知识。
	DeleteKnowledge(ctx context.Context, userID, id int64, cookieID string) error
	// DeliveryExceptions 返回当前用户的发货失败与待人工核对异常。
	DeliveryExceptions(ctx context.Context, userID int64) ([]DeliveryException, error)
	// DeliveryRetryCenter 返回发货失败重试中心的原因归类、统计与可操作记录。
	DeliveryRetryCenter(ctx context.Context, userID int64) (*automation.DeliveryRetryCenterView, error)
	// RetryDeliveryRun 让一条安全可重试的失败运行立即重试。
	RetryDeliveryRun(ctx context.Context, userID, runID int64) error
	// IgnoreDeliveryRun 人工忽略一条失败或待核对运行。
	IgnoreDeliveryRun(ctx context.Context, userID, runID int64) error
	// RetryAllDeliveryRuns 批量立即重试安全可重试的失败运行。
	RetryAllDeliveryRuns(ctx context.Context, userID int64) (int, int, error)
	// IgnoreAllDeterministicRuns 批量忽略确定性失败（风控/库存/规则）。
	IgnoreAllDeterministicRuns(ctx context.Context, userID int64) (int, int, error)
	// ListAIReplyAudits 查询 AI 回复审计记录。
	ListAIReplyAudits(ctx context.Context, userID int64, cookieID, status string, limit int) ([]db.AIReplyAuditRow, error)
	// CardStockThreshold 读取卡密组单独设置的低库存阈值，未设置返回 0。
	CardStockThreshold(ctx context.Context, userID, cardID int64) (int64, error)
	// SetCardStockThreshold 设置卡密组低库存阈值，0 表示回退全局阈值。
	SetCardStockThreshold(ctx context.Context, userID, cardID, threshold int64) error
	// ExportOrdersCSVFiltered 按订单筛选条件导出对账 CSV。
	ExportOrdersCSVFiltered(ctx context.Context, userID int64, filter db.OrderListFilter) ([]byte, error)
	// CheckStockAlerts 检查低库存并按账号渠道推送预警，返回本次推送条数。
	CheckStockAlerts(ctx context.Context, userID int64, threshold int64) (int, error)
	// RunOpsReminders 检查超时未确认收货与超时未付款订单并推送提醒，返回本次提醒条数。
	RunOpsReminders(ctx context.Context, userID int64, confirmDays, unpaidMinutes int) (int, error)
	// ExportOrdersCSV 导出账号订单对账 CSV。
	ExportOrdersCSV(ctx context.Context, userID int64, cookieID string) ([]byte, error)
	// ListPlugins 列出用户的全部预置与自定义 AI 插件。
	ListPlugins(ctx context.Context, userID int64) ([]db.AIPluginRow, error)
	// GetPlugin 按主键读取一条 AI 插件。
	GetPlugin(ctx context.Context, userID, id int64) (*db.AIPluginRow, error)
	// SavePlugin 新增或更新一条 AI 插件。
	SavePlugin(ctx context.Context, row *db.AIPluginRow, clearKey bool) error
	// SetPluginEnabled 切换 AI 插件启用状态。
	SetPluginEnabled(ctx context.Context, userID, id int64, enabled bool) error
	// DeletePlugin 删除用户的一条 AI 插件。
	DeletePlugin(ctx context.Context, userID, id int64) error
	// TestPlugin 试运行一条 AI 插件并返回 JSON 事实。
	TestPlugin(ctx context.Context, userID int64, row *db.AIPluginRow, args map[string]any) (string, error)
}
