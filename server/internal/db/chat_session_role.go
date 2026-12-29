package db

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// SessionRole 返回会话与指定商品绑定的本地角色结论；商品不一致时返回 unknown。
func (s *ChatStore) SessionRole(ctx context.Context, cookieID, chatID, itemID string) (ChatSession, error) {
	// session 保存角色查询返回的非敏感参与方标识和证据来源。
	var session ChatSession
	// err 保存账号、会话和商品共同限定的角色查询结果。
	err := s.DB.QueryRowContext(ctx, `SELECT cookie_id,chat_id,buyer_id,buyer_name,buyer_avatar_url,item_id,
		account_role,buyer_user_id,seller_user_id,role_item_id,role_source
		FROM chat_sessions WHERE cookie_id=? AND chat_id=? AND role_item_id=?`, cookieID, chatID, itemID).Scan(
		&session.CookieID, &session.ChatID, &session.BuyerID, &session.BuyerName, &session.BuyerAvatar, &session.ItemID,
		&session.AccountRole, &session.BuyerUserID, &session.SellerUserID, &session.RoleItemID, &session.RoleSource)
	if errors.Is(err, sql.ErrNoRows) {
		return ChatSession{CookieID: cookieID, ChatID: chatID, ItemID: itemID, AccountRole: "unknown"}, nil
	}
	return session, err
}

// SessionItemID 返回会话已确认绑定的本地商品 ID；没有可靠的卖家角色绑定时返回空串。
// 闲鱼在同一会话的后续消息推送中往往不再附带 itemId 深链，自动回复链据此恢复会话商品。
func (s *ChatStore) SessionItemID(ctx context.Context, cookieID, chatID string) (string, error) {
	// itemID 保存与角色结论一致的商品标识。
	var itemID string
	// err 只读取非敏感会话列，且要求角色已绑定到本地商品并确认为卖家。
	err := s.DB.QueryRowContext(ctx, `SELECT item_id FROM chat_sessions
		WHERE cookie_id=? AND chat_id=? AND account_role='seller'
		AND item_id<>'' AND role_item_id=item_id`, cookieID, chatID).Scan(&itemID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return itemID, err
}

// ChatRoleForChat 返回会话当前已确认的账号角色结论，不按商品限定。
// 聊天内容直读模式下没有商品 ID，仍需排除“当前账号是买家”的会话，避免去回复卖家或平台客服。
func (s *ChatStore) ChatRoleForChat(ctx context.Context, cookieID, chatID string) (ChatSession, error) {
	// session 保存角色查询返回的非敏感参与方标识和证据来源。
	var session ChatSession
	// err 保存账号与会话限定的角色查询结果。
	err := s.DB.QueryRowContext(ctx, `SELECT cookie_id,chat_id,buyer_id,buyer_name,buyer_avatar_url,item_id,
		account_role,buyer_user_id,seller_user_id,role_item_id,role_source
		FROM chat_sessions WHERE cookie_id=? AND chat_id=?`, cookieID, chatID).Scan(
		&session.CookieID, &session.ChatID, &session.BuyerID, &session.BuyerName, &session.BuyerAvatar, &session.ItemID,
		&session.AccountRole, &session.BuyerUserID, &session.SellerUserID, &session.RoleItemID, &session.RoleSource)
	if errors.Is(err, sql.ErrNoRows) {
		return ChatSession{CookieID: cookieID, ChatID: chatID, AccountRole: "unknown"}, nil
	}
	return session, err
}

// UpdateSessionRole 持久化会话与商品绑定的买卖双方结论，不创建不存在的会话。
func (s *ChatStore) UpdateSessionRole(ctx context.Context, cookieID, chatID, itemID, accountRole, buyerUserID, sellerUserID, roleSource string) error {
	// result、err 保存带商品条件的角色更新结果，避免旧消息覆盖已经切换商品的会话。
	result, err := s.DB.ExecContext(ctx, `UPDATE chat_sessions SET account_role=?,buyer_user_id=?,seller_user_id=?,
		role_item_id=?,role_source=?,updated_at=? WHERE cookie_id=? AND chat_id=? AND item_id=?`,
		accountRole, buyerUserID, sellerUserID, itemID, roleSource, time.Now().UTC().Unix(), cookieID, chatID, itemID)
	if err != nil {
		return err
	}
	// affected 是满足当前商品快照的会话数量；零行表示会话已切换，不覆盖新角色。
	affected, affectedErr := result.RowsAffected()
	if affectedErr != nil {
		return affectedErr
	}
	if affected == 0 {
		return ErrNotFound
	}
	return nil
}
