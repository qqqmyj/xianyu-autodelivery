package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// AIPluginParam 描述一个 AI 插件工具的参数字段。
type AIPluginParam struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	Description string `json:"description"`
	Required    bool   `json:"required"`
}

// AIPluginRow 描述一条 AI 插件配置；APIKey 明文永不序列化到 HTTP 响应。
type AIPluginRow struct {
	ID               int64             `json:"id"`
	UserID           int64             `json:"-"`
	Code             string            `json:"code"`
	Name             string            `json:"name"`
	Description      string            `json:"description"`
	Icon             string            `json:"icon"`
	Kind             string            `json:"kind"`
	BuiltinKey       string            `json:"builtin_key"`
	Endpoint         string            `json:"endpoint"`
	Method           string            `json:"method"`
	Headers          map[string]string `json:"headers"`
	Params           []AIPluginParam   `json:"params"`
	ResultPath       string            `json:"result_path"`
	APIKey           string            `json:"-"`
	APIKeyConfigured bool              `json:"api_key_configured"`
	Enabled          bool              `json:"enabled"`
	IsBuiltin        bool              `json:"is_builtin"`
	CreatedAt        int64             `json:"created_at"`
	UpdatedAt        int64             `json:"updated_at"`
}

// AIPluginDef 描述一个预置插件的默认定义。
type AIPluginDef struct {
	Code        string
	Name        string
	Description string
	Icon        string
	BuiltinKey  string
	Params      []AIPluginParam
	DefaultOn   bool
}

