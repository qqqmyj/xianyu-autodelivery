package engine

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"xianyu-go/internal/db"
)

// localOwnershipHandlerFixture 在角色仓储夹具上补充本地商品归属结果，用于验证商品资料增强不阻断聊天直读回复。
type localOwnershipHandlerFixture struct {
	*roleHandlerFixture
	// owned 表示当前测试商品是否存在于账号的有效本地商品集合。
	owned bool
	// ownershipErr 是本地归属查询按场景返回的数据库错误。
	ownershipErr error
}

// ItemBelongsToAccount 返回本地商品归属夹具，不读取真实数据库或账号凭证。
func (fixture *localOwnershipHandlerFixture) ItemBelongsToAccount(_ context.Context, _, _ string) (bool, error) {
	return fixture.owned, fixture.ownershipErr
}

// roleHandlerFixture 在内存中保存会话角色，并复用 recordingHandler 观察消息业务旁路。
type roleHandlerFixture struct {
	*recordingHandler
	// roleMu 保护角色快照及读写次数。
	roleMu sync.Mutex
	// role 保存当前会话与商品绑定的角色结论。
	role db.ChatSession
	// roleReads 和 roleWrites 分别记录本地角色读取与持久化次数。
	roleReads, roleWrites int
	// roleWriteErr 是角色持久化夹具按场景返回的错误。
	roleWriteErr error
	// handled 在消息业务处理完成后接收通知，供时序测试建立屏障。
	handled chan struct{}
	// handledOnce 保证多条消息只发送一次完成通知。
	handledOnce sync.Once
}

// HandleChatMessage 先记录业务消息，再通知时序测试本地处理已经完成。
func (fixture *roleHandlerFixture) HandleChatMessage(ctx context.Context, message ChatMessage) error {
	// err 保存基础记录处理器的执行结果。
	err := fixture.recordingHandler.HandleChatMessage(ctx, message)
	if fixture.handled != nil {
		fixture.handledOnce.Do(func() { fixture.handled <- struct{}{} })
	}
	return err
}

// ChatSessionRole 返回内存角色；角色绑定商品不一致时返回 unknown。
func (fixture *roleHandlerFixture) ChatSessionRole(_ context.Context, accountID, chatID, itemID string) (db.ChatSession, error) {
	fixture.roleMu.Lock()
	defer fixture.roleMu.Unlock()
	fixture.roleReads++
	if fixture.role.RoleItemID != itemID {
		return db.ChatSession{CookieID: accountID, ChatID: chatID, ItemID: itemID, AccountRole: "unknown"}, nil
	}
	return fixture.role, nil
}

// SaveChatSessionRole 固定首次本地商品归属结论，供后续消息只读本地缓存。
func (fixture *roleHandlerFixture) SaveChatSessionRole(_ context.Context, accountID, chatID, itemID, accountRole, buyerUserID, sellerUserID, roleSource string) error {
	fixture.roleMu.Lock()
	defer fixture.roleMu.Unlock()
	fixture.roleWrites++
	if fixture.roleWriteErr != nil {
		return fixture.roleWriteErr
	}
	fixture.role = db.ChatSession{CookieID: accountID, ChatID: chatID, ItemID: itemID, AccountRole: accountRole, BuyerUserID: buyerUserID, SellerUserID: sellerUserID, RoleItemID: itemID, RoleSource: roleSource}
	return nil
}

// chatOnlyRoleFixture 在角色夹具上补充按会话读取角色的能力，无商品 ID 时仍能排除买家身份会话。
type chatOnlyRoleFixture struct {
	*roleHandlerFixture
}

// ChatRoleForChat 返回会话级角色结论，与商品无关。
func (fixture *chatOnlyRoleFixture) ChatRoleForChat(_ context.Context, accountID, chatID string) (db.ChatSession, error) {
	fixture.roleMu.Lock()
	defer fixture.roleMu.Unlock()
	if fixture.role.ChatID != chatID {
		return db.ChatSession{CookieID: accountID, ChatID: chatID, AccountRole: "unknown"}, nil
	}
	return fixture.role, nil
}

