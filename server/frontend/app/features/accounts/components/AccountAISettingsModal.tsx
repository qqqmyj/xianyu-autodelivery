import { Bot,Loader2,Save,Settings,X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import type { AccountDetail,AIReplySettings } from '../api';

// AccountAISettingsModalProps 描述账号 AI 设置弹窗需要的状态和回调。
export interface AccountAISettingsModalProps {
  // account 是当前正在编辑 AI 设置的账号。
  account: AccountDetail;
  // settings 是账号 AI 设置编辑草稿。
  settings: AIReplySettings;
  // saving 表示 AI 设置保存请求是否正在执行。
  saving: boolean;
  // onChange 更新 AI 设置草稿。
  onChange: (settings: AIReplySettings) => void;
  // onClose 关闭 AI 设置弹窗。
  onClose: () => void;
  // onSave 保存 AI 设置并刷新账号列表。
  onSave: () => void | Promise<void>;
  // onOpenAIModel 打开大模型与 API Key 接入面板；由账号页提供。
  onOpenAIModel?: () => void;
}

// AccountAISettingsModal 渲染账号 AI 自动回复策略编辑界面。
export const AccountAISettingsModal: React.FC<AccountAISettingsModalProps> = ({ account, settings, saving, onChange, onClose, onSave, onOpenAIModel }) => {
  // updateSettings 使用最新草稿合并单个 AI 字段变化。
  const updateSettings = (patch: Partial<AIReplySettings>) => onChange({ ...settings, ...patch });
  // handleEnabledChange 切换 AI 自动回复开关。
  const handleEnabledChange = () => updateSettings(settings.ai_enabled ? { ai_enabled: false, auto_adjust_price_enabled: false } : { ai_enabled: true });
  // handleAutoAdjustChange 切换真实订单自动改价开关，AI 议价关闭时不允许单独开启。
  const handleAutoAdjustChange = () => {
    if (!settings.ai_enabled) return;
    updateSettings({ auto_adjust_price_enabled: !settings.auto_adjust_price_enabled });
  };
  // handleOrderContextChange 切换“向 AI 提供买家订单阶段”开关，AI 回复关闭时不允许操作。
  const handleOrderContextChange = () => {
    if (!settings.ai_enabled) return;
    updateSettings({ order_context_enabled: !settings.order_context_enabled });
  };
  // handleDiscountPercentChange 更新最大折扣比例。
  const handleDiscountPercentChange = (event: React.ChangeEvent<HTMLInputElement>) => updateSettings({ max_discount_percent: parseInt(event.target.value, 10) || 0 });
  // handleDiscountAmountChange 更新最大折扣金额。
  const handleDiscountAmountChange = (event: React.ChangeEvent<HTMLInputElement>) => updateSettings({ max_discount_amount: parseInt(event.target.value, 10) || 0 });
  // handleBargainRoundsChange 更新最大砍价轮次。
  const handleBargainRoundsChange = (event: React.ChangeEvent<HTMLInputElement>) => updateSettings({ max_bargain_rounds: parseInt(event.target.value, 10) || 1 });
  // handlePromptChange 更新自定义 AI 提示词。
  const handlePromptChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => updateSettings({ custom_prompts: event.target.value });
  // handleModeChange 更新账号 AI 工作模式。
  const handleModeChange = (mode: AIReplySettings['ai_mode']) => updateSettings({ ai_mode: mode });
  // switchClass 统一所有 AI 开关的轨道配色，避免深色主题出现杂乱色块。
  const switchClass = (on: boolean, disabled = false) =>
    `relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-accent-600' : 'bg-neutral-300'} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`;
  // knobClass 统一开关滑块位置。
  const knobClass = (on: boolean) =>
    `absolute left-1 top-1 h-5 w-5 rounded-full bg-on-accent shadow-sm transition-transform duration-200 ${on ? 'translate-x-5' : 'translate-x-0'}`;

  return createPortal(
    <div className="modal-overlay-centered">
      <div className="modal-container" style={{ maxWidth: '560px' }}>
        <div className="modal-header flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-100 text-accent-600"><Bot className="w-4 h-4" /></span>
              AI助手设置
            </h3>
            <p className="mt-1 truncate text-xs text-muted">{account.nickname || account.remark || account.id}</p>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-subtle hover:text-ink" aria-label="关闭 AI 设置"><X className="w-5 h-5" /></button>
        </div>

        <div className="modal-body space-y-3">
          <div className="ios-card flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold text-ink"><Bot className="w-4 h-4 shrink-0 text-accent-500" />启用 AI 自动回复</div>
              <div className="mt-0.5 text-xs text-muted">按下方模式处理买家消息</div>
            </div>
            <button type="button" onClick={handleEnabledChange} className={switchClass(settings.ai_enabled)} aria-label="切换 AI 自动回复">
              <span className={knobClass(settings.ai_enabled)} />
            </button>
          </div>

          {onOpenAIModel && (
            <button type="button" onClick={onOpenAIModel} className="ios-card flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left">
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">大模型接入与 API Key</span>
                <span className="block text-xs text-muted mt-0.5">选择服务商、填写密钥并测试连接，开启自由对话客服</span>
              </span>
              <Settings className="w-4 h-4 shrink-0 text-muted" />
            </button>
          )}

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2 text-xs font-bold text-muted">工作模式</div>
            <div className="grid grid-cols-2 rounded-lg bg-surface-muted p-0.5" role="group" aria-label="AI 工作模式">
              <button type="button" onClick={/* 当前回调切换到仅砍价模式。 */ () => handleModeChange('bargain_only')} className={`min-h-9 rounded-md px-2 py-1.5 text-sm font-bold transition-colors ${settings.ai_mode === 'bargain_only' ? 'bg-contrast text-on-contrast' : 'text-muted hover:text-ink'}`}>仅砍价</button>
              <button type="button" onClick={/* 当前回调切换到全场景客服模式。 */ () => handleModeChange('full_service')} className={`min-h-9 rounded-md px-2 py-1.5 text-sm font-bold transition-colors ${settings.ai_mode === 'full_service' ? 'bg-contrast text-on-contrast' : 'text-muted hover:text-ink'}`}>全场景客服</button>
            </div>
            <p className="mt-2 text-xs leading-4 text-muted">{settings.ai_mode === 'full_service' ? '未命中关键词时，AI 会处理商品咨询、发货、售后和砍价消息。' : '仅在识别到砍价意图时调用 AI，其他消息继续使用默认回复。'}</p>
          </div>

          <div className="ios-card divide-y divide-line/70">
            <div className="flex items-start justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-ink">自动执行 AI 报价改价</div>
                <div className="mt-0.5 text-xs leading-4 text-muted">AI 明确报价后，买家 30 分钟内拍下对应商品时自动改价；与固定规则改价互斥。</div>
              </div>
              <button type="button" onClick={handleAutoAdjustChange} disabled={!settings.ai_enabled} className={switchClass(settings.auto_adjust_price_enabled, !settings.ai_enabled)} aria-label="切换 AI 自动改价">
                <span className={knobClass(settings.auto_adjust_price_enabled)} />
              </button>
            </div>
            <div className="flex items-start justify-between gap-3 px-3.5 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-ink">向 AI 提供买家订单阶段</div>
                <div className="mt-0.5 text-xs leading-4 text-muted">让 AI 知道买家是未下单、已拍下未付款、已付款、已发货还是已完成；只读本地订单，不含订单号、金额和收货信息。</div>
              </div>
              <button type="button" onClick={handleOrderContextChange} disabled={!settings.ai_enabled} className={switchClass(settings.order_context_enabled, !settings.ai_enabled)} aria-label="切换向 AI 提供买家订单阶段">
                <span className={knobClass(settings.order_context_enabled)} />
              </button>
            </div>
          </div>

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2.5 text-xs font-bold text-muted">砍价策略</div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">最大折扣比例 (%)</label>
                <input type="number" value={settings.max_discount_percent} onChange={handleDiscountPercentChange} className="w-full ios-input px-2.5 py-2 text-sm" min="0" max="100" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">最大折扣金额 (元)</label>
                <input type="number" value={settings.max_discount_amount} onChange={handleDiscountAmountChange} className="w-full ios-input px-2.5 py-2 text-sm" min="0" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">最大砍价轮次</label>
                <input type="number" value={settings.max_bargain_rounds} onChange={handleBargainRoundsChange} className="w-full ios-input px-2.5 py-2 text-sm" min="1" max="10" />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-ink">{settings.ai_mode === 'full_service' ? '店铺客服规则（可选）' : '自定义提示词（可选）'}</label>
            <textarea value={settings.custom_prompts} onChange={handlePromptChange} placeholder={settings.ai_mode === 'full_service' ? '例如：现货商品 24 小时内发货；不确定的问题请引导买家联系人工客服。' : '例如：回复时保持礼貌专业，使用简洁的语言。'} className="w-full ios-input px-3 py-2.5 text-sm h-24 resize-none" />
          </div>

          <div className="ios-card bg-surface-subtle px-3.5 py-2.5 text-xs leading-5 text-muted">
            <span className="font-bold text-ink">AI 工作方式：</span>关键词回复优先 · 全场景结合商品与店铺规则 · 砍价受折扣和轮次限制 · 仅开启自动改价后报价才用于改价
          </div>
        </div>

        <div className="modal-footer flex gap-2.5">
          <button onClick={onClose} className="ios-btn-secondary flex-1 px-4 py-2.5 text-sm font-bold" disabled={saving}>取消</button>
          <button onClick={/* 当前回调处理用户交互或异步状态变化。 */ () => void onSave()} className="ios-btn-primary flex-1 px-4 py-2.5 text-sm font-bold flex items-center justify-center gap-1.5" disabled={saving}>{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{saving ? '保存中...' : '保存'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