// AIPluginBuiltins 是随 App 预置的免密钥插件；用户可按账号独立启停或编辑。
var AIPluginBuiltins = []AIPluginDef{
	{
		Code:        "weather_query",
		Name:        "天气查询",
		Description: "查询指定城市当前天气、气温、体感、湿度、风速与未来 1~3 天高低温；用于回答「今天热不热/要不要带伞/某城市天气」等实时天气问题。",
		Icon:        "🌤️",
		BuiltinKey:  "weather",
		DefaultOn:   true,
		Params: []AIPluginParam{
			{Name: "city", Type: "string", Description: "城市名称，如「北京」「上海」「Tokyo」", Required: true},
			{Name: "days", Type: "integer", Description: "未来预报天数，1 到 3，默认 1", Required: false},
		},
	},
	{
		Code:        "current_time",
		Name:        "当前时间",
		Description: "查询当前的日期、时间、星期和时区；用于回答「现在几点/今天星期几/今天几号」等问题。",
		Icon:        "🕒",
		BuiltinKey:  "time",
		DefaultOn:   true,
		Params: []AIPluginParam{
			{Name: "timezone", Type: "string", Description: "IANA 时区，如 Asia/Shanghai，默认 Asia/Shanghai", Required: false},
		},
	},
	{
		Code:        "calculator",
		Name:        "精确计算",
		Description: "精确计算四则运算表达式（支持括号、小数、百分号）；用于价格、折扣、数量等数学计算，避免模型算错。",
		Icon:        "🧮",
		BuiltinKey:  "calculator",
		DefaultOn:   true,
		Params: []AIPluginParam{
			{Name: "expression", Type: "string", Description: "待计算表达式，如 (128+32)*0.85 或 99*3-50", Required: true},
		},
	},
	{
		Code:        "exchange_rate",
		Name:        "汇率换算",
		Description: "按实时汇率把金额从一个币种换算为另一个币种；用于回答「100 美元等于多少人民币」等问题。",
		Icon:        "💱",
		BuiltinKey:  "exchange",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "amount", Type: "number", Description: "待换算金额，如 100", Required: true},
			{Name: "from", Type: "string", Description: "源币种代码，如 CNY、USD、EUR", Required: true},
			{Name: "to", Type: "string", Description: "目标币种代码，如 USD、CNY、JPY", Required: true},
		},
	},
	{
		Code:        "ip_info",
		Name:        "网络归属地",
		Description: "查询本服务出口公网 IP 的国家、省市、时区与运营商；用于回答「服务器在哪/当前网络归属地」等运维问题，不涉及买家隐私。",
		Icon:        "🌐",
		BuiltinKey:  "ipinfo",
		DefaultOn:   false,
	},
	{
		Code:        "holiday_info",
		Name:        "节假日与放假",
		Description: "查询中国法定公共假日，或判断指定日期是否节假日/周末/工作日；用于回答「春节哪天放假/今天发货吗/国庆有几天假」。",
		Icon:        "📅",
		BuiltinKey:  "holidays",
		DefaultOn:   true,
		Params: []AIPluginParam{
			{Name: "year", Type: "integer", Description: "查询年份，如 2026，默认当年", Required: false},
			{Name: "date", Type: "string", Description: "要判断的日期 YYYY-MM-DD，填写后返回单日判断", Required: false},
		},
	},
	{
		Code:        "unit_convert",
		Name:        "单位换算",
		Description: "换算长度、重量、面积、体积、温度、数据存储与时间单位，支持「斤/两/公斤/厘米/尺/寸/毫升/℃」等中文单位；用于回答「1斤多少克/5尺多少厘米」。",
		Icon:        "📏",
		BuiltinKey:  "units",
		DefaultOn:   true,
		Params: []AIPluginParam{
			{Name: "value", Type: "number", Description: "待换算数值，如 1.5", Required: true},
			{Name: "from", Type: "string", Description: "源单位，如 斤、cm、℃、GB", Required: true},
			{Name: "to", Type: "string", Description: "目标单位，如 克、m、℉、MB", Required: true},
		},
	},
	{
		Code:        "air_quality",
		Name:        "空气质量",
		Description: "查询指定城市的空气质量指数 AQI、等级与 PM2.5/PM10/臭氧等污染物浓度；用于回答「今天空气好不好/适合出门吗」。",
		Icon:        "🌫️",
		BuiltinKey:  "airquality",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "city", Type: "string", Description: "城市名称，如「北京」「上海」", Required: true},
		},
	},
	{
		Code:        "date_calc",
		Name:        "日期与年龄计算",
		Description: "计算日期差、倒计时、星期、年龄、星座与生肖；用于回答「距过年还有几天」「2000-05-20 是星期几」「某人生日今年多大」。",
		Icon:        "🎂",
		BuiltinKey:  "datecalc",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "date", Type: "string", Description: "要查询的日期 YYYY-MM-DD", Required: false},
			{Name: "target_date", Type: "string", Description: "倒计时目标日期 YYYY-MM-DD", Required: false},
			{Name: "birth_date", Type: "string", Description: "出生日期 YYYY-MM-DD，用于算年龄/星座/生肖", Required: false},
		},
	},
	{
		Code:        "express_detect",
		Name:        "快递单号识别",
		Description: "根据单号前缀识别顺丰、中通、圆通、韵达、申通、极兔、京东、EMS、德邦等快递公司并给出官网；仅识别公司，不查物流轨迹。",
		Icon:        "📦",
		BuiltinKey:  "express",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "tracking_no", Type: "string", Description: "买家提供的快递单号", Required: true},
		},
	},
	{
		Code:        "text_tools",
		Name:        "文本处理",
		Description: "统计字数/汉字数/数字、提取文本中的所有数字、去除空白或转换大小写；用于处理买家消息、商品文案或统计字符。",
		Icon:        "✍️",
		BuiltinKey:  "texttools",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "text", Type: "string", Description: "待处理文本", Required: true},
			{Name: "action", Type: "string", Description: "操作：count / extract_numbers / strip_space / normalize / upper / lower，默认 count", Required: false},
		},
	},
	{
		Code:        "random_pick",
		Name:        "随机选择",
		Description: "从候选项中公平随机选一个、掷骰子或生成指定区间的随机整数；用于抽奖、选择困难或互动问答。",
		Icon:        "🎲",
		BuiltinKey:  "random",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "items", Type: "string", Description: "候选项，用逗号或换行分隔", Required: false},
			{Name: "sides", Type: "integer", Description: "骰子面数，如 6", Required: false},
			{Name: "min", Type: "integer", Description: "随机整数下限", Required: false},
			{Name: "max", Type: "integer", Description: "随机整数上限", Required: false},
		},
	},
	{
		Code:        "base_util",
		Name:        "进制与时间戳",
		Description: "在 2~36 进制间转换整数，或把 Unix 时间戳换算为北京时间；用于技术类商品答疑与时间换算。",
		Icon:        "🔢",
		BuiltinKey:  "baseutil",
		DefaultOn:   false,
		Params: []AIPluginParam{
			{Name: "value", Type: "string", Description: "待转换数值，如 FF 或 1010", Required: false},
			{Name: "from_base", Type: "integer", Description: "源进制，2~36，默认 10", Required: false},
			{Name: "to_base", Type: "integer", Description: "目标进制，2~36，默认 10", Required: false},
			{Name: "unix", Type: "integer", Description: "Unix 秒级时间戳，转换为北京时间", Required: false},
		},
	},
}

// AIPlugins 是按用户隔离的 AI 插件仓储。
type AIPlugins struct {
	DB      *sql.DB
	Dialect Dialect
	codec   *secretCodec
}

// newAIPlugins 构造插件仓储并复用数据库密钥编解码器。
func newAIPlugins(db *sql.DB, dialect Dialect, codec *secretCodec) *AIPlugins {
	return &AIPlugins{DB: db, Dialect: dialect, codec: codec}
}

