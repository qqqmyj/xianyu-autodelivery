import React,{ useEffect,useState } from 'react';
import ThemeToggle from '../../shared/ui/ThemeToggle';
import WallpaperDialog from './WallpaperDialog';
import AIModelSettingsModal from '../features/accounts/components/AIModelSettingsModal';
import AIDiagnosticModal from '../features/accounts/components/AIDiagnosticModal';
import { clearRememberedAdmin, readRememberedAdmin, saveRememberedAdmin } from '../../shared/browser/adminRemember';
import { nativeWallpaper } from '../../shared/browser/wallpaper';
import type { ThemePreference } from '../../shared/browser/themePreference';
import type { LucideIcon } from 'lucide-react';
import {
  Activity, Bell, Bot, CreditCard, GitCommitHorizontal, Image as ImageIcon, KeyRound, LogOut,
  MessageCircleMore, MoreHorizontal, PackagePlus, ShoppingBag, Users, X, Zap,
} from 'lucide-react';

/** MobileNavBuildInfo 描述移动端底部导航展示的公开构建版本信息。 */
export interface MobileNavBuildInfo {
  /** version 是当前服务构建版本，只用于界面展示，不参与任何业务判断。 */
  version: string;
  /** commit 是当前服务提交标识，用于在版本旁展示可追溯的构建来源。 */
  commit: string;
}

/** MobileNavProps 描述移动端底部主导航和“更多”抽屉所需的导航、权限与会话回调。 */
export interface MobileNavProps {
  /** activeTab 表示当前展示的业务页面标识，用于高亮对应主入口或“更多”入口。 */
  activeTab: string;
  /** isAdmin 表示当前会话是否拥有管理员权限，决定抽屉是否展示系统与日志入口。 */
  isAdmin: boolean;
  /** buildInfo 是应用壳读取的公开构建版本，只在抽屉底部展示。 */
  buildInfo: MobileNavBuildInfo;
  /** hasUnreadChatMessage 表示在线聊天仍有未读消息，聊天主入口据此展示红点。 */
  hasUnreadChatMessage?: boolean;
  /** onNavigate 由已登录应用壳提供，负责切换业务页面并同步浏览器路由。 */
  onNavigate: (tab: string) => void;
  /** onLogout 负责注销当前会话并清理认证状态。 */
  onLogout: () => void;
  /** themePreference 是当前主题偏好；与 onCycleTheme 同时提供时抽屉展示主题切换入口。 */
  themePreference?: ThemePreference;
  /** onCycleTheme 循环切换主题偏好。 */
  onCycleTheme?: () => void;
}

/** MobileNavItem 描述一个移动端导航入口的稳定标识、中文标签和图标。 */
interface MobileNavItem {
  /** id 是传给 onNavigate 的业务页面标识，必须与页面组合器的页面标识保持一致。 */
  id: string;
  /** label 是按钮展示和读屏使用的中文名称。 */
  label: string;
  /** icon 是入口使用的 lucide 图标组件。 */
  icon: LucideIcon;
}

/** mobilePrimaryNavItems 是移动端常驻的五个主入口，与桌面端开源核心完全一致。 */
const mobilePrimaryNavItems: MobileNavItem[] = [
  { id: 'chat', label: '聊天', icon: MessageCircleMore },
  { id: 'rules', label: '回复发货', icon: Zap },
  { id: 'cards', label: '库存', icon: CreditCard },
  { id: 'accounts', label: '账号', icon: Users },
  { id: 'more', label: '更多', icon: MoreHorizontal },
];

/** mobileMoreNavItems 是“更多”抽屉中的次级业务入口（仅保留实际存在的开源页面）。 */
const mobileMoreNavItems: MobileNavItem[] = [
  { id: 'orders', label: '订单管理', icon: ShoppingBag },
  { id: 'items', label: '商品管理', icon: PackagePlus },
  { id: 'feishu', label: '飞书提醒', icon: Bell },
];

/** mobileAdminNavItems 开源版已物理移除管理员系统设置页，保持空数组避免死链。 */
const mobileAdminNavItems: MobileNavItem[] = [];

