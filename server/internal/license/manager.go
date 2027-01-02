package license

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"
)

// Store 是授权模块持久化最小接口，由系统设置仓储实现。
type Store interface {
	// Get 读取设置值；键不存在时返回空字符串与 nil。
	Get(ctx context.Context, key string) (string, error)
	// Set 写入设置值；空字符串表示清除。
	Set(ctx context.Context, key, value string) error
}

// Snapshot 是当前授权状态的只读快照，供界面与鉴权中间件使用。
type Snapshot struct {
	// Plan 是当前生效套餐：free / pro / max。
	Plan string `json:"plan"`
	// PlanName 是套餐中文名。
	PlanName string `json:"plan_name"`
	// Active 表示当前是否有有效授权（签名、设备、有效期均通过）。
	Active bool `json:"active"`
	// Licensed 与 Active 同义，便于前端语义化读取。
	Licensed bool `json:"licensed"`
	// MaxAccounts 是当前套餐允许的闲鱼账号数量。
	MaxAccounts int `json:"max_accounts"`
	// DeviceCode 是本机设备码，发给作者用于签发授权。
	DeviceCode string `json:"device_code"`
	// Holder 是授权持有人备注。
	Holder string `json:"holder,omitempty"`
	// LicenseID 是授权单号。
	LicenseID string `json:"license_id,omitempty"`
	// IssuedAt 是签发时间（Unix 秒）。
	IssuedAt int64 `json:"issued_at,omitempty"`
	// ExpiresAt 是到期时间（Unix 秒）；0 表示永久有效。
	ExpiresAt int64 `json:"expires_at,omitempty"`
	// ExpiresText 是到期时间的中文展示。
	ExpiresText string `json:"expires_text"`
	// Features 是功能开关映射。
	Features map[string]bool `json:"features"`
	// Problem 是授权码不可用时的原因说明。
	Problem string `json:"problem,omitempty"`
}

// Manager 持有设备码与授权码，并给出当前生效套餐。
type Manager struct {
	mu         sync.RWMutex
	deviceCode string
	store      Store
	code       string
}

// NewManager 基于原始设备标识和设备范围存储构造授权管理器。
func NewManager(rawDeviceID string, store Store) *Manager {
	return &Manager{
		deviceCode: DeviceCode(rawDeviceID),
		store:      store,
	}
}