const aiPluginColumns = `id, user_id, code, name, description, icon, kind, builtin_key, endpoint, method,
	headers_json, params_json, result_path, api_key, enabled, is_builtin, created_at, updated_at`

// scanAIPlugin 从一行记录解析插件，并解密密钥。
func scanAIPlugin(row interface{ Scan(...any) error }, codec *secretCodec, userID int64) (AIPluginRow, error) {
	var out AIPluginRow
	var headersJSON, paramsJSON, apiKey string
	var enabled, isBuiltin int
	if err := row.Scan(&out.ID, &out.UserID, &out.Code, &out.Name, &out.Description, &out.Icon,
		&out.Kind, &out.BuiltinKey, &out.Endpoint, &out.Method, &headersJSON, &paramsJSON,
		&out.ResultPath, &apiKey, &enabled, &isBuiltin, &out.CreatedAt, &out.UpdatedAt); err != nil {
		return out, err
	}
	out.Enabled = enabled != 0
	out.IsBuiltin = isBuiltin != 0
	out.Headers = map[string]string{}
	if err := json.Unmarshal([]byte(headersJSON), &out.Headers); err != nil || out.Headers == nil {
		out.Headers = map[string]string{}
	}
	out.Params = []AIPluginParam{}
	if err := json.Unmarshal([]byte(paramsJSON), &out.Params); err != nil || out.Params == nil {
		out.Params = []AIPluginParam{}
	}
	if codec != nil {
		if plain, err := codec.decrypt("ai-plugin-key", strconv.FormatInt(userID, 10), apiKey); err == nil {
			apiKey = plain
		}
	}
	out.APIKey = apiKey
	out.APIKeyConfigured = strings.TrimSpace(apiKey) != ""
	return out, nil
}

// EnsureBuiltins 为指定用户幂等补齐预置插件，不覆盖用户已修改的启停与密钥。
func (s *AIPlugins) EnsureBuiltins(ctx context.Context, userID int64) error {
	if s == nil || s.DB == nil || userID <= 0 {
		return errors.New("插件仓储不可用")
	}
	now := time.Now().Unix()
	prefix := "INSERT OR IGNORE"
	suffix := ""
	switch s.Dialect {
	case DialectMySQL:
		prefix = "INSERT IGNORE"
	case DialectPostgres:
		prefix = "INSERT"
		suffix = " ON CONFLICT (user_id, code) DO NOTHING"
	}
	query := prefix + ` INTO ai_plugins (user_id, code, name, description, icon, kind, builtin_key,
		endpoint, method, headers_json, params_json, result_path, api_key, enabled, is_builtin, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, 'builtin', ?, '', 'GET', '{}', ?, '', '', ?, 1, ?, ?)` + suffix
	for _, def := range AIPluginBuiltins {
		params, err := json.Marshal(def.Params)
		if err != nil {
			return err
		}
		on := 0
		if def.DefaultOn {
			on = 1
		}
		if _, err := s.DB.ExecContext(ctx, query, userID, def.Code, def.Name, def.Description,
			def.Icon, def.BuiltinKey, string(params), on, now, now); err != nil {
			return fmt.Errorf("初始化预置插件 %s 失败: %w", def.Code, err)
		}
	}
	return nil
}

