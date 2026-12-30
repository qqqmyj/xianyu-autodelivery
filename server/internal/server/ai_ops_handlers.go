package server

import (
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
	r.Get("/api/v1/ai-account-model", s.getAccountModel)
	r.Put("/api/v1/ai-account-model", s.putAccountModel)
	r.Get("/api/v1/ai-usage", s.getAIUsage)
	r.Get("/api/v1/ai-item-knowledge", s.listAIKnowledge)
	r.Post("/api/v1/ai-item-knowledge", s.saveAIKnowledge)
	r.Delete("/api/v1/ai-item-knowledge/{id}", s.deleteAIKnowledge)
	r.Get("/api/v1/delivery-exceptions", s.listDeliveryExceptions)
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
	data, err := ops.ExportOrdersCSV(r.Context(), sess.UserID, strings.TrimSpace(r.URL.Query().Get("cookie_id")))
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
