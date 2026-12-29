import { Activity, AlertTriangle, Bot, CheckCircle2, Loader2, RefreshCw, Wrench, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { contractClient, runContractRequest } from '../../../../shared/api-contract/client';
import { getAllAISettings, getAccountDetails, updateAccountAISettings } from '../api';
import type { AccountDetail, AIReplySettings } from '../models';

/** AIDiagnosticModalProps 描述 AI 回复诊断弹窗的回调。 */
export interface AIDiagnosticModalProps {
  /** onClose 关闭弹窗。 */
  onClose: () => void;
  /** onOpenModelSettings 跳转到大模型接入面板。 */
  onOpenModelSettings?: () => void;
}

/** RuntimeLogRow 是运行日志接口返回的单条脱敏记录。 */
interface RuntimeLogRow {
  seq?: number;
  time?: string;
  level?: string;
  source?: string;
  message?: string;
  error?: string;
}

/** AccountAISnapshot 汇总单个账号的 AI 开关与工作模式。 */
interface AccountAISnapshot {
  id: string;
  nickname: string;
  ai_enabled: boolean;
  ai_mode: 'bargain_only' | 'full_service';
}

/** errorMessage 把未知异常转换成可展示的中文提示。 */
const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err || '请求失败'));

/** isReplyLog 保留引擎与 WebSocket 的运行日志，避免遗漏「跳过自动回复」等门禁日志。 */
const isReplyLog = (row: RuntimeLogRow): boolean => {
  if (row.source === 'engine' || row.source === 'ws') return true;
  const text = `${row.message || ''} ${row.error || ''}`;
  return /自动回复|AI 回复|防复读机|人工介入|AI 已启用|跳过自动回复|商品不在当前账号/.test(text);
};

/** explainLog 把日志转成用户能直接看懂的中文原因。 */
const explainLog = (text: string): string => {
  if (text.includes('AI 已启用但未配置 APIKey')) return '原因：AI 已开启但没填服务商 API Key，请到「AI 大模型接入」填写并保存';
  if (text.includes('AI 回复失败')) return '原因：大模型调用失败，点下方「测试模型连接」查看具体错误';
  if (text.includes('防复读机拦截跳过')) return '原因：刚发过完全一样的回复，被防复读机拦截（窗口已缩短为 3 分钟）';
  if (text.includes('人工介入暂停窗口')) return '原因：会话处于人工接管窗口，自动回复暂停';
  if (text.includes('回复生成期间收到买家新消息')) return '原因：买家连续发消息，前一条生成被取消并合并到下一条';
  if (text.includes('自动回复未命中任何规则')) return '原因：没命中关键词，且 AI 未生成回复';
  if (text.includes('消息缺少商品标识')) return '原因：这条会话没有商品 ID（多半是直接从聊天列表发的），软件只回复从商品页发起的咨询';
  if (text.includes('商品不在当前账号本地商品清单')) return '原因：买家咨询的商品没同步到本软件，请到「商品管理 → 同步商品」后再测';
  if (text.includes('未通过自动回复资格核验')) return '原因：会话商品归属或身份核验未通过，详见相邻几条日志';
  if (text.includes('处理聊天消息失败')) return '原因：买家消息落库失败，自动回复不会执行';
  if (text.includes('处理自动回复失败')) return '原因：自动回复执行出错，请查看紧跟其后的错误详情';
  if (text.includes('自动回复已发送')) return '结果：自动回复已成功发出';
  if (text.includes('AI 端点不支持图片')) return '提示：服务商不支持图片识别，已自动改为纯文字';
  return '';
};

