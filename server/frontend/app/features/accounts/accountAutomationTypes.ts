import type { AccountDetail,AccountTaskSettings,AccountTaskSummary } from './api';

/** 账号任务类型。 */
export type AccountTaskType = 'auto_rate' | 'auto_flower' | 'receive_flower' | 'remind_confirm' | 'auto_polish';

/** AccountAutomation Hook 的输入参数。 */
export type AccountAutomationOptions = {
  /** 当前编辑的账号。 */
  account: AccountDetail;
  /** 保存成功后的页面同步回调。 */
  onSaved: (settings: AccountTaskSettings) => void;
};

/** AccountAutomation Hook 的状态和动作。 */
export type AccountAutomationState = {
  /** 账号任务设置草稿。 */
  form: AccountTaskSettings;
  /** 初始设置加载状态。 */
  loading: boolean;
  /** 保存设置状态。 */
  saving: boolean;
  /** 最近一次保存是否成功。 */
  saved: boolean;
  /** 当前运行中的任务类型。 */
  running: '' | AccountTaskType;
  /** 最近一次任务统计。 */
  summary: AccountTaskSummary | null;
  /** 最近一次任务统计所属的任务类型，用于在弹窗内展示对应名称的结果反馈。 */
  summaryTask: '' | AccountTaskType;
  /** 当前错误信息。 */
  error: string;
  /** 是否存在可重试动作。 */
  retryAvailable: boolean;
};
