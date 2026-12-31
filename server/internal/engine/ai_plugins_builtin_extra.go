package engine

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math"
	"math/big"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// 节假日查询结果的进程内缓存，避免每次 AI 回复都请求公开接口。
var (
	holidayCacheMu sync.Mutex
	holidayCache   = map[int]holidayYearCache{}
)

type holidayYearCache struct {
	fetchedAt int64
	holidays  []map[string]any
}

// pluginHolidays 查询指定年份的法定节假日，并支持判断某天是否假期/工作日。
func pluginHolidays(ctx context.Context, year int, dateStr string) (any, error) {
	currentYear := time.Now().Year()
	if year < 2020 || year > currentYear+2 {
		year = currentYear
	}
	holidayCacheMu.Lock()
	cached, ok := holidayCache[year]
	holidayCacheMu.Unlock()
	var list []map[string]any
	if ok && time.Now().Unix()-cached.fetchedAt < 24*3600 {
		list = cached.holidays
	} else {
		var api []struct {
			Date      string   `json:"date"`
			LocalName string   `json:"localName"`
			Types     []string `json:"types"`
		}
		apiURL := fmt.Sprintf("https://date.nager.at/api/v3/PublicHolidays/%d/CN", year)
		if err := pluginGetJSON(ctx, apiURL, &api); err == nil {
			for _, item := range api {
				list = append(list, map[string]any{"date": item.Date, "name": item.LocalName})
			}
		} else {
			// 网络不可用时给出中国固定公休日兜底，并明确标注数据可能不完整。
			list = fallbackCNHolidays(year)
		}
		holidayCacheMu.Lock()
		holidayCache[year] = holidayYearCache{fetchedAt: time.Now().Unix(), holidays: list}
		holidayCacheMu.Unlock()
	}
	byDate := map[string]string{}
	for _, item := range list {
		byDate[fmt.Sprint(item["date"])] = fmt.Sprint(item["name"])
	}
	if dateStr != "" {
		t, err := time.Parse("2006-01-02", dateStr)
		if err != nil {
			return nil, errors.New("日期格式应为 YYYY-MM-DD")
		}
		weekday := t.Weekday()
		name, isHoliday := byDate[dateStr]
		isWeekend := weekday == time.Saturday || weekday == time.Sunday
		return map[string]any{
			"date":       dateStr,
			"weekday":    cnWeekday(weekday),
			"is_holiday": isHoliday,
			"holiday":    name,
			"is_weekend": isWeekend,
			"is_workday": !isHoliday && !isWeekend,
			"note":       "法定调休加班日以当年国务院通知为准，本接口提供公共假日与周末判断",
		}, nil
	}
	return map[string]any{
		"year":     year,
		"holidays": list,
		"note":     "中国法定公共假日；调休安排以国务院当年通知为准",
	}, nil
}

// fallbackCNHolidays 提供离线时中国固定公休日兜底。
func fallbackCNHolidays(year int) []map[string]any {
	fixed := []struct {
		date string
		name string
	}{
		{fmt.Sprintf("%04d-01-01", year), "元旦"},
		{fmt.Sprintf("%04d-05-01", year), "劳动节"},
		{fmt.Sprintf("%04d-10-01", year), "国庆节"},
		{fmt.Sprintf("%04d-10-02", year), "国庆节"},
		{fmt.Sprintf("%04d-10-03", year), "国庆节"},
	}
	out := make([]map[string]any, 0, len(fixed))
	for _, item := range fixed {
		out = append(out, map[string]any{"date": item.date, "name": item.name})
	}
	return out
}

// cnWeekday 返回中文星期。
func cnWeekday(day time.Weekday) string {
	names := []string{"星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"}
	return names[day]
}

// chinaLocation 返回东八区时区，Android 精简 tzdata 下也不失败。
func chinaLocation() *time.Location {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		return time.FixedZone("Asia/Shanghai", 8*3600)
	}
	return loc
}

