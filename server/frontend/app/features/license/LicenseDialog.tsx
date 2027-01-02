import React from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, Check, Copy, KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { activateLicense, getLicenseStatus, notifyNativeLicenseChanged } from '../../../shared/browser/licenseStatus';
import type { LicenseStatus } from '../../../shared/browser/licenseStatus';

// LicenseDialogProps 描述授权与套餐弹窗的打开状态与关闭回调。
export interface LicenseDialogProps {
  // open 表示弹窗是否展示。
  open: boolean;
  // onClose 关闭弹窗。
  onClose: () => void;
}

// 功能对照表，用于展示当前套餐包含哪些能力。
const FEATURE_ROWS: Array<{ key: string; label: string }> = [
  { key: 'ai', label: 'AI 智能回复 / 学习' },
  { key: 'notify', label: '飞书消息提醒' },
  { key: 'auto_tasks', label: '自动评价 / 求花 / 擦亮' },
  { key: 'billing', label: '账单统计' },
  { key: 'batch', label: '多店批量配置' },
];

// LicenseDialog 展示当前套餐、设备码与到期时间，并支持粘贴离线授权码激活。
export const LicenseDialog: React.FC<LicenseDialogProps> = ({ open, onClose }) => {
  const [status, setStatus] = React.useState<LicenseStatus | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [activating, setActivating] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  // load 读取最新授权状态。
  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setStatus(await getLicenseStatus());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '读取授权状态失败');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setNotice('');
    setError('');
    setCode('');
    void load();
  }, [open, load]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async (): Promise<void> => {
    if (!status?.device_code) return;
    try {
      await navigator.clipboard.writeText(status.device_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('复制失败，请长按设备码手动复制');
    }
  };

  const handleActivate = async (): Promise<void> => {
    const trimmed = code.trim();
    if (!trimmed) {
      setError('请先粘贴授权码');
      return;
    }
    setActivating(true);
    setError('');
    setNotice('');
    try {
      const next = await activateLicense(trimmed);
      setStatus(next);
      setCode('');
      setNotice(`已激活：${next.plan_name}${next.expires_at ? `（到期 ${next.expires_text}）` : '（永久有效）'}`);
      window.dispatchEvent(new Event('xianyu:license-changed'));
      notifyNativeLicenseChanged();
    } catch (activateError) {
      setError(activateError instanceof Error ? activateError.message : '激活失败，请检查授权码');
    } finally {
      setActivating(false);
    }
  };

  const active = Boolean(status?.active);
  const usageOver = status ? status.account_count > status.account_limit : false;

  return createPortal(
    <div className="modal-overlay-centered" role="dialog" aria-modal="true" aria-label="授权与套餐">
      <div className="modal-container flex max-h-[90vh] flex-col" style={{ maxWidth: '560px' }}>
        <div className="modal-header flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                <KeyRound className="h-4 w-4" />
              </span>
              授权与套餐
            </h3>
            <p className="mt-1 truncate text-xs text-muted">离线授权码，无需联网验证；激活后立即解锁对应权益</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭授权与套餐"
            className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          {loading && !status && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" />正在读取授权状态…
            </div>
          )}

          {status && (
            <>
              <div className="ios-card px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold text-muted">当前套餐</div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className={`text-[18px] font-extrabold ${active ? 'text-amber-600' : 'text-ink'}`}>
                        {status.plan_name}
                      </span>
                      {active ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          <BadgeCheck className="h-3 w-3" />已授权
                        </span>
                      ) : (
                        <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-bold text-muted">未激活</span>
                      )}
                    </div>
                  </div>
                  <span className="text-right text-[11px] leading-4 text-muted">
                    {status.expires_at
                      ? <>有效期至<br /><span className="font-bold text-ink">{status.expires_text}</span></>
                      : <span className="font-bold text-ink">{status.expires_text}</span>}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2 border-t border-line/60 pt-3 text-xs text-muted">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    账号用量：
                    <strong className={usageOver ? 'text-danger-600' : 'text-ink'}>
                      {status.account_count} / {status.account_limit}
                    </strong>
                    {status.holder ? <span className="ml-2">持有人：{status.holder}</span> : null}
                  </span>
                </div>
                {status.problem && (
                  <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-4 text-amber-800">
                    {status.problem}
                  </div>
                )}
                {usageOver && (
                  <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-4 text-amber-800">
                    当前账号数量超过套餐上限：超出部分不会被删除，但需升级或删除多余账号后才能继续新增和运行。
                  </div>
                )}
              </div>

              <div className="ios-card px-4 py-3.5">
                <div className="text-[11px] font-bold text-muted">免费功能权限（默认开放）</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    { key: 'auto_delivery', label: '自动发货 / 自动免拼' },
                    { key: 'keyword_reply', label: '关键词自动回复' },
                    { key: 'inventory', label: '发货库存' },
                    { key: 'orders', label: '订单管理' },
                    { key: 'items', label: '商品管理' },
                    { key: 'system_notify', label: '系统通知栏与小组件' },
                  ].map((row) => (
                    <span key={row.key} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <Check className="h-3 w-3" />{row.label}
                    </span>
                  ))}
                </div>
                <p className="mt-2.5 text-[11px] leading-4 text-muted">
                  免费版永久支持 1 个闲鱼账号与上述全部免费功能；下方所有收费功能在免费版默认关闭，激活授权后自动生效。
                </p>
              </div>

              <div className="ios-card px-4 py-3.5">
                <div className="text-[11px] font-bold text-muted">收费功能权益（Pro / Max）</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {FEATURE_ROWS.map((row) => {
                    const enabled = Boolean(status.features?.[row.key]);
                    return (
                      <span
                        key={row.key}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-subtle text-muted line-through'
                        }`}
                      >
                        {enabled ? <Check className="h-3 w-3" /> : null}
                        {row.label}
                      </span>
                    );
                  })}
                </div>
                <p className="mt-2.5 text-[11px] leading-4 text-muted">
                  Pro 版 ¥39/月 · ¥299/年（10 个账号）；Max 版 ¥79/月 · ¥599/年（50 个账号，含多店批量配置）。免费版永久支持 1 个账号与自动发货、自动回复等基础功能。
                </p>
              </div>

              <div className="ios-card px-4 py-3.5">
                <div className="text-[11px] font-bold text-muted">本机设备码</div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <code className="select-all break-all rounded-lg bg-surface-subtle px-2.5 py-1.5 text-[13px] font-bold tracking-wide text-ink">
                    {status.device_code}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? '已复制' : '复制'}
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted">
                  购买或续费授权：闲鱼搜索「<strong className="text-ink">爱哭小鬼</strong>」私信，备注 <strong className="text-ink">Pro</strong>，并发送上面的设备码；收到授权码后粘贴到下方即可。
                </p>
              </div>

              <div className="ios-card px-4 py-3.5">
                <label htmlFor="license-code-input" className="text-[11px] font-bold text-muted">
                  {active ? '更换 / 续费授权码' : '激活授权码'}
                </label>
                <textarea
                  id="license-code-input"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="粘贴以 XYLIC1. 开头的授权码"
                  rows={3}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="ios-input mt-1.5 w-full resize-none break-all px-3 py-2 font-mono text-[11px] leading-4"
                />
                {error && (
                  <div className="mt-2 break-words rounded-lg bg-danger-50 px-3 py-2 text-[11px] leading-4 text-danger-700">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] leading-4 text-emerald-700">
                    {notice}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void handleActivate()}
                  disabled={activating || !code.trim()}
                  className="ios-btn-primary mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] py-2.5 text-[13px] font-bold disabled:opacity-50"
                >
                  {activating ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {activating ? '正在校验授权码…' : active ? '验证并更新授权' : '激活授权'}
                </button>
                <p className="mt-2 text-[11px] leading-4 text-muted">
                  校验完全离线完成：签名、设备绑定与有效期都在手机本地核对，不会上传授权码。
                </p>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-xs font-bold text-muted transition-colors hover:bg-surface-subtle hover:text-ink">
            关闭
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default LicenseDialog;
