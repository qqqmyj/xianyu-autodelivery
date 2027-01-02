import { CalendarClock,ChevronDown,CheckCircle2,Gift,Heart,Loader2,MessageSquareQuote,Play,Save,Sparkles,X } from 'lucide-react';
import React,{ useEffect,useRef,useState } from 'react';
import { showToast } from '../../../../shared/browser/toast';
import { hasPaidFeature,openLicenseDialog,PAID_FEATURES,useLicense } from '../../../../shared/browser/licenseStatus';
import { AccountDetail,AccountTaskSettings } from '../api';
import { useAccountAutomation } from '../accountAutomationHooks';

interface Props {
  /** account 表示账号。 */ account: AccountDetail;
  /** onClose 表示关闭弹窗的回调。 */ onClose: () => void;
  /** onSaved 表示保存完成后的回调。 */ onSaved: (settings: AccountTaskSettings) => void;
}

// Toggle 渲染可复用的开关控件。
const Toggle: React.FC<{/** checked 表示开关当前是否选中。 */ checked: boolean; /** onChange 表示开关状态变化的回调。 */ onChange: () => void; /** label 表示控件的无障碍名称。 */ label: string; /** disabled 表示收费功能未授权时禁用。 */ disabled?: boolean}> = ({ checked, onChange, label, disabled }) => (
  <button type="button" aria-label={label} aria-pressed={checked} disabled={disabled} onClick={disabled ? undefined : onChange}
    className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${checked ? 'bg-emerald-500' : 'bg-slate-300'} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}>
    <span className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-on-accent shadow-sm transition-transform ${checked ? 'translate-x-6' : ''}`} />
  </button>
);

// AccountAutomationModal 渲染账号自动化设置弹窗。
const AccountAutomationModal: React.FC<Props> = ({ account, onClose, onSaved }) => {
  // automationState 是账号任务 feature Hook 提供的表单和动作状态。
  const { form, loading, saving, saved, running, error, summary, retryAvailable, setForm, save, run, retry } = useAccountAutomation({ account, onSaved });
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

  /** 保存时立即给出按下反馈，并在文案缺失时明确告知原因。 */
  const handleSave = (): void => {
    if (form.auto_rate_enabled && !form.rate_content.trim()) {
      showToast('请先填写统一好评文案再保存', 'error', 2200);
      return;
    }
    showToast('正在保存…', 'info', 700);
    void save();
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
          {!autoTasksAllowed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
              <div className="font-extrabold">免费版已默认关闭所有收费功能</div>
              <p className="mt-0.5">自动评价 / 求花 / 收花 / 擦亮属于 Pro / Max 商业版；已保存的设置会保留，激活授权后自动恢复。</p>
              <button type="button" onClick={openLicenseDialog} className="mt-1.5 font-bold text-amber-800 underline">查看授权与套餐 →</button>
            </div>
          )}
          {loading && <div className="rounded-xl bg-surface-subtle px-4 py-3 text-sm text-muted">正在读取任务设置...</div>}
          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><MessageSquareQuote className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动评价</h4>
              <Toggle checked={form.auto_rate_enabled} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_rate_enabled: !current.auto_rate_enabled }))} label="自动评价" disabled={!autoTasksAllowed} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">持续扫描待评价订单，按订单执行；不是每日任务。</p>
            <label className="mt-3 block text-xs font-extrabold text-ink">统一好评文案</label>
            <textarea aria-label="统一好评文案" value={form.rate_content} maxLength={500} onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, rate_content: event.target.value }))}
              className="mt-1.5 h-20 w-full resize-none rounded-xl border border-line bg-surface-subtle px-3 py-2 text-sm leading-6 text-ink placeholder:text-muted outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100" />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">最近扫描：{form.last_rate_scan_at ? new Date(form.last_rate_scan_at * 1000).toLocaleString('zh-CN') : '尚未执行'}</span>
              <button type="button" disabled={!autoTasksAllowed || running !== '' || !account.enabled} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void run('auto_rate')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                {running === 'auto_rate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}立即评价
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><Heart className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动求小红花</h4>
              <Toggle checked={form.auto_flower_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_flower_enabled: !(current.auto_flower_enabled === true) }))} label="自动求小红花" disabled={!autoTasksAllowed} />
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
                        className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors ${(form.auto_flower_trigger || 'delivery') === option.value ? 'bg-brand text-on-contrast shadow-xs' : 'text-muted hover:text-ink'}`}>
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
              <button type="button" disabled={!autoTasksAllowed || running !== '' || !account.enabled} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void run('auto_flower')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-surface-subtle px-3 py-2 text-xs font-extrabold text-ink hover:bg-gray-200/60 disabled:opacity-50">
                {running === 'auto_flower' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}立即求花
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Gift className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">自动收下小红花</h4>
              <Toggle checked={form.auto_receive_flower_enabled === true} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_receive_flower_enabled: current.auto_receive_flower_enabled === false }))} label="自动收下小红花" disabled={!autoTasksAllowed} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">买家送花后自动收下并开启对应红包，按订单去重不重复领取；定时补收已确认收货订单。</p>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">平台无批量接口，批量收花会逐笔尝试已发货和已确认收货订单</span>
              <button type="button" disabled={!autoTasksAllowed || running !== '' || !account.enabled} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void run('receive_flower')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
                {running === 'receive_flower' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}批量收花
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Sparkles className="h-5 w-5" /></div>
              <h4 className="min-w-0 flex-1 text-[15px] font-extrabold text-ink">每日自动擦亮</h4>
              <Toggle checked={form.auto_polish_enabled} onChange={/* 当前回调处理用户交互或异步状态变化。 */ () => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, auto_polish_enabled: !current.auto_polish_enabled }))} label="每日自动擦亮" disabled={!autoTasksAllowed} />
            </div>
            <p className="mt-2 text-xs leading-5 text-muted">每个账号每天最多执行一次，按北京时间判断。</p>
            <label className="mt-3 block">
              <span className="text-xs font-extrabold text-ink">每日执行时间</span>
              <input type="time" value={form.polish_time} onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setForm(/* 当前回调处理用户交互或异步状态变化。 */ current => ({ ...current, polish_time: event.target.value }))}
                className="mt-1.5 block w-full rounded-xl border border-line bg-surface-subtle px-3 py-2 text-sm font-bold text-ink outline-none focus:border-sky-400" />
            </label>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[11px] leading-4 text-muted">上次完成：{form.last_polish_at ? new Date(form.last_polish_at * 1000).toLocaleString('zh-CN') : '尚未执行'}</span>
              <button type="button" disabled={!autoTasksAllowed || running !== '' || !account.enabled} onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void run('auto_polish')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-700 hover:bg-amber-100 disabled:opacity-50">
                {running === 'auto_polish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}立即擦亮
              </button>
            </div>
          </section>

          {summary && (
            <div className="rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-2.5 text-xs leading-5 text-sky-900">
              本次发现 {summary.found} 项，成功 {summary.success}，失败 {summary.failed}，跳过 {summary.skipped}。{summary.message || ''}
            </div>
          )}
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
            <button type="button" onClick={handleSave} disabled={!autoTasksAllowed || saving || running !== ''}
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
