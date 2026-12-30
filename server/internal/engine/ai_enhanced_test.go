package engine

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"xianyu-go/internal/db"
)

// TestDeterministicQuickAnswer 验证日期/星期/时刻由系统时间确定性回答，商品相关问句不被误判。
func TestDeterministicQuickAnswer(t *testing.T) {
	// now 是固定北京时间 2026-12-30 星期三 09:52。
	now := time.Date(2026, 12, 30, 1, 52, 0, 0, time.UTC)
	if got := deterministicQuickAnswer("今天几号了？", now); !strings.Contains(got, "12 月 30 日") || !strings.Contains(got, "星期三") {
		t.Fatalf("日期快答异常: %q", got)
	}
	if got := deterministicQuickAnswer("今天星期几", now); !strings.Contains(got, "星期三") {
		t.Fatalf("星期快答异常: %q", got)
	}
	if got := deterministicQuickAnswer("现在几点了", now); !strings.Contains(got, "09:52") {
		t.Fatalf("时刻快答异常: %q", got)
	}
	if got := deterministicQuickAnswer("今天几点发货", now); got != "" {
		t.Fatalf("发货时间咨询不应走时间快答: %q", got)
	}
	if got := deterministicQuickAnswer("能便宜点吗", now); got != "" {
		t.Fatalf("砍价消息不应走时间快答: %q", got)
	}
}

// TestEnhancedPromptPersonaAndTime 验证角色卡、实时时间和店铺知识都进入提示词。
func TestEnhancedPromptPersonaAndTime(t *testing.T) {
	// now 是固定时间，便于断言。
	now := time.Date(2026, 12, 30, 1, 52, 0, 0, time.UTC)
	cfg := &db.AIReplySettings{
		PersonaID:     "cool_tech",
		ShopKnowledge: "Q: 怎么安装？\nA: 付款后自动发网盘链接和安装教程\nQ: 支持哪些系统\nA: 支持安卓 8.0 及以上",
		CustomPrompts: "现货当天可发",
	}
	prompt := buildEnhancedSystemPrompt(cfg, "测试服务", 9.89, "含安装指导", "", "怎么安装", 0, false, now)
	for _, want := range []string{"懂软件", "2026 年 12 月 30 日", "星期三", "怎么安装？", "付款后自动发网盘链接", "现货当天可发", "回答质量规则"} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("提示词缺少 %q: %q", want, prompt)
		}
	}
	if strings.Contains(prompt, "建议买家联系人工客服") {
		t.Fatalf("增强提示词不应泛化引导人工客服: %q", prompt)
	}
	// custom 角色卡应使用商家自定义设定。
	cfg.PersonaID = "custom"
	cfg.PersonaCustom = "你是幽默的软件卖家，爱用表情包"
	if !strings.Contains(buildEnhancedSystemPrompt(cfg, "测试服务", 9.89, "含安装指导", "", "你好", 0, false, now), "幽默的软件卖家") {
		t.Fatal("自定义角色卡未生效")
	}
}

// TestKnowledgeExactMatch 验证常见问答高置信命中时直接返回标准答案。
func TestKnowledgeExactMatch(t *testing.T) {
	knowledge := "付款后 24 小时内自动发货\nQ: 怎么发货？\nA: 付款后自动发网盘链接和安装教程\nQ: 支持苹果吗\nA: 仅支持安卓系统"
	_, exact := buildKnowledgeBlock(knowledge, "怎么发货？", true)
	if exact != "付款后自动发网盘链接和安装教程" {
		t.Fatalf("高置信问答未直接命中: %q", exact)
	}
	if _, exact := buildKnowledgeBlock(knowledge, "能便宜点吗", true); exact != "" {
		t.Fatalf("无关问题不应命中标准答案: %q", exact)
	}
	if _, exact := buildKnowledgeBlock(knowledge, "怎么发货？", false); exact != "" {
		t.Fatal("砍价/非允许精确匹配的场景不得直接返回答案")
	}
}

