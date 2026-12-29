package db

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

// compactMinBytes 是触发数据库文件重建压缩的最小体积（32MB）。
// 低于该阈值时只做日志表清理，不重建文件，避免每次启动都重写整库拖慢进入速度。
const compactMinBytes = 32 * 1024 * 1024

// compactCooldown 是两次文件级 VACUUM 之间的最短间隔；避免频繁全库重写。
const compactCooldown = 24 * time.Hour

// wsMessageKeepRows 是 ws_messages 表中最多保留的最新诊断帧数量。
// 手机端仅用于异常排查，限制行数可避免高频 WS 推送把数据库撑到数 GB。
const wsMessageKeepRows = 300

// CompactSQLiteOnStartup 在服务打开数据库前执行：清理过期的诊断/日志表，
// 若数据库文件仍超过阈值，则用 VACUUM INTO 生成紧凑的新库并原子替换。
// 仅对 SQLite 生效；任何失败都不会破坏原有数据库，只记录日志后继续启动。
func CompactSQLiteOnStartup(ctx context.Context, dbURL string) {
	path := sqliteFilePath(dbURL)
	if path == "" {
		return
	}
	fi, err := os.Stat(path)
	if err != nil || fi.Size() < compactMinBytes {
		return
	}
	before := fi.Size()
	// 标记文件供 Android 前台服务识别「数据库正在瘦身」，避免启动期健康检查误判僵死而强杀进程。
	marker := path + ".compacting"
	_ = os.WriteFile(marker, []byte("compacting"), 0o600)
	defer os.Remove(marker)

	compactCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	dsn := sqliteDSN(path)
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		slog.Warn("数据库压缩：打开失败", "err", err)
		return
	}
	defer conn.Close()

	cleanupCtx, cleanupCancel := context.WithTimeout(compactCtx, 3*time.Minute)
	deleted := pruneSQLiteDiagnostics(cleanupCtx, conn)
	cleanupCancel()
	if deleted > 0 {
		slog.Info("数据库压缩：已清理过期诊断记录", "deleted", deleted)
	}

	// 将 WAL 内容合并回主库，确保 VACUUM INTO 读到最新已提交数据。
	if _, err := conn.ExecContext(compactCtx, `PRAGMA wal_checkpoint(TRUNCATE)`); err != nil {
		slog.Warn("数据库压缩：WAL checkpoint 失败", "err", err)
	}

	// 启动提速：只有确实存在明显可回收空间、且距上次压缩超过冷却期时才做全库 VACUUM。
	// 日常启动仍会执行诊断表裁剪与 WAL 截断，但不再每次重写几十上百 MB 的数据库文件。
	stamp := path + ".compact.stamp"
	if raw, err := os.ReadFile(stamp); err == nil {
		if last, parseErr := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64); parseErr == nil {
			if time.Since(time.Unix(0, last)) < compactCooldown {
				return
			}
		}
	}
	if fi2, err := os.Stat(path); err == nil && fi2.Size() >= compactMinBytes {
		var pageCount, pageSize int64
		_ = conn.QueryRowContext(compactCtx, `PRAGMA page_count`).Scan(&pageCount)
		_ = conn.QueryRowContext(compactCtx, `PRAGMA page_size`).Scan(&pageSize)
		used := pageCount * pageSize
		reclaimable := fi2.Size() - used
		if used > 0 && reclaimable < 16*1024*1024 && reclaimable < fi2.Size()/5 {
			return
		}
	} else {
		return
	}

	tmp := path + ".compact.tmp"
	_ = os.Remove(tmp)
	safe := strings.ReplaceAll(tmp, "'", "''")
	if _, err := conn.ExecContext(compactCtx, "VACUUM INTO '"+safe+"'"); err != nil {
		_ = os.Remove(tmp)
		slog.Warn("数据库压缩：VACUUM INTO 失败，保留原数据库", "err", err)
		return
	}
	// 必须在替换前关闭连接，释放 WAL/SHM 句柄。
	if err := conn.Close(); err != nil {
		_ = os.Remove(tmp)
		slog.Warn("数据库压缩：关闭连接失败", "err", err)
		return
	}

	backup := path + ".precompact"
	_ = os.Remove(backup)
	if err := os.Rename(path, backup); err != nil {
		_ = os.Remove(tmp)
		slog.Warn("数据库压缩：备份原库失败", "err", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Rename(backup, path)
		_ = os.Remove(tmp)
		slog.Warn("数据库压缩：替换数据库失败，已回滚", "err", err)
		return
	}
	_ = os.Remove(path + "-wal")
	_ = os.Remove(path + "-shm")
	_ = os.Remove(backup)
	_ = os.WriteFile(stamp, []byte(strconv.FormatInt(time.Now().UnixNano(), 10)), 0o600)

	if after, err := os.Stat(path); err == nil {
		slog.Info("数据库压缩完成",
			"before_mb", before/1024/1024, "after_mb", after.Size()/1024/1024,
			"deleted_rows", deleted)
	}
}

