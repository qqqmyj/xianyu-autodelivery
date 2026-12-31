import { Loader2, Pencil, Play, Plug, Plus, Trash2 } from 'lucide-react';
import React from 'react';
import {
  deleteAIPlugin, listAIPlugins, saveAIPlugin, testAIPlugin, toggleAIPlugin,
  type AIPluginParam, type AIPluginRow,
} from '../api';

// emptyDraft 是新建自定义插件表单的初始值。
const emptyDraft = {
  name: '', code: '', description: '', icon: '🔌', endpoint: '',
  method: 'GET', paramsText: '', headersText: '{}', resultPath: '', apiKey: '',
};

// parseParamLines 将「参数名|类型|说明|是否必填」文本解析为参数定义。
const parseParamLines = (text: string): AIPluginParam[] =>
  text.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const parts = line.split('|').map(part => part.trim());
    return {
      name: parts[0] || '',
      type: parts[1] || 'string',
      description: parts[2] || '',
      required: ['1', 'true', '是', 'yes'].includes((parts[3] || '').toLowerCase()),
    };
  }).filter(param => param.name.length > 0);

// paramLines 将参数定义反向序列化为表单文本。
const paramLines = (params: AIPluginParam[]): string =>
  (params || []).map(p => `${p.name}|${p.type}|${p.description}|${p.required ? '1' : '0'}`).join('\n');

