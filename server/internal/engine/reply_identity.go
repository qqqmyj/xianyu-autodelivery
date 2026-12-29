package engine

import (
	"context"
	"strings"

	"xianyu-go/internal/db"
	"xianyu-go/internal/xianyu/protocol"
)

// replyLocalItemOwnership 是生产适配器提供的本地商品归属核验能力。
// 本地商品表是当前账号为卖家的确定证据；自动回复不再使用平台商品详情推断角色。
type replyLocalItemOwnership interface {
	// ItemBelongsToAccount 判断商品是否仍属于当前账号的有效本地商品集合；不读取账号凭证明文。
	ItemBelongsToAccount(ctx context.Context, accountID, itemID string) (bool, error)
}

// replySessionItemResolver 从本地会话恢复同会话消息缺失的商品标识。
// 闲鱼在同一会话的后续消息提醒深链中通常不再携带 itemId，只有已经过卖家角色核验的会话才允许恢复。
type replySessionItemResolver interface {
	// ChatSessionItemID 返回会话已确认绑定的本地商品 ID；没有可靠绑定时返回空串。
	ChatSessionItemID(ctx context.Context, accountID, chatID string) (string, error)
}

// replySessionRoleStore 是消息处理器读取和保存会话级买卖角色所需的最小本地能力。
type replySessionRoleStore interface {
	// ChatSessionRole 读取账号、会话和商品共同绑定的角色结论。
	ChatSessionRole(ctx context.Context, accountID, chatID, itemID string) (db.ChatSession, error)
	// SaveChatSessionRole 保存首次本地商品归属结果，商品发生变化时不得覆盖新会话状态。
	SaveChatSessionRole(ctx context.Context, accountID, chatID, itemID, accountRole, buyerUserID, sellerUserID, roleSource string) error
}

// resolveSessionItemID 为同一会话中未携带商品 ID 的后续买家消息恢复本地会话商品。
// 只有商品仍属于当前账号本地商品库时才恢复；恢复后的消息继续走完整的角色与商品归属门禁。
func (d *messageDispatcher) resolveSessionItemID(ctx context.Context, chat ChatMessage) string {
	if strings.TrimSpace(chat.ItemID) != "" || strings.TrimSpace(chat.ChatID) == "" {
		return chat.ItemID
	}
	handler := d.currentHandler()
	lookup, supported := handler.(replySessionItemResolver)
	owner, owned := handler.(replyLocalItemOwnership)
	if !supported || !owned {
		return ""
	}
	// itemID 是本地会话已绑定的商品标识。
	itemID, err := lookup.ChatSessionItemID(ctx, chat.AccountID, chat.ChatID)
	if err != nil {
		d.logger.WarnContext(ctx, "读取会话绑定商品失败，跳过商品标识恢复", "err", err, "chat_id", chat.ChatID)
		return ""
	}
	itemID = strings.TrimSpace(itemID)
	if itemID == "" {
		return ""
	}
	belongs, err := owner.ItemBelongsToAccount(ctx, chat.AccountID, itemID)
	if err != nil {
		d.logger.WarnContext(ctx, "核验会话绑定商品归属失败", "err", err, "chat_id", chat.ChatID)
		return ""
	}
	if !belongs {
		return ""
	}
	d.logger.InfoContext(ctx, "同会话后续消息未带商品标识，已从本地会话恢复", "chat_id", chat.ChatID, "item_id", itemID)
	return itemID
}

// replyChatRoleReader 读取会话级账号角色，供无商品 ID 的聊天内容直读模式核验买卖身份。
type replyChatRoleReader interface {
	ChatRoleForChat(ctx context.Context, accountID, chatID string) (db.ChatSession, error)
}

// rememberItemRole 在入站消息带商品 ID 且商品确属本账号时记录会话卖家角色，
// 仅用于商品资料、商品级规则与同会话商品恢复；核验失败不影响聊天内容直读回复。
func (d *messageDispatcher) rememberItemRole(ctx context.Context, chat ChatMessage) {
	if strings.TrimSpace(chat.ItemID) == "" || strings.TrimSpace(chat.ChatID) == "" {
		return
	}
	handler := d.currentHandler()
	roleStore, hasRole := handler.(replySessionRoleStore)
	owner, hasOwner := handler.(replyLocalItemOwnership)
	if !hasRole || !hasOwner {
		return
	}
	selfID := strings.TrimSpace(protocol.TransCookies(d.currentCookie())["unb"])
	if selfID == "" || isSelfUserID(chat.SenderUserID, selfID) {
		return
	}
	session, err := roleStore.ChatSessionRole(ctx, chat.AccountID, chat.ChatID, chat.ItemID)
	if err != nil || session.AccountRole == "seller" || session.AccountRole == "buyer" {
		return
	}
	belongs, err := owner.ItemBelongsToAccount(ctx, chat.AccountID, chat.ItemID)
	if err != nil || !belongs {
		return
	}
	if !isSelfUserID(selfID, strings.TrimSpace(protocol.TransCookies(d.currentCookie())["unb"])) {
		return
	}
	_ = roleStore.SaveChatSessionRole(ctx, chat.AccountID, chat.ChatID, chat.ItemID, "seller", chat.SenderUserID, selfID, "local_item")
}

