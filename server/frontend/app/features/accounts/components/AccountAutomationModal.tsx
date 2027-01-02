import { AlertCircle,BellRing,CalendarClock,ChevronDown,CheckCircle2,Gift,Heart,Info,Loader2,MessageSquareQuote,Play,Save,Sparkles,X } from 'lucide-react';
import React,{ useEffect,useRef,useState } from 'react';
import { showToast } from '../../../../shared/browser/toast';
import { hasPaidFeature,refreshLicenseStatus,showPaidFeatureHint,PAID_FEATURES,useLicense } from '../../../../shared/browser/licenseStatus';
import { AccountDetail,AccountTaskSettings } from '../api';
import { useAccountAutomation } from '../accountAutomationHooks';
import { accountTaskEmptyHint,accountTaskLabel } from '../accountAutomationState';

interface Props {
  /** account 表示账号。 */ account: AccountDetail;
  /** onClose 表示关闭弹窗的回调。 */ onClose: () => void;
  /** onSaved 表示保存完成后的回调。 */ onSaved: (settings: AccountTaskSettings) => void;
}

// Toggle 渲染可复用的开关控件；locked 表示收费功能未授权，点击时复核授权并提示而不是直接开启。
const Toggle: React.FC<{/** checked 表示开关当前是否选中。 */ checked: boolean; /** onChange 表示开关状态变化的回调。 */ onChange: () => void; /** label 表示控件的无障碍名称。 */ label: string; /** locked 表示收费功能未授权。 */ locked?: boolean; /** onLocked 表示未授权时复核并提示的回调。 */ onLocked?: () => void}> = ({ checked, onChange, label, locked, onLocked }) => (
  <button type="button" aria-label={label} aria-pressed={checked} onClick={locked ? () => onLocked?.() : onChange}
    className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${checked ? 'bg-emerald-500' : 'bg-slate-300'} ${locked ? 'cursor-not-allowed opacity-50' : ''}`}>
    <span className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-on-accent shadow-sm transition-transform ${checked ? 'translate-x-6' : ''}`} />
  </button>
);