// AIPluginCenter 集中管理预置与自定义 AI 插件。
export const AIPluginCenter: React.FC = () => {
  const [rows, setRows] = React.useState<AIPluginRow[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [failed, setFailed] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);
  const [editing, setEditing] = React.useState<AIPluginRow | null>(null);
  const [draft, setDraft] = React.useState(emptyDraft);
  const [testTarget, setTestTarget] = React.useState<AIPluginRow | null>(null);
  const [testArgs, setTestArgs] = React.useState<Record<string, string>>({});
  const [testResult, setTestResult] = React.useState('');
  const [filter, setFilter] = React.useState<'all' | 'enabled' | 'builtin' | 'custom'>('all');

  const load = async () => {
    setBusy(true);
    try {
      const result = await listAIPlugins();
      setRows(result.rows || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取插件列表失败');
      setFailed(true);
    } finally { setBusy(false); }
  };

  React.useEffect(() => { void load(); }, []);

  const note = (text: string, isError = false) => {
    setMessage(text);
    setFailed(isError);
  };

  const handleToggle = async (row: AIPluginRow) => {
    setBusy(true);
    try {
      await toggleAIPlugin(row.id, !row.enabled);
      await load();
      note(`已${row.enabled ? '关闭' : '启用'}「${row.name}」`);
    } catch (error) {
      note(error instanceof Error ? error.message : '切换失败', true);
    } finally { setBusy(false); }
  };

  const handleDelete = async (row: AIPluginRow) => {
    if (!window.confirm(`确定删除插件「${row.name}」？`)) return;
    setBusy(true);
    try {
      await deleteAIPlugin(row.id);
      await load();
      note(`已删除「${row.name}」`);
    } catch (error) {
      note(error instanceof Error ? error.message : '删除失败', true);
    } finally { setBusy(false); }
  };

  const openForm = (row?: AIPluginRow) => {
    if (row) {
      setEditing(row);
      setDraft({
        name: row.name, code: row.code, description: row.description, icon: row.icon || '🔌',
        endpoint: row.endpoint, method: row.method || 'GET',
        paramsText: paramLines(row.params), headersText: JSON.stringify(row.headers || {}),
        resultPath: row.result_path, apiKey: '',
      });
    } else {
      setEditing(null);
      setDraft(emptyDraft);
    }
    setTestTarget(null);
    setTestResult('');
    setShowForm(true);
    note('');
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      let headers: Record<string, string> = {};
      if (draft.headersText.trim()) {
        headers = JSON.parse(draft.headersText) as Record<string, string>;
      }
      await saveAIPlugin({
        id: editing?.id,
        name: draft.name.trim(),
        code: draft.code.trim(),
        description: draft.description.trim(),
        icon: draft.icon.trim() || '🔌',
        endpoint: draft.endpoint.trim(),
        method: draft.method,
        headers,
        params: parseParamLines(draft.paramsText),
        result_path: draft.resultPath.trim(),
        api_key: draft.apiKey.trim() || undefined,
        clear_key: !draft.apiKey.trim() && !!editing?.api_key_configured,
        enabled: editing?.enabled ?? true,
      });
      setShowForm(false);
      await load();
      note('插件已保存');
    } catch (error) {
      note(error instanceof Error ? error.message : '保存插件失败', true);
    } finally { setBusy(false); }
  };

  const openTest = (row: AIPluginRow) => {
    setTestTarget(testTarget?.id === row.id ? null : row);
    setTestArgs({});
    setTestResult('');
    note('');
  };

  const testParams = testTarget
    ? (testTarget.is_builtin ? testTarget.params : (testTarget.id === 0 ? parseParamLines(draft.paramsText) : testTarget.params))
    : [];

  const handleRunTest = async () => {
    if (!testTarget) return;
    setBusy(true);
    setTestResult('');
    try {
      const body = testTarget.id > 0
        ? { id: testTarget.id, args: testArgs }
        : {
          code: testTarget.code, name: testTarget.name, description: testTarget.description,
          endpoint: testTarget.endpoint, method: testTarget.method,
          headers: testTarget.headers, params: testTarget.params,
          result_path: testTarget.result_path,
          args: testArgs,
        };
      const result = await testAIPlugin(body);
      setTestResult(result.fact);
      note('试运行完成');
    } catch (error) {
      note(error instanceof Error ? error.message : '插件试运行失败', true);
    } finally { setBusy(false); }
  };

  const enabledCount = rows.filter(row => row.enabled).length;
  const visibleRows = rows.filter(row => {
    if (filter === 'enabled') return row.enabled;
    if (filter === 'builtin') return row.is_builtin;
    if (filter === 'custom') return !row.is_builtin;
    return true;
  });
  const filters: { key: typeof filter; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'enabled', label: '已启用' },
    { key: 'builtin', label: '预置' },
    { key: 'custom', label: '自定义' },
  ];

  return (
    <div className="space-y-3 ios-form-group">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-ink">
          AI 插件中心 <span className="font-normal text-muted">· 已启用 {enabledCount}/{rows.length}</span>
        </div>
        <button type="button" disabled={busy} onClick={() => openForm()}
          className="ios-btn-primary flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50">
          <Plus className="w-3 h-3" />自定义插件
        </button>
      </div>
      <div className="text-[11px] leading-4 text-muted">
        预置插件开箱即用（天气、节假日、单位换算、快递识别等）；自定义插件支持 http/https 接口，用 {'{{参数名}}'} 与 {'{{api_key}}'} 占位，AI 会自动调用已启用插件。
      </div>
      <div className="flex flex-wrap gap-1">
        {filters.map(item => (
          <button key={item.key} type="button" onClick={() => setFilter(item.key)}
            className={`ios-filter-pill ${filter === item.key
              ? 'bg-brand-fill text-white' : 'bg-surface-muted text-muted'}`}>
            {item.label}
          </button>
        ))}
      </div>

      {visibleRows.length === 0 && (
        <div className="ios-empty-state py-8 text-sm">
          当前分类下暂无插件
        </div>
      )}

      {visibleRows.map(row => (
        <div key={row.id} className="ios-card p-3">
          <div className="flex items-start gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-base">{row.icon || '🔌'}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12px] font-bold text-ink">{row.name}</span>
                <span className="tag-pill bg-surface-muted text-muted">{row.is_builtin ? '预置' : '自定义'}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted">{row.description}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <span className="font-mono">{row.code}</span>
                {!row.is_builtin && <span>{row.method} {row.endpoint}</span>}
                {row.api_key_configured && <span className="text-brand">已设密钥</span>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" aria-label={`试运行${row.name}`} disabled={busy} onClick={() => openTest(row)}
                className="ios-icon-btn h-8 w-8">
                <Play className="w-3.5 h-3.5" />
              </button>
              {!row.is_builtin && (
                <button type="button" aria-label={`编辑${row.name}`} disabled={busy} onClick={() => openForm(row)}
                  className="ios-icon-btn h-8 w-8">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              {!row.is_builtin && (
                <button type="button" aria-label={`删除${row.name}`} disabled={busy} onClick={() => void handleDelete(row)}
                  className="ios-icon-btn h-8 w-8 hover:text-danger-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" aria-label={`切换${row.name}`} disabled={busy} onClick={() => void handleToggle(row)}
                role="switch" aria-checked={row.enabled} className="ios-switch"
              ></button>
            </div>
          </div>

          {testTarget?.id === row.id && (
            <div className="mt-2 space-y-1.5 border-t border-line/70 pt-2">
              <div className="text-[11px] font-bold text-ink">试运行「{row.name}」</div>
              {testParams.map(param => (
                <div key={param.name} className="flex items-center gap-1.5">
                  <span className="w-20 shrink-0 truncate text-[11px] text-muted">{param.name}{param.required ? ' *' : ''}</span>
                  <input
                    value={testArgs[param.name] ?? ''}
                    onChange={e => setTestArgs({ ...testArgs, [param.name]: e.target.value })}
                    placeholder={param.description}
                    className="min-w-0 flex-1 ios-input px-3 py-2 text-xs"
                  />
                </div>
              ))}
              <button type="button" disabled={busy} onClick={() => void handleRunTest()}
                className="ios-btn-primary flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50">
                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}运行测试
              </button>
              {testResult && (
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all rounded bg-surface-muted p-2 font-mono text-[11px] text-ink">
                  {testResult}
                </pre>
              )}
            </div>
          )}
        </div>
      ))}

      {showForm && (
        <div className="space-y-3 ios-form-group">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-[11px] font-bold text-ink"><Plug className="w-3.5 h-3.5 text-brand" />{editing ? '编辑自定义插件' : '新建自定义插件'}</div>
            <button type="button" onClick={() => setShowForm(false)} className="text-[11px] text-muted">取消</button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}
              placeholder="名称，如：快递查询" className="ios-input px-3 py-2 text-sm" />
            <input value={draft.code} disabled={!!editing} onChange={e => setDraft({ ...draft, code: e.target.value.toLowerCase() })}
              placeholder="工具代码，如 express_query" className="ios-input px-3 py-2 text-sm disabled:opacity-60" />
          </div>
          <textarea value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })}
            placeholder="告诉 AI 什么时候调用此插件，例如：根据单号查询快递物流进度" className="w-full ios-input h-16 px-3 py-2 text-sm resize-none" />
          <div className="flex gap-1.5">
            <select value={draft.method} onChange={e => setDraft({ ...draft, method: e.target.value })}
              className="ios-input w-20 px-3 py-2 text-sm">
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </select>
            <input value={draft.endpoint} onChange={e => setDraft({ ...draft, endpoint: e.target.value })}
              placeholder="https://api.example.com/weather?city={{city}}" className="min-w-0 flex-1 ios-input px-3 py-2 text-sm" />
          </div>
          <textarea value={draft.paramsText} onChange={e => setDraft({ ...draft, paramsText: e.target.value })}
            placeholder={'参数定义，每行一个：参数名|类型|说明|是否必填\n例如：city|string|城市名|1'} className="w-full ios-input h-20 px-3 py-2 text-sm resize-none" />
          <input value={draft.resultPath} onChange={e => setDraft({ ...draft, resultPath: e.target.value })}
            placeholder="结果提取路径（可选），如 data.result" className="w-full ios-input px-3 py-2 text-sm" />
          <input type="password" value={draft.apiKey} onChange={e => setDraft({ ...draft, apiKey: e.target.value })}
            placeholder={editing?.api_key_configured ? '已配置密钥，留空保持不变' : 'API Key（可选，用 {{api_key}} 引用）'} className="w-full ios-input px-3 py-2 text-sm" />
          <textarea value={draft.headersText} onChange={e => setDraft({ ...draft, headersText: e.target.value })}
            placeholder='请求头 JSON（可选），如 {"Authorization": "Bearer {{api_key}}"}' className="w-full ios-input h-14 px-3 py-2 text-sm resize-none" />
          <button type="button" disabled={busy} onClick={() => void handleSave()}
            className="w-full ios-btn-primary px-4 py-2.5 text-sm disabled:opacity-50">
            {busy ? <Loader2 className="w-3 h-3 animate-spin inline" /> : '保存插件'}
          </button>
        </div>
      )}

      {message && <div className={`text-[11px] ${failed ? 'text-red-500' : 'text-brand'}`}>{message}</div>}
    </div>
  );
};
