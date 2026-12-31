package engine

import (
	"context"
	"strings"
	"testing"
)

// TestExtraBuiltinPluginsLocal 验证新增本地预置插件的计算准确性与输入防护。
func TestExtraBuiltinPluginsLocal(t *testing.T) {
	ctx := context.Background()

	// 单位换算：斤→克、厘米→尺、摄氏度→华氏度
	u, err := runBuiltinPlugin(ctx, "units", map[string]any{"value": 1.5, "from": "斤", "to": "克"})
	if err != nil || u.(map[string]any)["result"].(float64) != 750 {
		t.Fatalf("斤→克换算失败: %v %#v", err, u)
	}
	u, err = runBuiltinPlugin(ctx, "units", map[string]any{"value": 100, "from": "℃", "to": "℉"})
	if err != nil || u.(map[string]any)["result"].(float64) != 212 {
		t.Fatalf("温度换算失败: %v %#v", err, u)
	}
	if _, err := runBuiltinPlugin(ctx, "units", map[string]any{"value": 1, "from": "斤", "to": "米"}); err == nil {
		t.Fatal("不同量纲应拒绝换算")
	}

	// 快递单号识别
	ex, err := runBuiltinPlugin(ctx, "express", map[string]any{"tracking_no": "SF1234567890123"})
	if err != nil {
		t.Fatal(err)
	}
	matches := ex.(map[string]any)["matches"].([]map[string]any)
	if len(matches) == 0 || matches[0]["company"] != "顺丰速运" {
		t.Fatalf("顺丰单号识别失败: %#v", ex)
	}
	if _, err := runBuiltinPlugin(ctx, "express", map[string]any{"tracking_no": "bad/no"}); err == nil {
		t.Fatal("非法单号应被拒绝")
	}

	// 文本处理
	tx, err := runBuiltinPlugin(ctx, "texttools", map[string]any{"text": "商品 价格 99元", "action": "extract_numbers"})
	if err != nil {
		t.Fatal(err)
	}
	nums := tx.(map[string]any)["numbers"].([]string)
	if len(nums) != 1 || nums[0] != "99" {
		t.Fatalf("数字提取失败: %#v", tx)
	}

	// 随机选择
	rd, err := runBuiltinPlugin(ctx, "random", map[string]any{"items": "A,B,C", "sides": 6, "min": 10, "max": 12})
	if err != nil {
		t.Fatal(err)
	}
	rm := rd.(map[string]any)
	if rm["total"] != 3 || rm["sides"] != 6 || rm["dice"].(int64) < 1 || rm["dice"].(int64) > 6 {
		t.Fatalf("随机选择结果异常: %#v", rm)
	}
	if n := rm["number"].(int); n < 10 || n > 12 {
		t.Fatalf("固定区间随机结果异常: %#v", rm)
	}

	// 进制与时间戳
	bs, err := runBuiltinPlugin(ctx, "baseutil", map[string]any{"value": "FF", "from_base": 16, "to_base": 2})
	if err != nil {
		t.Fatal(err)
	}
	if bs.(map[string]any)["result"] != "11111111" {
		t.Fatalf("进制转换失败: %#v", bs)
	}
	bs, err = runBuiltinPlugin(ctx, "baseutil", map[string]any{"unix": 1700000000})
	if err != nil || !strings.Contains(bs.(map[string]any)["beijing_time"].(string), "2023-") {
		t.Fatalf("时间戳转换失败: %v %#v", err, bs)
	}

	// 日期计算
	dc, err := runBuiltinPlugin(ctx, "datecalc", map[string]any{"birth_date": "2000-05-20", "target_date": "2030-01-01"})
	if err != nil {
		t.Fatal(err)
	}
	info := dc.(map[string]any)["birth_info"].(map[string]any)
	if info["constellation"] != "金牛座" || info["zodiac"] != "龙" {
		t.Fatalf("星座生肖计算失败: %#v", info)
	}
	if dc.(map[string]any)["countdown"].(map[string]any)["target_date"] != "2030-01-01" {
		t.Fatalf("倒计时结果异常: %#v", dc)
	}

	// 节假日单日判断
	hd, err := runBuiltinPlugin(ctx, "holidays", map[string]any{"date": "2026-10-01"})
	if err != nil {
		t.Fatal(err)
	}
	hm := hd.(map[string]any)
	if hm["is_holiday"] != true || hm["holiday"] != "国庆节" {
		t.Fatalf("节假日判断失败: %#v", hm)
	}
}
