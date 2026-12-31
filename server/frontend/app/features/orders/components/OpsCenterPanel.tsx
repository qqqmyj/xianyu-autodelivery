import {
  AlertTriangle, BellRing, CheckCircle2, ChevronDown, ChevronRight, Download, Loader2,
  PackageCheck, RefreshCw, RotateCcw, ShieldCheck, XCircle,
} from 'lucide-react';
import React from 'react';
import {
  checkOpsReminders, checkStockAlerts, getDeliveryRetryCenter, ignoreAllDeterministicRuns, ignoreDeliveryRun,
  ordersExportCSVUrl, retryAllDeliveryRuns, retryDeliveryRun,
  type DeliveryRetryCenter, type DeliveryRetryRow,
} from '../../accounts/api';

/** OpsCenterPanelProps 描述运营中心面板的入参。 */
export interface OpsCenterPanelProps {
  /** accountFilter 是当前订单页选中的账号筛选，用于导出对应账号的对账 CSV。 */
  accountFilter: string;
  /** statusFilter 是当前订单状态筛选，导出时同步带上。 */
  statusFilter?: string;
  /** searchText 是当前订单搜索关键词，导出时同步带上。 */
  searchText?: string;
}

/** formatTime 将秒级或毫秒级时间戳转为本地简短时间。 */
const formatTime = (value: number): string => {
  if (!value) return '-';
  const ms = value < 1e12 ? value * 1000 : value;
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
};

/** 统计卡片配置：自动重试中、待人工核对、已达上限、确定性失败。 */
const statCards: { key: keyof Omit<DeliveryRetryCenter['stats'], 'by_category' | 'total'>; label: string; tone: string }[] = [
  { key: 'retrying', label: '自动重试中', tone: 'text-sky-600' },
  { key: 'needs_review', label: '待人工核对', tone: 'text-rose-600' },
  { key: 'exhausted', label: '重试已耗尽', tone: 'text-amber-600' },
  { key: 'deterministic', label: '确定性失败', tone: 'text-ink/70' },
];