// TestBuyerMessagesRemainVisibleWithoutAutoReply 验证聊天内容直读模式下，买家消息无论是否关联
// 本地商品都会进入自动回复链，且自身发出的消息不会触发自动回复；t 管理夹具。
func TestBuyerMessagesRemainVisibleWithoutAutoReply(t *testing.T) {
	// seller 表示商品是否存在于本地商品库，新语义下两者都应回复。
	for _, seller := range []bool{false, true} {
		// apiReply 表示本次使用 API 回复或默认回复。
		for _, apiReply := range []bool{false, true} {
			// store、cleanup 提供独立数据库，防止默认回复发送记录跨场景污染。
			store, cleanup := newReplyStore(t)
			// fixtureErr 是默认回复配置写入结果。
			if _, fixtureErr := store.DB.ExecContext(context.Background(), `INSERT INTO default_replies (cookie_id,enabled,reply_content) VALUES ('cid',1,'默认回复')`); fixtureErr != nil {
				cleanup()
				t.Fatal(fixtureErr)
			}
			// sender 记录真实回复链发送的文本和图片；主测试仅在完成通道关闭后读取。
			sender := &recordingSender{}
			// api 提供可计数的 API 回复。
			api := &fakeAPIReplier{result: &ReplyResult{Text: "API 回复"}}
			// reply 是待测回复链，默认场景不装配 API 优先层。
			reply := NewReplyService("cid", store, sender, nil, nil, nil)
			if apiReply {
				reply.api = api
			}
			// observer 记录发给业务旁路的聊天，并提供本地商品归属事实。
			observer := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}, owned: seller}
			// done 在每个生命周期任务结束时收到一个信号。
			done := make(chan struct{}, 4)
			// dispatcher 注入本地商品归属和完成通知，不启动账号网络连接。
			dispatcher := newMessageDispatcher(messageDispatcherConfig{
				CookieID: "cid", Reply: reply,
				CurrentCookie:  func() string { return "unb=123" },
				CurrentHandler: func() Handler { return observer },
				BeginTask: func() (context.Context, func(), bool) {
					return context.Background(), func() { done <- struct{}{} }, true
				},
			})
			dispatcher.scheduleDebouncedReply(chatMsg("你好", "conversation-item", "conversation"))
			// finished 统计已结束的生命周期任务数。
			for finished := 0; finished < 2; finished++ {
				select {
				case <-done:
				case <-time.After(5 * time.Second):
					t.Fatal("防抖消息未完成")
				}
			}
			dispatcher.stop()
			cleanup()
			if len(observer.chats) != 1 {
				t.Fatal("身份门禁不应丢弃买家侧聊天消息")
			}
			if len(sender.texts) != 1 {
				t.Fatal("买家聊天消息应直接触发自动回复，不再受本地商品库门禁限制")
			}
			if seller && observer.roleWrites != 1 {
				t.Fatalf("本地商品归属应只写入一次角色事实: save=%d", observer.roleWrites)
			}
		}
	}
}

// TestReplyIdentityUsesPersistedRole 验证已确认的卖家/买家角色继续决定自动回复资格。
func TestReplyIdentityUsesPersistedRole(t *testing.T) {
	// observer 保存已确认的会话角色。
	observer := &chatOnlyRoleFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}}
	// dispatcher 使用固定账号身份和会话角色。
	dispatcher := newMessageDispatcher(messageDispatcherConfig{
		CurrentCookie:  func() string { return "unb=self" },
		CurrentHandler: func() Handler { return observer },
	})
	// message 是绑定固定账号、会话和商品的入站消息。
	message := ChatMessage{AccountID: "cid", ChatID: "chat", ItemID: "item", SenderUserID: "buyer"}
	// 无角色时按聊天内容允许回复。
	if !dispatcher.canAutoReply(context.Background(), message) {
		t.Fatal("未知角色会话应允许依据聊天内容回复")
	}
	// 已确认为当前账号是卖家时允许回复。
	observer.role = db.ChatSession{CookieID: "cid", ChatID: "chat", AccountRole: "seller", BuyerUserID: "buyer", SellerUserID: "self", RoleItemID: "item", RoleSource: "local_item"}
	if !dispatcher.canAutoReply(context.Background(), message) {
		t.Fatal("已确认卖家角色应允许自动回复")
	}
	// 已确认为当前账号是买家时，对方是卖家，不得自动回复。
	observer.role.AccountRole = "buyer"
	if dispatcher.canAutoReply(context.Background(), message) {
		t.Fatal("当前账号为买家时不得自动回复卖家")
	}
}

