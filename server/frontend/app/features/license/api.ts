// LicenseStatus 是后端返回的离线授权状态与账号用量。
export interface LicenseStatus {
  // plan 是当前生效套餐：free / pro / max。
  plan: 'free' | 'pro' | 'max';
  // plan_name 是套餐中文名。
  plan_name: string;
  // active 表示当前是否有有效授权。
  active: boolean;
  // licensed 与 active 同义。
  licensed: boolean;
  // max_accounts 是当前套餐允许的账号数量。
  max_accounts: number;
  // account_limit 与 max_accounts 相同。
  account_limit: number;
  // account_count 是当前已有账号数量。
  account_count: number;
  // device_code 是本机设备码，用于联系作者签发授权。
  device_code: string;
  // holder 是授权持有人备注。
  holder?: string;
  // license_id 是授权单号。
  license_id?: string;
  // issued_at 是签发时间（Unix 秒）。
  issued_at?: number;
  // expires_at 是到期时间（Unix 秒），0 表示永久。
  expires_at?: number;
  // expires_text 是到期时间的中文展示。
  expires_text: string;
  // features 是功能开关映射。
  features: Record<string, boolean>;
  // problem 是授权码不可用时的原因。
  problem?: string;
}

// readLicenseError 从统一错误响应里取出可展示的中文消息。
const readLicenseError = async (response: Response, fallback: string): Promise<string> => {
  const data: unknown = await response.json().catch(() => ({}));
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    const message = record.error ?? record.message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
};

// getLicenseStatus 读取当前设备的授权状态与账号用量。
export const getLicenseStatus = async (signal?: AbortSignal): Promise<LicenseStatus> => {
  const response = await fetch('/api/v1/license', { credentials: 'same-origin', signal });
  if (!response.ok) {
    throw new Error(await readLicenseError(response, '读取授权状态失败'));
  }
  return (await response.json()) as LicenseStatus;
};

// activateLicense 提交授权码并返回激活后的授权状态。
export const activateLicense = async (code: string, signal?: AbortSignal): Promise<LicenseStatus> => {
  const response = await fetch('/api/v1/license/activate', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
    signal,
  });
  if (!response.ok) {
    throw new Error(await readLicenseError(response, '激活授权失败'));
  }
  return (await response.json()) as LicenseStatus;
};

// clearLicense 移除本机授权并回落免费版。
export const clearLicense = async (signal?: AbortSignal): Promise<LicenseStatus> => {
  const response = await fetch('/api/v1/license', { method: 'DELETE', credentials: 'same-origin', signal });
  if (!response.ok) {
    throw new Error(await readLicenseError(response, '移除授权失败'));
  }
  return (await response.json()) as LicenseStatus;
};
