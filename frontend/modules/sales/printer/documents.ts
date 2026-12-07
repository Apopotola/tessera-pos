import dayjs from "dayjs";
import { EscPos, type PaperColumns, tableRow } from "@/modules/sales/printer/escpos";
import { type ReceiptSettings, type Sale, TENDER_LABELS, type TillSummary } from "@/types/sales";

/**
 * The till receipt and the printer test page as ESC/POS bytes. Same content and order as the on-screen
 * receipt (modules/sales/components/Receipt.tsx), so paper and screen agree.
 */

export function paperColumns(paperSize: ReceiptSettings["paperSize"]): PaperColumns {
  return paperSize === "58mm" ? 32 : 48;
}

export function paperWidthMm(paperSize: ReceiptSettings["paperSize"]): 58 | 80 {
  return paperSize === "58mm" ? 58 : 80;
}

/** 123456 → "1,234.56": plain figures, no currency symbol (it would not fit the columns). */
export function amount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${whole}.${String(abs % 100).padStart(2, "0")}`;
}

type PricedLine = Pick<Sale["lines"][number], "quantity" | "unitPriceCents" | "discountCents" | "promotionDiscountCents">;

/** Figures for the items table: whole shillings print without ".00", unless some line has cents (then all show them). */
export function lineAmount(lines: PricedLine[]): (cents: number) => string {
  const whole = lines.every((l) => [l.unitPriceCents, l.discountCents, l.promotionDiscountCents].every((c) => c % 100 === 0));
  return (cents) => (whole ? amount(cents).slice(0, -3) : amount(cents));
}

/** The items as a bold table: Qty, Item, Price, Amount. Narrow 58 mm paper has the price under the item instead. */
function items(p: EscPos, lines: Sale["lines"]): void {
  const money = lineAmount(lines);
  const withPrice = p.width === 48;
  const widest = (texts: string[]) => Math.max(...texts.map((t) => t.length));
  const quantityWidth = widest(["Qty", ...lines.map((l) => String(l.quantity))]);
  const priceWidth = widest(["Price", ...lines.map((l) => money(l.unitPriceCents))]);
  const amountWidth = widest(["Amount", ...lines.flatMap((l) => [money(l.quantity * l.unitPriceCents), money(-l.discountCents), money(-l.promotionDiscountCents)])]);
  const row = (quantity: string, item: string, price: string, total: string) =>
    p.lines(tableRow(quantity, item, withPrice ? [[price, priceWidth], [total, amountWidth]] : [[total, amountWidth]], quantityWidth, p.width));

  p.bold(true);
  row("Qty", "Item", "Price", "Amount");
  p.rule();
  for (const line of lines) {
    const name = line.unit === "tot" ? `${line.variant.displayName} (tot ${line.totMl}ml)` : line.variant.displayName;
    row(String(line.quantity), name, money(line.unitPriceCents), money(line.quantity * line.unitPriceCents));
    if (!withPrice && line.quantity > 1) row("", `@ ${money(line.unitPriceCents)}`, "", "");
    if (line.promotionDiscountCents > 0) row("", line.promotion?.name ?? "Promotion", "", money(-line.promotionDiscountCents));
    if (line.discountCents > 0) row("", "Discount", "", money(-line.discountCents));
  }
  p.bold(false);
}

function header(p: EscPos, business: string, branch: string, receipt: ReceiptSettings, logo: Uint8Array | null): void {
  p.align("center");
  if (logo && receipt.show.includes("logo")) p.image(logo);
  p.bold(true).large(true).paragraph(business, true).large(false).bold(false);
  p.paragraph(branch);
  receipt.headerLines.forEach((line) => p.paragraph(line));
  if (receipt.paymentLine) p.bold(true).large(true).paragraph(receipt.paymentLine, true).large(false).bold(false);
  (receipt.licenceLines ?? []).forEach((line) => p.paragraph(line));
}

/** The shop's contact numbers in a box, above the thank-you line (Settings → Receipts → Contact line). */
function contact(p: EscPos, receipt: ReceiptSettings): void {
  if (receipt.contactLine) p.align("left").bold(true).box(receipt.contactLine).bold(false).align("center");
}

/** After each sale the till prints one receipt for the customer and one the cashier keeps. */
export type ReceiptCopyFor = "customer" | "cashier";

export const COPY_LABEL: Record<ReceiptCopyFor, string> = { customer: "CUSTOMER COPY", cashier: "CASHIER COPY" };

export interface ReceiptPrintOptions {
  copy?: boolean;
  copyFor?: ReceiptCopyFor;
  /** The receipt's online copy (a share link): a QR on the customer's copy when there is no eTIMS QR. */
  link?: string | null;
  /** The customer's bill before paying (see Receipt.tsx): no number, payments or eTIMS. */
  bill?: boolean;
  /** Raster commands for the receipt logo (logo.ts). */
  logo?: Uint8Array | null;
}

export function receiptBytes(sale: Sale, options: ReceiptPrintOptions = {}): Uint8Array {
  const { copy = false, bill = false, logo = null, copyFor, link = null } = options;
  const { receipt } = sale;
  const show = (what: ReceiptSettings["show"][number]) => receipt.show.includes(what);
  const p = new EscPos(paperColumns(receipt.paperSize));
  const cashierCopy = copyFor === "cashier";

  p.align("center").line("* ~ * ~ * ~ * ~ *");
  header(p, sale.business.name, sale.branch.name, receipt, logo);
  if (sale.business.kraPin) p.line(`PIN: ${sale.business.kraPin}`);
  if (copyFor) p.feed(1).bold(true).invert(true).line(`  ${COPY_LABEL[copyFor]}  `).invert(false).bold(false);
  if (copy) p.bold(true).line("*** COPY ***").bold(false);
  if (bill) p.bold(true).large(true).paragraph("BILL - NOT PAID", true).large(false).bold(false);

  p.align("left").rule();
  if (!bill) p.row("Receipt", sale.number);
  p.row(dayjs(sale.completedAt).format("DD/MM/YYYY HH:mm"), sale.till.name);
  if (show("cashier")) p.row("Served by", sale.cashier.name);
  if (show("customer") && sale.customer) p.row("Customer", sale.customer.name);
  if (sale.customerPin) p.row("Customer PIN", sale.customerPin);
  p.rule();

  items(p, sale.lines);

  p.rule("=");
  if (sale.discountCents > 0) p.row("You saved", amount(sale.discountCents));
  p.bold(true).tall(true).row("TOTAL", `KES ${amount(sale.totalCents)}`).tall(false).bold(false);
  p.rule("=");
  for (const t of bill ? [] : sale.tenders.filter((t) => t.amountCents > 0)) {
    p.row(`${TENDER_LABELS[t.method]}${t.reference ? ` ${t.reference}` : ""}`, amount(t.method === "cash" ? (t.tenderedCents ?? t.amountCents) : t.amountCents));
  }
  if (!bill && sale.roundingCents !== 0) p.row("Cash rounding", amount(sale.roundingCents));
  const change = sale.tenders.find((t) => t.method === "cash" && t.amountCents >= 0)?.changeCents ?? 0;
  if (!bill && change > 0) p.bold(true).row("Change", amount(change)).bold(false);
  p.row("VAT included", amount(sale.vatCents));
  if (sale.returnedCents > 0) p.row("Refunded", `-${amount(sale.returnedCents)}`);

  p.rule().align("center");
  if (bill) {
    p.bold(true).paragraph("NOT A TAX INVOICE. Your receipt and eTIMS invoice are printed when you pay.").bold(false);
  } else if (sale.pendingSync) {
    p.bold(true).paragraph("RECORDED OFFLINE - provisional number. The official receipt number and eTIMS invoice follow when the till reconnects.").bold(false);
  } else if (sale.etims?.status === "signed") {
    p.align("left");
    p.row("CU invoice no.", sale.etims.invoiceNumber ?? "");
    p.row("SCU ID", sale.etims.scuId ?? "");
    p.paragraph(`Internal data: ${sale.etims.internalData ?? ""}`);
    p.paragraph(`Signature: ${sale.etims.signature ?? ""}`);
    p.align("center");
    // The cashier's copy keeps the invoice number; the QR is for the customer.
    if (sale.etims.qrPayload && !cashierCopy) p.qr(sale.etims.qrPayload, receipt.paperSize === "58mm" ? 4 : 5);
    if (sale.etims.qrPayload?.includes("mock=1")) p.bold(true).line("DEMO eTIMS - NOT A KRA INVOICE").bold(false);
  } else if (sale.etimsStatus !== "not_required") {
    p.paragraph("eTIMS invoice pending - not yet signed by KRA");
  }
  if (link && !bill && !cashierCopy && !sale.etims?.qrPayload) {
    p.qr(link, receipt.paperSize === "58mm" ? 4 : 5);
    p.line("Scan for your receipt online");
  }
  if (cashierCopy) {
    contact(p, receipt);
    p.feed(2).align("left").line(`Cashier sign: ${"_".repeat(p.width - 14)}`).align("center");
  } else {
    receipt.footerLines.forEach((line) => p.paragraph(line));
    if (!bill && show("return_policy")) p.paragraph(`Sealed bottles can be returned within ${receipt.returnWindowDays} days with this receipt.`);
    contact(p, receipt);
    if (!bill) p.feed(1).bold(true).line("THANK YOU - CHEERS!").bold(false);
  }
  p.line("* ~ * ~ * ~ * ~ *");

  return p.feed(4).cut().build();
}

/** The sale put cash in the drawer (a cash tender above zero). */
export function tookCash(sale: Pick<Sale, "tenders">): boolean {
  return sale.tenders.some((t) => t.method === "cash" && t.amountCents > 0);
}

/** Only the drawer pulse (pin 2), sent on its own so the drawer opens before the receipt prints. */
export function drawerBytes(): Uint8Array {
  return new EscPos(48).openDrawer().build();
}

/** The manager's till summary (shared till that stays open): since the last count, by waiter and payment method. */
export function tillSummaryBytes(summary: TillSummary, till: { business: string; branch: string; till: string; printedBy: string }, paperSize: ReceiptSettings["paperSize"]): Uint8Array {
  const p = new EscPos(paperColumns(paperSize));
  p.align("center").bold(true).large(true).paragraph(till.business, true).large(false).bold(false);
  p.paragraph(`${till.branch} - ${till.till}`);
  p.bold(true).line("TILL SUMMARY").bold(false);
  p.line(`${dayjs(summary.since).format("DD/MM HH:mm")} - ${dayjs().format("DD/MM HH:mm")}`);
  p.line(summary.lastCheck ? "Since the last cash check" : "Since the till opened");
  p.align("left").rule();
  p.bold(true).line("BY WAITER").bold(false);
  if (summary.waiters.length === 0) p.line("No sales yet");
  summary.waiters.forEach((w) => p.row(`${w.name} (${w.salesCount})`, amount(w.totalCents)));
  p.row(`TOTAL (${summary.salesCount} sales)`, amount(summary.salesTotalCents));
  p.rule();
  p.bold(true).line("BY PAYMENT").bold(false);
  summary.methods.forEach((m) => p.row(TENDER_LABELS[m.method], amount(m.amountCents)));
  p.rule();
  p.row(summary.lastCheck ? "Cash at last count" : "Opening float", amount(summary.startingCashCents));
  p.row("Drops to the safe", amount(-summary.dropsCents));
  p.row("Paid out (expenses)", amount(-summary.payoutsCents));
  p.bold(true).row("EXPECTED IN DRAWER", summary.expectedCashCents === null ? "(count first)" : amount(summary.expectedCashCents)).bold(false);
  p.rule("=");
  p.align("center").line(`Printed by ${till.printedBy}`).line(dayjs().format("DD/MM/YYYY HH:mm"));
  return p.feed(4).cut().build();
}

/** Proves the connection, the paper width, the logo and the cutter. */
export function testPageBytes(business: string, branch: string, receipt: ReceiptSettings, logo: Uint8Array | null): Uint8Array {
  const p = new EscPos(paperColumns(receipt.paperSize));
  header(p, business, branch, receipt, logo);
  p.bold(true).line("PRINTER TEST").bold(false).align("left").rule();
  p.line(`${p.width} characters per line:`);
  p.line("1234567890".repeat(5).slice(0, p.width));
  p.row("TOTAL", "KES 1,721.00");
  p.rule("=");
  p.align("center").line(dayjs().format("DD/MM/YYYY HH:mm"));
  return p.feed(4).cut().build();
}
