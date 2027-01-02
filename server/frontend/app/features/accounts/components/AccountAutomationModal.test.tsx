// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AccountAutomationModal from './AccountAutomationModal';
import { buildAccountTaskDefaults } from '../accountAutomationState';
import type { AccountDetail } from '../models';

// formStateRef 保存测试使用的账号任务设置草稿，供 mock 的 hook 在渲染时读取。
const { formStateRef } = vi.hoisted(() => ({ formStateRef: { current: null as any } }));

vi.mock('../accountAutomationHooks', () => ({
  useAccountAutomation: () => ({
    form: formStateRef.current,
    loading: false,
    saving: false,
    saved: false,
    running: '',
    error: '',
    summary: null,
    retryAvailable: false,
    setForm: vi.fn(),
    save: vi.fn(async () => undefined),
    run: vi.fn(async () => undefined),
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

  test('已开启感谢回复时自动展开对应区块并展示状态', /* 当前回调验证已生效配置不会被折叠隐藏。 */ () => {
    formStateRef.current = { ...formStateRef.current, flower_thanks_enabled: true, rate_thanks_enabled: true };
    render(<AccountAutomationModal account={accountFixture} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByLabelText('收到花后感谢').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('评价后感谢').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText('已开启感谢回复')).toHaveLength(2);
    expect(screen.getByLabelText('收花感谢文案')).toBeTruthy();
    expect(screen.getByLabelText('评价感谢文案')).toBeTruthy();
  });
});
