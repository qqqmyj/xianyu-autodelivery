import React,{ useEffect,useRef,useState } from 'react';
import WallpaperDialog from './WallpaperDialog';
import NativeToolsPanel from './NativeToolsPanel';
import AIModelSettingsModal from '../features/accounts/components/AIModelSettingsModal';
import { clearRememberedAdmin, readRememberedAdmin, saveRememberedAdmin } from '../../shared/browser/adminRemember';
import { nativeWallpaper } from '../../shared/browser/wallpaper';
import {
  nativeTools, openNativeTool, readNativeBackupState, readNativeUpdateAvailable,
} from '../../shared/browser/nativeTools';
import type { NativeBackupState } from '../../shared/browser/nativeTools';
import type { ThemePreference } from '../../shared/browser/themePreference';
import type { LucideIcon } from 'lucide-react';
import {
  Bell, Bot, Check, ChevronRight, CreditCard, Image as ImageIcon, KeyRound, LogOut,
  MessageCircleMore, MoreHorizontal, PackagePlus, ShoppingBag, SunMoon, Users, X, Zap,
} from 'lucide-react';

/** themeOptions 是「显示」分段控件的主题选项，顺序对应界面从左到右。 */
const themeOptions: Array<{ value: ThemePreference; label: string; ariaLabel: string }> = [
  { value: 'system', label: '跟随系统', ariaLabel: '跟随系统' },
  { value: 'light', label: '浅色', ariaLabel: '浅色模式' },
  { value: 'dark', label: '深色', ariaLabel: '深色模式' },
  { value: 'wallpaper', label: '跟随壁纸', ariaLabel: '跟随壁纸' },
];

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
  /** themePreference 是当前主题偏好；与 onSelectTheme 同时提供时抽屉展示「显示」分段控件。 */
  themePreference?: ThemePreference;
  /** onSelectTheme 直接选中某个主题偏好（跟随系统 / 浅色 / 深色 / 跟随壁纸）。 */
  onSelectTheme?: (preference: ThemePreference) => void;
  /** glassSettings 是由应用壳按需加载的底栏玻璃设置组件；省略时抽屉不展示该项。 */
  glassSettings?: React.ComponentType;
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
  { id: 'feishu', label: '消息提醒', icon: Bell },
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
  onSelectTheme,
  glassSettings: GlassSettings,
  onNavigate,
  onLogout,
}) => {
  /** moreOpen 表示“更多”底部抽屉是否展开；它属于短暂 UI 状态，不写入服务端或持久化存储。 */
  const [moreOpen, setMoreOpen] = useState(false);
  /** sheetRef 指向抽屉面板，用于读取滚动位置并承载下拉手势。 */
  const sheetRef = useRef<HTMLDivElement | null>(null);
  /** sheetBackdropRef 指向抽屉遮罩，拖动时直接修改透明度实现跟手渐隐。 */
  const sheetBackdropRef = useRef<HTMLDivElement | null>(null);
  /** sheetDragRef 保存当前手势起点与状态；dragging 表示已被接管为下拉关闭。 */
  const sheetDragRef = useRef<{ startY: number; startTime: number; dragging: boolean; pointerId?: number; touchId?: number } | null>(null);
  /** sheetDragYRef 与抽屉 DOM 位移保持同步，供抬手速度判断读取最新值。 */
  const sheetDragYRef = useRef(0);
  /** sheetDragMovedRef 标记本次手势已产生位移，用于拦截抬手后的误触点击。 */
  const sheetDragMovedRef = useRef(false);
  /** sheetClosingRef 标记抽屉正在播放下滑关闭动画，期间忽略新手势。 */
  const sheetClosingRef = useRef(false);
  /** closeTimerRef 保存收起与回弹定时器，便于卸载时清理。 */
  const closeTimerRef = useRef<number | null>(null);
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
  /** wallpaperSupported 表示当前是否运行在提供壁纸桥的独立 App 内。 */
  const [wallpaperSupported] = useState(/* initialSupported 只在挂载时检测原生壁纸桥。 */ () => nativeWallpaper() !== null);
  /** nativeBridge 是独立 App 注入的原生工具桥；桌面浏览器为 null，不展示原生工具分区。 */
  const [nativeBridge] = useState(/* 原生工具桥只在挂载时检测一次，避免重复读取全局对象。 */ () => nativeTools());
  /** nativeUpdateAvailable 是原生静默检查缓存的新版本号，用于在抽屉内展示更新横幅与红点。 */
  const [nativeUpdateAvailable, setNativeUpdateAvailable] = useState(/* 初始值来自已缓存的新版本号。 */ () => readNativeUpdateAvailable());
  /** nativeBackupState 是自动备份的开关与周期状态，用于在磁贴上展示“每 N 天 / 已关闭”。 */
  const [nativeBackupState, setNativeBackupState] = useState<NativeBackupState | null>(/* 初始值来自原生备份状态桥。 */ () => readNativeBackupState());
  /** sheetItems 是当前权限下抽屉可见的次级入口；管理员额外获得系统设置与运行日志。 */
  const sheetItems = isAdmin ? [...mobileMoreNavItems, ...mobileAdminNavItems] : mobileMoreNavItems;
  /** sheetItemIDs 保存抽屉内全部页面标识，用于让“更多”主入口在次级页面保持高亮。 */
  const sheetItemIDs = sheetItems.map(/* item 是当前抽屉入口，用于提取其业务页面标识。 */ item => item.id);
  /** moreActive 表示当前页面属于抽屉入口或抽屉正在展开，“更多”入口据此使用品牌色高亮。 */
  const moreActive = moreOpen || sheetItemIDs.includes(activeTab);
  /** displayVersion 沿用侧边栏格式：标准三段版本加 v 前缀，其余构建标识原样展示。 */
  const displayVersion = /^\d+\.\d+\.\d+$/.test(buildInfo.version) ? `v${buildInfo.version}` : buildInfo.version;

  /** clearSheetTimer 清理尚未触发的收起或回弹定时器。 */
  const clearSheetTimer = (): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  /** paintSheetDrag 直接把下拉位移写到抽屉与遮罩，绕开 React 重渲染以保证跟手。 */
  const paintSheetDrag = (offset: number): void => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const clamped = Math.max(0, offset);
    sheet.style.transform = `translate3d(0, ${clamped}px, 0)`;
    const backdrop = sheetBackdropRef.current;
    if (backdrop) backdrop.style.opacity = String(Math.max(0.25, 1 - clamped / 340));
  };

  /** resetSheetDrag 把手势、内联样式与定时器恢复到展开态，抽屉打开或关闭后调用。 */
  const resetSheetDrag = (): void => {
    clearSheetTimer();
    sheetDragRef.current = null;
    sheetDragYRef.current = 0;
    sheetDragMovedRef.current = false;
    sheetClosingRef.current = false;
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.classList.remove('xhy-sheet-dragging');
      sheet.classList.remove('xhy-sheet-settling');
    }
    const backdrop = sheetBackdropRef.current;
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    }
  };

  /** beginSheetDrag 在确认下拉意图后接管手势：移除入场动画与过渡，让抽屉紧跟手指移动。 */
  const beginSheetDrag = (): void => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.classList.remove('animate-slide-up');
    sheet.classList.add('xhy-sheet-dragging');
    sheet.style.transition = 'none';
    sheet.style.transform = 'translate3d(0, 0px, 0)';
  };

  /** endSheetDrag 在抬手时按位移与速度决定关闭或回弹。 */
  const endSheetDrag = (elapsed: number): void => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const offset = sheetDragYRef.current;
    const velocity = offset / Math.max(1, elapsed);
    const backdrop = sheetBackdropRef.current;
    sheet.classList.remove('xhy-sheet-dragging');
    sheet.classList.add('xhy-sheet-settling');
    if (offset > 92 || velocity > 0.55) {
      sheetClosingRef.current = true;
      sheet.style.transition = 'transform 200ms cubic-bezier(0.32, 0.72, 0, 1)';
      sheet.style.transform = `translate3d(0, ${Math.max(window.innerHeight || 480, offset + 260)}px, 0)`;
      if (backdrop) {
        backdrop.style.transition = 'opacity 160ms ease-out';
        backdrop.style.opacity = '0';
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        resetSheetDrag();
        setMoreOpen(false);
      }, 200);
      return;
    }
    // 回弹：清空内联位移，由过渡动画从当前偏移平滑回到原位。
    sheet.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
    sheet.style.transform = '';
    if (backdrop) {
      backdrop.style.transition = 'opacity 200ms ease-out';
      backdrop.style.opacity = '';
    }
    sheetDragYRef.current = 0;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      const current = sheetRef.current;
      if (current) {
        current.style.transition = '';
        current.style.transform = '';
        current.classList.remove('xhy-sheet-settling');
      }
      const currentBackdrop = sheetBackdropRef.current;
      if (currentBackdrop) {
        currentBackdrop.style.transition = '';
        currentBackdrop.style.opacity = '';
      }
    }, 260);
  };

  /** handleToggleMore 由“更多”主入口点击触发，切换底部抽屉的展开状态。 */
  const handleToggleMore = (): void => {
    if (!moreOpen) resetSheetDrag();
    setMoreOpen(/* currentOpen 是切换前的抽屉状态，新状态与其相反。 */ currentOpen => !currentOpen);
  };

  /** handleCloseMore 由遮罩、关闭按钮或 Escape 触发，收起抽屉但保留当前页面不变。 */
  const handleCloseMore = (): void => {
    resetSheetDrag();
    setMoreOpen(false);
  };

  /** handleSheetPointerDown 记录鼠标或触控笔手势起点；触摸走原生 touch 监听以获得非被动 preventDefault。 */
  const handleSheetPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (sheetClosingRef.current || event.pointerType === 'touch') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    sheetDragRef.current = { pointerId: event.pointerId, startY: event.clientY, startTime: Date.now(), dragging: false };
    sheetDragMovedRef.current = false;
  };

  /** handleSheetPointerMove 在内容滚到顶部且向下拖动时接管手势，并实时写入位移。 */
  const handleSheetPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    /** start 是当前手势的起点记录；没有记录或指针不同则忽略。 */
    const start = sheetDragRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    /** delta 是相对起点的纵向位移，正值表示向下。 */
    const delta = event.clientY - start.startY;
    /** sheet 是抽屉滚动容器，读取 scrollTop 判断是否已到顶部。 */
    const sheet = sheetRef.current;
    if (!start.dragging) {
      if (delta > 6 && (!sheet || sheet.scrollTop <= 0)) {
        start.dragging = true;
        start.startTime = Date.now();
        sheetDragMovedRef.current = true;
        beginSheetDrag();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 部分 WebView 不支持指针捕获，未捕获时仍可通过根节点收到移动事件。
        }
      } else if (delta < -4 || (sheet && sheet.scrollTop > 0)) {
        sheetDragRef.current = null;
        return;
      } else {
        return;
      }
    }
    const offset = Math.max(0, delta);
    sheetDragYRef.current = offset;
    paintSheetDrag(offset);
  };

  /** finishSheetDrag 在鼠标或触控笔抬手时按位移与速度决定关闭或回弹。 */
  const finishSheetDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    /** start 是当前手势的起点记录；没有记录或指针不同则忽略。 */
    const start = sheetDragRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    sheetDragRef.current = null;
    if (!start.dragging) return;
    endSheetDrag(Date.now() - start.startTime);
  };

  /** handleSheetClickCapture 在刚完成下拉手势后拦截一次点击，避免松手时误触抽屉条目。 */
  const handleSheetClickCapture = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (!sheetDragMovedRef.current) return;
    sheetDragMovedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  useEffect(/* 当前副作用在抽屉展开时绑定原生触摸监听：WebView 下只有非被动的 touchmove 才能阻止滚动实现 1:1 跟手。 */ () => {
    if (!moreOpen) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    /** findTouch 按 identifier 找到当前手势对应的触点。 */
    const findTouch = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };
    const onTouchStart = (event: TouchEvent): void => {
      if (sheetClosingRef.current || event.touches.length !== 1) return;
      /** target 是触点落点元素，滑块与输入控件上的手势交给控件自身处理。 */
      const target = event.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest('input, textarea, select')) return;
      const touch = event.touches[0];
      sheetDragRef.current = { startY: touch.clientY, startTime: Date.now(), dragging: false, touchId: touch.identifier };
      sheetDragMovedRef.current = false;
    };
    const onTouchMove = (event: TouchEvent): void => {
      const start = sheetDragRef.current;
      if (!start || start.touchId === undefined) return;
      const touch = findTouch(event.touches, start.touchId);
      if (!touch) return;
      const delta = touch.clientY - start.startY;
      if (!start.dragging) {
        if (delta > 6 && sheet.scrollTop <= 0) {
          start.dragging = true;
          start.startTime = Date.now();
          sheetDragMovedRef.current = true;
          beginSheetDrag();
        } else if (delta < -4 || sheet.scrollTop > 0) {
          return;
        } else {
          return;
        }
      }
      if (delta <= 0) {
        sheetDragYRef.current = 0;
        paintSheetDrag(0);
        return;
      }
      if (event.cancelable) event.preventDefault();
      sheetDragYRef.current = delta;
      paintSheetDrag(delta);
    };
    const onTouchEnd = (event: TouchEvent): void => {
      const start = sheetDragRef.current;
      if (!start || start.touchId === undefined) return;
      if (findTouch(event.touches, start.touchId)) return;
      sheetDragRef.current = null;
      if (!start.dragging) return;
      endSheetDrag(Date.now() - start.startTime);
    };
    sheet.addEventListener('touchstart', onTouchStart, { passive: true });
    sheet.addEventListener('touchmove', onTouchMove, { passive: false });
    sheet.addEventListener('touchend', onTouchEnd, { passive: true });
    sheet.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      sheet.removeEventListener('touchstart', onTouchStart);
      sheet.removeEventListener('touchmove', onTouchMove);
      sheet.removeEventListener('touchend', onTouchEnd);
      sheet.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [moreOpen]);

  /** handleNavigate 由主入口或抽屉条目点击触发，先收起抽屉再交给应用壳切换页面。 */
  const handleNavigate = (tab: string): void => {
    setMoreOpen(false);
    onNavigate(tab);
  };

  /** handleOpenNativeTool 由原生工具磁贴触发，先收起抽屉再调用原生桥打开对应页面或弹窗。 */
  const handleOpenNativeTool = (key: string): void => {
    setMoreOpen(false);
    openNativeTool(key);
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

  useEffect(/* effect 订阅原生更新广播，静默检查发现新版本时实时刷新抽屉内的更新提示。 */ () => {
    if (!nativeBridge) return;
    /** target 是挂载了原生回调的全局对象，供 WebView 注入脚本调用。 */
    const target = window as unknown as { XianyuToolsUpdate?: (version: string) => void };
    target.XianyuToolsUpdate = /* version 是原生静默检查缓存的新版本号，空字符串表示暂无更新。 */ version => {
      setNativeUpdateAvailable(version || '');
    };
    return /* cleanup 卸载时移除全局回调，避免更新已卸载组件。 */ () => {
      delete target.XianyuToolsUpdate;
    };
  }, [nativeBridge]);

  useEffect(/* effect 在每次展开抽屉时刷新原生备份状态与新版提示，保证展示信息不过期。 */ () => {
    if (!moreOpen || !nativeBridge) return;
    setNativeUpdateAvailable(readNativeUpdateAvailable());
    setNativeBackupState(readNativeBackupState());
  }, [moreOpen, nativeBridge]);

  useEffect(/* effect 在组件卸载时清理未触发的抽屉关闭定时器，避免更新已卸载组件。 */ () => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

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

  const sheetRowIcon = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-surface-subtle text-slate-600';

  return (
    <>
      {/* 悬浮标签栏：轻薄玻璃胶囊 + 选中项独立浅色小胶囊 */}
      <nav
        aria-label="移动端主导航"
        className="ios-tabbar fixed bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] left-1/2 z-30 w-[min(calc(100vw-32px),392px)] -translate-x-1/2 rounded-[26px] p-1 lg:hidden"
      >
        <div className="flex h-[52px] items-stretch gap-0.5">
          {mobilePrimaryNavItems.map(/* item 是当前渲染的底部主入口。 */ item => {
            /** active 表示当前入口是否对应当前页面；“更多”入口在面板页面保持高亮。 */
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
                onClick={/* 用户点击主入口时直接导航，点击“更多”则切换面板。 */ () => {
                  if (item.id === 'more') {
                    handleToggleMore();
                    return;
                  }
                  handleNavigate(item.id);
                }}
                className={`mobile-nav-item relative flex min-h-[44px] flex-1 flex-col items-center justify-center gap-[2px] rounded-[20px] transition-colors duration-150 ${
                  active ? 'ios-tab-item-active text-brand' : 'text-slate-500 hover:text-ink'
                }`}
              >
                <span className="relative flex h-[22px] w-[34px] items-center justify-center">
                  <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.05 : 1.7} aria-hidden="true" />
                  {item.id === 'chat' && hasUnreadChatMessage && (
                    <span className="absolute right-1.5 top-0 h-2 w-2 rounded-full bg-danger-500 ring-2 ring-surface" role="status" aria-label="在线聊天有未读消息" />
                  )}
                </span>
                <span className={`text-[11px] leading-none tracking-[-0.01em] ${active ? 'font-semibold' : 'font-medium'}`}>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title">
          {/* 半透明遮罩独立成层，点击只关闭面板，不把事件传给底层导航或业务页面。 */}
          <div
            ref={sheetBackdropRef}
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            data-testid="mobile-nav-backdrop"
            aria-hidden="true"
            onClick={handleCloseMore}
          />
          {/* 底部 Sheet：顶部大圆角 + 抓手 + 分组列表；下拉时直接写 DOM 位移，1:1 紧跟手指 */}
          <div
            ref={sheetRef}
            className="xhy-sheet wp-solid animate-slide-up absolute inset-x-0 bottom-0 max-h-[86vh] overflow-y-auto rounded-t-[28px] bg-surface pb-[calc(env(safe-area-inset-bottom,0px)+12px)] shadow-2xl"
            style={{ willChange: 'transform' }}
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={finishSheetDrag}
            onPointerCancel={finishSheetDrag}
            onClickCapture={handleSheetClickCapture}
          >
            <div className="mx-auto flex max-w-lg flex-col px-4">
              <div className="mx-auto mt-2.5 h-1.5 w-9 rounded-full bg-neutral-300" aria-hidden="true" />
              <div className="flex items-center justify-between gap-4 px-2 pb-2 pt-4">
                <div className="min-w-0">
                  <h2 id="mobile-more-title" className="text-[20px] font-bold tracking-[-0.02em] text-ink">更多</h2>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted">页面入口、原生工具与外观设置都收在这里。</p>
                </div>
                <button
                  type="button"
                  aria-label="关闭更多导航"
                  onClick={handleCloseMore}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-slate-500 transition-colors hover:text-ink"
                >
                  <X className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              </div>

              <div className="ios-group mt-2">
                {sheetItems.map(/* item 是当前权限下可见的面板入口。 */ item => {
                  /** active 表示面板入口是否对应当前页面。 */
                  const active = activeTab === item.id;
                  /** Icon 渲染当前面板入口的 lucide 图标组件。 */
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={/* 用户选择面板入口后关闭面板并导航到对应页面。 */ () => handleNavigate(item.id)}
                      className="ios-row ios-row-has-icon"
                    >
                      <span className={`${sheetRowIcon} ${active ? 'bg-brand/10 text-brand' : ''}`}>
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="text-[15px] font-medium text-ink">{item.label}</span>
                      {active && <Check className="ml-auto h-4 w-4 text-brand" aria-label="当前页面" />}
                      <ChevronRight className={`h-4 w-4 shrink-0 text-slate-400 ${active ? '' : 'ml-auto'}`} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>

              {nativeBridge && (
                <NativeToolsPanel
                  updateAvailable={nativeUpdateAvailable}
                  backupState={nativeBackupState}
                  onOpen={handleOpenNativeTool}
                />
              )}

              <div className="ios-group mt-4">
                {themePreference && onSelectTheme && (
                  <div className="ios-row ios-row-has-icon">
                    <span className={sheetRowIcon}><SunMoon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
                    <span className="whitespace-nowrap text-[15px] font-medium text-ink">显示</span>
                    <div className="ios-segmented ios-segmented-compact ml-auto shrink-0" role="group" aria-label="显示外观">
                      {themeOptions.map(/* option 是「显示」的一种外观选项。 */ option => {
                        /** active 表示当前选中的外观；system 不再并入跟随壁纸，避免误把跟随系统显示成跟随壁纸。 */
                        const active = themePreference === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={active}
                            aria-label={option.ariaLabel}
                            onClick={/* 用户点选后立即切换并记住该外观偏好。 */ () => onSelectTheme(option.value)}
                            className="ios-segment ios-segment-compact"
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {GlassSettings && (
                  <React.Suspense fallback={null}>
                    <GlassSettings />
                  </React.Suspense>
                )}
                <button type="button" onClick={/* 收起面板并打开大模型接入面板。 */ () => { setMoreOpen(false); setAiModelOpen(true); }} className="ios-row ios-row-has-icon">
                  <span className={sheetRowIcon}><Bot className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="text-[15px] font-medium text-ink">AI 大模型接入</span>
                  <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
                {wallpaperSupported && (
                  <button type="button" onClick={/* 收起面板并打开壁纸设置面板。 */ () => { setMoreOpen(false); setWallpaperOpen(true); }} className="ios-row ios-row-has-icon">
                    <span className={sheetRowIcon}><ImageIcon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
                    <span className="text-[15px] font-medium text-ink">自定义壁纸</span>
                    <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  </button>
                )}
                <button type="button" onClick={handleOpenPassword} className="ios-row ios-row-has-icon">
                  <span className={sheetRowIcon}><KeyRound className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="text-[15px] font-medium text-ink">修改登录密码</span>
                  <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 px-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-muted">运行版本</div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="truncate font-mono text-[12px] font-semibold text-ink">{displayVersion}</span>
                    <span className="truncate font-mono text-[11px] text-muted">{buildInfo.commit}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-danger-600 transition-colors hover:bg-danger-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  退出登录
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {logoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6 lg:hidden" role="alertdialog" aria-modal="true" aria-labelledby="mobile-logout-title">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[6px]" aria-hidden="true" onClick={/* 点击遮罩仅收起退出确认弹窗。 */ () => setLogoutConfirm(false)} />
          <div className="ios-alert relative w-full max-w-[320px] overflow-hidden rounded-[24px] bg-surface shadow-2xl">
            <div className="px-5 pb-4 pt-5 text-center">
              <h3 id="mobile-logout-title" className="text-[17px] font-semibold text-ink">确认退出登录？</h3>
              <p className="mt-1.5 text-[13px] leading-[1.45] text-muted">
                {hasRememberedAdmin
                  ? '已记住本机账号密码，退出后会自动重新进入后台；若要彻底退出请勾选下方选项。'
                  : '退出后需要重新输入管理员账号密码登录。可在登录页勾选「记住本机账号密码」免去手输。'}
              </p>
              {hasRememberedAdmin ? (
                <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 text-[13px] font-medium text-muted">
                  <input
                    checked={clearRemembered}
                    className="h-4 w-4 rounded"
                    onChange={/* clearRememberedChange 记录确认退出时是否清除本机记住的凭据。 */ event => setClearRemembered(event.target.checked)}
                    type="checkbox"
                  />
                  <span>同时清除本机记住的账号密码</span>
                </label>
              ) : null}
            </div>
            <div className="grid grid-cols-2 border-t border-line/70">
              <button
                type="button"
                onClick={/* 取消退出并保留当前会话。 */ () => setLogoutConfirm(false)}
                className="min-h-[48px] border-r border-line/70 text-[17px] text-brand transition-colors active:bg-surface-subtle"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[48px] text-[17px] font-semibold text-danger-600 transition-colors active:bg-surface-subtle"
              >
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}

      {passwordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-5 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-password-title">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[6px]" aria-hidden="true" onClick={/* 点击遮罩仅收起改密弹窗。 */ () => setPasswordOpen(false)} />
          <div className="ios-alert relative w-full max-w-[340px] overflow-hidden rounded-[24px] bg-surface shadow-2xl">
            <div className="px-5 pb-4 pt-5">
              <h3 id="mobile-password-title" className="text-center text-[17px] font-semibold text-ink">修改登录密码</h3>
              <p className="mt-1.5 text-center text-[13px] leading-snug text-muted">
                修改后自动保存本机登录凭据，原生工具与后台会同步使用新密码；至少 5 个字符。
              </p>
              <div className="mt-4 space-y-2.5">
                <label className="block">
                  <span className="mb-1 block px-1 text-[12px] font-medium text-muted">当前密码</span>
                  <input
                    autoComplete="current-password"
                    className="ios-input min-h-[44px] w-full px-3 text-[15px] text-ink"
                    onChange={/* 只更新改密表单中的当前密码输入。 */ event => setCurrentPassword(event.target.value)}
                    placeholder="请输入当前密码"
                    type="password"
                    value={currentPassword}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block px-1 text-[12px] font-medium text-muted">新密码（至少 5 位，如 admin）</span>
                  <input
                    autoComplete="new-password"
                    className="ios-input min-h-[44px] w-full px-3 text-[15px] text-ink"
                    onChange={/* 只更新改密表单中的新密码输入。 */ event => setNewPassword(event.target.value)}
                    placeholder="请输入新密码"
                    type="password"
                    value={newPassword}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block px-1 text-[12px] font-medium text-muted">确认新密码</span>
                  <input
                    autoComplete="new-password"
                    className="ios-input min-h-[44px] w-full px-3 text-[15px] text-ink"
                    onChange={/* 只更新改密表单中的确认密码输入。 */ event => setConfirmPassword(event.target.value)}
                    placeholder="再次输入新密码"
                    type="password"
                    value={confirmPassword}
                  />
                </label>
              </div>
              {passwordError ? <p className="mt-3 text-center text-[13px] font-medium text-danger-600" role="alert">{passwordError}</p> : null}
            </div>
            <div className="grid grid-cols-2 border-t border-line/70">
              <button
                type="button"
                onClick={/* 放弃本次改密并收起弹窗。 */ () => setPasswordOpen(false)}
                className="min-h-[48px] border-r border-line/70 text-[17px] text-brand transition-colors active:bg-surface-subtle"
              >
                取消
              </button>
              <button
                disabled={passwordSaving}
                type="button"
                onClick={handleChangePassword}
                className="min-h-[48px] text-[17px] font-semibold text-brand transition-colors active:bg-surface-subtle disabled:opacity-50"
              >
                {passwordSaving ? '保存中…' : '确认修改'}
              </button>
            </div>
          </div>
        </div>
      )}

      {wallpaperOpen && <WallpaperDialog onClose={/* 收起壁纸设置面板。 */ () => setWallpaperOpen(false)} />}
      {aiModelOpen && <AIModelSettingsModal onClose={/* 收起大模型接入面板。 */ () => setAiModelOpen(false)} />}
    </>
  );
};

export default MobileNav;
