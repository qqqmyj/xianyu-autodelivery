import { AlertTriangle, BellRing, ChevronDown, ChevronRight, Download, Loader2, PackageCheck, ShieldCheck } from 'lucide-react';
import React from 'react';
import {
  checkOpsReminders, checkStockAlerts, listDeliveryExceptions, ordersExportCSVUrl,
  type DeliveryExceptionRow,
} from '../../accounts/api';

/** OpsCenterPanelProps 描述运营中心面板的入参。 */
export interface OpsCenterPanelProps {
  /** accountFilter 是当前订单页选中的账号筛选，用于导出对应账号的对账 CSV。 */
  accountFilter: string;
}

/** formatTime 将秒级或毫秒级时间戳转为本地简短时间。 */
const formatTime = (value: number): string => {
  if (!value) return '-';
  const ms = value < 1e12 ? value * 1000 : value;
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
};

/** OpsCenterPanel 汇总发货异常兜底、库存/运营提醒与对账导出入口。 */
export const OpsCenterPanel: React.FC<OpsCenterPanelProps> = ({ accountFilter }) => {
  const [expanded, setExpanded] = React.useState(false);
  const [rows, setRows] = React.useState<DeliveryExceptionRow[]>([]);
  const [busy, setBusy] = React.useState('');
  const [message, setMessage] = React.useState('');

  const loadExceptions = async () => {
    setBusy('list');
    try {
      const result = await listDeliveryExceptions();
      setRows(result.rows || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取发货异常失败');
    } finally { setBusy(''); }
  };

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    setMessage('');
    if (next) void loadExceptions();
  };

  const runCheck = async (kind: 'stock' | 'ops') => {
    setBusy(kind);
    setMessage('');
    try {
      const result = kind === 'stock' ? await checkStockAlerts(5) : await checkOpsReminders();
      setMessage(kind === 'stock' ? `库存检查完成，发出 ${result.sent} 条预警` : `运营提醒检查完成，发出 ${result.sent} 条提醒`);
      if (expanded) await loadExceptions();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '检查失败');
    } finally { setBusy(''); }
  };

  return (
    <div className="ios-card wp-readable rounded-xl px-3.5 py-3">
      <button type="button" onClick={toggle} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-2 whitespace-nowrap text-[13px] font-extrabold text-ink"><ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />运营中心</span>
          <span className="mt-0.5 block truncate text-[11px] text-ink/70">发货异常兜底 · 库存预警 · 运营提醒 · 对账导出</span>
        </span>
        {expanded ? <ChevronDown className="w-4 h-4 shrink-0 text-muted" /> : <ChevronRight className="w-4 h-4 shrink-0 text-muted" />}
      </button>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" disabled={!!busy} onClick={() => void runCheck('stock')}
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold disabled:opacity-50">
              {busy === 'stock' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}检查低库存
            </button>
            <button type="button" disabled={!!busy} onClick={() => void runCheck('ops')}
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold disabled:opacity-50">
              {busy === 'ops' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}检查运营提醒
            </button>
            <a href={ordersExportCSVUrl(accountFilter)} download
              className="ios-btn-secondary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold">
              <Download className="w-3.5 h-3.5" />导出对账 CSV
            </a>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-ink"><AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />发货异常与兜底记录</span>
              <button type="button" disabled={!!busy} onClick={() => void loadExceptions()} className="shrink-0 text-[11px] font-bold text-emerald-600 hover:underline">刷新</button>
            </div>
            {rows.length === 0 ? (
              <div className="rounded-lg border border-line bg-canvas/60 px-3 py-4 text-center text-xs text-ink/70">暂无发货异常，订单流转正常</div>
            ) : (
              <div className="max-h-60 space-y-1.5 overflow-y-auto">
                {rows.map(row => (
                  <div key={row.id} className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink">{row.summary || row.event_type || '发货异常'}</span>
                      <span className="shrink-0 whitespace-nowrap text-[11px] text-ink/65">{formatTime(row.created_at)}</span>
                    </div>
                    {(row.reason || row.order_id) && (
                      <div className="mt-0.5 truncate text-[11px] text-ink/65">{row.reason || `订单 ${row.order_id}`}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {message && <div className="text-[11px] font-semibold text-emerald-700">{message}</div>}
        </div>
      )}
    </div>
  );
};
