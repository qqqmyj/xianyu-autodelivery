import { useEffect, useState } from 'react';
import { del, get, post } from '../http/client';
import { showToast } from './toast';

// LicenseStatus 是后端返回的离线授权状态与账号用量。
export interface LicenseStatus {
  plan: 'free' | 'pro' | 'max';
  plan_name: string;
  active: boolean;
  licensed: boolean;
  max_accounts: number;
  account_limit: number;
  account_count: number;
  device_code: string;
  holder?: string;
  license_id?: string;
  issued_at?: number;
  expires_at?: number;
  expires_text: string;
  features: Record<string, boolean>;
  problem?: string;
}

// 免费版功能权限标识；所有套餐均默认开放。
export const FREE_FEATURES = [
  'auto_delivery',
  'keyword_reply',
  'inventory',
  'orders',
  'items',
  'system_notify',
] as const;

// 商业版功能标识；免费版默认全部关闭。
export const PAID_FEATURES = {
  ai: 'ai',
  notify: 'notify',
  autoTasks: 'auto_tasks',
  billing: 'billing',
  batch: 'batch',
} as const;

// getLicenseStatus 读取当前设备的授权状态与账号用量。
export const getLicenseStatus = async (signal?: AbortSignal): Promise<LicenseStatus> => (
  get<LicenseStatus>('/api/v1/license', undefined, { signal })
);

// activateLicense 提交授权码并返回激活后的授权状态。
export const activateLicense = async (code: string, signal?: AbortSignal): Promise<LicenseStatus> => (
  post<LicenseStatus>('/api/v1/license/activate', { code }, { signal })
);

// clearLicense 移除本机授权并回落免费版。
export const clearLicense = async (signal?: AbortSignal): Promise<LicenseStatus> => (
  del<LicenseStatus>('/api/v1/license', undefined, { signal })
);

let cachedStatus: LicenseStatus | null = null;

/** 激活或移除授权后立即同步缓存与原生壳徽章，避免打开收费功能弹窗时仍读到旧套餐。 */
export const syncLicenseStatus = (status: LicenseStatus): void => {
  cachedStatus = status;
  notifyNativeLicenseChanged();
  window.dispatchEvent(new Event('xianyu:license-changed'));
};

/** 实时读取并缓存本机授权状态，用于点击收费功能前的最终复核。 */
export const refreshLicenseStatus = async (): Promise<LicenseStatus> => {
  const next = await getLicenseStatus();
  cachedStatus = next;
  return next;
};

/** 读取并缓存本机授权状态；授权变化事件会刷新缓存。 */
export const useLicense = (): LicenseStatus | null => {
  const [status, setStatus] = useState<LicenseStatus | null>(cachedStatus);

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      getLicenseStatus().then(next => {
        cachedStatus = next;
        if (active) setStatus(next);
      }).catch(() => {
        if (active) setStatus(cachedStatus);
      });
    };
    const onLicenseEvent = (): void => {
      notifyNativeLicenseChanged();
      refresh();
    };
    refresh();
    window.addEventListener('xianyu:license-changed', onLicenseEvent);
    return () => {
      active = false;
      window.removeEventListener('xianyu:license-changed', onLicenseEvent);
    };
  }, []);

  return status;
};

/** 判断某项收费功能是否已由授权解锁，默认关闭。 */
export const hasPaidFeature = (status: LicenseStatus | null, feature: string): boolean => (
  status?.features?.[feature] === true
);

/** 打开「授权与套餐」弹窗。 */
export const openLicenseDialog = (): void => {
  window.dispatchEvent(new Event('xianyu:open-license'));
};

/** 通知原生壳刷新顶栏「免费版 / PRO / MAX」身份徽章。 */
export const notifyNativeLicenseChanged = (): void => {
  const bridge = (window as unknown as {
    XianyuStatus?: { onLicenseChanged?: () => void };
  }).XianyuStatus;
  bridge?.onLicenseChanged?.();
};

/** 免费版尝试开启收费功能时的统一提示；若有授权异常原因则直接展示，便于定位设备码或有效期问题。 */
export const showPaidFeatureHint = (featureName: string, problem?: string): void => {
  showToast(problem
    ? `授权未生效：${problem}（请在「更多 → 授权与套餐」核对授权码）`
    : `${featureName}属于 Pro / Max 商业版，请在「更多 → 授权与套餐」激活授权后使用`,
  problem ? 'error' : 'info', 3600);
};
