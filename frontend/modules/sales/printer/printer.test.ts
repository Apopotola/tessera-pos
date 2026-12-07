import { expect, test } from "@playwright/test";
import { openDrawerForSale } from "@/modules/sales/printer";
import { amount, drawerBytes, receiptBytes, testPageBytes, tookCash } from "@/modules/sales/printer/documents";
import { EscPos, columns, toAscii, wrap } from "@/modules/sales/printer/escpos";
import { PAPER_DOTS, fitLogo, rasterCommand, toBitmap } from "@/modules/sales/printer/raster";
import { rawbtUrl } from "@/modules/sales/printer/transports";
import type { ReceiptSettings, Sale } from "@/types/sales";

/** The printable text of an ESC/POS job, one string per line (commands and the QR payload stripped). */
function printed(bytes: Uint8Array): string[] {
  const text: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0x1d && bytes[i + 1] === 0x28 && bytes[i + 2] === 0x6b) {
      i += 5 + (bytes[i + 3] | (bytes[i + 4] << 8)); // GS ( k pL pH + data
      continue;
    }
    if (b === 0x1b || b === 0x1d) {
      const command = bytes[i + 1];
      i += b === 0x1d && command === 0x56 ? 4 : b === 0x1b && command === 0x70 ? 5 : command === 0x40 ? 2 : 3;
      continue;
    }
    text.push(String.fromCharCode(b));
    i += 1;
  }
  return text.join("").split("\n");
}

const has = (bytes: Uint8Array, sequence: number[]) => bytes.some((_, i) => sequence.every((v, j) => bytes[i + j] === v));

const receipt: ReceiptSettings = {
  headerLines: ["Moi Avenue, Nairobi"],
  footerLines: ["Thank you for shopping with us."],
  paymentLine: null,
  contactLine: null,
  show: ["cashier"],
  paperSize: "58mm",
  returnWindowDays: 7,
  licenceLines: ["Liquor licence No. NCC/123"],
  logo: null,
};

const sale = {
  id: 1,
  number: "INV-000042",
  completedAt: "2026-10-16T17:30:00+03:00",
  capturedOffline: false,
  status: "completed",
  etimsStatus: "signed",
  etims: { status: "signed", invoiceNumber: "CU0001/42", signature: "ABCD-EFGH-IJKL-MNOP", internalData: "XYZ123", qrPayload: "https://etims.kra.go.ke/verify?x=1", scuId: "KRACU0100001", signedAt: null },
  business: { name: "Tessera Wines & Spirits", kraPin: "P051234567X" },
  branch: { id: 1, code: "MAIN", name: "Main branch" },
  till: { id: 1, name: "Till 1" },
  cashier: { id: 3, name: "Otieno Kamau" },
  customerPin: null,
  customer: null,
  subtotalCents: 520000,
  discountCents: 0,
  totalCents: 520000,
  roundingCents: 0,
  vatCents: 71724,
  returnedCents: 0,
  costCents: null,
  grossProfitCents: null,
  lines: [
    {
      id: 1, variant: { id: 9, displayName: "Johnnie Walker Black Label 750 ml", sku: "JW-BL-750" }, unit: "bottle", totMl: null, quantity: 1,
      listPriceCents: 480000, unitPriceCents: 480000, discountCents: 0, promotionDiscountCents: 0, promotion: null, lineTotalCents: 480000,
      vatCents: 66207, taxRatePercent: 16, returnedQuantity: 0, approvedBy: null,
    },
    {
      id: 2, variant: { id: 10, displayName: "Tonic water 500 ml", sku: "TONIC" }, unit: "bottle", totMl: null, quantity: 2,
      listPriceCents: 20000, unitPriceCents: 20000, discountCents: 0, promotionDiscountCents: 0, promotion: null, lineTotalCents: 40000,
      vatCents: 5517, taxRatePercent: 16, returnedQuantity: 0, approvedBy: null,
    },
  ],
  tenders: [{ method: "cash", amountCents: 520000, tenderedCents: 600000, changeCents: 80000, reference: null, cardLast4: null, status: "confirmed" }],
  returns: [],
  receipt,
} as Sale;

