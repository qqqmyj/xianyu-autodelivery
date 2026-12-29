package db

import (
	"context"
	"path/filepath"
	"slices"
	"testing"
)

// TestAutoFlowerTriggerPersistsAndFiltersDueOrders 验证求花时机持久化与按时机筛选候选订单。
func TestAutoFlowerTriggerPersistsAndFiltersDueOrders(t *testing.T) {
	ctx := context.Background()
	conn, _, err := Open(ctx, filepath.Join(t.TempDir(), "flower_trigger.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer conn.Close()
	store := NewStore(conn, DialectSQLite)
	userRes, err := conn.ExecContext(ctx, `INSERT INTO users(username,email,password_hash) VALUES('flower_tester','flower@local','x')`)
	if err != nil {
		t.Fatalf("insert user: %v", err)
	}
	userID, err := userRes.LastInsertId()
	if err != nil {
		t.Fatalf("user id: %v", err)
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO cookies(id,value,user_id) VALUES('acc1','',?)`, userID); err != nil {
		t.Fatalf("insert cookie: %v", err)
	}

	// 默认求花时机为发货后，兼容旧账号配置。
	def, err := store.AccountTasks.Get(ctx, "acc1")
	if err != nil || def.AutoFlowerTrigger != AutoFlowerTriggerDelivery {
		t.Fatalf("default trigger=%q err=%v", def.AutoFlowerTrigger, err)
	}
	settings := defaultAccountTaskSettings("acc1")
	settings.AutoFlowerEnabled = true
	settings.AutoFlowerTrigger = AutoFlowerTriggerConfirmed
	if err := store.AccountTasks.Upsert(ctx, settings); err != nil {
		t.Fatalf("Upsert: %v", err)
	}
	saved, err := store.AccountTasks.Get(ctx, "acc1")
	if err != nil || saved.AutoFlowerTrigger != AutoFlowerTriggerConfirmed {
		t.Fatalf("saved trigger=%q err=%v", saved.AutoFlowerTrigger, err)
	}

	_, err = conn.ExecContext(ctx, `INSERT INTO orders(order_id,cookie_id,order_status,shipped_at,completed_at)
		VALUES('order-shipped','acc1','shipped','2026-12-30 00:01:00',''),
		       ('order-completed','acc1','completed','2026-12-29 10:00:00','2026-12-30 00:10:00')`)
	if err != nil {
		t.Fatalf("insert orders: %v", err)
	}

	deliveryIDs, err := store.AccountTasks.DueAutoFlowerOrderIDsByTrigger(ctx, "acc1", 20, AutoFlowerTriggerDelivery)
	if err != nil || !slices.Contains(deliveryIDs, "order-shipped") || !slices.Contains(deliveryIDs, "order-completed") {
		t.Fatalf("delivery ids=%v err=%v", deliveryIDs, err)
	}
	confirmedIDs, err := store.AccountTasks.DueAutoFlowerOrderIDsByTrigger(ctx, "acc1", 20, AutoFlowerTriggerConfirmed)
	if err != nil || !slices.Contains(confirmedIDs, "order-completed") || slices.Contains(confirmedIDs, "order-shipped") {
		t.Fatalf("confirmed ids=%v err=%v", confirmedIDs, err)
	}
}
