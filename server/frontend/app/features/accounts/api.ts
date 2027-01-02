import {
AIReplySettings,
AIReplySettingsResponse,
AccountBindingsResponse,
AccountDetail,AccountSummaryResponse,
AccountTaskRunResponseEnvelope,
AccountTaskSettings,
AccountTaskSettingsResponse,
ConsignProofMode,
ManualTakeoverScope,
CookieProfileResponse,
CookieSettingsResponse,
NotificationChannel,
NotificationChannelResponse,
NotificationEventType,
OperationResponse,
CredentialVerificationResponse,
QRLoginGenerateResponse,QRLoginStatusResponse,QRLoginVerificationResponse
} from './models';
import { contractClient, runContractRequest } from '../../../shared/api-contract/client';
import { ApiError, get, post, put, type RequestControlOptions } from '../../../shared/http/client';
import { collectionFrom,objectFrom } from '../../../shared/http/contract';
import { normalizeConsignProofMode } from './consignProof';
import { normalizeManualTakeoverMinutes,normalizeManualTakeoverScope } from './manualTakeover';
import { normalizeReplyMergeSeconds } from './replyMerge';
export type * from './models';

// QRLoginStatusResult 描述账号 feature 消费的非敏感二维码状态字段。
export type QRLoginStatusResult = Pick<
  QRLoginStatusResponse,
  'status' | 'message' | 'session_id' | 'account_id' | 'is_new_account' | 'verification_screenshot' | 'face_qr_url'
>;

// Accounts
// addAccount 新增账号。
export const addAccount = async (id: string, value: string, loginMethod?: string): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号创建请求的超时与取消控制信号。 */ signal => contractClient.POST('/api/v1/accounts', {
    body: { id, value, login_method: loginMethod },
    signal,
  }));
};

// accountAvatarURL 生成账号头像地址。
const accountAvatarURL = (item: AccountSummaryResponse, version: string): string => {
  // raw 原始值，用于当前 API 处理流程。
  const raw = item.avatar_url || '';
  if (!raw) return '';

  try {
    // url 解析后的地址，用于当前 API 处理流程。
    const url = new URL(raw, window.location.origin);
    if (url.hostname.endsWith('alicdn.com')) {
      url.searchParams.set('_v', version);
    }
    return url.toString();
  } catch {
    return raw;
  }
};

// getAccountDetails 读取账号详情。
export const getAccountDetails = async (options?: RequestControlOptions): Promise<AccountDetail[]> => {
  // data 数据，用于当前 API 处理流程。
  const response = await get<unknown>('/api/v1/accounts/details', undefined, options);
  // data 是兼容数组、null 和历史 data 包裹后的账号摘要列表。
  const data = collectionFrom<AccountSummaryResponse>(response, ['data', 'accounts', 'details']);
  // avatarVersion 头像缓存版本，用于当前 API 处理流程。
  const avatarVersion = Date.now().toString();
  return data.map(/* 当前回调用于处理集合元素或接口响应。 */ item => ({
    id: item.id,
    cookie_configured: item.has_cookie === true,
    enabled: item.enabled,
    auto_confirm: item.auto_confirm,
    auto_consign: item.auto_consign === true,
    auto_bargain: item.auto_bargain === true,
    auto_relist: item.auto_relist === true,
    consign_proof_mode: normalizeConsignProofMode(item.consign_proof_mode),
    consign_proof_text: item.consign_proof_text || '',
    manual_takeover_minutes: normalizeManualTakeoverMinutes(item.manual_takeover_minutes),
    manual_takeover_scope: normalizeManualTakeoverScope(item.manual_takeover_scope),
    reply_merge_seconds: normalizeReplyMergeSeconds(item.reply_merge_seconds),
    remark: item.remark,
    pause_duration: item.pause_duration,
    paused_until: Number(item.paused_until || 0),
    paused: item.paused === true,
    username: item.username || '',
    login_password_configured: undefined,
    show_browser: item.show_browser === true || item.show_browser === 1 || item.show_browser === '1' || item.show_browser === 'true',
    nickname: item.nickname || item.remark || `账号 ${item.id.substring(0,6)}`,
    avatar_url: accountAvatarURL(item, avatarVersion),
    profile_error: item.profile_error || '',
    ai_enabled: false,
		auto_rate_enabled: item.auto_rate_enabled,
		rate_trigger: item.rate_trigger === 'confirmed' ? 'confirmed' : 'buyer_reviewed',
		auto_flower_enabled: item.auto_flower_enabled === true,
		auto_flower_trigger: item.auto_flower_trigger === 'confirmed' ? 'confirmed' : 'delivery',
		auto_flower_delivery_hint: item.auto_flower_delivery_hint === true,
		auto_receive_flower_enabled: item.auto_receive_flower_enabled !== false,
		flower_hint_text: item.flower_hint_text || '',
		flower_thanks_enabled: item.flower_thanks_enabled === true,
		flower_thanks_text: item.flower_thanks_text || '',
		rate_thanks_enabled: item.rate_thanks_enabled === true,
		rate_thanks_text: item.rate_thanks_text || '',
		rate_content: item.rate_content || '不错的买家，交易愉快',
		remind_confirm_enabled: item.remind_confirm_enabled === true,
		remind_confirm_delay_hours: typeof item.remind_confirm_delay_hours === 'number' ? item.remind_confirm_delay_hours : 24,
		auto_polish_enabled: item.auto_polish_enabled,
		polish_time: item.polish_time || '03:00',
		last_rate_scan_at: Number(item.last_rate_scan_at || 0),
		last_polish_date: item.last_polish_date || '',
		last_polish_at: Number(item.last_polish_at || 0),
    proxy_id: item.proxy_id || '',
    proxy_summary: item.proxy_summary,
  }));
};

