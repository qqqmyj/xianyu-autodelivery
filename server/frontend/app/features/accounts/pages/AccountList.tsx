import { Loader2,QrCode,Search } from 'lucide-react';
import React,{ Suspense,useState } from 'react';
import { createPortal } from 'react-dom';
import { AccountDetail } from '../api';
import {
deleteAccount,
refreshAccountProfile,
updateAccountStatus,
} from '../api';
import { AccountAISettingsModal } from '../components/AccountAISettingsModal';
import AIModelSettingsModal from '../components/AIModelSettingsModal';
import AccountAutomationModal from '../components/AccountAutomationModal';
import { AccountCard } from '../components/AccountCard';
import { AccountDeleteDialog } from '../components/AccountDeleteDialog';
import { AccountQRCodeModal } from '../components/AccountQRCodeModal';
import { useAccountsData } from '../hooks';
import { useAccountQRCodeLogin } from '../qrLogin';
import { useAccountSubmodules,type AccountModalType } from '../submoduleHooks';
import type { AccountEditForm,AccountListProps } from '../types';
import { PageHeader } from '../../../../shared/ui/PageHeader';
import { showToast } from '../../../../shared/browser/toast';
import { useSoftRefresh } from '../../../../shared/browser/softRefresh';

// EditModalLoading 是编辑弹窗分片下载期间的遮罩占位，避免点击“编辑”后界面无反馈。
const EditModalLoading: React.FC = () => (
  <div className="modal-overlay-centered" role="status" aria-label="正在加载编辑弹窗">
    <Loader2 className="w-8 h-8 animate-spin text-white" />
  </div>
);

