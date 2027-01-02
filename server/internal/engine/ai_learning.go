package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode"

	"xianyu-go/internal/db"
	"xianyu-go/internal/llmclient"
	"xianyu-go/internal/netguard"
)

// knowledgeLearningTranscriptLimit 是送入模型的聊天记录字数上限，避免上下文过长导致超时。
const knowledgeLearningTranscriptLimit = 12000

// 学习请求的等待上限：一次要读完整段聊天记录并生成最多 20 条问答，属于长耗时非流式调用，
// 默认客户端 10 秒的响应头超时必然不够，因此单独放宽整次请求与首响应头的等待时间。
const (
	knowledgeLearningRequestTimeout = 180 * time.Second
	knowledgeLearningHeaderTimeout  = 170 * time.Second
)

// knowledgeLearningSystemPrompt 约束模型只输出可复用的常见问答 JSON 数组。
const knowledgeLearningSystemPrompt = `你是电商客服知识库整理助手。请从给定的店铺客服聊天记录中提炼可复用的常见问答。

要求：
1. 只保留买家真实咨询过、卖家明确回答过、且可复用于未来同类咨询的问题与答案。
2. 忽略订单号、买家个人信息、具体物流单号、一次性议价或改价、只对单个买家有效的承诺。
3. 问题用买家口吻，答案用客服口吻；答案简洁、可直接发送，保留卖家的语气与关键承诺，不得编造聊天记录中没有的信息。
4. 合并重复或相近的问题，最多输出 20 条。
5. 只输出 JSON 数组，不要 Markdown 代码块、不要解释。格式：[{"question":"...","answer":"..."}]`

// NormalizeLearningScope 把读取范围收敛到默认值与上下限之间，非法值回落到默认值。
func NormalizeLearningScope(chatLimit, perChatLimit int) (int, int) {
	if chatLimit <= 0 {
		chatLimit = db.DefaultLearningChatLimit
	}
	if chatLimit > db.MaxLearningChatLimit {
		chatLimit = db.MaxLearningChatLimit
	}
	if perChatLimit <= 0 {
		perChatLimit = db.DefaultLearningPerChatLimit
	}
	if perChatLimit > db.MaxLearningPerChatLimit {
		perChatLimit = db.MaxLearningPerChatLimit
	}
	return chatLimit, perChatLimit
}

// LearnChatKnowledge 读取账号最近聊天记录并调用模型提炼待确认问答，不直接写入知识库。
// chatLimit 与 perChatLimit 控制读取的会话数与每会话最近消息条数，传 0 时使用默认值。
func LearnChatKnowledge(ctx context.Context, store *db.Store, cookieID string, chatLimit, perChatLimit int, logger *slog.Logger) ([]db.AIKnowledgeCandidate, error) {
	cookieID = strings.TrimSpace(cookieID)
	if cookieID == "" {
		return nil, errors.New("缺少账号标识")
	}
	if store == nil || store.AIReply == nil {
		return nil, errors.New("AI 服务未初始化")
	}
	if logger == nil {
		logger = slog.Default()
	}
	replier := NewAIReplier(cookieID, store, logger)
	// cfg 用于复用的模型端点解析；尚未保存过 AI 配置时按空覆盖处理，仍可使用全局模型。
	cfg, cfgErr := store.AIReply.Get(ctx, cookieID)
	if errors.Is(cfgErr, db.ErrNotFound) {
		cfg = &db.AIReplySettings{CookieID: cookieID}
	} else if cfgErr != nil {
		return nil, fmt.Errorf("读取账号 AI 配置失败: %w", cfgErr)
	}
	endpoints, endpointErr := replier.modelEndpoints(ctx, cfg)
	if endpointErr != nil {
		return nil, endpointErr
	}
	if len(endpoints) == 0 {
		return nil, errors.New("尚未配置 AI 模型密钥，请先在 AI 设置中完成模型配置")
	}
	chatLimit, perChatLimit = NormalizeLearningScope(chatLimit, perChatLimit)
	turns, transcriptErr := store.AIReply.LearningTranscript(ctx, cookieID, chatLimit, perChatLimit)
	if transcriptErr != nil {
		return nil, fmt.Errorf("读取聊天记录失败: %w", transcriptErr)
	}
	transcript := buildLearningTranscript(turns)
	if transcript == "" {
		return nil, errors.New("暂无可学习的聊天记录，需要先有买家提问和卖家回复的文字消息")
	}
	aiCtx, cancel := context.WithTimeout(ctx, knowledgeLearningRequestTimeout)
	defer cancel()
	temperature := 0.2
	completion, completeErr := replier.completeWithFallback(aiCtx, withLearningHTTPClient(endpoints), llmclient.Request{
		System:      knowledgeLearningSystemPrompt,
		UserText:    "以下是客服聊天记录，请按要求提炼常见问答：\n" + transcript,
		MaxTokens:   3000,
		Temperature: &temperature,
	})
	if completeErr != nil {
		if errors.Is(completeErr, context.DeadlineExceeded) || isResponseHeaderTimeout(completeErr) {
			return nil, fmt.Errorf("AI 响应超时（已等待 %s），请减少读取的会话数或每会话消息条数后重试", knowledgeLearningRequestTimeout)
		}
		return nil, fmt.Errorf("AI 学习调用失败: %w", completeErr)
	}
	candidates, parseErr := parseLearningCandidates(completion.Text)
	if parseErr != nil {
		return nil, parseErr
	}
	if len(candidates) == 0 {
		return nil, errors.New("AI 没有从聊天记录中提炼出可用的问答")
	}
	return candidates, nil
}

