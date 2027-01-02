import { Check, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { learnKnowledgeFromChats } from '../api';
import type { AIKnowledgeCandidate, AIKnowledgeLearnScope } from '../api';

// LearnKnowledgeModalProps 描述「从聊天记录学习」弹窗需要的账号与回调。
export interface LearnKnowledgeModalProps {
  // accountId 是要读取聊天记录的账号标识。
  accountId: string;
  // accountName 是账号展示名称，用于弹窗副标题。
  accountName: string;
  // existingKnowledge 是当前知识库草稿文本，用于标记已有问答避免重复加入。
  existingKnowledge: string;
  // onApply 把用户勾选确认的问答写回知识库草稿。
  onApply: (items: AIKnowledgeCandidate[]) => void;
  // onClose 关闭弹窗。
  onClose: () => void;
}

// LearnKnowledgeRow 是弹窗内一条可勾选、可编辑的待确认问答。
interface LearnKnowledgeRow {
  selected: boolean;
  question: string;
  answer: string;
  existed: boolean;
}

// 读取范围默认值与上限，需与后端校验保持一致。
const DEFAULT_CHAT_LIMIT = 30;
const MAX_CHAT_LIMIT = 60;
const DEFAULT_PER_CHAT_LIMIT = 12;
const MAX_PER_CHAT_LIMIT = 30;

// parseLimit 把输入框文本解析成范围内的正整数，空值或非法值回落到默认值。
const parseLimit = (raw: string, fallback: number, max: number): number => {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, parsed);
};

// normalizeQuestion 去掉空白与标点并转小写，用来判断问题是否重复。
const normalizeQuestion = (text: string): string => text.toLowerCase().replace(/[\s\p{P}]/gu, '');

// extractExistingQuestionKeys 从已有店铺知识文本中提取全部问句的规范化键值。
const extractExistingQuestionKeys = (raw: string): Set<string> => {
  const keys = new Set<string>();
  for (const line of (raw || '').split('\n')) {
    const match = line.trim().match(/^(?:问|q|Q)\s*[:：]\s*(.+)$/);
    if (match && match[1].trim()) keys.add(normalizeQuestion(match[1]));
  }
  return keys;
};

