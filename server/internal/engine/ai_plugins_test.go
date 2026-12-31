package engine

import (
	"context"
	"os"
	"strings"
	"testing"

	"xianyu-go/internal/db"
)

// TestAIPluginToolSpecs 验证插件工具定义与必填参数映射。
func TestAIPluginToolSpecs(t *testing.T) {
	plugins := []db.AIPluginRow{
		{
			Code: "express_query", Name: "快递查询", Description: "根据单号查询物流",
			Params: []db.AIPluginParam{
				{Name: "tracking_no", Type: "string", Description: "快递单号", Required: true},
				{Name: "verbose", Type: "boolean", Description: "是否详细", Required: false},
			},
		},
	}
	specs := aiToolSpecs(plugins)
	if len(specs) != 4 {
		t.Fatalf("工具数量 = %d, want 4", len(specs))
	}
	last := specs[3]
	if last.Name != "plugin_express_query" {
		t.Fatalf("工具名 = %q", last.Name)
	}
	required, ok := last.Parameters["required"].([]string)
	if !ok || len(required) != 1 || required[0] != "tracking_no" {
		t.Fatalf("必填参数映射错误: %#v", last.Parameters["required"])
	}
}

// TestBuiltinPluginCalculations 验证内置时间、计算与天气码映射。
func TestBuiltinPluginCalculations(t *testing.T) {
	timeFact, err := pluginCurrentTime("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	tm := timeFact.(map[string]any)
	if tm["timezone"] != "Asia/Shanghai" || !strings.Contains(tm["date"].(string), "-") {
		t.Fatalf("时间插件结果异常: %#v", tm)
	}

	calcFact, err := pluginCalculator("(128+32)*0.85-10%")
	if err != nil {
		t.Fatal(err)
	}
	calc := calcFact.(map[string]any)
	if got := calc["result"].(float64); got < 135.9 || got > 136.1 {
		t.Fatalf("计算结果 = %v, want 136", got)
	}
	if _, err := pluginCalculator("1/0"); err == nil {
		t.Fatal("除零应返回错误")
	}
	if _, err := pluginCalculator("__import__('os')"); err == nil {
		t.Fatal("非法表达式应被拒绝")
	}
	if weatherCodeCN(0) != "晴" || weatherCodeCN(95) != "雷阵雨" {
		t.Fatal("天气码映射异常")
	}
}

// TestHTTPPluginTemplateAndSSRFGuard 验证模板占位符与内网地址拦截。
func TestHTTPPluginTemplateAndSSRFGuard(t *testing.T) {
	rendered := renderPluginTemplate("https://api.example.com/q?city={{city}}&k={{api_key}}",
		map[string]any{"city": "北京"}, "my-secret", true)
	if !strings.Contains(rendered, "city=%E5%8C%97%E4%BA%AC") || !strings.Contains(rendered, "k=my-secret") {
		t.Fatalf("模板渲染结果异常: %s", rendered)
	}
	data := map[string]any{"data": map[string]any{"result": map[string]any{"temp": 26}}}
	value, ok := extractPluginResultPath(data, "data.result")
	if !ok {
		t.Fatal("结果路径提取失败")
	}
	if value.(map[string]any)["temp"] != 26 {
		t.Fatalf("结果路径提取错误: %#v", value)
	}
	if _, ok := extractPluginResultPath(data, "data.missing"); ok {
		t.Fatal("不存在的路径应返回 false")
	}

	plugin := db.AIPluginRow{
		Name: "内网探测", Kind: "http", Method: "GET",
		Endpoint: "http://127.0.0.1:59188/api/v1/health",
	}
	fact := executeAIPluginTool(context.Background(), plugin, nil)
	if !strings.Contains(fact, `"ok":false`) {
		t.Fatalf("内网地址应被安全策略拦截: %s", fact)
	}
}

// TestBuiltinPluginsLive 在显式开启环境变量时验证联网预置插件的真实返回。
func TestBuiltinPluginsLive(t *testing.T) {
	if os.Getenv("XIANYU_LIVE_PLUGIN_TEST") != "1" {
		t.Skip("需要 XIANYU_LIVE_PLUGIN_TEST=1 才运行联网验证")
	}
	ctx := context.Background()
	weather, err := runBuiltinPlugin(ctx, "weather", map[string]any{"city": "北京", "days": 1})
	if err != nil {
		t.Fatalf("天气插件失败: %v", err)
	}
	if !strings.Contains(weather.(map[string]any)["city"].(string), "北京") {
		t.Fatalf("天气城市异常: %#v", weather)
	}
	fx, err := runBuiltinPlugin(ctx, "exchange", map[string]any{"amount": 100, "from": "USD", "to": "CNY"})
	if err != nil {
		t.Fatalf("汇率插件失败: %v", err)
	}
	if fx.(map[string]any)["converted"].(float64) <= 0 {
		t.Fatalf("汇率结果异常: %#v", fx)
	}
	ip, err := runBuiltinPlugin(ctx, "ipinfo", nil)
	if err != nil {
		t.Fatalf("IP 插件失败: %v", err)
	}
	if ip.(map[string]any)["ip"] == "" {
		t.Fatalf("IP 结果异常: %#v", ip)
	}
	aq, err := runBuiltinPlugin(ctx, "airquality", map[string]any{"city": "北京"})
	if err != nil {
		t.Fatalf("空气质量插件失败: %v", err)
	}
	if aq.(map[string]any)["aqi_level"] == "" {
		t.Fatalf("空气质量结果异常: %#v", aq)
	}
	hd, err := runBuiltinPlugin(ctx, "holidays", map[string]any{"year": 2026})
	if err != nil {
		t.Fatalf("节假日插件失败: %v", err)
	}
	if len(hd.(map[string]any)["holidays"].([]map[string]any)) == 0 {
		t.Fatalf("节假日结果异常: %#v", hd)
	}
}