// TestLazyDeflectionFallback 验证推诿式回复被有帮助的事实替代，人工诉求允许引导人工。
func TestLazyDeflectionFallback(t *testing.T) {
	if !shouldReplaceLazyReply("商品介绍一下", "我这边资料有限，建议您联系人工客服确认哦～") {
		t.Fatal("应识别推诿话术")
	}
	if shouldReplaceLazyReply("我要申请退款", "建议联系人工客服确认退款") {
		t.Fatal("真实人工诉求不应被替换")
	}
	got := helpfulFallbackReply("中兴U60Pro高级后台安装", 9.89, "", "商品介绍一下")
	if !strings.Contains(got, "中兴U60Pro高级后台安装") || !strings.Contains(got, "9.89") {
		t.Fatalf("兜底回复未使用商品事实: %q", got)
	}
}

// TestPreviewReplyUsesQuickAnswer 验证设置页试问可直接展示准确日期且不写入对话历史。
func TestPreviewReplyUsesQuickAnswer(t *testing.T) {
	store, cleanup := newAIStore(t)
	defer cleanup()
	ctx := context.Background()
	store.DB.ExecContext(ctx, `INSERT INTO ai_reply_settings (cookie_id, ai_enabled, custom_prompts) VALUES ('cid', 1, '')`)
	store.Settings.Set(ctx, "ai_api_key", "sk-test")
	store.Settings.Set(ctx, "ai_api_url", "http://127.0.0.1:1")
	result, err := PreviewReply(ctx, store, "cid", "今天几号了？", nil)
	if err != nil || result == nil || !strings.Contains(result.Text, "星期") {
		t.Fatalf("试问快答异常: result=%+v err=%v", result, err)
	}
	if result.Persist != nil {
		t.Fatal("试问不得写入对话历史")
	}
}

// TestDirectModelFullServiceBypassesLocalTemplates 验证全场景客服把输出完全交给用户大模型，
// 不被本地标准答案、日期快答、推诿替换或本地价格/承诺模板改写。
func TestDirectModelFullServiceBypassesLocalTemplates(t *testing.T) {
	store, cleanup := newAIStore(t)
	defer cleanup()
	ctx := context.Background()
	_, err := store.DB.ExecContext(ctx,
		`INSERT INTO ai_reply_settings (cookie_id, ai_enabled, ai_mode, shop_knowledge, auto_adjust_price_enabled, max_discount_percent, max_discount_amount) VALUES ('cid', 1, 'full_service', ?, 0, 10, 100)`,
		"Q: 怎么发货？\nA: 固定标准答案不要覆盖模型",
	)
	if err != nil {
		t.Fatalf("写入 AI 配置失败: %v", err)
	}
	store.Settings.Set(ctx, "ai_api_key", "sk-test")

	var mu sync.Mutex
	var prompts []string
	reply := "模型自由回答：今天想聊点什么都可以直接问我～"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		if decodeErr := json.NewDecoder(r.Body).Decode(&body); decodeErr == nil {
			for _, msg := range body.Messages {
				if msg.Role == "system" {
					mu.Lock()
					prompts = append(prompts, msg.Content)
					mu.Unlock()
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": reply}}},
		})
	}))
	defer srv.Close()
	store.Settings.Set(ctx, "ai_api_url", srv.URL)

	a := NewAIReplier("cid", store, nil)
	for _, question := range []string{"怎么发货？", "今天几号了？"} {
		res, callErr := a.Reply(ctx, chatMsg(question, "item1", "chat1"))
		if callErr != nil || res == nil || res.Text != reply {
			t.Fatalf("问题 %q 未直连模型输出: res=%+v err=%v", question, res, callErr)
		}
	}
	// 模型即使输出推诿措辞也应原样保留，不被本地模板覆盖。
	reply = "我这边资料有限，建议联系人工客服确认哦～"
	res, err := a.Reply(ctx, chatMsg("能便宜点吗", "item1", "chat1"))
	if err != nil || res == nil || res.Text != reply {
		t.Fatalf("直连模式不应替换模型输出: res=%+v err=%v", res, err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(prompts) != 3 {
		t.Fatalf("期望 3 次真实模型调用，实际 %d 次", len(prompts))
	}
	for _, prompt := range prompts {
		if !strings.Contains(prompt, "不限制回答范围") || !strings.Contains(prompt, "回答质量规则") {
			t.Fatalf("直连提示词缺少自由对话规则: %q", prompt)
		}
		if strings.Contains(prompt, "不可覆盖的价格安全规则") || strings.Contains(prompt, "本轮高置信标准答案") {
			t.Fatalf("直连提示词不应包含本地强约束: %q", prompt)
		}
	}
}
