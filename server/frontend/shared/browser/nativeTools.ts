/** nativeTools 仅在独立安卓 App 内提供原生工具桥，桌面浏览器不展示原生工具入口。 */

/** NativeBackupState 描述自动备份的当前开关、周期与上次备份时间。 */
export interface NativeBackupState {
  /** enabled 表示自动备份是否开启。 */
  enabled: boolean;
  /** days 是自动备份周期（天）。 */
  days: number;
  /** lastAt 是上次备份完成时间戳（毫秒），0 表示尚未备份。 */
  lastAt: number;
}

/** NativeToolsBridge 描述独立安卓 App 注入的原生工具桥接方法。 */
interface NativeToolsBridge {
  /** updateAvailable 返回静默检查缓存的新版本号，无新版时为空字符串。 */
  updateAvailable?: () => string;
  /** backupState 返回自动备份状态的 JSON 字符串。 */
  backupState?: () => string;
  /** open 按入口标识打开对应的原生工具、备份或设置页面。 */
  open?: (key: string) => void;
}

/** nativeTools 安全读取原生工具桥，非独立 App 环境返回 null。 */
export const nativeTools = (): NativeToolsBridge | null => {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { XianyuTools?: NativeToolsBridge }).XianyuTools;
  return bridge && typeof bridge.open === 'function' ? bridge : null;
};

/** readNativeUpdateAvailable 读取原生缓存的新版本号；无新版本或桥不可用时返回空字符串。 */
export const readNativeUpdateAvailable = (): string => {
  const bridge = nativeTools();
  if (!bridge || typeof bridge.updateAvailable !== 'function') return '';
  try {
    return String(bridge.updateAvailable() || '');
  } catch {
    return '';
  }
};

/** readNativeBackupState 读取自动备份状态；桥不可用或数据损坏时返回 null。 */
export const readNativeBackupState = (): NativeBackupState | null => {
  const bridge = nativeTools();
  if (!bridge || typeof bridge.backupState !== 'function') return null;
  try {
    const parsed: unknown = JSON.parse(bridge.backupState() || '{}');
    if (!parsed || typeof parsed !== 'object') return null;
    const data = parsed as Partial<NativeBackupState>;
    return {
      enabled: data.enabled === true,
      days: typeof data.days === 'number' && data.days > 0 ? data.days : 7,
      lastAt: typeof data.lastAt === 'number' ? data.lastAt : 0,
    };
  } catch {
    return null;
  }
};

/** openNativeTool 调用原生入口；桥不可用时返回 false。 */
export const openNativeTool = (key: string): boolean => {
  const bridge = nativeTools();
  if (!bridge || typeof bridge.open !== 'function') return false;
  try {
    bridge.open(key);
    return true;
  } catch {
    return false;
  }
};
