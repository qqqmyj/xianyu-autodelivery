package engine

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"xianyu-go/internal/db"
	"xianyu-go/internal/llmclient"
)

// aiEndpointTimeout 是单次模型调用的超时；主备端点共享本轮总超时。
const aiEndpointTimeout = 30 * time.Second

// aiModelSettings 描述一条模型端点配置（主端点或备用端点）。
type aiModelSettings struct {
	Protocol string
	BaseURL  string
	APIKey   string
	Model    string
}

// buildMainModelSettings 构造主模型端点：账号级覆盖优先，未覆盖时回退全局设置。
func (a *AIReplierImpl) buildMainModelSettings(ctx context.Context, cfg *db.AIReplySettings) (*aiModelSettings, error) {
	global, err := a.globalAIConfig(ctx)
	if err != nil {
		return nil, fmt.Errorf("读取全局 AI 配置失败: %w", err)
	}
	out := &aiModelSettings{
		Protocol: global.Protocol,
		BaseURL:  global.BaseURL,
		APIKey:   global.APIKey,
		Model:    global.Model,
	}
	// 账号级覆盖仅在显式保存过协议（ai_protocol 非空）时启用；
	// 历史数据的 base_url 列带有默认地址，不能误把默认值当成账号覆盖而盖掉全局配置。
	if cfg != nil && strings.TrimSpace(cfg.AIProtocol) != "" {
		protocol, protoErr := llmclient.NormalizeProtocol(cfg.AIProtocol)
		if protoErr == nil {
			out.Protocol = protocol
		}
		if strings.TrimSpace(cfg.BaseURL) != "" {
			out.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
		}
		if strings.TrimSpace(cfg.ModelName) != "" {
			out.Model = strings.TrimSpace(cfg.ModelName)
		}
		if strings.TrimSpace(cfg.APIKey) != "" {
			out.APIKey = strings.TrimSpace(cfg.APIKey)
		}
	}
	return out, nil
}

// buildFallbackModelSettings 读取全局备用模型端点；未配置密钥时返回 nil，不启用故障转移。
func (a *AIReplierImpl) buildFallbackModelSettings(ctx context.Context) *aiModelSettings {
	baseURL := strings.TrimRight(strings.TrimSpace(a.settingString(ctx, "ai_fallback_base_url")), "/")
	apiKey := strings.TrimSpace(a.secretString(ctx, "ai_fallback_api_key"))
	model := strings.TrimSpace(a.settingString(ctx, "ai_fallback_model"))
	if apiKey == "" {
		return nil
	}
	protocol, err := llmclient.NormalizeProtocol(a.settingString(ctx, "ai_fallback_protocol"))
	if err != nil {
		protocol = llmclient.ProtocolOpenAI
	}
	if protocol == llmclient.ProtocolAnthropic {
		if baseURL == "" {
			baseURL = defaultAnthropicBaseURL
		}
		if model == "" {
			model = llmclient.DefaultAnthropicModel
		}
	} else {
		if baseURL == "" {
			baseURL = defaultAIBaseURL
		}
		if model == "" {
			model = defaultAIModel
		}
	}
	return &aiModelSettings{Protocol: protocol, BaseURL: baseURL, APIKey: apiKey, Model: model}
}

// settingString 安全读取一个普通系统设置，读取失败按空串处理。
func (a *AIReplierImpl) settingString(ctx context.Context, key string) string {
	if a == nil || a.store == nil || a.store.Settings == nil {
		return ""
	}
	value, err := a.store.Settings.Get(ctx, key)
	if err != nil {
		return ""
	}
	return value
}

// secretString 按账号所有者读取敏感系统设置并记录访问审计；失败返回空串。
func (a *AIReplierImpl) secretString(ctx context.Context, key string) string {
	if a == nil || a.store == nil || a.cookieID == "" || !db.IsSensitiveSettingKey(key) {
		return ""
	}
	value, err := a.store.ReadSensitiveSettingForAccount(ctx, a.cookieID, key, "settings.use", "ai_reply")
	if err != nil {
		return ""
	}
	return value
}

// modelEndpoints 构造有序端点列表：主端点在前，已配置的备用端点在后。
func (a *AIReplierImpl) modelEndpoints(ctx context.Context, cfg *db.AIReplySettings) ([]llmclient.Endpoint, error) {
	main, err := a.buildMainModelSettings(ctx, cfg)
	if err != nil {
		return nil, err
	}
	out := make([]llmclient.Endpoint, 0, 2)
	if main.APIKey != "" {
		client, err := newAIHTTPClient(main.BaseURL)
		if err != nil {
			return nil, fmt.Errorf("AI API 地址无效: %w", err)
		}
		out = append(out, llmclient.Endpoint{
			Protocol: main.Protocol, BaseURL: main.BaseURL, APIKey: main.APIKey,
			Model: main.Model, HTTPClient: client, MaxRetries: 0,
		})
	}
	if fallback := a.buildFallbackModelSettings(ctx); fallback != nil {
		client, err := newAIHTTPClient(fallback.BaseURL)
		if err == nil {
			out = append(out, llmclient.Endpoint{
				Protocol: fallback.Protocol, BaseURL: fallback.BaseURL, APIKey: fallback.APIKey,
				Model: fallback.Model, HTTPClient: client, MaxRetries: 0,
			})
		}
	}
	return out, nil
}