// AccountAutomationModal 渲染账号自动化设置弹窗。
const AccountAutomationModal: React.FC<Props> = ({ account, onClose, onSaved }) => {
  // automationState 是账号任务 feature Hook 提供的表单和动作状态。
  const { form, loading, saving, saved, running, error, summary, summaryTask, retryAvailable, setForm, save, run, retry } = useAccountAutomation({ account, onSaved });
  // license 保存本机授权状态；收费自动任务在免费版默认关闭且不可开启。
  const license = useLicense();
  const autoTasksAllowed = hasPaidFeature(license, PAID_FEATURES.autoTasks);
  // closeRef 保存最新的关闭回调，避免自动关闭定时器受父组件重渲染影响。
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // prevSaved 记录上一次保存成功状态，确保只提示一次。
  const prevSaved = useRef(false);
  // hintOpen 控制次要的「自定义文字提醒」是否展开，默认收起以保持求花卡片简洁。
  const [hintOpen, setHintOpen] = useState(false);
  // flowerThanksOpen 控制「收到花后回复感谢」区块是否展开，默认收起并显示当前状态。
  const [flowerThanksOpen, setFlowerThanksOpen] = useState(false);
  // rateThanksOpen 控制「买家评价后回复感谢」区块是否展开，默认收起并显示当前状态。
  const [rateThanksOpen, setRateThanksOpen] = useState(false);
  // rateContentOpen 控制「统一好评文案」编辑框是否展开，默认收起并在标题右侧预览当前文案。
  const [rateContentOpen, setRateContentOpen] = useState(false);

  useEffect(/* 当前回调同步 React 副作用和资源生命周期。 */ () => {
    if (saved && !prevSaved.current) {
      prevSaved.current = true;
      showToast('已保存账号自动任务', 'success', 1800);
      // 让用户先看到「已保存」提示，再自动关闭弹窗返回账号页。
      const timer = setTimeout(/* 当前回调处理用户交互或异步状态变化。 */ () => closeRef.current(), 900);
      return /* 当前回调处理用户交互或异步状态变化。 */ () => clearTimeout(timer);
    }
    if (!saved) prevSaved.current = false;
    return undefined;
  }, [saved]);

  /** ensureAutoTasksAllowed 在点击时实时复核授权，避免刚激活授权但缓存尚未刷新被误判为免费版。 */
  const ensureAutoTasksAllowed = async (label: string): Promise<boolean> => {
    if (autoTasksAllowed) return true;
    try {
      const latest = await refreshLicenseStatus();
      if (hasPaidFeature(latest, PAID_FEATURES.autoTasks)) return true;
      showPaidFeatureHint(label, latest.problem);
      return false;
    } catch {
      showPaidFeatureHint(label);
      return false;
    }
  };

  /** 保存时立即给出按下反馈，并在文案缺失时明确告知原因。 */
  const handleSave = (): void => {
    void (async () => {
      if (!(await ensureAutoTasksAllowed('自动任务设置'))) return;
      if (form.auto_rate_enabled && !form.rate_content.trim()) {
        showToast('请先填写统一好评文案再保存', 'error', 2200);
        return;
      }
      showToast('正在保存…', 'info', 700);
      await save();
    })();
  };

  /** handleRunTask 执行手动任务；免费版或未启用账号点击时给出明确原因而不是静默禁用。 */
  const handleRunTask = (taskType: 'auto_rate' | 'auto_flower' | 'receive_flower' | 'remind_confirm' | 'auto_polish', label: string): void => {
    void (async () => {
      if (!(await ensureAutoTasksAllowed(label))) return;
      if (!account.enabled) {
        showToast('该账号当前未启用或已暂停，请先启用账号再执行任务', 'error', 2600);
        return;
      }
      showToast(`正在执行${label}…`, 'info', 1200);
      await run(taskType);
    })();
  };

  return (
    <div className="modal-overlay-centered task-modal-overlay">
      <div className="modal-container" style={{ maxWidth: '640px' }} role="dialog" aria-modal="true" aria-labelledby="account-task-title">
        <div className="modal-header flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="account-task-title" className="text-xl font-extrabold text-ink sm:text-2xl">账号自动任务</h3>
            <p className="mt-0.5 text-xs text-muted sm:text-sm">{account.nickname || account.remark || account.id}</p>
          </div>
          <button type="button" onClick={onClose} className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-subtle hover:text-ink" aria-label="关闭">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="modal-body space-y-3 sm:space-y-4">
          {loading && <div className="rounded-xl bg-surface-subtle px-4 py-3 text-sm text-muted">正在读取任务设置...</div>}
          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><MessageSquareQuote className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动评价</h4>
              <Toggle checked={form.auto_rate_enabled} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_rate_enabled: !current.auto_rate_enabled }))} label="自动评价" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('自动评价')} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              {form.rate_trigger === 'confirmed'
                ? '买家确认收货后即自动回评，不等待买家先评价。'
                : '识别平台「买家已完成评价」提醒，买家写完评价后才自动回评；未评价的订单不会提前评价。'}
            </p>
            {form.auto_rate_enabled && (
              <div className="mt-3 border-t border-line/60 pt-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-[11px] font-bold text-muted">评价时机</span>
                  <div role="group" aria-label="评价时机" className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl border border-line/70 bg-surface-subtle p-1">
                    {([
                      // activeClass 与账号卡片标签的柔和配色保持一致：买家评后=浅紫描边、确认收货后=浅橙描边。
                      { value: 'buyer_reviewed', label: '买家评价后', activeClass: 'bg-accent-50 text-accent-700 ring-1 ring-inset ring-accent-200' },
                      { value: 'confirmed', label: '确认收货后', activeClass: 'bg-warning-50 text-warning-700 ring-1 ring-inset ring-warning-200' },
                    ] as const).map(option => (
                      <button key={option.value} type="button" aria-pressed={(form.rate_trigger || 'buyer_reviewed') === option.value}
                        onClick={() => setForm(current => ({ ...current, rate_trigger: option.value }))}
                        title={option.value === 'confirmed' ? '买家确认收货后即自动回评，不等待买家先评价' : '买家写完评价后才自动回评，未评价订单不会提前评价'}
                        className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors ${(form.rate_trigger || 'buyer_reviewed') === option.value ? option.activeClass : 'text-muted hover:text-ink'}`}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setRateThanksOpen(current => !current)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${rateThanksOpen ? 'rotate-180' : ''}`} />
                买家评价后回复感谢{rateThanksOpen || form.rate_thanks_enabled === true ? '' : '（可选）'}
              </button>
              <span className="text-[11px] text-muted">
                {form.rate_thanks_enabled === true ? '已开启感谢回复' : '默认不回复'}
              </span>
            </div>
            {rateThanksOpen && (
              <div className="mt-3 rounded-xl border border-line/70 bg-surface-subtle p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-ink">买家评价后自动回复感谢</div>
                    <p className="mt-0.5 text-[11px] leading-4 text-muted">识别平台「买家已完成评价」提醒后自动在会话里回一句感谢，与自动回评开关互相独立；同一订单只回复一次。</p>
                  </div>
                  <Toggle checked={form.rate_thanks_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, rate_thanks_enabled: !(current.rate_thanks_enabled === true) }))} label="评价后感谢" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('评价后感谢')} />
                </div>
                {form.rate_thanks_enabled === true && (
                  <div className="mt-3">
                    <label className="block text-xs font-extrabold text-ink">自定义感谢文案（留空使用默认）</label>
                    <textarea aria-label="评价感谢文案" value={form.rate_thanks_text || ''} maxLength={500}
                      placeholder="谢谢老板的好评～祝老板生意兴隆，期待再次光临！"
                      onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, rate_thanks_text: event.target.value }))}
                      className="mt-2 h-20 w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-5 text-ink placeholder:text-muted outline-none focus:border-sky-400" />
                  </div>
                )}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <button type="button" aria-expanded={rateContentOpen} onClick={() => setRateContentOpen(current => !current)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${rateContentOpen ? 'rotate-180' : ''}`} />
                统一好评文案
              </button>
              <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted" title={form.rate_content}>
                {form.rate_content.trim() ? form.rate_content.trim() : '未填写'}
              </span>
            </div>
            {rateContentOpen && (
              <textarea aria-label="统一好评文案" value={form.rate_content} maxLength={500} onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, rate_content: event.target.value }))}
                className="mt-2 h-20 w-full resize-none rounded-xl border border-line bg-surface-subtle px-3 py-2 text-sm leading-6 text-ink placeholder:text-muted outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100" />
            )}
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">批量处理所有待评价订单（单次最多 200 单）；最近扫描：{form.last_rate_scan_at ? new Date(form.last_rate_scan_at * 1000).toLocaleString('zh-CN') : '尚未执行'}</span>
              <button type="button" disabled={running !== ''} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => handleRunTask('auto_rate', '批量评价')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                {running === 'auto_rate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}批量评价
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger-50 text-danger-600"><Heart className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动求小红花</h4>
              <Toggle checked={form.auto_flower_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_flower_enabled: !(current.auto_flower_enabled === true) }))} label="自动求小红花" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('自动求小红花')} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              {form.auto_flower_trigger === 'confirmed'
                ? '等买家确认收货后再推送官方求赠小红花卡片，避免过早打扰；同一订单只求一次。'
                : '发货成功后立即向买家推送官方求赠小红花卡片，无需等确认收货；同一订单只求一次。'}
            </p>
            {form.auto_flower_enabled === true && (
              <div className="mt-3 border-t border-line/60 pt-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-[11px] font-bold text-muted">求花时机</span>
                  <div role="group" aria-label="求花时机" className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-xl border border-line/70 bg-surface-subtle p-1">
                    {([
                      { value: 'delivery', label: '发货后' },
                      { value: 'confirmed', label: '确认收货后' },
                    ] as const).map(option => (
                      <button key={option.value} type="button" aria-pressed={(form.auto_flower_trigger || 'delivery') === option.value}
                        onClick={() => setForm(current => ({ ...current, auto_flower_trigger: option.value }))}
                        className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors ${(form.auto_flower_trigger || 'delivery') === option.value ? 'bg-info-50 text-info-700 ring-1 ring-inset ring-info-200' : 'text-muted hover:text-ink'}`}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button type="button" onClick={() => setHintOpen(current => !current)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${hintOpen ? 'rotate-180' : ''}`} />
                    自定义文字提醒{hintOpen ? '' : '（可选）'}
                  </button>
                  <span className="text-[11px] text-muted">
                    {form.auto_flower_delivery_hint === true ? '已开启额外提醒' : '默认仅推送官方卡片'}
                  </span>
                </div>
                {hintOpen && (
                  <div className="mt-3 rounded-xl border border-line/70 bg-surface-subtle p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-ink">额外发一条文字提醒</div>
                        <p className="mt-0.5 text-[11px] leading-4 text-muted">默认关闭：官方求花卡片已包含提醒，避免重复打扰买家；需要时再开启。</p>
                      </div>
                      <Toggle checked={form.auto_flower_delivery_hint === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_flower_delivery_hint: !(current.auto_flower_delivery_hint === true) }))} label="额外发一条文字提醒" />
                    </div>
                    {form.auto_flower_delivery_hint === true && (
                      <div className="mt-3">
                        <label className="block text-xs font-extrabold text-ink">自定义提醒文案（留空使用默认）</label>
                        <textarea aria-label="求花提醒文案" value={form.flower_hint_text || ''} maxLength={500}
                          placeholder={form.auto_flower_trigger === 'confirmed'
                            ? '交易完成啦～如果方便，麻烦送我一朵小红花支持一下，谢谢老板！'
                            : '已发货啦～收到货后如果方便，麻烦送我一朵小红花支持一下，谢谢老板！'}
                          onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, flower_hint_text: event.target.value }))}
                          className="mt-2 h-20 w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-5 text-ink placeholder:text-muted outline-none focus:border-sky-400" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="mt-3 flex items-center justify-end">
              <button type="button" disabled={running !== ''} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => handleRunTask('auto_flower', '立即求花')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-surface-subtle px-3 py-2 text-xs font-extrabold text-ink hover:bg-gray-200/60 disabled:opacity-50">
                {running === 'auto_flower' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}立即求花
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Gift className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动收下小红花</h4>
              <Toggle checked={form.auto_receive_flower_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_receive_flower_enabled: current.auto_receive_flower_enabled === false }))} label="自动收下小红花" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('自动收下小红花')} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">买家送花后自动收下并开启对应红包，按订单去重不重复领取；定时补收已确认收货订单。</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setFlowerThanksOpen(current => !current)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${flowerThanksOpen ? 'rotate-180' : ''}`} />
                收到花后回复感谢{flowerThanksOpen || form.flower_thanks_enabled === true ? '' : '（可选）'}
              </button>
              <span className="text-[11px] text-muted">
                {form.flower_thanks_enabled === true ? '已开启感谢回复' : '默认不回复'}
              </span>
            </div>
            {flowerThanksOpen && (
              <div className="mt-3 rounded-xl border border-line/70 bg-surface-subtle p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-ink">收到花后自动回复感谢</div>
                    <p className="mt-0.5 text-[11px] leading-4 text-muted">买家送小红花后自动在会话里回一句感谢，与自动收花开关互相独立；同一订单只回复一次。</p>
                  </div>
                  <Toggle checked={form.flower_thanks_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, flower_thanks_enabled: !(current.flower_thanks_enabled === true) }))} label="收到花后感谢" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('收到花后感谢')} />
                </div>
                {form.flower_thanks_enabled === true && (
                  <div className="mt-3">
                    <label className="block text-xs font-extrabold text-ink">自定义感谢文案（留空使用默认）</label>
                    <textarea aria-label="收花感谢文案" value={form.flower_thanks_text || ''} maxLength={500}
                      placeholder="谢谢老板的小红花～祝老板生意兴隆，天天开心！"
                      onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, flower_thanks_text: event.target.value }))}
                      className="mt-2 h-20 w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-5 text-ink placeholder:text-muted outline-none focus:border-sky-400" />
                  </div>
                )}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">平台无批量接口，批量收花会逐笔尝试已发货和已确认收货订单</span>
              <button type="button" disabled={running !== ''} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => handleRunTask('receive_flower', '批量收花')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                {running === 'receive_flower' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}批量收花
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-50 text-info-600"><BellRing className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动提醒收货</h4>
              <Toggle checked={form.remind_confirm_enabled === true} onChange={() => setForm(current => ({ ...current, remind_confirm_enabled: !(current.remind_confirm_enabled === true) }))} label="自动提醒收货" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('自动提醒收货')} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">
              {form.remind_confirm_enabled === true
                ? `发货满 ${form.remind_confirm_delay_hours ?? 24} 小时买家仍未确认收货时，自动调用官方「提醒收货」按钮发送系统提醒；同一订单每天最多一次，确认收货后自动停止。`
                : '买家收到货后迟迟不点确认收货时，自动调用官方「提醒收货」给买家发一条系统提醒，帮你加快回款。'}
            </p>
            {form.remind_confirm_enabled === true && (
              <div className="mt-3 border-t border-line/60 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 text-[11px] font-bold text-muted">提醒时机</span>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    发货满
                    <input type="number" min={0} max={168} step={1} aria-label="发货后提醒延迟小时数"
                      value={form.remind_confirm_delay_hours ?? 24}
                      onChange={event => {
                        const parsed = Number.parseInt(event.target.value, 10);
                        const hours = Number.isNaN(parsed) ? 0 : Math.min(168, Math.max(0, parsed));
                        setForm(current => ({ ...current, remind_confirm_delay_hours: hours }));
                      }}
                      className="w-16 rounded-lg border border-line bg-surface-subtle px-2 py-1 text-center text-xs font-extrabold text-ink outline-none focus:border-info-400" />
                    <span>小时后仍未确认收货开始提醒</span>
                  </label>
                </div>
                <p className="mt-1.5 text-[11px] leading-4 text-muted">可自由填写 0～168 小时；填 0 表示发货后立即提醒，之后每天最多提醒一次直到买家确认收货。</p>
              </div>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">手动立即提醒所有已发货且未确认收货的本地订单，当天已提醒过的会自动跳过</span>
              <button type="button" disabled={running !== ''} onClick={() => handleRunTask('remind_confirm', '批量提醒收货')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-info-50 px-3 py-2 text-xs font-extrabold text-info-700 hover:bg-info-100 disabled:opacity-50">
                {running === 'remind_confirm' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}批量提醒收货
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Sparkles className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">每日自动擦亮</h4>
              <Toggle checked={form.auto_polish_enabled} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_polish_enabled: !current.auto_polish_enabled }))} label="每日自动擦亮" locked={!autoTasksAllowed} onLocked={() => void ensureAutoTasksAllowed('每日自动擦亮')} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">每个账号每天最多执行一次，按北京时间判断。</p>
            <label className="mt-3 block">
              <span className="text-xs font-extrabold text-ink">每日执行时间</span>
              <input type="time" value={form.polish_time} onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, polish_time: event.target.value }))}
                className="mt-1.5 block w-full rounded-xl border border-line bg-surface-subtle px-3 py-2 text-sm font-bold text-ink outline-none focus:border-sky-400" />
            </label>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">上次完成：{form.last_polish_at ? new Date(form.last_polish_at * 1000).toLocaleString('zh-CN') : '尚未执行'}</span>
              <button type="button" disabled={running !== ''} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => handleRunTask('auto_polish', '立即擦亮')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-700 hover:bg-amber-100 disabled:opacity-50">
                {running === 'auto_polish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}立即擦亮
              </button>
            </div>
          </section>

          {summary && (() => {
            const label = accountTaskLabel(summaryTask);
            const failed = summary.failed > 0;
            const empty = summary.found === 0;
            const tone = failed
              ? 'border-warning-200 bg-warning-50 text-warning-800'
              : empty
                ? 'border-line bg-surface-subtle text-slate-700'
                : 'border-success-200 bg-success-50 text-success-800';
            const headline = failed ? `${label}部分失败` : empty ? `${label}无需执行` : `${label}完成`;
            return (
              <div role="status" data-testid="task-run-feedback" className={`rounded-xl border px-3.5 py-3 text-xs leading-5 ${tone}`}>
                <div className="flex items-center gap-2">
                  {failed ? <AlertCircle className="h-4 w-4 shrink-0" /> : empty ? <Info className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
                  <span className="min-w-0 flex-1 font-extrabold">{headline}</span>
                  <span className="shrink-0 text-[11px] opacity-80">共发现 {summary.found} 项</span>
                </div>
                {!empty && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded-lg bg-surface/70 px-2 py-0.5 font-bold ring-1 ring-inset ring-success-300">成功 {summary.success}</span>
                    <span className={`rounded-lg bg-surface/70 px-2 py-0.5 font-bold ring-1 ring-inset ${failed ? 'ring-warning-300' : 'ring-line'}`}>失败 {summary.failed}</span>
                    <span className="rounded-lg bg-surface/70 px-2 py-0.5 font-bold ring-1 ring-inset ring-line">跳过 {summary.skipped}</span>
                  </div>
                )}
                <p className="mt-2 text-[11px] leading-4">
                  {empty
                    ? accountTaskEmptyHint(summaryTask || 'auto_rate', form)
                    : failed
                      ? (summary.message ? `失败原因：${summary.message}` : `有 ${summary.failed} 项失败，已记录运行日志，可稍后重试或在运行记录查看详情。`)
                      : `本次处理 ${summary.success} 项，跳过 ${summary.skipped} 项。`}
                </p>
              </div>
            );
          })()}
        </div>

        <div className="modal-footer">
          {saved && (
            <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white">
              <CheckCircle2 className="h-4 w-4 shrink-0" />已保存，账号自动任务设置已生效
            </div>
          )}
          {error && (
            <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-red-400/50 bg-red-600 px-3.5 py-2 text-xs font-bold text-white">
              <span>{error}</span>
              {retryAvailable && <button type="button" className="shrink-0 underline" onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void retry()}>重试</button>}
            </div>
          )}
          <div className="flex w-full gap-2.5">
            <button type="button" onClick={onClose} disabled={saving || running !== ''}
              className="flex-1 rounded-xl bg-surface-subtle px-5 py-2.5 text-sm font-bold text-ink transition-colors hover:opacity-80 disabled:opacity-50">关闭</button>
            <button type="button" onClick={handleSave} disabled={saving || running !== ''}
              className="ios-btn-primary flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AccountAutomationModal;
