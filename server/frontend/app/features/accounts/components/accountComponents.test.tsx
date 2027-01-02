// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,describe,expect,test,vi } from 'vitest';
import type { AccountDetail,AIReplySettings } from '../api';
import { AccountAISettingsModal } from './AccountAISettingsModal';
import { AccountCard } from './AccountCard';
import { AccountDeleteDialog } from './AccountDeleteDialog';
import { AccountQRCodeModal } from './AccountQRCodeModal';

// 组件测试按已授权 Pro 状态渲染，验证收费功能解锁后的交互。
vi.mock('../../../../shared/browser/licenseStatus', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../shared/browser/licenseStatus')>();
  return {
    ...actual,
    useLicense: () => ({ features: { ai: true, auto_tasks: true, notify: true, billing: true } }),
  };
});

// accountFixture 是账号组件测试使用的最小非敏感账号摘要。
const accountFixture = {
  id: 'account-1',
  nickname: '测试账号',
  remark: '测试备注',
  enabled: true,
  runtime_state: 'online',
  runtime_message: '',
  ai_enabled: true,
  auto_rate_enabled: false,
  auto_polish_enabled: false,
  auto_confirm: false,
  paused: false,
} as AccountDetail;

// aiSettingsFixture 是 AI 设置弹窗测试使用的编辑草稿。
const aiSettingsFixture: AIReplySettings = {
  ai_enabled: false,
  auto_adjust_price_enabled: false,
  max_discount_percent: 10,
  max_discount_amount: 100,
  max_bargain_rounds: 3,
  custom_prompts: '',
  ai_mode: 'bargain_only',
  order_context_enabled: false,
};

// noopAccountAction 是账号卡片测试使用的动作占位函数。
const noopAccountAction = (): void => undefined;

