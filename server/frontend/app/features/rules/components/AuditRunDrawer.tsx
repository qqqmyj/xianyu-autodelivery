import { X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { useRunTimeline } from '../auditLog';
import { auditActionLabel,auditEventTypeLabel,auditStatusMeta } from '../auditState';
import DeliveredCardsReveal from './DeliveredCardsReveal';

/** compactAuditTime 返回适合窄屏单行展示的紧凑时间（月/日 时:分:秒）。 */
const compactAuditTime = (ms: number): string =>
  new Date(ms).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });

/** timelineDotClass 按事件状态返回时间轴圆点颜色。 */
const timelineDotClass = (status: string): string => {
  if (status === 'success') return 'bg-emerald-500';
  if (status === 'failed') return 'bg-red-500';
  if (status === 'skipped' || status === 'canceled') return 'bg-neutral-300';
  if (status === 'queued' || status === 'needs_review') return 'bg-amber-500';
  return 'bg-brand';
};

// AuditRunDrawerProps 描述运行时间线弹层需要的运行与订单信息。
export interface AuditRunDrawerProps {
  // runId 是要查看时间线的自动化运行标识。
  runId: number;
  // orderId 是该运行关联的订单号，存在发卡动作时用于按需查看卡密。
  orderId: string;
  // onClose 关闭弹层；关闭后已展示的卡密明文随组件卸载清空。
  onClose: () => void;
}

// AuditRunDrawer 展示一次运行的完整行为时间线，并提供按需查看已发卡密。
const AuditRunDrawer: React.FC<AuditRunDrawerProps> = ({ runId, orderId, onClose }) => {
  // timeline 保存该运行的事件时间线与读取状态。
  const timeline = useRunTimeline(runId);
  // events 是时间线事件，读取完成前为空。
  const events = timeline.page?.events ?? [];
  // delivered 表示该运行已成功执行过发卡或发货模板动作，此时才提供卡密查看入口。
  const delivered = events.some(/* event 是时间线中的一条事件。 */ event => event.status === 'success' && (event.actionType === 'send_card' || event.actionType === 'send_template'));
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" style={{ maxWidth: '36rem', maxHeight: '88vh' }} onClick={/* 当前回调阻止点击内容区时关闭弹层。 */ event => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <h3 className="text-[17px] font-black text-ink sm:text-xl">运行时间线 #{runId}</h3>
            {orderId ? <p className="mt-0.5 break-all text-[11.5px] text-muted sm:text-sm">订单 {orderId}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="关闭" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle hover:bg-neutral-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2.5 overflow-y-auto p-3.5 sm:space-y-4 sm:p-6">
          {timeline.loading ? <p className="text-xs text-muted sm:text-sm">加载中…</p> : null}
          {timeline.error ? <p className="text-xs text-red-600 sm:text-sm">{timeline.error}</p> : null}
          {events.map(/* event 是时间线中的一条事件。 */ (event, index) => {
            // meta 是该事件状态的徽标信息。
            const meta = auditStatusMeta(event.status);
            return (
              <div
                key={event.id}
                className={`relative pl-5 ${index < events.length - 1 ? 'before:absolute before:left-[4px] before:top-3 before:-bottom-2.5 before:w-px before:bg-line' : ''}`}
              >
                <span className={`absolute left-0 top-2.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${timelineDotClass(event.status)}`} />
                <div className="space-y-1.5 rounded-xl border border-line bg-white p-3 shadow-xs sm:p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-[13px] font-bold leading-snug text-ink sm:text-sm">
                      {auditEventTypeLabel(event.eventType)}
                      {event.actionType ? ` · ${auditActionLabel(event.actionType)}` : ''}
                    </p>
                    <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>{meta.label}</span>
                  </div>
                  <p className="text-[11px] tabular-nums text-muted">{compactAuditTime(event.createdAtMs)}</p>
                  {event.summary ? <p className="break-words text-[12.5px] leading-relaxed text-ink sm:text-sm">{event.summary}</p> : null}
                  {event.reason ? <p className="break-words rounded-lg bg-red-50 px-2 py-1.5 text-[12px] leading-relaxed text-red-600 sm:text-sm">{event.reason}</p> : null}
                </div>
              </div>
            );
          })}
          {delivered && orderId ? <DeliveredCardsReveal orderId={orderId} /> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default AuditRunDrawer;