/** AIDiagnosticModal 集中展示模型连接状态、账号 AI 模式与最近回复决策日志。 */
export const AIDiagnosticModal: React.FC<AIDiagnosticModalProps> = ({ onClose, onOpenModelSettings }) => {
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [baseURL, setBaseURL] = useState('');
  const [model, setModel] = useState('');
  const [protocol, setProtocol] = useState<'openai' | 'anthropic'>('openai');
  const [keyConfigured, setKeyConfigured] = useState(false);
  const [accounts, setAccounts] = useState<AccountAISnapshot[]>([]);
  const [logs, setLogs] = useState<RuntimeLogRow[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  /** load 并行读取系统模型配置、账号 AI 模式和最近的回复决策日志。 */
  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [system, details, aiMap, logPage] = await Promise.all([
        runContractRequest(signal => contractClient.GET('/api/v1/settings/system', { signal })) as unknown as Record<string, unknown>,
        getAccountDetails(),
        getAllAISettings(),
        runContractRequest(signal => contractClient.GET('/api/v1/logs/runtime', {
          params: { query: { limit: 300 } },
          signal,
        })) as unknown as { entries?: RuntimeLogRow[] },
      ]);
      const str = (key: string): string => {
        const value = system?.[key];
        return typeof value === 'string' ? value : '';
      };
      setBaseURL(str('ai_api_url') || str('ai_base_url'));
      setModel(str('ai_model'));
      setProtocol(str('ai_api_protocol').toLowerCase() === 'anthropic' ? 'anthropic' : 'openai');
      setKeyConfigured(str('ai_api_key_configured') === 'true');
      const list: AccountDetail[] = Array.isArray(details) ? details : [];
      setAccounts(list.map(item => {
        const settings: Partial<AIReplySettings> = aiMap[item.id] || {};
        return {
          id: item.id,
          nickname: item.nickname || item.remark || item.id,
          ai_enabled: settings.ai_enabled === true,
          ai_mode: settings.ai_mode === 'full_service' ? 'full_service' : 'bargain_only',
        };
      }));
      const entries = Array.isArray(logPage?.entries) ? logPage.entries : [];
      setLogs(entries.filter(isReplyLog).slice(-30).reverse());
    } catch (err) {
      setFeedback({ ok: false, text: `读取诊断信息失败：${errorMessage(err)}` });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** handleTest 用已保存的密钥与模型真实发一句最小对话。 */
  const handleTest = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await runContractRequest(
        signal => contractClient.POST('/api/v1/settings/ai-test', {
          body: { base_url: baseURL.trim(), model: model.trim() || undefined, protocol },
          signal,
        }),
        { timeoutMs: 60_000 },
      ) as unknown as { latency_ms?: number; model?: string; reply?: string };
      setTestResult({ ok: true, text: `连接成功（${result.latency_ms ?? 0} ms）· 模型 ${result.model || model || '默认'}：${result.reply || '已回复'}` });
    } catch (err) {
      setTestResult({ ok: false, text: `连接失败：${errorMessage(err)}` });
    } finally {
      setTesting(false);
    }
  };

  /** handleEnableAll 一键把所有账号切到 AI 全场景客服。 */
  const handleEnableAll = async (): Promise<void> => {
    if (!accounts.length) return;
    setFixing(true);
    setFeedback(null);
    try {
      const existing = await getAllAISettings();
      for (const item of accounts) {
        await updateAccountAISettings(item.id, {
          ...(existing[item.id] || {}),
          ai_enabled: true,
          ai_mode: 'full_service',
        } as AIReplySettings);
      }
      setFeedback({ ok: true, text: `已为 ${accounts.length} 个账号开启 AI 全场景客服` });
      await load();
    } catch (err) {
      setFeedback({ ok: false, text: `开启失败：${errorMessage(err)}` });
    } finally {
      setFixing(false);
    }
  };

  const anyFullService = accounts.some(item => item.ai_enabled && item.ai_mode === 'full_service');
  const needsFullService = accounts.some(item => !item.ai_enabled || item.ai_mode !== 'full_service');

  /** conclusion 根据配置与运行日志给出最可能的原因。 */
  const conclusion = (() => {
    if (!keyConfigured) return '全局 API Key 未配置：买家消息不会交给大模型，请先到「AI 大模型接入」保存密钥。';
    const failed = logs.find(row => (row.message || '').includes('AI 回复失败'));
    if (failed) return `大模型调用失败：${failed.error || failed.message || '请点「测试模型连接」查看原因'}。`;
    if (logs.some(row => (row.message || '').includes('AI 已启用但未配置 APIKey'))) {
      return '内核读不到 API Key：请到「AI 大模型接入」保存密钥。';
    }
    if (needsFullService && !anyFullService) {
      return '账号 AI 仍是「仅砍价」或未开启：「你是 / 你好 / 在吗」这类普通消息不触发 AI，请点「全部账号开启全场景」。';
    }
    const noItem = logs.find(row => (row.message || '').includes('消息缺少商品标识'));
    if (noItem) return '买家会话没有商品 ID：软件只自动回复从商品详情页点「我想要」发起的咨询，直接从聊天列表发消息不会触发。';
    const notOwned = logs.find(row => (row.message || '').includes('商品不在当前账号本地商品清单'));
    if (notOwned) return '买家咨询的商品不在本地商品库：请先到「商品管理 → 同步商品」，同步后再让买家重新发起咨询。';
    const notEligible = logs.find(row => (row.message || '').includes('未通过自动回复资格核验'));
    if (notEligible) return '会话未通过自动回复资格核验，请看下方最近日志里的具体原因（商品归属 / 账号身份）。';
    if (logs.some(row => (row.message || '').includes('防复读机拦截跳过'))) {
      return '近期已发过完全相同的回复，被防复读机拦截；现在窗口已缩到 3 分钟且只比对最近一条。';
    }
    if (logs.some(row => (row.message || '').includes('自动回复已发送'))) {
      return '最近已有自动回复成功发出；买家连发消息会合并等待约 1 秒后统一回复。';
    }
    return `当前显示最近 ${logs.length} 条引擎/连接日志，但没有看到回复决策记录：请用小号从商品详情页点「我想要」发一条新消息，再点右上角刷新。`;
  })();

  return createPortal(
    <div className="modal-overlay-centered">
      <div className="modal-container" style={{ maxWidth: '620px' }}>
        <div className="modal-header">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-ink"><Activity className="h-5 w-5 shrink-0" />AI 回复诊断</h3>
            <p className="mt-1 text-xs text-muted">查看为什么买家发消息没有收到 AI 回复</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-xl p-2 text-muted hover:bg-surface-subtle disabled:opacity-50" aria-label="刷新诊断">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </button>
            <button type="button" onClick={onClose} className="rounded-xl p-2 text-muted hover:bg-surface-subtle" aria-label="关闭诊断"><X className="h-4 w-4" /></button>
          </div>
        </div>

        <div className="modal-body space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words font-medium">{conclusion}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line/70 bg-surface-subtle px-3 py-2.5 text-xs leading-relaxed text-muted">
            <span className="font-bold text-ink">小号测试正确方式：</span>先在「商品管理 → 同步商品」把在卖的商品同步进来，再让小号从<span className="font-semibold text-ink">商品详情页点「我想要」</span>发起聊天提问；直接从聊天列表点开会话发文字不会带商品 ID，软件按设计不自动回复。
          </div>

          <div className="rounded-xl border border-line/70 bg-surface-subtle px-3 py-2.5 text-xs space-y-1.5">
            <div className="font-bold text-ink">全局模型配置</div>
            <div className="text-muted break-all">地址：{baseURL || '未填写'}</div>
            <div className="text-muted break-all">模型：{model || '未填写'} · 协议：{protocol}</div>
            <div className="flex items-center gap-1.5">
              {keyConfigured ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />}
              <span className={keyConfigured ? 'text-emerald-700' : 'text-amber-700'}>API Key：{keyConfigured ? '已配置' : '未配置'}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line/70 bg-surface-subtle px-3 py-2.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">账号 AI 模式（{accounts.length} 个）</span>
              {needsFullService && (
                <button type="button" onClick={() => void handleEnableAll()} disabled={fixing}
                  className="inline-flex items-center gap-1 rounded-lg bg-contrast px-2 py-1 text-[11px] font-bold text-on-contrast disabled:opacity-50">
                  {fixing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wrench className="h-3 w-3" />}
                  全部开启全场景
                </button>
              )}
            </div>
            {accounts.length === 0 ? <div className="text-muted">暂无账号</div> : accounts.map(item => (
              <div key={item.id} className="flex items-center justify-between gap-2 border-t border-line/50 pt-1.5">
                <span className="truncate text-ink">{item.nickname}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${item.ai_enabled && item.ai_mode === 'full_service' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}`}>
                  {item.ai_enabled ? (item.ai_mode === 'full_service' ? '全场景客服' : '仅砍价') : '未开启'}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleTest()} disabled={testing}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-contrast px-3 text-xs font-bold text-on-contrast disabled:opacity-50">
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
              测试模型连接
            </button>
            {onOpenModelSettings && (
              <button type="button" onClick={() => { onClose(); onOpenModelSettings(); }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-surface-subtle px-3 text-xs font-bold text-ink">
                去填 API Key
              </button>
            )}
          </div>
          {testResult && (
            <div className={`rounded-xl px-3 py-2 text-xs leading-relaxed break-words ${testResult.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
              {testResult.text}
            </div>
          )}
          {feedback && (
            <div className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${feedback.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
              {feedback.text}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-xs font-bold text-ink">最近引擎与连接日志（{logs.length} 条）</div>
            {logs.length === 0 ? <div className="text-xs text-muted">暂无引擎日志，让买家发一条消息后再刷新。</div> : logs.map((row, index) => {
              const text = `${row.message || ''}${row.error ? `｜${row.error}` : ''}`;
              const hint = explainLog(text);
              return (
                <div key={`${row.seq || index}-${index}`} className="rounded-lg border border-line/60 bg-surface-subtle px-2.5 py-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-muted">
                    <span className="font-mono">{row.time || ''}</span>
                    <span className={`rounded px-1 font-bold ${row.level === 'error' ? 'bg-red-100 text-red-700' : row.level === 'warn' ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-700'}`}>
                      {row.level || 'info'}
                    </span>
                  </div>
                  <div className="mt-1 break-words leading-relaxed text-ink">{text}</div>
                  {hint && <div className="mt-1 break-words leading-relaxed font-medium text-brand">{hint}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default AIDiagnosticModal;