/** OpsCenterPanel 汇总发货失败重试中心、库存/运营提醒与对账导出入口。 */
export const OpsCenterPanel: React.FC<OpsCenterPanelProps> = ({ accountFilter, statusFilter, searchText }) => {
  const [expanded, setExpanded] = React.useState(false);
  const [center, setCenter] = React.useState<DeliveryRetryCenter | null>(null);
  const [filter, setFilter] = React.useState('all');
  const [busy, setBusy] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');

  const loadCenter = async () => {
    setBusy(prev => (prev ? prev : 'load'));
    try {
      const result = await getDeliveryRetryCenter();
      setCenter(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取发货失败重试中心失败');
    } finally { setBusy(''); }
  };

  React.useEffect(() => {
    if (!expanded) return;
    void loadCenter();
  }, [expanded]);

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    setMessage('');
    setError('');
  };

  const runCheck = async (kind: 'stock' | 'ops') => {
    setBusy(kind);
    setMessage('');
    setError('');
    try {
      const result = kind === 'stock' ? await checkStockAlerts(5) : await checkOpsReminders();
      setMessage(kind === 'stock' ? `库存检查完成，发出 ${result.sent} 条预警` : `运营提醒检查完成，发出 ${result.sent} 条提醒`);
      if (expanded) await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : '检查失败');
    } finally { setBusy(''); }
  };

  const runAction = async (kind: 'retry' | 'ignore', row: DeliveryRetryRow) => {
    setBusy(`${kind}-${row.run_id}`);
    setMessage('');
    setError('');
    try {
      if (kind === 'retry') {
        await retryDeliveryRun(row.run_id);
        setMessage('已立即加入重试队列，稍后自动执行');
      } else {
        await ignoreDeliveryRun(row.run_id);
        setMessage('已忽略该记录，不再自动处理');
      }
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally { setBusy(''); }
  };

  const runBatch = async (kind: 'retry-all' | 'ignore-deterministic') => {
    setBusy(kind);
    setMessage('');
    setError('');
    try {
      if (kind === 'retry-all') {
        const result = await retryAllDeliveryRuns();
        setMessage(`已批量加入重试队列 ${result.retried} 条${result.skipped ? `，跳过 ${result.skipped} 条` : ''}`);
      } else {
        const result = await ignoreAllDeterministicRuns();
        setMessage(`已批量忽略确定性失败 ${result.ignored} 条${result.skipped ? `，跳过 ${result.skipped} 条` : ''}`);
      }
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量操作失败');
    } finally { setBusy(''); }
  };

  const stats = center?.stats;
  const rows = (center?.rows || []).filter(row => filter === 'all' || row.category === filter);
  const categories = (stats?.by_category || []).filter(item => item.count > 0 || filter === item.key);
  const trend = center?.trend || [];
  const trendMax = Math.max(1, ...trend.map(item => item.count));
  const actionLabels: Record<string, string> = { failed: '进入失败', retry: '立即重试', ignore: '忽略处理' };

  return (
    <div className="ios-card wp-readable rounded-xl px-3.5 py-3">
      <button type="button" onClick={toggle} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-2 whitespace-nowrap text-[13px] font-extrabold text-ink">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />发货失败重试中心
            {(stats?.total || 0) > 0 && (
              <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">{stats?.total}</span>
            )}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-ink/70">原因归类 · 自动重试 · 手动重试 / 忽略</span>
        </span>
        {expanded ? <ChevronDown className="w-4 h-4 shrink-0 text-muted" /> : <ChevronRight className="w-4 h-4 shrink-0 text-muted" />}
      </button>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {statCards.map(card => (
              <div key={card.key} className="rounded-lg border border-line bg-canvas/60 px-2.5 py-1.5">
                <div className={`text-[15px] font-extrabold leading-tight ${card.tone}`}>{stats ? stats[card.key] : '-'}</div>
                <div className="truncate text-[10px] text-ink/65">{card.label}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setFilter('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${filter === 'all' ? 'bg-emerald-600 text-white' : 'bg-canvas text-ink/75'}`}>
              全部 {stats?.total ?? 0}
            </button>
            {categories.map(item => (
              <button key={item.key} type="button" onClick={() => setFilter(filter === item.key ? 'all' : item.key)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${filter === item.key ? 'bg-emerald-600 text-white' : 'bg-canvas text-ink/75'}`}>
                {item.label} {item.count}
              </button>
            ))}
            <button type="button" disabled={!!busy} onClick={() => void loadCenter()}
              className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 disabled:opacity-50">
              <RefreshCw className={`w-3 h-3 ${busy === 'load' ? 'animate-spin' : ''}`} />刷新
            </button>
          </div>

          {((center?.batch?.retryable || 0) > 0 || (center?.batch?.deterministic || 0) > 0) && (
            <div className="flex flex-wrap gap-2">
              {(center?.batch?.retryable || 0) > 0 && (
                <button type="button" disabled={!!busy} onClick={() => void runBatch('retry-all')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 disabled:opacity-50">
                  {busy === 'retry-all' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                  重试全部可重试（{center?.batch?.retryable}）
                </button>
              )}
              {(center?.batch?.deterministic || 0) > 0 && (
                <button type="button" disabled={!!busy} onClick={() => void runBatch('ignore-deterministic')}
                  className="inline-flex items-center gap-1 rounded-lg bg-canvas px-2.5 py-1.5 text-[11px] font-bold text-ink/70 disabled:opacity-50">
                  {busy === 'ignore-deterministic' ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3 h-3" />}
                  忽略全部确定性失败（{center?.batch?.deterministic}）
                </button>
              )}
            </div>
          )}

          {trend.length > 0 && (
            <div className="rounded-lg border border-line bg-canvas/60 px-2.5 py-2">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-ink/60">
                <span>近 7 天失败趋势</span>
                <span>共 {trend.reduce((sum, item) => sum + item.count, 0)} 条</span>
              </div>
              <div className="flex h-10 items-end gap-1">
                {trend.map(item => (
                  <div key={item.day} className="flex min-w-0 flex-1 flex-col items-center gap-0.5" title={`${item.day}：${item.count} 条`}>
                    <div className="w-full rounded-t bg-rose-300/80" style={{ height: `${Math.max(2, Math.round((item.count / trendMax) * 28))}px` }} />
                    <span className="truncate text-[9px] text-ink/50">{item.day.slice(5)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rows.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas/60 px-3 py-4 text-center text-xs text-ink/70">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />暂无发货失败，订单流转正常
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {rows.map(row => (
                <div key={row.run_id} className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 rounded bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-ink/75">{row.category_label}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">{row.item_title || (row.order_id ? `订单 ${row.order_id}` : '发货任务')}</span>
                    {row.status === 'needs_review' && (
                      <span className="shrink-0 whitespace-nowrap rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">待人工核对</span>
                    )}
                  </div>
                  {row.order_id && row.item_title && (
                    <div className="mt-0.5 truncate text-[11px] text-ink/60">订单 {row.order_id}</div>
                  )}
                  {row.error_message && (
                    <div className="mt-1 break-words text-[11px] leading-snug text-ink/75 line-clamp-2">{row.error_message}</div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="min-w-0 truncate text-[10px] text-ink/55">
                      已自动重试 {row.attempts}/{row.max_attempts} 次
                      {row.status === 'failed' && row.allowed.includes('retry') && row.next_retry_at > 0 && row.attempts < row.max_attempts
                        ? ` · 下次 ${formatTime(row.next_retry_at)}`
                        : row.attempts >= row.max_attempts ? ' · 已达上限，转人工处理' : ''}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      {row.allowed.includes('retry') && (
                        <button type="button" disabled={!!busy} onClick={() => void runAction('retry', row)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-700 disabled:opacity-50">
                          {busy === `retry-${row.run_id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}立即重试
                        </button>
                      )}
                      {row.allowed.includes('ignore') && (
                        <button type="button" disabled={!!busy} onClick={() => void runAction('ignore', row)}
                          className="inline-flex items-center gap-1 rounded-md bg-canvas px-2 py-1 text-[11px] font-bold text-ink/70 disabled:opacity-50">
                          {busy === `ignore-${row.run_id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <XCircle className="w-3 h-3" />}
                          {row.status === 'needs_review' ? '忽略并终止' : '忽略'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" disabled={!!busy} onClick={() => void runCheck('stock')}
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold disabled:opacity-50">
              {busy === 'stock' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}检查低库存
            </button>
            <button type="button" disabled={!!busy} onClick={() => void runCheck('ops')}
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold disabled:opacity-50">
              {busy === 'ops' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}检查运营提醒
            </button>
            <a href={ordersExportCSVUrl(accountFilter, { status: statusFilter, q: searchText })} download
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold">
              <Download className="w-3.5 h-3.5" />按当前筛选导出 CSV
            </a>
          </div>

          {(center?.events || []).length > 0 && (
            <details className="rounded-lg border border-line bg-canvas/60 px-2.5 py-2">
              <summary className="cursor-pointer text-[11px] font-bold text-ink/70">重试与忽略历史（最近 {center?.events?.length} 条）</summary>
              <div className="mt-1.5 max-h-48 space-y-1 overflow-y-auto">
                {(center?.events || []).slice(0, 20).map(event => (
                  <div key={event.id} className="flex items-start gap-1.5 text-[10px] leading-snug text-ink/65">
                    <span className="shrink-0 rounded bg-canvas px-1 py-0.5 font-bold text-ink/70">{actionLabels[event.action] || event.action}</span>
                    <span className="shrink-0 tabular-nums text-ink/50">{formatTime(event.created_at)}</span>
                    <span className="min-w-0 break-words">{event.order_id ? `订单 ${event.order_id} · ` : ''}{event.note}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {error && (
            <div className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-600">
              <AlertTriangle className="mt-0.5 w-3 h-3 shrink-0" />{error}
            </div>
          )}
          {message && <div className="text-[11px] font-semibold text-emerald-700">{message}</div>}
        </div>
      )}
    </div>
  );
};
