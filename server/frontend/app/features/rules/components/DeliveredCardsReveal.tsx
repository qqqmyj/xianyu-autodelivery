import { Eye,EyeOff } from 'lucide-react';
import React from 'react';
import { useDeliveredCardsReveal } from '../auditLog';

// DeliveredCardsRevealProps 描述按需查看已发卡密所需的订单号。
export interface DeliveredCardsRevealProps {
  // orderId 是要查看已发卡密的订单号；切换订单会清空已展示的明文。
  orderId: string;
}

// DeliveredCardsReveal 默认遮罩已发卡密，用户点击后才读取并显示明文，再次点击或离开即清空。
const DeliveredCardsReveal: React.FC<DeliveredCardsRevealProps> = ({ orderId }) => {
  // reveal 保存按需读取状态与操作。
  const reveal = useDeliveredCardsReveal(orderId);
  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface-subtle p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-ink sm:text-sm">已发卡密</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted sm:text-xs">卡密正文属于敏感内容，默认遮罩，仅在你主动查看时读取。</p>
        </div>
        {reveal.cards === null ? (
          <button type="button" onClick={reveal.reveal} disabled={reveal.loading} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-neutral-100 disabled:opacity-50">
            <Eye className="w-3.5 h-3.5" />
            {reveal.loading ? '读取中…' : '查看卡密'}
          </button>
        ) : (
          <button type="button" onClick={reveal.hide} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-neutral-100">
            <EyeOff className="w-3.5 h-3.5" />
            隐藏
          </button>
        )}
      </div>
      {reveal.error ? <p className="text-xs text-red-600 sm:text-sm">{reveal.error}</p> : null}
      {reveal.cards === null ? (
        <p className="font-mono text-[13px] tracking-widest text-muted">••••••••••••</p>
      ) : reveal.cards.length === 0 ? (
        <p className="text-xs text-muted sm:text-sm">该订单没有可查看的发卡记录。</p>
      ) : (
        <ul className="space-y-1.5">
          {reveal.cards.map(/* card 是一条已发卡密记录。 */ card => (
            <li key={card.id} className="rounded-lg bg-white p-2.5 text-xs sm:text-sm">
              <p className="text-[11px] text-muted">{card.cardName}</p>
              <p className="font-mono break-all text-ink">{card.content}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default DeliveredCardsReveal;
