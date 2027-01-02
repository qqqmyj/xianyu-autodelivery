package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"xianyu-go/internal/db"
)

// aiAccountModelRequest 是保存账号级模型覆盖的 HTTP 请求 DTO。
type aiAccountModelRequest struct {
	CookieID string `json:"cookie_id"`
	Model    string `json:"model"`
	BaseURL  string `json:"base_url"`
	Protocol string `json:"protocol"`
	APIKey   string `json:"api_key"`
	ClearKey bool   `json:"clear_key"`
	// ClearOverride 为 true 时清除账号级覆盖，回退到全局模型配置。
	ClearOverride bool `json:"clear_override"`
}

// aiKnowledgeRequest 是保存结构化商品知识的 HTTP 请求 DTO。
type aiKnowledgeRequest struct {
	ID       int64  `json:"id"`
	CookieID string `json:"cookie_id"`
	ItemID   string `json:"item_id"`
	Title    string `json:"title"`
	Content  string `json:"content"`
}

// mountAIOpsReal 挂载 AI 增强与运营增强端点（全部要求认证）。
func (s *Server) mountAIOpsReal(r chi.Router) {
	r.Post("/api/v1/ai-reply-preview-stream", s.previewAIReplyStream)
	r.Post("/api/v1/ai-knowledge-learn/scan", s.scanAIKnowledgeLearning)
	r.Get("/api/v1/ai-account-model", s.getAccountModel)
	r.Put("/api/v1/ai-account-model", s.putAccountModel)
	r.Get("/api/v1/ai-usage", s.getAIUsage)
	r.Get("/api/v1/ai-item-knowledge", s.listAIKnowledge)
	r.Post("/api/v1/ai-item-knowledge", s.saveAIKnowledge)
	r.Delete("/api/v1/ai-item-knowledge/{id}", s.deleteAIKnowledge)
	r.Get("/api/v1/ai-plugins", s.listAIPlugins)
	r.Post("/api/v1/ai-plugins", s.saveAIPlugin)
	r.Post("/api/v1/ai-plugins/test", s.testAIPlugin)
	r.Delete("/api/v1/ai-plugins/{id}", s.deleteAIPlugin)
	r.Put("/api/v1/ai-plugins/{id}/enabled", s.toggleAIPlugin)
	r.Get("/api/v1/delivery-exceptions", s.listDeliveryExceptions)
	r.Get("/api/v1/delivery-retry-center", s.getDeliveryRetryCenter)
	r.Post("/api/v1/delivery-retry-center/{id}/retry", s.retryDeliveryRun)
	r.Post("/api/v1/delivery-retry-center/{id}/ignore", s.ignoreDeliveryRun)
	r.Post("/api/v1/delivery-retry-center/retry-all", s.retryAllDeliveryRuns)
	r.Post("/api/v1/delivery-retry-center/ignore-all-deterministic", s.ignoreAllDeterministicRuns)
	r.Get("/api/v1/ai-reply-audits", s.listAIReplyAudits)
	r.Get("/api/v1/cards/{card_id}/stock-threshold", s.getCardStockThreshold)
	r.Put("/api/v1/cards/{card_id}/stock-threshold", s.setCardStockThreshold)
	r.Post("/api/v1/stock-alerts/check", s.checkStockAlerts)
	r.Post("/api/v1/ops-reminders/check", s.checkOpsReminders)
	r.Get("/api/v1/orders/export.csv", s.exportOrdersCSV)
}

// requireAIOps 获取当前用户的增强服务端口，缺失时返回 503。
func (s *Server) requireAIOps(w http.ResponseWriter) AIOpsPort {
	if s == nil || s.aiOps == nil {
		writeErr(w, http.StatusServiceUnavailable, "AI 与运营增强服务尚未就绪")
		return nil
	}
	return s.aiOps
}

