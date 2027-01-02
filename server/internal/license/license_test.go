package license

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
)

type memStore struct {
	mu   sync.Mutex
	vals map[string]string
}

func (s *memStore) Get(_ context.Context, key string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.vals[key], nil
}

func (s *memStore) Set(_ context.Context, key, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.vals == nil {
		s.vals = map[string]string{}
	}
	s.vals[key] = value
	return nil
}

func withTestKey(t *testing.T) (ed25519.PublicKey, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	old := embeddedPublicKey
	embeddedPublicKey = pub
	t.Cleanup(func() { embeddedPublicKey = old })
	return pub, priv
}

func issue(t *testing.T, priv ed25519.PrivateKey, tier, device string, exp int64) string {
	t.Helper()
	code, err := SignCode(Claims{Tier: tier, Device: device, Holder: "测试用户", ExpiresAt: exp, IssuedAt: time.Now().Unix() - 10}, priv)
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	return code
}

func TestDeviceCodeFormatAndStable(t *testing.T) {
	a := DeviceCode("android-id-123")
	b := DeviceCode(" android-id-123 ")
	if a != b {
		t.Fatalf("device code not stable: %q vs %q", a, b)
	}
	if !strings.HasPrefix(a, "XY-") || len(a) != 22 {
		t.Fatalf("unexpected device code %q len=%d", a, len(a))
	}
	if a == DeviceCode("android-id-456") {
		t.Fatalf("different raw ids produced same device code")
	}
}

func TestParseCodeVariants(t *testing.T) {
	_, priv := withTestKey(t)
	device := DeviceCode("raw-device")
	code := issue(t, priv, TierPro, device, 0)

	got, err := ParseCode(code, device)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if got.Tier != TierPro || got.Holder != "测试用户" {
		t.Fatalf("claims mismatch: %+v", got)
	}

	// 粘贴带换行与空格仍可识别。
	if _, err := ParseCode("\n  "+code[:12]+"\n"+code[12:]+"  ", device); err != nil {
		t.Fatalf("parse with whitespace: %v", err)
	}
	// 篡改载荷必须被拒绝。
	tampered := code[:len(code)-3] + "abc"
	if _, err := ParseCode(tampered, device); !errors.Is(err, ErrInvalidSignature) {
		t.Fatalf("tampered err = %v, want invalid signature", err)
	}
	// 设备不匹配。
	if _, err := ParseCode(code, DeviceCode("other")); !errors.Is(err, ErrDeviceMismatch) {
		t.Fatalf("device mismatch err = %v", err)
	}
	// 过期。
	expired := issue(t, priv, TierMax, device, time.Now().Add(-time.Minute).Unix())
	if _, err := ParseCode(expired, device); !errors.Is(err, ErrExpired) {
		t.Fatalf("expired err = %v", err)
	}
	// 格式错误。
	if _, err := ParseCode("hello", device); !errors.Is(err, ErrInvalidFormat) {
		t.Fatalf("bad format err = %v", err)
	}
}