// LearnKnowledgeModal 读取账号历史聊天记录，让 AI 提炼常见问答并交给用户勾选确认。
export const LearnKnowledgeModal: React.FC<LearnKnowledgeModalProps> = ({ accountId, accountName, existingKnowledge, onApply, onClose }) => {
  // loading 表示 AI 正在读取聊天记录与提炼问答。
  const [loading, setLoading] = React.useState(false);
  // error 保存本次学习失败原因。
  const [error, setError] = React.useState('');
  // rows 保存待确认问答候选列表。
  const [rows, setRows] = React.useState<LearnKnowledgeRow[]>([]);
  // chatLimitText 是「最近会话数」输入框文本，允许用户自由输入后再规范化。
  const [chatLimitText, setChatLimitText] = React.useState(String(DEFAULT_CHAT_LIMIT));
  // perChatLimitText 是「每会话消息条数」输入框文本。
  const [perChatLimitText, setPerChatLimitText] = React.useState(String(DEFAULT_PER_CHAT_LIMIT));
  // scannedScope 记录最近一次扫描实际使用的范围，用于判断输入是否已生效。
  const [scannedScope, setScannedScope] = React.useState<Required<AIKnowledgeLearnScope> | null>(null);
  // scannedRef 防止 React 严格模式下挂载副作用重复触发扫描。
  const scannedRef = React.useRef(false);

  // scope 是当前输入解析后的合法读取范围。
  const scope = React.useMemo<Required<AIKnowledgeLearnScope>>(() => ({
    chatLimit: parseLimit(chatLimitText, DEFAULT_CHAT_LIMIT, MAX_CHAT_LIMIT),
    perChatLimit: parseLimit(perChatLimitText, DEFAULT_PER_CHAT_LIMIT, MAX_PER_CHAT_LIMIT),
  }), [chatLimitText, perChatLimitText]);

  // scopeDirty 表示输入范围已改动但尚未重新学习。
  const scopeDirty = scannedScope !== null
    && (scannedScope.chatLimit !== scope.chatLimit || scannedScope.perChatLimit !== scope.perChatLimit);

  // runScan 请求后端按当前范围扫描历史聊天记录并生成候选问答。
  const runScan = React.useCallback(async () => {
    setLoading(true);
    setError('');
    setScannedScope(scope);
    try {
      const list = await learnKnowledgeFromChats(accountId, scope);
      const existingKeys = extractExistingQuestionKeys(existingKnowledge);
      setRows(list.map((item) => {
        const existed = existingKeys.has(normalizeQuestion(item.question));
        return { selected: !existed, question: item.question, answer: item.answer, existed };
      }));
    } catch (scanError) {
      setRows([]);
      setError(scanError instanceof Error ? scanError.message : 'AI 学习失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [accountId, existingKnowledge, scope]);

  React.useEffect(() => {
    if (scannedRef.current) return;
    scannedRef.current = true;
    void runScan();
  }, [runScan]);

  // selectedCount 是当前勾选待加入的问答数量。
  const selectedCount = rows.filter((row) => row.selected).length;
  // updateRow 按索引更新一条候选问答的勾选或文本。
  const updateRow = (index: number, patch: Partial<LearnKnowledgeRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  // handleApply 把用户勾选且填写完整的问答回传给知识库草稿。
  const handleApply = () => {
    const chosen = rows
      .filter((row) => row.selected && row.question.trim() && row.answer.trim())
      .map((row) => ({ question: row.question.trim(), answer: row.answer.trim() }));
    if (chosen.length === 0) return;
    onApply(chosen);
  };

  return createPortal(
    <div className="modal-overlay-centered">
      <div className="modal-container flex max-h-[88vh] flex-col" style={{ maxWidth: '640px' }}>
        <div className="modal-header flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600"><Sparkles className="h-4 w-4" /></span>
              从聊天记录学习
            </h3>
            <p className="mt-1 truncate text-xs text-muted">{accountName} · AI 读取历史对话，提炼常见问答供你确认</p>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-subtle hover:text-ink" aria-label="关闭从聊天记录学习">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-line bg-surface-subtle px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
            <span className="font-bold text-ink">读取范围</span>
            <label className="flex items-center gap-1.5 text-muted">
              <span>最近</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_CHAT_LIMIT}
                value={chatLimitText}
                onChange={(event) => setChatLimitText(event.target.value)}
                onBlur={() => setChatLimitText(String(scope.chatLimit))}
                aria-label="读取最近会话数量"
                className="ios-input w-14 px-2 py-1 text-center text-xs font-bold text-ink"
              />
              <span>个会话</span>
            </label>
            <label className="flex items-center gap-1.5 text-muted">
              <span>每个会话最近</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_PER_CHAT_LIMIT}
                value={perChatLimitText}
                onChange={(event) => setPerChatLimitText(event.target.value)}
                onBlur={() => setPerChatLimitText(String(scope.perChatLimit))}
                aria-label="每个会话读取最近消息条数"
                className="ios-input w-14 px-2 py-1 text-center text-xs font-bold text-ink"
              />
              <span>条消息</span>
            </label>
          </div>
          <p className="mt-1.5 text-[11px] leading-4 text-muted">
            会话 1~{MAX_CHAT_LIMIT} 个、消息 1~{MAX_PER_CHAT_LIMIT} 条；默认 {DEFAULT_CHAT_LIMIT} 个会话 × {DEFAULT_PER_CHAT_LIMIT} 条。条数越多耗时越长，内容过长时优先保留最近会话。
            {scopeDirty && <span className="ml-1 font-bold text-amber-600">范围已修改，点下方「按新范围重新学习」生效。</span>}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          {loading && (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
              <div className="text-sm font-bold text-ink">正在读取 {scope.chatLimit} 个会话（每会话最近 {scope.perChatLimit} 条消息）并让 AI 提炼常见问答…</div>
              <div className="text-xs text-muted">会话较多时约需 10~30 秒，请勿关闭弹窗</div>
            </div>
          )}

          {!loading && error && (
            <div className="ios-card my-3 px-4 py-4 text-center">
              <div className="text-sm font-bold text-rose-600">学习失败</div>
              <div className="mt-1.5 break-words text-xs leading-5 text-muted">{error}</div>
              <button type="button" onClick={() => void runScan()} className="ios-btn-primary mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold">
                <RefreshCw className="h-3.5 w-3.5" />重试
              </button>
            </div>
          )}

          {!loading && !error && rows.length === 0 && (
            <div className="py-10 text-center text-sm text-muted">没有提炼出可用的问答，可积累更多聊天记录后再试。</div>
          )}

          {!loading && !error && rows.length > 0 && (
            <div className="space-y-2.5 py-2.5">
              <div className="rounded-lg bg-emerald-50 px-3 py-2 text-[11px] leading-4 text-emerald-800">
                共提炼出 {rows.length} 条，已勾选 {selectedCount} 条。确认后只会写入店铺知识草稿，还需点击底部「保存」才会生效；勾选与文案都可以修改。
              </div>
              {rows.map((row, index) => (
                <div key={`${index}-${row.question}`} className={`ios-card px-3 py-2.5 ${row.selected ? 'ring-1 ring-emerald-400/60' : ''}`}>
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => updateRow(index, { selected: !row.selected })}
                      aria-label={row.selected ? '取消选择该问答' : '选择该问答'}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${row.selected ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-line bg-surface text-transparent'}`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-muted">问</span>
                        {row.existed && <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-bold text-neutral-600">知识库已有</span>}
                      </div>
                      <input
                        value={row.question}
                        onChange={(event) => updateRow(index, { question: event.target.value })}
                        className="ios-input mt-1 w-full px-2.5 py-1.5 text-xs font-semibold"
                      />
                      <div className="mt-1.5 text-[11px] font-bold text-muted">答</div>
                      <textarea
                        value={row.answer}
                        onChange={(event) => updateRow(index, { answer: event.target.value })}
                        className="ios-input mt-1 h-16 w-full resize-none px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
          <button type="button" onClick={() => void runScan()} disabled={loading} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors hover:bg-surface-subtle hover:text-ink disabled:opacity-50 ${scopeDirty ? 'text-amber-600' : 'text-muted'}`}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />{loading ? '正在学习…' : scopeDirty ? '按新范围重新学习' : '重新学习'}
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-xs font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">取消</button>
            <button type="button" onClick={handleApply} disabled={loading || selectedCount === 0} className="ios-btn-primary px-4 py-2 text-xs font-bold disabled:opacity-50">
              加入知识库草稿{selectedCount > 0 ? `（${selectedCount}）` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LearnKnowledgeModal;