// getAccountTaskSettings 读取账号计划任务设置。
export const getAccountTaskSettings = async (id: string, options?: RequestControlOptions): Promise<AccountTaskSettingsResponse> =>
	runContractRequest(/* signal 控制账号计划任务读取的取消和超时。 */ signal => contractClient.GET('/api/v1/account-tasks/{cid}', { params: { path: { cid: id } }, signal }), options);

// updateAccountTaskSettings 更新账号计划任务设置。
export const updateAccountTaskSettings = async (id: string, settings: AccountTaskSettings, options?: RequestControlOptions): Promise<AccountTaskSettingsResponse> =>
	runContractRequest(/* signal 控制账号计划任务更新的取消和超时。 */ signal => contractClient.PUT('/api/v1/account-tasks/{cid}', { params: { path: { cid: id } }, body: settings, signal }), options);

// runAccountTask 立即执行账号计划任务。
export const runAccountTask = async (id: string, taskType: 'auto_rate' | 'auto_flower' | 'receive_flower' | 'remind_confirm' | 'auto_polish', options?: RequestControlOptions): Promise<AccountTaskRunResponseEnvelope> =>
	runContractRequest(/* signal 控制账号计划任务立即执行的取消和长超时。 */ signal => contractClient.POST('/api/v1/account-tasks/{cid}/run', { params: { path: { cid: id } }, body: { task_type: taskType }, signal }), { timeoutMs: 120_000, ...options });


export interface AccountRuntimeStatus {
  /** state 表示状态。 */ state: NonNullable<AccountDetail['runtime_state']>;
  /** message 表示消息数据。 */ message?: string;
  /** connected 表示连接状态。 */ connected: boolean;
  /** failures 表示失败次数。 */ failures: number;
  /** updated_at 表示最后更新时间。 */ updated_at: string;
  /** verification_pending 表示定时续期被平台要求安全验证且尚未完成。 */ verification_pending?: boolean;
  /** token_expires_at 表示当前平台会话令牌的预计过期时间。 */ token_expires_at?: string;
  /** token_refresh_at 表示最近一次令牌续期时间。 */ token_refresh_at?: string;
  /** token_refresh_status 表示令牌续期的非敏感状态标签。 */ token_refresh_status?: string;
  /** token_remaining_seconds 表示当前令牌剩余有效秒数。 */ token_remaining_seconds?: number;
}

// getAccountRuntimeStatuses 读取账号运行状态。
export const getAccountRuntimeStatuses = async (options?: RequestControlOptions): Promise<Record<string, AccountRuntimeStatus>> => {
  // response 是按账号 ID 索引的非敏感运行状态快照。
  const response = await runContractRequest(
    /* signal 是本次账号运行状态读取请求的超时与取消控制信号。 */ signal => contractClient.GET('/api/v1/accounts/runtime-status', { signal }),
    options,
  );
  return response;
};

// startCredentialVerification 为续期被要求安全验证的账号创建人工验证会话。
// 没有待验证登记时服务端返回 409（verification_expired），调用方应回退到重新扫码授权。
export const startCredentialVerification = async (accountId: string, options?: RequestControlOptions): Promise<CredentialVerificationResponse> => {
  return runContractRequest(
    /* signal 是本次创建验证会话请求的超时与取消控制信号。 */ signal => contractClient.POST('/api/v1/accounts/{cid}/credential-verification', { params: { path: { cid: accountId } }, signal }),
    options,
  );
};

// isVerificationExpiredError 判断错误是否表示“没有待完成的安全验证”（HTTP 409），调用方据此回退到扫码重新授权。
export const isVerificationExpiredError = (error: unknown): boolean => error instanceof ApiError && error.status === 409;