// DeviceCode 返回本机设备码。
func (m *Manager) DeviceCode() string {
	if m == nil {
		return ""
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.deviceCode
}

// Load 从持久化设置读取已激活的授权码。
func (m *Manager) Load(ctx context.Context) {
	if m == nil || m.store == nil {
		return
	}
	code, err := m.store.Get(ctx, SettingKeyCode)
	if err != nil {
		return
	}
	m.mu.Lock()
	m.code = strings.TrimSpace(code)
	m.mu.Unlock()
}

// Activate 校验授权码并持久化；校验失败时不会覆盖已有可用授权。
func (m *Manager) Activate(ctx context.Context, code string) error {
	if m == nil {
		return errors.New("授权服务未初始化")
	}
	if m.store == nil {
		return errors.New("授权存储未初始化")
	}
	compact := compactCode(code)
	if compact == "" {
		return ErrInvalidFormat
	}
	if _, err := ParseCode(compact, m.deviceCode); err != nil {
		return err
	}
	if err := m.store.Set(ctx, SettingKeyCode, compact); err != nil {
		return errors.New("保存授权码失败，请检查存储空间后重试")
	}
	m.mu.Lock()
	m.code = compact
	m.mu.Unlock()
	return nil
}

// Clear 移除已保存的授权码，回落免费版。
func (m *Manager) Clear(ctx context.Context) error {
	if m == nil || m.store == nil {
		return errors.New("授权存储未初始化")
	}
	if err := m.store.Set(ctx, SettingKeyCode, ""); err != nil {
		return err
	}
	m.mu.Lock()
	m.code = ""
	m.mu.Unlock()
	return nil
}

// evaluate 返回当前授权码解析结果；未激活或校验失败时 claims 可为空。
func (m *Manager) evaluate() (Claims, error) {
	if m == nil {
		return Claims{}, nil
	}
	m.mu.RLock()
	code := m.code
	device := m.deviceCode
	m.mu.RUnlock()
	if strings.TrimSpace(code) == "" {
		return Claims{}, nil
	}
	return ParseCode(code, device)
}

// Snapshot 生成当前授权状态快照（按传入时间判断有效期）。
func (m *Manager) Snapshot(now time.Time) Snapshot {
	device := ""
	if m != nil {
		device = m.deviceCode
	}
	claims, err := m.evaluate()
	problem := ""
	if err != nil {
		problem = err.Error()
	}
	active := err == nil && claims.Tier != "" && claims.Tier != TierFree
	plan := TierFree
	if active {
		plan = NormalizeTier(claims.Tier)
	}
	snap := Snapshot{
		Plan:        plan,
		PlanName:    TierName(plan),
		Active:      active,
		Licensed:    active,
		MaxAccounts: TierMaxAccounts(plan),
		DeviceCode:  device,
		ExpiresAt:   claims.ExpiresAt,
		ExpiresText: FormatExpiry(claims.ExpiresAt),
		Features:    TierFeatures(plan),
		Problem:     problem,
	}
	if claims.Holder != "" {
		snap.Holder = claims.Holder
	}
	if claims.LicenseID != "" {
		snap.LicenseID = claims.LicenseID
	}
	snap.IssuedAt = claims.IssuedAt
	if active && claims.ExpiresAt > 0 && now.Unix() > claims.ExpiresAt {
		snap.Active = false
		snap.Licensed = false
		snap.Plan = TierFree
		snap.PlanName = TierName(TierFree)
		snap.MaxAccounts = TierMaxAccounts(TierFree)
		snap.Features = TierFeatures(TierFree)
		snap.Problem = "授权码已过期"
	}
	return snap
}

// ActiveSnapshot 返回按当前时间计算的授权快照。
func (m *Manager) ActiveSnapshot() Snapshot {
	return m.Snapshot(time.Now())
}

// MaxAccounts 返回当前生效套餐的账号上限。
func (m *Manager) MaxAccounts() int {
	return m.ActiveSnapshot().MaxAccounts
}

// HasFeature 判断当前套餐是否包含指定功能。
func (m *Manager) HasFeature(feature string) bool {
	return m.ActiveSnapshot().Features[feature]
}

// ---- 进程级当前授权管理器 ----
// 未调用 SetActive 时（例如单元测试）视为不启用授权限制；正式进程会在启动时注入管理器。

var (
	activeMu      sync.RWMutex
	activeManager *Manager
)

// SetActive 设置当前进程使用的授权管理器；传 nil 关闭授权限制。
func SetActive(m *Manager) {
	activeMu.Lock()
	activeManager = m
	activeMu.Unlock()
}

// Active 返回当前进程使用的授权管理器。
func Active() *Manager {
	activeMu.RLock()
	defer activeMu.RUnlock()
	return activeManager
}

// AccountLimit 返回当前允许的账号上限；未启用授权限制时返回 0 表示不限制。
func AccountLimit() int {
	m := Active()
	if m == nil {
		return 0
	}
	return m.MaxAccounts()
}

// HasFeature 判断当前进程是否允许使用某项功能；未启用授权限制时默认允许。
func HasFeature(feature string) bool {
	m := Active()
	if m == nil {
		return true
	}
	return m.HasFeature(feature)
}

// FeatureName 返回功能的中文名称，用于授权提示。
func FeatureName(feature string) string {
	switch feature {
	case FeatureAI:
		return "AI 智能回复与学习"
	case FeatureNotify:
		return "飞书消息提醒"
	case FeatureAutoTasks:
		return "自动评价 / 求花 / 收花 / 擦亮"
	case FeatureBilling:
		return "账单统计"
	case FeatureBatch:
		return "多店批量配置"
	case FeatureAutoDelivery:
		return "自动发货"
	case FeatureKeywordReply:
		return "关键词自动回复"
	case FeatureInventory:
		return "发货库存"
	case FeatureOrders:
		return "订单管理"
	case FeatureItems:
		return "商品管理"
	case FeatureSystemNotify:
		return "系统通知栏与桌面小组件"
	default:
		return "该功能"
	}
}

// UpgradeMessage 生成统一的功能未授权提示。
func UpgradeMessage(feature string) string {
	return FeatureName(feature) + "属于 Pro / Max 商业版，请在「更多 → 授权与套餐」输入授权码解锁"
}

// IsAccountLimit 判断错误链中是否包含账号上限错误。
func IsAccountLimit(err error) bool {
	return errors.Is(err, ErrAccountLimit)
}
