import type { AccountDetail } from './api';
import { showBrowserNotification } from '../../../shared/browser/browserNotifications';
import type { AccountRuntimeStatus } from './api';
import type { AccountRuntimePresentation } from './types';

// isOlderStatus 判断传入的运行时快照是否早于账号当前已展示的快照。
export const isOlderStatus = (currentUpdatedAt?: string, incomingUpdatedAt?: string): boolean => {
  if (!currentUpdatedAt || !incomingUpdatedAt) return false;
  // currentTime 是账号当前已展示快照的时间戳。
  const currentTime = Date.parse(currentUpdatedAt);
  // incomingTime 是本次轮询返回快照的时间戳。
  const incomingTime = Date.parse(incomingUpdatedAt);
  return Number.isFinite(currentTime) && Number.isFinite(incomingTime) && incomingTime < currentTime;
};

// mergeAccountRuntimeStatuses 将最新运行时快照合并到账号列表，并拒绝过期响应。
export const mergeAccountRuntimeStatuses = (
  accounts: AccountDetail[],
  statuses: Record<string, AccountRuntimeStatus>,
): AccountDetail[] => accounts.map(
  // account 是待合并运行时快照的账号对象。
  account => {
  // status 是服务端按账号 ID 返回的运行时状态。
  const status = statuses[account.id];
  if (!status || isOlderStatus(account.runtime_updated_at, status.updated_at)) return account;
  return {
    ...account,
    runtime_state: status.state,
    runtime_message: status.message || '',
    runtime_connected: status.connected,
    runtime_updated_at: status.updated_at,
    verification_pending: status.verification_pending === true,
    token_expires_at: status.token_expires_at || account.token_expires_at,
    token_refresh_at: status.token_refresh_at || account.token_refresh_at,
    token_refresh_status: status.token_refresh_status || account.token_refresh_status,
    token_remaining_seconds: status.token_remaining_seconds ?? account.token_remaining_seconds,
  };
  },
);

// accountRuntimePresentation 将后端运行状态转换为列表徽标和状态点样式。
export const accountRuntimePresentation = (account: AccountDetail): AccountRuntimePresentation => {
  if (!account.enabled || account.runtime_state === 'disabled') {
    return { label: '已停用', badge: 'bg-gray-100 text-gray-500', dot: 'bg-gray-300' };
  }
  switch (account.runtime_state) {
    case 'online':
      return { label: '在线', badge: 'bg-green-100 text-green-700', dot: 'bg-green-500' };
    case 'starting':
    case 'connecting':
      return { label: '连接中', badge: 'bg-blue-100 text-blue-700', dot: 'bg-blue-500' };
    case 'reconnecting':
      return { label: '重连中', badge: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' };
    case 'auth_expired':
      return { label: '登录已失效', badge: 'bg-red-100 text-red-700', dot: 'bg-red-500' };
    case 'verification_required':
      return { label: '需要验证', badge: 'bg-orange-100 text-orange-700', dot: 'bg-orange-500' };
    case 'runtime_conflict':
      return { label: '运行状态冲突', badge: 'bg-red-100 text-red-700', dot: 'bg-red-500' };
    case 'error':
    case 'stopped':
      return { label: '运行异常', badge: 'bg-red-100 text-red-700', dot: 'bg-red-500' };
    default:
      return { label: '状态检测中', badge: 'bg-gray-100 text-gray-600', dot: 'bg-gray-400' };
  }
};

// tokenRemainingDays 计算令牌剩余有效天数；无有效过期信息时返回 null。
export const tokenRemainingDays = (account: AccountDetail): number | null => {
  if (typeof account.token_remaining_seconds === 'number' && account.token_remaining_seconds > 0) {
    return Math.ceil(account.token_remaining_seconds / 86400);
  }
  const expires = Date.parse(account.token_expires_at || '');
  if (!Number.isFinite(expires) || new Date(expires).getFullYear() < 2000) return null;
  return Math.ceil((expires - Date.now()) / 86400000);
};

// notifyExpiringTokens 在令牌剩余不超过 3 天时每天提醒一次，同一账号每天只弹一条。
export const notifyExpiringTokens = (accounts: AccountDetail[]): void => {
  const today = new Date().toISOString().slice(0, 10);
  for (const account of accounts) {
    const days = tokenRemainingDays(account);
    if (days === null || days > 3) continue;
    const key = `xiaohuangyu.token_expiry_notified.${account.id}`;
    try {
      if (window.localStorage.getItem(key) === today) continue;
    } catch { /* 无法访问本地存储时仍尝试提醒。 */ }
    const name = account.nickname || account.remark || account.id.slice(0, 6);
    const ok = showBrowserNotification({
      title: days <= 0 ? '账号令牌已过期' : `账号令牌还剩 ${days} 天`,
      body: `账号「${name}」的登录令牌即将失效，请到账号页重新扫码授权，避免自动发货中断。`,
      tag: `token-expiry-${account.id}`,
    });
    if (ok) {
      try { window.localStorage.setItem(key, today); } catch { /* 忽略存储失败。 */ }
    }
  }
};