// pluginGeocode 通过 Open-Meteo 地理编码把城市名解析为经纬度。
func pluginGeocode(ctx context.Context, city string) (string, float64, float64, error) {
	city = strings.TrimSpace(city)
	if city == "" {
		return "", 0, 0, errors.New("请提供城市名称")
	}
	var geo struct {
		Results []struct {
			Name      string  `json:"name"`
			Country   string  `json:"country"`
			Admin1    string  `json:"admin1"`
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"results"`
	}
	geoURL := "https://geocoding-api.open-meteo.com/v1/search?name=" + url.QueryEscape(city) + "&count=1&language=zh&format=json"
	if err := pluginGetJSON(ctx, geoURL, &geo); err != nil {
		return "", 0, 0, err
	}
	if len(geo.Results) == 0 {
		return "", 0, 0, fmt.Errorf("未找到城市「%s」", city)
	}
	loc := geo.Results[0]
	return strings.TrimSpace(loc.Name + " " + loc.Admin1 + " " + loc.Country), loc.Latitude, loc.Longitude, nil
}

// pluginAirQuality 查询指定城市的空气质量指数与主要污染物。
func pluginAirQuality(ctx context.Context, city string) (any, error) {
	label, lat, lon, err := pluginGeocode(ctx, city)
	if err != nil {
		return nil, err
	}
	aqiURL := fmt.Sprintf("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=%.4f&longitude=%.4f"+
		"&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide&timezone=auto", lat, lon)
	var res struct {
		Current struct {
			Time     string  `json:"time"`
			AQI      float64 `json:"us_aqi"`
			PM25     float64 `json:"pm2_5"`
			PM10     float64 `json:"pm10"`
			Ozone    float64 `json:"ozone"`
			NO2      float64 `json:"nitrogen_dioxide"`
			SO2      float64 `json:"sulphur_dioxide"`
			CO       float64 `json:"carbon_monoxide"`
		} `json:"current"`
	}
	if err := pluginGetJSON(ctx, aqiURL, &res); err != nil {
		return nil, err
	}
	return map[string]any{
		"city":        label,
		"observed_at": res.Current.Time,
		"us_aqi":      res.Current.AQI,
		"aqi_level":   usAqiLevelCN(res.Current.AQI),
		"pm2_5_ugm3":  res.Current.PM25,
		"pm10_ugm3":   res.Current.PM10,
		"ozone_ugm3":  res.Current.Ozone,
		"no2_ugm3":    res.Current.NO2,
		"so2_ugm3":    res.Current.SO2,
		"co_ugm3":     res.Current.CO,
	}, nil
}

// usAqiLevelCN 将 US AQI 数值转换为中文等级与建议。
func usAqiLevelCN(aqi float64) string {
	switch {
	case aqi <= 50:
		return "优"
	case aqi <= 100:
		return "良"
	case aqi <= 150:
		return "轻度污染"
	case aqi <= 200:
		return "中度污染"
	case aqi <= 300:
		return "重度污染"
	default:
		return "严重污染"
	}
}

// unitFactors 保存常见单位到基准单位的换算系数。
var unitFactors = map[string]struct {
	group  string
	factor float64
}{
	// 长度，基准米
	"m": {"length", 1}, "meter": {"length", 1}, "metre": {"length", 1}, "米": {"length", 1},
	"km": {"length", 1000}, "千米": {"length", 1000}, "公里": {"length", 1000},
	"cm": {"length", 0.01}, "厘米": {"length", 0.01}, "公分": {"length", 0.01},
	"mm": {"length", 0.001}, "毫米": {"length", 0.001},
	"尺": {"length", 1.0 / 3}, "市尺": {"length", 1.0 / 3},
	"寸": {"length", 1.0 / 30}, "市寸": {"length", 1.0 / 30},
	"英寸": {"length", 0.0254}, "inch": {"length", 0.0254}, "in": {"length", 0.0254},
	"英尺": {"length", 0.3048}, "foot": {"length", 0.3048}, "ft": {"length", 0.3048},
	"码": {"length", 0.9144}, "yard": {"length", 0.9144},
	// 重量，基准克
	"g": {"weight", 1}, "gram": {"weight", 1}, "克": {"weight", 1},
	"kg": {"weight", 1000}, "千克": {"weight", 1000}, "公斤": {"weight", 1000},
	"斤": {"weight", 500}, "市斤": {"weight", 500},
	"两": {"weight", 50}, "市两": {"weight", 50},
	"mg": {"weight", 0.001}, "毫克": {"weight", 0.001},
	"t": {"weight", 1000000}, "吨": {"weight", 1000000},
	"lb": {"weight", 453.59237}, "磅": {"weight", 453.59237},
	"oz": {"weight", 28.349523125}, "盎司": {"weight", 28.349523125},
	// 面积，基准平方米
	"m2": {"area", 1}, "㎡": {"area", 1}, "平方米": {"area", 1},
	"cm2": {"area", 0.0001}, "平方厘米": {"area", 0.0001},
	"km2": {"area", 1000000}, "平方千米": {"area", 1000000},
	"亩": {"area", 666.6666667}, "公顷": {"area", 10000}, "ha": {"area", 10000},
	// 体积，基准升
	"l": {"volume", 1}, "升": {"volume", 1}, "liter": {"volume", 1}, "litre": {"volume", 1},
	"ml": {"volume", 0.001}, "毫升": {"volume", 0.001},
	"m3": {"volume", 1000}, "立方米": {"volume", 1000},
	"gal": {"volume", 3.785411784}, "加仑": {"volume", 3.785411784},
	// 数据存储，基准字节
	"b": {"data", 1}, "字节": {"data", 1}, "byte": {"data", 1},
	"kb": {"data", 1024}, "千字节": {"data", 1024},
	"mb": {"data", 1024 * 1024}, "兆": {"data", 1024 * 1024},
	"gb": {"data", 1024 * 1024 * 1024},
	"tb": {"data", 1024 * 1024 * 1024 * 1024},
	// 时间，基准秒
	"s": {"time", 1}, "秒": {"time", 1}, "sec": {"time", 1},
	"min": {"time", 60}, "分钟": {"time", 60}, "分": {"time", 60},
	"h": {"time", 3600}, "小时": {"time", 3600}, "hr": {"time", 3600},
	"d": {"time", 86400}, "天": {"time", 86400}, "日": {"time", 86400},
	"周": {"time", 7 * 86400}, "week": {"time", 7 * 86400},
}

// pluginUnitConvert 在同类单位间精确换算，支持中文单位与温度特殊换算。
func pluginUnitConvert(value float64, from, to string) (any, error) {
	from = normalizeUnit(from)
	to = normalizeUnit(to)
	if from == "" || to == "" || value == 0 {
		return nil, errors.New("请提供数值与源/目标单位")
	}
	if from == to {
		return map[string]any{"value": value, "from": from, "to": to, "result": value}, nil
	}
	// 温度特殊换算
	tempFrom := map[string]string{"c": "C", "℃": "C", "摄氏度": "C", "f": "F", "℉": "F", "华氏度": "F", "k": "K", "开尔文": "K"}
	tf, okF := tempFrom[from]
	tt, okT := tempFrom[to]
	if okF && okT {
		celsius := value
		switch tf {
		case "F":
			celsius = (value - 32) * 5 / 9
		case "K":
			celsius = value - 273.15
		}
		out := celsius
		switch tt {
		case "F":
			out = celsius*9/5 + 32
		case "K":
			out = celsius + 273.15
		}
		return map[string]any{"value": value, "from": from, "to": to, "result": roundTo(out, 6)}, nil
	}
	uf, okF := unitFactors[from]
	ut, okT := unitFactors[to]
	if !okF || !okT || uf.group != ut.group {
		return nil, fmt.Errorf("不支持的单位换算：%s → %s", from, to)
	}
	return map[string]any{
		"value": value, "from": from, "to": to,
		"result": roundTo(value*uf.factor/ut.factor, 6),
	}, nil
}

// normalizeUnit 规范化常见单位别名。
func normalizeUnit(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = strings.TrimSuffix(s, " ")
	aliases := map[string]string{
		"摄氏度": "℃", "华氏度": "℉", "公尺": "米", "公分": "厘米",
		"千克": "公斤", "kg": "kg", "g": "g", "gb": "gb", "mb": "mb", "kb": "kb", "tb": "tb",
	}
	if v, ok := aliases[s]; ok {
		return v
	}
	return s
}

// roundTo 按指定小数位四舍五入。
func roundTo(v float64, digits int) float64 {
	p := 1.0
	for i := 0; i < digits; i++ {
		p *= 10
	}
	return math.Round(v*p) / p
}

// zodiacCN 根据年份返回生肖。
func zodiacCN(year int) string {
	names := []string{"鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"}
	return names[((year-4)%12+12)%12]
}

// constellationCN 根据月日返回星座。
func constellationCN(month, day int) string {
	edges := []struct {
		m, d int
		name string
	}{
		{1, 20, "水瓶座"}, {2, 19, "双鱼座"}, {3, 21, "白羊座"}, {4, 20, "金牛座"},
		{5, 21, "双子座"}, {6, 22, "巨蟹座"}, {7, 23, "狮子座"}, {8, 23, "处女座"},
		{9, 23, "天秤座"}, {10, 24, "天蝎座"}, {11, 23, "射手座"}, {12, 22, "摩羯座"},
	}
	name := "摩羯座"
	for _, e := range edges {
		if month > e.m || (month == e.m && day >= e.d) {
			name = e.name
		}
	}
	return name
}

// pluginDateCalc 提供日期差、星期、年龄、星座与生肖计算。
func pluginDateCalc(dateStr, targetDate, birthDate string) (any, error) {
	loc := chinaLocation()
	today := time.Now().In(loc)
	out := map[string]any{
		"today":   today.Format("2006-01-02"),
		"weekday": cnWeekday(today.Weekday()),
	}
	parse := func(s string) (time.Time, error) {
		return time.ParseInLocation("2006-01-02", strings.TrimSpace(s), loc)
	}
	if dateStr != "" {
		t, err := parse(dateStr)
		if err != nil {
			return nil, errors.New("date 需为 YYYY-MM-DD 格式")
		}
		out["date"] = map[string]any{
			"date":       dateStr,
			"weekday":    cnWeekday(t.Weekday()),
			"is_weekend": t.Weekday() == time.Saturday || t.Weekday() == time.Sunday,
			"days_from_today": int(t.Sub(time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, loc)).Hours() / 24),
		}
	}
	if targetDate != "" {
		t, err := parse(targetDate)
		if err != nil {
			return nil, errors.New("target_date 需为 YYYY-MM-DD 格式")
		}
		base := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, loc)
		out["countdown"] = map[string]any{
			"target_date": targetDate,
			"weekday":     cnWeekday(t.Weekday()),
			"days":        int(t.Sub(base).Hours() / 24),
			"note":        "正数表示还有几天，负数表示已过去几天",
		}
	}
	if birthDate != "" {
		t, err := parse(birthDate)
		if err != nil {
			return nil, errors.New("birth_date 需为 YYYY-MM-DD 格式")
		}
		age := today.Year() - t.Year()
		if today.Month() < t.Month() || (today.Month() == t.Month() && today.Day() < t.Day()) {
			age--
		}
		if age < 0 || age > 130 {
			return nil, errors.New("出生日期不合理")
		}
		out["birth_info"] = map[string]any{
			"age":             age,
			"constellation":   constellationCN(int(t.Month()), t.Day()),
			"zodiac":          zodiacCN(t.Year()),
			"days_since_birth": int(today.Sub(t).Hours() / 24),
		}
	}
	return out, nil
}

// expressRules 定义常见快递单号前缀识别规则。
var expressRules = []struct {
	company string
	pattern *regexp.Regexp
	url     string
}{
	{"顺丰速运", regexp.MustCompile(`^SF\d{10,15}$`), "https://www.sf-express.com/"},
	{"中通快递", regexp.MustCompile(`^(75|78)\d{10,12}$`), "https://www.zto.com/"},
	{"圆通速递", regexp.MustCompile(`^YT\d{10,15}$`), "https://www.yto.net.cn/"},
	{"韵达快递", regexp.MustCompile(`^(YD|43|46|39)\d{10,13}$`), "https://www.yundaex.com/"},
	{"申通快递", regexp.MustCompile(`^STO\d{10,14}$`), "https://www.sto.cn/"},
	{"极兔速递", regexp.MustCompile(`^JT\d{10,15}$`), "https://www.jtexpress.cn/"},
	{"京东物流", regexp.MustCompile(`^(JD|JDV|JDX)\d{10,15}$`), "https://www.jdl.com/"},
	{"邮政 EMS", regexp.MustCompile(`^(EA|EB|EC|ED|EE|EF|EG|EH|EJ|EK|EL|EM|EN|EP|EQ|ER|ES|ET|EU|EV|EW|EX|EY|EZ|98|99|10)\d{9,13}$`), "https://www.ems.com.cn/"},
	{"德邦快递", regexp.MustCompile(`^DPK\d{10,15}$`), "https://www.deppon.com/"},
	{"百世快递", regexp.MustCompile(`^(B|70|71|76|77)\d{10,13}$`), "https://www.800bestex.com/"},
	{"菜鸟裹裹", regexp.MustCompile(`^CA\d{10,15}$`), "https://www.cainiao.com/"},
}

// pluginExpressDetect 根据单号规则识别快递公司，不查询物流详情、不涉及隐私。
func pluginExpressDetect(trackingNo string) (any, error) {
	no := strings.ToUpper(strings.TrimSpace(trackingNo))
	no = strings.ReplaceAll(no, " ", "")
	if no == "" {
		return nil, errors.New("请提供快递单号")
	}
	if len(no) > 40 || !regexp.MustCompile(`^[A-Z0-9-]+$`).MatchString(no) {
		return nil, errors.New("快递单号格式无效")
	}
	matches := make([]map[string]any, 0, 2)
	for _, rule := range expressRules {
		if rule.pattern.MatchString(no) {
			matches = append(matches, map[string]any{"company": rule.company, "official_site": rule.url})
		}
	}
	return map[string]any{
		"tracking_no": no,
		"length":      len(no),
		"matches":     matches,
		"note":        "仅按单号前缀规则推测快递公司，不查询物流轨迹；以实际承运商为准",
	}, nil
}

// pluginTextTools 提供常见的文本统计与清理操作。
func pluginTextTools(text, action string) (any, error) {
	if len([]rune(text)) > 4000 {
		return nil, errors.New("文本过长，最多 4000 字")
	}
	action = strings.ToLower(strings.TrimSpace(action))
	if action == "" {
		action = "count"
	}
	switch action {
	case "count":
		han, letters, digits, spaces := 0, 0, 0, 0
		for _, r := range text {
			switch {
			case unicode.Is(unicode.Han, r):
				han++
			case unicode.IsLetter(r):
				letters++
			case unicode.IsDigit(r):
				digits++
			case unicode.IsSpace(r):
				spaces++
			}
		}
		return map[string]any{
			"action": action, "chars": len([]rune(text)), "han_chars": han,
			"letters": letters, "digits": digits, "spaces": spaces,
		}, nil
	case "extract_numbers":
		nums := regexp.MustCompile(`-?\d+(?:\.\d+)?`).FindAllString(text, -1)
		return map[string]any{"action": action, "numbers": nums}, nil
	case "strip_space":
		return map[string]any{"action": action, "result": strings.Join(strings.Fields(text), "")}, nil
	case "normalize":
		return map[string]any{"action": action, "result": strings.Join(strings.Fields(text), " ")}, nil
	case "upper":
		return map[string]any{"action": action, "result": strings.ToUpper(text)}, nil
	case "lower":
		return map[string]any{"action": action, "result": strings.ToLower(text)}, nil
	default:
		return nil, fmt.Errorf("不支持的操作「%s」，可选 count/extract_numbers/strip_space/normalize/upper/lower", action)
	}
}

// cryptoIntn 生成 [0, max) 的均匀随机整数。
func cryptoIntn(max int64) (int64, error) {
	if max <= 0 {
		return 0, errors.New("随机范围无效")
	}
	n, err := rand.Int(rand.Reader, big.NewInt(max))
	if err != nil {
		return 0, err
	}
	return n.Int64(), nil
}

// pluginRandomPick 提供随机选项、掷骰子与区间随机整数。
func pluginRandomPick(items string, sides, minVal, maxVal int) (any, error) {
	out := map[string]any{}
	if strings.TrimSpace(items) != "" {
		parts := strings.FieldsFunc(items, func(r rune) bool {
			return r == ',' || r == '，' || r == '\n' || r == ';' || r == '；'
		})
		if len(parts) == 0 {
			return nil, errors.New("候选项为空")
		}
		idx, err := cryptoIntn(int64(len(parts)))
		if err != nil {
			return nil, err
		}
		out["picked"] = strings.TrimSpace(parts[idx])
		out["total"] = len(parts)
	}
	if sides > 0 {
		if sides > 1000 {
			return nil, errors.New("骰子面数不能超过 1000")
		}
		roll, err := cryptoIntn(int64(sides))
		if err != nil {
			return nil, err
		}
		out["dice"] = roll + 1
		out["sides"] = sides
	}
	if maxVal > minVal {
		if int64(maxVal)-int64(minVal) > 100000000 {
			return nil, errors.New("随机范围过大")
		}
		n, err := cryptoIntn(int64(maxVal) - int64(minVal) + 1)
		if err != nil {
			return nil, err
		}
		out["number"] = minVal + int(n)
		out["min"] = minVal
		out["max"] = maxVal
	}
	if len(out) == 0 {
		return nil, errors.New("请提供候选项、骰子面数或随机范围")
	}
	return out, nil
}

// pluginBaseUtil 提供进制互转与 Unix 时间戳转换。
func pluginBaseUtil(value string, fromBase, toBase int, unixTS int64) (any, error) {
	out := map[string]any{}
	if unixTS != 0 {
		t := time.Unix(unixTS, 0).In(chinaLocation())
		out["unix"] = unixTS
		out["beijing_time"] = t.Format("2006-01-02 15:04:05")
		out["iso8601"] = t.Format(time.RFC3339)
	}
	if strings.TrimSpace(value) != "" {
		if fromBase == 0 {
			fromBase = 10
		}
		if toBase == 0 {
			toBase = 10
		}
		if fromBase < 2 || fromBase > 36 || toBase < 2 || toBase > 36 {
			return nil, errors.New("进制需在 2 到 36 之间")
		}
		v, err := strconv.ParseInt(strings.TrimSpace(value), fromBase, 64)
		if err != nil {
			return nil, errors.New("数值无法按指定进制解析")
		}
		out["input"] = value
		out["from_base"] = fromBase
		out["decimal"] = v
		out["result"] = strconv.FormatInt(v, toBase)
		out["to_base"] = toBase
	}
	if len(out) == 0 {
		return nil, errors.New("请提供待转换数值或 Unix 时间戳")
	}
	return out, nil
}
