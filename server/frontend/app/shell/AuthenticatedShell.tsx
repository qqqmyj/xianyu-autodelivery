import React, { lazy, Suspense, useEffect, useState } from 'react';
import type { Item } from '../features/items/api';
import Sidebar from '../../shared/ui/Sidebar';
import LicenseDialog from '../features/license/LicenseDialog';
import { AppErrorBoundary, FeedbackDialog } from '../../shared/ui/FeedbackDialog';
import MobileNav from './MobileNav';

/** GlassSettings 是底栏玻璃设置面板，打开“更多”抽屉时才按需加载，保持首屏入口轻量。 */
const GlassSettings = lazy(() => import('./GlassSettings'));
import { useThemePreference } from '../../shared/browser/useThemePreference';
import { requestChatAccount } from '../../shared/browser/chatAccountTarget';
import { useChatTitleNotification } from '../features/chat/titleNotification';
import { getHealth } from '../features/system/api';
import type { BuildInfo } from '../features/system/types';
import type { ChatDeepLink } from '../router/routes';

export interface DeliveryRuleTarget {
  cookieId: string;
  itemId: string;
  requestId: number;
}

export interface AuthenticatedShellProps {
  activeTab: string;
  isAdmin: boolean;
  collapsed: boolean;
  deliveryRuleTarget?: DeliveryRuleTarget;
  chatDeepLink?: ChatDeepLink;
  onToggleCollapsed: () => void;
  onNavigate: (tab: string) => void;
  onLogout: () => void;
  onConfigureDelivery: (target: DeliveryRuleTarget) => void;
  onDeliveryTargetHandled: () => void;
}

// 开源核心页面（含单店单品上货与订单管理；物理不含 Pro 源码与批量套版模块）
const Chat = lazy(() => import('../features/chat/pages/Chat'));
const OrderList = lazy(() => import('../features/orders/pages/OrderList'));
const ItemList = lazy(() => import('../features/items/pages/ItemList'));
const PublishSpecsEditor = lazy(() =>
  import('../../shared/ui/publish/PublishSpecsEditor').then((m) => ({ default: m.PublishSpecsEditor }))
);
const PublishImagesEditor = lazy(() =>
  import('../features/items/components/PublishImagesEditor').then((m) => ({ default: m.PublishImagesEditor }))
);
const ItemAISettingsModal = lazy(() =>
  import('../features/items/components/ItemAISettingsModal').then((m) => ({ default: m.ItemAISettingsModal }))
);
const ItemStockModal = lazy(() =>
  import('../features/items/components/ItemStockModal').then((m) => ({ default: m.ItemStockModal }))
);
const Rules = lazy(() => import('../features/rules/pages/Rules'));
const AutomationAuditPanel = lazy(() => import('../features/rules/components/AutomationAuditPanel'));
const CardList = lazy(() => import('../features/cards/pages/CardList'));
const CardCreateDialog = lazy(() => import('../features/cards/components/CardCreateDialog'));
const AccountList = lazy(() => import('../features/accounts/pages/AccountList'));
const AccountEditModal = lazy(() =>
  import('../features/accounts/components/AccountEditModal').then((m) => ({ default: m.AccountEditModal }))
);
const FeishuAlertPage = lazy(() => import('../features/feishu-alert/pages/FeishuAlertPage'));

const PageLoading: React.FC = () => (
  <div className="flex min-h-[24rem] items-center justify-center" role="status" aria-label="正在加载页面">
    <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand/20 border-t-brand" />
  </div>
);

export interface AppContentProps {
  activeTab: string;
  deliveryRuleTarget?: DeliveryRuleTarget;
  chatDeepLink?: ChatDeepLink;
  onConfigureDelivery: (target: DeliveryRuleTarget) => void;
  onDeliveryTargetHandled: () => void;
  onOpenChat: (accountID: string) => void;
}

export const AppContent: React.FC<AppContentProps> = ({
  activeTab,
  deliveryRuleTarget,
  chatDeepLink,
  onConfigureDelivery,
  onDeliveryTargetHandled,
  onOpenChat,
}) => {
  const handleConfigureItemDelivery = (item: Item) => {
    onConfigureDelivery({
      cookieId: item.cookie_id,
      itemId: item.item_id,
      requestId: Date.now(),
    });
  };

  const renderPage = () => {
    switch (activeTab) {
      case 'chat':
        return <Chat initialChatLink={chatDeepLink} />;
      case 'orders':
        return <OrderList />;
      case 'items':
        return (
          <ItemList
            onConfigureDelivery={handleConfigureItemDelivery}
            publishSpecsEditor={PublishSpecsEditor}
            publishImagesEditor={PublishImagesEditor}
            itemAISettingsModal={ItemAISettingsModal}
            itemStockModal={ItemStockModal}
          />
        );
      case 'rules':
        return (
          <Rules
            initialDeliveryTarget={deliveryRuleTarget}
            onDeliveryTargetHandled={onDeliveryTargetHandled}
            auditPanel={AutomationAuditPanel}
            cardCreateDialog={CardCreateDialog}
          />
        );
      case 'cards':
        return <CardList />;
      case 'accounts':
        return <AccountList accountEditModal={AccountEditModal} onOpenChat={onOpenChat} />;
      case 'feishu':
        return <FeishuAlertPage />;
      default:
        return <Chat initialChatLink={chatDeepLink} />;
    }
  };

  return <Suspense fallback={<PageLoading />}>{renderPage()}</Suspense>;
};

