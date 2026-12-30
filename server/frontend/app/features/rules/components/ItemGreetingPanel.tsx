import { AlertCircle, Edit, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useItemGreetings } from '../itemGreetings';
import type { ItemGreetingRule } from '../api';
import ItemMultiSelect from './ItemMultiSelect';
import Toast from './Toast';
import { ImageSourceField } from '../../../../shared/ui/ImageSourceField';
import type { LibraryImageChooserComponent } from '../../../../shared/ui/imageSource';

// ITEM_GREETING_TOAST_MS 是操作提示的自动消失时长（毫秒）。
const ITEM_GREETING_TOAST_MS = 2500;

/** ItemGreetingPanelProps 描述商品首次回复面板需要的账号上下文。 */
interface ItemGreetingPanelProps {
  /** accountID 是规则页当前选择的账号；空串表示全部账号，此时不能新建规则。 */
  accountID: string;
  /** libraryImageChooser 是应用壳注入的图片库选择器；缺省时只能填写外链图片。 */
  libraryImageChooser?: LibraryImageChooserComponent;
}

/** ItemGreetingPanel 展示并编辑“买家首次咨询指定商品时自动发送一次”的回复规则。 */
const ItemGreetingPanel: React.FC<ItemGreetingPanelProps> = ({ accountID, libraryImageChooser }) => {
  // greetings 汇总规则列表、编辑草稿和写操作；所有请求都由 Hook 负责取消与过期丢弃。
  const greetings = useItemGreetings(accountID);
  // draft、toast 是编辑中的草稿与操作提示。
  const { draft, toast, dismissToast } = greetings;

  useEffect(/* 当前副作用在出现提示后定时清除，卸载或提示变化时清理计时器。 */ () => {
    if (!toast) return;
    // timer 是提示自动消失的计时器。
    const timer = window.setTimeout(dismissToast, ITEM_GREETING_TOAST_MS);
    return /* 当前回调清理未触发的提示计时器。 */ () => window.clearTimeout(timer);
  }, [toast, dismissToast]);

  // confirmDelete 在用户确认后删除规则。
  const confirmDelete = (rule: ItemGreetingRule) => {
    if (window.confirm(`确定删除首次回复规则“${rule.name || rule.reply_content.slice(0, 12)}”吗？`)) void greetings.remove(rule.id);
  };

  return (
    <section className="space-y-2.5">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-2 rounded-lg border border-info-100 bg-info-50 px-3 py-2 text-[12px] leading-snug text-info-700">
          <AlertCircle className="mt-0.5 w-3.5 h-3.5 shrink-0" />
          <span>买家就所选商品发来的第一条消息，会先收到这里的回复，再按关键词、AI、默认回复照常处理；同一会话只发送一次。</span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {accountID && (
            <button
              onClick={/* 当前回调清空该账号的首次回复发送记录。 */ () => { if (window.confirm('清空后，买家下次咨询会再次收到首次回复，确定吗？')) void greetings.clearRecords(accountID); }}
              className="ios-btn-secondary whitespace-nowrap rounded-lg px-3 py-1.5 text-[11.5px]"
            >
              清空发送记录
            </button>
          )}
          <button
            onClick={/* 当前回调为当前账号打开新建编辑器。 */ () => greetings.openCreate(accountID)}
            disabled={!accountID}
            title={accountID ? undefined : '请先在右上角选择账号'}
            className="ios-btn-primary flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11.5px] disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            新增首次回复
          </button>
        </div>
      </div>

      {greetings.loadError && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">加载失败：{greetings.loadError}</div>}

      <div className="space-y-2">
        {greetings.rules.map(/* 当前回调渲染单条首次回复规则。 */ rule => (
          <div key={rule.id} className={`ios-card flex flex-col gap-2 p-3 sm:p-4 md:flex-row md:items-center md:justify-between ${rule.enabled ? 'border-emerald-200' : ''}`}>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="truncate text-[13.5px] font-bold text-ink">{rule.name || '未命名规则'}</h3>
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${rule.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-subtle text-muted'}`}>{rule.enabled ? '已启用' : '已停用'}</span>
                <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">{rule.item_ids.length} 个商品</span>
              </div>
              <div className="line-clamp-2 text-[12.5px] text-muted">{rule.reply_content || rule.reply_image_url || (rule.reply_library_image_id ? `图片库图片 #${rule.reply_library_image_id}` : '')}</div>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-1 border-t border-line pt-2 md:border-t-0 md:border-l md:pt-0 md:pl-3">
              <button onClick={/* 当前回调切换启停。 */ () => void greetings.toggle(rule)} className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold text-muted hover:bg-surface-subtle hover:text-ink">{rule.enabled ? '停用' : '启用'}</button>
              <button onClick={/* 当前回调打开编辑器。 */ () => greetings.openEdit(rule)} className="rounded-lg p-2 text-muted hover:bg-surface-subtle hover:text-ink" title="编辑"><Edit className="w-4 h-4" /></button>
              <button onClick={/* 当前回调确认后删除。 */ () => confirmDelete(rule)} className="rounded-lg p-2 text-muted hover:bg-red-50 hover:text-red-600" title="删除"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
        {!greetings.loading && !greetings.loadError && greetings.rules.length === 0 && <div className="ios-card py-14 text-center text-sm text-muted">暂无商品首次回复规则</div>}
      </div>

      {draft && createPortal(
        <div className="modal-overlay">
          <div className="modal-container">
            <div className="modal-header">
              <div className="flex items-center justify-between w-full">
                <h3 className="text-2xl font-extrabold text-gray-900">{draft.id ? '编辑首次回复' : '新增首次回复'}</h3>
                <button onClick={greetings.closeEditor} className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 transition-colors" title="关闭"><X className="w-5 h-5 text-gray-600" /></button>
              </div>
            </div>
            <div className="modal-body space-y-5">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">规则名称（可选）</label>
                <input value={draft.name} onChange={/* 当前回调更新规则名称。 */ event => greetings.setDraft({ ...draft, name: event.target.value })} className="w-full ios-input px-4 py-3 rounded-xl" placeholder="例如：手机类商品欢迎语" />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="block text-sm font-bold text-gray-700">适用商品</label>
                  {draft.cookie_id && (
                    <button
                      type="button"
                      onClick={() => void greetings.syncDraftItems(draft.cookie_id)}
                      disabled={greetings.syncingItems}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink hover:text-black disabled:opacity-50 px-2 py-0.5 rounded-md bg-gray-100 hover:bg-gray-200 transition-colors"
                      title="从闲鱼拉取该账号的在售商品"
                    >
                      <RefreshCw className={`w-3 h-3 ${greetings.syncingItems ? 'animate-spin' : ''}`} />
                      {greetings.syncingItems ? '同步中…' : '同步该账号商品'}
                    </button>
                  )}
                </div>
                <ItemMultiSelect options={greetings.draftItems} value={draft.item_ids} onChange={/* 当前回调更新商品集合。 */ itemIDs => greetings.setDraft({ ...draft, item_ids: itemIDs })} placeholder="选择需要首次回复的商品" />
                <p className="mt-2 text-xs text-gray-400">同一账号下，一个商品只能属于一条首次回复规则；如果列表为空，点右上角「同步该账号商品」即可拉取。</p>
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">回复内容</label>
                <textarea value={draft.reply_content} onChange={/* 当前回调更新回复文字。 */ event => greetings.setDraft({ ...draft, reply_content: event.target.value })} placeholder="例如：你好{send_user_name}，欢迎咨询，在的~" className="w-full ios-input px-4 py-3 rounded-xl h-32 resize-none" />
                <p className="mt-2 text-xs text-gray-400">支持变量：{'{send_user_name}'} {'{send_user_id}'} {'{send_message}'} {'{item_id}'}</p>
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">回复图片（可选）</label>
                <ImageSourceField value={{ url: draft.reply_image_url, libraryImageId: draft.reply_library_image_id }} onChange={/* source 是用户选择的新图片来源；外链与图片库图片互斥。 */ source => greetings.setDraft({ ...draft, reply_image_url: source.url, reply_library_image_id: source.libraryImageId })} chooser={libraryImageChooser} />
              </div>
              <label className="flex items-center justify-between p-4 bg-gray-50 rounded-xl text-sm font-bold text-gray-800">
                <span>启用此规则</span>
                <input type="checkbox" checked={draft.enabled} onChange={/* 当前回调更新启用状态。 */ event => greetings.setDraft({ ...draft, enabled: event.target.checked })} className="w-5 h-5" />
              </label>
            </div>
            <div className="modal-footer">
              <button onClick={greetings.closeEditor} className="px-5 py-3 rounded-2xl font-bold bg-gray-100 hover:bg-gray-200 text-gray-700">取消</button>
              <button onClick={/* 当前回调保存草稿。 */ () => void greetings.save()} disabled={greetings.submitState.submitting} className="ios-btn-primary px-6 py-3 rounded-2xl font-extrabold disabled:opacity-50">{greetings.submitState.submitting ? '保存中…' : '保存'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      <Toast toast={toast} />
    </section>
  );
};

export default ItemGreetingPanel;
