// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeliveryRetryCenter } from '../../accounts/api';
import { OpsCenterPanel } from './OpsCenterPanel';

const apiMocks = vi.hoisted(() => ({
  checkStockAlerts: vi.fn(),
  checkOpsReminders: vi.fn(),
  getDeliveryRetryCenter: vi.fn(),
  retryDeliveryRun: vi.fn(),
  ignoreDeliveryRun: vi.fn(),
}));

vi.mock('../../accounts/api', () => ({
  checkStockAlerts: apiMocks.checkStockAlerts,
  checkOpsReminders: apiMocks.checkOpsReminders,
  getDeliveryRetryCenter: apiMocks.getDeliveryRetryCenter,
  retryDeliveryRun: apiMocks.retryDeliveryRun,
  ignoreDeliveryRun: apiMocks.ignoreDeliveryRun,
  ordersExportCSVUrl: (cookieId: string) => `/api/v1/orders/export.csv?cookie_id=${cookieId}`,
}));

// centerFixture 是重试中心测试数据：一条可重试的网络失败、一条确定性风控失败和一条待人工核对。
const centerFixture: DeliveryRetryCenter = {
  max_attempts: 3,
  stats: {
    total: 3, retrying: 1, exhausted: 0, needs_review: 1, deterministic: 1,
    by_category: [
      { key: 'network', label: '网络/离线', count: 1 },
      { key: 'uncertain', label: '结果不确定', count: 1 },
      { key: 'risk', label: '平台风控', count: 1 },
      { key: 'stock', label: '库存不足', count: 0 },
      { key: 'rule', label: '规则/规格', count: 0 },
      { key: 'other', label: '其他', count: 0 },
    ],
  },
  rows: [
    {
      run_id: 11, cookie_id: 'acc-1', order_id: 'order-1', item_id: 'item-1', item_title: '测试商品 A',
      status: 'failed', category: 'network', category_label: '网络/离线', error_message: '请求超时',
      attempts: 1, max_attempts: 3, next_retry_at: 1893456000, sent_count: 0, allowed: ['retry', 'ignore'], updated_at: '',
    },
    {
      run_id: 12, cookie_id: 'acc-1', order_id: 'order-2', item_id: 'item-2', item_title: '测试商品 B',
      status: 'failed', category: 'risk', category_label: '平台风控', error_message: '确认发货文本命中平台敏感词审核',
      attempts: 0, max_attempts: 3, next_retry_at: 0, sent_count: 0, allowed: ['ignore'], updated_at: '',
    },
    {
      run_id: 13, cookie_id: 'acc-1', order_id: '', item_id: '', item_title: '',
      status: 'needs_review', category: 'uncertain', category_label: '结果不确定', error_message: '动作结果不确定',
      attempts: 0, max_attempts: 3, next_retry_at: 0, sent_count: 1, allowed: ['ignore'], updated_at: '',
    },
  ],
};

describe('发货失败重试中心', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.getDeliveryRetryCenter.mockResolvedValue(centerFixture);
    apiMocks.retryDeliveryRun.mockResolvedValue({ success: true });
    apiMocks.ignoreDeliveryRun.mockResolvedValue({ success: true });
    apiMocks.checkStockAlerts.mockResolvedValue({ sent: 2 });
    apiMocks.checkOpsReminders.mockResolvedValue({ sent: 1 });
  });
  afterEach(() => cleanup());

  test('展开后加载统计与列表，确定性失败不提供立即重试', async () => {
    render(<OpsCenterPanel accountFilter="" />);
    expect(apiMocks.getDeliveryRetryCenter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('发货失败重试中心'));
    await waitFor(() => expect(apiMocks.getDeliveryRetryCenter).toHaveBeenCalledTimes(1));
    expect(screen.getByText('测试商品 A')).toBeTruthy();
    expect(screen.getByText('测试商品 B')).toBeTruthy();
    expect(screen.getAllByText('待人工核对').length).toBeGreaterThanOrEqual(2);
    // 两条可重试记录中只有网络失败那条带「立即重试」。
    expect(screen.getAllByText('立即重试')).toHaveLength(1);
    expect(screen.getByText(/已自动重试 1\/3 次 · 下次/)).toBeTruthy();
    // 分类筛选：点击「平台风控」后只剩对应记录。
    fireEvent.click(screen.getByText('平台风控 1'));
    expect(screen.getByText('测试商品 B')).toBeTruthy();
    expect(screen.queryByText('测试商品 A')).toBeNull();
  });

  test('立即重试与忽略操作调用接口并刷新', async () => {
    render(<OpsCenterPanel accountFilter="" />);
    fireEvent.click(screen.getByText('发货失败重试中心'));
    await waitFor(() => expect(screen.getByText('测试商品 A')).toBeTruthy());
    fireEvent.click(screen.getByText('立即重试'));
    await waitFor(() => expect(apiMocks.retryDeliveryRun).toHaveBeenCalledWith(11));
    await waitFor(() => expect(screen.getByText('已立即加入重试队列，稍后自动执行')).toBeTruthy());
    expect(apiMocks.getDeliveryRetryCenter).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getAllByText('忽略')[1]);
    await waitFor(() => expect(apiMocks.ignoreDeliveryRun).toHaveBeenCalledWith(12));
    await waitFor(() => expect(screen.getByText('已忽略该记录，不再自动处理')).toBeTruthy());
  });

  test('待人工核对的忽略按钮显示为忽略并终止', async () => {
    render(<OpsCenterPanel accountFilter="" />);
    fireEvent.click(screen.getByText('发货失败重试中心'));
    await waitFor(() => expect(screen.getByText('忽略并终止')).toBeTruthy());
    fireEvent.click(screen.getByText('忽略并终止'));
    await waitFor(() => expect(apiMocks.ignoreDeliveryRun).toHaveBeenCalledWith(13));
  });

  test('操作失败时展示服务端错误信息', async () => {
    apiMocks.retryDeliveryRun.mockRejectedValueOnce(new Error('该运行已执行过外部动作，不能自动重试'));
    render(<OpsCenterPanel accountFilter="" />);
    fireEvent.click(screen.getByText('发货失败重试中心'));
    await waitFor(() => expect(screen.getByText('立即重试')).toBeTruthy());
    fireEvent.click(screen.getByText('立即重试'));
    await waitFor(() => expect(screen.getByText('该运行已执行过外部动作，不能自动重试')).toBeTruthy());
  });

  test('检查低库存与运营提醒仍可独立触发', async () => {
    render(<OpsCenterPanel accountFilter="acc-1" />);
    fireEvent.click(screen.getByText('发货失败重试中心'));
    await waitFor(() => expect(screen.getByText('检查低库存')).toBeTruthy());
    fireEvent.click(screen.getByText('检查低库存'));
    await waitFor(() => expect(screen.getByText('库存检查完成，发出 2 条预警')).toBeTruthy());
    fireEvent.click(screen.getByText('检查运营提醒'));
    await waitFor(() => expect(screen.getByText('运营提醒检查完成，发出 1 条提醒')).toBeTruthy());
  });
});
