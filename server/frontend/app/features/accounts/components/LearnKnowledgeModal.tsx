import { Check, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { learnKnowledgeFromChats } from '../api';
import type { AIKnowledgeCandidate } from '../api';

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
  // scannedRef 防止 React 严格模式下挂载副作用重复触发扫描。
  const scannedRef = React.useRef(false);

  // runScan 请求后端扫描历史聊天记录并生成候选问答。
  const runScan = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await learnKnowledgeFromChats(accountId);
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
  }, [accountId, existingKnowledge]);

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

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          {loading && (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
              <div className="text-sm font-bold text-ink">正在读取聊天记录并让 AI 提炼常见问答…</div>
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
          <button type="button" onClick={() => void runScan()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />重新学习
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