export interface QRGenerateParams extends RequestControlOptions {
  proxyId?: string;
  targetAccountId?: string;
  directExplicit?: boolean;
}

// generateQRLogin 生成二维码登录会话。
export const generateQRLogin = async (options?: QRGenerateParams): Promise<QRLoginGenerateResponse> => {
  // 风控后匿名 token 接口可能超过通用的 30 秒请求窗口；后端总生成窗口为 2 分钟。
  const hasBody = options?.proxyId !== undefined || options?.targetAccountId !== undefined || options?.directExplicit !== undefined;
  return post<QRLoginGenerateResponse>(
    '/api/v1/qr-login/generate',
    hasBody
      ? {
          proxy_id: options?.proxyId || '',
          target_account_id: options?.targetAccountId || '',
          direct_explicit: Boolean(options?.directExplicit),
        }
      : undefined,
    { signal: options?.signal, timeoutMs: options?.timeoutMs ?? 130_000 },
  );
};

// checkQRLoginStatus 查询二维码登录状态。
export const checkQRLoginStatus = async (sessionId: string, signal?: AbortSignal): Promise<QRLoginStatusResponse> => {
  return runContractRequest(
    /* requestSignal 是本次二维码轮询请求的超时与取消控制信号。 */ requestSignal => contractClient.GET('/api/v1/qr-login/check/{session_id}', { params: { path: { session_id: sessionId } }, signal: requestSignal }),
    { signal, timeoutMs: 10_000 },
  );
};

// completeQRVerification 完成二维码登录验证。
export const completeQRVerification = async (
  sessionId: string,
  targetAccountId?: string,
  options?: RequestControlOptions,
): Promise<QRLoginVerificationResponse> => {
  return runContractRequest(/* requestSignal 是本次风控完成请求的超时与取消控制信号。 */ requestSignal => contractClient.POST('/api/v1/qr-login/complete-verification/{session_id}', {
    params: { path: { session_id: sessionId } },
    body: { target_account_id: targetAccountId || '' },
    signal: requestSignal,
  }), options);
};






// updateAccountStatus 更新账号状态。
export const updateAccountStatus = async (id: string, enabled: boolean): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号状态更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/status', {
    params: { path: { cid: id } },
    body: { enabled },
    signal,
  }));
};

// deleteAccount 删除账号。
export const deleteAccount = async (id: string): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号删除请求的超时与取消控制信号。 */ signal => contractClient.DELETE('/api/v1/accounts/{cid}', {
    params: { path: { cid: id } },
    signal,
  }));
};

// updateAccountRemark 更新账号备注。
export const updateAccountRemark = async (id: string, remark: string): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号备注更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/remark', {
    params: { path: { cid: id } },
    body: { remark },
    signal,
  }));
};

// updateAccountAutoConfirm 更新账号自动确认设置。
export const updateAccountAutoConfirm = async (id: string, autoConfirm: boolean): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号自动确认更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/auto-confirm', {
    params: { path: { cid: id } },
    body: { auto_confirm: autoConfirm },
    signal,
  }));
};

