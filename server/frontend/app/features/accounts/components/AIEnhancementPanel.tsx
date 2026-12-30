import { BarChart3, BookOpen, ChevronDown, ChevronRight, Cpu, Loader2, Plus, Trash2 } from 'lucide-react';
import React from 'react';
import {
  deleteAIKnowledge, getAIUsage, getAccountModel, listAIKnowledge, saveAccountModel, saveAIKnowledge,
  type AIKnowledgeRow, type AIUsageRow, type AccountModelOverride,
} from '../api';
import type { AIReplySettings } from '../api';

// AIEnhancementPanelProps 描述 AI 增强折叠面板的入参。
export interface AIEnhancementPanelProps {
  accountId: string;
  settings: AIReplySettings;
  onChange: (settings: AIReplySettings) => void;
}

// AIEnhancementPanel 集中展示只读事实工具、预算、账号级模型、结构化知识与用量统计。
export const AIEnhancementPanel: React.FC<AIEnhancementPanelProps> = ({ accountId, settings, onChange }) => {
  const [expanded, setExpanded] = React.useState(false);
  const [section, setSection] = React.useState<'none' | 'model' | 'knowledge' | 'usage'>('none');
  const [model, setModel] = React.useState<AccountModelOverride | null>(null);
  const [modelDraft, setModelDraft] = React.useState({ model: '', base_url: '', protocol: '', api_key: '' });
  const [knowledge, setKnowledge] = React.useState<AIKnowledgeRow[]>([]);
  const [knowledgeDraft, setKnowledgeDraft] = React.useState({ title: '', content: '' });
  const [usage, setUsage] = React.useState<AIUsageRow[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');

  const switchClass = (on: boolean) =>
    `relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-emerald-500' : 'bg-neutral-300'}`;
  const knobClass = (on: boolean) =>
    `absolute left-1 top-1 h-5 w-5 rounded-full bg-on-accent shadow-sm transition-transform duration-200 ${on ? 'translate-x-5' : 'translate-x-0'}`;

  const loadModel = async () => {
    setBusy(true);
    try {
      const result = await getAccountModel(accountId);
      setModel(result);
      setModelDraft({ model: result.model, base_url: result.base_url, protocol: result.protocol, api_key: '' });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取账号模型失败');
    } finally { setBusy(false); }
  };
  const loadKnowledge = async () => {
    setBusy(true);
    try {
      const result = await listAIKnowledge(accountId);
      setKnowledge(result.rows || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取知识库失败');
    } finally { setBusy(false); }
  };
  const loadUsage = async () => {
    setBusy(true);
    try {
      const result = await getAIUsage(accountId, 7);
      setUsage(result.rows || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取用量失败');
    } finally { setBusy(false); }
  };
  const toggleSection = (next: 'model' | 'knowledge' | 'usage') => {
    setSection(section === next ? 'none' : next);
    setMessage('');
    if (next === 'model') void loadModel();
    if (next === 'knowledge') void loadKnowledge();
    if (next === 'usage') void loadUsage();
  };
  const handleSaveModel = async () => {
    setBusy(true);
    setMessage('');
    try {
      await saveAccountModel({
        cookie_id: accountId,
        model: modelDraft.model,
        base_url: modelDraft.base_url,
        protocol: modelDraft.protocol || 'openai',
        api_key: modelDraft.api_key || undefined,
        clear_key: !modelDraft.api_key && !!model?.api_key_configured,
      });
      setMessage('账号级模型已保存');
      await loadModel();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存账号级模型失败');
    } finally { setBusy(false); }
  };
  const handleClearModel = async () => {
    setBusy(true);
    try {
      await saveAccountModel({ cookie_id: accountId, clear_override: true });
      setMessage('已清除账号级覆盖，恢复使用全局模型');
      await loadModel();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '清除失败');
    } finally { setBusy(false); }
  };
  const handleAddKnowledge = async () => {
    if (!knowledgeDraft.title.trim() || !knowledgeDraft.content.trim()) return;
    setBusy(true);
    try {
      await saveAIKnowledge({ cookie_id: accountId, ...knowledgeDraft });
      setKnowledgeDraft({ title: '', content: '' });
      await loadKnowledge();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存知识失败');
    } finally { setBusy(false); }
  };
  const handleDeleteKnowledge = async (id: number) => {
    setBusy(true);
    try {
      await deleteAIKnowledge(id, accountId);
      await loadKnowledge();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '删除失败');
    } finally { setBusy(false); }
  };

  const enabledCount = (settings.ai_tools_enabled !== false ? 1 : 0) + (settings.ai_stream_enabled === true ? 1 : 0) + ((settings.ai_daily_budget ?? 0) > 0 ? 1 : 0);
  const entryClass = (active: boolean) =>
    `flex min-h-10 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-bold transition-colors ${active ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-line/70 bg-surface-subtle text-ink hover:bg-surface-muted'}`;

  return (
    <div className="ios-card rounded-xl px-3.5 py-3">
      <button type="button" onClick={() => setExpanded(!expanded)} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-extrabold text-ink"><Cpu className="w-4 h-4 shrink-0 text-emerald-600" />AI 增强中心</span>
          <span className="mt-1 block text-[11px] text-muted">只读工具 · 预算 · 一店一模型 · 知识库 · 用量</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {expanded && enabledCount > 0 && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{enabledCount} 项启用</span>}
          {expanded ? <ChevronDown className="w-4 h-4 text-muted" /> : <ChevronRight className="w-4 h-4 text-muted" />}
        </span>
      </button>
      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-line/70 pt-3">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface-subtle px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-ink">只读事实工具调用</div>
              <div className="mt-0.5 text-[11px] leading-4 text-muted">实时查询订单阶段、卡密库存与商品价格，不再靠猜</div>
            </div>
            <button type="button" aria-label="切换只读事实工具" className={switchClass(settings.ai_tools_enabled !== false)}
              onClick={() => onChange({ ...settings, ai_tools_enabled: settings.ai_tools_enabled === false })}>
              <span className={knobClass(settings.ai_tools_enabled !== false)} />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface-subtle px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-ink">流式试问输出</div>
              <div className="mt-0.5 text-[11px] leading-4 text-muted">设置页试问逐字显示，减少等待感</div>
            </div>
            <button type="button" aria-label="切换流式输出" className={switchClass(settings.ai_stream_enabled === true)}
              onClick={() => onChange({ ...settings, ai_stream_enabled: settings.ai_stream_enabled !== true })}>
              <span className={knobClass(settings.ai_stream_enabled === true)} />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface-subtle px-3 py-2">
            <div className="min-w-0">
              <span className="text-[13px] font-bold text-ink">每日调用上限</span>
              <span className="ml-1.5 text-[11px] text-muted">0 为不限</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <input type="number" min="0" max="100000" aria-label="每日 AI 调用上限" value={settings.ai_daily_budget ?? 0}
                onChange={event => onChange({ ...settings, ai_daily_budget: Math.max(0, parseInt(event.target.value, 10) || 0) })}
                className="w-20 ios-input px-2 py-1 text-xs text-right" />
              <span className="text-[11px] text-muted">次</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => toggleSection('model')} className={entryClass(section === 'model')}><Cpu className="w-4 h-4 text-emerald-600" />账号级模型</button>
            <button type="button" onClick={() => toggleSection('knowledge')} className={entryClass(section === 'knowledge')}><BookOpen className="w-4 h-4 text-emerald-600" />知识库</button>
            <button type="button" onClick={() => toggleSection('usage')} className={entryClass(section === 'usage')}><BarChart3 className="w-4 h-4 text-emerald-600" />用量</button>
          </div>

          {section === 'model' && (
            <div className="space-y-2 rounded-lg border border-line/70 bg-surface-subtle p-2.5">
              <div className="text-[11px] font-bold text-ink">一店一模型（留空沿用全局配置）</div>
              <input value={modelDraft.base_url} onChange={e => setModelDraft({ ...modelDraft, base_url: e.target.value })} placeholder="模型地址，如 https://api.example.com/v1" className="w-full ios-input px-2 py-1.5 text-xs" />
              <input value={modelDraft.model} onChange={e => setModelDraft({ ...modelDraft, model: e.target.value })} placeholder="模型名称，如 qwen-plus" className="w-full ios-input px-2 py-1.5 text-xs" />
              <div className="grid grid-cols-2 gap-1.5">
                <select value={modelDraft.protocol || 'openai'} onChange={e => setModelDraft({ ...modelDraft, protocol: e.target.value })} className="ios-input px-2 py-1.5 text-xs">
                  <option value="openai">OpenAI 兼容</option>
                  <option value="anthropic">Anthropic</option>
                </select>
                <input type="password" value={modelDraft.api_key} onChange={e => setModelDraft({ ...modelDraft, api_key: e.target.value })} placeholder={model?.api_key_configured ? '已单独配置密钥' : '本账号 API Key（可选）'} className="ios-input px-2 py-1.5 text-xs" />
              </div>
              <div className="flex gap-1.5">
                <button type="button" disabled={busy} onClick={() => void handleSaveModel()} className="flex-1 ios-btn-primary px-2 py-1.5 text-xs font-bold disabled:opacity-50">{busy ? <Loader2 className="w-3 h-3 animate-spin inline" /> : '保存覆盖'}</button>
                <button type="button" disabled={busy} onClick={() => void handleClearModel()} className="ios-btn-secondary px-2 py-1.5 text-xs font-bold disabled:opacity-50">恢复全局</button>
              </div>
            </div>
          )}

          {section === 'knowledge' && (
            <div className="space-y-2 rounded-lg border border-line/70 bg-surface-subtle p-2.5">
              <div className="text-[11px] font-bold text-ink">结构化商品知识（按相关度自动检索）</div>
              {knowledge.map(item => (
                <div key={item.id} className="flex items-start justify-between gap-2 rounded-md bg-surface px-2 py-1.5">
                  <div className="min-w-0"><div className="text-[11px] font-bold text-ink truncate">{item.title}</div><div className="text-[10px] text-muted line-clamp-2">{item.content}</div></div>
                  <button type="button" onClick={() => void handleDeleteKnowledge(item.id)} className="shrink-0 text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <input value={knowledgeDraft.title} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, title: e.target.value })} placeholder="知识标题，如：安装环境要求" className="w-full ios-input px-2 py-1.5 text-xs" />
              <textarea value={knowledgeDraft.content} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, content: e.target.value })} placeholder="填写准确答案或安装步骤…" className="w-full ios-input px-2 py-1.5 text-xs h-16 resize-none" />
              <button type="button" disabled={busy || !knowledgeDraft.title.trim() || !knowledgeDraft.content.trim()} onClick={() => void handleAddKnowledge()} className="w-full ios-btn-primary px-2 py-1.5 text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"><Plus className="w-3 h-3" />添加知识</button>
            </div>
          )}

          {section === 'usage' && (
            <div className="space-y-1 rounded-lg border border-line/70 bg-surface-subtle p-2.5 text-[11px]">
              <div className="font-bold text-ink">最近 7 天 AI 用量</div>
              {usage.length === 0 ? <div className="text-muted">暂无调用记录</div> : usage.map(row => (
                <div key={row.day} className="flex items-center justify-between text-muted">
                  <span>{row.day}</span>
                  <span>{row.calls} 次 · {row.prompt_tokens + row.completion_tokens} tokens · 失败 {row.failures}</span>
                </div>
              ))}
            </div>
          )}
          {message && <div className="text-[11px] text-emerald-600">{message}</div>}
        </div>
      )}
    </div>
  );
};
