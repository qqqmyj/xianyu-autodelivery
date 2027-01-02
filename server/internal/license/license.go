// Package license 实现离线授权码的校验、设备绑定与套餐能力判断。
//
// 授权码由作者使用离线私钥签发，App 内只内置 Ed25519 公钥验签，不需要联网也不需要授权服务器。
// 授权码绑定设备码并有可选到期时间；校验失败、过期或未激活时自动回落到免费版（1 个账号）。
package license

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const (
	// codePrefix 是授权码前缀与签名载荷域分隔标识。
	codePrefix = "XYLIC1"
	// codeVersion 是当前授权码载荷版本。
	codeVersion = 1

	// TierFree 是免费版套餐标识。
	TierFree = "free"
	// TierPro 是 Pro 套餐标识（最多 10 个账号与 AI / 飞书 / 账单 / 自动任务）。
	TierPro = "pro"
	// TierMax 是 Max 套餐标识（最多 50 个账号，含 Pro 全部能力）。
	TierMax = "max"

	// FeatureAI 表示 AI 智能回复、AI 试问与从聊天记录学习。
	FeatureAI = "ai"
	// FeatureNotify 表示飞书群机器人与消息提醒通道。
	FeatureNotify = "notify"
	// FeatureAutoTasks 表示自动评价、自动求花与每日擦亮。
	FeatureAutoTasks = "auto_tasks"
	// FeatureBilling 表示账单统计（收入/支出/结余）。
	FeatureBilling = "billing"
	// FeatureBatch 表示多店批量配置。
	FeatureBatch = "batch"

	// 以下为免费版自带功能权限，所有套餐均默认开启。
	FeatureAutoDelivery = "auto_delivery"
	FeatureKeywordReply = "keyword_reply"
	FeatureInventory    = "inventory"
	FeatureOrders       = "orders"
	FeatureItems        = "items"
	FeatureSystemNotify = "system_notify"

	// FreeMaxAccounts 是免费版允许的账号数量。
	FreeMaxAccounts = 1
	// ProMaxAccounts 是 Pro 版允许的账号数量。
	ProMaxAccounts = 10
	// MaxMaxAccounts 是 Max 版允许的账号数量。
	MaxMaxAccounts = 50

	// SettingKeyCode 是授权码在系统设置中的持久化键。
	SettingKeyCode = "license.code"
	// SettingKeyDeviceSeed 是无设备 ID 时的随机种子持久化键。
	SettingKeyDeviceSeed = "license.device_seed"
)

// 授权码校验失败时的哨兵错误，调用方可用 errors.Is 分支。
var (
	// ErrInvalidFormat 表示授权码结构不完整或前缀错误。
	ErrInvalidFormat = errors.New("授权码格式不正确，请完整粘贴以 XYLIC1. 开头的授权码")
	// ErrInvalidSignature 表示授权码签名校验失败或被篡改。
	ErrInvalidSignature = errors.New("授权码签名无效，请确认授权码完整且未被修改")
	// ErrDeviceMismatch 表示授权码绑定的设备码与当前设备不一致。
	ErrDeviceMismatch = errors.New("授权码绑定的设备与本机不一致")
	// ErrExpired 表示授权码已超过有效期。
	ErrExpired = errors.New("授权码已过期")
	// ErrUnsupportedVersion 表示授权码版本高于当前 App 支持范围。
	ErrUnsupportedVersion = errors.New("授权码版本不受支持，请更新 App 后重试")
	// ErrAccountLimit 表示新增或启动账号超过当前套餐账号上限。
	ErrAccountLimit = errors.New("账号数量已达当前套餐上限")
)

