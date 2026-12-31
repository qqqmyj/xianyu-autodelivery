import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe,expect,test } from 'vitest';

const repoRoot = resolve(__dirname); /* repoRoot 表示repoRoot。 */

const readFrontendFile = (relativePath: string) =>
  readFileSync(resolve(repoRoot, relativePath), 'utf8'); /* readFrontendFile 表示readFrontendFile。 */

const extractSingleQuotedValues = (source: string, pattern: RegExp) => {
  const values = new Set<string>(); /* values 表示值集合。 */
  for (const match /* match 表示匹配结果。 */ of source.matchAll(pattern)) {
    values.add(match[1]);
  }
  return values;
}; /* extractSingleQuotedValues 表示extractSingleQuoted值集合。 */

describe('frontend navigation routing', () => {
  test('sidebar entries and App activeTab routes stay in sync', () => {
    const sidebar = readFrontendFile('shared/ui/Sidebar.tsx'); /* sidebar 表示sidebar。 */
    const app = readFrontendFile('app/shell/AuthenticatedShell.tsx'); /* app 表示认证后页面组合器源码。 */

    // 仅比较开源核心入口；Pro 入口由独立抽屉承载，不参与 activeTab 路由映射。
    const sidebarIDs = [...extractSingleQuotedValues(sidebar, /id:\s*'([^']+)'/g)].filter(/* id 是侧栏入口标识。 */ id => !id.startsWith('pro-')); /* sidebarIDs 表示sidebarIDs。 */
    const appRouteIDs = extractSingleQuotedValues(app, /case\s+'([^']+)'/g); /* appRouteIDs 表示appRouteIDs。 */

    expect([...sidebarIDs].sort()).toEqual([...appRouteIDs].sort());
  } /* 测试回调断言侧栏核心入口与路由表同步。 */);

  test('active navigation uses the iOS grouped surface with brand icon', () => {
    const sidebar = readFrontendFile('shared/ui/Sidebar.tsx'); /* sidebar 表示sidebar。 */

    expect(sidebar).toContain("bg-surface font-semibold text-ink shadow-[0_1px_2px_rgb(var(--color-shadow)/0.06)] ring-1 ring-line/70");
    expect(sidebar).toContain("active ? 'text-brand' : 'text-slate-500'");
    expect(sidebar).not.toContain("'bg-sky-500 text-white'");
  } /* 测试回调断言活动导航采用 iOS 分组表面与品牌色图标。 */);

  test('route pages are lazy-loaded behind a shared Suspense boundary', () => {
    const app = readFrontendFile('app/shell/AuthenticatedShell.tsx'); /* app 表示认证后页面组合器源码。 */
    const lazyPageCount = (app.match(/const (AccountList|OrderList|CardList|ItemList|Rules|Chat|FeishuAlertPage) = lazy\(/g) || []).length; /* lazyPageCount 表示按路由懒加载的页面数量。 */

    expect(lazyPageCount).toBe(7);
    expect(app).toContain('const PageLoading: React.FC');
    expect(app).toContain('<Suspense fallback={<PageLoading />}>');
    expect(app).not.toContain("import Dashboard from '../../components/Dashboard'");
    expect(app).toContain("import('../features/feishu-alert/pages/FeishuAlertPage')");
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('authenticated shell owns sidebar and page composition', () => {
    const app = readFrontendFile('app/router/AppRouter.tsx'); /* app 表示认证后的路由组合器源码。 */
    const shell = readFrontendFile('app/shell/AuthenticatedShell.tsx'); /* shell 表示认证后应用壳源码。 */

    expect(app).toContain("import AuthenticatedShell, { type DeliveryRuleTarget }");
    expect(app).not.toContain('const renderContent = () =>');
    expect(shell).toContain('const AuthenticatedShell: React.FC<AuthenticatedShellProps>');
    expect(shell).toContain('<Sidebar');
    expect(shell).toContain('<AppContent');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('logout button invalidates the backend session before clearing UI state', () => {
    const app = readFrontendFile('app/router/AppRouter.tsx'); /* app 表示认证后路由组合器源码。 */
    const sessionProvider = readFrontendFile('app/providers/SessionProvider.tsx'); /* sessionProvider 表示认证 Provider 源码。 */

    expect(app).toContain("import { useSession }");
    expect(sessionProvider).toContain('await logout();');
    expect(sessionProvider).toContain("window.addEventListener('auth:logout'");
    expect(app).toContain('onLogout={handleLogout}');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);



  test('chat page exposes the browser notification switch', () => {
    const chat = readFrontendFile('app/features/chat/components/BrowserNotificationToggle.tsx'); /* chat 表示聊天页通知入口源码，用于确认普通用户可见。 */
    const chatPage = readFrontendFile('app/features/chat/pages/Chat.tsx'); /* chatPage 表示聊天页组合源码，用于确认开关实际挂载。 */

    expect(chat).toContain('新消息系统通知');
    expect(chat).toContain('role="switch"');
    expect(chat).toContain('useBrowserNotificationPreference');
    expect(chatPage).toContain("import BrowserNotificationToggle from '../components/BrowserNotificationToggle'");
    expect(chatPage).toContain('<BrowserNotificationToggle />');
  } /* 测试回调断言聊天页包含浏览器通知开关。 */);

  test('keyword reply UI matches contains-based backend behavior', () => {
    const rules = readFrontendFile('app/features/rules/pages/Rules.tsx'); /* rules 表示规则集合。 */

    expect(rules).toContain('包含匹配');
    expect(rules).not.toContain('精确匹配');
    expect(rules).not.toContain('模糊包含');
    expect(rules).not.toContain('匹配类型');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('vite proxy does not advertise removed backend routes', () => {
    const vite = readFrontendFile('vite.config.ts'); /* vite 表示vite。 */

    for (const staleRoute /* staleRoute 表示staleRoute。 */ of [
      '/backup',
      '/logs',
      '/register',
      '/generate-captcha',
      '/verify-captcha',
      '/geetest',
      '/send-verification-code',
    ]) {
      expect(vite).not.toContain(`'${staleRoute}'`);
    }
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('item delivery shortcut opens existing automation rule modal', () => {
    const actions = readFrontendFile('app/features/rules/ruleActions.ts'); /* actions 表示规则动作协调器源码。 */
    const existingRuleBranch = actions.match(/if \(rule\) \{([\s\S]*?)\} else \{/); /* existingRuleBranch 表示existing当前规则Branch。 */

    expect(existingRuleBranch?.[1]).toContain('openAutomationRule(rule)');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('item delivery shortcut is not marked handled before async open completes', () => {
    const actions = readFrontendFile('app/features/rules/ruleActions.ts'); /* actions 表示规则动作协调器源码。 */

    expect(actions).not.toContain('handledDeliveryTarget.current = initialDeliveryTarget.requestId');
    expect(actions).toContain('onDeliveryTargetHandled?.();');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('automation editor keeps multiple delivery contents for normal products', () => {
    const rules = readFrontendFile('app/features/rules/pages/Rules.tsx'); /* rules 表示规则集合。 */
    const actions = readFrontendFile('app/features/rules/ruleActions.ts'); /* actions 表示规则动作协调器源码。 */

    expect(rules).toContain('添加发货内容');
    expect(rules).toContain('{displayVariants.map((variant, index) => (');
    expect(actions).toContain('variants.map(');
    expect(rules).not.toContain(': (isMultiSpecRule ? variants : [variants[0]]).map');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('batch publishing help explains card fields without required-field jargon', () => {
    const itemList = readFrontendFile('app/features/items/pages/ItemList.tsx'); /* itemList 表示当前商品List。 */

    expect(itemList).not.toContain('条件必填');
    expect(itemList).toContain('“付款后发送的卡密”怎么填');
    expect(itemList).toContain('101:1:0;102:2:3');
    expect(itemList).toContain('买家购买 3 件时会发送 6 份');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('item publish image previews revoke object urls', () => {
    const itemList = readFrontendFile('app/features/items/itemActions.ts'); /* itemList 表示商品动作协调器源码。 */

    expect(itemList).toContain('setPublishImagePreviews');
    expect(itemList).toContain('URL.createObjectURL(file)');
    expect(itemList).toContain('URL.revokeObjectURL(preview.url)');
    expect(itemList).not.toContain('src={URL.createObjectURL(file)}');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('QR verification removes the external link and clearly requires in-app risk verification', () => {
    const accounts = readFrontendFile('app/features/accounts/pages/AccountList.tsx'); /* accounts 表示账号集合。 */
    const qrModal = readFrontendFile('app/features/accounts/components/AccountQRCodeModal.tsx'); /* qrModal 表示二维码登录弹窗。 */
	const riskPanel = readFrontendFile('app/features/accounts/components/RiskVerificationPanel.tsx'); /* riskPanel 表示riskPanel。 */
    expect(accounts).not.toContain('href={verificationUrl}');
    expect(accounts).not.toContain('setVerificationUrl');
	expect(qrModal).toContain('RiskVerificationPanel');
	expect(riskPanel).toContain('需要完成安全风控验证');
	expect(riskPanel).toContain('请勿在浏览器中打开验证链接');
		expect(riskPanel).toContain('系统会自动检测并刷新登录状态');
		expect(riskPanel).not.toContain('我已在闲鱼 App 完成验证');
		expect(riskPanel).not.toContain('<button');
	expect(riskPanel).not.toContain('重试');
  } /* 测试回调断言已登录应用的路由、访问控制或延迟加载契约。 */);

  test('account editor exposes password-login refresh and never renders its verification URL', () => {
    const accounts = [
      readFrontendFile('app/features/accounts/pages/AccountList.tsx'),
      readFrontendFile('app/features/accounts/components/AccountEditModal.tsx'),
      readFrontendFile('app/features/accounts/submoduleHooks.ts'),
    ].join('\n'); /* accounts 表示账号集合。 */
    expect(accounts).toContain('passwordLogin({');
    expect(accounts).toContain('checkPasswordLoginStatus(sessionId, controller.signal)');
    expect(accounts).toContain('密码登录');
    expect(accounts).not.toContain('result.verification_url');
  } /* 测试回调断言密码登录刷新授权不会暴露验证链接。 */);

  test('chat deep link flows from the URL into the chat page only while active', /* 当前回调断言通知深链从路由壳传递到聊天页且主动导航会清除目标。 */ () => {
    const router = readFrontendFile('app/router/AppRouter.tsx'); /* router 表示认证后路由组合器源码。 */
    const shell = readFrontendFile('app/shell/AuthenticatedShell.tsx'); /* shell 表示认证后应用壳源码。 */
    const routes = readFrontendFile('app/router/routes.ts'); /* routes 表示业务路由表与深链解析源码。 */
    const chatPage = readFrontendFile('app/features/chat/pages/Chat.tsx'); /* chatPage 表示聊天页组合源码。 */

    expect(routes).toContain('chatDeepLinkFromLocation');
    expect(router).toContain('chatDeepLinkFromLocation');
    expect(router).toContain('setChatDeepLink(undefined)');
    expect(router).toContain('chatDeepLink={chatDeepLink}');
    expect(shell).toContain('initialChatLink={chatDeepLink}');
    expect(chatPage).toContain('useChat(initialChatLink)');
    expect(chatPage).toContain('deepLinkOpenedRef');
  } /* 测试回调断言聊天深链只在用户主动导航前保留。 */);
} /* 测试套件回调汇总路由装配与访问边界契约。 */);
