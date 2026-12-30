/** network 在独立安卓 App 内读取真实网络制式，桌面浏览器回退到 Network Information API。 */

/** NetworkKind 描述当前设备的网络制式分类。 */
export type NetworkKind = 'wifi' | 'cellular' | 'ethernet' | 'offline' | 'unknown';

/** NetworkInfo 描述当前网络类型与适合直接展示的简短文案。 */
export interface NetworkInfo {
  /** kind 表示网络分类，用于选择对应图标。 */
  kind: NetworkKind;
  /** label 表示直接展示给用户的短标签，如 WiFi / 4G / 流量。 */
  label: string;
}

/** NativeStatusNetworkBridge 声明原生状态桥新增的网络查询方法。 */
interface NativeStatusNetworkBridge {
  /** networkType 返回 JSON 格式的当前网络类型。 */
  networkType?: () => string;
}

/** DEFAULT_NETWORK 表示尚未取得网络信息时的兜底展示。 */
export const DEFAULT_NETWORK: NetworkInfo = { kind: 'unknown', label: '网络' };

/** parseNetworkInfo 把原生或浏览器返回的数据规范化为展示模型，非法数据回退到兜底值。 */
const parseNetworkInfo = (raw: unknown): NetworkInfo => {
  if (typeof raw === 'string') {
    try {
      return parseNetworkInfo(JSON.parse(raw));
    } catch {
      return DEFAULT_NETWORK;
    }
  }
  if (!raw || typeof raw !== 'object') return DEFAULT_NETWORK;
  const data = raw as { kind?: unknown; label?: unknown; type?: unknown };
  const kind = typeof data.kind === 'string' ? data.kind : typeof data.type === 'string' ? data.type : '';
  const normalized: NetworkKind =
    kind === 'wifi' || kind === 'cellular' || kind === 'ethernet' || kind === 'offline' || kind === 'unknown'
      ? kind
      : kind === 'none'
        ? 'offline'
        : 'unknown';
  const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : (
    normalized === 'wifi' ? 'WiFi'
      : normalized === 'cellular' ? '流量'
        : normalized === 'ethernet' ? '有线'
          : normalized === 'offline' ? '离线' : '网络'
  );
  return { kind: normalized, label };
};

/** nativeNetworkBridge 安全读取原生状态桥，非独立 App 环境返回 null。 */
const nativeNetworkBridge = (): NativeStatusNetworkBridge | null => {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { XianyuStatus?: NativeStatusNetworkBridge }).XianyuStatus;
  return bridge && typeof bridge.networkType === 'function' ? bridge : null;
};

/** readNetworkType 同步读取当前手机网络类型，优先使用原生 ConnectivityManager。 */
export const readNetworkType = (): NetworkInfo => {
  const bridge = nativeNetworkBridge();
  if (bridge?.networkType) {
    try {
      const info = parseNetworkInfo(bridge.networkType());
      if (info.kind !== 'unknown') return info;
    } catch {
      // 原生桥异常时继续尝试浏览器接口。
    }
  }
  if (typeof navigator === 'undefined') return DEFAULT_NETWORK;
  const connection = (navigator as unknown as { connection?: { type?: string; effectiveType?: string } }).connection;
  if (connection?.type === 'wifi') return { kind: 'wifi', label: 'WiFi' };
  if (connection?.type === 'cellular') return { kind: 'cellular', label: '流量' };
  if (connection?.type === 'ethernet') return { kind: 'ethernet', label: '有线' };
  if (connection?.type === 'none') return { kind: 'offline', label: '离线' };
  if (navigator.onLine === false) return { kind: 'offline', label: '离线' };
  return DEFAULT_NETWORK;
};

/** onNetworkTypeChange 订阅 WiFi / 流量实时切换，返回解除订阅函数。 */
export const onNetworkTypeChange = (callback: (info: NetworkInfo) => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const host = window as unknown as { XianyuNetworkCallback?: (json: string) => void };
  const previous = host.XianyuNetworkCallback;
  const nativeUpdate = (json: string) => callback(parseNetworkInfo(json));
  host.XianyuNetworkCallback = nativeUpdate;
  const browserUpdate = () => callback(readNetworkType());
  window.addEventListener('online', browserUpdate);
  window.addEventListener('offline', browserUpdate);
  const connection = (navigator as unknown as { connection?: { addEventListener?: (event: string, listener: () => void) => void; removeEventListener?: (event: string, listener: () => void) => void } }).connection;
  connection?.addEventListener?.('change', browserUpdate);
  return () => {
    if (host.XianyuNetworkCallback === nativeUpdate) host.XianyuNetworkCallback = previous;
    window.removeEventListener('online', browserUpdate);
    window.removeEventListener('offline', browserUpdate);
    connection?.removeEventListener?.('change', browserUpdate);
  };
};