// Claims 是授权码载荷；由作者私钥签名后编码进授权码。
type Claims struct {
	// Version 是载荷版本，目前固定为 1。
	Version int `json:"v"`
	// LicenseID 是可选的授权单号，便于作者核对签发记录。
	LicenseID string `json:"id,omitempty"`
	// Tier 是套餐标识：pro / max。
	Tier string `json:"tier"`
	// Device 是绑定设备码，格式形如 XY-XXXX-XXXX-XXXX。
	Device string `json:"device"`
	// Holder 是可选的授权持有人备注。
	Holder string `json:"holder,omitempty"`
	// IssuedAt 是签发时间（Unix 秒）。
	IssuedAt int64 `json:"iat"`
	// ExpiresAt 是到期时间（Unix 秒）；0 表示永久有效。
	ExpiresAt int64 `json:"exp,omitempty"`
}

// NormalizeTier 把输入收敛到受支持的套餐标识，未知值回落到免费版。
func NormalizeTier(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case TierPro:
		return TierPro
	case TierMax:
		return TierMax
	default:
		return TierFree
	}
}

// TierName 返回套餐的中文显示名。
func TierName(tier string) string {
	switch NormalizeTier(tier) {
	case TierPro:
		return "Pro 版"
	case TierMax:
		return "Max 版"
	default:
		return "免费版"
	}
}

// TierMaxAccounts 返回套餐允许的账号数量上限。
func TierMaxAccounts(tier string) int {
	switch NormalizeTier(tier) {
	case TierPro:
		return ProMaxAccounts
	case TierMax:
		return MaxMaxAccounts
	default:
		return FreeMaxAccounts
	}
}

// TierFeatures 返回套餐包含的功能开关。
func TierFeatures(tier string) map[string]bool {
	features := map[string]bool{
		// 免费功能权限：所有套餐（含未激活的免费版）均开放。
		FeatureAutoDelivery: true,
		FeatureKeywordReply: true,
		FeatureInventory:    true,
		FeatureOrders:       true,
		FeatureItems:        true,
		FeatureSystemNotify: true,
		// 商业版功能：免费版默认全部关闭，激活 Pro / Max 后按套餐开启。
		FeatureAI:        false,
		FeatureNotify:    false,
		FeatureAutoTasks: false,
		FeatureBilling:   false,
		FeatureBatch:     false,
	}
	switch NormalizeTier(tier) {
	case TierPro:
		features[FeatureAI] = true
		features[FeatureNotify] = true
		features[FeatureAutoTasks] = true
		features[FeatureBilling] = true
	case TierMax:
		features[FeatureAI] = true
		features[FeatureNotify] = true
		features[FeatureAutoTasks] = true
		features[FeatureBilling] = true
		features[FeatureBatch] = true
	}
	return features
}

// embeddedPublicKey 是内置验签公钥；测试中可替换为临时密钥。
var embeddedPublicKey = mustDecodePublicKey(publicKeyHex)

// mustDecodePublicKey 解析 hex 公钥，长度错误时直接 panic（构建期常量错误应尽早暴露）。
func mustDecodePublicKey(h string) ed25519.PublicKey {
	raw, err := hex.DecodeString(strings.TrimSpace(h))
	if err != nil || len(raw) != ed25519.PublicKeySize {
		panic("license: 内置公钥格式无效")
	}
	return ed25519.PublicKey(raw)
}

// DeviceCode 由原始设备标识派生展示/绑定用的设备码。
// 使用带域分隔的 SHA-256 截断并做 Base32 分组，避免直接暴露系统原始设备 ID。
func DeviceCode(rawDeviceID string) string {
	trimmed := strings.TrimSpace(rawDeviceID)
	if trimmed == "" {
		trimmed = "unknown-device"
	}
	sum := sha256.Sum256([]byte("xianyu-license-device-v1:" + trimmed))
	encoded := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(sum[:10])
	return "XY-" + encoded[0:4] + "-" + encoded[4:8] + "-" + encoded[8:12] + "-" + encoded[12:16]
}