/** MobileNav 在 lg 以下渲染固定底部主导航，并通过“更多”底部抽屉承载次级页面入口。 */
const MobileNav: React.FC<MobileNavProps> = ({
  activeTab,
  isAdmin,
  buildInfo,
  hasUnreadChatMessage = false,
  themePreference,
  onCycleTheme,
  onNavigate,
  onLogout,
}) => {
  /** moreOpen 表示“更多”底部抽屉是否展开；它属于短暂 UI 状态，不写入服务端或持久化存储。 */
  const [moreOpen, setMoreOpen] = useState(false);
  /** logoutConfirm 表示是否展示退出二次确认，防止误点后被迫重新输密码。 */
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  /** clearRemembered 表示确认退出时是否一并清除本机记住的账号密码。 */
  const [clearRemembered, setClearRemembered] = useState(false);
  /** passwordOpen 表示是否展示修改登录密码弹窗。 */
  const [passwordOpen, setPasswordOpen] = useState(false);
  /** currentPassword 是改密表单中确认身份的现有密码。 */
  const [currentPassword, setCurrentPassword] = useState('');
  /** newPassword 是改密表单中输入的新密码。 */
  const [newPassword, setNewPassword] = useState('');
  /** confirmPassword 是改密表单中再次输入的新密码。 */
  const [confirmPassword, setConfirmPassword] = useState('');
  /** passwordError 保存改密校验或服务端返回的错误提示。 */
  const [passwordError, setPasswordError] = useState('');
  /** passwordSaving 表示改密请求是否正在进行，避免重复提交。 */
  const [passwordSaving, setPasswordSaving] = useState(false);
  /** wallpaperOpen 表示是否展示自定义壁纸设置弹窗。 */
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  /** aiModelOpen 表示是否展示 AI 大模型接入设置弹窗。 */
  const [aiModelOpen, setAiModelOpen] = useState(false);
  /** aiDiagnosticOpen 表示是否展示 AI 回复诊断弹窗。 */
  const [aiDiagnosticOpen, setAiDiagnosticOpen] = useState(false);
  /** wallpaperSupported 表示当前是否运行在提供壁纸桥的独立 App 内。 */
  const [wallpaperSupported] = useState(/* initialSupported 只在挂载时检测原生壁纸桥。 */ () => nativeWallpaper() !== null);
  /** sheetItems 是当前权限下抽屉可见的次级入口；管理员额外获得系统设置与运行日志。 */
  const sheetItems = isAdmin ? [...mobileMoreNavItems, ...mobileAdminNavItems] : mobileMoreNavItems;
  /** sheetItemIDs 保存抽屉内全部页面标识，用于让“更多”主入口在次级页面保持高亮。 */
  const sheetItemIDs = sheetItems.map(/* item 是当前抽屉入口，用于提取其业务页面标识。 */ item => item.id);
  /** moreActive 表示当前页面属于抽屉入口或抽屉正在展开，“更多”入口据此使用品牌色高亮。 */
  const moreActive = moreOpen || sheetItemIDs.includes(activeTab);
  /** displayVersion 沿用侧边栏格式：标准三段版本加 v 前缀，其余构建标识原样展示。 */
  const displayVersion = /^\d+\.\d+\.\d+$/.test(buildInfo.version) ? `v${buildInfo.version}` : buildInfo.version;

  /** handleToggleMore 由“更多”主入口点击触发，切换底部抽屉的展开状态。 */
  const handleToggleMore = (): void => {
    setMoreOpen(/* currentOpen 是切换前的抽屉状态，新状态与其相反。 */ currentOpen => !currentOpen);
  };

  /** handleCloseMore 由遮罩、关闭按钮或 Escape 触发，收起抽屉但保留当前页面不变。 */
  const handleCloseMore = (): void => {
    setMoreOpen(false);
  };

  /** handleNavigate 由主入口或抽屉条目点击触发，先收起抽屉再交给应用壳切换页面。 */
  const handleNavigate = (tab: string): void => {
    setMoreOpen(false);
    onNavigate(tab);
  };

  /** handleLogout 由二次确认弹窗触发，按需清除记住的凭据、收起抽屉后注销会话。 */
  const handleLogout = (): void => {
    if (clearRemembered) clearRememberedAdmin();
    setLogoutConfirm(false);
    setClearRemembered(false);
    setMoreOpen(false);
    onLogout();
  };

  /** handleLogoutClick 打开二次确认，避免误点直接退出。 */
  const handleLogoutClick = (): void => {
    setClearRemembered(false);
    setLogoutConfirm(true);
  };

  /** hasRememberedAdmin 表示本机已保存管理员凭据，用于确认弹窗展示清除选项。 */
  const savedAdmin = readRememberedAdmin();
  const hasRememberedAdmin = Boolean(savedAdmin?.remember && savedAdmin?.password);

  /** handleOpenPassword 打开改密弹窗；本机已记住密码时自动预填当前密码，减少手输。 */
  const handleOpenPassword = (): void => {
    setCurrentPassword(savedAdmin?.remember ? savedAdmin.password : '');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
    setMoreOpen(false);
    setPasswordOpen(true);
  };

  /** handleChangePassword 提交新密码，成功后同步本机记住的凭据并重新建立会话。 */
  const handleChangePassword = async (): Promise<void> => {
    if (passwordSaving) return;
    if (newPassword.length < 5) {
      setPasswordError('新密码至少需要 5 个字符');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致');
      return;
    }
    if (!currentPassword) {
      setPasswordError('请输入当前密码');
      return;
    }
    setPasswordSaving(true);
    setPasswordError('');
    try {
      /** response 是后端修改密码接口的 HTTP 响应。 */
      const response = await fetch('/api/v1/session/password', {
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });
      /** data 是后端返回的 JSON 响应体，解析失败时按空对象处理。 */
      const data: unknown = await response.json().catch(/* fallback 忽略响应体解析异常。 */ () => ({}));
      /** result 把 JSON 响应体收敛为可读取的字典，便于提取成功标记与错误文案。 */
      const result = data && typeof data === 'object' ? data as Record<string, unknown> : {};
      if (!response.ok || result.success !== true) {
        /** detail 是展示给用户的失败原因，优先使用后端返回的具体提示。 */
        const detail = typeof result.message === 'string' ? result.message : `修改失败（${response.status}）`;
        setPasswordError(detail);
        return;
      }
      saveRememberedAdmin(savedAdmin?.username || 'admin', newPassword);
      setPasswordOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onLogout();
    } catch {
      setPasswordError('无法连接本地服务，请稍后重试');
    } finally {
      setPasswordSaving(false);
    }
  };

  useEffect(/* effect 在抽屉展开时监听全局 Escape 按键，关闭或卸载时移除监听。 */ () => {
    if (!moreOpen) return;
    /** handleKeyDown 接收全局按键事件，只在 Escape 时收起抽屉，其他按键保持页面行为。 */
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (wallpaperOpen) setWallpaperOpen(false);
      else if (logoutConfirm) setLogoutConfirm(false);
      else if (passwordOpen) setPasswordOpen(false);
      else setMoreOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return /* cleanup 移除本轮抽屉的全局按键监听，避免关闭后继续响应 Escape。 */ () => window.removeEventListener('keydown', handleKeyDown);
  }, [moreOpen, logoutConfirm, passwordOpen, wallpaperOpen]);

  return (
    <>
      <nav
        aria-label="移动端主导航"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line/80 bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgb(var(--color-slate-900)/0.06)] backdrop-blur-xl lg:hidden"
      >
        <div className="flex h-[var(--mobile-nav-height)] items-stretch gap-0.5 px-1.5">
          {mobilePrimaryNavItems.map(/* item 是当前渲染的底部主入口。 */ item => {
            /** active 表示当前入口是否对应当前页面；“更多”入口在抽屉页面保持高亮。 */
            const active = item.id === 'more' ? moreActive : activeTab === item.id;
            /** Icon 渲染当前入口的 lucide 图标组件。 */
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                aria-haspopup={item.id === 'more' ? 'dialog' : undefined}
                aria-expanded={item.id === 'more' ? moreOpen : undefined}
                onClick={/* 用户点击主入口时直接导航，点击“更多”则切换抽屉。 */ () => {
                  if (item.id === 'more') {
                    handleToggleMore();
                    return;
                  }
                  handleNavigate(item.id);
                }}
                className={`mobile-nav-item relative flex h-full min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${active ? 'text-ink' : 'text-muted hover:text-ink'}`}
              >
                <span className={`relative flex h-7 w-11 items-center justify-center rounded-full transition-colors ${active ? 'bg-brand/10 text-brand' : ''}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {item.id === 'chat' && hasUnreadChatMessage && (
                    <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-danger-500" role="status" aria-label="在线聊天有未读消息" />
                  )}
                </span>
                <span className={`text-[11px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title">
          {/* 半透明遮罩独立成层，点击只关闭抽屉，不把事件传给底层导航或业务页面。 */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            data-testid="mobile-nav-backdrop"
            aria-hidden="true"
            onClick={handleCloseMore}
          />
          {/* 抽屉从底部出现并在内容超高时自身滚动；不锁定页面滚动，也不影响桌面布局。 */}
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl animate-slide-up">
            <div className="mx-auto flex max-w-2xl flex-col">
              <div className="flex items-start justify-between gap-4 px-5 pt-4">
                <div className="min-w-0">
                  <h2 id="mobile-more-title" className="text-base font-black tracking-tight text-ink">更多功能</h2>
                  <p className="mt-1 text-xs font-medium text-muted">选择需要前往的页面，当前页面内容不会被清除。</p>
                </div>
                <button
                  type="button"
                  aria-label="关闭更多导航"
                  onClick={handleCloseMore}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-subtle hover:text-ink"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 px-4 py-4">
                {sheetItems.map(/* item 是当前权限下可见的抽屉入口。 */ item => {
                  /** active 表示抽屉入口是否对应当前页面。 */
                  const active = activeTab === item.id;
                  /** Icon 渲染当前抽屉入口的 lucide 图标组件。 */
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={/* 用户选择抽屉入口后关闭抽屉并导航到对应页面。 */ () => handleNavigate(item.id)}
                      className={`flex min-h-[44px] flex-col items-center justify-center gap-1.5 rounded-xl px-2 py-3 text-xs font-bold transition-colors ${active ? 'bg-brand/10 text-brand' : 'bg-surface-subtle text-ink hover:bg-brand/5 hover:text-brand'}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {themePreference && onCycleTheme && (
                <div className="px-4 pb-3">
                  <ThemeToggle
                    preference={themePreference}
                    onCycle={onCycleTheme}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 text-ink transition-colors hover:bg-brand/5 hover:text-brand"
                  />
                </div>
              )}

              <div className="px-4 pb-3">
                <button
                  type="button"
                  onClick={/* openAIModel 收起抽屉并打开大模型接入面板。 */ () => {
                    setMoreOpen(false);
                    setAiModelOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 text-sm font-medium text-ink transition-colors hover:bg-brand/5 hover:text-brand"
                >
                  <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
                  AI 大模型接入
                </button>
              </div>

              <div className="px-4 pb-3">
                <button
                  type="button"
                  onClick={/* openAIDiagnostic 收起抽屉并打开 AI 回复诊断面板。 */ () => {
                    setMoreOpen(false);
                    setAiDiagnosticOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 text-sm font-medium text-ink transition-colors hover:bg-brand/5 hover:text-brand"
                >
                  <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
                  AI 回复诊断
                </button>
              </div>

              {wallpaperSupported && (
                <div className="px-4 pb-3">
                  <button
                    type="button"
                    onClick={/* openWallpaper 收起抽屉并打开壁纸设置面板。 */ () => {
                      setMoreOpen(false);
                      setWallpaperOpen(true);
                    }}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 text-sm font-medium text-ink transition-colors hover:bg-brand/5 hover:text-brand"
                  >
                    <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    自定义壁纸
                  </button>
                </div>
              )}

              <div className="px-4 pb-3">
                <button
                  type="button"
                  onClick={handleOpenPassword}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 text-sm font-medium text-ink transition-colors hover:bg-brand/5 hover:text-brand"
                >
                  <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  修改登录密码
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-line/70 px-5 pb-4 pt-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-muted">
                    <GitCommitHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    运行版本
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="truncate font-mono text-xs font-bold text-ink">{displayVersion}</span>
                    <span className="truncate font-mono text-[10px] text-muted">{buildInfo.commit}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-muted transition-colors hover:bg-danger-50 hover:text-danger-600"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  退出登录
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {logoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-5 lg:hidden" role="alertdialog" aria-modal="true" aria-labelledby="mobile-logout-title">
          <div className="absolute inset-0 bg-black/45" aria-hidden="true" onClick={/* logoutBackdrop 点击遮罩仅收起退出确认弹窗。 */ () => setLogoutConfirm(false)} />
          <div className="relative w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <h3 id="mobile-logout-title" className="text-base font-bold text-ink">确认退出登录？</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              {hasRememberedAdmin
                ? '已记住本机账号密码，退出后会自动重新进入后台，无需手输；若要彻底退出请勾选下方选项。'
                : '退出后需要重新输入管理员账号密码登录。可在登录页勾选「记住本机账号密码」免去手输。'}
            </p>
            {hasRememberedAdmin ? (
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-muted">
                <input
                  checked={clearRemembered}
                  className="h-4 w-4 rounded"
                  onChange={/* clearRememberedChange 记录确认退出时是否清除本机记住的凭据。 */ event => setClearRemembered(event.target.checked)}
                  style={{ accentColor: 'rgb(var(--color-brand))' }}
                  type="checkbox"
                />
                <span>同时清除本机记住的账号密码</span>
              </label>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={/* cancelLogout 取消退出并保留当前会话。 */ () => setLogoutConfirm(false)}
                className="min-h-[40px] rounded-xl bg-surface-subtle px-4 text-sm font-medium text-ink"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[40px] rounded-xl bg-danger-600 px-4 text-sm font-bold text-white"
              >
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}

      {passwordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-5 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-password-title">
          <div className="absolute inset-0 bg-black/45" aria-hidden="true" onClick={/* passwordBackdrop 点击遮罩仅收起改密弹窗。 */ () => setPasswordOpen(false)} />
          <div className="relative w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <h3 id="mobile-password-title" className="text-base font-bold text-ink">修改登录密码</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              修改后自动保存本机登录凭据，原生工具与后台会同步使用新密码；至少 5 个字符。
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-xs font-medium text-muted">当前密码</span>
                <input
                  autoComplete="current-password"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface-subtle px-3 text-sm text-ink outline-none focus:border-brand"
                  onChange={/* currentPasswordChange 只更新改密表单中的当前密码输入。 */ event => setCurrentPassword(event.target.value)}
                  placeholder="请输入当前密码"
                  type="password"
                  value={currentPassword}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-muted">新密码（至少 5 位，如 admin）</span>
                <input
                  autoComplete="new-password"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface-subtle px-3 text-sm text-ink outline-none focus:border-brand"
                  onChange={/* newPasswordChange 只更新改密表单中的新密码输入。 */ event => setNewPassword(event.target.value)}
                  placeholder="请输入新密码"
                  type="password"
                  value={newPassword}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-muted">确认新密码</span>
                <input
                  autoComplete="new-password"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-line bg-surface-subtle px-3 text-sm text-ink outline-none focus:border-brand"
                  onChange={/* confirmPasswordChange 只更新改密表单中的确认密码输入。 */ event => setConfirmPassword(event.target.value)}
                  placeholder="再次输入新密码"
                  type="password"
                  value={confirmPassword}
                />
              </label>
            </div>
            {passwordError ? <p className="mt-3 text-xs font-medium text-danger-600" role="alert">{passwordError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={/* cancelPassword 放弃本次改密并收起弹窗。 */ () => setPasswordOpen(false)}
                className="min-h-[40px] rounded-xl bg-surface-subtle px-4 text-sm font-medium text-ink"
              >
                取消
              </button>
              <button
                disabled={passwordSaving}
                type="button"
                onClick={handleChangePassword}
                className="min-h-[40px] rounded-xl bg-brand px-4 text-sm font-bold text-white disabled:opacity-60"
              >
                {passwordSaving ? '保存中…' : '确认修改'}
              </button>
            </div>
          </div>
        </div>
      )}

      {wallpaperOpen && <WallpaperDialog onClose={/* closeWallpaper 收起壁纸设置面板。 */ () => setWallpaperOpen(false)} />}
      {aiModelOpen && <AIModelSettingsModal onClose={/* closeAIModel 收起大模型接入面板。 */ () => setAiModelOpen(false)} onOpenDiagnostic={() => setAiDiagnosticOpen(true)} />}
      {aiDiagnosticOpen && <AIDiagnosticModal onClose={() => setAiDiagnosticOpen(false)} onOpenModelSettings={() => setAiModelOpen(true)} />}
    </>
  );
};

export default MobileNav;
