/** adminRemember 仅在本机回环地址下记住管理员登录凭据，避免误点退出后反复手输密码。 */
const REMEMBER_KEY = 'xhy_admin_remember_v1';

/** RememberedAdmin 是保存在本机的管理员凭据与记忆开关。 */
export interface RememberedAdmin {
  /** username 是管理员账号。 */
  username: string;
  /** password 是管理员密码。 */
  password: string;
  /** remember 表示用户是否选择记住凭据，默认 true。 */
  remember: boolean;
}

/** NativeStatusBridge 描述独立安卓 App 注入的原生桥接方法。 */
interface NativeStatusBridge {
  /** onAdminCredentials 把记住的管理员凭据同步给原生层的本地服务客户端。 */
  onAdminCredentials?: (username: string, password: string) => void;
}

/** isLocalLoopback 判断当前后台是否运行在本机独立 App 内。 */
export const isLocalLoopback = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === '127.0.0.1' || host === 'localhost';
};

/** readRememberedAdmin 读取本机已记住的管理员凭据；损坏或不存在时返回 null。 */
export const readRememberedAdmin = (): RememberedAdmin | null => {
  try {
    const raw = window.localStorage.getItem(REMEMBER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.username !== 'string' || typeof obj.password !== 'string') return null;
    return { username: obj.username, password: obj.password, remember: obj.remember !== false };
  } catch {
    return null;
  }
};

/** saveRememberedAdmin 保存凭据到本机并同步给原生本地服务客户端。 */
export const saveRememberedAdmin = (username: string, password: string): void => {
  try {
    window.localStorage.setItem(REMEMBER_KEY, JSON.stringify({ username, password, remember: true }));
  } catch {
    /* 浏览器禁用存储时仅当前会话有效，不影响登录流程。 */
  }
  try {
    const bridge = (window as unknown as { XianyuStatus?: NativeStatusBridge }).XianyuStatus;
    bridge?.onAdminCredentials?.(username, password);
  } catch {
    /* 非独立 App 环境不存在原生桥。 */
  }
};

/** clearRememberedAdmin 清除本机记住的凭据，并通知原生停止复用自定义密码。 */
export const clearRememberedAdmin = (): void => {
  try {
    window.localStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* 浏览器禁用存储时忽略。 */
  }
  try {
    const bridge = (window as unknown as { XianyuStatus?: NativeStatusBridge }).XianyuStatus;
    bridge?.onAdminCredentials?.('', '');
  } catch {
    /* 非独立 App 环境不存在原生桥。 */
  }
};