// previewAIReplyStream 以 NDJSON 流逐段返回 AI 试问结果，不支持流式的端口回退到一次性输出。
func (s *Server) previewAIReplyStream(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	if s.aiPreview == nil {
		writeErr(w, http.StatusServiceUnavailable, "AI 试问服务尚未就绪")
		return
	}
	var req aiReplyPreviewRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	question := strings.TrimSpace(req.Question)
	if question == "" {
		writeErr(w, http.StatusBadRequest, "试问内容不能为空")
		return
	}
	streamPort, streamOK := s.aiPreview.(AIPreviewStreamPort)
	if !streamOK {
		reply, err := s.aiPreview.Preview(r.Context(), req.CookieID, question)
		if err != nil {
			writeErr(w, http.StatusBadGateway, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, aiReplyPreviewResponse{Reply: reply})
		return
	}
	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	emit := func(value any) {
		data, _ := json.Marshal(value)
		_, _ = w.Write(append(data, '\n'))
		if flusher != nil {
			flusher.Flush()
		}
	}
	reply, err := streamPort.PreviewStream(r.Context(), req.CookieID, question, func(delta string) {
		emit(map[string]any{"delta": delta})
	})
	if err != nil {
		emit(map[string]any{"error": err.Error()})
		return
	}
	emit(map[string]any{"done": true, "reply": reply})
}

// getAccountModel 读取账号级模型覆盖摘要。
func (s *Server) getAccountModel(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	cookieID := strings.TrimSpace(r.URL.Query().Get("cookie_id"))
	if cookieID == "" {
		writeErr(w, http.StatusBadRequest, "缺少账号标识")
		return
	}
	summary, err := ops.GetAccountModel(r.Context(), sess.UserID, cookieID)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

// putAccountModel 保存或清除账号级模型覆盖。
func (s *Server) putAccountModel(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	var req aiAccountModelRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	cookieID := strings.TrimSpace(req.CookieID)
	if cookieID == "" {
		writeErr(w, http.StatusBadRequest, "缺少账号标识")
		return
	}
	if req.Protocol != "" && req.Protocol != "openai" && req.Protocol != "anthropic" {
		writeErr(w, http.StatusBadRequest, "模型协议仅支持 openai 或 anthropic")
		return
	}
	if req.ClearOverride {
		req.Model, req.BaseURL, req.Protocol, req.APIKey, req.ClearKey = "", "", "", "", true
	}
	if err := ops.SaveAccountModel(r.Context(), sess.UserID, cookieID, req.Model, req.BaseURL, req.Protocol, req.APIKey, req.ClearKey); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, operationResponse{Success: true})
}

// getAIUsage 读取账号 AI 用量统计。
func (s *Server) getAIUsage(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	rows, err := ops.Usage(r.Context(), sess.UserID, strings.TrimSpace(r.URL.Query().Get("cookie_id")), days)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
}

// listAIKnowledge 读取商品知识条目。
func (s *Server) listAIKnowledge(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	cookieID := strings.TrimSpace(r.URL.Query().Get("cookie_id"))
	if cookieID == "" {
		writeErr(w, http.StatusBadRequest, "缺少账号标识")
		return
	}
	rows, err := ops.ListKnowledge(r.Context(), sess.UserID, cookieID, strings.TrimSpace(r.URL.Query().Get("item_id")))
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
}

// saveAIKnowledge 新增或更新商品知识条目。
func (s *Server) saveAIKnowledge(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	var req aiKnowledgeRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.CookieID) == "" {
		writeErr(w, http.StatusBadRequest, "缺少账号标识")
		return
	}
	if err := ops.SaveKnowledge(r.Context(), db.AIItemKnowledgeRow{
		ID: req.ID, UserID: sess.UserID, CookieID: req.CookieID,
		ItemID: strings.TrimSpace(req.ItemID), Title: req.Title, Content: req.Content,
	}); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, operationResponse{Success: true})
}

// deleteAIKnowledge 删除商品知识条目。
func (s *Server) deleteAIKnowledge(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "知识编号无效")
		return
	}
	if err := ops.DeleteKnowledge(r.Context(), sess.UserID, id, strings.TrimSpace(r.URL.Query().Get("cookie_id"))); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, operationResponse{Success: true})
}

// listDeliveryExceptions 返回发货失败与待人工核对异常。
func (s *Server) listDeliveryExceptions(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	rows, err := ops.DeliveryExceptions(r.Context(), sess.UserID)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "查询失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
}

// getDeliveryRetryCenter 返回发货失败重试中心的分类统计与可操作记录。
func (s *Server) getDeliveryRetryCenter(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	view, err := ops.DeliveryRetryCenter(r.Context(), sess.UserID)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "查询发货失败重试中心失败", err)
		return
	}
	writeJSON(w, http.StatusOK, view)
}

// deliveryRetryAction 解析重试中心操作请求中的运行 ID 并校验归属后再执行动作。
func (s *Server) deliveryRetryAction(w http.ResponseWriter, r *http.Request, action string, run func(ops AIOpsPort, ctx context.Context, userID, runID int64) error) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	runID, err := strconv.ParseInt(strings.TrimSpace(chi.URLParam(r, "id")), 10, 64)
	if err != nil || runID <= 0 {
		writeErr(w, http.StatusBadRequest, "运行 ID 无效")
		return
	}
	if err := run(ops, r.Context(), sess.UserID, runID); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "记录不存在或已处理")
			return
		}
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "action": action, "run_id": runID})
}

// retryDeliveryRun 对一条安全可重试的失败运行立即重试。
func (s *Server) retryDeliveryRun(w http.ResponseWriter, r *http.Request) {
	s.deliveryRetryAction(w, r, "retry", func(ops AIOpsPort, ctx context.Context, userID, runID int64) error {
		return ops.RetryDeliveryRun(ctx, userID, runID)
	})
}

