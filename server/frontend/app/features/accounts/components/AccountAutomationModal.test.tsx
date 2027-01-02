// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AccountAutomationModal from './AccountAutomationModal';
import { buildAccountTaskDefaults } from '../accountAutomationState';
import type { AccountDetail } from '../models';

// formStateRef 保存测试使用的账号任务设置草稿，供 mock 的 hook 在渲染时读取。
const { formStateRef, runMock, runFeedback } = vi.hoisted(() => ({
  formStateRef: { current: null as any },
  runMock: vi.fn(async () => undefined),
  runFeedback: { summary: null as any, task: '' as any },
}));

vi.mock('../accountAutomationHooks', () => ({
  useAccountAutomation: () => ({
    form: formStateRef.current,
    loading: false,
    saving: false,
    saved: false,
    running: '',
    error: '',
    summary: runFeedback.summary,
    summaryTask: runFeedback.task,
    retryAvailable: false,
    setForm: vi.fn(),
    save: vi.fn(async () => undefined),
    run: runMock,
    retry: vi.fn(async () => undefined),
  }),
}));

vi.mock('../../../../shared/browser/licenseStatus', () => ({
  hasPaidFeature: () => true,
  refreshLicenseStatus: vi.fn(async () => ({ plan: 'max' })),
  showPaidFeatureHint: vi.fn(),
  PAID_FEATURES: { autoTasks: 'auto_tasks' },
  useLicense: () => ({ plan: 'max' }),
}));

vi.mock('../../../../shared/browser/toast', () => ({ showToast: vi.fn() }));

// accountFixture 是弹窗测试使用的最小账号信息。
const accountFixture = { id: 'account-1', nickname: '测试账号', enabled: true } as AccountDetail;