test("text is plain ASCII the printer can show", () => {
  expect(toAscii("Café – 2 × KES 1 000…")).toBe("Cafe - 2 x KES 1 000...");
  expect(toAscii("☺")).toBe("?");
});

test("long words and labels wrap to the paper", () => {
  expect(wrap("a".repeat(70), 32)).toEqual(["a".repeat(32), "a".repeat(32), "a".repeat(6)]);
  expect(columns("Total", "1,234.00", 20)).toEqual(["Total       1,234.00"]);
  for (const line of columns("Johnnie Walker Black Label 750 ml", "4,800.00", 32)) expect(line.length).toBeLessThanOrEqual(32);
});

test("money prints as plain figures", () => {
  expect(amount(520000)).toBe("5,200.00");
  expect(amount(-1550)).toBe("-15.50");
  expect(amount(5)).toBe("0.05");
});

test("a 58 mm receipt fits 32 columns and matches the screen receipt", () => {
  const bytes = receiptBytes(sale);
  const lines = printed(bytes);
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(32);
  const text = lines.join("\n");
  expect(text).toContain("INV-000042");
  expect(text).toContain("Liquor licence No. NCC/123");
  expect(text).toContain("Served by");
  expect(text).toContain("KES 5,200.00");
  expect(text).toContain("Change");
  expect(text).toContain("800.00");
  expect(text).toContain("CU invoice no.");
  expect(text).not.toContain("*** COPY ***");
  // eTIMS QR printed by the printer, then the cut.
  expect(has(bytes, [0x1d, 0x28, 0x6b])).toBe(true);
  expect(has(bytes, [0x1d, 0x56, 0x42])).toBe(true);
});

test("80 mm paper uses 48 columns; a reprint is marked as a copy", () => {
  const lines = printed(receiptBytes({ ...sale, receipt: { ...receipt, paperSize: "80mm" } }, { copy: true }));
  expect(lines.some((l) => l.length > 32)).toBe(true);
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(48);
  expect(lines).toContain("*** COPY ***");
});

test("items print as an aligned bold table; whole shillings drop the cents", () => {
  const wide = receiptBytes({ ...sale, receipt: { ...receipt, paperSize: "80mm" } });
  const lines = printed(wide);
  const head = lines.findIndex((l) => l.startsWith("Qty"));
  expect(lines.slice(head, head + 5)).toEqual([
    "Qty Item                            Price Amount",
    "-".repeat(48),
    "1   Johnnie Walker Black Label 750  4,800  4,800",
    "    ml",
    "2   Tonic water 500 ml                200    400",
  ]);
  expect(has(wide, [0x1b, 0x45, 1, ..."Qty Item"].map((c) => (typeof c === "number" ? c : c.charCodeAt(0))))).toBe(true);

  // 58 mm: the unit price goes under the item; a discount lines up under Amount.
  const discounted = sale.lines.map((l, i) => (i === 1 ? { ...l, discountCents: 1050 } : l));
  const narrow = printed(receiptBytes({ ...sale, lines: discounted }));
  const tonic = narrow.findIndex((l) => l.startsWith("2 "));
  expect(narrow.slice(tonic, tonic + 3).map((l) => l.trimEnd())).toEqual([
    "2   Tonic water 500 ml    400.00",
    "    @ 200.00",
    "    Discount              -10.50",
  ]);
});

test("the customer's copy has the QR and thanks; the cashier's has a signature line instead", () => {
  const customer = printed(receiptBytes(sale, { copyFor: "customer" }));
  const cashier = printed(receiptBytes(sale, { copyFor: "cashier" }));
  expect(customer.map((l) => l.trim())).toContain("CUSTOMER COPY");
  expect(customer).toContain("Thank you for shopping with us.");
  expect(cashier.map((l) => l.trim())).toContain("CASHIER COPY");
  expect(cashier.some((l) => l.startsWith("Cashier sign:"))).toBe(true);
  expect(cashier).not.toContain("Thank you for shopping with us.");
  expect(cashier.some((l) => l.includes("INV-000042"))).toBe(true);
  expect(has(receiptBytes(sale, { copyFor: "customer" }), [0x1d, 0x28, 0x6b])).toBe(true);
  expect(has(receiptBytes(sale, { copyFor: "cashier" }), [0x1d, 0x28, 0x6b])).toBe(false);
  for (const line of [...customer, ...cashier]) expect(line.length).toBeLessThanOrEqual(32);
});

