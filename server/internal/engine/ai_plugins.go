package engine

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"xianyu-go/internal/db"
	"xianyu-go/internal/llmclient"
	"xianyu-go/internal/netguard"
)

const (
	// aiPluginMaxTools 限制单次 AI 请求注册的工具总数，避免超出模型上限。
	aiPluginMaxTools = 24
	// aiPluginTimeout 是单个插件一次执行的超时。
	aiPluginTimeout = 10 * time.Second
	// aiPluginMaxResponse 限制插件 HTTP 响应读取上限，防止超大响应拖慢回复。
	aiPluginMaxResponse = 64 * 1024
	// aiPluginMaxFactLength 限制回传给模型的插件事实长度。
	aiPluginMaxFactLength = 4000
)

// aiPluginHTTPClient 强制只访问公网地址，防止自定义插件探测本机或内网服务。
var aiPluginHTTPClient = netguard.PublicHTTPClient(aiPluginTimeout)

// aiPluginToolName 将插件 code 映射为模型工具名，避免与内置事实工具冲突。
func aiPluginToolName(code string) string {
	return "plugin_" + code
}

// aiPluginToolSpecs 将已启用的插件转换为 Function Calling 工具定义。
func aiPluginToolSpecs(plugins []db.AIPluginRow) []llmclient.ToolSpec {
	out := make([]llmclient.ToolSpec, 0, len(plugins)+3)
	if len(plugins) > aiPluginMaxTools {
		plugins = plugins[:aiPluginMaxTools]
	}
	for _, plugin := range plugins {
		code := strings.TrimSpace(plugin.Code)
		if code == "" {
			continue
		}
		props := map[string]any{}
		required := make([]string, 0)
		for _, param := range plugin.Params {
			name := strings.TrimSpace(param.Name)
			if name == "" {
				continue
			}
			paramType := strings.ToLower(strings.TrimSpace(param.Type))
			switch paramType {
			case "integer", "number", "boolean":
			default:
				paramType = "string"
			}
			props[name] = map[string]any{
				"type":        paramType,
				"description": strings.TrimSpace(param.Description),
			}
			if param.Required {
				required = append(required, name)
			}
		}
		schema := map[string]any{
			"type":                 "object",
			"properties":           props,
			"additionalProperties": false,
		}
		if len(required) > 0 {
			schema["required"] = required
		}
		desc := strings.TrimSpace(plugin.Description)
		if desc == "" {
			desc = "调用「" + plugin.Name + "」插件获取实时信息。"
		}
		out = append(out, llmclient.ToolSpec{
			Name:        aiPluginToolName(code),
			Description: desc,
			Parameters:  schema,
		})
	}
	return out
}

// ExecuteAIPluginForTest 供管理后台试运行插件，复用与真实 AI 回复相同的执行器。
func ExecuteAIPluginForTest(ctx context.Context, plugin db.AIPluginRow, args map[string]any) string {
	return executeAIPluginTool(ctx, plugin, args)
}

// executeAIPluginTool 执行一个已启用的插件，返回紧凑 JSON 事实字符串。
func executeAIPluginTool(ctx context.Context, plugin db.AIPluginRow, args map[string]any) string {
	if args == nil {
		args = map[string]any{}
	}
	var fact any
	var err error
	if plugin.Kind == "builtin" || plugin.BuiltinKey != "" {
		fact, err = runBuiltinPlugin(ctx, plugin.BuiltinKey, args)
	} else {
		fact, err = runHTTPPlugin(ctx, plugin, args)
	}
	if err != nil {
		return marshalAIToolFact(map[string]any{
			"plugin":  plugin.Name,
			"ok":      false,
			"error":   err.Error(),
		})
	}
	return marshalAIToolFact(map[string]any{
		"plugin": plugin.Name,
		"ok":     true,
		"result": fact,
	})
}

