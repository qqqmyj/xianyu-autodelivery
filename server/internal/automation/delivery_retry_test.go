package automation

import (
	"testing"

	"xianyu-go/internal/db"
)

// TestClassifyDeliveryFailure 验证常见失败原因被归入正确分类且自动重试判定符合预期。
func TestClassifyDeliveryFailure(t *testing.T) {
	cases := []struct {
		name      string
		status    string
		message   string
		wantKey   string
		wantRetry bool
	}{
		{"待核对一律不确定", "needs_review", "动作已执行但检查点保存失败", "uncertain", false},
		{"结果不确定关键词", "failed", "向卡密接口请求的结果不确定，已停止自动补发", "uncertain", false},
		{"无重试前缀", "failed", db.NoRetryErrorPrefix + " 库存接口错误", "uncertain", false},
		{"敏感词风控", "failed", "确认发货文本命中平台敏感词审核", "risk", false},
		{"库存不足", "failed", "卡密库存不足，无法完成发货", "stock", false},
		{"规则停用", "failed", "规则不存在或已停用", "rule", false},
		{"网络超时", "failed", "请求超时：context deadline exceeded", "network", true},
		{"账号离线", "failed", "当前没有可用 WebSocket 连接", "network", true},
		{"未知错误", "failed", "未知的内部错误", "other", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			key, label, retry := ClassifyDeliveryFailure(tc.status, tc.message)
			if key != tc.wantKey || label == "" || retry != tc.wantRetry {
				t.Fatalf("ClassifyDeliveryFailure(%q,%q) = (%q,%q,%v)，期望 key=%q retry=%v", tc.status, tc.message, key, label, retry, tc.wantKey, tc.wantRetry)
			}
		})
	}
}

// TestDeliveryRetryAllowed 验证只有未执行外部动作且非结果不确定的失败运行才允许重试。
func TestDeliveryRetryAllowed(t *testing.T) {
	if got := DeliveryRetryAllowed("failed", 0, 0, "请求超时", true); len(got) != 2 || got[0] != "retry" {
		t.Fatalf("可重试失败应允许 retry 与 ignore，实际 %v", got)
	}
	blocked := []struct {
		status        string
		actionStarted int
		sent          int
		message       string
		auto          bool
	}{
		{"needs_review", 0, 0, "请人工核对", true},
		{"failed", 1, 0, "请求超时", true},
		{"failed", 0, 1, "请求超时", true},
		{"failed", 0, 0, db.NoRetryErrorPrefix + " 卡密接口结果不确定", true},
		{"failed", 0, 0, "命中敏感词", false},
	}
	for _, tc := range blocked {
		got := DeliveryRetryAllowed(tc.status, tc.actionStarted, tc.sent, tc.message, tc.auto)
		if len(got) != 1 || got[0] != "ignore" {
			t.Fatalf("不可重试场景应只允许 ignore，实际 %v（%+v）", got, tc)
		}
	}
}

// TestBuildDeliveryRetryCenterView 验证分类计数与汇总统计。
func TestBuildDeliveryRetryCenterView(t *testing.T) {
	runs := []db.DeliveryRetryRun{
		{RunID: 1, Status: "failed", AttemptCount: 1, ErrorMessage: "请求超时", NextRetryAt: 123},
		{RunID: 2, Status: "failed", AttemptCount: 3, ErrorMessage: "连接被重置"},
		{RunID: 3, Status: "needs_review", ActionStarted: 1, ErrorMessage: "动作结果不确定"},
		{RunID: 4, Status: "failed", AttemptCount: 0, ErrorMessage: "命中平台敏感词审核"},
		{RunID: 5, Status: "failed", AttemptCount: 2, ErrorMessage: "卡密库存不足"},
	}
	view := BuildDeliveryRetryCenterView(runs)
	if view.MaxAttempts != db.DeliveryRetryMaxAttempts || len(view.Rows) != 5 {
		t.Fatalf("视图基础字段异常: %+v", view)
	}
	stats := view.Stats
	if stats.Total != 5 || stats.Retrying != 1 || stats.Exhausted != 1 || stats.NeedsReview != 1 || stats.Deterministic != 2 {
		t.Fatalf("统计不符合预期: %+v", stats)
	}
	counts := map[string]int{}
	for _, c := range stats.ByCategory {
		counts[c.Key] = c.Count
	}
	if counts["network"] != 2 || counts["uncertain"] != 1 || counts["risk"] != 1 || counts["stock"] != 1 || counts["rule"] != 0 || counts["other"] != 0 {
		t.Fatalf("分类计数不符合预期: %+v", counts)
	}
	if len(stats.ByCategory) != len(deliveryRetryCategoryOrder) {
		t.Fatalf("分类顺序条目数应为固定 6 项，实际 %d", len(stats.ByCategory))
	}
	if rows := view.Rows; len(rows[0].Allowed) != 2 || rows[0].Allowed[0] != "retry" || rows[2].Allowed[0] != "ignore" {
		t.Fatalf("允许操作不符合预期: %+v / %+v", rows[0].Allowed, rows[2].Allowed)
	}
}
