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

// TestOmniAIAnswersAnyQuestionBeforeKeywords 验证全能 AI 优先于关键词回复，
// 任何领域的问题都直连用户大模型，并采用准确优先的提示词与低灵活度。
func TestOmniAIAnswersAnyQuestionBeforeKeywords(t *testing.T) {
	store, cleanup := newAIStore(t)
	defer cleanup()
	ctx := context.Background()
	_, err := store.DB.ExecContext(ctx,
		`INSERT INTO ai_reply_settings (cookie_id, ai_enabled, ai_mode, ai_omni_enabled, ai_temperature, shop_knowledge, max_discount_percent, max_discount_amount)
		 VALUES ('cid', 1, 'full_service', 1, 0.7, ?, 10, 100)`,
		"Q: 怎么发货？\nA: 固定标准答案不要覆盖模型",
	)
	if err != nil {
		t.Fatalf("写入 AI 配置失败: %v", err)
	}
	if _, err := store.DB.ExecContext(ctx,
		`INSERT INTO keywords (cookie_id, keyword, reply, type) VALUES ('cid', '在吗', '关键词固定回复', 'text')`); err != nil {
		t.Fatalf("写入关键词规则失败: %v", err)
	}
	store.Settings.Set(ctx, "ai_api_key", "sk-test")

	var mu sync.Mutex
	var prompts, questions []string
	var temperatures []float64
	reply := "17 × 23 = 391。需要我继续展开计算过程吗？"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
			Temperature *float64 `json:"temperature"`
		}
		if decodeErr := json.NewDecoder(r.Body).Decode(&body); decodeErr == nil {
			mu.Lock()
			for _, msg := range body.Messages {
				if msg.Role == "system" {
					prompts = append(prompts, msg.Content)
				}
				if msg.Role == "user" {
					questions = append(questions, msg.Content)
				}
			}
			if body.Temperature != nil {
				temperatures = append(temperatures, *body.Temperature)
			}
			mu.Unlock()
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": reply}}},
		})
	}))
	defer srv.Close()
	store.Settings.Set(ctx, "ai_api_url", srv.URL)

	ai := NewAIReplier("cid", store, nil)
	service := NewReplyService("cid", store, nil, nil, ai, nil)
	for _, question := range []string{"17乘以23等于多少", "在吗", "牛顿第一定律是什么"} {
		res := service.resolve(ctx, chatMsg(question, "item1", "chat1"))
		if res == nil || res.Source != "AI" || res.Text != reply {
			t.Fatalf("全能 AI 未接管问题 %q: res=%+v", question, res)
		}
	}

	mu.Lock()
	defer mu.Unlock()
	if len(prompts) != 3 || len(questions) != 3 {
		t.Fatalf("期望 3 次真实模型调用，实际 prompts=%d questions=%d", len(prompts), len(questions))
	}
	for _, prompt := range prompts {
		if !strings.Contains(prompt, "全能 AI 助手") || !strings.Contains(prompt, "准确性第一") || !strings.Contains(prompt, "不局限于商品或店铺") {
			t.Fatalf("全能提示词缺少全领域与准确作答要求: %q", prompt)
		}
		if strings.Contains(prompt, "不可覆盖的价格安全规则") || strings.Contains(prompt, "回答质量规则") {
			t.Fatalf("全能提示词不应带店铺客服强约束: %q", prompt)
		}
	}
	for _, temp := range temperatures {
		if temp > 0.4 {
			t.Fatalf("全能 AI 默认应低灵活度以提高准确度，实际 temperature=%v", temp)
		}
	}
}

// TestOmniPromptAccuracyAndOptionalContext 验证全能提示词注入实时时间且不把店铺资料当成唯一依据。
func TestOmniPromptAccuracyAndOptionalContext(t *testing.T) {
	now := time.Date(2026, 12, 30, 11, 30, 0, 0, time.UTC)
	cfg := &db.AIReplySettings{
		PersonaID: "warm_seller", CustomPrompts: "补充说明", ShopKnowledge: "Q: 发货时间？\nA: 当天发货",
	}
	prompt := buildOmniSystemPrompt(cfg, "测试商品", 99, "测试描述", "", "今天几号", now)
	for _, want := range []string{"当前时间", "全能 AI 助手", "准确性第一", "绝不编造", "可选店铺背景", "补充说明"} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("全能提示词缺少 %q: %s", want, prompt)
		}
	}
	if strings.Contains(prompt, "可信事实，优先据此回答") {
		t.Fatalf("全能提示词不得要求店铺知识优先覆盖准确事实: %s", prompt)
	}
}