test("without eTIMS, the customer's copy has a QR to the receipt online; the cashier's has none", () => {
  const plain = { ...sale, etims: null, etimsStatus: "not_required" } as Sale;
  const link = "https://pos.example.test/r/abc123";
  const customer = receiptBytes(plain, { copyFor: "customer", link });
  expect(has(customer, [0x1d, 0x28, 0x6b])).toBe(true);
  expect(printed(customer)).toContain("Scan for your receipt online");
  expect(has(receiptBytes(plain, { copyFor: "cashier", link }), [0x1d, 0x28, 0x6b])).toBe(false);
  expect(has(receiptBytes(plain, { copyFor: "customer" }), [0x1d, 0x28, 0x6b])).toBe(false);
});

test("a bill prints as a customer's and a cashier's copy, both marked not paid", () => {
  for (const copyFor of ["customer", "cashier"] as const) {
    const text = printed(receiptBytes(sale, { bill: true, copyFor })).map((l) => l.trim());
    expect(text).toContain(copyFor === "customer" ? "CUSTOMER COPY" : "CASHIER COPY");
    expect(text).toContain("BILL - NOT PAID");
  }
});

test("the payment number prints large and bold under the shop; the contact line boxed above the thanks, on every copy and the bill", () => {
  const numbers = { ...sale, receipt: { ...receipt, paymentLine: "POCHI : 0700642433", contactLine: "Cell :0717009981/ 0717801260" } } as Sale;
  const boldLarge = [0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11];
  const cases = [{ copyFor: "customer" }, { copyFor: "cashier" }, { bill: true, copyFor: "customer" }, { bill: true, copyFor: "cashier" }] as const;
  for (const paperSize of ["58mm", "80mm"] as const) {
    for (const options of cases) {
      const bytes = receiptBytes({ ...numbers, receipt: { ...numbers.receipt, paperSize } }, options);
      const lines = printed(bytes);
      const trimmed = lines.map((l) => l.trim());
      const width = paperSize === "58mm" ? 32 : 48;
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(width);
      // Under the shop's name and header, before the receipt details.
      const pochi = trimmed.findIndex((l) => l.includes("0700642433"));
      expect(pochi).toBeGreaterThan(trimmed.indexOf("Moi Avenue, Nairobi"));
      expect(pochi).toBeLessThan(trimmed.indexOf("Liquor licence No. NCC/123"));
      expect(lines.join(" ")).toContain("POCHI :");
      expect(has(bytes, boldLarge)).toBe(true);
      // Boxed, near the bottom, above the thank-you line (customer) or the signature (cashier).
      const box = lines.findIndex((l) => l.includes("Cell :0717009981/ 0717801260"));
      expect(lines[box]).toMatch(/^\| +Cell :0717009981\/ 0717801260 +\|$/);
      expect(lines[box - 1]).toBe(`+${"-".repeat(width - 2)}+`);
      expect(lines[box + 1]).toBe(`+${"-".repeat(width - 2)}+`);
      // Both lines print bold: bold on right before each, off right after.
      const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
      expect(has(bytes, [...boldLarge, ...text("POCHI :")])).toBe(true);
      expect(has(bytes, [0x1b, 0x45, 0x01, ...text(`+${"-".repeat(width - 2)}+\n| `)])).toBe(true);
      expect(has(bytes, [...text(`+${"-".repeat(width - 2)}+\n`), 0x1b, 0x45, 0x00])).toBe(true);
      expect(box).toBeGreaterThan(trimmed.findIndex((l) => l.startsWith("TOTAL")));
      const after = trimmed.findIndex((l) => l === "THANK YOU - CHEERS!" || l.startsWith("Cashier sign:"));
      if (after >= 0) expect(box).toBeLessThan(after);
    }
  }
  // Blank settings print neither.
  const text = printed(receiptBytes(sale, { copyFor: "customer" })).join("\n");
  expect(text).not.toContain("POCHI");
  expect(text).not.toContain("+---");
});

