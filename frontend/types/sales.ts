/** Mirrors Modules\Sales resources. Prices are VAT-inclusive cents. */
import type { EtimsReceipt, EtimsStatus } from "@/types/compliance";

/** "credit" = on the customer's credit account (no money changes hands). */
export type TenderMethod = "cash" | "mpesa" | "card" | "credit";

export const TENDER_LABELS: Record<TenderMethod, string> = { cash: "Cash", mpesa: "M-PESA", card: "Card", credit: "On account" };
/** "not_required": the branch is outside eTIMS (Settings → Integrations), nothing goes to KRA. */
export type SaleEtimsStatus = EtimsStatus | "not_required";
export type ApprovalAction = "discount" | "override" | "void" | "refund" | "cash_drop" | "below_zero" | "credit" | "payout";
/** A bottle off the shelf, or a tot poured from the open bottle. */
export type SaleUnit = "bottle" | "tot";

export interface TillItem {
  variantId: number;
  displayName: string;
  sku: string;
  priceCents: number | null;
  minPriceCents: number | null;
  /** Charged to wholesale customers when set. */
  wholesalePriceCents: number | null;
  taxRatePercent: number;
  onFloor: number;
  /** For promotions targeting a category (or its parent) or a brand. */
  categoryIds: number[];
  brandId: number | null;
  /** Product photo; null shows a plain bottle tile. */
  imageUrl: string | null;
  /** Anything not recorded as 0% ABV: sold only in licensed hours when the lock is on. */
  alcoholic: boolean;
  /** Sell by tot: null when the item is not poured. */
  totMl: number | null;
  totPriceCents: number | null;
  /** ml left in the bottle currently open at the bar (null = none open). */
  openBottleMl: number | null;
}

export interface ScanResult {
  item: TillItem;
  units: number;
  packName: string | null;
}

export interface Approval {
  token: string;
  approver: { id: number; name: string };
  expiresInSeconds: number;
}

export interface SaleLinePayload {
  variantId: number;
  unit: SaleUnit;
  quantity: number;
  unitPriceCents?: number | null;
  discountCents?: number | null;
  approvalToken?: string | null;
}

export interface TenderPayload {
  method: TenderMethod;
  amountCents: number;
  reference?: string | null;
  cardLast4?: string | null;
  /** M-PESA: the Safaricom confirmation this payment uses. */
  confirmationId?: number | null;
}

export interface SalePayload {
  clientId: string;
  /** Offline till: when the sale really happened (ISO 8601). */
  occurredAt?: string | null;
  customerId?: number | null;
  customerPin?: string | null;
  /** Manager approval to sell more than the shop floor holds (Settings → stock). */
  stockApprovalToken?: string | null;
  /** Manager approval for a sale on account over the limit (or any, per Settings). */
  creditApprovalToken?: string | null;
  /** Offline M-PESA code: record now as unverified instead of waiting for Safaricom (a manager is told). */
  mpesaUnconfirmedOk?: boolean;
  lines: SaleLinePayload[];
  tenders: TenderPayload[];
}

export interface Sale {
  id: number;
  number: string;
  completedAt: string;
  /** Rung up on an offline till and sent later. */
  capturedOffline: boolean;
  /** Client-side only: a receipt printed offline, not yet on the server. */
  pendingSync?: boolean;
  status: "completed" | "partially_returned" | "returned";
  etimsStatus: SaleEtimsStatus;
  /** KRA details once signed; null while pending. */
  etims: EtimsReceipt | null;
  business: { name: string; kraPin: string | null };
  branch: { id: number; code: string; name: string };
  till: { id: number; name: string };
  cashier: { id: number; name: string };
  customerPin: string | null;
  customer: { id: number; name: string; isWholesale: boolean } | null;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  /** Cash rounding: cash taken minus cash due (Settings → Payments). */
  roundingCents: number;
  vatCents: number;
  returnedCents: number;
  costCents: number | null;
  grossProfitCents: number | null;
  lines: {
    id: number;
    variant: { id: number; displayName: string; sku: string };
    unit: SaleUnit;
    totMl: number | null;
    quantity: number;
    listPriceCents: number;
    unitPriceCents: number;
    discountCents: number;
    /** Promotion on the line, on top of the cashier's discount. */
    promotionDiscountCents: number;
    promotion: { id: number; name: string } | null;
    lineTotalCents: number;
    vatCents: number;
    taxRatePercent: number;
    returnedQuantity: number;
    approvedBy: { id: number; name: string } | null;
  }[];
  tenders: {
    method: TenderMethod;
    amountCents: number;
    tenderedCents: number | null;
    changeCents: number | null;
    reference: string | null;
    cardLast4: string | null;
    status: "confirmed" | "unverified";
  }[];
  returns: { id: number; number: string; totalCents: number; reason: string; etimsStatus: SaleEtimsStatus; toAccountCents: number; createdAt: string | null }[];
  receipt: ReceiptSettings;
}

/** How receipts look at this branch / till (Settings → Receipts). */
export interface ReceiptSettings {
  headerLines: string[];
  footerLines: string[];
  /** Large and bold under the shop name, e.g. "POCHI : 0700642433"; null = hidden. */
  paymentLine: string | null;
  /** In a box above the thank-you line, e.g. "Cell :0717009981/ 0717801260"; null = hidden. */
  contactLine: string | null;
  show: ("logo" | "cashier" | "customer" | "return_policy" | "loyalty")[];
  paperSize: "58mm" | "80mm" | "a4";
  /** For the return-policy line. */
  returnWindowDays: number;
  /** Licence numbers marked "print on receipt" (Compliance → Licences & permits). */
  licenceLines: string[];
  logo: string | null;
}

