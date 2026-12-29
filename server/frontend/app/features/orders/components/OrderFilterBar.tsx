import { Search,User as UserIcon } from 'lucide-react';
import React from 'react';
import type { AccountDetail } from '../api';
import { orderStatusOptions } from '../state';

// OrderFilterBarProps 描述订单状态、账号和文本筛选所需的页面状态。
export interface OrderFilterBarProps {
  // filter 是当前订单状态筛选值。
  filter: string;
  // onFilterChange 响应订单状态筛选切换。
  onFilterChange: (value: string) => void;
  // accountFilter 是当前账号筛选值。
  accountFilter: string;
  // onAccountFilterChange 响应账号筛选切换。
  onAccountFilterChange: (value: string) => void;
  // accounts 是账号下拉框的数据源。
  accounts: AccountDetail[];
  // accountName 将账号 ID 转换为展示名称。
  accountName: (cookieId: string) => string;
  // searchText 是搜索框当前输入值。
  searchText: string;
  // onSearchChange 响应订单搜索输入。
  onSearchChange: (value: string) => void;
}

// OrderFilterBar 渲染订单状态、账号和关键词筛选工具栏。
export const OrderFilterBar: React.FC<OrderFilterBarProps> = ({
  filter,
  onFilterChange,
  accountFilter,
  onAccountFilterChange,
  accounts,
  accountName,
  searchText,
  onSearchChange,
}) => {
  // handleStatusClick 将用户选择的状态传回订单页面。
  const handleStatusClick = (event: React.MouseEvent<HTMLButtonElement>) => onFilterChange(event.currentTarget.dataset.status || 'all');
  // handleAccountChange 将用户选择的账号传回订单页面。
  const handleAccountChange = (event: React.ChangeEvent<HTMLSelectElement>) => onAccountFilterChange(event.target.value);
  // handleSearchChange 将用户输入传回订单页面。
  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => onSearchChange(event.target.value);

  return (
    <div className="p-2.5 sm:p-3 border-b border-line/70 space-y-2 bg-surface">
      <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl bg-surface-subtle p-1">
        {orderStatusOptions.map(
          // option 是当前订单状态筛选标签配置。
          option => (
            <button
              key={option.key}
              data-status={option.key}
              onClick={handleStatusClick}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${filter === option.key ? 'bg-brand text-on-contrast shadow-xs' : 'text-muted hover:text-ink'}`}
            >
              {option.label}
            </button>
          ),
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 md:flex md:w-auto">
        <div className="relative min-w-0">
          <UserIcon className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <select
            aria-label="按账号筛选订单"
            value={accountFilter}
            onChange={handleAccountChange}
            className="ios-input pl-8 pr-6 py-1.5 rounded-lg w-full md:w-40 bg-surface border border-line/70 text-xs"
          >
            <option value="">全部账号</option>
            {accounts.map(
              // account 是当前账号筛选下拉项。
              account => <option key={account.id} value={account.id}>{accountName(account.id)}</option>,
            )}
          </select>
        </div>
        <div className="relative group min-w-0">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted group-focus-within:text-brand transition-colors" />
          <input
            type="text"
            placeholder="搜索订单号/商品/买家..."
            value={searchText}
            onChange={handleSearchChange}
            className="ios-input pl-8 pr-3 py-1.5 rounded-lg w-full md:w-56 bg-surface border border-line/70 text-xs focus:ring-0"
          />
        </div>
      </div>
    </div>
  );
};
