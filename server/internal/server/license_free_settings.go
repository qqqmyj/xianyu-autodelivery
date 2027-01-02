package server

import (
	automationapp "xianyu-go/internal/application/automation"
	"xianyu-go/internal/license"
)

// applyFreePlanAccountTasks 在免费版下把收费自动任务开关按「关闭」展示。
// 仅影响返回给客户端的视图，不修改数据库；升级到 Pro / Max 后原有配置自动恢复。
func applyFreePlanAccountTasks(settings automationapp.AccountTaskSettings) automationapp.AccountTaskSettings {
	if license.HasFeature(license.FeatureAutoTasks) {
		return settings
	}
	settings.AutoRateEnabled = false
	settings.AutoFlowerEnabled = false
	settings.AutoReceiveFlowerEnabled = false
	settings.AutoPolishEnabled = false
	// 感谢回复属于自动化任务能力，免费版同样按关闭展示。
	settings.FlowerThanksEnabled = false
	settings.RateThanksEnabled = false
	settings.RemindConfirmEnabled = false
	return settings
}

// applyFreePlanAIReply 在免费版下把 AI 回复相关开关按「关闭」展示。
func applyFreePlanAIReply(resp aiReplySettingsResponse) aiReplySettingsResponse {
	if license.HasFeature(license.FeatureAI) {
		return resp
	}
	resp.AIEnabled = false
	resp.AutoAdjustPriceEnabled = false
	resp.AIOmniEnabled = false
	return resp
}

// applyFreePlanNotificationChannels 在免费版下把外部消息提醒渠道按「关闭」展示。
func applyFreePlanNotificationChannels(channels []notificationChannelResponse) []notificationChannelResponse {
	if license.HasFeature(license.FeatureNotify) {
		return channels
	}
	for i := range channels {
		channels[i].Enabled = false
	}
	return channels
}