// updateAccountPauseDuration 更新账号暂停时长。
export const updateAccountPauseDuration = async (id: string, pauseDuration: number, options?: RequestControlOptions): Promise<CookieSettingsResponse> => {
  return runContractRequest(/* signal 是本次账号暂停时长更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/pause-duration', {
    params: { path: { cid: id } },
    body: { pause_duration: pauseDuration },
    signal,
  }), options);
};

// updateAccountCookie 更新账号登录凭证。
export const updateAccountCookie = async (id: string, value: string, loginMethod?: string): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号凭据更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}', {
    params: { path: { cid: id } },
    body: { id, value, login_method: loginMethod },
    signal,
  }));
};

export interface AccountSettingsUpdate {
  /** cookie 表示登录凭证。 */ cookie?: string;
  /** remark 表示备注。 */ remark?: string;
  /** auto_confirm 表示自动发货状态。 */ auto_confirm?: boolean;
  /** auto_consign 表示自动发货后是否自动转已发货。 */ auto_consign?: boolean;
  /** auto_bargain 表示砍价“待刀成”阶段是否自动免拼。 */ auto_bargain?: boolean;
  /** auto_relist 表示商品售出后是否自动重新上架。 */ auto_relist?: boolean;
  /** consign_proof_mode 表示确认发货凭证模式。 */ consign_proof_mode?: ConsignProofMode;
  /** consign_proof_text 表示固定文字模式的凭证文本。 */ consign_proof_text?: string;
  /** manual_takeover_minutes 表示人工介入暂停分钟数，0 关闭。 */ manual_takeover_minutes?: number;
  /** manual_takeover_scope 表示人工介入暂停范围。 */ manual_takeover_scope?: ManualTakeoverScope;
  /** reply_merge_seconds 表示买家分段消息的合并等待秒数。 */ reply_merge_seconds?: number;
  /** pause_duration 表示暂停时长。 */ pause_duration?: number;
  /** username 表示用户名。 */ username?: string;
  /** login_password 表示登录密码。 */ login_password?: string;
  /** clear_password 表示是否清理登录密码。 */ clear_password?: boolean;
  /** show_browser 表示是否显示浏览器。 */ show_browser?: boolean;
  /** channel_ids 表示通知渠道标识列表。 */ channel_ids?: number[];
  /** proxy_id 表示绑定的独立代理池节点 ID（空串代表本机直连）。 */ proxy_id?: string;
}

// updateAccountSettings 更新账号设置。
export const updateAccountSettings = async (id: string, data: AccountSettingsUpdate, options?: RequestControlOptions): Promise<CookieSettingsResponse> => {
  return put<CookieSettingsResponse>(`/api/v1/accounts/${encodeURIComponent(id)}/settings`, data, options);
};

export interface LongLoginSettings {
  /** can_open_long_login 表示是否允许开启长期登录。 */ can_open_long_login: boolean;
  /** enabled 表示启用状态。 */ enabled: boolean;
}

// getLongLoginSettings 读取长期登录设置。
export const getLongLoginSettings = async (id: string, options?: RequestControlOptions): Promise<LongLoginSettings> => {
  return runContractRequest(/* signal 是本次长期登录设置读取请求的超时与取消控制信号。 */ signal => contractClient.GET('/api/v1/accounts/{cid}/long-login', {
    params: { path: { cid: id } },
    signal,
  }), options);
};

// setLongLoginSettings 设置长期登录开关。
export const setLongLoginSettings = async (id: string, enabled: boolean, options?: RequestControlOptions): Promise<LongLoginSettings> => {
  return runContractRequest(/* signal 是本次长期登录设置更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/long-login', {
    params: { path: { cid: id } },
    body: { enabled },
    signal,
  }), options);
};

export interface PasswordLoginStartResponse {
  /** success 表示是否成功。 */ success: boolean;
  /** session_id 表示会话标识。 */ session_id?: string;
  /** status 表示状态值。 */ status?: 'processing' | 'failed';
  /** message 表示消息数据。 */ message?: string;
}

export interface PasswordLoginStatusResponse {
  /** status 表示状态值。 */ status: 'processing' | 'success' | 'failed' | 'verification_required' | 'not_found' | 'error';
  /** message 表示消息数据。 */ message?: string;
  /** account_id 表示账号标识。 */ account_id?: string;
  /** is_new_account 表示是否为新账号。 */ is_new_account?: boolean;
  /** cookie_count 表示登录凭证数量。 */ cookie_count?: number;
  /** verification_url 表示验证地址。 */ verification_url?: string;
  /** screenshot_path 表示验证截图路径。 */ screenshot_path?: string;
  /** qr_code_url 表示二维码地址。 */ qr_code_url?: string;
  /** error 保存密码登录流程返回的失败说明；前端只用于界面提示，不应记录或序列化登录凭证。 */ error?: string;
  /** reason 表示失败原因。 */ reason?: string;
}

// passwordLogin 执行密码登录。
export const passwordLogin = async (data: {
  /** account_id 表示账号标识。 */ account_id: string;
  /** account 表示账号。 */ account: string;
  /** password 表示密码。 */ password: string;
  /** show_browser 表示是否显示浏览器。 */ show_browser?: boolean;
}, options?: RequestControlOptions): Promise<PasswordLoginStartResponse> => {
  return runContractRequest(/* signal 是永久关闭的密码登录请求的超时与取消控制信号。 */ signal => contractClient.POST('/api/v1/password-login', {
    body: data,
    signal,
  }), options);
};

// checkPasswordLoginStatus 查询密码登录状态。
export const checkPasswordLoginStatus = async (sessionId: string, signal?: AbortSignal): Promise<PasswordLoginStatusResponse> => {
  // result 是永久关闭 operation 的理论成功类型；真实服务端恒定返回 password_login_disabled 错误。
  const result = runContractRequest(/* requestSignal 是永久关闭的密码登录查询请求的超时与取消控制信号。 */ requestSignal => contractClient.GET('/api/v1/password-login/check/{session_id}', {
    params: { path: { session_id: sessionId } },
    signal: requestSignal,
  }), { signal, timeoutMs: 10_000 });
  return result as unknown as Promise<PasswordLoginStatusResponse>;
};

// cancelPasswordLogin 取消密码登录。
export const cancelPasswordLogin = async (sessionId: string, options?: RequestControlOptions): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是永久关闭的密码登录取消请求的超时与取消控制信号。 */ signal => contractClient.DELETE('/api/v1/password-login/cancel/{session_id}', {
    params: { path: { session_id: sessionId } },
    signal,
  }), options);
};