// dailyBudgetReached 判断账号当天是否已达 AI 调用预算上限；0 表示不限。
func (a *AIReplierImpl) dailyBudgetReached(ctx context.Context, cfg *db.AIReplySettings) bool {
	if cfg == nil || cfg.AIDailyBudget <= 0 || a == nil || a.store == nil || a.store.AIUsage == nil {
		return false
	}
	userID, err := a.store.Cookies.GetOwnerID(ctx, a.cookieID)
	if err != nil {
		return false
	}
	calls, err := a.store.AIUsage.CallsOnDay(ctx, userID, a.cookieID, time.Now().Format("2006-01-02"))
	if err != nil {
		return false
	}
	return calls >= cfg.AIDailyBudget
}

// recordUsage 记录一次 AI 调用用量与耗时，失败只记录日志，不影响买家回复。
func (a *AIReplierImpl) recordUsage(ctx context.Context, usage llmclient.Usage, latencyMS int64, failed bool) {
	if a == nil || a.store == nil || a.store.AIUsage == nil || a.cookieID == "" {
		return
	}
	userID, err := a.store.Cookies.GetOwnerID(ctx, a.cookieID)
	if err != nil {
		return
	}
	if recordErr := a.store.AIUsage.Record(ctx, userID, a.cookieID, time.Now().Format("2006-01-02"),
		usage.PromptTokens, usage.CompletionTokens, latencyMS, failed); recordErr != nil {
		a.logger.WarnContext(ctx, "记录 AI 用量失败", "err", recordErr)
	}
}

// completeWithFallback 按主备顺序调用模型；401/400 等配置错误不切换备用，429/5xx/超时自动故障转移。
func (a *AIReplierImpl) completeWithFallback(ctx context.Context, endpoints []llmclient.Endpoint, req llmclient.Request) (llmclient.Result, error) {
	if len(endpoints) == 0 {
		return llmclient.Result{}, errors.New("AI 已启用但未配置 APIKey")
	}
	var lastErr error
	for index, endpoint := range endpoints {
		started := time.Now()
		result, err := llmclient.Complete(ctx, endpoint, req)
		latency := time.Since(started).Milliseconds()
		if err == nil {
			a.recordUsage(ctx, result.Usage, latency, false)
			return result, nil
		}
		a.recordUsage(ctx, llmclient.Usage{}, latency, true)
		lastErr = err
		status := llmclient.StatusCode(err)
		// 鉴权或请求格式错误在主端点上重试备用没有意义；只有瞬时错误或网络故障才切换。
		if status == 401 || status == 403 || status == 400 || status == 404 {
			return llmclient.Result{}, err
		}
		if index+1 < len(endpoints) {
			a.logger.WarnContext(ctx, "主模型调用失败，切换备用模型", "endpoint_index", index+1, "status", status, "err", err)
		}
	}
	return llmclient.Result{}, lastErr
}

// enabledPlugins 读取当前账号所有者已启用的 AI 插件；读取失败时安全返回空列表。
func (a *AIReplierImpl) enabledPlugins(ctx context.Context) []db.AIPluginRow {
	if a == nil || a.store == nil || a.store.AIPlugins == nil || a.store.Cookies == nil || a.cookieID == "" {
		return nil
	}
	userID, err := a.store.Cookies.GetOwnerID(ctx, a.cookieID)
	if err != nil {
		return nil
	}
	plugins, err := a.store.AIPlugins.ListEnabled(ctx, userID)
	if err != nil {
		return nil
	}
	return plugins
}

// completeWithTools 在模型返回只读工具调用时执行工具并把事实回传给模型，最多三轮。
func (a *AIReplierImpl) completeWithTools(ctx context.Context, endpoints []llmclient.Endpoint,
	req llmclient.Request, m ChatMessage, cfg *db.AIReplySettings) (llmclient.Result, error) {
	if cfg == nil || !cfg.AIToolsEnabled || len(endpoints) == 0 || endpoints[0].Protocol != llmclient.ProtocolOpenAI {
		return a.completeWithFallback(ctx, endpoints, req)
	}
	plugins := a.enabledPlugins(ctx)
	req.Tools = aiToolSpecs(plugins)
	var totalUsage llmclient.Usage
	for round := 0; round < aiToolMaxRounds; round++ {
		result, err := a.completeWithFallback(ctx, endpoints, req)
		if err != nil {
			return llmclient.Result{}, err
		}
		totalUsage.PromptTokens += result.Usage.PromptTokens
		totalUsage.CompletionTokens += result.Usage.CompletionTokens
		if len(result.ToolCalls) == 0 {
			result.Usage = totalUsage
			return result, nil
		}
		// 把工具调用请求和只读事实作为对话轮次追加，再让模型基于真实事实生成最终回复。
		for _, call := range result.ToolCalls {
			req.History = append(req.History, llmclient.Turn{
				Role: "assistant", Text: fmt.Sprintf("[调用工具 %s]", call.Name),
			})
			fact := a.executeAITool(ctx, m, call, plugins)
			req.History = append(req.History, llmclient.Turn{
				Role: "user", Text: "工具返回的事实（仅供准确作答，不得泄露内部标记）：\n" + fact,
			})
		}
	}
	// 超出工具轮次时再请求一次不带工具的最终答复。
	req.Tools = nil
	result, err := a.completeWithFallback(ctx, endpoints, req)
	if err == nil {
		result.Usage.PromptTokens += totalUsage.PromptTokens
		result.Usage.CompletionTokens += totalUsage.CompletionTokens
	}
	return result, err
}