describe('账号 feature 展示组件', /* 当前回调覆盖账号页面子模块展示边界。 */ () => {
  afterEach(/* 当前回调清理 Portal 和测试 DOM。 */ () => cleanup());

  test('账号卡片展示状态并转发所有操作', /* 当前回调验证账号卡片的操作边界。 */ () => {
    // onDelete 是删除操作测试替身。
    const onDelete = vi.fn();
    // onAI 是 AI 设置操作测试替身。
    const onAI = vi.fn();
    // onToggle 是启停操作测试替身。
    const onToggle = vi.fn();
    render(<AccountCard account={accountFixture} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={onAI} onTasks={noopAccountAction} onToggle={onToggle} onDelete={onDelete} />);
    expect(screen.getByText('测试账号')).toBeTruthy();
    fireEvent.click(screen.getByTitle('AI设置'));
    fireEvent.click(screen.getByTitle('停用账号'));
    fireEvent.click(screen.getByTitle('删除账号 测试账号'));
    expect(onAI).toHaveBeenCalledWith(accountFixture);
    expect(onToggle).toHaveBeenCalledWith(accountFixture.id, accountFixture.enabled);
    expect(onDelete).toHaveBeenCalledWith(accountFixture);
  });

  test('开启 AI 助手后账号卡片展示对应标签，全能 AI 与关闭状态同步变化', () => {
    const view = render(<AccountCard account={{ ...accountFixture, ai_enabled: true, ai_mode: 'bargain_only' }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.getByText('AI助手')).toBeTruthy();
    expect(screen.getByText('AI助手').className).toContain('bg-surface-subtle');
    view.rerender(<AccountCard account={{ ...accountFixture, ai_enabled: true, ai_omni_enabled: true }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.getByText('AI·全能')).toBeTruthy();
    expect(screen.getByText('AI·全能').className).toContain('bg-info-100');
    expect(screen.getByRole('button', { name: 'AI设置' }).className).toContain('text-accent-700');
    view.rerender(<AccountCard account={{ ...accountFixture, ai_enabled: false }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('AI助手')).toBeNull();
    expect(screen.queryByText('AI·全能')).toBeNull();
  });

  test('开启自动评价后账号卡片展示带时机的标签，两种时机样式可区分', () => {
    // view 是「买家评价后」时机的卡片渲染。
    const view = render(<AccountCard account={{ ...accountFixture, auto_rate_enabled: true, rate_trigger: 'buyer_reviewed' }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.getByText('评价·买家评后').className).toContain('bg-accent-50');
    expect(screen.getByText('评价·买家评后').className).toContain('ring-accent-200');
    view.rerender(<AccountCard account={{ ...accountFixture, auto_rate_enabled: true, rate_trigger: 'confirmed' }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.getByText('评价·即评').className).toContain('bg-warning-50');
    expect(screen.getByText('评价·即评').className).toContain('ring-warning-200');
    // 关闭自动评价后标签消失。
    view.rerender(<AccountCard account={{ ...accountFixture, auto_rate_enabled: false }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('评价·买家评后')).toBeNull();
    expect(screen.queryByText('评价·即评')).toBeNull();
  });

  test('开启自动提醒收货后账号卡片展示提醒收货标签', () => {
    const view = render(<AccountCard account={{ ...accountFixture, remind_confirm_enabled: true, remind_confirm_delay_hours: 24 }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    const tag = screen.getByText('提醒收货');
    expect(tag.className).toContain('bg-info-50');
    expect(tag.className).toContain('ring-info-200');
    expect(tag.getAttribute('title')).toContain('24 小时');
    view.rerender(<AccountCard account={{ ...accountFixture, remind_confirm_enabled: false }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('提醒收货')).toBeNull();
  });

  test('功能标签使用两列等宽网格对齐排列', () => {
    render(<AccountCard account={{ ...accountFixture, auto_confirm: true, auto_rate_enabled: true, auto_polish_enabled: true }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    const tagGroup = screen.getByTestId('account-feature-tags');
    expect(tagGroup.className).toContain('grid');
    expect(tagGroup.className).toContain('grid-cols-2');
    for (const label of ['自动发货', '评价·买家评后', '每日擦亮']) {
      const pill = screen.getByText(label);
      expect(pill.className).toContain('w-full');
      expect(pill.className).toContain('justify-center');
      expect(pill.className).toContain('ring-1');
    }
    // 3 个标签为奇数，最后一个独占整行，避免右侧留空。
    expect(screen.getByText('每日擦亮').className).toContain('col-span-2');
  });

  test('开启感谢回复后账号卡片展示感谢标签，收花与评价样式可区分', () => {    // view 是同时开启两种感谢的卡片渲染。
    const view = render(<AccountCard account={{ ...accountFixture, flower_thanks_enabled: true, rate_thanks_enabled: true }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.getByText('感谢·收花').className).toContain('text-success-700');
    expect(screen.getByText('感谢·收花').className).toContain('ring-success-300');
    expect(screen.getByText('感谢·评价').className).toContain('text-accent-700');
    expect(screen.getByText('感谢·评价').className).toContain('ring-accent-300');
    // 关闭后两个标签都消失。
    view.rerender(<AccountCard account={{ ...accountFixture, flower_thanks_enabled: false, rate_thanks_enabled: false }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('感谢·收花')).toBeNull();
    expect(screen.queryByText('感谢·评价')).toBeNull();
  });

  test('在线聊天入口在账号启用时转发账号标识，停用时不可点击', /* 当前回调验证聊天入口的启用条件和账号标识交接。 */ () => {
    // onOpenChat 是账号→聊天跳转测试替身。
    const onOpenChat = vi.fn();
    // view 保存启用账号的渲染结果，后续复用为停用账号以验证禁用条件。
    const view = render(<AccountCard account={accountFixture} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} onOpenChat={onOpenChat} />);
    fireEvent.click(screen.getByRole('button', { name: '在线聊天' }));
    expect(onOpenChat).toHaveBeenCalledWith(accountFixture.id);
    // disabledAccount 是停用状态账号，聊天入口应提示先启用且不触发跳转。
    const disabledAccount = { ...accountFixture, enabled: false };
    view.rerender(<AccountCard account={disabledAccount} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={noopAccountAction} onVerify={noopAccountAction} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} onOpenChat={onOpenChat} />);
    // chatButton 是停用账号卡片上的在线聊天按钮。
    const chatButton = screen.getByRole('button', { name: '在线聊天' }) as HTMLButtonElement;
    expect(chatButton.disabled).toBe(true);
    expect(chatButton.getAttribute('title')).toContain('启用');
    fireEvent.click(chatButton);
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  test('风控账号提示粘贴无风控 Cookie 而不是重新扫码', /* 当前回调验证风控与登录失效使用不同的恢复入口。 */ () => {
    // onEdit 是打开编辑弹窗的测试替身。
    const onEdit = vi.fn();
    // onReauthorize 是二维码授权的测试替身。
    const onReauthorize = vi.fn();
    // riskAccount 是处于风控验证状态的账号。
    const riskAccount = { ...accountFixture, runtime_state: 'verification_required' as const, runtime_message: '闲鱼要求安全验证' };
    // view 用于后续切换为登录失效账号。
    const view = render(<AccountCard account={riskAccount} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={onReauthorize} onVerify={noopAccountAction} onEdit={onEdit} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('重新授权')).toBeNull();
    expect(screen.getByText('查看操作教程').closest('a')?.getAttribute('href')).toContain('/issues/92');
    fireEvent.click(screen.getByText('粘贴无风控 Cookie'));
    expect(onEdit).toHaveBeenCalledWith(riskAccount);
    expect(onReauthorize).not.toHaveBeenCalled();
    // expiredAccount 是登录凭证失效的账号，仍应走二维码授权。
    const expiredAccount = { ...accountFixture, runtime_state: 'auth_expired' as const, runtime_message: '登录凭证已失效' };
    view.rerender(<AccountCard account={expiredAccount} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={onReauthorize} onVerify={noopAccountAction} onEdit={onEdit} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('查看操作教程')).toBeNull();
    fireEvent.click(screen.getByText('重新授权'));
    expect(onReauthorize).toHaveBeenCalledWith(expiredAccount);
  });

  test('续期待验证账号展示“完成安全验证”并转发给验证入口', /* 当前回调验证 verification_pending 与停用账号的展示边界。 */ () => {
    // onVerify 是启动人工验证的测试替身；onReauthorize 不应被触发。
    const onVerify = vi.fn();
    const onReauthorize = vi.fn();
    // pendingAccount 是续期被要求安全验证且尚未完成的账号。
    const pendingAccount = { ...accountFixture, verification_pending: true };
    // view 用于把同一账号切换为已停用后重新渲染。
    const view = render(<AccountCard account={pendingAccount} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={onReauthorize} onVerify={onVerify} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    fireEvent.click(screen.getByText('完成安全验证'));
    expect(onVerify).toHaveBeenCalledWith(pendingAccount);
    expect(onReauthorize).not.toHaveBeenCalled();
    // 已停用账号不展示该入口。
    view.rerender(<AccountCard account={{ ...pendingAccount, enabled: false }} refreshing={false} deleting={false} onRefreshProfile={noopAccountAction} onReauthorize={onReauthorize} onVerify={onVerify} onEdit={noopAccountAction} onAI={noopAccountAction} onTasks={noopAccountAction} onToggle={noopAccountAction} onDelete={noopAccountAction} />);
    expect(screen.queryByText('完成安全验证')).toBeNull();
  });

  test('AI 设置弹窗使用补丁更新并转发保存', /* 当前回调验证 AI 设置字段更新和保存动作。 */ () => {
    // onChange 是 AI 设置草稿更新测试替身。
    const onChange = vi.fn();
    // onSave 是 AI 设置保存测试替身。
    const onSave = vi.fn();
    // view 允许测试在 AI 开启后重新渲染同一受控弹窗。
    const view = render(<AccountAISettingsModal account={accountFixture} settings={aiSettingsFixture} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={onSave} />);
    fireEvent.click(screen.getByLabelText('切换 AI 自动回复'));
    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '20' } });
    fireEvent.click(screen.getByText('保存'));
    expect(onChange).toHaveBeenNthCalledWith(1, { ...aiSettingsFixture, ai_enabled: true });
    expect(onChange).toHaveBeenNthCalledWith(2, { ...aiSettingsFixture, max_discount_percent: 20 });
    expect(onSave).toHaveBeenCalledTimes(1);
    // enabledSettings 是 AI 议价已开启、允许商家进一步选择真实自动改价的草稿。
    const enabledSettings = { ...aiSettingsFixture, ai_enabled: true };
    view.rerender(<AccountAISettingsModal account={accountFixture} settings={enabledSettings} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={onSave} />);
    fireEvent.click(screen.getByLabelText('切换 AI 自动改价'));
    expect(onChange).toHaveBeenNthCalledWith(3, { ...enabledSettings, auto_adjust_price_enabled: true });
  });

  test('AI 工作模式只保留仅砍价与全能 AI，切换更新草稿并显示对应说明', /* 当前回调验证全场景客服已并入全能 AI，界面不再出现独立模式。 */ () => {
    // onChange 是 AI 设置草稿更新测试替身。
    const onChange = vi.fn();
    // view 允许在受控草稿变化后重新渲染同一弹窗。
    const view = render(<AccountAISettingsModal account={accountFixture} settings={aiSettingsFixture} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={noopAccountAction} />);
    expect(screen.getByText('仅在识别到砍价意图时调用 AI，其他消息继续使用默认回复。')).toBeTruthy();
    expect(screen.getByText('自定义提示词（可选）')).toBeTruthy();
    expect(screen.queryByText('全场景客服')).toBeNull();
    fireEvent.click(screen.getByText('全能 AI'));
    expect(onChange).toHaveBeenLastCalledWith({ ...aiSettingsFixture, ai_enabled: true, ai_mode: 'full_service', ai_omni_enabled: true, ai_temperature: 0.3, chat_context_limit: 24 });
    // omniSettings 是切换到全能 AI 后的受控草稿。
    const omniSettings = { ...aiSettingsFixture, ai_enabled: true, ai_mode: 'full_service' as const, ai_omni_enabled: true, ai_temperature: 0.3, chat_context_limit: 24 };
    view.rerender(<AccountAISettingsModal account={accountFixture} settings={omniSettings} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={noopAccountAction} />);
    expect(screen.getByText('全局补充要求（可选）')).toBeTruthy();
    expect(screen.getByText(/任何问题都优先直连你的大模型/)).toBeTruthy();
    fireEvent.click(screen.getByText('仅砍价'));
    expect(onChange).toHaveBeenLastCalledWith({ ...omniSettings, ai_mode: 'bargain_only', ai_omni_enabled: false });
  });

  test('订单阶段开关在 AI 关闭时不可操作，开启后可双向切换', /* 当前回调验证订单阶段开关的禁用条件与草稿补丁。 */ () => {
    // onChange 是 AI 设置草稿更新测试替身。
    const onChange = vi.fn();
    // view 允许在受控草稿变化后重新渲染同一弹窗。
    const view = render(<AccountAISettingsModal account={accountFixture} settings={aiSettingsFixture} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={noopAccountAction} />);
    fireEvent.click(screen.getByLabelText('切换向 AI 提供买家订单阶段'));
    expect(onChange).not.toHaveBeenCalled();
    // enabledSettings 是已启用 AI 回复、订单阶段开关仍关闭的受控草稿。
    const enabledSettings = { ...aiSettingsFixture, ai_enabled: true };
    view.rerender(<AccountAISettingsModal account={accountFixture} settings={enabledSettings} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={noopAccountAction} />);
    fireEvent.click(screen.getByLabelText('切换向 AI 提供买家订单阶段'));
    expect(onChange).toHaveBeenLastCalledWith({ ...enabledSettings, order_context_enabled: true });
    // openedSettings 是订单阶段开关已开启的受控草稿。
    const openedSettings = { ...enabledSettings, order_context_enabled: true };
    view.rerender(<AccountAISettingsModal account={accountFixture} settings={openedSettings} saving={false} onChange={onChange} onClose={noopAccountAction} onSave={noopAccountAction} />);
    fireEvent.click(screen.getByLabelText('切换向 AI 提供买家订单阶段'));
    expect(onChange).toHaveBeenLastCalledWith({ ...openedSettings, order_context_enabled: false });
  });

  test('删除确认框展示错误并转发确认动作', /* 当前回调验证删除确认框的错误和提交分支。 */ () => {
    // onConfirm 是删除确认测试替身。
    const onConfirm = vi.fn();
    render(<AccountDeleteDialog account={accountFixture} deleting={false} error="删除失败" onClose={noopAccountAction} onConfirm={onConfirm} />);
    expect(screen.getByRole('alert').textContent).toContain('删除失败');
    fireEvent.click(screen.getByText('确认删除'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test('二维码弹窗展示风控验证面板且不生成外部链接', /* 当前回调验证二维码风控状态的安全展示边界。 */ () => {
    render(<AccountQRCodeModal target={accountFixture} status="verification" codeUrl="" errorMessage="" faceQrUrl="face-qr" verificationScreenshot="screen" onClose={noopAccountAction} />);
    expect(screen.getByText('需要完成安全风控验证')).toBeTruthy();
    expect(document.querySelectorAll('a')).toHaveLength(0);
  });
});