// refreshAccountProfile 刷新账号资料。
export const refreshAccountProfile = async (id: string): Promise<CookieProfileResponse> => {
  return runContractRequest(/* signal 是本次账号资料刷新请求的超时与取消控制信号。 */ signal => contractClient.POST('/api/v1/accounts/{cid}/refresh-profile', {
    params: { path: { cid: id } },
    signal,
  }));
};

// updateAccountLoginInfo 更新账号登录信息。
export const updateAccountLoginInfo = async (id: string, data: {
  /** username 表示用户名。 */ username?: string;
  /** login_password 表示登录密码。 */ login_password?: string;
  /** clear_password 表示是否清理登录密码。 */ clear_password?: boolean;
  /** show_browser 表示是否显示浏览器。 */ show_browser?: boolean;
}): Promise<OperationResponse> => {
  return runContractRequest(/* signal 是本次账号登录信息更新请求的超时与取消控制信号。 */ signal => contractClient.PUT('/api/v1/accounts/{cid}/login-info', {
    params: { path: { cid: id } },
    body: data,
    signal,
  }));
};

// getAllAISettings 读取全部人工智能设置。
export const getAllAISettings = async (options?: RequestControlOptions): Promise<Record<string, AIReplySettings>> => {
  const response = await runContractRequest(/* signal 控制全部账号 AI 设置读取的取消和超时。 */ signal => contractClient.GET('/api/v1/settings/ai-reply', { signal }), options) as unknown;
  // settings 是兼容直接映射、data 包裹和 null 的账号 AI 设置索引。
  return objectFrom<Record<string, AIReplySettings>>(response, ['settings', 'data', 'result']) || {};
};


// getAccountAISettings 读取账号人工智能设置。
export const getAccountAISettings = async (cookieId: string, options?: RequestControlOptions): Promise<AIReplySettingsResponse> => {
    return runContractRequest(/* signal 控制账号 AI 设置读取的取消和超时。 */ signal => contractClient.GET('/api/v1/settings/ai-reply/{cookie_id}', { params: { path: { cookie_id: cookieId } }, signal }), options) as unknown as Promise<AIReplySettingsResponse>;
}

// updateAccountAISettings 更新账号人工智能设置。
export const updateAccountAISettings = async (cookieId: string, settings: Partial<AIReplySettings>, options?: RequestControlOptions): Promise<OperationResponse> => {
  // payload 请求载荷，用于当前 API 处理流程。
  const payload = {
    ai_enabled: settings.ai_enabled ?? false,
    auto_adjust_price_enabled: settings.auto_adjust_price_enabled ?? false,
    max_discount_percent: settings.max_discount_percent ?? 10,
    max_discount_amount: settings.max_discount_amount ?? 100,
    max_bargain_rounds: settings.max_bargain_rounds ?? 3,
    custom_prompts: settings.custom_prompts ?? '',
    ai_mode: settings.ai_mode ?? 'bargain_only',
    // 调用方未提供订单阶段开关时省略该字段，由服务端保留已保存的值，避免局部更新把开关意外重置。
    ...(settings.order_context_enabled === undefined ? {} : { order_context_enabled: settings.order_context_enabled }),
    ...(settings.persona_id === undefined ? {} : { persona_id: settings.persona_id }),
    ...(settings.persona_custom === undefined ? {} : { persona_custom: settings.persona_custom }),
    ...(settings.shop_knowledge === undefined ? {} : { shop_knowledge: settings.shop_knowledge }),
    ...(settings.ai_temperature === undefined ? {} : { ai_temperature: settings.ai_temperature }),
    ...(settings.ai_omni_enabled === undefined ? {} : { ai_omni_enabled: settings.ai_omni_enabled }),
    ...(settings.ai_tools_enabled === undefined ? {} : { ai_tools_enabled: settings.ai_tools_enabled }),
    ...(settings.ai_daily_budget === undefined ? {} : { ai_daily_budget: settings.ai_daily_budget }),
    ...(settings.ai_stream_enabled === undefined ? {} : { ai_stream_enabled: settings.ai_stream_enabled }),
    ...(settings.ai_protocol === undefined ? {} : { ai_protocol: settings.ai_protocol }),
    ...(settings.chat_context_limit === undefined ? {} : { chat_context_limit: settings.chat_context_limit }),
  };
  return runContractRequest(/* signal 控制账号 AI 设置更新的取消和超时。 */ signal => contractClient.PUT('/api/v1/settings/ai-reply/{cookie_id}', { params: { path: { cookie_id: cookieId } }, body: payload, signal }), options);
}

