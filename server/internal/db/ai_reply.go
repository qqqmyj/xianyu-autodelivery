package db

import (
	"context"
	"database/sql"
	"errors"
)

// ErrAIBargainQuoteAlreadyClaimed 表示同一订单已绑定过 AI 报价，重复事件不得再次执行外部改价。
var ErrAIBargainQuoteAlreadyClaimed = errors.New("AI 议价报价已被该订单领取")

// AIConversationMessage 是一个账号会话中的 AI 对话消息。
type AIConversationMessage struct {
	Role         string
	Content      string
	Intent       string
	BargainCount int
}

// AIReplySettings 对应 ai_reply_settings 表。
type AIReplySettings struct {
	CookieID               string `json:"cookie_id"`
	AIEnabled              bool   `json:"ai_enabled"`
	AutoAdjustPriceEnabled bool   `json:"auto_adjust_price_enabled"`
	ModelName              string `json:"model_name"`
	APIKey                 string `json:"api_key"`
	BaseURL                string `json:"base_url"`
	MaxDiscountPercent     int    `json:"max_discount_percent"`
	MaxDiscountAmount      int    `json:"max_discount_amount"`
	MaxBargainRounds       int    `json:"max_bargain_rounds"`
	CustomPrompts          string `json:"custom_prompts"`
	AIMode                 string `json:"ai_mode"`
	// OrderContextEnabled 表示是否把买家在当前商品下的本地订单阶段作为事实注入 AI 提示词；默认关闭。
	OrderContextEnabled bool `json:"order_context_enabled"`
	// PersonaID 是账号绑定的 AI 角色卡标识（内置预设或 custom）。
	PersonaID string `json:"persona_id"`
	// PersonaCustom 是自定义角色卡设定，支持多行文本描述身份、语气、口头禅与禁忌。
	PersonaCustom string `json:"persona_custom"`
	// ShopKnowledge 是商家知识库与常见问答，供 AI 依据真实资料回答买家。
	ShopKnowledge string `json:"shop_knowledge"`
	// AITemperature 是模型采样温度，0.1~1.2 之间，越高越自然灵活。
	AITemperature float64 `json:"ai_temperature"`
	// ChatContextLimit 是送入模型的本会话最近消息条数。
	ChatContextLimit int `json:"chat_context_limit"`
	// AIOmniEnabled 表示启用全能 AI：所有买家消息优先直连用户大模型，不受关键词、店铺模板或商品资料限制。
	AIOmniEnabled bool `json:"ai_omni_enabled"`
	// AIToolsEnabled 表示允许 AI 通过只读工具查询订单、库存、发货与价格事实。
	AIToolsEnabled bool `json:"ai_tools_enabled"`
	// AIDailyBudget 是账号单日允许的 AI 调用次数上限，0 表示不限制。
	AIDailyBudget int `json:"ai_daily_budget"`
	// AIStreamEnabled 表示启用流式输出以降低买家等待感。
	AIStreamEnabled bool `json:"ai_stream_enabled"`
	// AIProtocol 是账号级模型协议覆盖（openai 或 anthropic），空表示沿用全局设置。
	AIProtocol string `json:"ai_protocol"`
}

// NormalizeAITemperature 将非法温度收敛到默认值 0.7。
func NormalizeAITemperature(value float64) float64 {
	if value < 0.1 || value > 1.2 {
		return 0.7
	}
	return value
}

// NormalizeChatContextLimit 将上下文消息条数限制在 4~30，默认 16。
func NormalizeChatContextLimit(value int) int {
	if value < 4 || value > 30 {
		return 16
	}
	return value
}

