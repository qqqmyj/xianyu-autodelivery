package engine

import (
	"context"
	"encoding/json"
	"strings"

	"xianyu-go/internal/db"
	"xianyu-go/internal/llmclient"
)

// aiToolMaxRounds 限制单轮回复最多进行三轮工具调用，避免循环调用放大成本。
const aiToolMaxRounds = 3

// aiToolSpecs 返回向模型开放的只读事实工具与已启用插件工具。所有工具都不返回卡密正文、账号凭证或其他买家隐私。
func aiToolSpecs(plugins []db.AIPluginRow) []llmclient.ToolSpec {
	empty := map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}
	specs := []llmclient.ToolSpec{
		{
			Name:        "get_order_status",
			Description: "查询当前买家在本会话对应商品下的最近订单阶段与发货情况；用于回答「我的单子发了吗/付款了吗/什么时候发的」。仅返回当前买家可见的非敏感阶段事实。",
			Parameters:  empty,
		},
		{
			Name:        "get_item_stock",
			Description: "查询当前店铺可用的卡密库存数量与商品库存状态；用于回答「还有货吗/有库存吗」。只返回数量，不返回任何卡密内容。",
			Parameters:  empty,
		},
		{
			Name:        "get_item_price",
			Description: "查询当前会话关联商品的标题、标价和商品描述；用于回答商品资料与价格问题。",
			Parameters:  empty,
		},
	}
	return append(specs, aiPluginToolSpecs(plugins)...)
}

// executeAITool 执行一个只读事实工具或已启用插件并返回紧凑 JSON 字符串；未知工具返回明确提示。
func (a *AIReplierImpl) executeAITool(ctx context.Context, m ChatMessage, call llmclient.ToolCall, plugins []db.AIPluginRow) string {
	if a == nil || a.store == nil {
		return `{"error":"事实查询不可用"}`
	}
	if strings.HasPrefix(call.Name, "plugin_") {
		code := strings.TrimPrefix(call.Name, "plugin_")
		for _, plugin := range plugins {
			if plugin.Code == code {
				var args map[string]any
				if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
					args = map[string]any{}
				}
				return executeAIPluginTool(ctx, plugin, args)
			}
		}
		return `{"error":"插件不可用或未启用"}`
	}
	switch call.Name {
	case "get_order_status":
		if a.orders == nil {
			return `{"available":false,"reason":"订单事实查询不可用"}`
		}
		facts, err := a.orders.RecentStageFactsForBuyer(ctx, a.cookieID, m.ChatID, m.SenderUserID, m.ItemID, orderContextLimit)
		if err != nil {
			return `{"available":false,"reason":"订单状态暂时无法确认"}`
		}
		if len(facts) == 0 {
			return `{"available":true,"orders":[],"note":"未查到该买家在当前商品下的订单"}`
		}
		items := make([]map[string]any, 0, len(facts))
		for _, fact := range facts {
			items = append(items, map[string]any{
				"stage":          orderStageLabel(deriveOrderStage(fact)),
				"system_shipped": fact.SystemShipped,
				"paid_at":        fact.PaidAt,
				"shipped_at":     fact.ShippedAt,
				"completed_at":   fact.CompletedAt,
				"quantity":       fact.Quantity,
			})
		}
		return marshalAIToolFact(map[string]any{"available": true, "orders": items})
	case "get_item_stock":
		ownerID, err := a.store.Cookies.GetOwnerID(ctx, a.cookieID)
		if err != nil || a.store.Cards == nil {
			return `{"available":false,"reason":"库存查询不可用"}`
		}
		stock, err := a.store.Cards.AvailableDataStock(ctx, ownerID)
		if err != nil {
			return `{"available":false,"reason":"库存查询失败"}`
		}
		return marshalAIToolFact(map[string]any{
			"available":       true,
			"card_stock":      stock,
			"has_card_stock":  stock > 0,
			"item_stock_hint": "商品库存请以实际页面显示为准，卡密库存数量仅代表可发货条数",
		})
	case "get_item_price":
		title, price, desc := a.itemInfo(ctx, m.ItemID)
		return marshalAIToolFact(map[string]any{
			"available":    title != "商品信息获取失败" && title != "未知商品",
			"title":        title,
			"price_yuan":   price,
			"description":  desc,
		})
	default:
		return `{"error":"不支持的工具"}`
	}
}

// marshalAIToolFact 序列化工具事实，失败时返回安全兜底文本。
func marshalAIToolFact(value any) string {
	data, err := json.Marshal(value)
	if err != nil {
		return `{"error":"事实序列化失败"}`
	}
	return strings.TrimSpace(string(data))
}