/** AIKnowledgeCandidate 是 AI 从聊天记录中提炼出的一条待确认问答。 */
export interface AIKnowledgeCandidate {
  question: string;
  answer: string;
}

/** AIKnowledgeLearnScope 控制 AI 学习读取聊天记录的范围。 */
export interface AIKnowledgeLearnScope {
  // chatLimit 是读取最近多少个会话。
  chatLimit?: number;
  // perChatLimit 是每个会话读取最近多少条文字消息。
  perChatLimit?: number;
}

// learnKnowledgeFromChats 让 AI 读取账号历史聊天记录并提炼待确认的常见问答，不直接写入知识库。
export const learnKnowledgeFromChats = async (cookieId: string, scope?: AIKnowledgeLearnScope): Promise<AIKnowledgeCandidate[]> => {
  const response = await fetch('/api/v1/ai-knowledge-learn/scan', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cookie_id: cookieId,
      ...(scope?.chatLimit !== undefined ? { chat_limit: scope.chatLimit } : {}),
      ...(scope?.perChatLimit !== undefined ? { per_chat_limit: scope.perChatLimit } : {}),
    }),
  });
  const data = await response.json().catch(() => ({})) as { rows?: AIKnowledgeCandidate[]; message?: string; error?: string };
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `AI 学习失败 (${response.status})`);
  }
  return Array.isArray(data.rows) ? data.rows : [];
};

// previewAIReply 按账号当前角色卡与知识库试问 AI，不向买家发送消息。
export const previewAIReply = async (cookieId: string, question: string, options?: RequestControlOptions): Promise<string> => {
  const response = await runContractRequest(/* signal 控制 AI 试问请求的取消和超时。 */ signal => contractClient.POST('/api/v1/settings/ai-reply-preview', {
    body: { cookie_id: cookieId, question },
    signal,
  }), options);
  return response.reply;
};


// parseNotificationEventTypes 解析通知事件类型。
const parseNotificationEventTypes = (raw: unknown): NotificationEventType[] => {
  if (Array.isArray(raw)) return raw.filter(Boolean) as NotificationEventType[];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    // parsed 转换后的数值，用于当前 API 处理流程。
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter(Boolean) as NotificationEventType[];
  } catch {
    // fall back to legacy comma/semicolon separated values
  }
  return raw.split(/[,\s;]+/).map(/* 当前回调用于处理集合元素或接口响应。 */ v => v.trim()).filter(Boolean) as NotificationEventType[];
};

// getNotificationChannels 读取通知渠道。
export const getNotificationChannels = async (options?: RequestControlOptions): Promise<{ /** success 表示是否成功。 */ success: boolean; /** data 表示数据。 */ data?: NotificationChannel[] }> => {
  // result 接口响应结果，用于当前 API 处理流程。
  const result = await runContractRequest(/* signal 控制账号页通知渠道读取的取消和超时。 */ signal => contractClient.GET('/api/v1/notifications/channels', { signal }), options) as unknown;
  // channels 通知渠道列表，用于当前 API 处理流程。
  const channels = collectionFrom<NotificationChannelResponse>(result, ['data', 'channels', 'items']).map(/* 当前回调用于处理集合元素或接口响应。 */ (item: NotificationChannelResponse) => {
		// parsedConfig 是列表摘要刻意不返回渠道秘密时使用的空编辑初始值。
		const parsedConfig: Record<string, unknown> = {};
    // normalizedType 是兼容旧渠道别名后的前端渠道类型。
    const normalizedType = (item.type === 'ding_talk' ? 'dingtalk' : (item.type === 'lark' ? 'feishu' : item.type)) as NotificationChannel['type'];
    return {
      id: String(item.id),
      name: item.name,
		type: normalizedType,
      config: parsedConfig,
      event_types: parseNotificationEventTypes(item.event_types),
      enabled: item.enabled,
    };
  });
  return { success: true, data: channels };
}


// 账号 ↔ 渠道 绑定（覆盖式）
export const getAccountBindings = async (cookieId: string, options?: RequestControlOptions): Promise<number[]> => {
  // response 是兼容直接绑定对象、data 包裹和 null 的通知绑定响应。
  const response = await runContractRequest(/* signal 控制账号页通知绑定读取的取消和超时。 */ signal => contractClient.GET('/api/v1/notifications/accounts/{cid}/bindings', { params: { path: { cid: cookieId } }, signal }), options) as unknown;
  // result 是去除历史包裹后的账号通知绑定对象。
  const result = objectFrom<Partial<AccountBindingsResponse>>(response, ['data', 'result']) || {};
  return Array.isArray(result.channel_ids) ? result.channel_ids : [];
}