// List 返回用户的全部插件（含内置与自定义）。
func (s *AIPlugins) List(ctx context.Context, userID int64) ([]AIPluginRow, error) {
	if err := s.EnsureBuiltins(ctx, userID); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT `+aiPluginColumns+` FROM ai_plugins WHERE user_id = ? ORDER BY is_builtin DESC, id ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AIPluginRow, 0, len(AIPluginBuiltins))
	for rows.Next() {
		item, err := scanAIPlugin(rows, s.codec, userID)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// ListEnabled 返回用户已启用的插件，供 AI 工具调用动态注册。
func (s *AIPlugins) ListEnabled(ctx context.Context, userID int64) ([]AIPluginRow, error) {
	if s == nil || s.DB == nil || userID <= 0 {
		return nil, nil
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT `+aiPluginColumns+` FROM ai_plugins WHERE user_id = ? AND enabled = 1 ORDER BY id ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AIPluginRow, 0)
	for rows.Next() {
		item, err := scanAIPlugin(rows, s.codec, userID)
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// Get 按主键读取一条插件，严格按用户隔离。
func (s *AIPlugins) Get(ctx context.Context, userID, id int64) (*AIPluginRow, error) {
	if s == nil || s.DB == nil || userID <= 0 || id <= 0 {
		return nil, errors.New("插件不存在")
	}
	row := s.DB.QueryRowContext(ctx, `SELECT `+aiPluginColumns+` FROM ai_plugins WHERE user_id = ? AND id = ?`, userID, id)
	out, err := scanAIPlugin(row, s.codec, userID)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// Save 新增或更新一条插件；api_key 为空时保留原密钥，clear_key 为 true 时清除。
func (s *AIPlugins) Save(ctx context.Context, row *AIPluginRow, clearKey bool) error {
	if s == nil || s.DB == nil || row == nil || row.UserID <= 0 {
		return errors.New("插件仓储不可用")
	}
	headers := row.Headers
	if headers == nil {
		headers = map[string]string{}
	}
	headersJSON, err := json.Marshal(headers)
	if err != nil {
		return err
	}
	params := row.Params
	if params == nil {
		params = []AIPluginParam{}
	}
	paramsJSON, err := json.Marshal(params)
	if err != nil {
		return err
	}
	apiKey := strings.TrimSpace(row.APIKey)
	if row.ID > 0 {
		existing, err := s.Get(ctx, row.UserID, row.ID)
		if err != nil {
			return err
		}
		if clearKey {
			apiKey = ""
		} else if apiKey == "" {
			apiKey = existing.APIKey
		}
		row.CreatedAt = existing.CreatedAt
		row.IsBuiltin = existing.IsBuiltin
		row.Kind = existing.Kind
		row.BuiltinKey = existing.BuiltinKey
		row.Code = existing.Code
	} else {
		row.CreatedAt = time.Now().Unix()
	}
	row.UpdatedAt = time.Now().Unix()
	storedKey, err := s.encryptKey(row.UserID, apiKey)
	if err != nil {
		return err
	}
	enabled := 0
	if row.Enabled {
		enabled = 1
	}
	isBuiltin := 0
	if row.IsBuiltin {
		isBuiltin = 1
	}
	if row.ID > 0 {
		_, err = s.DB.ExecContext(ctx, `UPDATE ai_plugins SET name=?, description=?, icon=?, endpoint=?, method=?,
			headers_json=?, params_json=?, result_path=?, api_key=?, enabled=?, updated_at=?
			WHERE user_id=? AND id=?`, row.Name, row.Description, row.Icon, row.Endpoint, row.Method,
			string(headersJSON), string(paramsJSON), row.ResultPath, storedKey, enabled, row.UpdatedAt,
			row.UserID, row.ID)
		return err
	}
	if _, err := s.DB.ExecContext(ctx, `INSERT INTO ai_plugins (user_id, code, name, description, icon,
		kind, builtin_key, endpoint, method, headers_json, params_json, result_path, api_key,
		enabled, is_builtin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		row.UserID, row.Code, row.Name, row.Description, row.Icon, row.Kind, row.BuiltinKey,
		row.Endpoint, row.Method, string(headersJSON), string(paramsJSON), row.ResultPath, storedKey,
		enabled, isBuiltin, row.CreatedAt, row.UpdatedAt); err != nil {
		return err
	}
	// 通过业务唯一键回读主键，兼容 SQLite/MySQL/Postgres 三种自增实现。
	return s.DB.QueryRowContext(ctx, `SELECT id FROM ai_plugins WHERE user_id=? AND code=?`, row.UserID, row.Code).Scan(&row.ID)
}

// encryptKey 在配置了数据密钥时对插件密钥加密，避免明文落库。
func (s *AIPlugins) encryptKey(userID int64, value string) (string, error) {
	if s == nil || s.codec == nil || strings.TrimSpace(value) == "" {
		return value, nil
	}
	return s.codec.encrypt("ai-plugin-key", strconv.FormatInt(userID, 10), value)
}

// SetEnabled 切换单个插件的启用状态。
func (s *AIPlugins) SetEnabled(ctx context.Context, userID, id int64, enabled bool) error {
	if s == nil || s.DB == nil || userID <= 0 || id <= 0 {
		return errors.New("插件不存在")
	}
	on := 0
	if enabled {
		on = 1
	}
	res, err := s.DB.ExecContext(ctx, `UPDATE ai_plugins SET enabled=?, updated_at=? WHERE user_id=? AND id=?`,
		on, time.Now().Unix(), userID, id)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return errors.New("插件不存在")
	}
	return nil
}

// Delete 删除用户的一条插件。
func (s *AIPlugins) Delete(ctx context.Context, userID, id int64) error {
	if s == nil || s.DB == nil || userID <= 0 || id <= 0 {
		return errors.New("插件不存在")
	}
	res, err := s.DB.ExecContext(ctx, `DELETE FROM ai_plugins WHERE user_id=? AND id=?`, userID, id)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return errors.New("插件不存在")
	}
	return nil
}