func TestManagerLifecycle(t *testing.T) {
	_, priv := withTestKey(t)
	store := &memStore{}
	mgr := NewManager("raw-device", store)
	device := mgr.DeviceCode()

	// 默认免费版：1 个账号、无高级功能。
	snap := mgr.ActiveSnapshot()
	if snap.Plan != TierFree || snap.Active || snap.MaxAccounts != 1 {
		t.Fatalf("default snapshot unexpected: %+v", snap)
	}
	if mgr.HasFeature(FeatureAI) {
		t.Fatalf("free plan should not include AI")
	}

	// 未激活时清空状态。
	ctx := context.Background()
	mgr.Load(ctx)
	if mgr.ActiveSnapshot().Plan != TierFree {
		t.Fatalf("load empty changed state")
	}

	// Pro 激活。
	proCode := issue(t, priv, TierPro, device, time.Now().Add(24*time.Hour).Unix())
	if err := mgr.Activate(ctx, proCode); err != nil {
		t.Fatalf("activate pro: %v", err)
	}
	snap = mgr.ActiveSnapshot()
	if snap.Plan != TierPro || !snap.Active || snap.MaxAccounts != 10 {
		t.Fatalf("pro snapshot unexpected: %+v", snap)
	}
	if !mgr.HasFeature(FeatureAI) || mgr.HasFeature(FeatureBatch) {
		t.Fatalf("pro features unexpected: %+v", snap.Features)
	}

	// 持久化后重新加载仍是 Pro。
	reloaded := NewManager("raw-device", store)
	reloaded.Load(ctx)
	if reloaded.ActiveSnapshot().Plan != TierPro {
		t.Fatalf("reload lost pro: %+v", reloaded.ActiveSnapshot())
	}

	// 非法授权码不覆盖当前有效授权。
	if err := mgr.Activate(ctx, "bad-code"); !errors.Is(err, ErrInvalidFormat) {
		t.Fatalf("bad activate err = %v", err)
	}
	if mgr.ActiveSnapshot().Plan != TierPro {
		t.Fatalf("invalid activation changed current license")
	}

	// Max 覆盖 Pro。
	maxCode := issue(t, priv, TierMax, device, 0)
	if err := mgr.Activate(ctx, maxCode); err != nil {
		t.Fatalf("activate max: %v", err)
	}
	snap = mgr.ActiveSnapshot()
	if snap.Plan != TierMax || snap.MaxAccounts != 50 || !snap.Features[FeatureBatch] || snap.ExpiresText != "永久有效" {
		t.Fatalf("max snapshot unexpected: %+v", snap)
	}

	// 清除后回落免费。
	if err := mgr.Clear(ctx); err != nil {
		t.Fatal(err)
	}
	if mgr.ActiveSnapshot().Plan != TierFree {
		t.Fatalf("clear did not revert to free")
	}
}

func TestSnapshotExpiredShowsFreeButKeepsInfo(t *testing.T) {
	_, priv := withTestKey(t)
	store := &memStore{}
	mgr := NewManager("raw-device", store)
	exp := time.Now().Add(-time.Hour).Unix()
	code := issue(t, priv, TierPro, mgr.DeviceCode(), exp)
	store.vals = map[string]string{SettingKeyCode: code}
	mgr.Load(context.Background())
	snap := mgr.ActiveSnapshot()
	if snap.Active || snap.Plan != TierFree || snap.MaxAccounts != 1 {
		t.Fatalf("expired license should fall back to free: %+v", snap)
	}
	if snap.Problem == "" || snap.ExpiresAt != exp {
		t.Fatalf("expired snapshot should expose problem and expiry: %+v", snap)
	}
}

func TestGlobalActiveHelpers(t *testing.T) {
	old := Active()
	t.Cleanup(func() { SetActive(old) })

	SetActive(nil)
	if AccountLimit() != 0 || !HasFeature(FeatureAI) {
		t.Fatalf("nil manager should disable gating")
	}

	_, priv := withTestKey(t)
	store := &memStore{}
	mgr := NewManager("raw-device", store)
	SetActive(mgr)
	if AccountLimit() != 1 || HasFeature(FeatureAI) {
		t.Fatalf("free manager gating wrong: limit=%d ai=%v", AccountLimit(), HasFeature(FeatureAI))
	}
	if err := mgr.Activate(context.Background(), issue(t, priv, TierPro, mgr.DeviceCode(), 0)); err != nil {
		t.Fatal(err)
	}
	if AccountLimit() != 10 || !HasFeature(FeatureAI) {
		t.Fatalf("pro manager gating wrong: limit=%d ai=%v", AccountLimit(), HasFeature(FeatureAI))
	}
}

func TestFreeFeaturesAlwaysEnabledAndPaidOffByDefault(t *testing.T) {
	free := TierFeatures(TierFree)
	for _, feature := range []string{FeatureAutoDelivery, FeatureKeywordReply, FeatureInventory, FeatureOrders, FeatureItems, FeatureSystemNotify} {
		if !free[feature] {
			t.Fatalf("free feature %s should be enabled", feature)
		}
		if FeatureName(feature) == "该功能" {
			t.Fatalf("free feature %s should have a display name", feature)
		}
	}
	for _, feature := range []string{FeatureAI, FeatureNotify, FeatureAutoTasks, FeatureBilling, FeatureBatch} {
		if free[feature] {
			t.Fatalf("paid feature %s must be off by default on free tier", feature)
		}
	}
	pro := TierFeatures(TierPro)
	for _, feature := range []string{FeatureAI, FeatureNotify, FeatureAutoTasks, FeatureBilling} {
		if !pro[feature] {
			t.Fatalf("pro should enable %s", feature)
		}
	}
	if pro[FeatureBatch] {
		t.Fatal("batch should be Max-only")
	}
}
