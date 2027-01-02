package server

import (
	"net/http"
	"strings"

	"xianyu-go/internal/license"
)

// licenseFeatureForRequest 根据请求路径与方法判断需要哪个商业版功能；空字符串表示免费功能。
func licenseFeatureForRequest(r *http.Request) string {
	if r == nil {
		return ""
	}
	p := r.URL.Path
	// AI 智能回复、试问、从聊天记录学习、模型配置、插件与审计均属于 Pro 功能。
	switch {
	case strings.HasPrefix(p, "/api/v1/ai-"),
		strings.HasPrefix(p, "/api/v1/settings/ai-"),
		strings.HasPrefix(p, "/api/v1/agent-replies"),
		strings.HasPrefix(p, "/ai-models"),
		strings.HasPrefix(p, "/ai-test"),
		strings.Contains(p, "/ai-settings"):
		return license.FeatureAI
	// AI 回复设置写入属于 Pro 功能；读取允许（免费版按关闭展示）。
	case (strings.Contains(p, "/ai-reply-settings") || strings.Contains(p, "/settings/ai-reply")) &&
		(r.Method == http.MethodPut || r.Method == http.MethodPost || r.Method == http.MethodDelete):
		return license.FeatureAI
	// 飞书渠道、应用绑定等写入属于 Pro 功能；读取允许（免费版按关闭展示）。
	case (strings.HasPrefix(p, "/api/v1/notifications/") ||
		strings.HasPrefix(p, "/notification-channels") ||
		strings.HasPrefix(p, "/message-notifications")) &&
		r.Method != http.MethodGet:
		return license.FeatureNotify
	// 自动评价、自动求花与每日擦亮的配置/手动执行属于 Pro 功能，读取仍允许。
	case (strings.HasPrefix(p, "/api/account-tasks") || strings.HasPrefix(p, "/api/v1/account-tasks")) &&
		(r.Method == http.MethodPut || r.Method == http.MethodPost):
		return license.FeatureAutoTasks
	// 账单统计（订单分析 / 销售统计）属于 Pro 功能；基础仪表盘概览保持免费。
	case (strings.HasPrefix(p, "/analytics/") || strings.HasPrefix(p, "/api/v1/analytics/")) &&
		!strings.HasSuffix(p, "/dashboard"):
		return license.FeatureBilling
	}
	return ""
}

// licenseFeatureGate 在授权生效时拦截未授权套餐的 Pro 功能请求。
func (s *Server) licenseFeatureGate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		feature := licenseFeatureForRequest(r)
		if feature == "" || license.HasFeature(feature) {
			next.ServeHTTP(w, r)
			return
		}
		message := license.UpgradeMessage(feature)
		plan := license.TierFree
		if manager := license.Active(); manager != nil {
			plan = manager.ActiveSnapshot().Plan
		}
		writeJSON(w, http.StatusForbidden, map[string]any{
			"code":    "license_required",
			"error":   message,
			"message": message,
			"feature": feature,
			"plan":    plan,
		})
	})
}
