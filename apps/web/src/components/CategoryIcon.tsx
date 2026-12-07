import {
  ArrowDownLeft, ArrowLeftRight, BriefcaseBusiness, CircleHelp, Coffee, CreditCard, Gamepad2, Gift,
  HeartPulse, House, PiggyBank, Repeat, Send, ShieldCheck, ShoppingBag, ShoppingCart, Smartphone,
  Tag, TrainFront, Utensils, Wallet, type LucideIcon,
} from "lucide-react";
import type { CustomCategory } from "../lib/categories";
import { categoryColor } from "../lib/categoryColors";

const ICONS: Record<string, LucideIcon> = {
  food: Utensils,
  snack: Coffee,
  groceries: ShoppingCart,
  transport: TrainFront,
  health: HeartPulse,
  entertainment: Gamepad2,
  shopping: ShoppingBag,
  sent: Send,
  unknown: CircleHelp,
  housing: House,
  telecom: Smartphone,
  insurance: ShieldCheck,
  subscription: Repeat,
  savings: PiggyBank,
  salary: Wallet,
  allowance: Gift,
  side_income: BriefcaseBusiness,
  received: ArrowDownLeft,
  card_payment: CreditCard,
  own_transfer: ArrowLeftRight,
};

/** 카테고리 아이콘 — 카테고리 고정 색의 옅은 바탕 위에 그린다. 사용자가 추가한 카테고리는 꼬리표 아이콘.
 *  장식이라 스크린리더에는 숨긴다 — 카테고리 이름은 항상 옆에 글자로 둔다. */
export function CategoryIcon({ category, custom }: { category: string; custom?: CustomCategory[] }) {
  const color = categoryColor(category, custom);
  const Icon = ICONS[category] ?? Tag;
  return (
    <span
      aria-hidden="true"
      data-color={color}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded bg-${color}-100 text-${color}-700`}
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}
