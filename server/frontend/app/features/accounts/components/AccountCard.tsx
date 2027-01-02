import { AlertCircle,BellRing,Bot,CalendarClock,Check,ClipboardPaste,Clock,Edit2,Gift,Globe,HandHeart,Heart,Loader2,MessageCircle,Power,QrCode,RefreshCw,ShieldAlert,Sparkles,Trash2,User } from 'lucide-react';
import React from 'react';
import type { AccountDetail } from '../api';
import { accountRuntimePresentation } from '../runtime';

// AccountCardProps 描述账号卡片展示所需的数据和动作。
export interface AccountCardProps {
  // account 是当前账号的非敏感展示数据。
  account: AccountDetail;
  // refreshing 表示当前账号是否正在刷新资料。
  refreshing: boolean;
  // deleting 表示当前账号是否正在删除。
  deleting: boolean;
  // onRefreshProfile 刷新账号昵称和头像。
  onRefreshProfile: (account: AccountDetail) => void | Promise<void>;
  // onReauthorize 启动当前账号二维码重新授权。
  onReauthorize: (account: AccountDetail) => void | Promise<void>;
  // onVerify 为续期被要求安全验证的账号启动人工验证；登记过期时由调用方回退到扫码授权。
  onVerify: (account: AccountDetail) => void | Promise<void>;
  // onEdit 打开账号编辑弹窗。
  onEdit: (account: AccountDetail) => void | Promise<void>;
  // onAI 打开账号 AI 设置弹窗。
  onAI: (account: AccountDetail) => void | Promise<void>;
  // onTasks 打开账号自动化任务弹窗。
  onTasks: (account: AccountDetail) => void;
  // onToggle 切换账号启用状态。
  onToggle: (id: string, currentStatus: boolean) => void | Promise<void>;
  // onDelete 打开账号删除确认框。
  onDelete: (account: AccountDetail) => void;
  // onOpenChat 跳转到在线聊天并优先选中当前账号；未注入时聊天按钮仍展示但不产生跳转。
  onOpenChat?: (accountID: string) => void;
}

