import React, { useEffect, useState } from 'react';
import { useSoftRefresh } from '../../../../shared/browser/softRefresh';
import { BellRing, Check, Loader2, Send, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../../../../shared/ui/PageHeader';
import { hasPaidFeature,showPaidFeatureHint,PAID_FEATURES,useLicense } from '../../../../shared/browser/licenseStatus';

/** ChannelRecord 是通知渠道列表接口返回的脱敏摘要。 */
interface ChannelRecord {
  id: number;
  name: string;
  type: string;
  event_types?: string;
  enabled: boolean;
  to_email?: string;
}

/** MAIN_CHANNELS 是消息提醒页支持的主推送渠道，与后端 notifier_channels.go 保持一致。 */
const MAIN_CHANNELS: ReadonlyArray<{ type: string; label: string; hint: string }> = [
  { type: 'feishu', label: '飞书', hint: '飞书群自定义机器人 Webhook' },
  { type: 'ding_talk', label: '钉钉', hint: '钉钉群自定义机器人 Webhook' },
  { type: 'wechat', label: '企业微信', hint: '企业微信群机器人 Webhook' },
  { type: 'bark', label: 'Bark', hint: 'iPhone 推送，填设备 Key 即可' },
  { type: 'pushplus', label: 'PushPlus', hint: '一个 Token 多渠道同时推送' },
  { type: 'webhook', label: 'Webhook', hint: '通用 HTTP 回调地址' },
  { type: 'telegram', label: 'Telegram', hint: 'Bot Token + Chat ID' },
  { type: 'email', label: '邮箱', hint: '使用系统 SMTP 发送邮件' },
];

/** PUSHPLUS_SUBCHANNELS 对应 PushPlus 官方 channel 参数，支持勾选多个同时下发。 */
const PUSHPLUS_SUBCHANNELS: ReadonlyArray<{ code: string; label: string; note: string; star?: boolean }> = [
  { code: 'wechat', label: '公众号', note: 'PushPlus 默认渠道，需先关注其公众号' },
  { code: 'app', label: 'App', note: 'PushPlus App 推送，需安装并登录' },
  { code: 'plugin', label: '插件', note: '浏览器插件与桌面端推送' },
  { code: 'webhook', label: 'Webhook', note: '需先在 PushPlus 配置回调地址', star: true },
  { code: 'clawbot', label: 'ClawBot', note: 'ClawBot 机器人通道' },
  { code: 'qq', label: 'QQ', note: '需先在 PushPlus 绑定 QQ' },
  { code: 'wework', label: '企微应用', note: '需先在 PushPlus 配置企微应用参数', star: true },
  { code: 'mail', label: '邮箱', note: '需先在 PushPlus 验证邮箱' },
];

/** TYPE_LABELS 将渠道类型映射为展示名称。 */
const TYPE_LABELS: Record<string, string> = Object.fromEntries(
  MAIN_CHANNELS.map((c) => [c.type, c.label]),
);

/** ToggleSwitch 是紧凑型开关控件。 */
const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}> = ({ checked, onChange, ariaLabel, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={disabled ? undefined : () => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center justify-start rounded-full p-0 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-brand/15 ${
      checked ? 'bg-emerald-500' : 'bg-neutral-300'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
        checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

/** inputCls 统一所有凭据输入框的紧凑样式。 */
const inputCls = 'h-9 w-full rounded-[9px] border border-line bg-canvas px-3 text-[13px] text-ink outline-none transition focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/10';

/** emptyCredentials 构造各渠道空凭据表。 */
const emptyCredentials = (): Record<string, Record<string, string>> => {
  const out: Record<string, Record<string, string>> = {};
  for (const c of MAIN_CHANNELS) out[c.type] = {};
  out.bark.server_url = 'https://api.day.app';
  return out;
};

/** FeishuAlertPage 是「消息提醒」多渠道配置页，支持一次勾选并保存多个推送渠道。 */
const FeishuAlertPage: React.FC = () => {
  const [channelIds, setChannelIds] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string[]>(['feishu']);
  const [cred, setCred] = useState<Record<string, Record<string, string>>>(emptyCredentials);
  const [pushPlusSubs, setPushPlusSubs] = useState<string[]>(['wechat']);
  const [enabled, setEnabled] = useState(true);
  const [notifyChat, setNotifyChat] = useState(true);
  const [notifyRefund, setNotifyRefund] = useState(true);
  const [notifyDelivery, setNotifyDelivery] = useState(true);
  const [notifyReview, setNotifyReview] = useState(true);
  const [accountCount, setAccountCount] = useState(0);
  const [minLevel, setMinLevel] = useState<'info' | 'warn' | 'error'>('info');
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState('23:00');
  const [quietEnd, setQuietEnd] = useState('08:00');
  const license = useLicense();
  const notifyAllowed = hasPaidFeature(license, PAID_FEATURES.notify);
  const [loading, setLoading] = useState(true);
  // reloadKey 递增后重新执行推送渠道与系统设置的读取副作用。
  const [reloadKey, setReloadKey] = useState(0);
  // 原生「刷新」触发时静默重读飞书推送配置。
  useSoftRefresh(() => setReloadKey((key) => key + 1));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/v1/notifications/channels', { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])),
      fetch('/api/v1/accounts/details', { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([rawChannels, rawAccounts]) => {
        if (!active) return;
        const list: ChannelRecord[] = Array.isArray(rawChannels)
          ? rawChannels
          : Array.isArray(rawChannels?.data)
            ? rawChannels.data
            : [];
        const ids: Record<string, number> = {};
        for (const ch of list) {
          if (TYPE_LABELS[ch.type] && !ids[ch.type]) ids[ch.type] = ch.id;
          if (ch.type === 'email' && ch.to_email) {
            setCred((prev) => ({ ...prev, email: { ...prev.email, to_email: ch.to_email || '' } }));
          }
        }
        const existing = Object.keys(ids);
        if (existing.length > 0) {
          setChannelIds(ids);
          setSelected(existing);
          const first = list.find((c) => c.id === ids[existing[0]]);
          if (first) {
            setEnabled(Boolean(first.enabled));
            const evs = String(first.event_types || '');
            if (evs) {
              setNotifyChat(evs.includes('chat_message_received') || evs.includes('chat_manual_requested'));
              setNotifyRefund(evs.includes('manual_intervention_required'));
              setNotifyDelivery(evs.includes('automation_order_paid') || evs.includes('account_offline'));
              setNotifyReview(evs.includes('buyer_reviewed_reminder'));
            }
          }
        }
        const accs = Array.isArray(rawAccounts)
          ? rawAccounts
          : Array.isArray(rawAccounts?.data)
            ? rawAccounts.data
            : [];
        setAccountCount(accs.length);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/settings/system', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() as Promise<Record<string, unknown>> : Promise.resolve({} as Record<string, unknown>)))
      .then((raw) => {
        if (!active || !raw) return;
        const str = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '');
        const level = str('notify_min_level').toLowerCase();
        if (level === 'warn' || level === 'warning') setMinLevel('warn');
        else if (level === 'error' || level === 'critical') setMinLevel('error');
        setQuietEnabled(str('notify_quiet_enabled') === 'true');
        if (str('notify_quiet_start')) setQuietStart(str('notify_quiet_start'));
        if (str('notify_quiet_end')) setQuietEnd(str('notify_quiet_end'));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [reloadKey]);

  /** setField 更新指定渠道的单个凭据字段。 */
  const setField = (type: string, key: string, value: string) => {
    setCred((prev) => ({ ...prev, [type]: { ...prev[type], [key]: value } }));
  };

  /** toggleChannel 勾选或取消主推送渠道。 */
  const toggleChannel = (type: string) => {
    setSelected((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
  };

  /** togglePushPlusSub 勾选或取消 PushPlus 子渠道。 */
  const togglePushPlusSub = (code: string) => {
    setPushPlusSubs((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  /** buildEventTypes 生成订阅事件列表。 */
  const buildEventTypes = (): string => {
    const types: string[] = [];
    if (notifyChat) types.push('chat_message_received', 'chat_manual_requested');
    if (notifyRefund) types.push('manual_intervention_required', 'delivery_result');
    if (notifyDelivery) types.push('automation_order_paid', 'account_offline', 'security_verification');
    if (notifyReview) types.push('buyer_reviewed_reminder');
    return types.join(',');
  };

  /** buildConfig 返回要写入渠道的配置 JSON；已有渠道凭据留空时返回 undefined 表示沿用旧值。 */
  const buildConfig = (type: string, existingId?: number): { config?: string; error?: string } => {
    const c = cred[type] || {};
    const val = (k: string) => (c[k] || '').trim();
    const blank = (k: string, label: string): string | undefined =>
      !existingId && !val(k) ? `请填写${label}` : undefined;

    switch (type) {
      case 'feishu':
      case 'ding_talk':
      case 'wechat':
      case 'webhook': {
        if (!val('webhook_url') && !existingId) return { error: '请填写 Webhook 地址' };
        if (!val('webhook_url')) return {};
        const cfg: Record<string, string> = { webhook_url: val('webhook_url') };
        if (val('secret')) cfg.secret = val('secret');
        return { config: JSON.stringify(cfg) };
      }
      case 'bark': {
        if (blank('device_key', 'Bark 设备 Key')) return { error: blank('device_key', 'Bark 设备 Key') };
        if (!val('device_key')) return {};
        return { config: JSON.stringify({ server_url: val('server_url') || 'https://api.day.app', device_key: val('device_key') }) };
      }
      case 'telegram': {
        if (!existingId && (!val('bot_token') || !val('chat_id'))) {
          return { error: '请填写 Telegram Bot Token 与 Chat ID' };
        }
        if (!val('bot_token') || !val('chat_id')) return {};
        return { config: JSON.stringify({ bot_token: val('bot_token'), chat_id: val('chat_id') }) };
      }
      case 'email': {
        if (blank('to_email', '收件邮箱')) return { error: blank('to_email', '收件邮箱') };
        if (!val('to_email')) return {};
        return { config: JSON.stringify({ to_email: val('to_email') }) };
      }
      case 'pushplus': {
        if (!val('token') && !existingId) return { error: '请填写 PushPlus Token' };
        if (!val('token')) return {};
        return {
          config: JSON.stringify({
            token: val('token'),
            channel: pushPlusSubs.length > 0 ? pushPlusSubs.join(',') : 'wechat',
            ...(val('topic') ? { topic: val('topic') } : {}),
          }),
        };
      }
      default:
        return {};
    }
  };

  /** handleSave 批量保存勾选渠道、订阅事件并自动绑定全部闲鱼账号。 */
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (selected.length === 0) {
      setFeedback({ ok: false, text: '请至少勾选一个推送渠道' });
      return;
    }
    const eventTypes = buildEventTypes();
    const payloads: Array<{ type: string; body: Record<string, unknown> }> = [];
    for (const type of selected) {
      const existingId = channelIds[type];
      const built = buildConfig(type, existingId);
      if (built.error) {
        setFeedback({ ok: false, text: `${TYPE_LABELS[type]}：${built.error}` });
        return;
      }
      const body: Record<string, unknown> = {
        name: `小皇鱼消息提醒 · ${TYPE_LABELS[type]}`,
        type,
        event_types: eventTypes,
        enabled,
      };
      if (built.config) body.config = built.config;
      payloads.push({ type, body });
    }

    setSaving(true);
    try {
      const nextIds = { ...channelIds };
      for (const p of payloads) {
        const existingId = nextIds[p.type];
        const url = existingId
          ? `/api/v1/notifications/channels/${existingId}`
          : '/api/v1/notifications/channels';
        const res = await fetch(url, {
          method: existingId ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(p.body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${TYPE_LABELS[p.type]}：${data?.message || '保存失败'}`);
        if (!existingId) {
          const id = Number(data?.id || data?.channel?.id || data?.data?.id || 0);
          if (id > 0) nextIds[p.type] = id;
        }
      }
      setChannelIds(nextIds);

      const gateRes = await fetch('/api/v1/settings/system', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values: {
            notify_min_level: minLevel,
            notify_quiet_enabled: quietEnabled ? 'true' : 'false',
            notify_quiet_start: quietStart,
            notify_quiet_end: quietEnd,
          },
        }),
      });
      if (!gateRes.ok) {
        const gateErr = await gateRes.json().catch(() => ({}));
        throw new Error(`通知分级设置保存失败：${gateErr?.message || '未知错误'}`);
      }

      const accRes = await fetch('/api/v1/accounts/details', { credentials: 'include' });
      if (accRes.ok) {
        const accRaw = await accRes.json();
        const accs = Array.isArray(accRaw) ? accRaw : Array.isArray(accRaw?.data) ? accRaw.data : [];
        const ids = accs.map((a: Record<string, unknown>) => String(a.id || '')).filter(Boolean);
        setAccountCount(ids.length);
        for (const id of Object.values(nextIds)) {
          if (id > 0 && ids.length > 0) {
            await fetch(`/api/v1/notifications/channels/${id}/accounts`, {
              method: 'PUT',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ account_ids: ids }),
            });
          }
        }
      }
      setFeedback({ ok: true, text: `已保存 ${selected.length} 个推送渠道并绑定全部 ${accountCount} 个店铺！` });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
    } finally {
      setSaving(false);
    }
  };

  /** handleTest 向已保存的每个勾选渠道发送一条测试推送。 */
  const handleTest = async () => {
    const ids = selected.map((t) => channelIds[t]).filter((id): id is number => Boolean(id));
    if (ids.length === 0) {
      setFeedback({ ok: false, text: '请先点击「一键保存」，再发送测试推送' });
      return;
    }
    setTesting(true);
    setFeedback(null);
    try {
      let ok = 0;
      const fails: string[] = [];
      for (const id of ids) {
        const type = Object.keys(channelIds).find((t) => channelIds[t] === id) || '';
        const res = await fetch(`/api/v1/notifications/channels/${id}/test`, {
          method: 'POST',
          credentials: 'include',
        });
        if (res.ok) ok++;
        else fails.push(TYPE_LABELS[type] || String(id));
      }
      if (fails.length === 0) {
        setFeedback({ ok: true, text: `测试推送已发往 ${ok} 个渠道，请查看对应 App 或群消息。` });
      } else {
        setFeedback({ ok: false, text: `${ok} 个渠道发送成功；${fails.join('、')} 发送失败，请检查对应凭据。` });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : '发送测试失败' });
    } finally {
      setTesting(false);
    }
  };

  /** renderFields 按渠道类型渲染紧凑凭据输入行。 */
  const renderFields = (type: string) => {
    const c = cred[type] || {};
    const field = (key: string, label: string, placeholder: string, secret = false) => (
      <div key={key} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <label className="w-24 shrink-0 text-[12px] font-medium text-muted">{label}</label>
        <input
          type={secret ? 'password' : 'text'}
          value={c[key] || ''}
          onChange={(e) => setField(type, key, e.target.value)}
          placeholder={placeholder}
          className={inputCls}
        />
      </div>
    );
    switch (type) {
      case 'feishu':
        return (
          <>
            {field('webhook_url', 'Webhook', 'https://open.feishu.cn/open-apis/bot/v2/hook/...')}
            {field('secret', '签名密钥', '可选，未开启签名校验留空', true)}
            <p className="pl-0 text-[11px] text-muted sm:pl-[108px]">
              获取方式：飞书群右上角「设置」→「群机器人」→「添加自定义机器人」→ 复制 Webhook。
            </p>
          </>
        );
      case 'ding_talk':
        return (
          <>
            {field('webhook_url', 'Webhook', 'https://oapi.dingtalk.com/robot/send?access_token=...')}
            {field('secret', '签名密钥', '可选，未开启签名校验留空', true)}
          </>
        );
      case 'wechat':
        return field('webhook_url', '机器人地址', 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...');
      case 'webhook':
        return field('webhook_url', '回调地址', 'https://your-domain.com/hook');
      case 'bark':
        return (
          <>
            {field('device_key', '设备 Key', 'Bark App 中复制的设备 Key')}
            {field('server_url', '服务器', 'https://api.day.app')}
          </>
        );
      case 'telegram':
        return (
          <>
            {field('bot_token', 'Bot Token', '123456:ABC...')}
            {field('chat_id', 'Chat ID', '你的聊天 ID')}
          </>
        );
      case 'email':
        return field('to_email', '收件邮箱', 'you@example.com');
      case 'pushplus':
        return (
          <div className="space-y-3">
            {field('token', 'Token', 'c19057ad...（PushPlus 官网复制）', true)}
            <div>
              <div className="mb-2 flex items-center gap-1.5">
                <span className="text-[12px] font-medium text-muted">推送渠道</span>
                <span className="text-[11px] text-muted">可多选</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {PUSHPLUS_SUBCHANNELS.map((sub) => {
                  const on = pushPlusSubs.includes(sub.code);
                  return (
                    <button
                      key={sub.code}
                      type="button"
                      onClick={() => togglePushPlusSub(sub.code)}
                      className={`h-9 rounded-[9px] border px-3.5 text-[12.5px] font-medium transition-colors ${
                        on
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-line bg-canvas text-muted hover:bg-surface'
                      }`}
                    >
                      {sub.label}
                      {sub.star ? <span className="text-red-500">*</span> : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2.5 text-[11.5px] text-muted">
                已选 {pushPlusSubs.length} 个：
                {pushPlusSubs.length > 0
                  ? PUSHPLUS_SUBCHANNELS.filter((s) => pushPlusSubs.includes(s.code))
                      .map((s) => s.label)
                      .join('、') + '（同时推送）'
                  : '未选择'}
              </p>
              <div className="mt-1.5 space-y-1">
                {PUSHPLUS_SUBCHANNELS.filter((s) => pushPlusSubs.includes(s.code)).map((s) => (
                  <p key={s.code} className="text-[11px] text-muted">
                    ✓ {s.label}：{s.note}
                  </p>
                ))}
              </div>
            </div>
            {field('topic', '群组编码', '可选，多人共享时填写')}
          </div>
        );
      default:
        return null;
    }
  };

  const activeCount = selected.filter((t) => channelIds[t]).length;
  const statusText =
    activeCount > 0 && enabled
      ? `已启用 · ${activeCount} 个渠道 · 覆盖 ${accountCount} 个店铺`
      : activeCount > 0
        ? '已暂停推送'
        : '待配置推送渠道';

  return (
    <div className="mx-auto max-w-[1160px] space-y-4 animate-fade-in">
      <PageHeader
        title="消息提醒"
        description="多渠道实时推送：买家进线、退款预警与自动发货状态，首行直出重点 + 分栏留白卡片。"
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-xs">
          <span className="relative flex h-2 w-2">
            {activeCount > 0 && enabled && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                activeCount > 0 && enabled ? 'bg-emerald-500' : 'bg-neutral-300'
              }`}
            />
          </span>
          <span className="tabular-nums">{statusText}</span>
        </div>
      </PageHeader>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
          <form onSubmit={handleSave} className="ios-card space-y-4 p-4">
            {/* 渠道多选：图二同款紧凑标签布局 */}
            <div>
              <div className="mb-2 flex items-center gap-1.5">
                <span className="text-[13px] font-semibold text-ink">推送渠道</span>
                <span className="text-[11px] text-muted">可多选</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {MAIN_CHANNELS.map((ch) => {
                  const on = selected.includes(ch.type);
                  return (
                    <button
                      key={ch.type}
                      type="button"
                      onClick={() => toggleChannel(ch.type)}
                      className={`h-9 rounded-[9px] border px-3.5 text-[12.5px] font-medium transition-colors ${
                        on
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-line bg-canvas text-muted hover:bg-surface'
                      }`}
                    >
                      {ch.label}
                      {channelIds[ch.type] ? <span className="ml-1 text-[11px] text-emerald-500">●</span> : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11.5px] text-muted">
                已选 {selected.length} 个：
                {selected.length > 0
                  ? selected.map((t) => TYPE_LABELS[t]).join('、') + '（同时推送）'
                  : '请至少选择一个渠道'}
              </p>
            </div>

            {/* 按已选渠道紧凑展开对应凭据 */}
            <div className="space-y-3">
              {selected.map((type) => (
                <div key={type} className="rounded-[10px] border border-line bg-canvas/50 p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-ink">{TYPE_LABELS[type]}配置</span>
                    <span className="text-[11px] text-muted">
                      {channelIds[type]
                        ? '已保存 · 凭据留空表示沿用旧值'
                        : MAIN_CHANNELS.find((c) => c.type === type)?.hint}
                    </span>
                  </div>
                  <div className="space-y-2.5">{renderFields(type)}</div>
                </div>
              ))}
            </div>

            {/* 关键提醒开关：紧凑行 */}
            <div className="border-t border-line pt-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-ink">推送哪些关键提醒</span>
                <span className="text-[11px] text-muted">右侧可实时预览</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { checked: notifyChat, onChange: setNotifyChat, title: '新消息进线', desc: '买家咨询或人工客服' },
                  { checked: notifyRefund, onChange: setNotifyRefund, title: '退款与售后', desc: '退款申请与人工介入' },
                  { checked: notifyDelivery, onChange: setNotifyDelivery, title: '发货与账号', desc: '付款发货、掉线、风控' },
                  { checked: notifyReview, onChange: setNotifyReview, title: '买家评价', desc: '买家写完评价后提醒，可回评' },
                ].map((opt) => (
                  <div
                    key={opt.title}
                    onClick={() => opt.onChange(!opt.checked)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-[9px] border px-3 py-2.5 transition-all ${
                      opt.checked ? 'border-line bg-surface' : 'border-line bg-canvas/60 opacity-70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-ink">{opt.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-muted">{opt.desc}</div>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <ToggleSwitch checked={opt.checked} onChange={opt.onChange} ariaLabel={opt.title} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 通知分级与免打扰：紧急事件始终放行 */}
            <div className="border-t border-line pt-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-ink">通知分级与免打扰</span>
                <span className="text-[11px] text-muted">紧急事件（人工介入 / 掉线 / 风控）始终放行</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-[9px] border border-line bg-canvas/60 px-3 py-2.5">
                  <label className="block text-[12px] font-semibold text-ink">最低推送级别</label>
                  <select value={minLevel} onChange={(e) => setMinLevel(e.target.value as 'info' | 'warn' | 'error')} className={`${inputCls} mt-1.5`}>
                    <option value="info">全部通知（info）</option>
                    <option value="warn">仅警告与错误（warn）</option>
                    <option value="error">仅严重错误（error）</option>
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-canvas/60 px-3 py-2.5 sm:col-span-2">
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-ink">免打扰时段（北京时间）</div>
                    <div className="mt-0.5 text-[11px] text-muted">时段内静默普通通知，紧急事件照常推送；支持跨零点</div>
                  </div>
                  <ToggleSwitch checked={quietEnabled} onChange={setQuietEnabled} ariaLabel="启用免打扰时段" />
                </div>
              </div>
              {quietEnabled && (
                <div className="mt-2 flex items-center gap-2 text-[12px] text-muted">
                  <span>从</span>
                  <input type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} className={`${inputCls} w-28`} />
                  <span>到</span>
                  <input type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} className={`${inputCls} w-28`} />
                </div>
              )}
            </div>

            {feedback && (
              <div
                className={`flex items-center gap-2 rounded-[9px] border px-3 py-2.5 text-xs font-medium ${
                  feedback.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {feedback.ok ? <Check className="h-4 w-4 shrink-0" /> : <ShieldAlert className="h-4 w-4 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5">
              <div className="flex items-center gap-2">
                <ToggleSwitch checked={notifyAllowed && enabled} onChange={next => { if (!notifyAllowed) { showPaidFeatureHint('飞书 / 外部消息提醒'); return; } setEnabled(next); }} ariaLabel="启用消息提醒总开关" />
                <span className="text-xs font-medium text-ink">启用提醒总开关</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || activeCount === 0}
                  className="ios-btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-xs disabled:opacity-40"
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  测试推送
                </button>
                <button
                  type="submit"
                  disabled={!notifyAllowed || saving}
                  className="ios-btn-primary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-4 text-xs"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
                  一键保存并绑定全部账号
                </button>
              </div>
            </div>
          </form>

          {/* 右侧：飞书卡片实时预览（仅宽屏展示） */}
          <aside className="hidden space-y-3 lg:block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted">手机提醒卡片实时预览</span>
              <span className="text-[11px] text-muted">首行即重点 · 双列留白</span>
            </div>
            {[
              {
                active: enabled && notifyChat,
                color: 'bg-blue-600',
                title: '💬 极客阿哲：请问支持 Mac 直接跑吗？',
                rows: [['店铺', '闲鱼1号店'], ['买家', '极客阿哲'], ['时间', '14:22:08']],
              },
              {
                active: enabled && notifyRefund,
                color: 'bg-red-600',
                title: '🚨 需要人工处理 · 买家发起退款申请',
                rows: [['店铺', '闲鱼2号店'], ['时间', '14:35:19']],
              },
              {
                active: enabled && notifyDelivery,
                color: 'bg-emerald-600',
                title: '✅ 付款发货成功 · 网盘资源已自动发给买家',
                rows: [['店铺', '闲鱼1号店'], ['时间', '14:40:02']],
              },
              {
                active: enabled && notifyReview,
                color: 'bg-amber-500',
                title: '⭐ 买家已评价 · 可以去回评啦',
                rows: [['店铺', '闲鱼1号店'], ['时间', '14:46:31']],
              },
            ].map((card) => (
              <div
                key={card.title}
                className={`overflow-hidden rounded-xl border border-line bg-surface shadow-[0_2px_10px_rgb(var(--color-shadow)/0.04)] transition-all duration-200 ${
                  card.active ? 'opacity-100' : 'opacity-40 grayscale'
                }`}
              >
                <div className={`${card.color} px-4 py-2.5 text-[12.5px] font-semibold text-white`}>{card.title}</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-[12px]">
                  {card.rows.map(([k, v]) => (
                    <div key={k}>
                      <div className="text-[11px] font-semibold text-ink">{k}</div>
                      <div className="text-muted">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="border-t border-line bg-canvas/50 px-4 py-2 text-[11px] text-muted">
                  小皇鱼助手 · 实时托管极简提醒
                </div>
              </div>
            ))}
          </aside>
        </div>
      )}
    </div>
  );
};

export default FeishuAlertPage;
