import { Trash2,UserRound } from 'lucide-react';
import React from 'react';
import type { ChatSession } from '../models';
import { unreadBadgeClassName,unreadBadgeLabel } from '../state';

/** ConversationListItemProps 描述单条会话的展示数据和两个相互独立的操作。 */
export interface ConversationListItemProps {
  /** session 是当前账号下的一条可见会话摘要。 */
  session: ChatSession;
  /** active 表示该会话正在右侧聊天区显示。 */
  active: boolean;
  /** formatClock 把会话毫秒时间转换为列表短时间。 */
  formatClock: (timestamp: number) => string;
  /** onSelect 只切换当前聊天，不触发删除。 */
  onSelect: () => void;
	/** onDelete 只打开删除确认框，不切换当前聊天。 */
	onDelete: () => void;
	/** deleteDisabled 表示当前会话存在人工发送事务，暂时不能启动删除。 */
	deleteDisabled?: boolean;
}

/** ConversationListItem 将会话选择按钮与悬停删除按钮并列，避免嵌套交互元素。 */
export const ConversationListItem: React.FC<ConversationListItemProps> = ({ session, active, formatClock, onSelect, onDelete, deleteDisabled = false }) => (
  <div className={`group relative transition-colors ${active ? 'bg-brand/[0.08]' : 'hover:bg-surface-subtle focus-within:bg-surface-subtle'}`}>
    <button type="button" aria-label={`打开与${session.peer_name || `用户 ${session.peer_user_id}`}的会话`} aria-current={active ? 'true' : undefined} onClick={onSelect} className="flex w-full gap-3 border-b border-line/60 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50">
      <div className="relative h-11 w-11 shrink-0">
        <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-surface-subtle text-slate-500">
          {session.peer_avatar_url ? <img src={session.peer_avatar_url} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" strokeWidth={1.75} />}
        </div>
        {session.unread_count > 0 && (
          <span
            aria-label={`未读消息 ${unreadBadgeLabel(session.unread_count)} 条`}
            className={`absolute -right-1 -top-1 ring-2 ring-surface ${unreadBadgeClassName(session.unread_count)}`}
          >
            {unreadBadgeLabel(session.unread_count)}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{session.peer_name || `用户 ${session.peer_user_id}`}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <span className="truncate text-[13px] text-muted">{session.last_message || '暂无消息'}</span>
        </div>
        {session.item_title && <div className="mt-1 truncate text-[12px] font-medium text-brand">商品 · {session.item_title}</div>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="conversation-delete-time flex h-8 items-center pr-9 text-[11px] font-medium tabular-nums text-muted">{formatClock(session.last_message_at)}</span>
        {session.item_image_url && <img src={session.item_image_url} alt="" className="h-10 w-10 rounded-[8px] object-cover ring-1 ring-line/60" />}
      </div>
    </button>
    <button type="button" title={deleteDisabled ? "消息发送中，暂不能删除" : "删除会话"} aria-label={`删除与${session.peer_name || `用户 ${session.peer_user_id}`}的会话`} onClick={onDelete} disabled={deleteDisabled} className="conversation-delete-action pointer-events-none absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-danger-500/75 opacity-0 transition-colors hover:bg-danger-50 hover:text-danger-600 focus:pointer-events-auto focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-danger-100 disabled:cursor-not-allowed disabled:text-slate-300 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 max-sm:pointer-events-auto max-sm:opacity-100">
      <Trash2 className="h-4 w-4" />
    </button>
  </div>
);

export default ConversationListItem;
