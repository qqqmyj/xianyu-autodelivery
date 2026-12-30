package notify

import (
	"context"
	"strconv"
	"strings"
	"time"
)

// criticalNotifyEvents 是即使在免打扰时段也必须送达的紧急事件类型。
var criticalNotifyEvents = map[string]bool{
	EventManualInterventionRequired: true,
	EventAccountOffline:             true,
	EventSecurityVerification:       true,
	EventSystemError:                true,
}

// notificationLevelRank 返回通知级别权重；未知级别按 info 处理。
func notificationLevelRank(level string) int {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "warn", "warning":
		return 2
	case "error", "critical":
		return 3
	default:
		return 1
	}
}

// parseHHMM 解析 HH:MM 格式的本地时刻，返回当天分钟数；非法返回 -1。
func parseHHMM(value string) int {
	parts := strings.Split(strings.TrimSpace(value), ":")
	if len(parts) != 2 {
		return -1
	}
	hour, err1 := strconv.Atoi(parts[0])
	minute, err2 := strconv.Atoi(parts[1])
	if err1 != nil || err2 != nil || hour < 0 || hour > 23 || minute < 0 || minute > 59 {
		return -1
	}
	return hour*60 + minute
}

// quietHoursActive 判断当前北京时间是否落在免打扰时段；支持跨零点时段。
func quietHoursActive(now time.Time, start, end string) bool {
	from, to := parseHHMM(start), parseHHMM(end)
	if from < 0 || to < 0 || from == to {
		return false
	}
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	local := now.In(loc)
	current := local.Hour()*60 + local.Minute()
	if from < to {
		return current >= from && current < to
	}
	return current >= from || current < to
}

// shouldSuppress 根据系统设置中的通知分级与免打扰时段判断是否抑制本条通知。
func (n *Notifier) shouldSuppress(ctx context.Context, ev NotificationEvent) bool {
	if n == nil || n.repository == nil {
		return false
	}
	get := func(key string) string {
		value, err := n.repository.GetSetting(ctx, key)
		if err != nil {
			return ""
		}
		return strings.TrimSpace(value)
	}
	if minLevel := get("notify_min_level"); minLevel != "" {
		if notificationLevelRank(ev.Level) < notificationLevelRank(minLevel) {
			return true
		}
	}
	if !criticalNotifyEvents[ev.Type] && get("notify_quiet_enabled") == "true" {
		if quietHoursActive(time.Now(), get("notify_quiet_start"), get("notify_quiet_end")) {
			return true
		}
	}
	return false
}
