import React from 'react';

interface PageHeaderProps {
  /** title 是页面主标题，所有内页（在线聊天除外）共用同一字号与字重。 */ title: string;
  /** description 是标题下方的副标题，说明页面用途；为空时不渲染。 */ description?: React.ReactNode;
  /** children 是标题右侧的操作区（按钮、筛选等），窄屏下换到标题下方。 */ children?: React.ReactNode;
}

// PageHeader 采用 iOS Large Title 排版：大标题 + 次级说明 + 尾部操作区，无硬分隔线。
export const PageHeader: React.FC<PageHeaderProps> = ({ title, description, children }) => (
  <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
    <div className="min-w-0">
      <h1 className="ios-large-title">{title}</h1>
      {description && <p className="ios-page-description max-w-2xl">{description}</p>}
    </div>
    {children ? <div className="min-w-0 shrink-0">{children}</div> : null}
  </header>
);