// 以下为 AI 增强与运营增强接口；与同源后端共享登录 Cookie。
const opsRequest = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  if (!response.ok) throw new Error(`请求失败 (${response.status})`);
  return response.json() as Promise<T>;
};

export interface AccountModelOverride {
  model: string;
  base_url: string;
  protocol: string;
  api_key_configured: boolean;
}

export interface AIUsageRow {
  day: string;
  calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  failures: number;
  total_latency_ms: number;
}

export interface AIKnowledgeRow {
  id: number;
  cookie_id: string;
  item_id: string;
  title: string;
  content: string;
}

export interface DeliveryExceptionRow {
  id: number;
  cookie_id: string;
  order_id: string;
  item_id: string;
  status: string;
  event_type: string;
  summary: string;
  reason: string;
  created_at: number;
}

export interface DeliveryRetryCategoryCount {
  key: string;
  label: string;
  count: number;
}

export interface DeliveryRetryRow {
  run_id: number;
  cookie_id: string;
  order_id: string;
  item_id: string;
  item_title: string;
  status: string;
  category: string;
  category_label: string;
  error_message: string;
  attempts: number;
  max_attempts: number;
  next_retry_at: number;
  sent_count: number;
  allowed: string[];
  updated_at: string;
}

export interface DeliveryRetryStats {
  total: number;
  retrying: number;
  exhausted: number;
  needs_review: number;
  deterministic: number;
  by_category: DeliveryRetryCategoryCount[];
}

export interface DeliveryRetryEvent {
  id: number;
  run_id: number;
  cookie_id: string;
  order_id: string;
  action: string;
  note: string;
  created_at: number;
}

export interface DeliveryRetryTrendDay {
  day: string;
  count: number;
}

export interface DeliveryRetryCenter {
  max_attempts: number;
  stats: DeliveryRetryStats;
  rows: DeliveryRetryRow[];
  events?: DeliveryRetryEvent[];
  trend?: DeliveryRetryTrendDay[];
  batch?: { retryable: number; deterministic: number };
}

export interface AIReplyAuditRow {
  id: number;
  cookie_id: string;
  chat_id: string;
  buyer_id: string;
  item_id: string;
  user_text: string;
  reply_text: string;
  status: string;
  source: string;
  reason: string;
  created_at: number;
}

// previewAIReplyStream 逐段回调模型输出，返回完整试问回复。
export const previewAIReplyStream = async (cookieId: string, question: string, onDelta?: (delta: string) => void): Promise<string> => {
  const response = await fetch('/api/v1/ai-reply-preview-stream', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookie_id: cookieId, question }),
  });
  if (!response.ok || !response.body) throw new Error(`试问失败 (${response.status})`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let errorMessage = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const chunk = JSON.parse(line) as { delta?: string; reply?: string; error?: string };
        if (chunk.delta) { answer += chunk.delta; onDelta?.(chunk.delta); }
        if (chunk.reply) answer = chunk.reply;
        if (chunk.error) errorMessage = chunk.error;
      } catch { /* 忽略不完整行 */ }
    }
  }
  if (errorMessage) throw new Error(errorMessage);
  return answer;
};

export const getAccountModel = (cookieId: string) =>
  opsRequest<AccountModelOverride>(`/api/v1/ai-account-model?cookie_id=${encodeURIComponent(cookieId)}`);

export const saveAccountModel = (body: {
  cookie_id: string; model?: string; base_url?: string; protocol?: string;
  api_key?: string; clear_key?: boolean; clear_override?: boolean;
}) => opsRequest<{ success: boolean }>('/api/v1/ai-account-model', { method: 'PUT', body: JSON.stringify(body) });

export const getAIUsage = (cookieId: string, days = 14) =>
  opsRequest<{ rows: AIUsageRow[] }>(`/api/v1/ai-usage?cookie_id=${encodeURIComponent(cookieId)}&days=${days}`);

export const listAIKnowledge = (cookieId: string, itemId = '') =>
  opsRequest<{ rows: AIKnowledgeRow[] }>(`/api/v1/ai-item-knowledge?cookie_id=${encodeURIComponent(cookieId)}&item_id=${encodeURIComponent(itemId)}`);

export const saveAIKnowledge = (body: { id?: number; cookie_id: string; item_id?: string; title: string; content: string }) =>
  opsRequest<{ success: boolean }>('/api/v1/ai-item-knowledge', { method: 'POST', body: JSON.stringify(body) });

export const deleteAIKnowledge = (id: number, cookieId: string) =>
  opsRequest<{ success: boolean }>(`/api/v1/ai-item-knowledge/${id}?cookie_id=${encodeURIComponent(cookieId)}`, { method: 'DELETE' });

