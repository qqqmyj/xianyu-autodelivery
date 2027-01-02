package db

import "context"

// AIKnowledgeCandidate 是 AI 从聊天记录中提炼出的一条待确认问答。
type AIKnowledgeCandidate struct {
	// Question 是买家口吻的问题。
	Question string `json:"question"`
	// Answer 是卖家口吻的标准回答。
	Answer string `json:"answer"`
}

// AIChatLearningTurn 是供 AI 学习使用的单条聊天文字消息。
type AIChatLearningTurn struct {
	// ChatID 是消息所属会话标识。
	ChatID string
	// ItemTitle 是该会话关联的商品标题，可为空。
	ItemTitle string
	// Direction 是消息方向：outgoing 为卖家发出，其余为买家发来。
	Direction string
	// Content 是消息文字正文。
	Content string
	// SentAt 是消息发送时间的 Unix 秒时间戳。
	SentAt int64
}

const (
	// DefaultLearningChatLimit 是默认读取的最近会话数量。
	DefaultLearningChatLimit = 30
	// MaxLearningChatLimit 是允许读取的最大会话数量。
	MaxLearningChatLimit = 60
	// DefaultLearningPerChatLimit 是默认每个会话读取的最近消息条数。
	DefaultLearningPerChatLimit = 12
	// MaxLearningPerChatLimit 是允许每个会话读取的最大消息条数。
	MaxLearningPerChatLimit = 30
)

// LearningTranscript 读取账号最近多个会话中的文字消息，会话按最近活跃倒序、会话内按时间正序返回。
func (a *AIReply) LearningTranscript(ctx context.Context, cookieID string, chatLimit, perChatLimit int) ([]AIChatLearningTurn, error) {
	if chatLimit <= 0 {
		chatLimit = DefaultLearningChatLimit
	}
	if chatLimit > MaxLearningChatLimit {
		chatLimit = MaxLearningChatLimit
	}
	if perChatLimit <= 0 {
		perChatLimit = DefaultLearningPerChatLimit
	}
	if perChatLimit > MaxLearningPerChatLimit {
		perChatLimit = MaxLearningPerChatLimit
	}
	// rows 先读取最近会话清单并立即关闭，避免持有游标时再发起嵌套查询占用同一连接。
	type learningSession struct {
		chatID    string
		itemTitle string
	}
	sessions := make([]learningSession, 0, chatLimit)
	rows, err := a.DB.QueryContext(ctx,
		`SELECT chat_id, COALESCE(item_title, '') FROM chat_sessions WHERE cookie_id=? ORDER BY last_message_at DESC LIMIT ?`,
		cookieID, chatLimit)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var session learningSession
		if err := rows.Scan(&session.chatID, &session.itemTitle); err != nil {
			rows.Close()
			return nil, err
		}
		sessions = append(sessions, session)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	var out []AIChatLearningTurn
	for _, session := range sessions {
		messageRows, messageErr := a.DB.QueryContext(ctx, `
			SELECT direction, content, sent_at
			  FROM chat_messages
			 WHERE cookie_id=? AND chat_id=? AND message_type='text' AND TRIM(content)<>''
			 ORDER BY sent_at DESC, id DESC LIMIT ?`, cookieID, session.chatID, perChatLimit)
		if messageErr != nil {
			return nil, messageErr
		}
		var reversed []AIChatLearningTurn
		for messageRows.Next() {
			var turn AIChatLearningTurn
			if err := messageRows.Scan(&turn.Direction, &turn.Content, &turn.SentAt); err != nil {
				messageRows.Close()
				return nil, err
			}
			turn.ChatID = session.chatID
			turn.ItemTitle = session.itemTitle
			reversed = append(reversed, turn)
		}
		if err := messageRows.Err(); err != nil {
			messageRows.Close()
			return nil, err
		}
		messageRows.Close()
		for i := len(reversed) - 1; i >= 0; i-- {
			out = append(out, reversed[i])
		}
	}
	return out, nil
}