// canAutoReply 核验聊天消息是否来自买家、允许 AI 直接读取聊天内容回复；ctx 来自账号生命周期。
// 定制版不再要求消息携带 itemId 或商品已在本地商品库：只要不是账号自身发出、且会话未被确认
// 为“当前账号是买家”，就允许按聊天内容自动回复。聊天消息始终正常观察和保存。
func (d *messageDispatcher) canAutoReply(ctx context.Context, message ChatMessage) bool {
	// selfID 是凭证快照中的非敏感平台用户标识。
	selfID := strings.TrimSpace(protocol.TransCookies(d.currentCookie())["unb"])
	if selfID == "" {
		d.logger.Warn("账号凭证缺少平台用户标识，跳过自动回复", "chat_id", message.ChatID)
		return false
	}
	if sender := strings.TrimSpace(message.SenderUserID); sender != "" && isSelfUserID(sender, selfID) {
		d.logger.Info("自身发出的消息不自动回复", "chat_id", message.ChatID)
		return false
	}
	handler := d.currentHandler()
	// 消息携带商品 ID 时，先按已确认的商品角色排除“当前账号是买家、对方是卖家”的会话。
	if roleStore, supported := handler.(replySessionRoleStore); supported && strings.TrimSpace(message.ItemID) != "" {
		if session, err := roleStore.ChatSessionRole(ctx, message.AccountID, message.ChatID, message.ItemID); err == nil {
			if session.AccountRole == "buyer" {
				d.logger.Info("当前账号在该商品会话中为买家，跳过自动回复", "chat_id", message.ChatID, "item_id", message.ItemID)
				return false
			}
			if session.AccountRole == "seller" && !isSelfUserID(session.SellerUserID, selfID) {
				d.logger.Info("商品会话卖家身份与当前账号不一致，跳过自动回复", "chat_id", message.ChatID, "item_id", message.ItemID)
				return false
			}
		}
	}
	// 无商品 ID 的会话也读取会话级角色，只排除已确认为买家身份的会话；角色未知时按买家聊天内容处理。
	if reader, supported := handler.(replyChatRoleReader); supported {
		session, err := reader.ChatRoleForChat(ctx, message.AccountID, message.ChatID)
		if err != nil {
			d.logger.WarnContext(ctx, "读取会话角色失败，按聊天内容继续回复", "err", err, "chat_id", message.ChatID)
		} else if session.AccountRole == "buyer" {
			d.logger.Info("当前账号在该会话中为买家，跳过自动回复", "chat_id", message.ChatID)
			return false
		}
	}
	return true
}

// resolveLocalItemOwnership 使用当前账号的本地商品集合恢复未知会话的卖家角色。
// ctx 控制本地查询和角色写入；message、session、roleStore、selfID 分别提供会话身份、已有角色快照、持久化端口和当前账号标识。
// 返回值中的 handled 表示实现是否提供本地归属能力；缺少该能力时也必须拒绝自动回复，不能猜测身份。
func (d *messageDispatcher) resolveLocalItemOwnership(ctx context.Context, message ChatMessage, session db.ChatSession, roleStore replySessionRoleStore, selfID string) (allowed, handled bool) {
	// handler 是当前账号的业务适配器；缺少本地归属扩展时保持自动回复关闭。
	handler := d.currentHandler()
	// owner、supported 保存本地商品归属端口及其是否由当前适配器提供。
	owner, supported := handler.(replyLocalItemOwnership)
	if !supported {
		return false, false
	}
	// owned、ownershipErr 保存本地商品集合的归属结论；查询失败不能猜测卖家身份。
	owned, ownershipErr := owner.ItemBelongsToAccount(ctx, message.AccountID, message.ItemID)
	if ownershipErr != nil {
		d.logger.Warn("读取本地商品归属失败，跳过自动回复", "chat_id", message.ChatID)
		return false, true
	}
	if !owned {
		if session.AccountRole == "seller" || session.AccountRole == "buyer" {
			return false, true
		}
		if session.RoleSource == "platform_unresolved" {
			return false, true
		}
		// claimErr 固定当前商品暂未能以本地事实确认；后续商品同步成功后仍可在此分支恢复卖家角色。
		claimErr := roleStore.SaveChatSessionRole(ctx, message.AccountID, message.ChatID, message.ItemID, "unknown", "", "", "platform_unresolved")
		if claimErr != nil {
			d.logger.Warn("保存本地商品归属核验标记失败，跳过自动回复", "chat_id", message.ChatID)
			return false, true
		}
		d.logger.Warn("商品不在当前账号本地商品清单，跳过自动回复", "chat_id", message.ChatID)
		return false, true
	}
	// currentSelfID 复核本地查询期间的账号身份，防止凭证切换后把旧账号商品写入当前会话。
	currentSelfID := protocol.TransCookies(d.currentCookie())["unb"]
	if !isSelfUserID(selfID, currentSelfID) {
		return false, true
	}
	if session.AccountRole == "seller" || session.AccountRole == "buyer" {
		return true, true
	}
	// saveErr 保存本地商品事实对应的卖家角色；该证据不依赖任何平台商品详情响应。
	saveErr := roleStore.SaveChatSessionRole(ctx, message.AccountID, message.ChatID, message.ItemID, "seller", message.SenderUserID, selfID, "local_item")
	if saveErr != nil {
		d.logger.Warn("保存本地商品卖家身份失败，跳过自动回复", "chat_id", message.ChatID)
		return false, true
	}
	return true, true
}