// AIPluginParam 描述 AI 插件的一个工具参数。
export interface AIPluginParam {
  name: string;
  type: string;
  description: string;
  required: boolean;
}

// AIPluginRow 描述一条预置或自定义 AI 插件（密钥永不返回明文）。
export interface AIPluginRow {
  id: number;
  code: string;
  name: string;
  description: string;
  icon: string;
  kind: string;
  builtin_key: string;
  endpoint: string;
  method: string;
  headers: Record<string, string>;
  params: AIPluginParam[];
  result_path: string;
  api_key_configured: boolean;
  enabled: boolean;
  is_builtin: boolean;
  created_at: number;
  updated_at: number;
}

export const listAIPlugins = () =>
  opsRequest<{ rows: AIPluginRow[] }>('/api/v1/ai-plugins');

export const saveAIPlugin = (body: {
  id?: number; code: string; name: string; description: string; icon?: string;
  endpoint?: string; method?: string; headers?: Record<string, string>;
  params?: AIPluginParam[]; result_path?: string; api_key?: string;
  clear_key?: boolean; enabled?: boolean;
}) => opsRequest<{ success: boolean; row: AIPluginRow }>('/api/v1/ai-plugins', {
  method: 'POST', body: JSON.stringify(body),
});

export const toggleAIPlugin = (id: number, enabled: boolean) =>
  opsRequest<{ success: boolean }>(`/api/v1/ai-plugins/${id}/enabled`, {
    method: 'PUT', body: JSON.stringify({ enabled }),
  });

export const deleteAIPlugin = (id: number) =>
  opsRequest<{ success: boolean }>(`/api/v1/ai-plugins/${id}`, { method: 'DELETE' });

export const testAIPlugin = (body: {
  id?: number; code?: string; name?: string; description?: string; icon?: string;
  endpoint?: string; method?: string; headers?: Record<string, string>;
  params?: AIPluginParam[]; result_path?: string; api_key?: string;
  args: Record<string, string>;
}) => opsRequest<{ fact: string; result: unknown }>('/api/v1/ai-plugins/test', {
  method: 'POST', body: JSON.stringify(body),
});

export const listDeliveryExceptions = () =>
  opsRequest<{ rows: DeliveryExceptionRow[] }>('/api/v1/delivery-exceptions');

// opsAction 发送会返回统一错误对象的写操作请求，优先展示服务端的中文 message。
const opsAction = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  if (!response.ok) {
    let message = `请求失败 (${response.status})`;
    try {
      const body = await response.json() as { message?: string; error?: string };
      message = body.message || body.error || message;
    } catch {
      // 响应体不是 JSON 时保留状态码提示。
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
};

export const getDeliveryRetryCenter = () =>
  opsRequest<DeliveryRetryCenter>('/api/v1/delivery-retry-center');

export const retryDeliveryRun = (runId: number) =>
  opsAction<{ success: boolean }>(`/api/v1/delivery-retry-center/${runId}/retry`, { method: 'POST' });

export const ignoreDeliveryRun = (runId: number) =>
  opsAction<{ success: boolean }>(`/api/v1/delivery-retry-center/${runId}/ignore`, { method: 'POST' });

export const retryAllDeliveryRuns = () =>
  opsAction<{ success: boolean; retried: number; skipped: number }>('/api/v1/delivery-retry-center/retry-all', { method: 'POST' });

export const ignoreAllDeterministicRuns = () =>
  opsAction<{ success: boolean; ignored: number; skipped: number }>('/api/v1/delivery-retry-center/ignore-all-deterministic', { method: 'POST' });

export const listAIReplyAudits = (cookieId = '', status = '', limit = 50) => {
  const params = new URLSearchParams();
  if (cookieId) params.set('cookie_id', cookieId);
  if (status) params.set('status', status);
  params.set('limit', String(limit));
  return opsRequest<{ success: boolean; rows: AIReplyAuditRow[] }>(`/api/v1/ai-reply-audits?${params.toString()}`);
};

export const checkStockAlerts = (threshold = 5) =>
  opsRequest<{ sent: number }>(`/api/v1/stock-alerts/check?threshold=${threshold}`, { method: 'POST' });

export const checkOpsReminders = () =>
  opsRequest<{ sent: number }>('/api/v1/ops-reminders/check', { method: 'POST' });

export const ordersExportCSVUrl = (
  cookieId = '',
  filters: { status?: string; q?: string; from?: string; to?: string } = {},
) => {
  const params = new URLSearchParams();
  if (cookieId) params.set('cookie_id', cookieId);
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  const query = params.toString();
  return `/api/v1/orders/export.csv${query ? `?${query}` : ''}`;
};
