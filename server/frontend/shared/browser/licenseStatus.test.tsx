// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { del, get, post } from '../http/client';
import { refreshLicenseStatus, syncLicenseStatus, useLicense } from './licenseStatus';
import type { LicenseStatus } from './licenseStatus';

vi.mock('../http/client', /* 当前回调处理用户交互或异步状态变化。 */ () => ({
  get: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
}));

/** freeStatus 表示未激活时的免费版授权状态。 */
const freeStatus: LicenseStatus = {
  plan: 'free',
  plan_name: '免费版',
  active: false,
  licensed: false,
  max_accounts: 1,
  account_limit: 1,
  account_count: 0,
  device_code: 'XY-AAAA-BBBB-CCCC-DDDD',
  expires_text: '永久有效',
  features: { auto_tasks: false, ai: false },
};

/** proStatus 表示激活 Pro 后的授权状态。 */
const proStatus: LicenseStatus = {
  ...freeStatus,
  plan: 'pro',
  plan_name: 'Pro 版',
  active: true,
  licensed: true,
  max_accounts: 10,
  account_limit: 10,
  features: { auto_tasks: true, ai: true },
};

afterEach(/* 当前回调处理用户交互或异步状态变化。 */ () => {
  vi.clearAllMocks();
  delete (window as unknown as { XianyuStatus?: unknown }).XianyuStatus;
});

describe('license status synchronization', /* 当前回调处理用户交互或异步状态变化。 */ () => {
  test('syncLicenseStatus refreshes cached plan immediately after activation', /* 当前回调验证授权后立即同步缓存。 */ async () => {
    // activePlan 表示后端当前生效套餐，激活后切换为 pro。
    let activePlan: LicenseStatus = freeStatus;
    vi.mocked(get).mockImplementation(/* 当前回调处理用户交互或异步状态变化。 */ async () => activePlan);
    vi.mocked(post).mockResolvedValue(proStatus);
    vi.mocked(del).mockResolvedValue(freeStatus);

    const hook = renderHook(/* 当前回调处理用户交互或异步状态变化。 */ () => useLicense());
    await waitFor(/* 当前回调等待加载完成。 */ () => expect(hook.result.current?.plan).toBe('free'));

    activePlan = proStatus;
    act(/* 当前回调模拟授权激活成功后的状态同步。 */ () => syncLicenseStatus(proStatus));
    await waitFor(/* 当前回调等待订阅组件同步到 Pro。 */ () => expect(hook.result.current?.plan).toBe('pro'));
    expect(hook.result.current?.features.auto_tasks).toBe(true);
  });

  test('refreshLicenseStatus rechecks backend before paid feature click', /* 当前回调验证点击前实时复核。 */ async () => {
    // activePlan 表示后端当前生效套餐。
    let activePlan: LicenseStatus = freeStatus;
    vi.mocked(get).mockImplementation(/* 当前回调处理用户交互或异步状态变化。 */ async () => activePlan);

    const first = await refreshLicenseStatus();
    expect(first.features.auto_tasks).toBe(false);

    activePlan = proStatus;
    const second = await refreshLicenseStatus();
    expect(second.features.auto_tasks).toBe(true);
  });
});