// withLearningHTTPClient 复制端点列表并把每个端点的客户端换成适合长耗时学习请求的客户端。
// 端点地址已在 modelEndpoints 中通过出站策略校验，这里沿用同一套策略，只放宽响应头与整体等待时间。
func withLearningHTTPClient(endpoints []llmclient.Endpoint) []llmclient.Endpoint {
	out := make([]llmclient.Endpoint, len(endpoints))
	copy(out, endpoints)
	for i := range out {
		out[i].HTTPClient = netguard.PolicyHTTPClientWithTimeouts(
			netguard.DefaultPolicy(),
			knowledgeLearningRequestTimeout,
			knowledgeLearningHeaderTimeout,
			10*time.Second,
		)
	}
	return out
}

// isResponseHeaderTimeout 判断错误是否由等待上游响应头超时导致（Go 标准库的固定错误文案）。
func isResponseHeaderTimeout(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "timeout awaiting response headers") || strings.Contains(msg, "Client.Timeout")
}

// buildLearningTranscript 把多会话聊天消息拼成带角色与商品上下文的文本块，超出字数上限时停止追加。
func buildLearningTranscript(turns []db.AIChatLearningTurn) string {
	var builder strings.Builder
	seenChats := make(map[string]int)
	chatIndex := 0
	runeCount := 0
	for _, turn := range turns {
		content := strings.TrimSpace(turn.Content)
		if content == "" || isPlaceholderChatContent(content) {
			continue
		}
		runes := []rune(content)
		if len(runes) > 300 {
			content = string(runes[:300]) + "…"
		}
		if _, ok := seenChats[turn.ChatID]; !ok {
			chatIndex++
			seenChats[turn.ChatID] = chatIndex
			title := strings.TrimSpace(turn.ItemTitle)
			if title == "" {
				title = "未知商品"
			}
			header := fmt.Sprintf("\n【会话%d｜商品：%s】\n", chatIndex, title)
			if runeCount+len([]rune(header)) > knowledgeLearningTranscriptLimit {
				break
			}
			builder.WriteString(header)
			runeCount += len([]rune(header))
		}
		role := "买家"
		if strings.EqualFold(turn.Direction, "outgoing") {
			role = "卖家"
		}
		line := role + "：" + content + "\n"
		lineRunes := len([]rune(line))
		if runeCount+lineRunes > knowledgeLearningTranscriptLimit {
			break
		}
		builder.WriteString(line)
		runeCount += lineRunes
	}
	return strings.TrimSpace(builder.String())
}

// isPlaceholderChatContent 跳过平台占位消息，避免把图片/语音占位符当成文字送给模型。
func isPlaceholderChatContent(content string) bool {
	switch content {
	case "[图片]", "[语音]", "[视频]", "[表情]", "[商品]", "[订单]", "[拍下]", "[付款]":
		return true
	}
	return false
}

// parseLearningCandidates 解析模型输出并清洗为去重、限长的问答候选列表。
func parseLearningCandidates(text string) ([]db.AIKnowledgeCandidate, error) {
	cleaned := strings.TrimSpace(text)
	cleaned = strings.TrimPrefix(cleaned, "```json")
	cleaned = strings.TrimPrefix(cleaned, "```")
	cleaned = strings.TrimSuffix(cleaned, "```")
	cleaned = strings.TrimSpace(cleaned)
	start := strings.Index(cleaned, "[")
	end := strings.LastIndex(cleaned, "]")
	if start < 0 || end <= start {
		return nil, errors.New("AI 返回内容不是有效的问答列表，请重试")
	}
	var rows []struct {
		Question string `json:"question"`
		Answer   string `json:"answer"`
	}
	if err := json.Unmarshal([]byte(cleaned[start:end+1]), &rows); err != nil {
		return nil, errors.New("解析 AI 学习结果失败，请稍后重试")
	}
	seen := make(map[string]bool, len(rows))
	out := make([]db.AIKnowledgeCandidate, 0, len(rows))
	for _, row := range rows {
		question := strings.TrimSpace(row.Question)
		answer := strings.TrimSpace(row.Answer)
		if question == "" || answer == "" {
			continue
		}
		if len([]rune(question)) > 120 {
			question = string([]rune(question)[:120])
		}
		if len([]rune(answer)) > 600 {
			answer = string([]rune(answer)[:600])
		}
		key := normalizeLearningQuestion(question)
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, db.AIKnowledgeCandidate{Question: question, Answer: answer})
		if len(out) >= 20 {
			break
		}
	}
	return out, nil
}

// normalizeLearningQuestion 去掉空白与标点并转小写，用于判断两条问题是否重复。
func normalizeLearningQuestion(question string) string {
	var builder strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(question)) {
		if unicode.IsSpace(r) || unicode.IsPunct(r) {
			continue
		}
		builder.WriteRune(r)
	}
	return builder.String()
}
