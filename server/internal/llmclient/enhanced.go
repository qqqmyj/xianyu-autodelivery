package llmclient

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/sashabaranov/go-openai"
)

// ToolSpec 描述一个可供模型调用的只读工具（OpenAI 兼容 function calling 格式）。
type ToolSpec struct {
	// Name 是工具唯一标识。
	Name string `json:"name"`
	// Description 告诉模型何时应该调用该工具。
	Description string `json:"description"`
	// Parameters 是 JSON Schema 形式入参定义。
	Parameters map[string]any `json:"parameters"`
}

// ToolCall 是模型发起的一次工具调用请求。
type ToolCall struct {
	// ID 是模型生成的调用标识，工具结果需要按此 ID 回传。
	ID string `json:"id"`
	// Name 是被调用的工具名。
	Name string `json:"name"`
	// Arguments 是 JSON 字符串形式的入参。
	Arguments string `json:"arguments"`
}

// Usage 是上游返回的 token 用量；不支持用量统计的端点返回零值。
type Usage struct {
	PromptTokens     int `json:"prompt_tokens"`
	CompletionTokens int `json:"completion_tokens"`
}

// isTransientStatus 判断上游状态码是否属于可短暂退避重试的瞬时错误。
func isTransientStatus(status int) bool {
	switch status {
	case http.StatusTooManyRequests, http.StatusInternalServerError, http.StatusBadGateway,
		http.StatusServiceUnavailable, http.StatusGatewayTimeout, http.StatusRequestTimeout:
		return true
	default:
		return false
	}
}

// retryableError 判断错误是否适合在故障转移/瞬时错误场景下重试。
func retryableError(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	status := upstreamStatus(err)
	if status != 0 {
		return isTransientStatus(status)
	}
	var requestErr *openai.RequestError
	return errors.As(err, &requestErr)
}

// waitBeforeRetry 在重试前按退避时长等待，并尊重调用方取消。
func waitBeforeRetry(ctx context.Context, attempt int) error {
	delay := time.Duration(250*(attempt+1)) * time.Millisecond
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// openAITools 把工具定义转换为 OpenAI SDK 请求结构。
func openAITools(tools []ToolSpec) []openai.Tool {
	if len(tools) == 0 {
		return nil
	}
	out := make([]openai.Tool, 0, len(tools))
	for _, tool := range tools {
		if strings.TrimSpace(tool.Name) == "" {
			continue
		}
		out = append(out, openai.Tool{
			Type: openai.ToolTypeFunction,
			Function: &openai.FunctionDefinition{
				Name:        tool.Name,
				Description: tool.Description,
				Parameters:  tool.Parameters,
			},
		})
	}
	return out
}

// openAIToolCalls 提取模型返回的工具调用请求。
func openAIToolCalls(calls []openai.ToolCall) []ToolCall {
	if len(calls) == 0 {
		return nil
	}
	out := make([]ToolCall, 0, len(calls))
	for _, call := range calls {
		if call.Type != "function" || call.Function.Name == "" {
			continue
		}
		out = append(out, ToolCall{ID: call.ID, Name: call.Function.Name, Arguments: call.Function.Arguments})
	}
	return out
}

// completeOpenAIStream 以 SSE 流式方式调用 OpenAI 兼容端点，逐段回调文本。
func completeOpenAIStream(ctx context.Context, endpoint Endpoint, request Request, cfg openai.ClientConfig, messages []openai.ChatCompletionMessage, temperature float32) (Result, error) {
	stream, err := openai.NewClientWithConfig(cfg).CreateChatCompletionStream(ctx, openai.ChatCompletionRequest{
		Model: endpoint.Model, Messages: messages, Temperature: temperature,
		MaxTokens: request.MaxTokens, User: request.User, Stream: true,
	})
	if err != nil {
		return Result{}, fmt.Errorf("AI 流式调用失败: %w", err)
	}
	defer stream.Close()
	var text strings.Builder
	var usage Usage
	for {
		chunk, recvErr := stream.Recv()
		if errors.Is(recvErr, io.EOF) {
			break
		}
		if recvErr != nil {
			return Result{}, fmt.Errorf("AI 流式读取失败: %w", recvErr)
		}
		if chunk.Usage != nil {
			usage.PromptTokens = chunk.Usage.PromptTokens
			usage.CompletionTokens = chunk.Usage.CompletionTokens
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		delta := chunk.Choices[0].Delta.Content
		if delta != "" {
			text.WriteString(delta)
			if request.OnDelta != nil {
				request.OnDelta(delta)
			}
		}
	}
	return Result{Text: strings.TrimSpace(text.String()), Usage: usage, Streamed: true}, nil
}
