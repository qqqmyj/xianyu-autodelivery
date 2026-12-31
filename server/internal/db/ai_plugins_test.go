package db

import (
	"context"
	"strings"
	"testing"
)

// TestAIPluginsLifecycle 验证预置插件幂等初始化、启停、自定义插件加解密与删除。
func TestAIPluginsLifecycle(t *testing.T) {
	t.Setenv("XIANYU_DATA_KEY", "ai-plugin-test-key")
	store, _ := newAgentReplyTestStore(t)
	ctx := context.Background()
	owner, err := store.Users.GetByUsername(ctx, "agent-owner")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.AIPlugins.EnsureBuiltins(ctx, owner.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.AIPlugins.EnsureBuiltins(ctx, owner.ID); err != nil {
		t.Fatal(err)
	}
	rows, err := store.AIPlugins.List(ctx, owner.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != len(AIPluginBuiltins) {
		t.Fatalf("预置插件数量 = %d, want %d", len(rows), len(AIPluginBuiltins))
	}
	var weatherID int64
	for _, row := range rows {
		if row.Code == "weather_query" {
			weatherID = row.ID
			if !row.Enabled || !row.IsBuiltin {
				t.Fatalf("天气插件默认应启用且为预置: %+v", row)
			}
		}
	}
	if weatherID <= 0 {
		t.Fatal("未初始化天气插件")
	}
	if err := store.AIPlugins.SetEnabled(ctx, owner.ID, weatherID, false); err != nil {
		t.Fatal(err)
	}
	enabled, err := store.AIPlugins.ListEnabled(ctx, owner.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range enabled {
		if row.ID == weatherID {
			t.Fatal("已关闭的天气插件不应出现在启用列表中")
		}
	}

	row := &AIPluginRow{
		UserID: owner.ID, Code: "custom_weather", Name: "自定义天气",
		Description: "测试自定义插件", Endpoint: "https://example.com/{{city}}",
		Method: "GET", Params: []AIPluginParam{{Name: "city", Type: "string", Required: true}},
		APIKey: "secret-123", Enabled: true,
	}
	if err := store.AIPlugins.Save(ctx, row, false); err != nil {
		t.Fatal(err)
	}
	if row.ID <= 0 {
		t.Fatal("保存后未回读主键")
	}
	var storedKey string
	if err := store.DB.QueryRowContext(ctx, `SELECT api_key FROM ai_plugins WHERE id=?`, row.ID).Scan(&storedKey); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(storedKey, "secret-123") {
		t.Fatal("插件密钥不应明文落库")
	}
	got, err := store.AIPlugins.Get(ctx, owner.ID, row.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.APIKey != "secret-123" || !got.APIKeyConfigured {
		t.Fatalf("读回密钥失败: %q configured=%v", got.APIKey, got.APIKeyConfigured)
	}
	got.APIKey = ""
	if err := store.AIPlugins.Save(ctx, got, false); err != nil {
		t.Fatal(err)
	}
	again, err := store.AIPlugins.Get(ctx, owner.ID, row.ID)
	if err != nil {
		t.Fatal(err)
	}
	if again.APIKey != "secret-123" {
		t.Fatal("更新插件时未保留原密钥")
	}
	if err := store.AIPlugins.Save(ctx, again, true); err != nil {
		t.Fatal(err)
	}
	cleared, err := store.AIPlugins.Get(ctx, owner.ID, row.ID)
	if err != nil {
		t.Fatal(err)
	}
	if cleared.APIKeyConfigured {
		t.Fatal("清除密钥后仍显示已配置")
	}
	if err := store.AIPlugins.Delete(ctx, owner.ID, row.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.AIPlugins.Get(ctx, owner.ID, row.ID); err == nil {
		t.Fatal("删除后仍可读取插件")
	}
}
