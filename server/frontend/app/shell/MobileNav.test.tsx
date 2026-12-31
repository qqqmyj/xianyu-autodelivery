// @vitest-environment jsdom
import { act,cleanup,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,describe,expect,test,vi } from 'vitest';
import type { MobileNavProps } from './MobileNav';
import MobileNav from './MobileNav';
import GlassSettings from './GlassSettings';

/** buildInfoFixture 是移动端导航测试使用的公开构建版本，避免依赖真实健康接口。 */
const buildInfoFixture = { version: '1.2.3', commit: 'abc1234' };

/** renderMobileNav 用默认回调渲染底部导航，并允许单个用例覆盖权限、未读和活动页面。 */
const renderMobileNav = (overrides /* overrides 是当前用例需要覆盖的导航属性。 */: Partial<MobileNavProps> = {}) => {
  /** onNavigate 记录用户触发的页面跳转标识。 */
  const onNavigate = vi.fn<(tab: string) => void>();
  /** onLogout 记录用户触发的退出登录动作。 */
  const onLogout = vi.fn<() => void>();
  render(
    <MobileNav
      activeTab="dashboard"
      isAdmin={false}
      buildInfo={buildInfoFixture}
      hasUnreadChatMessage={false}
      onNavigate={onNavigate}
      onLogout={onLogout}
      glassSettings={GlassSettings}
      {...overrides}
    />,
  );
  return { onNavigate, onLogout };
};

/** openMoreSheet 点击“更多”主入口，等待抽屉在 DOM 中出现。 */
const openMoreSheet = (): void => {
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
};

