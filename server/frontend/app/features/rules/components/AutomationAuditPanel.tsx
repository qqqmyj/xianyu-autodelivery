import { ChevronLeft,ChevronRight,RefreshCw,Search } from 'lucide-react';
import React,{ useState } from 'react';
import { useAutomationAuditLog } from '../auditLog';
import type { AutomationAuditEvent,AutomationAuditStatus } from '../auditModels';
import type { AutomationAuditPanelProps } from '../types';
import { auditActionLabel,auditEventTypeLabel,auditSourceLabel,auditStatusMeta,auditStatusOptions,auditTriggerLabel,auditTriggerOptions } from '../auditState';
import AuditRunDrawer from './AuditRunDrawer';

/** compactAuditTime 返回适合窄屏单行展示的紧凑时间（月/日 时:分:秒）。 */
const compactAuditTime = (ms: number): string =>
  new Date(ms).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });

/** auditTitle 返回事件的行为标题，包含动作名称。 */
const auditTitle = (event: AutomationAuditEvent): string =>
  `${auditEventTypeLabel(event.eventType)}${event.actionType ? ` · ${auditActionLabel(event.actionType)}` : ''}`;

// AutomationAuditPanel 展示自动化规则的全部行为日志：成功、失败、排队、跳过、待人工和已取消。
const AutomationAuditPanel: React.FC<AutomationAuditPanelProps> = ({ accountId, accountLabel }) => {
  // log 保存规则日志当前页、筛选条件和操作。
  const log = useAutomationAuditLog(accountId);
  // searchDraft 是订单号搜索输入框的草稿，提交后才应用到查询。
  const [searchDraft, setSearchDraft] = useState('');
  // selected 是当前打开时间线的事件；为 null 表示未打开。
  const [selected, setSelected] = useState<AutomationAuditEvent | null>(null);
  // events 是当前页事件。
  const events = log.page?.events ?? [];
  // totalPages 是总页数，首次加载完成前按 1 处理。
  const totalPages = log.page?.totalPages ?? 1;
  // openTimeline 打开关联运行的事件时间线；没有运行编号的事件不响应点击。
  const openTimeline = (event: AutomationAuditEvent) => {
    if (event.runId > 0) setSelected(event);
  };
  return (
    <section className="space-y-3 sm:space-y-4">
      {/* 筛选区：手机端两行紧凑排布，避免下拉与搜索框被挤成竖排文字 */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-white p-2.5 shadow-xs sm:p-3 md:flex md:flex-wrap md:items-center md:gap-2.5">
        <select value={log.query.status} onChange={/* 当前回调切换状态筛选。 */ event => log.setStatus(event.target.value as AutomationAuditStatus | '')} className="ios-input col-span-1 min-w-0 w-full truncate rounded-lg px-2.5 py-2 text-xs md:w-auto md:px-3 md:text-sm" aria-label="状态筛选">
          <option value="">全部状态</option>
          {auditStatusOptions.map(/* option 是一个状态选项。 */ option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <select value={log.query.triggerType} onChange={/* 当前回调切换触发类型筛选。 */ event => log.setTriggerType(event.target.value)} className="ios-input col-span-1 min-w-0 w-full truncate rounded-lg px-2.5 py-2 text-xs md:w-auto md:px-3 md:text-sm" aria-label="触发类型筛选">
          <option value="">全部触发</option>
          {auditTriggerOptions.map(/* option 是一个触发类型选项。 */ option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <form className="col-span-2 flex min-w-0 items-center gap-1.5 md:flex-1 md:gap-2" onSubmit={/* 当前回调提交订单号搜索。 */ event => { event.preventDefault(); log.applySearch(searchDraft); }}>
          <input value={searchDraft} onChange={/* 当前回调更新搜索草稿。 */ event => setSearchDraft(event.target.value)} placeholder="按订单号搜索" className="ios-input min-w-0 flex-1 rounded-lg px-3 py-2 text-xs md:text-sm" aria-label="订单号搜索" />
          <button type="submit" className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-ink hover:bg-neutral-100" aria-label="搜索"><Search className="w-4 h-4" /></button>
        </form>
        <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted">
          <input type="checkbox" checked={log.autoRefresh} onChange={/* 当前回调切换自动刷新。 */ event => log.setAutoRefresh(event.target.checked)} />
          自动刷新
        </label>
        <button type="button" onClick={log.reload} className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-surface-subtle px-3 py-2 text-xs font-bold text-ink hover:bg-neutral-100 md:text-sm">
          <RefreshCw className={`w-3.5 h-3.5 ${log.loading ? 'animate-spin' : ''}`} />
          刷新日志
        </button>
      </div>

      {log.error ? <p className="text-xs text-red-600 sm:text-sm">{log.error}</p> : null}

      {/* 手机端：卡片流，彻底避免 7 列表格在窄屏逐字竖排和订单号被截断 */}
      <div className="space-y-2 md:hidden">
        {events.map(/* event 是当前页的一条事件。 */ event => {
          // meta 是该事件状态的徽标信息。
          const meta = auditStatusMeta(event.status);
          // clickable 表示该事件是否关联可查看的运行时间线。
          const clickable = event.runId > 0;
          return (
            <article
              key={event.id}
              onClick={/* 当前回调在事件关联运行时打开时间线。 */ () => openTimeline(event)}
              className={`rounded-xl border border-line bg-white p-3 shadow-xs ${clickable ? 'cursor-pointer active:bg-surface-subtle' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${meta.badgeClass}`}>{meta.label}</span>
                  <h3 className="min-w-0 truncate text-[13px] font-bold text-ink">{auditTitle(event)}</h3>
                </div>
                <time className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted">{compactAuditTime(event.createdAtMs)}</time>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted">
                <span className="whitespace-nowrap">{auditTriggerLabel(event.triggerType)} · {auditSourceLabel(event.source)}</span>
                <span className="whitespace-nowrap">{accountLabel(event.cookieId)}</span>
                {event.orderId ? <span className="break-all font-mono text-[11px] text-ink">订单 {event.orderId}</span> : null}
              </div>
              {(event.summary || event.reason) ? (
                <div className="mt-2 space-y-1 border-t border-line/70 pt-2 text-[12.5px] leading-snug">
                  {event.summary ? <p className="break-words text-ink">{event.summary}</p> : null}
                  {event.reason ? (
                    <p className={`break-words rounded-lg px-2 py-1.5 text-[12px] ${event.status === 'success' ? 'bg-surface-subtle text-muted' : 'bg-red-50 text-red-600'}`}>
                      {event.reason}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
        {events.length === 0 && !log.loading ? <div className="rounded-xl border border-line bg-white py-12 text-center text-sm text-muted">暂无规则日志</div> : null}
      </div>

      {/* 桌面端：完整表格，固定最小宽度让横向滚动生效，单元格不换行 */}
      <div className="hidden overflow-x-auto rounded-2xl border border-line bg-white md:block">
        <table className="w-full min-w-[860px] table-fixed text-left text-sm">
          <thead className="bg-surface-subtle text-xs text-muted">
            <tr>
              <th className="w-40 px-3 py-3 whitespace-nowrap">时间</th>
              <th className="w-24 px-3 py-3 whitespace-nowrap">账号</th>
              <th className="w-40 px-3 py-3 whitespace-nowrap">订单</th>
              <th className="w-28 px-3 py-3 whitespace-nowrap">触发</th>
              <th className="w-32 px-3 py-3 whitespace-nowrap">行为</th>
              <th className="w-20 px-3 py-3 whitespace-nowrap">状态</th>
              <th className="px-3 py-3 whitespace-nowrap">内容 / 原因</th>
            </tr>
          </thead>
          <tbody>
            {events.map(/* event 是当前页的一条事件。 */ event => {
              // meta 是该事件状态的徽标信息。
              const meta = auditStatusMeta(event.status);
              return (
                <tr key={event.id} className={`border-t border-line/60 ${event.runId > 0 ? 'cursor-pointer hover:bg-surface-subtle' : ''}`} onClick={/* 当前回调在事件关联运行时打开时间线。 */ () => openTimeline(event)}>
                  <td className="px-3 py-3 whitespace-nowrap text-xs text-muted tabular-nums">{new Date(event.createdAtMs).toLocaleString()}</td>
                  <td className="truncate px-3 py-3">{accountLabel(event.cookieId)}</td>
                  <td className="truncate px-3 py-3 font-mono text-xs" title={event.orderId || ''}>{event.orderId || '-'}</td>
                  <td className="px-3 py-3 whitespace-nowrap">{auditTriggerLabel(event.triggerType)}<span className="block text-xs text-muted">{auditSourceLabel(event.source)}</span></td>
                  <td className="truncate px-3 py-3" title={auditTitle(event)}>{auditTitle(event)}</td>
                  <td className="px-3 py-3"><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${meta.badgeClass}`}>{meta.label}</span></td>
                  <td className="px-3 py-3">
                    {event.summary ? <p className="break-words text-ink">{event.summary}</p> : null}
                    {event.reason ? <p className={event.status === 'success' ? 'text-muted' : 'text-red-600'}>{event.reason}</p> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {events.length === 0 && !log.loading ? <div className="text-center py-16 text-muted">暂无规则日志</div> : null}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-muted sm:text-sm">
        <span>共 {log.page?.total ?? 0} 条</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={log.query.page <= 1} onClick={/* 当前回调跳转上一页。 */ () => log.setPage(log.query.page - 1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-subtle disabled:opacity-40" aria-label="上一页"><ChevronLeft className="w-4 h-4" /></button>
          <span className="whitespace-nowrap tabular-nums">第 {log.query.page} 页 / 共 {totalPages} 页</span>
          <button type="button" disabled={log.query.page >= totalPages} onClick={/* 当前回调跳转下一页。 */ () => log.setPage(log.query.page + 1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-subtle disabled:opacity-40" aria-label="下一页"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      {selected ? <AuditRunDrawer key={selected.runId} runId={selected.runId} orderId={selected.orderId} onClose={/* 当前回调关闭时间线弹层。 */ () => setSelected(null)} /> : null}
    </section>
  );
};

export default AutomationAuditPanel;