/** GET /sales/public/receipts/{token}: mirrors Modules\Sales\Http\Resources\PublicReceiptResource (no ids, costs or internal notes). */
export interface PublicReceipt {
  number: string;
  completedAt: string;
  status: Sale["status"];
  etimsStatus: SaleEtimsStatus;
  etims: EtimsReceipt | null;
  business: { name: string; kraPin: string | null };
  branch: { name: string };
  till: { name: string };
  /** Only when receipts show the cashier (Settings → Receipts). */
  cashier: { name: string } | null;
  customer: { name: string } | null;
  customerPin: string | null;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  roundingCents: number;
  vatCents: number;
  returnedCents: number;
  lines: {
    displayName: string;
    unit: SaleUnit;
    totMl: number | null;
    quantity: number;
    unitPriceCents: number;
    discountCents: number;
    promotionDiscountCents: number;
    promotionName: string | null;
    lineTotalCents: number;
  }[];
  tenders: { method: TenderMethod; amountCents: number; tenderedCents: number | null; changeCents: number | null }[];
  receipt: { headerLines: string[]; footerLines: string[]; licenceLines: string[]; paymentLine: string | null; contactLine: string | null; logo: string | null; returnPolicyDays: number | null };
}

export interface ReturnPayload {
  saleId: number;
  reason: string;
  /** Needed when refunds need a manager (Settings → Approvals). */
  approvalToken: string | null;
  lines: { saleLineId: number; quantity: number; restock: boolean }[];
}

export interface ShiftRow {
  id: number;
  tillId: number;
  tillName: string;
  branchId: number;
  user?: { id: number; name: string };
  openingFloatCents: number;
  openedAt: string;
  closedAt: string | null;
  isOpen: boolean;
  expectedCashCents: number | null;
  countedCashCents: number | null;
  varianceCents: number | null;
  salesCount: number;
  takings: { cashCents: number; mpesaCents: number; cardCents: number };
  closeNote: string | null;
  /** Cash moved to the safe during the shift. */
  dropsCents: number;
  /** Count by denomination, after closing. */
  countBreakdown: { denominationCents: number; count: number }[] | null;
  varianceReason: string | null;
  reviewedBy?: { id: number; name: string } | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** GET /sales/shifts/{id}/detail */
/** A manager's count of the drawer on a shared till that stays open (CashCheckResource). */
export interface CashCheck {
  id: number;
  shiftId: number;
  tillId: number;
  branchId: number;
  tillName?: string;
  countedBy?: { id: number; name: string };
  /** The last count (or the till opening) this check counts from. */
  periodStartedAt: string;
  countedAt: string;
  expectedCashCents: number;
  countedCashCents: number;
  varianceCents: number;
  countBreakdown: { denominationCents: number; count: number }[] | null;
  note: string | null;
  reviewedBy?: { id: number; name: string } | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** GET /sales/shifts/{id}/summary — the till since the last cash check, without closing (manager). */
export interface TillSummary {
  shiftId: number;
  openedAt: string;
  since: string;
  lastCheck: { id: number; at: string; countedCashCents: number } | null;
  /** The opening float, or what the last cash check counted. */
  startingCashCents: number;
  waiters: { userId: number; name: string; salesCount: number; totalCents: number }[];
  methods: { method: TenderMethod; amountCents: number }[];
  salesCount: number;
  salesTotalCents: number;
  dropsCents: number;
  payoutsCents: number;
  /** Blind cash-up on (Settings → Staff): expected cash stays hidden until counted. */
  blind: boolean;
  expectedCashCents: number | null;
}

export interface ShiftDetail extends ShiftRow {
  drops: { id: number; amountCents: number; note: string | null; witness: string; at: string }[];
}

/** A cart put aside at the till (GET/POST /sales/till/parked). */
export interface ParkedLine {
  variantId: number;
  unit: SaleUnit;
  quantity: number;
  displayName: string;
  sku: string;
  listPriceCents: number;
  unitPriceCents: number;
  discountCents: number;
  totMl: number | null;
}

export interface ParkedSale {
  id: number;
  label: string;
  lines: ParkedLine[];
  totalCents: number;
  parkedBy: string | null;
  createdAt: string | null;
}

/** GET /sales/open-bottles */
export interface OpenBottle {
  id: number;
  number: string;
  status: "open" | "finished" | "written_off";
  branch: { id: number; name: string };
  variant: { id: number; displayName: string; totMl: number | null };
  volumeMl: number;
  remainingMl: number;
  soldMl: number;
  writtenOffMl: number;
  costCents: number | null;
  openedBy: string;
  openedAt: string;
  closedBy: string | null;
  closedAt: string | null;
}

/** A promotion as the till applies it. Mirrors Modules\Catalogue\Models\Promotion::rule(). */
export interface PromotionRule {
  id: number;
  name: string;
  discountType: "percent" | "amount";
  /** percent: basis points (1000 = 10%); amount: cents off each unit. */
  discountValue: number;
  minQuantity: number;
  unit: "bottle" | "tot" | "any";
  startsOn: string;
  endsOn: string;
  /** ISO weekdays 1 (Mon) … 7 (Sun); null = every day. */
  weekdays: number[] | null;
  timeFrom: string | null;
  timeTo: string | null;
  branchIds: number[] | null;
  categoryIds: number[];
  brandIds: number[];
  variantIds: number[];
}