// ignoreDeliveryRun 人工忽略一条失败或待核对运行。
func (s *Server) ignoreDeliveryRun(w http.ResponseWriter, r *http.Request) {
	s.deliveryRetryAction(w, r, "ignore", func(ops AIOpsPort, ctx context.Context, userID, runID int64) error {
		return ops.IgnoreDeliveryRun(ctx, userID, runID)
	})
}

// retryAllDeliveryRuns 批量立即重试所有安全可重试的失败运行。
func (s *Server) retryAllDeliveryRuns(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	retried, skipped, err := ops.RetryAllDeliveryRuns(r.Context(), sess.UserID)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "批量重试失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "retried": retried, "skipped": skipped})
}

// ignoreAllDeterministicRuns 批量忽略风控、库存、规则类确定性失败。
func (s *Server) ignoreAllDeterministicRuns(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	ignored, skipped, err := ops.IgnoreAllDeterministicRuns(r.Context(), sess.UserID)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "批量忽略失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "ignored": ignored, "skipped": skipped})
}

// listAIReplyAudits 查询 AI 回复审计记录，支持按账号与状态过滤。
func (s *Server) listAIReplyAudits(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	query := r.URL.Query()
	limit, _ := strconv.Atoi(query.Get("limit"))
	rows, err := ops.ListAIReplyAudits(r.Context(), sess.UserID, strings.TrimSpace(query.Get("cookie_id")), strings.TrimSpace(query.Get("status")), limit)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "查询 AI 回复审计失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "rows": rows})
}

// getCardStockThreshold 读取卡密组单独设置的低库存阈值。
func (s *Server) getCardStockThreshold(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	cardID, parseErr := strconv.ParseInt(chi.URLParam(r, "card_id"), 10, 64)
	if parseErr != nil {
		writeErr(w, http.StatusBadRequest, "无效卡密ID")
		return
	}
	if _, err := s.cardsApplication().Get(r.Context(), sess.UserID, cardID); err != nil {
		writeErr(w, http.StatusNotFound, "卡密组不存在")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	threshold, err := ops.CardStockThreshold(r.Context(), sess.UserID, cardID)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "读取阈值失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "threshold": threshold})
}

// setCardStockThreshold 设置卡密组低库存阈值，0 表示回退全局阈值。
func (s *Server) setCardStockThreshold(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	cardID, parseErr := strconv.ParseInt(chi.URLParam(r, "card_id"), 10, 64)
	if parseErr != nil {
		writeErr(w, http.StatusBadRequest, "无效卡密ID")
		return
	}
	if _, err := s.cardsApplication().Get(r.Context(), sess.UserID, cardID); err != nil {
		writeErr(w, http.StatusNotFound, "卡密组不存在")
		return
	}
	var req struct {
		Threshold int64 `json:"threshold"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if req.Threshold < 0 || req.Threshold > 100000 {
		writeErr(w, http.StatusBadRequest, "阈值必须在 0 到 100000 之间")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	if err := ops.SetCardStockThreshold(r.Context(), sess.UserID, cardID, req.Threshold); err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "保存阈值失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "threshold": req.Threshold})
}

// checkStockAlerts 手动触发一次库存预警检查。
func (s *Server) checkStockAlerts(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	threshold, _ := strconv.ParseInt(r.URL.Query().Get("threshold"), 10, 64)
	count, err := ops.CheckStockAlerts(r.Context(), sess.UserID, threshold)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "检查失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": count})
}

// checkOpsReminders 手动触发一次运营提醒检查。
func (s *Server) checkOpsReminders(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	confirmDays, _ := strconv.Atoi(r.URL.Query().Get("confirm_days"))
	unpaidMinutes, _ := strconv.Atoi(r.URL.Query().Get("unpaid_minutes"))
	count, err := ops.RunOpsReminders(r.Context(), sess.UserID, confirmDays, unpaidMinutes)
	if err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "检查失败", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": count})
}

// exportOrdersCSV 导出订单对账 CSV。
func (s *Server) exportOrdersCSV(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	query := r.URL.Query()
	filter := db.OrderListFilter{
		CookieID:    strings.TrimSpace(query.Get("cookie_id")),
		Status:      strings.TrimSpace(query.Get("status")),
		Search:      strings.TrimSpace(query.Get("q")),
		CreatedFrom: strings.TrimSpace(query.Get("from")),
		CreatedTo:   strings.TrimSpace(query.Get("to")),
	}
	data, err := ops.ExportOrdersCSVFiltered(r.Context(), sess.UserID, filter)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeErr(w, http.StatusBadRequest, "账号不存在")
			return
		}
		writeInternalErr(w, r, http.StatusInternalServerError, "导出失败", err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"orders-%s.csv\"", r.URL.Query().Get("cookie_id")))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