// runBuiltinPlugin 分发预置插件实现。
func runBuiltinPlugin(ctx context.Context, key string, args map[string]any) (any, error) {
	switch key {
	case "weather":
		return pluginWeather(ctx, pluginString(args, "city"), pluginInt(args, "days", 1))
	case "time":
		return pluginCurrentTime(pluginString(args, "timezone"))
	case "calculator":
		return pluginCalculator(pluginString(args, "expression"))
	case "exchange":
		return pluginExchange(ctx, pluginFloat(args, "amount"), pluginString(args, "from"), pluginString(args, "to"))
	case "ipinfo":
		return pluginIPInfo(ctx)
	case "holidays":
		return pluginHolidays(ctx, pluginInt(args, "year", 0), pluginString(args, "date"))
	case "airquality":
		return pluginAirQuality(ctx, pluginString(args, "city"))
	case "units":
		return pluginUnitConvert(pluginFloat(args, "value"), pluginString(args, "from"), pluginString(args, "to"))
	case "datecalc":
		return pluginDateCalc(pluginString(args, "date"), pluginString(args, "target_date"), pluginString(args, "birth_date"))
	case "express":
		return pluginExpressDetect(pluginString(args, "tracking_no"))
	case "texttools":
		return pluginTextTools(pluginString(args, "text"), pluginString(args, "action"))
	case "random":
		return pluginRandomPick(pluginString(args, "items"), pluginInt(args, "sides", 0),
			pluginInt(args, "min", 0), pluginInt(args, "max", 0))
	case "baseutil":
		return pluginBaseUtil(pluginString(args, "value"), pluginInt(args, "from_base", 10),
			pluginInt(args, "to_base", 10), pluginInt64(args, "unix", 0))
	default:
		return nil, fmt.Errorf("未知预置插件：%s", key)
	}
}

// pluginString 从工具参数中取字符串。
func pluginString(args map[string]any, key string) string {
	v, ok := args[key]
	if !ok || v == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(v))
}

// pluginInt 从工具参数中取整数，缺省时返回默认值。
func pluginInt(args map[string]any, key string, fallback int) int {
	v, ok := args[key]
	if !ok || v == nil {
		return fallback
	}
	n, err := strconv.Atoi(strings.TrimSpace(fmt.Sprint(v)))
	if err != nil {
		return fallback
	}
	return n
}

// pluginInt64 从工具参数中取 64 位整数。
func pluginInt64(args map[string]any, key string, fallback int64) int64 {
	v, ok := args[key]
	if !ok || v == nil {
		return fallback
	}
	n, err := strconv.ParseInt(strings.TrimSpace(fmt.Sprint(v)), 10, 64)
	if err != nil {
		return fallback
	}
	return n
}

// pluginFloat 从工具参数中取浮点数。
func pluginFloat(args map[string]any, key string) float64 {
	v, ok := args[key]
	if !ok || v == nil {
		return 0
	}
	f, err := strconv.ParseFloat(strings.TrimSpace(fmt.Sprint(v)), 64)
	if err != nil {
		return 0
	}
	return f
}

// pluginGetJSON 使用公网受限客户端请求一个公开 JSON 接口并解码；429/5xx 短暂重试一次。
func pluginGetJSON(ctx context.Context, rawURL string, out any) error {
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") {
		return errors.New("插件地址无效")
	}
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(600 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return err
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("User-Agent", "XianyuAutoDelivery/1.0")
		resp, err := aiPluginHTTPClient.Do(req)
		if err != nil {
			return fmt.Errorf("插件网络请求失败：%v", err)
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, aiPluginMaxResponse))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			if attempt == 0 {
				continue
			}
			return fmt.Errorf("插件服务返回 HTTP %d", resp.StatusCode)
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return fmt.Errorf("插件服务返回 HTTP %d", resp.StatusCode)
		}
		if readErr != nil {
			return readErr
		}
		if err := json.Unmarshal(body, out); err != nil {
			return errors.New("插件返回数据格式无法解析")
		}
		return nil
	}
	return errors.New("插件服务暂时不可用")
}

