import { Bot, Loader2, Save, Send, Settings, Sparkles, X } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { previewAIReply, previewAIReplyStream } from '../api';
import type { AccountDetail, AIReplySettings } from '../api';
import { CUSTOM_PERSONA_TEMPLATE, PERSONA_OPTIONS, PREVIEW_QUESTIONS, SHOP_KNOWLEDGE_TEMPLATE } from '../personas';
import { AIEnhancementPanel } from './AIEnhancementPanel';
import { LearnKnowledgeModal } from './LearnKnowledgeModal';
import { showToast } from '../../../../shared/browser/toast';
import { hasPaidFeature,openLicenseDialog,PAID_FEATURES,useLicense } from '../../../../shared/browser/licenseStatus';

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

// AccountAISettingsModal 渲染角色卡、店铺知识库与 AI 回复策略编辑界面。
export const AccountAISettingsModal: React.FC<AccountAISettingsModalProps> = ({ account, settings, saving, onChange, onClose, onSave, onOpenAIModel }) => {
  // license 保存本机授权状态；AI 功能在免费版默认关闭且不可开启。
  const license = useLicense();
  const aiAllowed = hasPaidFeature(license, PAID_FEATURES.ai);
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
  // omniEnabled 表示当前账号是否处于全能 AI 模式；历史 full_service 账号已并入全能 AI。
  const omniEnabled = settings.ai_omni_enabled === true || settings.ai_mode === 'full_service';
  // handleModeChange 只保留「仅砍价 / 全能 AI」两种模式：全能 AI 默认采用低灵活度与更长上下文以提高准确度。
  const handleModeChange = (mode: 'bargain_only' | 'omni') => {
    if (mode === 'omni') {
      updateSettings({
        ai_enabled: true,
        ai_mode: 'full_service',
        ai_omni_enabled: true,
        ...(settings.ai_temperature === undefined || settings.ai_temperature === 0.7 ? { ai_temperature: 0.3 } : {}),
        ...(settings.chat_context_limit === undefined || settings.chat_context_limit === 16 ? { chat_context_limit: 24 } : {}),
      });
      return;
    }
    updateSettings({ ai_mode: mode, ai_omni_enabled: false });
  };
  // handleTemperatureChange 更新回答灵活度。
  const handleTemperatureChange = (event: React.ChangeEvent<HTMLInputElement>) => updateSettings({ ai_temperature: parseFloat(event.target.value) || 0.7 });
  // handleContextLimitChange 更新送入模型的聊天上下文条数。
  const handleContextLimitChange = (event: React.ChangeEvent<HTMLInputElement>) => updateSettings({ chat_context_limit: parseInt(event.target.value, 10) || 16 });
  // learnOpen 控制「从聊天记录学习」弹窗显示。
  const [learnOpen, setLearnOpen] = React.useState(false);
  // applyLearnedKnowledge 把确认后的问答追加到店铺知识草稿，超出字数上限的部分省略并提示。
  const applyLearnedKnowledge = (items: { question: string; answer: string }[]) => {
    let next = (settings.shop_knowledge || '').trimEnd();
    let added = 0;
    let skipped = 0;
    for (const item of items) {
      const block = `问：${item.question}\n答：${item.answer}`;
      const candidate = next ? `${next}\n\n${block}` : block;
      if ([...candidate].length > 12000) { skipped++; continue; }
      next = candidate;
      added++;
    }
    if (added > 0) updateSettings({ shop_knowledge: next });
    setLearnOpen(false);
    if (skipped > 0) showToast(`已加入 ${added} 条，另有 ${skipped} 条超出 12000 字上限未加入`, 'error');
    else if (added > 0) showToast(`已加入 ${added} 条到知识库草稿，点击「保存」后生效`, 'success');
  };
  // previewQuestion 保存 AI 试问输入框内容。
  const [previewQuestion, setPreviewQuestion] = React.useState('');
  // previewAnswer 保存最近一次 AI 试问结果。
  const [previewAnswer, setPreviewAnswer] = React.useState('');
  // previewLoading 表示 AI 试问请求是否进行中。
  const [previewLoading, setPreviewLoading] = React.useState(false);
  // previewError 保存 AI 试问失败原因。
  const [previewError, setPreviewError] = React.useState('');
  // personaId 是当前选中的角色卡标识。
  const personaId = settings.persona_id || 'warm_seller';
  // switchClass 统一所有 AI 开关为醒目绿色，与全局勾选样式保持一致。
  const switchClass = (on: boolean, disabled = false) =>
    `relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-emerald-500' : 'bg-neutral-300'} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`;
  // knobClass 统一开关滑块位置。
  const knobClass = (on: boolean) =>
    `absolute left-1 top-1 h-5 w-5 rounded-full bg-on-accent shadow-sm transition-transform duration-200 ${on ? 'translate-x-5' : 'translate-x-0'}`;
  // runPreview 向后端请求一次不发给买家的 AI 回复预览。
  const runPreview = async (question: string) => {
    // text 是本次试问的问题文本。
    const text = question.trim();
    if (!text || previewLoading || saving) return;
    setPreviewQuestion(text);
    setPreviewAnswer('');
    setPreviewError('');
    setPreviewLoading(true);
    try {
      // 启用流式输出时逐字回显试问结果，否则保持一次性返回。
      const reply = settings.ai_stream_enabled
        ? await previewAIReplyStream(account.id, text, delta => setPreviewAnswer(prev => prev + delta))
        : await previewAIReply(account.id, text);
      setPreviewAnswer(reply);
    } catch (/* error 保存试问失败原因。 */ error) {
      setPreviewError(error instanceof Error ? error.message : '试问失败，请稍后再试');
    } finally {
      setPreviewLoading(false);
    }
  };

  return createPortal(
    <div className="modal-overlay-centered">
      <div className="modal-container" style={{ maxWidth: '600px' }}>
        <div className="modal-header flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600"><Bot className="w-4 h-4" /></span>
              AI助手设置
            </h3>
            <p className="mt-1 truncate text-xs text-muted">{account.nickname || account.remark || account.id}</p>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-subtle hover:text-ink" aria-label="关闭 AI 设置"><X className="w-5 h-5" /></button>
        </div>

        <div className="modal-body space-y-3 pb-6">
          {!aiAllowed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
              <div className="font-extrabold">免费版已默认关闭 AI 助手（收费功能）</div>
              <p className="mt-0.5">AI 智能回复、全能 AI 与从聊天记录学习属于 Pro / Max 商业版；关键词自动回复与默认回复可免费正常使用。</p>
              <button type="button" onClick={openLicenseDialog} className="mt-1.5 font-bold text-amber-800 underline">查看授权与套餐 →</button>
            </div>
          )}
          <div className="ios-card flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold text-ink"><Bot className="w-4 h-4 shrink-0 text-emerald-500" />启用 AI 自动回复</div>
              <div className="mt-0.5 text-xs text-muted">直连你配置的大模型自由回复买家消息</div>
            </div>
            <button type="button" disabled={!aiAllowed} onClick={aiAllowed ? handleEnabledChange : undefined} className={switchClass(settings.ai_enabled, !aiAllowed)} aria-label="切换 AI 自动回复">
              <span className={knobClass(settings.ai_enabled)} />
            </button>
          </div>

          {onOpenAIModel && (
            <button type="button" onClick={onOpenAIModel} className="ios-card flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left">
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink">大模型接入与 API Key</span>
                <span className="block text-xs text-ink/70 mt-0.5">选择服务商、填写密钥并测试连接，开启全能 AI</span>
              </span>
              <Settings className="w-4 h-4 shrink-0 text-muted" />
            </button>
          )}

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2 text-xs font-bold text-muted">工作模式</div>
            <div className="grid grid-cols-2 rounded-lg bg-surface-muted p-0.5" role="group" aria-label="AI 工作模式">
              <button type="button" onClick={() => handleModeChange('bargain_only')} className={`min-h-9 rounded-md px-1.5 py-1.5 text-xs font-bold transition-colors ${!omniEnabled ? 'bg-emerald-500 text-white' : 'text-muted hover:text-ink'}`}>仅砍价</button>
              <button type="button" onClick={() => handleModeChange('omni')} className={`min-h-9 rounded-md px-1.5 py-1.5 text-xs font-bold transition-colors ${omniEnabled ? 'bg-emerald-500 text-white' : 'text-muted hover:text-ink'}`}>全能 AI</button>
            </div>
            <p className="mt-2 text-xs leading-4 text-ink/75">{omniEnabled ? '任何问题都优先直连你的大模型，不限商品与店铺，AI 优先于关键词与默认回复；准确优先、不编造，默认低灵活度与 24 条上下文。' : '仅在识别到砍价意图时调用 AI，其他消息继续使用默认回复。'}</p>
          </div>

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">AI 角色卡</span>
              <span className="text-[11px] text-muted">全能 AI 下同样生效，只影响语气</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {PERSONA_OPTIONS.map(option => {
                // selected 表示当前卡片是否为已选角色。
                const selected = personaId === option.id;
                return (
                  <button key={option.id} type="button" onClick={() => updateSettings({ persona_id: option.id })}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${selected ? 'border-emerald-500 bg-emerald-50 text-ink' : 'border-line bg-surface text-ink hover:border-emerald-300 hover:bg-emerald-50/40'}`}>
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-extrabold ${selected ? 'bg-emerald-500 text-white' : 'bg-emerald-50 text-emerald-700'}`}>{option.badge}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-ink">{option.name}</span>
                      <span className="block truncate text-[11px] text-ink/65">{option.tagline}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {personaId === 'custom' && (
              <div className="mt-2.5">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-ink">自定义角色设定</span>
                  <button type="button" onClick={() => updateSettings({ persona_custom: CUSTOM_PERSONA_TEMPLATE })} className="text-[11px] font-bold text-emerald-600 hover:underline">填入模板</button>
                </div>
                <textarea value={settings.persona_custom || ''} onChange={event => updateSettings({ persona_custom: event.target.value })} placeholder="写清身份、语气、口头禅、禁用话术和回复示例…" className="w-full ios-input px-2.5 py-2 text-xs h-28 resize-none" />
              </div>
            )}
          </div>

          <div className="ios-card px-3.5 py-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">店铺知识与常见问答</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setLearnOpen(true)} className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100"><Sparkles className="h-3 w-3" />从聊天记录学习</button>
                <button type="button" onClick={() => updateSettings({ shop_knowledge: SHOP_KNOWLEDGE_TEMPLATE })} className="text-[11px] font-bold text-emerald-600 hover:underline">填入示例</button>
              </div>
            </div>
            <textarea value={settings.shop_knowledge || ''} onChange={event => updateSettings({ shop_knowledge: event.target.value })} placeholder={'每行写一条发货/安装/售后说明，常见问答按下面格式写：\nQ: 怎么发货？\nA: 付款后自动发网盘链接和安装教程'} className="w-full ios-input px-2.5 py-2 text-xs h-28 resize-none" />
            <p className="mt-1.5 text-[11px] leading-4 text-muted">可选的背景参考，不限制模型自由发挥；当前日期时间会自动注入，让回答不受店铺介绍束缚。</p>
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
                <input type="number" value={settings.max_discount_amount ?? 100} onChange={handleDiscountAmountChange} className="w-full ios-input px-2.5 py-2 text-sm" min="0" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">最大砍价轮次</label>
                <input type="number" value={settings.max_bargain_rounds} onChange={handleBargainRoundsChange} className="w-full ios-input px-2.5 py-2 text-sm" min="1" max="10" />
              </div>
            </div>
          </div>

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2 text-xs font-bold text-muted">回答风格与记忆</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 flex items-center justify-between text-[11px] font-semibold text-muted"><span>回答灵活度</span><span className="text-ink">{(settings.ai_temperature ?? 0.7).toFixed(1)}</span></label>
                <input type="range" min="0.1" max="1.2" step="0.1" value={settings.ai_temperature ?? 0.7} onChange={handleTemperatureChange} className="w-full accent-emerald-600" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">参考最近聊天条数</label>
                <input type="number" min="4" max="30" value={settings.chat_context_limit ?? 16} onChange={handleContextLimitChange} className="w-full ios-input px-2.5 py-1.5 text-sm" />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-ink">{omniEnabled ? '全局补充要求（可选）' : '自定义提示词（可选）'}</label>
            <textarea value={settings.custom_prompts} onChange={handlePromptChange} placeholder={omniEnabled ? '例如：回答简洁一些；涉及交易时提醒以店铺页面为准。' : '例如：回复时保持礼貌专业，使用简洁的语言。'} className="w-full ios-input px-3 py-2.5 text-sm h-20 resize-none" />
          </div>

          <div className="ios-card px-3.5 py-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold text-ink"><Sparkles className="w-4 h-4 text-emerald-600" />AI 试问（不会发给买家）</div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {PREVIEW_QUESTIONS.map(question => (
                <button key={question} type="button" onClick={() => void runPreview(question)} disabled={previewLoading || saving}
                  className="rounded-full border border-line/70 bg-surface-subtle px-2.5 py-1 text-[11px] font-semibold text-muted transition-colors hover:text-ink disabled:opacity-50">{question}</button>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={previewQuestion} onChange={event => setPreviewQuestion(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void runPreview(previewQuestion); }}
                placeholder="输入买家可能问的话，先看 AI 怎么回…" className="min-w-0 flex-1 ios-input px-2.5 py-2 text-xs" />
              <button type="button" onClick={() => void runPreview(previewQuestion)} disabled={previewLoading || saving || !previewQuestion.trim()}
                className="ios-btn-primary shrink-0 px-3 py-2 text-xs font-bold flex items-center gap-1 disabled:opacity-50">
                {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}试一下
              </button>
            </div>
            {previewError && <p className="mt-2 text-[11px] text-red-600">{previewError}</p>}
            {previewAnswer && (
              <div className="mt-2 rounded-lg border border-line/70 bg-surface-subtle px-3 py-2 text-xs leading-5 text-ink">
                <span className="mr-1 font-bold text-emerald-600">AI 预览：</span>{previewAnswer}
              </div>
            )}
          </div>

          <AIEnhancementPanel accountId={account.id} settings={settings} onChange={onChange} />

          <div className="ios-card bg-surface-subtle px-3.5 py-2.5 text-xs leading-5 text-muted">
            <span className="font-bold text-ink">AI 工作方式：</span>{omniEnabled ? '全能 AI：买家任意问题与聊天上下文优先直连你的大模型，不限商品与店铺；准确优先、不编造，关键词与默认回复不拦截；仅开启自动改价时校验结构化报价。' : '仅砍价：仅在识别到砍价意图时调用大模型，其他消息使用关键词/默认回复 · 砍价受你设定的折扣上限保护'}
          </div>
        </div>

        <div className="modal-footer flex gap-2.5">
          <button onClick={onClose} className="ios-btn-secondary flex-1 px-4 py-2.5 text-sm font-bold" disabled={saving}>取消</button>
          <button onClick={() => void onSave()} className="ios-btn-primary flex-1 px-4 py-2.5 text-sm font-bold flex items-center justify-center gap-1.5" disabled={!aiAllowed || saving}>{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{saving ? '保存中...' : '保存'}</button>
        </div>
      </div>
      {learnOpen && (
        <LearnKnowledgeModal
          accountId={account.id}
          accountName={account.nickname || account.remark || account.id}
          existingKnowledge={settings.shop_knowledge || ''}
          onApply={applyLearnedKnowledge}
          onClose={() => setLearnOpen(false)}
        />
      )}
    </div>,
    document.body,
  );
};
