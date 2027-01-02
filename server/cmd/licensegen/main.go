// Command licensegen 是作者离线签发与核验授权码的工具；私钥只在作者本机保存，不随 App 分发。
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"xianyu-go/internal/license"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	switch os.Args[1] {
	case "genkey":
		runGenKey(os.Args[2:])
	case "sign":
		runSign(os.Args[2:])
	case "verify":
		runVerify(os.Args[2:])
	case "device":
		runDevice(os.Args[2:])
	default:
		usage()
		os.Exit(2)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "用法：licensegen <genkey|sign|verify|device> [参数]")
	fmt.Fprintln(os.Stderr, "  genkey -out private.key                 生成 Ed25519 密钥对（公钥打印到标准输出）")
	fmt.Fprintln(os.Stderr, "  sign -key private.key -tier pro -device XY-XXXX-XXXX-XXXX [-days 30] [-holder 买家] [-id 单号]")
	fmt.Fprintln(os.Stderr, "  verify -code XYLIC1.xxx.yyy [-device XY-XXXX-XXXX-XXXX]")
	fmt.Fprintln(os.Stderr, "  device -raw <原始设备标识>              查看由原始设备标识派生的设备码")
}

func runGenKey(args []string) {
	fs := flag.NewFlagSet("genkey", flag.ExitOnError)
	out := fs.String("out", "", "私钥输出文件（hex，权限 0600）")
	_ = fs.Parse(args)
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		fatal(err)
	}
	pubHex := hex.EncodeToString(pub)
	privHex := hex.EncodeToString(priv)
	fmt.Printf("PUBLIC_KEY=%s\n", pubHex)
	if strings.TrimSpace(*out) == "" {
		fmt.Printf("PRIVATE_KEY=%s\n", privHex)
		return
	}
	if err := os.WriteFile(*out, []byte(privHex+"\n"), 0o600); err != nil {
		fatal(err)
	}
	fmt.Printf("私钥已写入 %s（请妥善保管，不要提交到 Git 或发给他人）\n", *out)
}

func readPrivateKey(path string) ed25519.PrivateKey {
	raw, err := os.ReadFile(path)
	if err != nil {
		fatal(fmt.Errorf("读取私钥失败: %w", err))
	}
	key, err := hex.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil {
		fatal(fmt.Errorf("私钥不是有效的 hex: %w", err))
	}
	if len(key) == ed25519.SeedSize {
		return ed25519.NewKeyFromSeed(key)
	}
	if len(key) != ed25519.PrivateKeySize {
		fatal(fmt.Errorf("私钥长度无效：%d", len(key)))
	}
	return ed25519.PrivateKey(key)
}

func runSign(args []string) {
	fs := flag.NewFlagSet("sign", flag.ExitOnError)
	keyPath := fs.String("key", "", "私钥文件路径")
	tier := fs.String("tier", "pro", "套餐：pro 或 max")
	device := fs.String("device", "", "绑定设备码（XY-XXXX-XXXX-XXXX）")
	days := fs.Int("days", 0, "有效天数；0 表示永久有效")
	holder := fs.String("holder", "", "持有人备注（可选）")
	id := fs.String("id", "", "授权单号（可选）")
	_ = fs.Parse(args)
	if strings.TrimSpace(*keyPath) == "" {
		fatal(fmt.Errorf("缺少 -key 私钥文件路径"))
	}
	priv := readPrivateKey(*keyPath)
	claims := license.Claims{
		Tier:      strings.TrimSpace(*tier),
		Device:    strings.TrimSpace(*device),
		Holder:    strings.TrimSpace(*holder),
		LicenseID: strings.TrimSpace(*id),
		IssuedAt:  time.Now().Unix(),
	}
	if *days > 0 {
		claims.ExpiresAt = time.Now().Add(time.Duration(*days) * 24 * time.Hour).Unix()
	}
	code, err := license.SignCode(claims, priv)
	if err != nil {
		fatal(err)
	}
	fmt.Println(code)
	fmt.Fprintf(os.Stderr, "已签发：套餐=%s 设备=%s 有效期=%s 持有人=%s\n",
		license.TierName(claims.Tier), strings.ToUpper(claims.Device), license.FormatExpiry(claims.ExpiresAt), claims.Holder)
}

func runVerify(args []string) {
	fs := flag.NewFlagSet("verify", flag.ExitOnError)
	code := fs.String("code", "", "授权码")
	device := fs.String("device", "", "设备码；为空时跳过设备一致性校验")
	_ = fs.Parse(args)
	claims, err := license.ParseSignature(*code)
	if err == nil && strings.TrimSpace(*device) != "" {
		claims, err = license.ParseCode(*code, *device)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "校验失败：", err)
		os.Exit(1)
	}
	fmt.Printf("校验通过：套餐=%s 设备=%s 有效期=%s 持有人=%s 单号=%s\n",
		license.TierName(claims.Tier), normalizeDevice(claims.Device), license.FormatExpiry(claims.ExpiresAt), claims.Holder, claims.LicenseID)
}

// normalizeDevice 仅用于输出展示，统一设备码为大写。
func normalizeDevice(device string) string {
	return strings.ToUpper(strings.TrimSpace(device))
}

func runDevice(args []string) {
	fs := flag.NewFlagSet("device", flag.ExitOnError)
	raw := fs.String("raw", "", "原始设备标识")
	_ = fs.Parse(args)
	if strings.TrimSpace(*raw) == "" {
		fatal(fmt.Errorf("缺少 -raw 参数"))
	}
	fmt.Println(license.DeviceCode(*raw))
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "错误：", err)
	os.Exit(1)
}