// pruneSQLiteDiagnostics 清理可再生的诊断与日志表，绝不触碰账号、订单、卡密、规则与聊天记录。
func pruneSQLiteDiagnostics(ctx context.Context, conn *sql.DB) int64 {
	now := time.Now().UTC()
	cutoffText := now.Add(-6 * time.Hour).Format("2006-01-02 15:04:05")
	cutoff7d := now.Add(-7 * 24 * time.Hour).Format("2006-01-02 15:04:05")

	// 先按主键快速裁剪 ws_messages，只保留最新 300 条，避免全表扫描。
	trimSQL := fmt.Sprintf(
		`DELETE FROM ws_messages WHERE id < (SELECT COALESCE(MIN(id), 0) FROM (SELECT id FROM ws_messages ORDER BY id DESC LIMIT %d))`,
		wsMessageKeepRows)
	var total int64
	if res, err := conn.ExecContext(ctx, trimSQL); err == nil {
		if n, err := res.RowsAffected(); err == nil {
			total += n
		}
	}

	rules := []struct {
		query string
		args  []any
	}{
		{`DELETE FROM ws_messages WHERE created_at < ?`, []any{cutoffText}},
		{`DELETE FROM automation_audit_events WHERE created_at < ?`, []any{now.Add(-48 * time.Hour).Unix()}},
		{`DELETE FROM security_audit_logs WHERE created_at < ?`, []any{now.Add(-3 * 24 * time.Hour).Unix()}},
		{`DELETE FROM account_login_logs WHERE created_at < ?`, []any{now.Add(-14 * 24 * time.Hour).Unix()}},
		{`DELETE FROM risk_control_logs WHERE created_at < ?`, []any{cutoff7d}},
		{`DELETE FROM scheduled_login_renew_log WHERE created_at < ?`, []any{cutoff7d}},
		{`DELETE FROM scheduled_cookies_refresh_log WHERE created_at < ?`, []any{cutoff7d}},
		{`DELETE FROM scheduled_api_cookie_renew_log WHERE created_at < ?`, []any{cutoff7d}},
	}
	for _, rule := range rules {
		if ctx.Err() != nil {
			break
		}
		res, err := conn.ExecContext(ctx, rule.query, rule.args...)
		if err != nil {
			continue // 表或列在旧版本库中可能不存在
		}
		if n, err := res.RowsAffected(); err == nil {
			total += n
		}
	}
	return total
}

// sqliteFilePath 从 dbURL 中提取 SQLite 文件路径，非 SQLite 返回空字符串。
func sqliteFilePath(dbURL string) string {
	raw := strings.TrimSpace(dbURL)
	if raw == "" {
		return ""
	}
	if idx := strings.Index(raw, "://"); idx >= 0 {
		scheme := strings.ToLower(raw[:idx])
		if scheme != "sqlite" && scheme != "sqlite3" {
			return ""
		}
		raw = raw[idx+3:]
	}
	if q := strings.IndexAny(raw, "?"); q >= 0 {
		raw = raw[:q]
	}
	return filepathClean(raw)
}

func filepathClean(p string) string {
	if p == "" {
		return ""
	}
	if strings.HasPrefix(p, "file:") {
		p = strings.TrimPrefix(p, "file:")
	}
	return strings.TrimSpace(p)
}

// SQLiteFilePath 从数据库连接地址中解析 SQLite 文件路径，非 SQLite 返回空字符串。
func SQLiteFilePath(dbURL string) string {
	return sqliteFilePath(dbURL)
}

// PruneSQLiteOnline 在服务运行期间安全地清理可再生的诊断记录并截断 WAL 文件。
// 它不会替换数据库文件，避免长连接持有旧 inode 导致写入丢失；真正的 VACUUM 文件重建只在启动时执行。
func PruneSQLiteOnline(ctx context.Context, dbURL string) int64 {
	path := sqliteFilePath(dbURL)
	if path == "" {
		return 0
	}
	if _, err := os.Stat(path); err != nil {
		return 0
	}
	cleanupCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	conn, err := sql.Open("sqlite", sqliteDSN(path))
	if err != nil {
		return 0
	}
	defer conn.Close()
	deleted := pruneSQLiteDiagnostics(cleanupCtx, conn)
	_, _ = conn.ExecContext(cleanupCtx, `PRAGMA wal_checkpoint(TRUNCATE)`)
	return deleted
}