// TestChatOnlyReplyAllowsMissingItem 验证无商品 ID 且商品不在本地库时仍允许按聊天内容回复。
func TestChatOnlyReplyAllowsMissingItem(t *testing.T) {
	// observer 模拟商品不在本地库。
	observer := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}, owned: false}
	// dispatcher 使用固定账号身份。
	dispatcher := newMessageDispatcher(messageDispatcherConfig{
		CurrentCookie:  func() string { return "unb=self" },
		CurrentHandler: func() Handler { return observer },
	})
	// 无商品 ID 或从聊天列表直接发起的消息都应进入 AI 回复。
	if !dispatcher.canAutoReply(context.Background(), ChatMessage{AccountID: "cid", ChatID: "chat", SenderUserID: "buyer"}) {
		t.Fatal("缺少商品标识时也应允许聊天内容直读回复")
	}
	if !dispatcher.canAutoReply(context.Background(), ChatMessage{AccountID: "cid", ChatID: "chat", ItemID: "item", SenderUserID: "buyer"}) {
		t.Fatal("商品不在本地库时也应按聊天内容回复")
	}
	if observer.roleWrites != 0 {
		t.Fatalf("聊天直读模式不应写入商品门禁标记: writes=%d", observer.roleWrites)
	}
}

// TestReplyIdentityOwnershipFailuresDoNotBlockChat 验证本地商品库读写失败不影响聊天内容直读回复。
func TestReplyIdentityOwnershipFailuresDoNotBlockChat(t *testing.T) {
	// observer 模拟商品归属写失败与读失败。
	writeFail := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}, roleWriteErr: errors.New("本地模拟写入失败")}, owned: true}
	readFail := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}, ownershipErr: errors.New("本地商品查询失败")}
	// message 是不带商品 ID 的买家消息。
	message := ChatMessage{AccountID: "cid", ChatID: "chat", SenderUserID: "buyer"}
	for _, observer := range []*localOwnershipHandlerFixture{writeFail, readFail} {
		dispatcher := newMessageDispatcher(messageDispatcherConfig{
			CurrentCookie:  func() string { return "unb=self" },
			CurrentHandler: func() Handler { return observer },
		})
		if !dispatcher.canAutoReply(context.Background(), message) {
			t.Fatal("本地商品库异常不应阻断 AI 依据聊天内容回复")
		}
	}
}

// TestReplyIdentityKnownRolesSkipPlatform 验证已确认角色按买卖身份决定是否自动回复，与商品归属无关。
func TestReplyIdentityKnownRolesSkipPlatform(t *testing.T) {
	// cases 覆盖卖家/买家角色及商品是否仍在本地库中的组合。
	cases := []struct {
		// name 是测试场景名称。
		name string
		// accountRole 是已持久化的会话角色。
		accountRole string
		// owned 表示本地商品库是否仍有该商品。
		owned bool
		// allow 是自动回复预期结果。
		allow bool
	}{
		{name: "卖家且本地存在", accountRole: "seller", owned: true, allow: true},
		{name: "卖家但本地缺失", accountRole: "seller", owned: false, allow: true},
		{name: "买家且本地存在", accountRole: "buyer", owned: true, allow: false},
		{name: "买家且本地缺失", accountRole: "buyer", owned: false, allow: false},
	}
	// testCase 表示一组已知角色与本地商品存在性的门禁输入。
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			// role 保存与当前商品绑定的完整参与方结论。
			role := db.ChatSession{CookieID: "cid", ChatID: "chat", ItemID: "item", AccountRole: testCase.accountRole, BuyerUserID: "buyer", SellerUserID: "self", RoleItemID: "item", RoleSource: "local_item"}
			// observer 返回已持久化角色，并提供本地商品存在性结论。
			observer := &chatOnlyRoleFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}, role: role}}
			// dispatcher 不再装配商品详情接口，证明已知角色也不具备外部回退。
			dispatcher := newMessageDispatcher(messageDispatcherConfig{
				CurrentCookie:  func() string { return "unb=self" },
				CurrentHandler: func() Handler { return observer },
			})
			// message 是与角色缓存一致的会话商品消息。
			message := ChatMessage{AccountID: "cid", ChatID: "chat", ItemID: "item", SenderUserID: "peer"}
			if dispatcher.canAutoReply(context.Background(), message) != testCase.allow {
				t.Fatalf("known role %s owned=%t allow mismatch", testCase.accountRole, testCase.owned)
			}
			if observer.roleWrites != 0 {
				t.Fatalf("已确认角色不应被覆盖: writes=%d", observer.roleWrites)
			}
		})
	}
}