// AIBargainQuote 保存一条已经成功发送给买家的、可用于订单改价的 AI 报价。
type AIBargainQuote struct {
	// ID 是报价持久化主键。
	ID int64
	// CookieID 是卖家账号标识。
	CookieID string
	// ChatID 是产生报价的会话标识。
	ChatID string
	// BuyerID 是收到报价的买家标识。
	BuyerID string
	// ItemID 是报价对应的商品标识。
	ItemID string
	// PriceCents 是以分为单位的单件成交报价；订单执行方负责按购买数量折算总价。
	PriceCents int64
	// OrderID 是领取该报价的订单标识；待领取时为空。
	OrderID string
}

// AIReply 操作。
type AIReply struct {
	DB      *sql.DB
	Dialect Dialect
	codec   *secretCodec
}

// IsEnabled 只读取账号 AI 议价开关，不解密模型密钥或其他敏感字段。
func (a *AIReply) IsEnabled(ctx context.Context, cookieID string) (bool, error) {
	// enabled 是数据库保存的 AI 议价开关整数值。
	var enabled int
	// err 是开关查询错误；没有配置时按关闭处理。
	err := a.DB.QueryRowContext(ctx, `SELECT ai_enabled FROM ai_reply_settings WHERE cookie_id=?`, cookieID).Scan(&enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return enabled != 0, err
}

// PricingMode 只读取 AI 议价及其真实改价开关，供订单事件选择互斥执行路径。
func (a *AIReply) PricingMode(ctx context.Context, cookieID string) (bool, bool, error) {
	// aiEnabled、autoAdjustEnabled 分别是 AI 议价和真实自动改价开关的数据库整数值。
	var aiEnabled, autoAdjustEnabled int
	// err 是开关查询错误；没有账号级 AI 配置时两个开关均按关闭处理。
	err := a.DB.QueryRowContext(ctx, `SELECT ai_enabled,auto_adjust_price_enabled FROM ai_reply_settings WHERE cookie_id=?`, cookieID).Scan(&aiEnabled, &autoAdjustEnabled)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	return aiEnabled != 0, autoAdjustEnabled != 0, err
}

// Get 取某账号 AI 回复配置。
func (a *AIReply) Get(ctx context.Context, cookieID string) (*AIReplySettings, error) {
	// s 用于本次流程后续判断的s
	var s AIReplySettings
	// enabled 用于本次流程后续判断的启用状态
	var enabled int
	// autoAdjustEnabled 表示 AI 报价是否允许在订单创建后触发真实改价。
	var autoAdjustEnabled int
	// orderContextEnabled 是“向 AI 提供订单阶段”开关的数据库整数值，非零表示开启。
	var orderContextEnabled int
	// omniEnabled 是全能 AI 开关的数据库整数值，非零表示开启。
	var omniEnabled int
	// toolsEnabled、streamEnabled 是只读工具调用与流式输出的数据库整数值。
	var toolsEnabled, streamEnabled int
	// apiKey、customPrompts 用于本次流程后续判断的apiKey、customPrompts
	var apiKey, customPrompts sql.NullString
	// personaCustom、shopKnowledge 是自定义角色卡与商家知识库的数据库可空文本。
	var personaID, personaCustom, shopKnowledge, aiProtocol sql.NullString
	// err 用于本次流程后续判断的err
	err := a.DB.QueryRowContext(ctx,
		`SELECT cookie_id, ai_enabled, auto_adjust_price_enabled, COALESCE(model_name, ''), COALESCE(api_key, ''), COALESCE(base_url, ''),
		        max_discount_percent, max_discount_amount, max_bargain_rounds, custom_prompts, COALESCE(ai_mode, 'bargain_only'),
		        COALESCE(order_context_enabled, 0), COALESCE(persona_id, 'warm_seller'),
		        COALESCE(persona_custom, ''), COALESCE(shop_knowledge, ''),
		        COALESCE(ai_temperature, 0.7), COALESCE(chat_context_limit, 16),
		        COALESCE(ai_omni_enabled, 0), COALESCE(ai_tools_enabled, 1), COALESCE(ai_daily_budget, 0),
		        COALESCE(ai_stream_enabled, 0), COALESCE(ai_protocol, '')
		 FROM ai_reply_settings WHERE cookie_id=?`, cookieID).Scan(
		&s.CookieID, &enabled, &autoAdjustEnabled, &s.ModelName, &apiKey, &s.BaseURL,
		&s.MaxDiscountPercent, &s.MaxDiscountAmount, &s.MaxBargainRounds, &customPrompts, &s.AIMode, &orderContextEnabled,
		&personaID, &personaCustom, &shopKnowledge, &s.AITemperature, &s.ChatContextLimit, &omniEnabled,
		&toolsEnabled, &s.AIDailyBudget, &streamEnabled, &aiProtocol)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	s.AIEnabled = enabled != 0
	s.AutoAdjustPriceEnabled = autoAdjustEnabled != 0
	s.OrderContextEnabled = orderContextEnabled != 0
	s.AIOmniEnabled = omniEnabled != 0
	s.AIToolsEnabled = toolsEnabled != 0
	s.AIStreamEnabled = streamEnabled != 0
	s.AIProtocol = aiProtocol.String
	s.APIKey, err = a.codec.decrypt("ai-api-key", cookieID, apiKey.String)
	if err != nil {
		return nil, err
	}
	s.CustomPrompts = customPrompts.String
	s.PersonaID = personaID.String
	s.PersonaCustom = personaCustom.String
	s.ShopKnowledge = shopKnowledge.String
	s.AITemperature = NormalizeAITemperature(s.AITemperature)
	s.ChatContextLimit = NormalizeChatContextLimit(s.ChatContextLimit)
	if s.PersonaID == "" {
		s.PersonaID = "warm_seller"
	}
	if s.ModelName == "" {
		s.ModelName = "qwen-plus"
	}
	if s.BaseURL == "" {
		s.BaseURL = "https://dashscope.aliyuncs.com/compatible-mode/v1"
	}
	if s.AIMode == "" {
		s.AIMode = "bargain_only"
	}
	return &s, nil
}

// ListForUser 查询用户账号的 AI 回复配置，不读取或返回 API 密钥。
func (a *AIReply) ListForUser(ctx context.Context, userID int64) ([]AIReplySettings, error) {
	// rows、err 用于本次流程后续判断的rows、err
	rows, err := a.DB.QueryContext(ctx, `
		SELECT a.cookie_id, a.ai_enabled, a.auto_adjust_price_enabled, a.max_discount_percent, a.max_discount_amount,
		       a.max_bargain_rounds, COALESCE(a.custom_prompts, ''), COALESCE(a.ai_mode, 'bargain_only'),
		       COALESCE(a.order_context_enabled, 0), COALESCE(a.persona_id, 'warm_seller'),
		       COALESCE(a.persona_custom, ''), COALESCE(a.shop_knowledge, ''),
		       COALESCE(a.ai_temperature, 0.7), COALESCE(a.chat_context_limit, 16),
		       COALESCE(a.ai_omni_enabled, 0), COALESCE(a.ai_tools_enabled, 1), COALESCE(a.ai_daily_budget, 0),
		       COALESCE(a.ai_stream_enabled, 0), COALESCE(a.ai_protocol, '')
		  FROM ai_reply_settings a JOIN cookies c ON c.id=a.cookie_id WHERE c.user_id=?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// out 用于本次流程后续判断的out
	var out []AIReplySettings
	for rows.Next() {
		// item 用于本次流程后续判断的商品
		var item AIReplySettings
		// enabled、autoAdjustEnabled、orderContextEnabled、omniEnabled 是 AI 回复、真实改价、订单阶段注入和全能 AI 四个开关的数据库整数值。
		var enabled, autoAdjustEnabled, orderContextEnabled, omniEnabled, toolsEnabled, streamEnabled int
		var aiProtocol sql.NullString
		if // err 用于本次流程后续判断的err
		err := rows.Scan(&item.CookieID, &enabled, &autoAdjustEnabled, &item.MaxDiscountPercent, &item.MaxDiscountAmount, &item.MaxBargainRounds, &item.CustomPrompts, &item.AIMode, &orderContextEnabled,
			&item.PersonaID, &item.PersonaCustom, &item.ShopKnowledge, &item.AITemperature, &item.ChatContextLimit, &omniEnabled,
			&toolsEnabled, &item.AIDailyBudget, &streamEnabled, &aiProtocol); err != nil {
			return nil, err
		}
		item.AIEnabled = enabled != 0
		item.AutoAdjustPriceEnabled = autoAdjustEnabled != 0
		item.OrderContextEnabled = orderContextEnabled != 0
		item.AIOmniEnabled = omniEnabled != 0
		item.AIToolsEnabled = toolsEnabled != 0
		item.AIStreamEnabled = streamEnabled != 0
		item.AIProtocol = aiProtocol.String
		item.AITemperature = NormalizeAITemperature(item.AITemperature)
		item.ChatContextLimit = NormalizeChatContextLimit(item.ChatContextLimit)
		if item.PersonaID == "" {
			item.PersonaID = "warm_seller"
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// UpsertSettings 保存指定账号的 AI 回复开关、砍价约束和订单阶段注入开关。
func (a *AIReply) UpsertSettings(ctx context.Context, cookieID string, settings AIReplySettings) error {
	// err 用于本次流程后续判断的err
	_, err := a.DB.ExecContext(ctx,
		`INSERT INTO ai_reply_settings
		 (cookie_id, ai_enabled, auto_adjust_price_enabled, max_discount_percent, max_discount_amount,
		  max_bargain_rounds, custom_prompts, ai_mode, order_context_enabled, persona_id, persona_custom,
		  shop_knowledge, ai_temperature, chat_context_limit, ai_omni_enabled, ai_tools_enabled,
		  ai_daily_budget, ai_stream_enabled, ai_protocol, updated_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`+dialectUpsert(a.Dialect, []string{"cookie_id"}, map[string]string{
			"ai_enabled":                "EXCLUDED.ai_enabled",
			"auto_adjust_price_enabled": "EXCLUDED.auto_adjust_price_enabled",
			"max_discount_percent":      "EXCLUDED.max_discount_percent",
			"max_discount_amount":       "EXCLUDED.max_discount_amount",
			"max_bargain_rounds":        "EXCLUDED.max_bargain_rounds",
			"custom_prompts":            "EXCLUDED.custom_prompts",
			"ai_mode":                   "EXCLUDED.ai_mode",
			"order_context_enabled":     "EXCLUDED.order_context_enabled",
			"persona_id":                "EXCLUDED.persona_id",
			"persona_custom":            "EXCLUDED.persona_custom",
			"shop_knowledge":            "EXCLUDED.shop_knowledge",
			"ai_temperature":            "EXCLUDED.ai_temperature",
			"chat_context_limit":        "EXCLUDED.chat_context_limit",
			"ai_omni_enabled":           "EXCLUDED.ai_omni_enabled",
			"ai_tools_enabled":          "EXCLUDED.ai_tools_enabled",
			"ai_daily_budget":           "EXCLUDED.ai_daily_budget",
			"ai_stream_enabled":         "EXCLUDED.ai_stream_enabled",
			"ai_protocol":               "EXCLUDED.ai_protocol",
			"updated_at":                "CURRENT_TIMESTAMP",
		}), cookieID, boolToInt(settings.AIEnabled), boolToInt(settings.AutoAdjustPriceEnabled), settings.MaxDiscountPercent,
		settings.MaxDiscountAmount, settings.MaxBargainRounds, nullableAIString(settings.CustomPrompts), settings.AIMode,
		boolToInt(settings.OrderContextEnabled), settings.PersonaID, settings.PersonaCustom,
		settings.ShopKnowledge, NormalizeAITemperature(settings.AITemperature),
		NormalizeChatContextLimit(settings.ChatContextLimit), boolToInt(settings.AIOmniEnabled),
		boolToInt(settings.AIToolsEnabled), settings.AIDailyBudget,
		boolToInt(settings.AIStreamEnabled), settings.AIProtocol)
	return err
}

// SaveAccountModelOverride 保存单个账号的模型覆盖（模型名、端点、协议与加密密钥）。
// 空字符串表示清除对应覆盖并回退到全局模型配置；clearKey 为 true 时清空密钥。
func (a *AIReply) SaveAccountModelOverride(ctx context.Context, cookieID, modelName, baseURL, protocol, apiKey string, clearKey bool) error {
	encryptedKey := ""
	if apiKey != "" {
		var err error
		encryptedKey, err = a.codec.encrypt("ai-api-key", cookieID, apiKey)
		if err != nil {
			return err
		}
	}
	keyAssignment := "EXCLUDED.api_key"
	if clearKey {
		keyAssignment = "''"
	}
	_, err := a.DB.ExecContext(ctx,
		`INSERT INTO ai_reply_settings (cookie_id, model_name, base_url, ai_protocol, api_key, updated_at)
		 VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)`+dialectUpsert(a.Dialect, []string{"cookie_id"}, map[string]string{
			"model_name":  "EXCLUDED.model_name",
			"base_url":    "EXCLUDED.base_url",
			"ai_protocol": "EXCLUDED.ai_protocol",
			"api_key":     keyAssignment,
			"updated_at":  "CURRENT_TIMESTAMP",
		}), cookieID, modelName, baseURL, protocol, encryptedKey)
	return err
}

// RecentImageURLs 返回同一会话最近 limit 张买家图片的公网地址，按时间从旧到新排列。
// 仅读取已落库的图片消息正文，不触碰任何凭证字段。
func (a *AIReply) RecentImageURLs(ctx context.Context, cookieID, chatID string, limit int) ([]string, error) {
	if limit <= 0 || limit > 6 {
		limit = 2
	}
	rows, err := a.DB.QueryContext(ctx,
		`SELECT content FROM chat_messages
		 WHERE cookie_id=? AND chat_id=? AND direction='incoming' AND message_type='image' AND TRIM(COALESCE(content,''))<>''
		 ORDER BY sent_at DESC,id DESC LIMIT ?`, cookieID, chatID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var reversed []string
	for rows.Next() {
		var url string
		if err := rows.Scan(&url); err != nil {
			return nil, err
		}
		reversed = append(reversed, url)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]string, len(reversed))
	for i := range reversed {
		out[len(reversed)-1-i] = reversed[i]
	}
	return out, nil
}

// ReplacePendingQuote 使同一买家和商品的旧报价失效，并保存最新的可执行报价。
func (a *AIReply) ReplacePendingQuote(ctx context.Context, quote AIBargainQuote, expiresAt int64) error {
	// tx 保证旧报价失效与新报价写入不会留下并行的有效报价；err 是事务创建错误。
	tx, err := a.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `UPDATE ai_bargain_quotes
		SET status='superseded',updated_at=CURRENT_TIMESTAMP
		WHERE cookie_id=? AND buyer_id=? AND item_id=? AND status='pending'`, quote.CookieID, quote.BuyerID, quote.ItemID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO ai_bargain_quotes
		(cookie_id,chat_id,buyer_id,item_id,price_cents,status,expires_at,error_message)
		VALUES (?,?,?,?,?,'pending',?,'')`, quote.CookieID, quote.ChatID, quote.BuyerID, quote.ItemID, quote.PriceCents, expiresAt); err != nil {
		return err
	}
	return tx.Commit()
}

// ClaimPendingQuote 按订单事实原子领取最新有效报价；重复订单事件不会领取第二条报价。
func (a *AIReply) ClaimPendingQuote(ctx context.Context, cookieID, chatID, buyerID, itemID, orderID string, now int64) (*AIBargainQuote, error) {
	// tx 串联订单防重检查、报价选择和领取状态更新；err 是事务创建错误。
	tx, err := a.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// existingCount 是已经绑定到当前订单的报价数量，非零表示重复事件。
	var existingCount int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM ai_bargain_quotes WHERE cookie_id=? AND order_id=?`, cookieID, orderID).Scan(&existingCount); err != nil {
		return nil, err
	}
	if existingCount > 0 {
		return nil, ErrAIBargainQuoteAlreadyClaimed
	}
	if _, err = tx.ExecContext(ctx, `UPDATE ai_bargain_quotes SET status='expired',updated_at=CURRENT_TIMESTAMP
		WHERE cookie_id=? AND status='pending' AND expires_at<?`, cookieID, now); err != nil {
		return nil, err
	}
	// quote 保存与账号、买家、商品和会话完全匹配的最新报价。
	quote := AIBargainQuote{CookieID: cookieID, ChatID: chatID, BuyerID: buyerID, ItemID: itemID, OrderID: orderID}
	if err = tx.QueryRowContext(ctx, `SELECT id,price_cents FROM ai_bargain_quotes
		WHERE cookie_id=? AND chat_id=? AND buyer_id=? AND item_id=? AND status='pending' AND expires_at>=?
		ORDER BY id DESC LIMIT 1`, cookieID, chatID, buyerID, itemID, now).Scan(&quote.ID, &quote.PriceCents); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	// result 是带状态前置条件的领取结果，避免同一报价被并发订单重复消费。
	result, err := tx.ExecContext(ctx, `UPDATE ai_bargain_quotes
		SET status='processing',order_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'`, orderID, quote.ID)
	if err != nil {
		return nil, err
	}
	// affected 是成功领取的报价行数；零表示另一个执行者已经抢先领取。
	affected, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if affected != 1 {
		return nil, nil
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return &quote, nil
}

// FinishQuote 保存 AI 报价改价的确定终态或人工核对状态。
func (a *AIReply) FinishQuote(ctx context.Context, quoteID int64, status, errorMessage string) error {
	// result 是仅允许 processing 状态收口的更新结果；err 是数据库更新错误。
	result, err := a.DB.ExecContext(ctx, `UPDATE ai_bargain_quotes
		SET status=?,error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='processing'`, status, errorMessage, quoteID)
	if err != nil {
		return err
	}
	// affected 是成功收口的报价行数，非一表示执行状态已被意外修改。
	affected, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if affected != 1 {
		return ErrNotFound
	}
	return nil
}

// nullableAIString 将空的自定义提示词转换为数据库 NULL。
func nullableAIString(value string) any {
	if value == "" {
		return nil
	}
	return value
}

// ChatTranscript 读取会话最近的真实聊天文本，按时间正序返回。
// AI 直接依据聊天信息回答买家时，使用本地落库的收发消息（含人工回复）作为上下文，
// 不再要求消息关联商品 ID；outgoing 记为 assistant，incoming 记为 user。
func (a *AIReply) ChatTranscript(ctx context.Context, cookieID, chatID string, limit int) ([]AIConversationMessage, error) {
	if limit <= 0 || limit > 30 {
		limit = 12
	}
	// rows、err 用于本次流程后续判断的rows、err
	rows, err := a.DB.QueryContext(ctx, `
		SELECT CASE WHEN direction='outgoing' THEN 'assistant' ELSE 'user' END, content
		  FROM chat_messages
		 WHERE cookie_id=? AND chat_id=? AND message_type='text' AND TRIM(content)<>''
		 ORDER BY sent_at DESC,id DESC LIMIT ?`, cookieID, chatID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// reversed 用于本次流程后续判断的reversed
	var reversed []AIConversationMessage
	for rows.Next() {
		// message 用于本次流程后续判断的消息
		var message AIConversationMessage
		// err 用于本次流程后续判断的err
		if err := rows.Scan(&message.Role, &message.Content); err != nil {
			return nil, err
		}
		reversed = append(reversed, message)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// result 用于本次流程后续判断的结果
	result := make([]AIConversationMessage, len(reversed))
	for i := range reversed {
		result[len(reversed)-1-i] = reversed[i]
	}
	return result, nil
}

// ConversationHistory 返回最近的会话消息，结果按时间正序排列。
func (a *AIReply) ConversationHistory(ctx context.Context, cookieID, chatID, itemID string, limit int) ([]AIConversationMessage, error) {
	if limit <= 0 || limit > 20 {
		limit = 10
	}
	// rows、err 用于本次流程后续判断的rows、err
	rows, err := a.DB.QueryContext(ctx, `
		SELECT role, content, COALESCE(intent,''), COALESCE(bargain_count,0)
		  FROM ai_conversations
		 WHERE cookie_id=? AND chat_id=? AND item_id=?
		 ORDER BY id DESC LIMIT ?`, cookieID, chatID, itemID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	// reversed 用于本次流程后续判断的reversed
	var reversed []AIConversationMessage
	for rows.Next() {
		// message 用于本次流程后续判断的消息
		var message AIConversationMessage
		if // err 用于本次流程后续判断的err
		err := rows.Scan(&message.Role, &message.Content, &message.Intent, &message.BargainCount); err != nil {
			return nil, err
		}
		reversed = append(reversed, message)
	}
	if // err 用于本次流程后续判断的err
	err := rows.Err(); err != nil {
		return nil, err
	}
	// result 用于本次流程后续判断的结果
	result := make([]AIConversationMessage, len(reversed))
	// i 表示当前遍历过程中的i
	for i := range reversed {
		result[len(reversed)-1-i] = reversed[i]
	}
	return result, nil
}

// CurrentBargainCount 返回会话目前的砍价轮次。
func (a *AIReply) CurrentBargainCount(ctx context.Context, cookieID, chatID, itemID string) (int, error) {
	// count 用于本次流程后续判断的数量
	var count int
	// err 用于本次流程后续判断的err
	err := a.DB.QueryRowContext(ctx, `
		SELECT COALESCE(MAX(bargain_count),0) FROM ai_conversations
		 WHERE cookie_id=? AND chat_id=? AND item_id=?`, cookieID, chatID, itemID).Scan(&count)
	return count, err
}

// AddConversation 追加一条会话消息。
func (a *AIReply) AddConversation(ctx context.Context, cookieID, chatID, userID, itemID string, message AIConversationMessage) error {
	// err 用于本次流程后续判断的err
	_, err := a.DB.ExecContext(ctx, `
		INSERT INTO ai_conversations (cookie_id,chat_id,user_id,item_id,role,content,intent,bargain_count)
		VALUES (?,?,?,?,?,?,?,?)`, cookieID, chatID, userID, itemID, message.Role, message.Content, message.Intent, message.BargainCount)
	return err
}

// AddConversationExchange 原子保存一轮用户消息与 AI 回复，避免上游调用失败时
// 留下半轮历史并错误消耗砍价轮次。
// AddConversationExchange 新增ConversationExchange。
func (a *AIReply) AddConversationExchange(ctx context.Context, cookieID, chatID, userID, itemID string, userMessage, assistantMessage AIConversationMessage) error {
	// tx、err 用于本次流程后续判断的tx、err
	tx, err := a.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// query 用于本次流程后续判断的查询
	query := `INSERT INTO ai_conversations
		(cookie_id,chat_id,user_id,item_id,role,content,intent,bargain_count)
		VALUES (?,?,?,?,?,?,?,?)`
	// message 表示当前遍历过程中的消息
	for _, message := range []AIConversationMessage{userMessage, assistantMessage} {
		if // err 用于本次流程后续判断的err
		_, err := tx.ExecContext(ctx, query, cookieID, chatID, userID, itemID, message.Role, message.Content, message.Intent, message.BargainCount); err != nil {
			return err
		}
	}
	return tx.Commit()
}