test("a receipt never opens the cash drawer by itself", () => {
  expect(has(receiptBytes(sale), [0x1b, 0x70])).toBe(false);
  expect(has(new EscPos(48).openDrawer().build(), [0x1b, 0x70, 0x00])).toBe(true);
});

test("offline receipts say so", () => {
  const text = printed(receiptBytes({ ...sale, pendingSync: true, etims: null, etimsStatus: "pending" })).join(" ");
  expect(text).toContain("RECORDED OFFLINE");
});

test("a bill before paying shows the items and total, but no number, payments or eTIMS", () => {
  const bytes = receiptBytes(sale, { bill: true });
  const text = printed(bytes).join(" ");
  expect(text).toContain("BILL - NOT PAID");
  expect(text).toContain("KES 5,200.00");
  expect(text).toContain("VAT included");
  expect(text).toContain("NOT A TAX INVOICE");
  for (const absent of ["INV-000042", "Change", "CU invoice no.", "eTIMS invoice pending"]) expect(text).not.toContain(absent);
  expect(has(bytes, [0x1d, 0x28, 0x6b])).toBe(false);
  expect(has(bytes, [0x1b, 0x70])).toBe(false);
});

test("the test page proves the width and the cutter", () => {
  const lines = printed(testPageBytes("Tessera", "Main branch", receipt, null));
  expect(lines).toContain("PRINTER TEST");
  expect(lines).toContain("12345678901234567890123456789012");
});

test("the logo is dithered to black and white and fits the paper", () => {
  // 8 × 2 pixels: black on the left half, transparent (white paper) on the right.
  const rgba = new Uint8ClampedArray(8 * 2 * 4);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) rgba.set([0, 0, 0, 255], (y * 8 + x) * 4);
  const bitmap = toBitmap(rgba, 8, 2);
  expect(Array.from(bitmap.bits)).toEqual([0xf0, 0xf0]);
  expect(Array.from(rasterCommand(bitmap))).toEqual([0x1d, 0x76, 0x30, 0x00, 1, 0, 2, 0, 0xf0, 0xf0]);

  const size = fitLogo(1200, 400, PAPER_DOTS[58]);
  expect(size.width).toBeLessThanOrEqual(PAPER_DOTS[58] * 0.75);
  expect(size.height).toBeLessThanOrEqual(160);
});

test("RawBT gets the bytes as an Android intent", () => {
  expect(rawbtUrl(Uint8Array.from([0x1b, 0x40]))).toBe("intent:base64,G0A=#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;");
});

test("the drawer opens only for sales that took cash", () => {
  const tender = (method: Sale["tenders"][number]["method"], amountCents: number) => ({ ...sale.tenders[0], method, amountCents, tenderedCents: null, changeCents: null });
  expect(tookCash(sale)).toBe(true);
  expect(tookCash({ tenders: [tender("mpesa", 520000)] })).toBe(false);
  expect(tookCash({ tenders: [tender("card", 520000)] })).toBe(false);
  expect(tookCash({ tenders: [tender("credit", 520000)] })).toBe(false);
  expect(tookCash({ tenders: [tender("mpesa", 400000), tender("cash", 120000)] })).toBe(true);
  expect(tookCash({ tenders: [tender("mpesa", 520000), tender("cash", 0)] })).toBe(false);
  // Pin 2 pulse, and nothing else.
  expect(Array.from(drawerBytes())).toEqual([0x1b, 0x40, 0x1b, 0x70, 0x00, 0x19, 0xfa]);
});

test("no drawer pulse without the setting or a direct printer", async () => {
  expect(await openDrawerForSale({ connection: "usb", baudRate: 9600, cashDrawer: false }, sale)).toEqual({ via: "none" });
  expect(await openDrawerForSale({ connection: "browser", baudRate: 9600, cashDrawer: true }, sale)).toEqual({ via: "none" });
});
