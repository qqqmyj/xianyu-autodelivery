import { Bot, Check, ChevronDown, ChevronRight, KeyRound, Loader2, Save, Sparkles, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { contractClient, runContractRequest } from '../../../../shared/api-contract/client';
import { normalizeSystemSettingsUpdate } from '../../../../shared/api-contract/settings';
import { showToast } from '../../../../shared/browser/toast';
import { getAllAISettings, getAccountDetails, updateAccountAISettings } from '../api';
import type { AIReplySettings } from '../models';

/** AIProviderPreset 描述一家大模型服务商的一键填写参数。 */
interface AIProviderPreset {
  id: string;
  label: string;
  protocol: 'openai' | 'anthropic';
  baseURL: string;
  model: string;
  hint?: string;
}

/** aiProviderPresets 是常见服务商预设；API Key 仍由用户在 App 内自行填写，不写入源码。 */
const aiProviderPresets: AIProviderPreset[] = [
  { id: 'dashscope', label: '通义千问', protocol: 'openai', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai', baseURL: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'zhipu', label: '智谱 GLM', protocol: 'openai', baseURL: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
  { id: 'moonshot', label: 'Kimi', protocol: 'openai', baseURL: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { id: 'volces', label: '豆包 / 火山', protocol: 'openai', baseURL: 'https://ark.cn-beijing.volces.com/api/v3', model: '', hint: '模型名请填火山控制台里的接入点 ID（ep-…）' },
  { id: 'openai', label: 'OpenAI', protocol: 'openai', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic', protocol: 'anthropic', baseURL: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
];

/** AIModelSettingsModalProps 描述大模型接入弹窗需要的回调。 */
export interface AIModelSettingsModalProps {
  /** onClose 关闭弹窗。 */
  onClose: () => void;
  /** onSaved 保存成功后的可选回调，用于刷新页面状态。 */
  onSaved?: () => void;
}

/** errorMessage 把未知异常转换成可展示的中文提示。 */
const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err || '请求失败'));

/** AIModelSettingsModal 让用户填写服务商、模型与 API 密钥，测试连接并一键开启全能 AI。 */
export const AIModelSettingsModal: React.FC<AIModelSettingsModalProps> = ({ onClose, onSaved }) => {
  const [protocol, setProtocol] = useState<'openai' | 'anthropic'>('openai');
  const [baseURL, setBaseURL] = useState('https://dashscope.aliyuncs.com/compatible-mode/v1');
  const [model, setModel] = useState('qwen-plus');
  const [apiKey, setApiKey] = useState('');
  const [keyConfigured, setKeyConfigured] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [enableFullService, setEnableFullService] = useState(true);
  const [fallbackExpanded, setFallbackExpanded] = useState(false);
  const [fallbackProtocol, setFallbackProtocol] = useState<'openai' | 'anthropic'>('openai');
  const [fallbackBaseURL, setFallbackBaseURL] = useState('');
  const [fallbackModel, setFallbackModel] = useState('');
  const [fallbackKey, setFallbackKey] = useState('');
  const [fallbackKeyConfigured, setFallbackKeyConfigured] = useState(false);
  const [fallbackClearKey, setFallbackClearKey] = useState(false);
  const [activePreset, setActivePreset] = useState('dashscope');
  const [models, setModels] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await runContractRequest(signal => contractClient.GET('/api/v1/settings/system', { signal })) as unknown as Record<string, unknown>;
        if (!response || cancelled) return;
        const str = (key: string): string => {
          const value = response[key];
          return typeof value === 'string' ? value : '';
        };
        const savedURL = str('ai_api_url') || str('ai_base_url');
        const savedModel = str('ai_model');
        const savedProtocol = str('ai_api_protocol').toLowerCase();
        if (savedURL) setBaseURL(savedURL);
        if (savedModel) setModel(savedModel);
        if (savedProtocol === 'anthropic') setProtocol('anthropic');
        setKeyConfigured(str('ai_api_key_configured') === 'true');
        setFallbackBaseURL(str('ai_fallback_base_url'));
        setFallbackModel(str('ai_fallback_model'));
        setFallbackProtocol(str('ai_fallback_protocol').toLowerCase() === 'anthropic' ? 'anthropic' : 'openai');
        setFallbackKeyConfigured(str('ai_fallback_api_key_configured') === 'true');
        setVisionEnabled(['true', '1', 'on', 'yes'].includes(str('ai_vision_enabled').toLowerCase()));
        const matched = aiProviderPresets.find(item => item.baseURL === savedURL);
        if (matched) {
          setActivePreset(matched.id);
          setProtocol(matched.protocol);
        } else if (savedURL) {
          setActivePreset('');
        }
      } catch {
        // 读取失败时保留预设默认值，不影响用户手动填写。
      }
    })();
    return () => { cancelled = true; };
  }, []);

  /** applyPreset 应用服务商预设的地址与默认模型，不覆盖已输入的 API Key。 */
  const applyPreset = (preset: AIProviderPreset): void => {
    setActivePreset(preset.id);
    setProtocol(preset.protocol);
    setBaseURL(preset.baseURL);
    if (preset.model) setModel(preset.model);
    setModels([]);
    setFeedback(null);
  };

  /** optionalKey 返回本次请求要临时携带的密钥；留空时由服务端使用已保存的密钥。 */
  const optionalKey = (): string | undefined => {
    const trimmed = apiKey.trim();
    return trimmed ? trimmed : undefined;
  };

  /** handleTest 用当前表单参数发一次最小对话，验证地址、密钥与模型是否可用。 */
  const handleTest = async (): Promise<void> => {
    setTesting(true);
    setFeedback(null);
    try {
      const result = await runContractRequest(
        signal => contractClient.POST('/api/v1/settings/ai-test', {
          body: { base_url: baseURL.trim(), api_key: optionalKey(), model: model.trim() || undefined, protocol },
          signal,
        }),
        { timeoutMs: 60_000 },
      );
      setFeedback({ ok: true, text: `连接成功（${result.latency_ms} ms）· 模型 ${result.model}：${result.reply || '已回复'}` });
      if (optionalKey()) setKeyConfigured(true);
    } catch (err) {
      setFeedback({ ok: false, text: `连接失败：${errorMessage(err)}` });
    } finally {
      setTesting(false);
    }
  };

  /** handleLoadModels 读取当前端点可用模型列表，便于火山等自定义模型名的服务商直接点选。 */
  const handleLoadModels = async (): Promise<void> => {
    setLoadingModels(true);
    setFeedback(null);
    try {
      const result = await runContractRequest(signal => contractClient.POST('/api/v1/settings/ai-models', {
        body: { base_url: baseURL.trim(), api_key: optionalKey(), protocol },
        signal,
      }));
      setModels(result.models || []);
      setFeedback({ ok: true, text: result.models?.length ? `已获取 ${result.models.length} 个模型，点下方模型名即可填入` : '服务端未返回模型列表，请手动填写模型名' });
    } catch (err) {
      setFeedback({ ok: false, text: `获取模型失败：${errorMessage(err)}` });
    } finally {
      setLoadingModels(false);
    }
  };

  /** handleSave 保存全局模型配置，并可选一次性为全部账号开启全能 AI。 */
  const handleSave = async (): Promise<void> => {
    if (!baseURL.trim()) {
      setFeedback({ ok: false, text: '请填写模型服务地址（Base URL）' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await runContractRequest(signal => contractClient.PUT('/api/v1/settings/system', {
        body: normalizeSystemSettingsUpdate({
          values: {
            ai_api_url: baseURL.trim(),
            ai_model: model.trim(),
            ai_api_protocol: protocol,
            ai_vision_enabled: visionEnabled ? 'true' : 'false',
            ai_fallback_base_url: fallbackBaseURL.trim(),
            ai_fallback_model: fallbackModel.trim(),
            ai_fallback_protocol: fallbackProtocol,
          },
          secrets: {
            ai_api_key: clearKey
              ? { action: 'clear' }
              : apiKey.trim()
                ? { action: 'replace', value: apiKey.trim() }
                : { action: 'retain' },
            ai_fallback_api_key: fallbackClearKey
              ? { action: 'clear' }
              : fallbackKey.trim()
                ? { action: 'replace', value: fallbackKey.trim() }
                : { action: 'retain' },
          },
        }),
        signal,
      }));

      let updatedAccounts = 0;
      if (enableFullService) {
        const [accounts, existing] = await Promise.all([getAccountDetails(), getAllAISettings()]);
        for (const account of accounts) {
          const saved: Partial<AIReplySettings> = existing[account.id] || {};
          await updateAccountAISettings(account.id, {
            ...saved,
            ai_enabled: true,
            ai_mode: 'full_service',
            ai_omni_enabled: true,
            ...(saved.ai_temperature === undefined || saved.ai_temperature === 0.7 ? { ai_temperature: 0.3 } : {}),
            ...(saved.chat_context_limit === undefined || saved.chat_context_limit === 16 ? { chat_context_limit: 24 } : {}),
          });
          updatedAccounts++;
        }
      }
      setApiKey('');
      setClearKey(false);
      setKeyConfigured(true);
      setFallbackKey('');
      setFallbackClearKey(false);
      if (fallbackKey.trim() || fallbackClearKey) setFallbackKeyConfigured(!fallbackClearKey);
      // 保存成功后弹窗随即关闭，反馈必须走全局 toast，否则用户看不到任何提示。
      showToast(enableFullService ? `已保存，并为 ${updatedAccounts} 个账号开启全能 AI` : '已保存模型配置', 'success');
      onSaved?.();
      onClose();
    } catch (err) {
      setFeedback({ ok: false, text: `保存失败：${errorMessage(err)}` });
      showToast(`保存失败：${errorMessage(err)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const selectedPreset = aiProviderPresets.find(item => item.id === activePreset);

  return createPortal(
    <div className="modal-overlay-centered">
      <div className="modal-container" style={{ maxWidth: '600px' }}>
        <div className="modal-header flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-ink flex items-center gap-2"><Bot className="w-5 h-5 shrink-0 text-muted" />AI 大模型接入</h3>
            <p className="text-[11px] text-muted mt-0.5">填入服务商 API Key，让 AI 自由对话回答买家问题</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-muted hover:bg-surface-subtle flex-shrink-0" aria-label="关闭大模型设置"><X className="w-4 h-4" /></button>
        </div>

        <div className="modal-body space-y-3">
          <section className="ios-card p-3 space-y-2.5">
            <div>
              <div className="mb-1.5 text-[11px] font-bold tracking-wide text-muted">服务商一键预设</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {aiProviderPresets.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`min-h-[34px] rounded-xl border px-2 text-xs font-bold transition-colors ${activePreset === preset.id ? 'bg-emerald-500 text-white border-emerald-500' : 'border-line bg-surface-subtle text-muted hover:text-ink'}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {selectedPreset?.hint && <p className="mt-1.5 text-[11px] text-muted">{selectedPreset.hint}</p>}
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-bold tracking-wide text-muted">模型协议</div>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-line/70 bg-surface-subtle p-1" role="group" aria-label="模型协议">
                {(['openai', 'anthropic'] as const).map(item => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={protocol === item}
                    onClick={() => { setProtocol(item); setActivePreset(''); setModels([]); }}
                    className={`min-h-8 rounded-lg text-xs font-bold ${protocol === item ? 'bg-emerald-500 text-white' : 'text-muted'}`}
                  >
                    {item === 'openai' ? 'OpenAI 兼容' : 'Anthropic'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="ai-base-url" className="block text-[11px] font-bold text-muted mb-1">模型服务地址（Base URL）</label>
                <input
                  id="ai-base-url"
                  value={baseURL}
                  onChange={event => { setBaseURL(event.target.value); setActivePreset(''); }}
                  placeholder="https://…/v1"
                  className="w-full ios-input px-3 py-2 rounded-xl text-sm text-ink"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="ai-model-name" className="block text-[11px] font-bold text-muted mb-1">模型名称</label>
                <input
                  id="ai-model-name"
                  value={model}
                  onChange={event => setModel(event.target.value)}
                  placeholder="例如 qwen-plus"
                  className="w-full ios-input px-3 py-2 rounded-xl text-sm text-ink"
                />
              </div>
            </div>

            {models.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {models.slice(0, 30).map(item => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setModel(item)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${model === item ? 'border-brand bg-brand text-on-contrast' : 'border-line bg-surface-subtle text-muted'}`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="ios-card p-3 space-y-2.5">
            <div>
              <label htmlFor="ai-api-key" className="block text-[11px] font-bold text-muted mb-1 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" />API 密钥（只保存在本机数据库，已加密）</label>
              <input
                id="ai-api-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={event => { setApiKey(event.target.value); setClearKey(false); }}
                placeholder={keyConfigured ? '已配置，留空表示保持不变' : '粘贴服务商控制台生成的 API Key'}
                className="w-full ios-input px-3 py-2 rounded-xl text-sm text-ink"
              />
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>{clearKey ? '保存后将清除已保存密钥' : keyConfigured ? '当前状态：已配置密钥' : '当前状态：未配置密钥，AI 暂不会回复'}</span>
                {keyConfigured && !clearKey && (
                  <button type="button" onClick={() => { setClearKey(true); setApiKey(''); }} className="font-bold text-ink underline">清除密钥</button>
                )}
              </div>
            </div>

            <div className="divide-y divide-line/60 rounded-xl bg-surface-subtle px-3">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-bold text-ink">识别买家发送的图片</div>
                  <div className="text-[11px] text-muted">需要服务商支持视觉模型，不支持时会自动降级为文字回复</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={visionEnabled}
                  aria-label="识别买家发送的图片"
                  onClick={() => setVisionEnabled(current => !current)}
                  className={`w-11 h-6 rounded-full relative flex-shrink-0 ${visionEnabled ? 'bg-emerald-500' : 'bg-neutral-300'}`}
                >
                  <span className={`absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-on-accent shadow transition-transform ${visionEnabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-bold text-ink flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 shrink-0 text-muted" />保存后全部账号开启「全能 AI」</div>
                  <div className="text-[11px] text-muted">任何问题都优先直连你的大模型，不限商品与店铺；准确优先、关键词与默认回复不拦截</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableFullService}
                  aria-label="保存后全部账号开启全能 AI"
                  onClick={() => setEnableFullService(current => !current)}
                  className={`w-11 h-6 rounded-full relative flex-shrink-0 ${enableFullService ? 'bg-emerald-500' : 'bg-neutral-300'}`}
                >
                  <span className={`absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-on-accent shadow transition-transform ${enableFullService ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-line/70 bg-surface-subtle px-3 py-2">
              <button type="button" onClick={() => setFallbackExpanded(current => !current)} className="flex w-full items-center justify-between gap-2 text-left">
                <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />备用模型（自动故障转移）
                  <span className="text-[11px] font-normal text-muted">{fallbackKeyConfigured ? '已启用' : '未启用'}</span>
                </span>
                {fallbackExpanded ? <ChevronDown className="w-4 h-4 text-muted" /> : <ChevronRight className="w-4 h-4 text-muted" />}
              </button>
              <p className="mt-1 text-[11px] leading-4 text-muted">主模型限流、超时或 5xx 时自动切换到备用模型；配置错误（401/403/400）不会切换。</p>
              {fallbackExpanded && (
                <div className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5">
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1" role="group" aria-label="备用模型协议">
                    {(['openai', 'anthropic'] as const).map(item => (
                      <button key={item} type="button" onClick={() => setFallbackProtocol(item)}
                        className={`min-h-8 rounded-md text-[11px] font-bold ${fallbackProtocol === item ? 'bg-emerald-500 text-white' : 'text-muted'}`}>
                        {item === 'openai' ? 'OpenAI 兼容' : 'Anthropic'}
                      </button>
                    ))}
                  </div>
                  <input value={fallbackBaseURL} onChange={event => setFallbackBaseURL(event.target.value)}
                    placeholder="备用模型地址（留空用默认地址）" className="w-full ios-input px-2.5 py-1.5 text-xs" />
                  <input value={fallbackModel} onChange={event => setFallbackModel(event.target.value)}
                    placeholder="备用模型名称（留空用默认模型）" className="w-full ios-input px-2.5 py-1.5 text-xs" />
                  <input type="password" autoComplete="off" value={fallbackKey}
                    onChange={event => { setFallbackKey(event.target.value); setFallbackClearKey(false); }}
                    placeholder={fallbackKeyConfigured ? '已配置备用密钥，留空保持不变' : '备用模型 API Key（填写后启用故障转移）'}
                    className="w-full ios-input px-2.5 py-1.5 text-xs" />
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>{fallbackClearKey ? '保存后将清除备用密钥' : fallbackKeyConfigured ? '备用端点已启用' : '未配置备用密钥，暂不启用'}</span>
                    {fallbackKeyConfigured && !fallbackClearKey && (
                      <button type="button" onClick={() => { setFallbackClearKey(true); setFallbackKey(''); }} className="font-bold text-ink underline">清除备用密钥</button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {feedback && (
              <div className={`rounded-xl border px-3 py-2 text-[11px] leading-5 ${feedback.ok ? 'border-line bg-surface-subtle text-ink' : 'border-red-500/40 bg-surface-subtle text-red-500 font-bold'}`}>
                {feedback.ok && <Check className="w-3.5 h-3.5 inline mr-1" />}{feedback.text}
              </div>
            )}
          </section>
        </div>

        <div className="modal-footer flex gap-2">
          <button type="button" onClick={() => void handleLoadModels()} disabled={loadingModels || testing || saving} className="flex-1 px-2 py-2.5 rounded-xl text-xs font-bold ios-btn-secondary disabled:opacity-50">
            {loadingModels ? <Loader2 className="w-4 h-4 animate-spin inline mr-1" /> : null}获取模型
          </button>
          <button type="button" onClick={() => void handleTest()} disabled={testing || loadingModels || saving} className="flex-1 px-2 py-2.5 rounded-xl text-xs font-bold ios-btn-secondary disabled:opacity-50">
            {testing ? <Loader2 className="w-4 h-4 animate-spin inline mr-1" /> : null}测试连接
          </button>
          <button type="button" onClick={() => void handleSave()} disabled={saving || testing || loadingModels} className="flex-[1.3] ios-btn-primary px-2 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{saving ? '保存中' : '保存并启用'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default AIModelSettingsModal;
