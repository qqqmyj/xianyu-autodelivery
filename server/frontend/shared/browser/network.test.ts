// @vitest-environment jsdom
/** network 单测覆盖原生桥读取、浏览器回退与 WiFi / 流量实时切换回调。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onNetworkTypeChange,readNetworkType } from './network';

/** resetBridge 清理每个用例注入的原生桥与回调，避免互相污染。 */
const resetBridge = (): void => {
  const host = window as unknown as { XianyuStatus?: unknown; XianyuNetworkCallback?: unknown };
  delete host.XianyuStatus;
  delete host.XianyuNetworkCallback;
};

describe('network', () => {
  afterEach(resetBridge);

  it('优先读取原生网络制式：WiFi 与 4G 流量分别返回对应标签', () => {
    const host = window as unknown as { XianyuStatus?: { networkType: () => string } };
    host.XianyuStatus = { networkType: () => JSON.stringify({ kind: 'wifi', label: 'WiFi' }) };
    expect(readNetworkType()).toEqual({ kind: 'wifi', label: 'WiFi' });
    host.XianyuStatus = { networkType: () => JSON.stringify({ kind: 'cellular', label: '4G' }) };
    expect(readNetworkType()).toEqual({ kind: 'cellular', label: '4G' });
  });

  it('无原生桥时回退到浏览器 Network Information API', () => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { type: 'cellular' } });
    expect(readNetworkType()).toEqual({ kind: 'cellular', label: '流量' });
  });

  it('原生网络切换回调实时推送新制式，解除订阅后不再触发', () => {
    const host = window as unknown as { XianyuNetworkCallback?: (json: string) => void };
    const callback = vi.fn();
    const off = onNetworkTypeChange(callback);
    host.XianyuNetworkCallback?.(JSON.stringify({ kind: 'cellular', label: '5G' }));
    expect(callback).toHaveBeenCalledWith({ kind: 'cellular', label: '5G' });
    off();
    host.XianyuNetworkCallback?.(JSON.stringify({ kind: 'wifi', label: 'WiFi' }));
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