describe('MobileNav 移动端底部导航', /* 当前回调汇总底部主导航和“更多”抽屉的交互契约。 */ () => {
  afterEach(/* 当前回调清理每个用例挂载的 DOM 与本地状态，避免抽屉和玻璃开关串扰。 */ () => {
    cleanup();
    window.localStorage.clear();
    delete document.documentElement.dataset.liquidGlass;
    [
      '--lg-alpha', '--lg-blur', '--lg-saturate', '--lg-flow', '--lg-sheen',
      '--fg-alpha', '--fg-blur', '--fg-grain-size', '--fg-grain-opacity', '--fg-grain-contrast',
      '--fg-grain-soft-opacity', '--fg-grain-soft-contrast',
    ].forEach(/* name 是待清理的玻璃参数变量。 */ name => {
      document.documentElement.style.removeProperty(name);
    });
  });

  test('渲染五个主入口并高亮当前页面', /* 当前回调验证主入口齐全且活动入口使用品牌令牌。 */ () => {
    renderMobileNav({ activeTab: 'chat' });
    for (const label /* label 是当前需要确认存在的主入口中文名称。 */ of ['聊天', '回复发货', '库存', '账号', '更多']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    /** chatButton 表示当前活动页面对应的聊天入口。 */
    const chatButton = screen.getByRole('button', { name: '聊天' });
    expect(chatButton.getAttribute('aria-current')).toBe('page');
    expect(chatButton.className).toContain('ios-tab-item-active');
    expect(chatButton.className).toContain('text-brand');
    expect(screen.getByRole('button', { name: '库存' }).getAttribute('aria-current')).toBeNull();

    cleanup();
    renderMobileNav({ activeTab: 'orders' });
    /** moreButton 表示次级页面中应保持高亮的“更多”入口。 */
    const moreButton = screen.getByRole('button', { name: '更多' });
    expect(moreButton.getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('dialog')).toBeNull();
  } /* 当前回调断言主入口活动态和“更多”入口的次级页面高亮。 */);

  test('未读聊天消息在聊天入口显示红点', /* 当前回调验证未读状态只在开启时渲染提示。 */ () => {
    renderMobileNav({ hasUnreadChatMessage: true });
    expect(screen.getByRole('status', { name: '在线聊天有未读消息' })).toBeTruthy();

    cleanup();
    renderMobileNav({ hasUnreadChatMessage: false });
    expect(screen.queryByRole('status', { name: '在线聊天有未读消息' })).toBeNull();
  } /* 当前回调断言聊天红点跟随未读状态显示和隐藏。 */);

  test('点击主入口触发导航回调', /* 当前回调验证底部入口直接调用应用壳导航函数。 */ () => {
    // onNavigate 记录本次点击应传出的业务页面标识。
    const { onNavigate } = renderMobileNav({ activeTab: 'dashboard' });
    fireEvent.click(screen.getByRole('button', { name: '库存' }));
    expect(onNavigate).toHaveBeenCalledWith('cards');
    expect(screen.queryByRole('dialog')).toBeNull();
  } /* 当前回调断言订单入口把稳定的业务标识交给应用壳。 */);

  test('更多抽屉展示次级入口并在导航后关闭', /* 当前回调验证抽屉条目和导航后的关闭行为。 */ () => {
    // onNavigate 记录抽屉条目选择后交给应用壳的页面标识。
    const { onNavigate } = renderMobileNav({ activeTab: 'dashboard' });
    openMoreSheet();
    expect(screen.getByRole('dialog')).toBeTruthy();
    for (const label /* label 是抽屉中应出现的常规次级入口中文名称。 */ of ['订单管理', '商品管理', '消息提醒']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('button', { name: '商品管理' }));
    expect(onNavigate).toHaveBeenCalledWith('items');
    expect(screen.queryByRole('dialog')).toBeNull();
  } /* 当前回调断言抽屉完整列出次级页面且选择后自动收起。 */);

  test('管理员在更多抽屉中也只看到实际存在的开源页面', /* 当前回调验证已下线系统页不会形成死链。 */ () => {
    renderMobileNav({ isAdmin: true });
    openMoreSheet();

    expect(screen.getByRole('button', { name: '订单管理' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '系统与AI' })).toBeNull();
    expect(screen.queryByRole('button', { name: '运行日志' })).toBeNull();
  } /* 当前回调断言管理员不会看到已下线的入口。 */);

  test('普通用户在更多抽屉中看不到管理员入口', /* 当前回调验证普通用户无法从移动端发现管理员页面。 */ () => {
    renderMobileNav({ isAdmin: false });
    openMoreSheet();

    expect(screen.queryByRole('button', { name: '系统与AI' })).toBeNull();
    expect(screen.queryByRole('button', { name: '运行日志' })).toBeNull();
  } /* 当前回调断言普通用户抽屉不渲染管理员专属入口。 */);

  test('更多抽屉展示构建版本并二次确认后退出登录', /* 当前回调验证版本信息和防误点退出动作。 */ () => {
    // onLogout 记录抽屉退出按钮触发的会话注销次数。
    const { onLogout } = renderMobileNav({ isAdmin: true });
    openMoreSheet();

    expect(screen.getByText('v1.2.3')).toBeTruthy();
    expect(screen.getByText('abc1234')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
    expect(onLogout).toHaveBeenCalledTimes(0);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onLogout).toHaveBeenCalledTimes(0);
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
    fireEvent.click(screen.getByRole('button', { name: '确认退出' }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  } /* 当前回调断言抽屉展示公开版本且退出需二次确认，避免误点。 */);

  test('底栏玻璃分段控件可切换液态、磨砂与关闭并持久化', /* 当前回调验证两种玻璃质感合并为一个分段控件。 */ () => {
    renderMobileNav({ activeTab: 'chat' });
    openMoreSheet();

    // liquidButton 与 frostedButton 是分段控件里的两种玻璃质感。
    const liquidButton = screen.getByRole('button', { name: '液态玻璃' });
    const frostedButton = screen.getByRole('button', { name: '磨砂玻璃' });
    const plainButton = screen.getByRole('button', { name: '关闭玻璃效果' });
    expect(liquidButton.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(frostedButton);
    expect(frostedButton.getAttribute('aria-pressed')).toBe('true');
    expect(liquidButton.getAttribute('aria-pressed')).toBe('false');
    expect(window.localStorage.getItem('xiaohuangyu.liquid-glass.v1')).toBe('frosted');
    expect(document.documentElement.dataset.liquidGlass).toBe('frosted');

    fireEvent.click(plainButton);
    expect(plainButton.getAttribute('aria-pressed')).toBe('true');
    expect(frostedButton.getAttribute('aria-pressed')).toBe('false');
    expect(window.localStorage.getItem('xiaohuangyu.liquid-glass.v1')).toBe('plain');
  } /* 当前回调断言分段控件可在三种玻璃状态间切换。 */);

  test('显示分段控件可自由选择跟随系统、浅色、深色与跟随壁纸', /* 当前回调验证主题四种偏好都直接可选且高亮不再错位。 */ () => {
    const onSelectTheme = vi.fn<(preference: string) => void>();
    renderMobileNav({ activeTab: 'chat', themePreference: 'system', onSelectTheme });
    openMoreSheet();

    expect(screen.getByText('显示')).toBeTruthy();
    const systemButton = screen.getByRole('button', { name: '跟随系统' });
    const lightButton = screen.getByRole('button', { name: '浅色模式' });
    const darkButton = screen.getByRole('button', { name: '深色模式' });
    const wallpaperButton = screen.getByRole('button', { name: '跟随壁纸' });
    expect(systemButton.getAttribute('aria-pressed')).toBe('true');
    expect(wallpaperButton.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(darkButton);
    expect(onSelectTheme).toHaveBeenCalledWith('dark');
    fireEvent.click(wallpaperButton);
    expect(onSelectTheme).toHaveBeenLastCalledWith('wallpaper');
    fireEvent.click(lightButton);
    expect(onSelectTheme).toHaveBeenLastCalledWith('light');
    fireEvent.click(systemButton);
    expect(onSelectTheme).toHaveBeenLastCalledWith('system');
  } /* 当前回调断言「显示」分段控件点击直接传出目标偏好。 */);

  test('液态玻璃参数默认隐藏，展开后可实时调整并自动保存', /* 当前回调验证液态玻璃参数面板为折叠入口。 */ async () => {
    renderMobileNav({ activeTab: 'chat' });
    openMoreSheet();

    // 默认收起：滑块不占抽屉空间，仅保留底栏玻璃行内的参数图标入口。
    expect(screen.queryByLabelText('液态玻璃通透度')).toBeNull();
    const entry = screen.getByRole('button', { name: '液态玻璃参数' });
    expect(entry.getAttribute('aria-expanded')).toBe('false');
    // 参数入口与底栏玻璃分段控件位于同一行。
    expect(entry.parentElement).toBe(screen.getByRole('button', { name: '液态玻璃' }).parentElement?.parentElement);

    fireEvent.click(entry);
    expect(entry.getAttribute('aria-expanded')).toBe('true');
    const transparency = await screen.findByLabelText('液态玻璃通透度');
    expect(screen.getByLabelText('液态玻璃模糊')).toBeTruthy();
    expect(screen.getByLabelText('液态玻璃流动速度')).toBeTruthy();
    expect(screen.getByLabelText('液态玻璃光泽')).toBeTruthy();
    fireEvent.change(transparency, { target: { value: '90' } });
    expect((transparency as HTMLInputElement).value).toBe('90');
    expect(document.documentElement.style.getPropertyValue('--lg-alpha')).toBe('0.050');

    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
    expect((transparency as HTMLInputElement).value).toBe('65');
    expect(document.documentElement.style.getPropertyValue('--lg-alpha')).toBe('0.125');

    // 再次点击入口即可重新收起。
    fireEvent.click(entry);
    expect(screen.queryByLabelText('液态玻璃通透度')).toBeNull();

    // 切到磨砂或关闭后，参数入口整行都不再出现。
    fireEvent.click(screen.getByRole('button', { name: '关闭玻璃效果' }));
    expect(screen.queryByRole('button', { name: '液态玻璃参数' })).toBeNull();
  } /* 当前回调断言参数面板默认隐藏、点击展开，数值立即写入 CSS 变量。 */);

  test('触摸下拉抽屉时位移 1:1 跟随手指，超过阈值关闭、小幅回弹', /* 当前回调验证移动端触摸手势真正跟手。 */ () => {
    vi.useFakeTimers();
    try {
      renderMobileNav({ activeTab: 'chat' });
      openMoreSheet();
      const sheet = screen.getByRole('dialog').querySelector('.xhy-sheet') as HTMLElement;
      const backdrop = screen.getByTestId('mobile-nav-backdrop') as HTMLElement;
      expect(sheet).toBeTruthy();

      // 触摸小幅下拉：位移实时写入 DOM，遮罩同步渐隐。
      fireEvent.touchStart(sheet, { touches: [{ clientY: 200, identifier: 1 }] });
      fireEvent.touchMove(sheet, { touches: [{ clientY: 240, identifier: 1 }] });
      expect(sheet.style.transform).toBe('translate3d(0, 40px, 0)');
      expect(sheet.classList.contains('xhy-sheet-dragging')).toBe(true);
      expect(parseFloat(backdrop.style.opacity)).toBeLessThan(1);

      // 放慢节奏后松手：小幅下拉应回弹而不关闭。
      act(/* 模拟缓慢拖动。 */ () => { vi.advanceTimersByTime(300); });
      fireEvent.touchEnd(sheet, { touches: [] });
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(sheet.style.transform).toBe('');

      // 大幅下拉后松手：播放下滑动画并关闭。
      fireEvent.touchStart(sheet, { touches: [{ clientY: 200, identifier: 1 }] });
      fireEvent.touchMove(sheet, { touches: [{ clientY: 360, identifier: 1 }] });
      expect(sheet.style.transform).toBe('translate3d(0, 160px, 0)');
      fireEvent.touchEnd(sheet, { touches: [] });
      act(/* 等待收起动画定时器触发。 */ () => { vi.advanceTimersByTime(240); });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  } /* 当前回调断言触摸拖动跟手，且松开后按位移决定关闭或回弹。 */);

  test('切换到磨砂时参数面板自动收起，磨砂与液态参数各自独立保存', /* 当前回调验证两种玻璃参数独立且切换不串扰。 */ () => {
    renderMobileNav({ activeTab: 'chat' });
    openMoreSheet();

    // 液态下展开参数并调整通透度。
    fireEvent.click(screen.getByRole('button', { name: '液态玻璃参数' }));
    fireEvent.change(screen.getByLabelText('液态玻璃通透度'), { target: { value: '90' } });
    expect(window.localStorage.getItem('xiaohuangyu.liquid-glass.params.v1')).toContain('"transparency":90');

    // 切到磨砂：液态参数面板立即收起，入口变成磨砂参数且同样默认隐藏。
    fireEvent.click(screen.getByRole('button', { name: '磨砂玻璃' }));
    expect(screen.queryByLabelText('液态玻璃通透度')).toBeNull();
    expect(screen.queryByRole('button', { name: '液态玻璃参数' })).toBeNull();
    const frostedEntry = screen.getByRole('button', { name: '磨砂玻璃参数' });
    expect(frostedEntry.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('磨砂玻璃雾化')).toBeNull();

    // 展开磨砂参数并调整，写入独立存储与独立 CSS 变量。
    fireEvent.click(frostedEntry);
    expect(frostedEntry.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByLabelText('液态玻璃通透度')).toBeNull();
    fireEvent.change(screen.getByLabelText('磨砂玻璃雾化'), { target: { value: '80' } });
    expect(document.documentElement.style.getPropertyValue('--fg-alpha')).toBe('0.618');
    expect(window.localStorage.getItem('xiaohuangyu.frosted-glass.params.v1')).toContain('"frost":80');
    expect(window.localStorage.getItem('xiaohuangyu.liquid-glass.params.v1')).toContain('"transparency":90');

    // 切回液态：磨砂面板自动收起；再展开液态参数，之前的值仍然保留。
    fireEvent.click(screen.getByRole('button', { name: '液态玻璃' }));
    expect(screen.queryByLabelText('磨砂玻璃雾化')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '液态玻璃参数' }));
    expect((screen.getByLabelText('液态玻璃通透度') as HTMLInputElement).value).toBe('90');

    // 关闭玻璃后两种参数入口都不再出现。
    fireEvent.click(screen.getByRole('button', { name: '关闭玻璃效果' }));
    expect(screen.queryByRole('button', { name: '液态玻璃参数' })).toBeNull();
    expect(screen.queryByRole('button', { name: '磨砂玻璃参数' })).toBeNull();
  } /* 当前回调断言模式切换收起面板，两种玻璃参数互不覆盖。 */);

  test('鼠标按住抽屉向下拖动同样可关闭', /* 当前回调验证桌面端鼠标手势保持可用。 */ () => {
    vi.useFakeTimers();
    try {
      renderMobileNav({ activeTab: 'chat' });
      openMoreSheet();
      const sheet = screen.getByRole('dialog').querySelector('.xhy-sheet') as HTMLElement;

      fireEvent.pointerDown(sheet, { button: 0, clientY: 200, pointerId: 1, pointerType: 'mouse' });
      fireEvent.pointerMove(sheet, { clientY: 340, pointerId: 1, pointerType: 'mouse' });
      expect(sheet.style.transform).toBe('translate3d(0, 140px, 0)');
      fireEvent.pointerUp(sheet, { clientY: 340, pointerId: 1, pointerType: 'mouse' });
      act(/* 等待收起动画定时器触发。 */ () => { vi.advanceTimersByTime(240); });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  } /* 当前回调断言鼠标指针事件也能触发下拉关闭。 */);

  test('独立 App 内更多抽屉集中展示原生工具分区并可调用原生桥', /* 当前回调验证工具与备份已并入底栏“更多”且按分组排列。 */ () => {
    // open 记录点击原生工具磁贴时传给原生桥的入口标识。
    const open = vi.fn<(key: string) => void>();
    (window as unknown as { XianyuTools?: unknown }).XianyuTools = {
      backupState: () => JSON.stringify({ enabled: true, days: 7, lastAt: 0 }),
      open,
      updateAvailable: () => '1.6.0',
    };
    try {
      renderMobileNav({ activeTab: 'dashboard' });
      openMoreSheet();

      for (const label /* label 是原生工具分区内应出现的磁贴中文名称。 */ of ['今日看板', '发货明细', '防坑自检', '紧急暂停', '一键备份', '一键恢复', '自动备份', '挂机设置', '安全锁', '检测更新', '关于']) {
        expect(screen.getByRole('button', { name: label })).toBeTruthy();
      }
      expect(screen.getByText('每 7 天 · 开')).toBeTruthy();
      expect(screen.getByRole('status', { name: '有新版本' })).toBeTruthy();
      expect(screen.getByRole('button', { name: '发现新版本 1.6.0' })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '一键备份' }));
      expect(open).toHaveBeenCalledWith('backup');
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      delete (window as unknown as { XianyuTools?: unknown }).XianyuTools;
    }
  } /* 当前回调断言原生工具、备份与设置按分区收进更多抽屉，点击后调用原生桥。 */);

  test('桌面浏览器不展示原生工具分区', /* 当前回调验证原生桥缺失时抽屉保持原有页面入口。 */ () => {
    renderMobileNav({ activeTab: 'chat' });
    openMoreSheet();
    expect(screen.queryByText('原生工具')).toBeNull();
    expect(screen.queryByRole('button', { name: '今日看板' })).toBeNull();
  } /* 当前回调断言非独立 App 环境不出现原生工具入口。 */);

  test('更多抽屉不再展示右上角关闭按钮，由下拉手势、遮罩与返回键关闭', /* 当前回调验证 X 按钮已移除。 */ () => {
    renderMobileNav({ activeTab: 'dashboard' });
    openMoreSheet();
    expect(screen.queryByRole('button', { name: '关闭更多导航' })).toBeNull();
  } /* 当前回调断言关闭按钮已从抽屉头部移除。 */);

  test('Escape 与遮罩点击都能关闭更多抽屉', /* 当前回调验证键盘和遮罩两种关闭路径。 */ () => {
    renderMobileNav({ isAdmin: false });
    openMoreSheet();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    openMoreSheet();
    fireEvent.click(screen.getByTestId('mobile-nav-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
  } /* 当前回调断言 Escape 和遮罩点击都不会触发页面导航。 */);
});