// TestReplyIdentityPrefersLocalOwnership 验证本地商品归属能直接恢复旧会话卖家角色，不触发商品详情风控请求。
func TestReplyIdentityPrefersLocalOwnership(t *testing.T) {
	// observer 保存旧会话的 unknown 角色，并提供当前商品属于账号的本地事实。
	observer := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}, owned: true}
	// dispatcher 只注入本地商品归属能力；身份判断没有商品详情回退。
	dispatcher := newMessageDispatcher(messageDispatcherConfig{
		CurrentCookie:  func() string { return "unb=self" },
		CurrentHandler: func() Handler { return observer },
	})
	// message 是旧会话收到的当前商品买家消息；商品本地归属应记录卖家角色。
	message := ChatMessage{AccountID: "cid", ChatID: "chat", ItemID: "item", SenderUserID: "buyer"}
	dispatcher.rememberItemRole(context.Background(), message)
	if observer.role.AccountRole != "seller" || observer.role.RoleSource != "local_item" || observer.role.SellerUserID != "self" {
		t.Fatalf("本地卖家角色未正确持久化: %+v", observer.role)
	}
}

// TestReplyIdentityDoesNotUseDetailForUnknownLocalItem 验证未知商品不会猜测卖家角色，但仍按聊天内容回复。
func TestReplyIdentityDoesNotUseDetailForUnknownLocalItem(t *testing.T) {
	// observer 返回商品不在当前账号本地集合中的确定结论。
	observer := &localOwnershipHandlerFixture{roleHandlerFixture: &roleHandlerFixture{recordingHandler: &recordingHandler{}}, owned: false}
	// dispatcher 只注入本地归属能力，未知商品没有任何平台详情回退。
	dispatcher := newMessageDispatcher(messageDispatcherConfig{
		CurrentCookie:  func() string { return "unb=self" },
		CurrentHandler: func() Handler { return observer },
	})
	// message 是尚未同步到本地商品表的旧会话商品。
	message := ChatMessage{AccountID: "cid", ChatID: "chat", ItemID: "remote-item", SenderUserID: "buyer"}
	dispatcher.rememberItemRole(context.Background(), message)
	if observer.role.AccountRole == "seller" {
		t.Fatal("本地商品不存在时不得猜测卖家角色")
	}
	if !dispatcher.canAutoReply(context.Background(), message) {
		t.Fatal("本地商品不存在时仍应允许 AI 依据聊天内容回答")
	}
}

// TestReplyIdentityMissingInputs 验证缺少当前账号身份或发送者是自身时不得自动回复；t 管理断言。
func TestReplyIdentityMissingInputs(t *testing.T) {
	// dispatcher 故意没有平台用户标识。
	dispatcher := newMessageDispatcher(messageDispatcherConfig{})
	if dispatcher.canAutoReply(context.Background(), ChatMessage{ItemID: "item"}) {
		t.Fatal("缺少身份仍允许回复")
	}
	// selfDispatcher 识别自身用户标识，不允许给自己发的消息自动回复。
	selfDispatcher := newMessageDispatcher(messageDispatcherConfig{CurrentCookie: func() string { return "unb=self" }})
	if selfDispatcher.canAutoReply(context.Background(), ChatMessage{ChatID: "chat", SenderUserID: "self", Text: "你好"}) {
		t.Fatal("自身发出的消息不应触发自动回复")
	}
	if !selfDispatcher.canAutoReply(context.Background(), ChatMessage{ChatID: "chat", SenderUserID: "buyer", Text: "你好"}) {
		t.Fatal("买家聊天消息应允许直接回复")
	}
}
