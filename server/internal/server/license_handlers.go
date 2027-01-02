package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"xianyu-go/internal/auth"
	"xianyu-go/internal/license"
)

// licenseStatusResponse 是授权状态接口的响应 DTO，在授权快照上补充当前账号用量。
type licenseStatusResponse struct {
	license.Snapshot
	// AccountCount 是当前用户已有的闲鱼账号数量。
	AccountCount int `json:"account_count"`
	// AccountLimit 与 MaxAccounts 相同，便于前端明确读到账号上限。
	AccountLimit int `json:"account_limit"`
}

// activationRequest 是激活/更新授权码的请求 DTO。
type activationRequest struct {
	// Code 是作者签发的离线授权码，形如 XYLIC1.xxx.yyy。
	Code string `json:"code"`
}

// mountLicense 注册离线授权状态查询、激活与移除接口。
func (s *Server) mountLicense(r chi.Router) {
	r.Get("/api/v1/license", s.getLicenseStatus)
	r.Post("/api/v1/license/activate", s.activateLicense)
	r.Delete("/api/v1/license", s.clearLicense)
}

// licenseStatus 组装当前授权快照与账号数量。
func (s *Server) licenseStatus(r *http.Request) licenseStatusResponse {
	snapshot := license.Active().ActiveSnapshot()
	resp := licenseStatusResponse{Snapshot: snapshot, AccountLimit: snapshot.MaxAccounts}
	if sess := auth.SessionFromContext(r.Context()); sess != nil && s.applications != nil {
		if service := s.accountSummaryApplication(); service != nil {
			if ids, err := service.ListOwnedIDs(r.Context(), sess.UserID); err == nil {
				resp.AccountCount = len(ids)
			}
		}
	}
	return resp
}

// getLicenseStatus 返回当前设备的套餐、到期时间、设备码与账号用量。
func (s *Server) getLicenseStatus(w http.ResponseWriter, r *http.Request) {
	if license.Active() == nil {
		writeErr(w, http.StatusServiceUnavailable, "授权服务未初始化")
		return
	}
	writeJSON(w, http.StatusOK, s.licenseStatus(r))
}

// activateLicense 校验并保存离线授权码，成功后立即生效。
func (s *Server) activateLicense(w http.ResponseWriter, r *http.Request) {
	manager := license.Active()
	if manager == nil {
		writeErr(w, http.StatusServiceUnavailable, "授权服务未初始化")
		return
	}
	var req activationRequest
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Code) == "" {
		writeErr(w, http.StatusBadRequest, "请粘贴完整的授权码")
		return
	}
	if err := manager.Activate(r.Context(), req.Code); err != nil {
		if isLicenseInputError(err) {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		writeInternalErr(w, r, http.StatusInternalServerError, err.Error(), err)
		return
	}
	writeJSON(w, http.StatusOK, s.licenseStatus(r))
}

// clearLicense 移除本机已保存的授权码，立即回落免费版。
func (s *Server) clearLicense(w http.ResponseWriter, r *http.Request) {
	manager := license.Active()
	if manager == nil {
		writeErr(w, http.StatusServiceUnavailable, "授权服务未初始化")
		return
	}
	if err := manager.Clear(r.Context()); err != nil {
		writeInternalErr(w, r, http.StatusInternalServerError, "移除授权失败", err)
		return
	}
	writeJSON(w, http.StatusOK, s.licenseStatus(r))
}

// isLicenseInputError 判断错误是否属于用户可修正的授权码问题。
func isLicenseInputError(err error) bool {
	return errors.Is(err, license.ErrInvalidFormat) ||
		errors.Is(err, license.ErrInvalidSignature) ||
		errors.Is(err, license.ErrDeviceMismatch) ||
		errors.Is(err, license.ErrExpired) ||
		errors.Is(err, license.ErrUnsupportedVersion)
}