// weatherCodeCN 将 Open-Meteo WMO 天气码转成中文描述。
func weatherCodeCN(code int) string {
	switch code {
	case 0:
		return "晴"
	case 1, 2:
		return "多云"
	case 3:
		return "阴"
	case 45, 48:
		return "有雾"
	case 51, 53, 55, 56, 57:
		return "毛毛雨"
	case 61, 63, 65, 66, 67:
		return "下雨"
	case 71, 73, 75, 77:
		return "下雪"
	case 80, 81, 82:
		return "阵雨"
	case 85, 86:
		return "阵雪"
	case 95:
		return "雷阵雨"
	case 96, 99:
		return "雷阵雨伴冰雹"
	default:
		return "天气变化"
	}
}

// pluginWeather 通过 Open-Meteo 免费接口查询城市实时天气与短期预报。
func pluginWeather(ctx context.Context, city string, days int) (any, error) {
	city = strings.TrimSpace(city)
	if city == "" {
		return nil, errors.New("请提供城市名称")
	}
	if days < 1 || days > 3 {
		days = 1
	}
	var geo struct {
		Results []struct {
			Name     string  `json:"name"`
			Country  string  `json:"country"`
			Admin1   string  `json:"admin1"`
			Latitude float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"results"`
	}
	geoURL := "https://geocoding-api.open-meteo.com/v1/search?name=" + url.QueryEscape(city) + "&count=1&language=zh&format=json"
	if err := pluginGetJSON(ctx, geoURL, &geo); err != nil {
		return nil, err
	}
	if len(geo.Results) == 0 {
		return nil, fmt.Errorf("未找到城市「%s」", city)
	}
	loc := geo.Results[0]
	forecastURL := fmt.Sprintf("https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f"+
		"&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation"+
		"&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=%d",
		loc.Latitude, loc.Longitude, days)
	var fc struct {
		Timezone string `json:"timezone"`
		Current  struct {
			Time             string  `json:"time"`
			Temperature      float64 `json:"temperature_2m"`
			Apparent         float64 `json:"apparent_temperature"`
			Humidity         int     `json:"relative_humidity_2m"`
			WeatherCode      int     `json:"weather_code"`
			WindSpeed        float64 `json:"wind_speed_10m"`
			Precipitation    float64 `json:"precipitation"`
		} `json:"current"`
		Daily struct {
			Time         []string  `json:"time"`
			Max          []float64 `json:"temperature_2m_max"`
			Min          []float64 `json:"temperature_2m_min"`
			WeatherCodes []int     `json:"weather_code"`
		} `json:"daily"`
	}
	if err := pluginGetJSON(ctx, forecastURL, &fc); err != nil {
		return nil, err
	}
	daily := make([]map[string]any, 0, len(fc.Daily.Time))
	for i, date := range fc.Daily.Time {
		item := map[string]any{"date": date}
		if i < len(fc.Daily.Max) {
			item["high_c"] = fc.Daily.Max[i]
		}
		if i < len(fc.Daily.Min) {
			item["low_c"] = fc.Daily.Min[i]
		}
		if i < len(fc.Daily.WeatherCodes) {
			item["weather"] = weatherCodeCN(fc.Daily.WeatherCodes[i])
		}
		daily = append(daily, item)
	}
	return map[string]any{
		"city":     loc.Name,
		"region":   strings.TrimSpace(loc.Admin1 + " " + loc.Country),
		"timezone": fc.Timezone,
		"observed_at": fc.Current.Time,
		"current": map[string]any{
			"weather":         weatherCodeCN(fc.Current.WeatherCode),
			"temperature_c":   fc.Current.Temperature,
			"feels_like_c":    fc.Current.Apparent,
			"humidity_percent": fc.Current.Humidity,
			"wind_kmh":        fc.Current.WindSpeed,
			"precipitation_mm": fc.Current.Precipitation,
		},
		"daily": daily,
	}, nil
}

// pluginCurrentTime 返回指定时区的当前日期时间；无外部依赖。
func pluginCurrentTime(timezone string) (any, error) {
	timezone = strings.TrimSpace(timezone)
	if timezone == "" {
		timezone = "Asia/Shanghai"
	}
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		// Android 精简系统可能没有完整 tzdata，对中国常用时区做固定偏移兜底。
		if timezone == "Asia/Shanghai" || timezone == "PRC" || timezone == "UTC+8" {
			loc = time.FixedZone("Asia/Shanghai", 8*3600)
		} else {
			return nil, fmt.Errorf("无法识别时区「%s」", timezone)
		}
	}
	now := time.Now().In(loc)
	weekdays := []string{"星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"}
	return map[string]any{
		"timezone": timezone,
		"date":     now.Format("2006-01-02"),
		"time":     now.Format("15:04:05"),
		"datetime": now.Format("2006-01-02 15:04:05"),
		"weekday":  weekdays[now.Weekday()],
		"unix":     now.Unix(),
	}, nil
}

// pluginCalculator 用递归下降解析四则运算，避免调用不安全的表达式求值。
func pluginCalculator(expression string) (any, error) {
	expression = strings.TrimSpace(expression)
	if expression == "" {
		return nil, errors.New("请提供计算表达式")
	}
	expression = strings.ReplaceAll(expression, "×", "*")
	expression = strings.ReplaceAll(expression, "÷", "/")
	expression = strings.ReplaceAll(expression, "（", "(")
	expression = strings.ReplaceAll(expression, "）", ")")
	if len(expression) > 120 {
		return nil, errors.New("表达式过长")
	}
	p := &calcParser{input: expression}
	value, err := p.parseExpr()
	if err != nil {
		return nil, err
	}
	if p.pos < len(p.input) {
		return nil, errors.New("表达式包含无法识别的字符")
	}
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return nil, errors.New("计算结果无效")
	}
	rounded := math.Round(value*1e6) / 1e6
	return map[string]any{
		"expression": expression,
		"result":     rounded,
	}, nil
}

// calcParser 是支持加减乘除、括号、一元负号与百分号的简易算术解析器。
type calcParser struct {
	input string
	pos   int
}

func (p *calcParser) skipSpaces() {
	for p.pos < len(p.input) && (p.input[p.pos] == ' ' || p.input[p.pos] == '\t') {
		p.pos++
	}
}

func (p *calcParser) parseExpr() (float64, error) {
	left, err := p.parseTerm()
	if err != nil {
		return 0, err
	}
	for {
		p.skipSpaces()
		if p.pos >= len(p.input) {
			return left, nil
		}
		op := p.input[p.pos]
		if op != '+' && op != '-' {
			return left, nil
		}
		p.pos++
		right, err := p.parseTerm()
		if err != nil {
			return 0, err
		}
		if op == '+' {
			left += right
		} else {
			left -= right
		}
	}
}

func (p *calcParser) parseTerm() (float64, error) {
	left, err := p.parseFactor()
	if err != nil {
		return 0, err
	}
	for {
		p.skipSpaces()
		if p.pos >= len(p.input) {
			return left, nil
		}
		op := p.input[p.pos]
		if op != '*' && op != '/' {
			return left, nil
		}
		p.pos++
		right, err := p.parseFactor()
		if err != nil {
			return 0, err
		}
		if op == '*' {
			left *= right
		} else {
			if right == 0 {
				return 0, errors.New("除数不能为 0")
			}
			left /= right
		}
	}
}

func (p *calcParser) parseFactor() (float64, error) {
	p.skipSpaces()
	if p.pos >= len(p.input) {
		return 0, errors.New("表达式不完整")
	}
	switch p.input[p.pos] {
	case '+':
		p.pos++
		return p.parseFactor()
	case '-':
		p.pos++
		v, err := p.parseFactor()
		return -v, err
	case '(':
		p.pos++
		v, err := p.parseExpr()
		if err != nil {
			return 0, err
		}
		p.skipSpaces()
		if p.pos >= len(p.input) || p.input[p.pos] != ')' {
			return 0, errors.New("括号不匹配")
		}
		p.pos++
		return p.parsePercent(v)
	}
	start := p.pos
	for p.pos < len(p.input) {
		c := p.input[p.pos]
		if (c >= '0' && c <= '9') || c == '.' {
			p.pos++
			continue
		}
		break
	}
	if p.pos == start {
		return 0, errors.New("表达式包含无法识别的字符")
	}
	v, err := strconv.ParseFloat(p.input[start:p.pos], 64)
	if err != nil {
		return 0, errors.New("数字格式无效")
	}
	return p.parsePercent(v)
}

func (p *calcParser) parsePercent(v float64) (float64, error) {
	p.skipSpaces()
	if p.pos < len(p.input) && p.input[p.pos] == '%' {
		p.pos++
		return v / 100, nil
	}
	return v, nil
}

// pluginExchange 通过免密钥汇率接口换算金额。
func pluginExchange(ctx context.Context, amount float64, from, to string) (any, error) {
	from = strings.ToUpper(strings.TrimSpace(from))
	to = strings.ToUpper(strings.TrimSpace(to))
	if from == "" || to == "" || amount == 0 {
		return nil, errors.New("请提供金额与源/目标币种")
	}
	if from == to {
		return map[string]any{
			"amount": amount, "from": from, "to": to,
			"rate": 1, "converted": math.Round(amount*1e4) / 1e4,
		}, nil
	}
	var res struct {
		Result   string             `json:"result"`
		TimeLast int64              `json:"time_last_update_unix"`
		Rates    map[string]float64 `json:"rates"`
	}
	primaryErr := pluginGetJSON(ctx, "https://open.er-api.com/v6/latest/"+url.PathEscape(from), &res)
	if primaryErr != nil {
		var backup struct {
			Rates map[string]float64 `json:"rates"`
		}
		backupURL := "https://api.frankfurter.dev/v1/latest?base=" + url.QueryEscape(from) + "&symbols=" + url.QueryEscape(to)
		if err := pluginGetJSON(ctx, backupURL, &backup); err != nil {
			return nil, primaryErr
		}
		res.Rates = backup.Rates
	}
	rate, ok := res.Rates[to]
	if !ok || rate <= 0 {
		return nil, fmt.Errorf("不支持币种 %s 或 %s", from, to)
	}
	return map[string]any{
		"amount": amount, "from": from, "to": to,
		"rate": rate, "converted": math.Round(amount*rate*1e4) / 1e4,
		"updated_at": res.TimeLast,
	}, nil
}

// pluginIPInfo 查询服务端出口 IP 的地理位置信息。
func pluginIPInfo(ctx context.Context) (any, error) {
	var res struct {
		Success    bool   `json:"success"`
		IP         string `json:"ip"`
		Country    string `json:"country"`
		Region     string `json:"region"`
		City       string `json:"city"`
		Connection struct {
			ISP string `json:"isp"`
			Org string `json:"org"`
		} `json:"connection"`
		Timezone struct {
			ID string `json:"id"`
		} `json:"timezone"`
	}
	if err := pluginGetJSON(ctx, "https://ipwho.is/", &res); err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, errors.New("IP 归属地服务暂时不可用")
	}
	isp := res.Connection.ISP
	if isp == "" {
		isp = res.Connection.Org
	}
	return map[string]any{
		"ip": res.IP, "country": res.Country, "region": res.Region,
		"city": res.City, "isp": isp, "timezone": res.Timezone.ID,
		"note": "该结果为服务运行设备的公网出口 IP，不是买家 IP",
	}, nil
}

// renderPluginTemplate 替换插件 URL/请求头中的 {{param}} 与 {{api_key}} 占位符。
func renderPluginTemplate(tpl string, args map[string]any, apiKey string, escapeURL bool) string {
	var b strings.Builder
	for i := 0; i < len(tpl); {
		if strings.HasPrefix(tpl[i:], "{{") {
			end := strings.Index(tpl[i:], "}}")
			if end > 0 {
				key := strings.TrimSpace(tpl[i+2 : i+end])
				var value string
				if key == "api_key" {
					value = apiKey
				} else {
					if v, ok := args[key]; ok && v != nil {
						value = fmt.Sprint(v)
					}
				}
				if escapeURL {
					value = url.QueryEscape(value)
				}
				b.WriteString(value)
				i += end + 2
				continue
			}
		}
		b.WriteByte(tpl[i])
		i++
	}
	return b.String()
}

// runHTTPPlugin 执行用户自定义的 HTTP 插件；严格限制公网目标与响应体积。
func runHTTPPlugin(ctx context.Context, plugin db.AIPluginRow, args map[string]any) (any, error) {
	rawURL := strings.TrimSpace(plugin.Endpoint)
	if rawURL == "" {
		return nil, errors.New("插件未配置请求地址")
	}
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
		return nil, errors.New("插件请求地址必须是有效的 http/https URL")
	}
	method := strings.ToUpper(strings.TrimSpace(plugin.Method))
	if method == "" {
		method = http.MethodGet
	}
	if method != http.MethodGet && method != http.MethodPost {
		return nil, errors.New("插件仅支持 GET 或 POST 请求")
	}
	target := renderPluginTemplate(rawURL, args, plugin.APIKey, true)
	parsed, err = url.Parse(target)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") {
		return nil, errors.New("插件渲染后的地址无效")
	}
	var bodyReader io.Reader
	if method == http.MethodPost && !strings.Contains(rawURL, "{{") {
		if payload, err := json.Marshal(args); err == nil {
			bodyReader = bytes.NewReader(payload)
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, target, bodyReader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "XianyuAutoDelivery/1.0")
	if bodyReader != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for key, value := range plugin.Headers {
		name := strings.TrimSpace(key)
		if name == "" || strings.ContainsAny(name, "\r\n:") {
			continue
		}
		rendered := renderPluginTemplate(value, args, plugin.APIKey, false)
		if strings.ContainsAny(rendered, "\r\n") {
			continue
		}
		req.Header.Set(name, rendered)
	}
	resp, err := aiPluginHTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("插件请求失败：%v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("插件返回 HTTP %d", resp.StatusCode)
	}
	payload, err := io.ReadAll(io.LimitReader(resp.Body, aiPluginMaxResponse))
	if err != nil {
		return nil, err
	}
	var decoded any
	if json.Unmarshal(payload, &decoded) == nil {
		if path := strings.TrimSpace(plugin.ResultPath); path != "" {
			if extracted, ok := extractPluginResultPath(decoded, path); ok {
				decoded = extracted
			}
		}
		encoded, _ := json.Marshal(decoded)
		if len(encoded) > aiPluginMaxFactLength {
			encoded = encoded[:aiPluginMaxFactLength]
		}
		return string(encoded), nil
	}
	text := strings.TrimSpace(string(payload))
	if len(text) > aiPluginMaxFactLength/2 {
		text = text[:aiPluginMaxFactLength/2]
	}
	return text, nil
}

// extractPluginResultPath 按点分隔路径从 JSON 响应中提取字段。
func extractPluginResultPath(data any, path string) (any, bool) {
	cur := data
	for _, part := range strings.Split(path, ".") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		switch node := cur.(type) {
		case map[string]any:
			next, ok := node[part]
			if !ok {
				return nil, false
			}
			cur = next
		default:
			return nil, false
		}
	}
	return cur, true
}
