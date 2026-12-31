package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"xianyu-go/internal/db"
)

const (
	aiPluginMaxPerUser   = 40
	aiPluginMaxCustom    = 20
	aiPluginMaxParams    = 8
	aiPluginMaxHeaders   = 8
	aiPluginMaxNameLen   = 64
	aiPluginMaxDescLen   = 300
	aiPluginMaxURL       = 1000
	aiPluginMaxKeyLen    = 512
	aiPluginMaxPathLen   = 128
	aiPluginMaxTestArgs  = 16
)

var (
	aiPluginCodePattern  = regexp.MustCompile(`^[a-z][a-z0-9_]{1,31}$`)
	aiPluginParamPattern = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{0,31}$`)
)

// aiPluginRequest 是 AI 插件保存与试运行的 HTTP 请求 DTO。
type aiPluginRequest struct {
	ID          int64             `json:"id"`
	Code        string            `json:"code"`
	Name        string            `json:"name"`
	Description string            `json:"description"`
	Icon        string            `json:"icon"`
	Endpoint    string            `json:"endpoint"`
	Method      string            `json:"method"`
	Headers     map[string]string `json:"headers"`
	Params      []db.AIPluginParam `json:"params"`
	ResultPath  string            `json:"result_path"`
	APIKey      string            `json:"api_key"`
	ClearKey    bool              `json:"clear_key"`
	Enabled     bool              `json:"enabled"`
	Args        map[string]any    `json:"args"`
}

// listAIPlugins 返回当前用户的全部预置与自定义插件；密钥明文永不返回。
func (s *Server) listAIPlugins(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	// 插件按登录用户隔离，同一用户的全部账号共用同一套插件配置。
	rows, err := ops.ListPlugins(r.Context(), sess.UserID)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
}

// saveAIPlugin 新增或更新一条 AI 插件。
func (s *Server) saveAIPlugin(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	var req aiPluginRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	row, err := s.validateAIPlugin(ops, r, sess.UserID, &req)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := ops.SavePlugin(r.Context(), row, req.ClearKey); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	row.APIKeyConfigured = strings.TrimSpace(row.APIKey) != ""
	row.APIKey = ""
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "row": row})
}

// toggleAIPlugin 切换单个插件的启用状态。
func (s *Server) toggleAIPlugin(w http.ResponseWriter, r *http.Request) {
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
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "插件标识无效")
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if err := ops.SetPluginEnabled(r.Context(), sess.UserID, id, req.Enabled); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// deleteAIPlugin 删除用户的一条插件。
func (s *Server) deleteAIPlugin(w http.ResponseWriter, r *http.Request) {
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
	if err != nil || id <= 0 {
		writeErr(w, http.StatusBadRequest, "插件标识无效")
		return
	}
	if err := ops.DeletePlugin(r.Context(), sess.UserID, id); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

// testAIPlugin 试运行一条已保存或未保存的插件，返回与 AI 工具调用一致的 JSON 事实。
func (s *Server) testAIPlugin(w http.ResponseWriter, r *http.Request) {
	sess := authSess(r)
	if sess == nil {
		writeErr(w, http.StatusUnauthorized, "未授权访问")
		return
	}
	ops := s.requireAIOps(w)
	if ops == nil {
		return
	}
	var req aiPluginRequest
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "请求格式错误")
		return
	}
	if len(req.Args) > aiPluginMaxTestArgs {
		writeErr(w, http.StatusBadRequest, "试运行参数过多")
		return
	}
	row, err := s.validateAIPlugin(ops, r, sess.UserID, &req)
	if err != nil {
		// 试运行草稿时允许未填写名称/描述，但地址与参数仍需通过安全校验。
		if strings.Contains(err.Error(), "名称") || strings.Contains(err.Error(), "描述") || strings.Contains(err.Error(), "数量上限") {
			row = &db.AIPluginRow{
				ID: req.ID, UserID: sess.UserID, Code: strings.TrimSpace(req.Code),
				Name: strings.TrimSpace(req.Name), Description: strings.TrimSpace(req.Description),
				Icon: strings.TrimSpace(req.Icon), Endpoint: strings.TrimSpace(req.Endpoint),
				Method: strings.ToUpper(strings.TrimSpace(req.Method)), Headers: req.Headers,
				Params: req.Params, ResultPath: strings.TrimSpace(req.ResultPath),
				APIKey: strings.TrimSpace(req.APIKey), Kind: "http",
			}
		} else {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	fact, err := ops.TestPlugin(r.Context(), sess.UserID, row, req.Args)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	var parsed any
	_ = json.Unmarshal([]byte(fact), &parsed)
	writeJSON(w, http.StatusOK, map[string]any{"fact": fact, "result": parsed})
}

// validateAIPlugin 校验并构造插件记录；内置插件只允许调整说明、密钥与启停。
func (s *Server) validateAIPlugin(ops AIOpsPort, r *http.Request, userID int64, req *aiPluginRequest) (*db.AIPluginRow, error) {
	row := &db.AIPluginRow{
		ID:         req.ID,
		UserID:     userID,
		Code:       strings.TrimSpace(req.Code),
		Name:       strings.TrimSpace(req.Name),
		Description: strings.TrimSpace(req.Description),
		Icon:       strings.TrimSpace(req.Icon),
		Endpoint:   strings.TrimSpace(req.Endpoint),
		Method:     strings.ToUpper(strings.TrimSpace(req.Method)),
		Headers:    req.Headers,
		Params:     req.Params,
		ResultPath: strings.TrimSpace(req.ResultPath),
		APIKey:     strings.TrimSpace(req.APIKey),
		Enabled:    req.Enabled,
		Kind:       "http",
	}
	if row.Icon == "" {
		row.Icon = "🔌"
	}
	if len([]rune(row.Name)) > aiPluginMaxNameLen || len([]rune(row.Description)) > aiPluginMaxDescLen {
		return nil, errors.New("插件名称或描述过长")
	}
	if len(row.APIKey) > aiPluginMaxKeyLen || len(row.ResultPath) > aiPluginMaxPathLen {
		return nil, errors.New("插件密钥或结果路径过长")
	}
	if req.ID > 0 {
		existing, err := ops.GetPlugin(r.Context(), userID, req.ID)
		if err != nil {
			return nil, err
		}
		row.Code = existing.Code
		row.Kind = existing.Kind
		row.BuiltinKey = existing.BuiltinKey
		row.Endpoint = existing.Endpoint
		row.Method = existing.Method
		row.Headers = existing.Headers
		row.Params = existing.Params
		row.IsBuiltin = existing.IsBuiltin
		if row.Name == "" {
			row.Name = existing.Name
		}
		if row.Description == "" {
			row.Description = existing.Description
		}
		if existing.IsBuiltin {
			return row, nil
		}
	} else {
		if !aiPluginCodePattern.MatchString(row.Code) {
			return nil, errors.New("工具代码需为 2~32 位小写字母、数字或下划线，且以字母开头")
		}
		switch row.Code {
		case "get_order_status", "get_item_stock", "get_item_price":
			return nil, errors.New("工具代码与系统内置事实工具冲突")
		}
		rows, err := ops.ListPlugins(r.Context(), userID)
		if err != nil {
			return nil, err
		}
		custom := 0
		for _, item := range rows {
			if !item.IsBuiltin {
				custom++
			}
		}
		if len(rows) >= aiPluginMaxPerUser || custom >= aiPluginMaxCustom {
			return nil, errors.New("自定义插件数量已达上限（20 个）")
		}
	}
	if row.Name == "" {
		return nil, errors.New("请填写插件名称")
	}
	if row.Description == "" {
		return nil, errors.New("请填写插件说明，方便模型判断何时调用")
	}
	if row.IsBuiltin {
		return row, nil
	}
	if len(row.Endpoint) > aiPluginMaxURL {
		return nil, errors.New("插件地址过长")
	}
	parsed, err := url.Parse(row.Endpoint)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
		return nil, errors.New("插件地址必须是有效的 http/https URL")
	}
	if row.Method == "" {
		row.Method = http.MethodGet
	}
	if row.Method != http.MethodGet && row.Method != http.MethodPost {
		return nil, errors.New("插件仅支持 GET 或 POST 请求")
	}
	if len(row.Params) > aiPluginMaxParams || len(row.Headers) > aiPluginMaxHeaders {
		return nil, errors.New("插件参数或请求头过多")
	}
	for _, param := range row.Params {
		if !aiPluginParamPattern.MatchString(strings.TrimSpace(param.Name)) {
			return nil, errors.New("参数名需以字母开头，仅含字母数字下划线")
		}
	}
	for key, value := range row.Headers {
		if strings.ContainsAny(key, "\r\n:") || strings.ContainsAny(value, "\r\n") {
			return nil, errors.New("请求头包含非法字符")
		}
	}
	return row, nil
}
