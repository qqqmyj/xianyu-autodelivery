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
	"xianyu-go/internal/license"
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

// knowledgeLearningRetryPrompt 用于首次输出无法解析时的严格重试：要求更少条数与纯 JSON，降低再次截断或跑题的概率。
const knowledgeLearningRetryPrompt = `你只输出 JSON 数组，不要任何解释、前缀、后缀或 Markdown 代码块。从聊天记录中提炼最多 8 条可复用的常见问答。格式：[{"question":"...","answer":"..."}]`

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
	if !license.HasFeature(license.FeatureAI) {
		return nil, errors.New(license.UpgradeMessage(license.FeatureAI))
	}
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
	// learnEndpoints 是学习专用端点：放宽响应等待时间，同时保持与普通回复相同的出站策略。
	learnEndpoints := withLearningHTTPClient(endpoints)
	temperature := 0.2
	completion, completeErr := replier.completeWithFallback(aiCtx, learnEndpoints, llmclient.Request{
		System:      knowledgeLearningSystemPrompt,
		UserText:    "以下是客服聊天记录，请按要求提炼常见问答：\n" + transcript,
		MaxTokens:   3000,
		Temperature: &temperature,
	})
	if completeErr != nil {
		return nil, learningCallError(completeErr)
	}
	candidates, parseErr := parseLearningCandidates(completion.Text)
	if parseErr != nil {
		// 有些中转模型会附带解释文字、字段名不统一或输出被截断，解析失败时用严格指令重试一次。
		logger.WarnContext(ctx, "AI 学习返回无法解析，使用严格指令重试一次", "err", parseErr, "text_len", len(completion.Text))
		zero := 0.0
		retry, retryErr := replier.completeWithFallback(aiCtx, learnEndpoints, llmclient.Request{
			System:      knowledgeLearningRetryPrompt,
			UserText:    "以下是客服聊天记录，请只输出 JSON 数组：\n" + transcript,
			MaxTokens:   3000,
			Temperature: &zero,
		})
		if retryErr != nil {
			return nil, learningCallError(retryErr)
		}
		retryCandidates, retryParseErr := parseLearningCandidates(retry.Text)
		if retryParseErr != nil {
			return nil, retryParseErr
		}
		candidates = retryCandidates
	}
	if len(candidates) == 0 {
		return nil, errors.New("AI 没有从聊天记录中提炼出可用的问答")
	}
	return candidates, nil
}

// learningCallError 把学习请求的调用错误转成用户可读提示；超时给出缩小范围的建议。
func learningCallError(err error) error {
	if errors.Is(err, context.DeadlineExceeded) || isResponseHeaderTimeout(err) {
		return fmt.Errorf("AI 响应超时（已等待 %s），请减少读取的会话数或每会话消息条数后重试", knowledgeLearningRequestTimeout)
	}
	return fmt.Errorf("AI 学习调用失败: %w", err)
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

// learningRow 是一条从模型输出中解析出的原始问答。
type learningRow struct {
	Question string
	Answer   string
}

// parseLearningCandidates 解析模型输出并清洗为去重、限长的问答候选列表。
// 支持纯 JSON 数组、代码块包裹、前后附带说明文字、对象包装、常见字段别名与尾部截断后的完整对象。
func parseLearningCandidates(text string) ([]db.AIKnowledgeCandidate, error) {
	cleaned := stripLearningFence(text)
	if cleaned == "" {
		return nil, errors.New("AI 返回了空内容，请稍后重试")
	}
	rows := decodeLearningRowArray(cleaned)
	if len(rows) == 0 {
		rows = extractLearningRows(cleaned)
	}
	if len(rows) == 0 {
		return nil, errors.New("AI 返回内容不是有效的问答列表，请重试")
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

// stripLearningFence 去掉 Markdown 代码块围栏与首尾空白，保留正文中的 JSON。
func stripLearningFence(text string) string {
	cleaned := strings.ReplaceAll(text, "```json", "")
	cleaned = strings.ReplaceAll(cleaned, "```JSON", "")
	cleaned = strings.ReplaceAll(cleaned, "```", "")
	return strings.TrimSpace(cleaned)
}

// decodeLearningRowArray 尝试把文本中第一个 [ 到最后一个 ] 之间的内容按 JSON 数组解析。
func decodeLearningRowArray(text string) []learningRow {
	start := strings.Index(text, "[")
	end := strings.LastIndex(text, "]")
	if start < 0 || end <= start {
		return nil
	}
	var items []json.RawMessage
	if err := json.Unmarshal([]byte(text[start:end+1]), &items); err != nil {
		return nil
	}
	rows := make([]learningRow, 0, len(items))
	for _, item := range items {
		if question, answer, ok := decodeLearningRow(item); ok {
			rows = append(rows, learningRow{Question: question, Answer: answer})
		}
	}
	return rows
}

// extractLearningRows 用花括号栈收集所有完整 JSON 对象，容忍数组被截断、外层包了对象或夹杂说明文字。
func extractLearningRows(text string) []learningRow {
	var rows []learningRow
	var stack []int
	inString, escaped := false, false
	for i := 0; i < len(text); i++ {
		c := text[i]
		if inString {
			if escaped {
				escaped = false
			} else if c == '\\' {
				escaped = true
			} else if c == '"' {
				inString = false
			}
			continue
		}
		switch c {
		case '"':
			if len(stack) > 0 {
				inString = true
			}
		case '{':
			stack = append(stack, i)
		case '}':
			if len(stack) == 0 {
				continue
			}
			start := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if question, answer, ok := decodeLearningRow([]byte(text[start : i+1])); ok {
				rows = append(rows, learningRow{Question: question, Answer: answer})
			}
		}
	}
	return rows
}

// decodeLearningRow 从单个 JSON 对象中读取问答，兼容常见字段别名与字段名大小写。
func decodeLearningRow(raw []byte) (string, string, bool) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		return "", "", false
	}
	normalized := make(map[string]string, len(fields))
	for key, value := range fields {
		var text string
		if json.Unmarshal(value, &text) == nil {
			normalized[strings.ToLower(strings.TrimSpace(key))] = strings.TrimSpace(text)
		}
	}
	pick := func(keys ...string) string {
		for _, key := range keys {
			if value := normalized[key]; value != "" {
				return value
			}
		}
		return ""
	}
	question := pick("question", "question_text", "q", "title", "问题", "问")
	answer := pick("answer", "answer_text", "a", "reply", "response", "回答", "答案", "答")
	if question == "" || answer == "" {
		return "", "", false
	}
	return question, answer, true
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
