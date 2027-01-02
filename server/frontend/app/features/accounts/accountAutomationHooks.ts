import { showToast } from '../../../shared/browser/toast';
import { useCallback,useEffect,useRef,useState } from 'react';
import type { AccountTaskSettings,AccountTaskSummary } from './api';
import { getAccountTaskSettings,runAccountTask,updateAccountTaskSettings } from './accountAutomationApi';
import { accountTaskErrorMessage,buildAccountTaskDefaults,canStartAccountTask,isAccountTaskAbortError,isCurrentAccountTaskRequest } from './accountAutomationState';
import type { AccountAutomationOptions,AccountAutomationState,AccountTaskType } from './accountAutomationTypes';

/** AccountAutomation Hook 的完整返回值。 */
export type UseAccountAutomationResult = AccountAutomationState & {
  /** 更新任务设置草稿。 */
  setForm: React.Dispatch<React.SetStateAction<AccountTaskSettings>>;
  /** 保存任务设置。 */
  save: () => Promise<void>;
  /** 立即运行指定任务。 */
  run: (taskType: AccountTaskType) => Promise<void>;
  /** 重试最近一次失败动作。 */
  retry: () => Promise<void>;
};

/** 管理账号自动评价和自动擦亮的设置、执行、取消与重试。 */
export const useAccountAutomation = ({ account, onSaved }: AccountAutomationOptions): UseAccountAutomationResult => {
  // form 保存当前账号任务设置草稿。
  const [form, setForm] = useState<AccountTaskSettings>(/* 当前回调处理用户交互或异步状态变化。 */ () => buildAccountTaskDefaults(account));
  // loading 表示账号任务设置是否正在读取。
  const [loading, setLoading] = useState(true);
  // saving 表示任务设置是否正在保存。
  const [saving, setSaving] = useState(false);
  // saved 表示最近一次保存是否成功，用于在弹窗底部显示明确反馈。
  const [saved, setSaved] = useState(false);
  // savedTimer 控制成功提示的显示时长。
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // running 保存当前执行中的任务类型。
  const [running, setRunning] = useState<'' | AccountTaskType>('');
  // error 保存最近一次任务操作错误。
  const [error, setError] = useState('');
  // summary 保存最近一次任务执行统计。
  const [summary, setSummary] = useState<AccountTaskSummary | null>(null);
  // retryAction 保存最近一次失败动作。
  const [retryAction, setRetryAction] = useState<(() => Promise<void>) | null>(null);
  // requestSequence 隔离账号切换后的旧响应。
  const requestSequence = useRef(0);
  // requestController 保存当前账号任务请求控制器。
  const requestController = useRef<AbortController | null>(null);

  useEffect(/* 当前回调同步 React 副作用和资源生命周期。 */ () => {
    // sequence 请求序号。
    const sequence = ++requestSequence.current;
    requestController.current?.abort();
    // controller 请求取消控制器。
    const controller = new AbortController();
    requestController.current = controller;
    setForm(buildAccountTaskDefaults(account));
    setSummary(null);
    setError('');
    setSaving(false);
    setSaved(false);
    setRunning('');
    setRetryAction(null);
    setLoading(true);
    getAccountTaskSettings(account.id, { signal: controller.signal }).then(/* 当前回调处理异步操作结果。 */ settings => {
      if (!isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) return;
      setForm(settings);
    }).catch(/* 当前回调处理异步操作结果。 */ loadError => {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal) && !isAccountTaskAbortError(loadError)) setError(accountTaskErrorMessage(loadError, '加载任务设置失败'));
    }).finally(/* 当前回调处理异步操作结果。 */ () => {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) setLoading(false);
    });
    return /* 当前回调处理用户交互或异步状态变化。 */ () => controller.abort();
  }, [account.id]);

  useEffect(/* 当前回调同步 React 副作用和资源生命周期。 */ () => /* 当前回调同步 React 副作用和资源生命周期。 */ () => {
    requestController.current?.abort();
    if (savedTimer.current !== null) clearTimeout(savedTimer.current);
  }, []);

  /** 更新任务设置草稿，并在用户改动后清除已保存提示。 */
  const updateForm = useCallback<React.Dispatch<React.SetStateAction<AccountTaskSettings>>>(value => {
    if (savedTimer.current !== null) {
      clearTimeout(savedTimer.current);
      savedTimer.current = null;
    }
    setSaved(false);
    setForm(value);
  }, []);

  /** 保存任务设置并在成功后同步账号列表。 */
  const save = useCallback(/* 当前回调封装可复用的交互处理逻辑。 */ async (): Promise<void> => {
    if (!canStartAccountTask(saving, running)) return;
    // sequence 请求序号。
    const sequence = ++requestSequence.current;
    requestController.current?.abort();
    // controller 请求取消控制器。
    const controller = new AbortController();
    requestController.current = controller;
    setSaving(true);
    setSaved(false);
    setError('');
    setRetryAction(null);
    try {
      // stored 已保存数据。
      const stored = await updateAccountTaskSettings(account.id, form, { signal: controller.signal });
      if (!isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) return;
      setForm(stored);
      setSaved(true);
      if (savedTimer.current !== null) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2400);
      onSaved(stored);
    } catch (/* saveError 表示保存错误。 */ saveError) {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal) && !isAccountTaskAbortError(saveError)) {
        setSaved(false);
        setError(accountTaskErrorMessage(saveError, '保存失败'));
        setRetryAction(/* 当前回调处理用户交互或异步状态变化。 */ () => save);
      }
    } finally {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) setSaving(false);
    }
  }, [account.id, form, onSaved, running, saving]);

  /** 保存设置后立即执行指定账号任务并刷新结果。 */
  const run = useCallback(/* 当前回调封装可复用的交互处理逻辑。 */ async (taskType: AccountTaskType): Promise<void> => {
    if (!canStartAccountTask(saving, running)) return;
    if (!account.enabled) {
      showToast('该账号当前未启用或已暂停，请先启用账号再执行任务', 'error', 2600);
      return;
    }
    // sequence 请求序号。
    const sequence = ++requestSequence.current;
    requestController.current?.abort();
    // controller 请求取消控制器。
    const controller = new AbortController();
    requestController.current = controller;
    setRunning(taskType);
    setSaved(false);
    setError('');
    setSummary(null);
    setRetryAction(null);
    try {
      await updateAccountTaskSettings(account.id, form, { signal: controller.signal });
      // result 处理结果。
      const result = await runAccountTask(account.id, taskType, { signal: controller.signal });
      // stored 已保存数据。
      const stored = await getAccountTaskSettings(account.id, { signal: controller.signal });
      if (!isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) return;
      setSummary(result.summary);
      setForm(stored);
      onSaved(stored);
      const emptyHint: Record<AccountTaskType, string> = {
        auto_rate: form.rate_trigger === 'confirmed'
          ? '暂无待评价订单'
          : '暂无待评价订单：评价时机为「买家评价后」，买家写完评价后会自动回评；可在上方切换为「确认收货后」立即评价',
        auto_flower: '暂无待求花订单：请先在订单管理中同步订单，并检查求花时机',
        receive_flower: '暂无可收花的订单：批量收花仅处理本地已同步的已发货/已确认收货订单，且同一订单只处理一次',
        remind_confirm: '暂无可提醒的订单：仅处理已发货且未确认收货、当天尚未提醒过的本地订单',
        auto_polish: '今日已擦亮或尚未到执行时间',
      };
      const toastText = result.summary.found === 0
        ? emptyHint[taskType]
        : result.summary.failed > 0
          ? `任务完成：成功 ${result.summary.success}，失败 ${result.summary.failed}，跳过 ${result.summary.skipped}`
          : `任务完成：发现 ${result.summary.found} 项，成功 ${result.summary.success}，跳过 ${result.summary.skipped}`;
      showToast(toastText, result.summary.failed > 0 ? 'error' : 'success', result.summary.found === 0 ? 3200 : 2400);
    } catch (/* runError 表示执行错误。 */ runError) {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal) && !isAccountTaskAbortError(runError)) {
        const message = accountTaskErrorMessage(runError, '任务执行失败');
        setError(message);
        showToast(message, 'error', 2800);
        setRetryAction(/* 当前回调处理用户交互或异步状态变化。 */ () => /* 当前回调处理用户交互或异步状态变化。 */ () => run(taskType));
      }
    } finally {
      if (isCurrentAccountTaskRequest(requestSequence.current, sequence, controller.signal)) setRunning('');
    }
  }, [account.enabled, account.id, form, onSaved, running, saving]);

  /** 重试最近一次保存或执行动作。 */
  const retry = useCallback(/* 当前回调封装可复用的交互处理逻辑。 */ async (): Promise<void> => {
    if (retryAction) await retryAction();
  }, [retryAction]);

  return { form, loading, saving, saved, running, summary, error, retryAvailable: retryAction !== null, setForm: updateForm, save, run, retry };
};
