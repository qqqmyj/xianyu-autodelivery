package notify

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestSendPushPlus 验证 PushPlus 多渠道参数与 token 必填校验。
func TestSendPushPlus(t *testing.T) {
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/send" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Errorf("decode body: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":200,"msg":"请求成功"}`))
	}))
	defer srv.Close()

	n := notifierWithRedirectClient(srv.Listener.Addr().String())
	cfg := map[string]any{"token": "tk", "channel": "wechat,app,mail", "topic": "group1"}
	if err := n.sendPushPlus(cfg, "✅ 付款发货成功\n买家：测试"); err != nil {
		t.Fatalf("sendPushPlus failed: %v", err)
	}
	if got["token"] != "tk" || got["channel"] != "wechat,app,mail" || got["topic"] != "group1" {
		t.Fatalf("unexpected pushplus payload: %v", got)
	}
	if got["title"] != "✅ 付款发货成功" || got["template"] != "markdown" {
		t.Fatalf("unexpected title/template: %v", got)
	}
	if err := n.sendPushPlus(map[string]any{}, "msg"); err == nil {
		t.Fatal("missing token should fail")
	}
}