// AccountList 渲染账号列表组件，并把应用壳注入的编辑弹窗和账号→聊天跳转回调转交给账号卡片。
const AccountList: React.FC<AccountListProps> = ({ accountEditModal: AccountEditModal, onOpenChat }) => {
  // accountData 保存账号列表及其加载控制器。
  const { accounts, setAccounts, loading, loadAccounts } = useAccountsData();
  // 原生「刷新」触发时静默重读账号列表。
  useSoftRefresh(() => loadAccounts());
  // accountSearch 保存列表过滤关键词。
  const [accountSearch, setAccountSearch] = useState('');
  // refreshingProfileId 保存正在刷新资料的账号 ID。
  const [refreshingProfileId, setRefreshingProfileId] = useState<string>('');
  // deletingAccountId 保存正在删除的账号 ID。
  const [deletingAccountId, setDeletingAccountId] = useState<string>('');
  // deleteDialogAccount 保存待确认删除的账号。
  const [deleteDialogAccount, setDeleteDialogAccount] = useState<AccountDetail | null>(null);
  // deleteError 保存删除失败提示。
  const [deleteError, setDeleteError] = useState('');
  // activeModal 保存当前打开的账号配置弹窗。
  const [activeModal, setActiveModal] = useState<AccountModalType>(null);
  /** aiModelOpen 表示是否展示全局大模型与 API Key 接入弹窗。 */
  const [aiModelOpen, setAiModelOpen] = useState(false);
  // editingAccount 保存当前编辑账号。
  const [editingAccount, setEditingAccount] = useState<AccountDetail | null>(null);
  // taskAccount 保存当前打开自动化任务弹窗的账号。
  const [taskAccount, setTaskAccount] = useState<AccountDetail | null>(null);

  // 编辑表单状态。
  // editForm 保存编辑弹窗中的账号草稿。
  const [editForm, setEditForm] = useState<AccountEditForm>({
    remark: '',
    cookie: '',
    auto_confirm: false,
    auto_consign: false,
    auto_bargain: false,
    auto_relist: false,
    consign_proof_mode: 'delivery',
    consign_proof_text: '',
    manual_takeover_minutes: 0,
    manual_takeover_scope: 'ai',
    reply_merge_seconds: 3,
    pause_duration: 0,
    username: '',
    login_password: '',
    show_browser: false,
    showLoginPassword: false,
    clear_password: false,
    proxy_id: '',
  });

  // accountSubmodules 集中管理编辑弹窗的长登录、通知绑定、AI 和密码登录状态。
  const accountSubmodules = useAccountSubmodules({
    editingAccount,
    setEditingAccount,
    setActiveModal,
    editForm,
    setEditForm,
    loadAccounts,
  });
  // submoduleHandlers 保存编辑弹窗子模块的状态和事件处理函数。
  const {
    longLogin,
    notifChannels,
    proxyNodes,
    selectedChannelIds,
    bindingsLoaded,
    bindingsLoading,
    bindingsLoadError,
    aiSettings,
    saving,
    passwordLoginView,
    setAiSettings,
    setBindingsDirty,
    openEditModal,
    closeEditModal,
    openAIModal,
    closeAIModal,
    loadNotificationBindings,
    toggleNotificationChannel,
    handleLongLoginToggle,
    handleSaveAISettings,
    handleSaveEdit,
    handleRestartPause,
    handlePasswordLogin,
    handleCancelPasswordLogin,
  } = accountSubmodules;

  // qrLogin 集中管理二维码弹窗状态、轮询、风控验证和异步资源收束。
  const qrLogin = useAccountQRCodeLogin({ onLoginSuccess: loadAccounts });
  // qrViewState 解构二维码弹窗向页面展示和触发操作所需的最小状态。
  const {
    showQRModal,
    qrCodeUrl,
    qrStatus,
    qrErrorMessage,
    verificationScreenshot,
    faceQrUrl,
    qrReauthTarget,
    qrFlow,
    qrProxyNodes,
    selectedProxyId,
    activeProxyLabel,
    switchQRProxy,
    startQRLogin,
    startCredentialVerification,
    closeQRModal,
  } = qrLogin;

  // handleToggle 切换账号启用状态。
  const handleToggle = async (id: string, currentStatus: boolean) => {
    await updateAccountStatus(id, !currentStatus);
    loadAccounts();
  };

  // openDeleteDialog 打开账号删除确认框。
  const openDeleteDialog = (account: AccountDetail) => {
    if (deletingAccountId) return;
    setDeleteError('');
    setDeleteDialogAccount(account);
  };

  // closeDeleteDialog 关闭账号删除确认框。
  const closeDeleteDialog = () => {
    if (deletingAccountId) return;
    setDeleteError('');
    setDeleteDialogAccount(null);
  };

  // confirmDeleteAccount 执行账号删除并刷新列表状态。
  const confirmDeleteAccount = async () => {
    // account 保存当前确认删除的账号。
    const account = deleteDialogAccount;
    if (!account || deletingAccountId) return;
    setDeletingAccountId(account.id);
    setDeleteError('');
    try {
      await deleteAccount(account.id);
      setAccounts(/* 当前回调处理集合中的单个元素。 */ current => current.filter(/* 当前回调处理集合中的单个元素。 */ item => item.id !== account.id));
      setDeleteDialogAccount(null);
      showToast('账号已删除', 'success');
    } catch (/* error 保存账号删除请求的失败原因，仅转换为界面提示。 */ error: any) {
      console.error('删除账号失败:', error);
      setDeleteError(error?.message || '删除账号失败，请稍后重试');
    } finally {
      setDeletingAccountId('');
    }
  };

  // handleRefreshProfile 刷新账号资料并同步列表，同时给出按下与完成提示。
  const handleRefreshProfile = async (account: AccountDetail) => {
    setRefreshingProfileId(account.id);
    showToast('正在刷新昵称和头像…', 'info', 900);
    // failureText 保存接口返回的部分失败原因，成功后统一以轻提示告知用户。
    let failureText = '';
    try {
      // res 保存资料刷新接口返回值。
      const res = await refreshAccountProfile(account.id);
      if (res?.profile_error) {
        failureText = '资料刷新失败：' + res.profile_error;
      }
      await loadAccounts();
      if (failureText) {
        showToast(failureText, 'error', 2400);
      } else {
        showToast('昵称与头像已更新', 'success');
      }
    } catch (/* error 保存资料刷新请求的失败原因，仅转换为界面提示。 */ error: any) {
      console.error('刷新账号资料失败:', error);
      showToast(error?.message || '刷新失败，请先重新授权该账号', 'error', 2400);
    } finally {
      setRefreshingProfileId('');
    }
  };
  if (loading) return <div className="p-20 flex justify-center"><Loader2 className="w-8 h-8 text-brand animate-spin"/></div>;

  // filteredAccounts 过滤后的账号列表，负责当前功能中的对应处理。
  const filteredAccounts = accounts.filter(/* 当前回调处理集合中的单个元素。 */ account => {
    // keyword 搜索关键词。
    const keyword = accountSearch.trim().toLowerCase();
    if (!keyword) return true;
    return [
      account.id,
      account.nickname,
      account.remark,
      account.username,
      account.runtime_message,
    ].some(/* 当前回调处理用户交互或异步状态变化。 */ value => (value || '').toLowerCase().includes(keyword));
  });

  const onlineCount = accounts.filter(a => a.runtime_state === 'online' && a.enabled).length;
  const attentionCount = accounts.filter(
    a =>
      a.enabled &&
      (a.verification_pending ||
        a.runtime_state === 'auth_expired' ||
        a.runtime_state === 'verification_required' ||
        a.runtime_state === 'error' ||
        a.runtime_state === 'stopped' ||
        a.runtime_state === 'reconnecting' ||
        a.runtime_state === 'runtime_conflict')
  ).length;
  const autoDeliverCount = accounts.filter(a => a.auto_confirm).length;
  const onlineRatio = accounts.length > 0 ? Math.round((onlineCount / accounts.length) * 100) : 0;

  return (
    <div className="min-w-0 space-y-4 animate-fade-in sm:space-y-5">
      <PageHeader title="账号管理" description="集中管理闲鱼授权店铺、在线心跳与自动化发货。">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="ios-search-wrap min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search className="ios-search-icon" aria-hidden="true" />
            <input
              value={accountSearch}
              onChange={/* 当前回调处理用户交互或异步状态变化。 */ event => setAccountSearch(event.target.value)}
              placeholder="搜索昵称 / 备注 / ID"
              aria-label="搜索账号"
              className="ios-input ios-search h-10 w-full text-[15px]"
            />
          </div>
          <button
            onClick={/* 当前回调启动扫码登录。 */ () => startQRLogin()}
            className="ios-btn-primary flex h-10 shrink-0 items-center justify-center gap-1.5 px-4 text-[14px] sm:px-5"
          >
            <QrCode className="h-4 w-4" />
            扫码添加新账号
          </button>
        </div>
      </PageHeader>

      {/* 运行状态概览：同一分组表面的三列统计，而非三张割裂小卡片 */}
      <div className="ios-stat-group">
        <div className="ios-stat-cell">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <span className={`h-2 w-2 shrink-0 rounded-full ${onlineCount > 0 ? 'bg-success-500' : 'bg-neutral-300'}`} />
            <span className="truncate">在线托管</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1 tabular-nums">
            <span className="text-[22px] font-semibold tracking-tight text-ink sm:text-[26px]">{onlineCount}</span>
            <span className="truncate text-[12px] text-muted">/ {accounts.length} 店</span>
          </div>
          <div className="mt-2 hidden h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle sm:block">
            <div className="h-full rounded-full bg-success-500 transition-all duration-500" style={{ width: `${onlineRatio}%` }} />
          </div>
        </div>

        <div className="ios-stat-cell">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <span className={`h-2 w-2 shrink-0 rounded-full ${attentionCount > 0 ? 'bg-warning-500' : 'bg-neutral-300'}`} />
            <span className="truncate">待处理 / 异常</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1 tabular-nums">
            <span className={`text-[22px] font-semibold tracking-tight sm:text-[26px] ${attentionCount > 0 ? 'text-warning-700' : 'text-ink'}`}>{attentionCount}</span>
            <span className="hidden truncate text-[12px] text-muted sm:inline">{attentionCount > 0 ? '需处理' : '全部健康'}</span>
          </div>
          <p className="mt-2 hidden truncate text-[12px] text-muted sm:block">只显示 ID 时点卡片刷新即可同步昵称</p>
        </div>

        <div className="ios-stat-cell">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <span className={`h-2 w-2 shrink-0 rounded-full ${autoDeliverCount > 0 ? 'bg-success-500' : 'bg-neutral-300'}`} />
            <span className="truncate">自动发货</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1 tabular-nums">
            <span className="text-[22px] font-semibold tracking-tight text-ink sm:text-[26px]">{autoDeliverCount}</span>
            <span className="hidden truncate text-[12px] text-muted sm:inline">家店铺自动履约</span>
          </div>
          <p className="mt-2 hidden truncate text-[12px] text-muted sm:block">当前筛选显示 {filteredAccounts.length} / {accounts.length} 个账号</p>
        </div>
      </div>

      {accountSearch.trim() !== '' && (
        <div className="px-1 text-[13px] text-muted">当前显示 {filteredAccounts.length} / {accounts.length} 个账号</div>
      )}

      {/* Account Grid */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4">
        {filteredAccounts.map(/* 当前回调处理集合中的单个元素。 */ account => (
          <AccountCard
            key={account.id}
            account={account}
            refreshing={refreshingProfileId === account.id}
            deleting={deletingAccountId === account.id}
            onRefreshProfile={handleRefreshProfile}
            onReauthorize={startQRLogin}
            onVerify={startCredentialVerification}
            onEdit={openEditModal}
            onAI={openAIModal}
            onTasks={setTaskAccount}
            onToggle={handleToggle}
            onDelete={openDeleteDialog}
            onOpenChat={onOpenChat}
          />
        ))}

        {accounts.length === 0 && (
          <div className="ios-card px-6 py-10 text-center sm:px-10 sm:py-12">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-[18px] bg-brand-fill text-white shadow-sm">
              <QrCode className="h-8 w-8" strokeWidth={1.75} />
            </div>
            <h3 className="text-[22px] font-bold tracking-[-0.02em] text-ink">3 步开启自动托管</h3>
            <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-muted">
              还没有接入闲鱼店铺。用闲鱼 App 扫码登录，10 秒即可跑通在线聊天、自动回复与自动发货。
            </p>

            <div className="ios-group mx-auto mt-6 max-w-md text-left">
              <div className="ios-row ios-row-has-icon">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[13px] font-semibold text-brand">1</span>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-ink">扫码接入闲鱼号</div>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted">闲鱼 App 扫一扫，支持多店同时挂机</p>
                </div>
              </div>
              <div className="ios-row ios-row-has-icon">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[13px] font-semibold text-brand">2</span>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-ink">配置回复与发货</div>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted">设置关键词秒回与付款自动发网盘/卡密</p>
                </div>
              </div>
              <div className="ios-row ios-row-has-icon">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[13px] font-semibold text-brand">3</span>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-ink">绑定消息提醒</div>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted">新消息与退款首行直出，手机秒看</p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => startQRLogin()}
                className="ios-btn-primary inline-flex h-11 items-center gap-2 px-6 text-[15px]"
              >
                <QrCode className="h-4 w-4" />
                立即扫码添加第一个闲鱼账号
              </button>
            </div>
          </div>
        )}
        {accounts.length > 0 && filteredAccounts.length === 0 && (
          <div className="ios-card p-10 text-center">
            <h3 className="text-[17px] font-semibold text-ink">没有匹配的账号</h3>
            <p className="mt-1 text-[14px] text-muted">换一个关键词搜索昵称、备注或账号 ID。</p>
          </div>
        )}
      </div>

      {taskAccount && createPortal(
        <AccountAutomationModal
          account={taskAccount}
          onClose={/* 当前回调处理用户交互或异步状态变化。 */ () => setTaskAccount(null)}
          onSaved={/* 当前回调处理集合中的单个元素。 */ settings => {
            setAccounts(/* 当前回调处理集合中的单个元素。 */ current => current.map(/* 当前回调处理集合中的单个元素。 */ account => account.id === taskAccount.id ? {
              ...account,
              auto_rate_enabled: settings.auto_rate_enabled,
              rate_trigger: settings.rate_trigger,
              auto_flower_enabled: settings.auto_flower_enabled,
              auto_flower_trigger: settings.auto_flower_trigger,
              auto_flower_delivery_hint: settings.auto_flower_delivery_hint,
              auto_receive_flower_enabled: settings.auto_receive_flower_enabled,
              flower_hint_text: settings.flower_hint_text,
              flower_thanks_enabled: settings.flower_thanks_enabled,
              flower_thanks_text: settings.flower_thanks_text,
              rate_thanks_enabled: settings.rate_thanks_enabled,
              rate_thanks_text: settings.rate_thanks_text,
              rate_content: settings.rate_content,
              remind_confirm_enabled: settings.remind_confirm_enabled,
              remind_confirm_delay_hours: settings.remind_confirm_delay_hours,
              auto_polish_enabled: settings.auto_polish_enabled,
              polish_time: settings.polish_time,
              last_rate_scan_at: settings.last_rate_scan_at,
              last_polish_date: settings.last_polish_date,
              last_polish_at: settings.last_polish_at,
            } : account));
          }}
        />,
        document.body
      )}

      {deleteDialogAccount && (
        <AccountDeleteDialog
          account={deleteDialogAccount}
          deleting={deletingAccountId === deleteDialogAccount.id}
          error={deleteError}
          onClose={closeDeleteDialog}
          onConfirm={confirmDeleteAccount}
        />
      )}

      {showQRModal && (
        <AccountQRCodeModal
          target={qrReauthTarget}
          flow={qrFlow}
          status={qrStatus}
          codeUrl={qrCodeUrl}
          errorMessage={qrErrorMessage}
          faceQrUrl={faceQrUrl}
          verificationScreenshot={verificationScreenshot}
          proxyNodes={qrProxyNodes}
          selectedProxyId={selectedProxyId}
          activeProxyLabel={activeProxyLabel}
          onSelectProxy={switchQRProxy}
          onClose={closeQRModal}
        />
      )}

      {/* 编辑账号弹窗由 accounts feature 组件负责渲染和表单交互。 */}
      {activeModal === 'edit' && editingAccount && (
        <Suspense fallback={<EditModalLoading />}>
        <AccountEditModal
          account={editingAccount}
          editForm={editForm}
          setEditForm={setEditForm}
          saving={saving}
          onClose={closeEditModal}
          onSave={handleSaveEdit}
          onRestartPause={handleRestartPause}
          longLogin={longLogin}
          onToggleLongLogin={handleLongLoginToggle}
          passwordLoginView={passwordLoginView}
          onPasswordLogin={handlePasswordLogin}
          onCancelPasswordLogin={handleCancelPasswordLogin}
          notifChannels={notifChannels}
          proxyNodes={proxyNodes}
          selectedChannelIds={selectedChannelIds}
          bindingsLoaded={bindingsLoaded}
          bindingsLoading={bindingsLoading}
          bindingsLoadError={bindingsLoadError}
          onRetryBindings={/* 当前回调处理用户交互或异步状态变化。 */ () => loadNotificationBindings(editingAccount.id)}
          onToggleChannel={toggleNotificationChannel}
          onSettingsDirty={/* 当前回调处理用户交互或异步状态变化。 */ () => setBindingsDirty(true)}
        />
        </Suspense>
      )}


      {activeModal === 'ai-settings' && editingAccount && (
        <AccountAISettingsModal
          account={editingAccount}
          settings={aiSettings}
          saving={saving}
          onChange={setAiSettings}
          onClose={closeAIModal}
          onSave={handleSaveAISettings}
          onOpenAIModel={() => {
            setActiveModal(null);
            setAiModelOpen(true);
          }}
        />
      )}

      {aiModelOpen && <AIModelSettingsModal onClose={() => setAiModelOpen(false)} onSaved={loadAccounts} />}
    </div>
  );
};

export default AccountList;
