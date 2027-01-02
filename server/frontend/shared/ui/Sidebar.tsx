import React, { useState } from 'react';
import ThemeToggle from './ThemeToggle';
import type { ThemePreference } from '../browser/themePreference';
import { useUpdateCheck } from '../browser/useUpdateCheck';
import type { ProFeatureKey } from './ProFeatureDrawer';
import { UpdateDialog } from './UpdateDialog';
import {
  BarChart3,
  BellRing,
  BookOpen,
  Bot,
  Bug,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Flame,
  Layers,
  LogOut,
  MessageSquare,
  PackagePlus,
  ShoppingBag,
  Users,
  Zap,
} from 'lucide-react';
import { QuickStartDrawer } from './QuickStartDrawer';
import { openFeedbackDialog } from './FeedbackDialog';

export interface SidebarBuildInfo {
  version: string;
  commit: string;
}

interface SidebarProps {
  activeTab: string;
  isAdmin?: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (tab: string) => void;
  onOpenPro?: (feature: ProFeatureKey) => void;
  onLogout: () => void;
  buildInfo: SidebarBuildInfo;
  hasUnreadChatMessage?: boolean;
  themePreference?: ThemePreference;
  onCycleTheme?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  collapsed,
  onToggleCollapsed,
  onNavigate,
  onOpenPro,
  onLogout,
  buildInfo,
  hasUnreadChatMessage = false,
  themePreference,
  onCycleTheme,
}) => {
  // 开源核心 7 大入口（与 Pro 免费档 100% 对齐）
  const coreItems = [
    { id: 'accounts', icon: Users, label: '账号管理' },
    { id: 'chat', icon: MessageSquare, label: '在线聊天' },
    { id: 'orders', icon: ShoppingBag, label: '订单管理' },
    { id: 'items', icon: PackagePlus, label: '商品管理' },
    { id: 'rules', icon: Zap, label: '回复与发货' },
    { id: 'cards', icon: CreditCard, label: '发货库存' },
    { id: 'feishu', icon: BellRing, label: '消息提醒' },
  ];

  // Pro / Max 商业版能力入口（点击打开「授权与套餐」弹窗）
  const proItems: { id: ProFeatureKey; icon: typeof Bot; label: string }[] = [
    { id: 'pro-ai-sales', icon: Bot, label: 'AI 智能回复与学习' },
    { id: 'pro-multi-shop', icon: BellRing, label: '飞书消息提醒' },
    { id: 'pro-market-radar', icon: Flame, label: '自动评价 / 求花 / 擦亮' },
    { id: 'pro-analytics', icon: BarChart3, label: '账单统计看板' },
    { id: 'pro-publish', icon: Layers, label: '多店批量配置' },
  ];

  const displayVersion = /^\d+\.\d+(\.\d+)?$/.test(buildInfo.version)
    ? `v${buildInfo.version}`
    : 'v1.0.0';
  const [updateOpen, setUpdateOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const updateState = useUpdateCheck(displayVersion);

  const rowBase = `relative flex w-full items-center rounded-[12px] transition-colors duration-150 ${
    collapsed ? 'h-11 justify-center' : 'h-10 gap-2.5 px-2.5'
  }`;

  return (
    <>
      <aside
        className={`ios-chrome ios-chrome-edge fixed inset-y-0 left-0 z-20 flex flex-col border-r border-line/60 transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[240px]'
        }`}
      >
        <div className={`flex h-[60px] items-center ${collapsed ? 'justify-center px-2' : 'gap-2.5 px-4'}`}>
          <img
            src="/static/logo-mark.svg"
            alt="小皇鱼助手"
            className="h-9 w-9 shrink-0 rounded-[10px] shadow-sm"
          />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
                小皇鱼助手
              </div>
              <button
                type="button"
                onClick={() => setUpdateOpen(true)}
                title="点击检查更新与查看无痛升级说明"
                className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-muted transition-colors hover:text-ink"
              >
                <span className="tabular-nums">开源版 · {displayVersion}</span>
                {updateState.hasUpdate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success-100 px-1.5 py-0.5 text-[11px] font-semibold text-success-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                    新版
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        <nav
          className={`flex-1 overflow-y-auto py-1 ${collapsed ? 'space-y-1 px-2' : 'px-3'}`}
          aria-label="主导航"
        >
          {!collapsed && (
            <div className="px-2.5 pb-1.5 pt-2 text-[11px] font-semibold text-muted">
              开源核心
            </div>
          )}

          <div className="space-y-0.5">
            {coreItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(item.id)}
                  className={`${rowBase} ${
                    active
                      ? 'bg-surface font-semibold text-ink shadow-[0_1px_2px_rgb(var(--color-shadow)/0.06)] ring-1 ring-line/70'
                      : 'text-slate-700 hover:bg-surface-subtle hover:text-ink'
                  }`}
                >
                  <span className="relative flex shrink-0 items-center justify-center">
                    <Icon
                      className={`${collapsed ? 'h-5 w-5' : 'h-[18px] w-[18px]'} ${
                        active ? 'text-brand' : 'text-slate-500'
                      }`}
                      strokeWidth={active ? 2.1 : 1.75}
                      aria-hidden="true"
                    />
                    {item.id === 'chat' && hasUnreadChatMessage && (
                      <span
                        className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-surface bg-danger-500"
                        role="status"
                        aria-label="在线聊天有未读消息"
                      />
                    )}
                  </span>
                  {!collapsed && <span className="truncate text-[14px]">{item.label}</span>}
                </button>
              );
            })}
          </div>

          <div className="mx-2 my-3 h-px bg-line/70" />
          {!collapsed && (
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold text-muted">
              Pro / Max 商业版
            </div>
          )}

          <div className="space-y-0.5">
            {proItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? `${item.label} (Pro)` : undefined}
                  aria-label={item.label}
                  onClick={() => onOpenPro?.(item.id)}
                  className={`${rowBase} text-slate-700 hover:bg-surface-subtle hover:text-ink`}
                >
                  <span className="relative flex shrink-0 items-center justify-center">
                    <Icon
                      className={`${collapsed ? 'h-5 w-5' : 'h-[18px] w-[18px]'} text-slate-500`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    {collapsed && (
                      <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-warning-500" />
                    )}
                  </span>
                  {!collapsed && (
                    <>
                      <span className="truncate text-[14px]">{item.label}</span>
                      <span className="ml-auto rounded-full bg-warning-100 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-warning-800">
                        PRO
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="space-y-0.5 border-t border-line/60 p-2">
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            title={collapsed ? '3 分钟上手教程' : undefined}
            aria-label="3 分钟上手教程"
            className={`${rowBase} text-ink hover:bg-surface-subtle`}
          >
            <BookOpen className={collapsed ? 'h-5 w-5' : 'h-[18px] w-[18px] text-slate-500'} strokeWidth={1.75} aria-hidden="true" />
            {!collapsed && <span className="text-[13.5px] font-medium">新手使用教程</span>}
          </button>
          <button
            type="button"
            onClick={() => openFeedbackDialog({ source: '侧边栏常驻反馈入口' })}
            title={collapsed ? '反馈 Bug / 联系作者' : undefined}
            aria-label="反馈 Bug / 联系作者"
            className={`${rowBase} text-warning-700 hover:bg-warning-50`}
          >
            <Bug className={collapsed ? 'h-5 w-5' : 'h-[18px] w-[18px]'} strokeWidth={1.75} aria-hidden="true" />
            {!collapsed && <span className="text-[13.5px] font-medium">反馈 Bug / 联系作者</span>}
          </button>
          {themePreference && onCycleTheme && (
            <ThemeToggle
              preference={themePreference}
              onCycle={onCycleTheme}
              compact={collapsed}
              className={`${rowBase} text-slate-700 hover:bg-surface-subtle hover:text-ink`}
            />
          )}
          <button
            type="button"
            onClick={onToggleCollapsed}
            title={collapsed ? '展开侧边栏' : '收起为图标轨'}
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            className={`${rowBase} text-slate-700 hover:bg-surface-subtle hover:text-ink`}
          >
            {collapsed ? (
              <ChevronRight className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            )}
            {!collapsed && <span className="text-[13.5px] font-medium">收起为图标轨</span>}
          </button>
          <button
            type="button"
            onClick={onLogout}
            title={collapsed ? '退出登录' : undefined}
            aria-label="退出登录"
            className={`${rowBase} text-danger-600 hover:bg-danger-50`}
          >
            <LogOut className={collapsed ? 'h-5 w-5' : 'h-[18px] w-[18px]'} strokeWidth={1.75} aria-hidden="true" />
            {!collapsed && <span className="text-[13.5px] font-medium">退出登录</span>}
          </button>
        </div>
      </aside>
      <UpdateDialog
        open={updateOpen}
        currentVersion={displayVersion}
        updateState={updateState}
        onClose={() => setUpdateOpen(false)}
      />
      <QuickStartDrawer
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onNavigate={onNavigate}
      />
    </>
  );
};

export default Sidebar;
