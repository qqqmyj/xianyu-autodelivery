import type { AccountDetail,AccountTaskSettings } from './api';
import type { AccountTaskType } from './accountAutomationTypes';

/** 根据账号详情创建任务设置初始草稿。 */
export const buildAccountTaskDefaults = (account: AccountDetail): AccountTaskSettings => ({
  account_id: account.id,
  auto_rate_enabled: account.auto_rate_enabled === true,
  rate_trigger: account.rate_trigger === 'confirmed' ? 'confirmed' : 'buyer_reviewed',
  auto_flower_enabled: account.auto_flower_enabled === true,
  auto_flower_trigger: account.auto_flower_trigger === 'confirmed' ? 'confirmed' : 'delivery',
  auto_flower_delivery_hint: account.auto_flower_delivery_hint === true,
  auto_receive_flower_enabled: account.auto_receive_flower_enabled === true,
  flower_hint_text: account.flower_hint_text || '',
  flower_thanks_enabled: account.flower_thanks_enabled === true,
  flower_thanks_text: account.flower_thanks_text || '',
  rate_thanks_enabled: account.rate_thanks_enabled === true,
  rate_thanks_text: account.rate_thanks_text || '',
  rate_content: account.rate_content || '不错的买家，交易愉快',
  remind_confirm_enabled: account.remind_confirm_enabled === true,
  remind_confirm_delay_hours: typeof account.remind_confirm_delay_hours === 'number' && account.remind_confirm_delay_hours >= 0 && account.remind_confirm_delay_hours <= 168 ? account.remind_confirm_delay_hours : 24,
  auto_polish_enabled: account.auto_polish_enabled === true,
  polish_time: account.polish_time || '03:00',
  last_rate_scan_at: account.last_rate_scan_at,
  last_polish_date: account.last_polish_date,
  last_polish_at: account.last_polish_at,
});

/** 判断账号任务响应是否仍属于当前编辑账号和请求代次。 */
export const isCurrentAccountTaskRequest = (currentSequence: number, requestSequence: number, signal: AbortSignal): boolean => (
  currentSequence === requestSequence && !signal.aborted
);

/** 统一提取账号任务请求错误文本。 */
export const accountTaskErrorMessage = (error: unknown, fallback: string): string => error instanceof Error ? error.message : fallback;

/** 判断错误是否来自请求主动取消。 */
export const isAccountTaskAbortError = (error: unknown): boolean => error instanceof Error && error.message === '请求已取消';

/** 判断账号任务动作是否允许重复提交。 */
export const canStartAccountTask = (saving: boolean, running: '' | AccountTaskType): boolean => !saving && running === '';

/** 账号任务类型对应的中文名称，用于按钮与执行结果反馈。 */
export const accountTaskLabel = (taskType: '' | AccountTaskType): string => {
  switch (taskType) {
    case 'auto_rate': return '批量评价';
    case 'auto_flower': return '立即求花';
    case 'receive_flower': return '批量收花';
    case 'remind_confirm': return '批量提醒收货';
    case 'auto_polish': return '立即擦亮';
    default: return '批量任务';
  }
};

/** 批量任务未发现可处理项时给出的下一步引导，避免只提示 0 项却不说明原因。 */
export const accountTaskEmptyHint = (taskType: AccountTaskType, settings: AccountTaskSettings): string => {
  switch (taskType) {
    case 'auto_rate':
      return settings.rate_trigger === 'confirmed'
        ? '暂无待评价订单：当前没有已确认收货且未评价的本地订单'
        : '暂无待评价订单：评价时机为「买家评价后」，买家写完评价后会自动回评；可在上方切换为「确认收货后」立即评价';
    case 'auto_flower':
      return '暂无待求花订单：请先在订单管理中同步订单，并检查求花时机';
    case 'receive_flower':
      return '暂无可收花的订单：批量收花仅处理本地已同步的已发货/已确认收货订单，且同一订单只处理一次';
    case 'remind_confirm':
      return '暂无可提醒的订单：仅处理已发货且未确认收货、当天尚未提醒过的本地订单';
    case 'auto_polish':
      return '今日已擦亮或尚未到执行时间';
    default:
      return '暂无可处理的订单';
  }
};
