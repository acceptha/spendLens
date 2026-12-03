import { categoryLabel, type CategoryNames } from "../lib/categories";
import { ro } from "../lib/format";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";

export type SameMerchantOffer = { id: string; merchant: string; category: string; count: number };

/** 카테고리 수정 직후 "같은 가맹점 N건도 바꿀까요?" 제안. */
export function SameMerchantBanner({ offer, onApply, onDismiss, pending, categoryNames }: {
  offer: SameMerchantOffer;
  onApply: () => void;
  onDismiss: () => void;
  pending: boolean;
  /** 추가 카테고리 이름 */
  categoryNames?: CategoryNames;
}) {
  const label = categoryLabel(offer.category, categoryNames);
  return (
    <Alert tone="info" className="mb-4 flex flex-wrap items-center gap-2">
      <span className="flex-1 min-w-0">
        {`같은 가맹점 '${offer.merchant}' 거래 ${offer.count}건도 '${label}'${ro(label)} 바꿀까요?`}
      </span>
      <Button onClick={onApply} disabled={pending}>모두 변경</Button>
      <button onClick={onDismiss} className="px-2 py-1 text-info-on hover:text-label-strong">
        닫기
      </button>
    </Alert>
  );
}
