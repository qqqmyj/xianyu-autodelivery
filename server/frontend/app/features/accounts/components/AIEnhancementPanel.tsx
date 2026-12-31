import { BarChart3, BookOpen, ChevronDown, ChevronRight, Cpu, Loader2, Plug, Plus, Trash2 } from 'lucide-react';
import React from 'react';
import {
  deleteAIKnowledge, getAIUsage, getAccountModel, listAIReplyAudits, listAIKnowledge, saveAccountModel, saveAIKnowledge,
  type AIReplyAuditRow, type AIKnowledgeRow, type AIUsageRow, type AccountModelOverride,
} from '../api';
import type { AIReplySettings } from '../api';
import { AIPluginCenter } from './AIPluginCenter';

// AIEnhancementPanelProps 描述 AI 增强折叠面板的入参。
export interface AIEnhancementPanelProps {
  accountId: string;
  settings: AIReplySettings;
  onChange: (settings: AIReplySettings) => void;
}

// AIEnhancementPanel 集中展示只读事实工具、预算、账号级模型、结构化知识与用量统计。
export const AIEnhancementPanel: React.FC<AIEnhancementPanelProps> = ({ accountId, settings, onChange }) => {
  const [expanded, setExpanded] = React.useState(false);
  const [section, setSection] = React.useState<'none' | 'model' | 'knowledge' | 'usage' | 'plugins' | 'audit'>('none');
  const [model, setModel] = React.useState<AccountModelOverride | null>(null);
  const [modelDraft, setModelDraft] = React.useState({ model: '', base_url: '', protocol: '', api_key: '' });
  const [knowledge, setKnowledge] = React.useState<AIKnowledgeRow[]>([]);
  const [knowledgeDraft, setKnowledgeDraft] = React.useState({ title: '', content: '' });
  const [usage, setUsage] = React.useState<AIUsageRow[]>([]);
  const [audits, setAudits] = React.useState<AIReplyAuditRow[]>([]);
  const [auditStatus, setAuditStatus] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');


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
  const loadAudits = async (status = auditStatus) => {
    setBusy(true);
    try {
      const result = await listAIReplyAudits(accountId, status, 50);
      setAudits(result.rows || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取 AI 回复审计失败');
    } finally { setBusy(false); }
  };
  const toggleSection = (next: 'model' | 'knowledge' | 'usage' | 'plugins' | 'audit') => {
    setSection(section === next ? 'none' : next);
    setMessage('');
    if (next === 'model') void loadModel();
    if (next === 'knowledge') void loadKnowledge();
    if (next === 'usage') void loadUsage();
    if (next === 'audit') void loadAudits();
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
    `flex min-h-11 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-xs font-semibold transition-colors ${active ? 'bg-brand/12 text-brand' : 'bg-surface-subtle text-muted hover:bg-surface-muted'}`;

  return (
    <div className="ios-card p-4">
      <button type="button" onClick={() => setExpanded(!expanded)} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-extrabold text-ink"><Cpu className="w-4 h-4 shrink-0 text-brand" />AI 增强中心</span>
          <span className="mt-1 block text-[11px] text-muted">只读工具 · 插件 · 预算 · 一店一模型 · 知识库 · 用量</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {expanded && enabledCount > 0 && <span className="tag-pill bg-brand/12 text-brand">{enabledCount} 项启用</span>}
          {expanded ? <ChevronDown className="w-4 h-4 text-muted" /> : <ChevronRight className="w-4 h-4 text-muted" />}
        </span>
      </button>
      {expanded && (
        <div className="mt-3 space-y-2.5 border-t border-line/70 pt-3">
          <div className="flex items-center justify-between gap-3 ios-form-group">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-ink">只读事实工具调用</div>
              <div className="mt-0.5 text-[11px] leading-4 text-muted">实时查询订单阶段、卡密库存与商品价格，不再靠猜</div>
            </div>
            <button type="button" aria-label="切换只读事实工具" role="switch" aria-checked={settings.ai_tools_enabled !== false} className="ios-switch"
              onClick={() => onChange({ ...settings, ai_tools_enabled: settings.ai_tools_enabled === false })}></button>
          </div>
          <div className="flex items-center justify-between gap-3 ios-form-group">
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-ink">流式试问输出</div>
              <div className="mt-0.5 text-[11px] leading-4 text-muted">设置页试问逐字显示，减少等待感</div>
            </div>
            <button type="button" aria-label="切换流式输出" role="switch" aria-checked={settings.ai_stream_enabled === true} className="ios-switch"
              onClick={() => onChange({ ...settings, ai_stream_enabled: settings.ai_stream_enabled !== true })}></button>
          </div>
          <div className="flex items-center justify-between gap-3 ios-form-group">
            <div className="min-w-0">
              <span className="text-[13px] font-bold text-ink">每日调用上限</span>
              <span className="ml-1.5 text-[11px] text-muted">0 为不限</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <input type="number" min="0" max="100000" aria-label="每日 AI 调用上限" value={settings.ai_daily_budget ?? 0}
                onChange={event => onChange({ ...settings, ai_daily_budget: Math.max(0, parseInt(event.target.value, 10) || 0) })}
                className="w-20 ios-input px-3 py-2 text-sm text-right" />
              <span className="text-[11px] text-muted">次</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => toggleSection('plugins')} className={entryClass(section === 'plugins')}><Plug className="w-4 h-4 text-brand" />插件中心</button>
            <button type="button" onClick={() => toggleSection('model')} className={entryClass(section === 'model')}><Cpu className="w-4 h-4 text-brand" />账号级模型</button>
            <button type="button" onClick={() => toggleSection('knowledge')} className={entryClass(section === 'knowledge')}><BookOpen className="w-4 h-4 text-brand" />知识库</button>
            <button type="button" onClick={() => toggleSection('usage')} className={entryClass(section === 'usage')}><BarChart3 className="w-4 h-4 text-brand" />用量</button>
            <button type="button" onClick={() => toggleSection('audit')} className={entryClass(section === 'audit')}><Plug className="w-4 h-4 text-brand" />回复审计</button>
          </div>

          {section === 'plugins' && <AIPluginCenter />}

          {section === 'model' && (
            <div className="space-y-3 ios-form-group">
              <div className="text-[11px] font-bold text-ink">一店一模型（留空沿用全局配置）</div>
              <input value={modelDraft.base_url} onChange={e => setModelDraft({ ...modelDraft, base_url: e.target.value })} placeholder="模型地址，如 https://api.example.com/v1" className="w-full ios-input px-3 py-2 text-sm" />
              <input value={modelDraft.model} onChange={e => setModelDraft({ ...modelDraft, model: e.target.value })} placeholder="模型名称，如 qwen-plus" className="w-full ios-input px-3 py-2 text-sm" />
              <div className="grid grid-cols-2 gap-1.5">
                <select value={modelDraft.protocol || 'openai'} onChange={e => setModelDraft({ ...modelDraft, protocol: e.target.value })} className="ios-input px-3 py-2 text-sm">
                  <option value="openai">OpenAI 兼容</option>
                  <option value="anthropic">Anthropic</option>
                </select>
                <input type="password" value={modelDraft.api_key} onChange={e => setModelDraft({ ...modelDraft, api_key: e.target.value })} placeholder={model?.api_key_configured ? '已单独配置密钥' : '本账号 API Key（可选）'} className="ios-input px-3 py-2 text-sm" />
              </div>
              <div className="flex gap-1.5">
                <button type="button" disabled={busy} onClick={() => void handleSaveModel()} className="flex-1 ios-btn-primary px-3 py-2 text-xs disabled:opacity-50">{busy ? <Loader2 className="w-3 h-3 animate-spin inline" /> : '保存覆盖'}</button>
                <button type="button" disabled={busy} onClick={() => void handleClearModel()} className="ios-btn-secondary px-3 py-2 text-xs disabled:opacity-50">恢复全局</button>
              </div>
            </div>
          )}

          {section === 'knowledge' && (
            <div className="space-y-3 ios-form-group">
              <div className="text-[11px] font-bold text-ink">结构化商品知识（按相关度自动检索）</div>
              {knowledge.map(item => (
                <div key={item.id} className="flex items-start justify-between gap-2 ios-card px-3 py-2">
                  <div className="min-w-0"><div className="text-[11px] font-bold text-ink truncate">{item.title}</div><div className="text-[11px] text-muted line-clamp-2">{item.content}</div></div>
                  <button type="button" onClick={() => void handleDeleteKnowledge(item.id)} className="shrink-0 text-red-500"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <input value={knowledgeDraft.title} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, title: e.target.value })} placeholder="知识标题，如：安装环境要求" className="w-full ios-input px-3 py-2 text-sm" />
              <textarea value={knowledgeDraft.content} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, content: e.target.value })} placeholder="填写准确答案或安装步骤…" className="w-full ios-input px-3 py-2 text-sm h-16 resize-none" />
              <button type="button" disabled={busy || !knowledgeDraft.title.trim() || !knowledgeDraft.content.trim()} onClick={() => void handleAddKnowledge()} className="w-full ios-btn-primary px-4 py-2.5 text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"><Plus className="w-3 h-3" />添加知识</button>
            </div>
          )}

          {section === 'usage' && (
            <div className="space-y-2 ios-form-group text-xs">
              <div className="font-bold text-ink">最近 7 天 AI 用量</div>
              {(settings.ai_daily_budget ?? 0) > 0 && usage.length > 0 && (() => {
                const today = new Date().toLocaleDateString('sv-SE');
                const todayRow = usage.find(row => row.day === today) || usage[0];
                const budget = settings.ai_daily_budget || 0;
                const ratio = todayRow ? todayRow.calls / budget : 0;
                if (ratio < 0.8) return null;
                return (
                  <div className={`rounded-lg px-2.5 py-2 font-semibold ${ratio >= 1 ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-700'}`}>
                    {ratio >= 1 ? `今日已用 ${todayRow?.calls ?? 0}/${budget} 次，已达每日上限，AI 将暂停回复` : `今日已用 ${todayRow?.calls ?? 0}/${budget} 次，接近每日上限`}
                  </div>
                );
              })()}
              {usage.length === 0 ? <div className="text-muted">暂无调用记录</div> : usage.map(row => (
                <div key={row.day} className="flex items-center justify-between text-muted">
                  <span>{row.day}</span>
                  <span>{row.calls} 次 · {row.prompt_tokens + row.completion_tokens} tokens · 失败 {row.failures}</span>
                </div>
              ))}
            </div>
          )}

          {section === 'audit' && (
            <div className="space-y-2 ios-form-group text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-ink">AI 回复审计（最近 50 条）</span>
                <select
                  aria-label="按审计状态筛选"
                  value={auditStatus}
                  onChange={event => { const next = event.target.value; setAuditStatus(next); void loadAudits(next); }}
                  className="ios-input px-2 py-1 text-[11px]"
                >
                  <option value="">全部</option>
                  <option value="sent">已发送</option>
                  <option value="blocked">被拦截</option>
                  <option value="manual">转人工</option>
                  <option value="error">发送失败</option>
                </select>
              </div>
              {busy && audits.length === 0 ? <div className="text-muted">正在读取…</div> : null}
              {!busy && audits.length === 0 ? <div className="text-muted">暂无 AI 回复记录</div> : null}
              {audits.map(row => (
                <div key={row.id} className="rounded-lg border border-line bg-surface-subtle px-2.5 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${row.status === 'sent' ? 'bg-emerald-100 text-emerald-700' : row.status === 'blocked' ? 'bg-amber-100 text-amber-700' : row.status === 'manual' ? 'bg-sky-100 text-sky-700' : 'bg-rose-100 text-rose-700'}`}>
                      {{ sent: '已发送', blocked: '被拦截', manual: '转人工', error: '发送失败' }[row.status] || row.status}
                    </span>
                    <span className="text-[10px] text-ink/50">{new Date(row.created_at * 1000).toLocaleString('zh-CN', { hour12: false })}</span>
                    {row.source && <span className="ml-auto text-[10px] text-ink/50">{row.source}</span>}
                  </div>
                  {row.user_text && <div className="mt-1 break-words text-[11px] text-ink/70">买家：{row.user_text}</div>}
                  {row.reply_text && <div className="mt-0.5 break-words text-[11px] font-semibold text-ink">回复：{row.reply_text}</div>}
                  {row.reason && <div className="mt-0.5 break-words text-[11px] text-amber-700">原因：{row.reason}</div>}
                </div>
              ))}
            </div>
          )}
          {message && <div className="text-[11px] text-brand">{message}</div>}
        </div>
      )}
    </div>
  );
};