// AccountCard 渲染单个账号的状态摘要、在线聊天入口和其余操作入口。
export const AccountCard = React.memo(/* AccountCard 负责渲染单个账号卡片及其操作。 */ function AccountCard({
  account,
  refreshing,
  deleting,
  onRefreshProfile,
  onReauthorize,
  onVerify,
  onEdit,
  onAI,
  onTasks,
  onToggle,
  onDelete,
  onOpenChat,
}: AccountCardProps) {
  // runtime 保存账号运行状态的展示样式。
  const runtime = accountRuntimePresentation(account);
  // requiresLogin 表示当前账号是否需要重新授权。
  const requiresLogin = account.runtime_state === 'auth_expired' || account.runtime_state === 'verification_required';
  // 自动收花默认开启（数据库默认值为 1），因此仅显式关闭时隐藏标签。
  const receiveFlowerOn = account.auto_receive_flower_enabled !== false;
  const iconBtn = 'ios-icon-btn h-10 w-10 shrink-0';

  // featureTags 是两列网格排布的功能标签；统一采用浅底 + 同色细描边，避免深色实底在卡片上过于突兀。
  const featureTags: Array<{ key: string; icon: React.ReactNode; label: string; tone: string; title?: string }> = [];
  if (account.auto_confirm) {
    featureTags.push({ key: 'auto_confirm', icon: <Check className="h-3 w-3" strokeWidth={2.4} />, label: '自动发货', tone: 'bg-info-50 text-info-700 ring-info-200' });
  }
  if (account.ai_enabled) {
    featureTags.push({
      key: 'ai',
      icon: <Bot className="h-3 w-3" strokeWidth={2.2} />,
      label: account.ai_omni_enabled ? 'AI·全能' : 'AI助手',
      tone: account.ai_omni_enabled ? 'bg-info-100 text-info-800 ring-info-300' : 'bg-surface-subtle text-slate-700 ring-line',
      title: account.ai_omni_enabled ? '全能 AI 已开启：任意问题优先直连大模型' : 'AI 仅砍价已开启',
    });
  }
  if (account.auto_flower_enabled) {
    featureTags.push({ key: 'flower', icon: <Heart className="h-3 w-3" strokeWidth={2.2} />, label: '求小红花', tone: 'bg-danger-50 text-danger-700 ring-danger-200' });
  }
  if (receiveFlowerOn) {
    featureTags.push({ key: 'receive_flower', icon: <Gift className="h-3 w-3" strokeWidth={2.2} />, label: '自动收花', tone: 'bg-success-50 text-success-700 ring-success-200' });
  }
  if (account.auto_rate_enabled) {
    featureTags.push({
      key: 'auto_rate',
      icon: <MessageCircle className="h-3 w-3" strokeWidth={2.2} />,
      label: account.rate_trigger === 'confirmed' ? '评价·即评' : '评价·买家评后',
      tone: account.rate_trigger === 'confirmed' ? 'bg-warning-50 text-warning-700 ring-warning-200' : 'bg-accent-50 text-accent-700 ring-accent-200',
      title: account.rate_trigger === 'confirmed' ? '自动评价·即评：买家确认收货后即自动回评，不等待买家先评价' : '自动评价·买家评后：等买家写完评价后自动回评，未评价订单不会提前评价',
    });
  }
  if (account.flower_thanks_enabled) {
    featureTags.push({ key: 'flower_thanks', icon: <HandHeart className="h-3 w-3" strokeWidth={2.2} />, label: '感谢·收花', tone: 'bg-surface text-success-700 ring-success-300', title: '收到买家小红花后自动回复感谢，文案可在自动任务里自定义' });
  }
  if (account.rate_thanks_enabled) {
    featureTags.push({ key: 'rate_thanks', icon: <HandHeart className="h-3 w-3" strokeWidth={2.2} />, label: '感谢·评价', tone: 'bg-surface text-accent-700 ring-accent-300', title: '买家完成评价后自动回复感谢，文案可在自动任务里自定义' });
  }
  if (account.remind_confirm_enabled) {
    featureTags.push({
      key: 'remind_confirm',
      icon: <BellRing className="h-3 w-3" strokeWidth={2.2} />,
      label: '提醒收货',
      tone: 'bg-info-50 text-info-700 ring-info-200',
      title: `发货满 ${account.remind_confirm_delay_hours ?? 24} 小时仍未确认收货自动调用官方「提醒收货」，同一订单每天最多一次`,
    });
  }
  if (account.auto_polish_enabled) {
    featureTags.push({ key: 'polish', icon: <Sparkles className="h-3 w-3" strokeWidth={2.2} />, label: '每日擦亮', tone: 'bg-surface-subtle text-slate-700 ring-line' });
  }
  // fullTags 是必须整行展示的状态类标签（代理节点、资料同步异常），始终独占一行。
  const fullTags: Array<{ key: string; icon: React.ReactNode; label: string; tone: string; title?: string }> = [];
  if (account.proxy_id) {
    if (account.proxy_summary?.kill_switched) {
      fullTags.push({
        key: 'proxy_kill', icon: <ShieldAlert className="h-3 w-3" strokeWidth={2.2} />,
        label: `节点离线 · ${account.proxy_summary.proxy_name || '独立代理'}`,
        tone: 'bg-danger-50 text-danger-700 ring-danger-200',
        title: account.proxy_summary.kill_reason || '代理节点离线',
      });
    } else {
      fullTags.push({
        key: 'proxy', icon: <Globe className="h-3 w-3" strokeWidth={2.2} />,
        label: account.proxy_summary?.proxy_city || account.proxy_summary?.proxy_name || '独立节点',
        tone: 'bg-surface-subtle text-slate-700 ring-line',
        title: `节点: ${account.proxy_summary?.proxy_name || ''}`,
      });
    }
  }
  if (account.profile_error) {
    fullTags.push({
      key: 'profile_error', icon: <AlertCircle className="h-3 w-3" strokeWidth={2.2} />,
      label: '资料未同步', tone: 'bg-warning-50 text-warning-700 ring-warning-200', title: account.profile_error,
    });
  }

  return (
    <div className="ios-card p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3 sm:gap-4">
        <div className="relative shrink-0">
          {account.avatar_url ? (
            <img
              src={account.avatar_url}
              alt={account.nickname || '账号头像'}
              className="h-14 w-14 rounded-full bg-surface-subtle object-cover ring-1 ring-line/70 sm:h-16 sm:w-16"
            />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-subtle text-slate-400 ring-1 ring-line/70 sm:h-16 sm:w-16">
              <User className="h-7 w-7" strokeWidth={1.75} />
            </div>
          )}
          <div className={`absolute -bottom-0.5 -right-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border-[3px] border-surface ${runtime.dot}`}>
            {account.runtime_state === 'online' && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 break-words text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[19px]">{account.nickname || account.remark || `账号 ${account.id.substring(0, 6)}...`}</h3>
            <span className={`status-badge ${runtime.badge}`}>{runtime.label}</span>
          </div>
          {(featureTags.length > 0 || fullTags.length > 0) && (
            <div className="mt-2 grid grid-cols-2 items-center gap-x-2 gap-y-1.5" data-testid="account-feature-tags">
              {featureTags.map((tag, index) => (
                <span
                  key={tag.key}
                  title={tag.title}
                  className={`tag-pill w-full justify-center ring-1 ring-inset ${tag.tone}${index === featureTags.length - 1 && featureTags.length % 2 === 1 ? ' col-span-2' : ''}`}
                >
                  {tag.icon}{tag.label}
                </span>
              ))}
              {fullTags.map(tag => (
                <span key={tag.key} title={tag.title} className={`tag-pill col-span-2 w-full justify-center ring-1 ring-inset ${tag.tone}`}>
                  {tag.icon}{tag.label}
                </span>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted">
            {account.remark && account.remark !== (account.nickname || '') && <span className="font-medium">{account.remark}</span>}
            <span className="font-mono">ID: {account.id}</span>
            {account.paused && <span className="inline-flex items-center gap-1 font-semibold text-warning-700"><Clock className="h-3 w-3" />暂停处理中</span>}
          </div>
        </div>
      </div>

      {account.verification_pending && account.enabled && (
        <div role="alert" className="mt-3.5 rounded-[14px] bg-warning-50 px-3.5 py-3 text-[13px] font-medium text-warning-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" strokeWidth={2} />
            <span className="min-w-0 break-words leading-relaxed">闲鱼要求完成安全验证，自动续期未完成。请尽快验证，否则订单、发货等接口可能在数分钟后失效。</span>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button type="button" onClick={/* 发起续期安全验证，登记过期时由上层回退到扫码授权。 */ () => onVerify(account)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[12px] font-semibold text-warning-800 shadow-sm">
              <QrCode className="h-3.5 w-3.5" /> 完成安全验证
            </button>
          </div>
        </div>
      )}
      {account.runtime_message && account.runtime_state !== 'online' && account.runtime_state !== 'disabled' && (
        <div className={`mt-3.5 rounded-[14px] px-3.5 py-3 text-[13px] font-medium ${requiresLogin ? 'bg-danger-50 text-danger-700' : 'bg-warning-50 text-warning-800'}`}>
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" strokeWidth={2} />
            <span className="min-w-0 break-words leading-relaxed">{account.runtime_message}</span>
          </div>
          {requiresLogin && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={/* 风控账号打开编辑弹窗粘贴 Cookie，登录失效账号仍走二维码授权。 */ () => (account.runtime_state === 'verification_required' ? onEdit(account) : onReauthorize(account))} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[12px] font-semibold text-danger-700 shadow-sm">
                {account.runtime_state === 'verification_required' ? <><ClipboardPaste className="w-3.5 h-3.5" /> 粘贴无风控 Cookie</> : <><QrCode className="w-3.5 h-3.5" /> 重新授权</>}
              </button>
              {account.runtime_state === 'verification_required' && (
                <a href="https://github.com/Fangyuan-fyyyy/xianyu-autodelivery/issues/92" target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-8 items-center rounded-full px-2.5 text-[12px] font-semibold text-danger-700 underline-offset-2 hover:underline">
                  查看操作教程
                </a>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex w-full flex-col gap-2.5 border-t border-line/70 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => onEdit(account)}
            className="ios-btn-primary flex h-10 flex-1 items-center justify-center gap-1.5 px-4 text-[14px] sm:flex-none"
            title="管理账号备注、自动发货与代理设置"
          >
            <Edit2 className="h-[14px] w-[14px]" />
            账号设置
          </button>
          <button
            type="button"
            onClick={/* 用户点击在线聊天时把当前账号标识交给应用壳打开对应会话。 */ () => onOpenChat?.(account.id)}
            disabled={!account.enabled}
            className="ios-btn-secondary flex h-10 flex-1 items-center justify-center gap-1.5 px-4 text-[14px] sm:flex-none"
            aria-label="在线聊天"
            title={account.enabled ? '切换到该账号的在线聊天' : '账号已停用，请先启用后再进入在线聊天'}
          >
            <MessageCircle className="h-[14px] w-[14px]" />
            查看聊天
          </button>
        </div>
        {/* 图标操作组：统一中性灰，仅 AI 与异常态保留语义色 */}
        <div className="flex w-full items-center justify-between gap-0.5 sm:w-auto sm:justify-end">
          <button onClick={/* 当前回调打开该账号的 AI 设置。 */ () => onAI(account)} className={`${iconBtn} ${account.ai_omni_enabled ? 'bg-accent-100 text-accent-700' : 'hover:text-accent-700'}`} aria-label="AI设置" title="AI设置">
            <Bot className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button onClick={/* 当前回调刷新账号昵称与头像。 */ () => onRefreshProfile(account)} disabled={refreshing} className={iconBtn} aria-label="刷新昵称和头像" title="刷新昵称和头像">
            <RefreshCw className={`h-[18px] w-[18px] ${refreshing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          </button>
          <button onClick={/* 当前回调重新扫码授权。 */ () => onReauthorize(account)} className={`${iconBtn} ${requiresLogin ? 'bg-danger-50 text-danger-600' : ''}`} aria-label="重新扫码授权当前账号" title="重新扫码授权当前账号">
            <QrCode className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button onClick={/* 当前回调打开自动任务设置。 */ () => onTasks(account)} className={iconBtn} aria-label="自动评价与每日擦亮" title="账号自动任务">
            <CalendarClock className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button onClick={/* 当前回调切换账号启用态。 */ () => onToggle(account.id, account.enabled)} className={`${iconBtn} ${account.enabled ? 'text-success-700' : ''}`} aria-label={account.enabled ? '停用账号' : '启用账号'} title={account.enabled ? '停用账号' : '启用账号'}>
            <Power className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button onClick={/* 当前回调打开删除确认框。 */ () => onDelete(account)} disabled={deleting} className={`${iconBtn} hover:bg-danger-50 hover:text-danger-600`} aria-label={deleting ? '删除中…' : `删除账号 ${account.nickname || account.remark || account.id}`} title={deleting ? '删除中…' : `删除账号 ${account.nickname || account.remark || account.id}`}>
            {deleting ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />}
          </button>
        </div>
      </div>
    </div>
  );
});