// SignCode 使用 Ed25519 私钥签发授权码；仅供离线签发工具调用，App 内不会调用。
func SignCode(claims Claims, privateKey ed25519.PrivateKey) (string, error) {
	if len(privateKey) != ed25519.PrivateKeySize {
		return "", errors.New("签名私钥长度无效")
	}
	claims.Version = codeVersion
	claims.Tier = NormalizeTier(claims.Tier)
	if claims.Tier == TierFree {
		return "", errors.New("授权套餐只能是 pro 或 max")
	}
	claims.Device = normalizeDeviceCode(claims.Device)
	if claims.Device == "" {
		return "", errors.New("缺少绑定设备码")
	}
	if claims.IssuedAt <= 0 {
		claims.IssuedAt = time.Now().Unix()
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	payloadPart := base64.RawURLEncoding.EncodeToString(payload)
	signedPart := codePrefix + "." + payloadPart
	signature := ed25519.Sign(privateKey, []byte(signedPart))
	return signedPart + "." + base64.RawURLEncoding.EncodeToString(signature), nil
}

// normalizeDeviceCode 统一设备码大小写并校验展示格式。
func normalizeDeviceCode(code string) string {
	c := strings.ToUpper(strings.TrimSpace(code))
	if c == "" {
		return ""
	}
	if !strings.HasPrefix(c, "XY-") {
		c = "XY-" + strings.TrimPrefix(c, "XY")
	}
	return c
}

// ParseCode 解析并校验授权码的签名、设备绑定与有效期。
// 即使校验失败，只要签名结构可解析也会返回解析出的 Claims，便于界面展示到期时间或绑定设备。
func ParseCode(code, deviceCode string) (Claims, error) {
	claims, err := ParseSignature(code)
	if err != nil {
		return claims, err
	}
	if normalizeDeviceCode(claims.Device) != normalizeDeviceCode(deviceCode) {
		return claims, fmt.Errorf("%w（授权设备：%s）", ErrDeviceMismatch, normalizeDeviceCode(claims.Device))
	}
	if claims.ExpiresAt > 0 && time.Now().Unix() > claims.ExpiresAt {
		return claims, fmt.Errorf("%w（到期时间：%s）", ErrExpired, FormatExpiry(claims.ExpiresAt))
	}
	return claims, nil
}

// ParseSignature 只校验授权码结构、载荷版本与 Ed25519 签名，不检查设备绑定与有效期。
// 供签发工具离线核对授权码内容使用；App 内激活必须调用 ParseCode。
func ParseSignature(code string) (Claims, error) {
	compact := compactCode(code)
	parts := strings.Split(compact, ".")
	if len(parts) != 3 || parts[0] != codePrefix || parts[1] == "" || parts[2] == "" {
		return Claims{}, ErrInvalidFormat
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return Claims{}, ErrInvalidFormat
	}
	signature, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || len(signature) != ed25519.SignatureSize {
		return Claims{}, ErrInvalidSignature
	}
	var claims Claims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return Claims{}, ErrInvalidFormat
	}
	if claims.Version != codeVersion {
		return claims, ErrUnsupportedVersion
	}
	if !ed25519.Verify(embeddedPublicKey, []byte(parts[0]+"."+parts[1]), signature) {
		return Claims{}, ErrInvalidSignature
	}
	if claims.Tier != TierPro && claims.Tier != TierMax {
		return claims, ErrInvalidFormat
	}
	return claims, nil
}

// compactCode 去掉粘贴带来的空白、换行与首尾引号。
func compactCode(code string) string {
	replacer := strings.NewReplacer(" ", "", "\n", "", "\r", "", "\t", "", "\"", "", "'", "")
	return replacer.Replace(strings.TrimSpace(code))
}

// FormatExpiry 把到期时间格式化为中文日期时间；0 表示永久有效。
func FormatExpiry(unix int64) string {
	if unix <= 0 {
		return "永久有效"
	}
	return time.Unix(unix, 0).In(time.FixedZone("CST", 8*3600)).Format("2006-01-02 15:04")
}
