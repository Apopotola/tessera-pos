import { api, TILL_TIMEOUT_MS } from "@/api/client";
import { PING_URL, SALES_URLS as U } from "@/api/urls";
import type { Paginated } from "@/types/api";
import type { Approval, ApprovalAction, CashCheck, OpenBottle, ParkedLine, ParkedSale, PublicReceipt, ReturnPayload, Sale, SalePayload, ScanResult, ShiftDetail, ShiftRow, TillItem, TillSummary } from "@/types/sales";
import type { Shift, TillSnapshot } from "@/types/till";

export const salesApi = {
  // Till shift (signed-in cashier on a paired till)
  currentShift: () => api.get<Shift | null>(U.currentShift),
  /** `offlineSince`: when the cashier signed in while the till was offline, so the shift covers their offline sales. */
  startShift: (openingFloatCents?: number, offlineSince?: string) => api.post<Shift>(U.shifts, { openingFloatCents, offlineSince }, TILL_TIMEOUT_MS),
  /** Blind close; with `denominations` (cents => pieces) the server adds up the count itself. */
  closeShift: (id: number, countedCashCents: number, note: string | null, denominations?: Record<string, number>) =>
    api.post<Shift>(U.closeShift(id), { countedCashCents, note, denominations }),
  cashDrop: (shiftId: number, amountCents: number, note: string | null, approvalToken: string) =>
    api.post<{ id: number; amountCents: number; dropsCents: number }>(U.cashDrops(shiftId), { amountCents, note, approvalToken }),
  varianceReason: (shiftId: number, reason: string) => api.post<Shift>(U.varianceReason(shiftId), { reason }),
  // Shared till that stays open (manager): the summary since the last count, and a cash check.
  tillSummary: (shiftId: number) => api.get<TillSummary>(U.tillSummary(shiftId)),
  cashCheck: (shiftId: number, countedCashCents: number, note: string | null, denominations?: Record<string, number>) =>
    api.post<CashCheck>(U.shiftCashChecks(shiftId), { countedCashCents, note, denominations }),

  // Selling
  searchItems: (search: string) => api.get<TillItem[]>(U.tillItems, { search }),
  /** Everything the till sells from: items, barcodes, categories, favourites, promotions and customers. */
  tillCatalogue: () => api.get<TillSnapshot>(U.tillCatalogue),
  ping: () => api.get<{ time: string }>(PING_URL, undefined, TILL_TIMEOUT_MS),
  scan: (code: string) => api.get<ScanResult>(U.tillScan(code)),
  approvers: (action: ApprovalAction) => api.get<{ id: number; name: string }[]>(U.tillApprovers, { action }),
  approve: (approverId: number, pin: string, action: ApprovalAction) => api.post<Approval>(U.tillApprovals, { approverId, pin, action }),
  /** `quick`: give up after a few seconds, for a sale the till can save and send again (same clientId, recorded once). */
  completeSale: (payload: SalePayload, quick = false) => api.post<Sale>(U.tillSales, payload, quick ? TILL_TIMEOUT_MS : undefined),
  findSale: (number: string) => api.get<Sale>(U.tillSale(number)),
  /** A new shareable link (/r/{token}); the token is only ever returned here. */
  shareFromTill: (number: string) => api.post<{ token: string }>(U.tillShareLink(number), undefined, TILL_TIMEOUT_MS).then((r) => r.token),
  shareSale: (id: number) => api.post<{ token: string }>(U.saleShareLink(id)).then((r) => r.token),
  publicReceipt: (token: string) => api.get<PublicReceipt>(U.publicReceipt(token)),
  returnItems: (payload: ReturnPayload) => api.post<Sale>(U.tillReturns, payload),
  logVoid: (variantId: number, quantity: number, valueCents: number, reason: string | null, approvalToken: string | null) =>
    api.post<null>(U.tillVoids, { variantId, quantity, valueCents, reason, approvalToken }),
  /** Owner only: logs a test opening of the cash drawer; the till then sends the pulse. */
  drawerTest: () => api.post<null>(U.tillDrawerTest),
  parked: () => api.get<ParkedSale[]>(U.tillParked),
  park: (label: string | null, lines: ParkedLine[], totalCents: number) => api.post<ParkedSale>(U.tillParked, { label, lines, totalCents }),
  recall: (id: number) => api.post<ParkedSale>(U.tillRecall(id)),

  // Back office
  sales: (filters: { from?: string; to?: string; search?: string; page?: number } = {}) => api.get<Paginated<Sale>>(U.sales, filters),
  shifts: (page = 1, status?: "to_review") => api.get<Paginated<ShiftRow>>(U.shiftHistory, { page, status }),
  shiftDetail: (id: number) => api.get<ShiftDetail>(U.shiftDetail(id)),
  reviewShift: (id: number, note: string | null) => api.post<Shift>(U.reviewShift(id), { note }),
  cashChecks: (page = 1, status?: "to_review") => api.get<Paginated<CashCheck>>(U.cashChecks, { page, status }),
  reviewCashCheck: (id: number, note: string | null) => api.post<CashCheck>(U.reviewCashCheck(id), { note }),
  openBottles: (status: "open" | "closed", page = 1) => api.get<Paginated<OpenBottle>>(U.openBottles, { status, page }),
  writeOffBottle: (id: number, reason: string) => api.post<{ id: number; status: string }>(U.writeOffBottle(id), { reason }),
};