describe('账号自动任务弹窗的感谢折叠区块', /* 当前回调验证感谢回复区块的折叠与展开行为。 */ () => {
  beforeEach(() => {
    formStateRef.current = buildAccountTaskDefaults(accountFixture);
    runFeedback.summary = null;
    runFeedback.task = '';
  });

  afterEach(() => {
    cleanup();
  });

  test('两个感谢区块默认收起，只显示折叠入口和当前状态', /* 当前回调验证默认不占用弹窗空间。 */ () => {
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByText('收到花后回复感谢（可选）')).toBeTruthy();
    expect(screen.getByText('买家评价后回复感谢（可选）')).toBeTruthy();
    expect(screen.getAllByText('默认不回复')).toHaveLength(2);
    expect(screen.queryByLabelText('收到花后感谢')).toBeNull();
    expect(screen.queryByLabelText('评价后感谢')).toBeNull();
  });

  test('点击折叠入口后展开收花感谢开关，再点一次收起', /* 当前回调验证折叠区块可手动开合。 */ () => {
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByText('收到花后回复感谢（可选）'));
    expect(screen.getByLabelText('收到花后感谢')).toBeTruthy();
    expect(screen.getByText('收到花后回复感谢')).toBeTruthy();
    fireEvent.click(screen.getByText('收到花后回复感谢'));
    expect(screen.queryByLabelText('收到花后感谢')).toBeNull();
  });

  test('点击折叠入口后展开评价感谢开关', /* 当前回调验证评价感谢区块同样可展开。 */ () => {
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByText('买家评价后回复感谢（可选）'));
    expect(screen.getByLabelText('评价后感谢')).toBeTruthy();
  });

  test('已开启感谢回复时区块仍默认折叠，只显示已开启状态，点击后再展开', /* 当前回调验证开启后也不会自动占用弹窗高度。 */ () => {
    formStateRef.current = { ...formStateRef.current, flower_thanks_enabled: true, rate_thanks_enabled: true };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getAllByText('已开启感谢回复')).toHaveLength(2);
    expect(screen.getByText('收到花后回复感谢')).toBeTruthy();
    expect(screen.getByText('买家评价后回复感谢')).toBeTruthy();
    expect(screen.queryByText('收到花后回复感谢（可选）')).toBeNull();
    expect(screen.queryByLabelText('收花感谢文案')).toBeNull();
    expect(screen.queryByLabelText('评价感谢文案')).toBeNull();
    fireEvent.click(screen.getByText('收到花后回复感谢'));
    expect(screen.getByLabelText('收到花后感谢').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('收花感谢文案')).toBeTruthy();
  });

  test('批量评价完成后展示成功、失败、跳过统计与成功提示', () => {
    runFeedback.task = 'auto_rate';
    runFeedback.summary = { task_type: 'auto_rate', found: 3, success: 2, failed: 1, skipped: 1, message: '' };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    const feedback = screen.getByTestId('task-run-feedback');
    expect(feedback.textContent).toContain('批量评价部分失败');
    expect(feedback.textContent).toContain('成功 2');
    expect(feedback.textContent).toContain('失败 1');
    expect(feedback.textContent).toContain('跳过 1');
    expect(feedback.textContent).toContain('有 1 项失败');
  });

  test('批量提醒收货无待处理订单时展示原因与引导文案', () => {
    runFeedback.task = 'remind_confirm';
    runFeedback.summary = { task_type: 'remind_confirm', found: 0, success: 0, failed: 0, skipped: 0, message: '' };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    const feedback = screen.getByTestId('task-run-feedback');
    expect(feedback.textContent).toContain('批量提醒收货无需执行');
    expect(feedback.textContent).toContain('暂无可提醒的订单');
  });

  test('批量任务存在失败原因时展示后端返回的具体原因', () => {
    runFeedback.task = 'receive_flower';
    runFeedback.summary = { task_type: 'receive_flower', found: 2, success: 1, failed: 1, skipped: 0, message: '接口限流，请稍后重试' };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByTestId('task-run-feedback').textContent).toContain('失败原因：接口限流，请稍后重试');
  });

  test('评价时机与求花时机的选中项使用柔和浅色描边', /* 当前回调验证时机分段控件与账号卡片标签配色一致。 */ () => {
    formStateRef.current = buildAccountTaskDefaults({ ...accountFixture, auto_rate_enabled: true, auto_flower_enabled: true } as AccountDetail);
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    const rateGroup = within(screen.getByRole('group', { name: '评价时机' }));
    const rateBuyer = rateGroup.getByRole('button', { name: '买家评价后' });
    const rateConfirmed = rateGroup.getByRole('button', { name: '确认收货后' });
    expect(rateBuyer.getAttribute('aria-pressed')).toBe('true');
    expect(rateBuyer.className).toContain('bg-accent-50');
    expect(rateBuyer.className).toContain('ring-accent-200');
    expect(rateBuyer.className).not.toContain('bg-accent-100');
    expect(rateConfirmed.className).not.toContain('bg-warning-50');
    const flowerGroup = within(screen.getByRole('group', { name: '求花时机' }));
    const flowerDelivery = flowerGroup.getByRole('button', { name: '发货后' });
    expect(flowerDelivery.getAttribute('aria-pressed')).toBe('true');
    expect(flowerDelivery.className).toContain('bg-info-50');
    expect(flowerDelivery.className).toContain('ring-info-200');
  });

  test('统一好评文案默认收起并预览当前文案，点击可展开编辑', /* 当前回调验证折叠与文案预览行为。 */ () => {
    formStateRef.current = { ...formStateRef.current, rate_content: '不错的买家，交易愉快' };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: '统一好评文案' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('不错的买家，交易愉快')).toBeTruthy();
    expect(screen.queryByLabelText('统一好评文案')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect((screen.getByLabelText('统一好评文案') as HTMLTextAreaElement).value).toBe('不错的买家，交易愉快');
    fireEvent.click(toggle);
    expect(screen.queryByLabelText('统一好评文案')).toBeNull();
  });

  test('自动提醒收货默认关闭但可手动批量提醒，开启后展示可自由填写的延迟小时数', async () => {
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByText('自动提醒收货')).toBeTruthy();
    expect(screen.queryByLabelText('发货后提醒延迟小时数')).toBeNull();
    expect(screen.getByText('批量提醒收货')).toBeTruthy();
    cleanup();
    formStateRef.current = {
      ...buildAccountTaskDefaults(accountFixture),
      remind_confirm_enabled: true,
      remind_confirm_delay_hours: 48,
    };
    runMock.mockClear();
    render(<AccountAutomationModal account={{ ...accountFixture, enabled: true }} onClose={vi.fn()} onSaved={vi.fn()} />);
    const delay = screen.getByLabelText('发货后提醒延迟小时数') as HTMLInputElement;
    expect(delay.value).toBe('48');
    expect(screen.getByText(/发货满 48 小时买家仍未确认收货/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /批量提醒收货/ }));
    await waitFor(() => expect(runMock).toHaveBeenCalledWith('remind_confirm'));
  });
});