const AuthenticatedShell: React.FC<AuthenticatedShellProps> = ({
  activeTab,
  isAdmin,
  collapsed,
  deliveryRuleTarget,
  chatDeepLink,
  onToggleCollapsed,
  onNavigate,
  onLogout,
  onConfigureDelivery,
  onDeliveryTargetHandled,
}) => {
  const [buildInfo, setBuildInfo] = useState<BuildInfo>({ version: '1.0.0', commit: 'oss' });
  const [licenseOpen, setLicenseOpen] = useState(false);
  const { hasUnreadChatMessage } = useChatTitleNotification();

  useEffect(() => {
    const openDialog = (): void => setLicenseOpen(true);
    window.addEventListener('xianyu:open-license', openDialog);
    return () => window.removeEventListener('xianyu:open-license', openDialog);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    /** nativeVersion 优先读独立 APK 注入的权威版本号，避免内核未注入构建信息时显示 dev/unknown。 */
    const nativeVersion = (() => {
      try {
        const host = typeof window !== 'undefined'
          ? window as unknown as { XianyuStatus?: { appVersion?: () => string } }
          : undefined;
        return String(host?.XianyuStatus?.appVersion?.() || '');
      } catch {
        return '';
      }
    })();
    getHealth({ signal: controller.signal })
      .then((response) => {
        const rawVersion = String(response.version || '');
        const rawCommit = String(response.commit || '');
        setBuildInfo({
          version: nativeVersion || (!rawVersion || rawVersion === 'dev' ? '1.0.0' : rawVersion),
          commit: !rawCommit || rawCommit === 'unknown' ? '安卓独立版' : rawCommit,
        });
      })
      .catch(() => {
        if (nativeVersion) setBuildInfo({ version: nativeVersion, commit: '安卓独立版' });
      });
    return () => controller.abort();
  }, []);

  const {
    preference: themePreference,
    cyclePreference: cycleThemePreference,
    selectPreference: selectThemePreference,
  } = useThemePreference();

  const handleOpenChatAccount = (accountID: string): void => {
    requestChatAccount(accountID);
    onNavigate('chat');
  };

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <div className="hidden lg:block">
        <Sidebar
          activeTab={activeTab}
          isAdmin={isAdmin}
          collapsed={collapsed}
          onToggleCollapsed={onToggleCollapsed}
          onNavigate={onNavigate}
          onOpenPro={() => setLicenseOpen(true)}
          onLogout={onLogout}
          buildInfo={buildInfo}
          hasUnreadChatMessage={hasUnreadChatMessage}
          themePreference={themePreference}
          onCycleTheme={cycleThemePreference}
        />
      </div>

      <main
        className={`h-screen min-w-0 flex-1 overflow-x-hidden overflow-y-auto scroll-smooth transition-[margin] duration-200 ml-0 ${
          collapsed ? 'lg:ml-[68px]' : 'lg:ml-[228px]'
        } ${
          activeTab === 'chat'
            ? 'p-0'
            : 'p-4 pb-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom)+1rem)] md:p-6 lg:p-8 lg:pb-10'
        }`}
      >
        <div className={`${activeTab === 'chat' ? 'h-full w-full' : 'mx-auto max-w-[1440px] lg:pb-10'}`}>
          <AppErrorBoundary version={buildInfo.version}>
            <AppContent
              activeTab={activeTab}
              deliveryRuleTarget={deliveryRuleTarget}
              chatDeepLink={chatDeepLink}
              onConfigureDelivery={onConfigureDelivery}
              onDeliveryTargetHandled={onDeliveryTargetHandled}
              onOpenChat={handleOpenChatAccount}
            />
          </AppErrorBoundary>
        </div>
      </main>

      <LicenseDialog open={licenseOpen} onClose={() => setLicenseOpen(false)} />
      <FeedbackDialog version={buildInfo.version} />

      <MobileNav
        activeTab={activeTab}
        isAdmin={isAdmin}
        onNavigate={onNavigate}
        onLogout={onLogout}
        buildInfo={buildInfo}
        hasUnreadChatMessage={hasUnreadChatMessage}
        themePreference={themePreference}
        onSelectTheme={selectThemePreference}
        glassSettings={GlassSettings}
        onOpenLicense={() => setLicenseOpen(true)}
      />
    </div>
  );
};

export default AuthenticatedShell;
