"use client";

import { ActionIcon, Alert, Button, Group, Loader, Menu, Modal, ScrollArea, SimpleGrid, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useIdle } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { IconArrowRight, IconBarcode, IconBuildingBank, IconCash, IconClockOff, IconCoins, IconCreditCard, IconDeviceMobile, IconDiscount, IconDots, IconUser, IconLock, IconLogout, IconMinus, IconPlayerPause, IconPlus, IconPrinter, IconReceipt2, IconReceiptRefund, IconReportMoney, IconSearch, IconTag, IconTrash, IconUsers } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, authApi, salesApi } from "@/api";
import { brand } from "@/app/theme";
import Receipt, { ReceiptPrint } from "@/modules/sales/components/Receipt";
import ShareReceiptButton from "@/modules/sales/components/ShareReceiptButton";
import { openDrawerForSale, printReceipt } from "@/modules/sales/printer";
import type { ReceiptCopyFor } from "@/modules/sales/printer/documents";
import { type ApprovalRules, type CartLine, cartTotals, cartVat, itemsInCategory, withPromotions, fromParked, lineKey, lineName, lineTotal, looksLikeBarcode, needsApproval, newClientId, newLine, repriceForCustomer, sameLine, toParked, toPayload } from "@/modules/till/cart";
import CustomerPicker from "@/modules/till/components/CustomerPicker";
import type { TillCustomer } from "@/types/customers";
import { useApprovalPrompt } from "@/modules/till/components/ApprovalModal";
import { CashCheckModal, CashCheckResultModal, CashDropModal, EndShiftModal, ShiftSummaryModal, TillSummaryModal } from "@/modules/till/components/EndShift";
import LineEditModal from "@/modules/till/components/LineEditModal";
import LockScreen from "@/modules/till/components/LockScreen";
import { ParkModal, RecallModal } from "@/modules/till/components/ParkedSales";
import PayoutModal from "@/modules/till/components/PayoutModal";
import PriceCheckModal from "@/modules/till/components/PriceCheck";
import PrinterModal from "@/modules/till/components/PrinterModal";
import ProductTile from "@/modules/till/components/ProductTile";
import ReturnModal from "@/modules/till/components/ReturnModal";
import TenderModal from "@/modules/till/components/TenderModal";
import TillHeader from "@/modules/till/components/TillHeader";
import { isLicensedOpen, licensedOpensLabel } from "@/modules/till/licensedHours";
import OfflineBanner from "@/modules/till/offline/OfflineBanner";
import { buildBill, buildOfflineReceipt } from "@/modules/till/offline/offlineReceipt";
import { forgetOpenShift, signOutOffline } from "@/modules/till/offline/offlineSignIn";
import { useOfflineTill } from "@/modules/till/offline/useOfflineTill";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { PERMISSIONS } from "@/types/permissions";
import { logout, sessionExpired } from "@/store/slices/authSlice";
import { type CashCheck, type ParkedSale, type Sale, type SaleUnit, type ScanResult, TENDER_LABELS, type TenderMethod, type TenderPayload, type TillItem } from "@/types/sales";
import type { Shift, TillContext } from "@/types/till";
import { formatKes } from "@/utils/money";
import { onTillLocked } from "@/utils/sessionEvents";
import classes from "../Till.module.css";

interface SellScreenProps {
  context: TillContext;
  shift: Shift;
  /** The PIN was checked on this device only; `reconnect` signs the cashier in on the server. */
  signedInOffline: boolean;
  reconnect: () => Promise<"ok" | "retry" | "pin">;
  onSignedOut: () => void;
}

/**
 * The selling screen ("New sale"): scan, search or tap a product in the category grid on the
 * left; the current sale, payment method and Complete sale on the right.
 * The till shows prices for speed; the API re-prices every line from the approved price list.
 */
export default function SellScreen({ context, shift, signedInOffline, reconnect, onSignedOut }: SellScreenProps) {
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const canDiscount = user?.permissions.includes("sales.discount.within-limit") ?? false;
  const { policy } = context;
  const { voidApprovalThresholdCents, returnWindowDays } = policy;
  // Settings → Staff: the best discount limit of the cashier's roles, and what needs a manager.
  const discountLimitPercent = Math.max(0, ...(user?.roles ?? []).map((role) => policy.discountLimits[role] ?? 0));
  const rules: ApprovalRules = { limitPercent: discountLimitPercent, priceChangeNeedsApproval: policy.priceChangeNeedsApproval, blockBigDiscounts: policy.discountAboveLimit === "blocked" };
  const { requestApproval, approvalModal } = useApprovalPrompt();
  const offline = useOfflineTill(context.till.id, user?.id, signedInOffline, reconnect);
  const isOnline = offline.online;
  const { markOffline, search: searchLocal, scan: scanLocal } = offline;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TillItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState<CartLine[]>([]);
  // Walk-in by default; a registered customer brings wholesale prices and their KRA PIN.
  const [customer, setCustomer] = useState<TillCustomer | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);
  // One id per cart: retrying a sale after a dropped connection can never charge twice.
  const [clientId, setClientId] = useState(newClientId);
  const [editing, setEditing] = useState<CartLine | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payPending, setPayPending] = useState(false);
  const [completed, setCompleted] = useState<Sale | null>(null);
  // The print dialog (browser printing, or the fallback when the printer cannot be reached).
  const [printing, setPrinting] = useState<{ sale: Sale; copy: boolean; bill?: boolean; copies?: ReceiptCopyFor[]; link?: string | null } | null>(null);
  // The completed sale's online copy (/r/{token}), printed as a QR on the customer's receipt.
  const [receiptLink, setReceiptLink] = useState<string | null>(null);
  // Seconds left before the cashier is signed out after a sale (null: not counting).
  const [signOutIn, setSignOutIn] = useState<number | null>(null);
  const [printerSetup, setPrinterSetup] = useState(false);
  const [returning, setReturning] = useState(false);
  const [ending, setEnding] = useState(false);
  const [closed, setClosed] = useState<Shift | null>(null);
  const [dropping, setDropping] = useState(false);
  const [parked, setParked] = useState<ParkedSale[]>([]);
  const [parking, setParking] = useState(false);
  // The table of the bill brought back, so saving it again keeps the same table.
  const [recalledLabel, setRecalledLabel] = useState("");
  const tables = policy.sharedTill;
  // On a shared till only a manager closes and counts the till.
  const isManager = Boolean(user?.permissions.includes(PERMISSIONS.SHIFTS_CASHUP_APPROVE));
  const mayEndShift = !tables || isManager;
  // Sales sent after the shift is closed are refused; on a shared till that is everybody's.
  const unsent = tables ? offline.unsyncedAll : offline.unsynced;
  // Manager tools that never close the till: the summary since the last count, and a cash check (shared till).
  const [summarising, setSummarising] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<CashCheck | null>(null);
  const [recalling, setRecalling] = useState(false);
  const [checkingPrice, setCheckingPrice] = useState(false);
  const [payingOut, setPayingOut] = useState(false);
  const [locked, setLocked] = useState(false);
  // Category chip over the product grid: "all", "favourites" or a category id.
  const [chip, setChip] = useState<"all" | "favourites" | number | null>(null);
  // Payment method picked on the sale panel; the tender screen opens on it.
  const [method, setMethod] = useState<TenderMethod | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Screen lock (Settings → Staff → till locks after N idle minutes). The server refuses
  // everything but unlocking while locked; the cart stays on this device.
  const autoLockMs = policy.autoLockMinutes * 60_000;
  const idle = useIdle(autoLockMs > 0 ? autoLockMs : 86_400_000, { initialState: false });
  const lockScreen = useCallback(async (reason: "idle" | "manual") => {
    try {
      await authApi.lockTill(reason);
      setLocked(true);
      // Digits typed for the PIN must not land in the search box underneath.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } catch (e) {
      // Offline the till keeps selling unlocked (unlocking needs the server).
      if (e instanceof ApiError && e.status === 423) setLocked(true);
    }
  }, []);
  useEffect(() => {
    // Not while taking payment: the customer may be approving M-PESA on their phone.
    if (idle && autoLockMs > 0 && isOnline && !locked && !paying) void lockScreen("idle"); // eslint-disable-line react-hooks/set-state-in-effect -- the lock is a server call; state changes after it answers
  }, [idle, autoLockMs, isOnline, locked, paying, lockScreen]);
  useEffect(() => onTillLocked(() => setLocked(true)), []);

  // Promotions (approved by the owner): the day's rules, re-checked every minute for happy hours.
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // Settings → Licensed-hours lock: no alcohol outside the licence's hours (the server re-checks every sale).
  const { licensedHours } = policy;
  const alcoholClosed = licensedHours !== null && !isLicensedOpen(licensedHours, clock);
  const alcoholOpens = alcoholClosed ? licensedOpensLabel(licensedHours, clock) : null;
  const promotionRules = offline.snapshot?.promotions;
  const priced = useMemo(() => withPromotions(lines, promotionRules ?? [], clock, context.branch.id), [lines, promotionRules, clock, context.branch.id]);

  const totals = cartTotals(priced);
  const snapshotItems = offline.snapshot?.items;
  const taxRates = useMemo(() => new Map((snapshotItems ?? []).map((i) => [i.variantId, i.taxRatePercent])), [snapshotItems]);
  const vat = cartVat(priced, (variantId) => taxRates.get(variantId));
  const refocus = () => window.setTimeout(() => searchRef.current?.focus(), 0);

  // Live search as the cashier types (scanner input is handled on Enter instead): from the items saved on this
  // device, at once. The server is only asked when nothing matches (an item added in the last few minutes).
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || looksLikeBarcode(term)) {
      setResults([]); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const saved = searchLocal(term);
    setResults(saved);
    if (saved.length > 0 || !isOnline) return;
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      salesApi
        .searchItems(term)
        .then((items) => active && setResults(items))
        .catch((e: unknown) => {
          if (active && e instanceof ApiError && e.status === 0) markOffline();
        })
        .finally(() => active && setSearching(false));
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
      setSearching(false);
    };
  }, [query, isOnline, searchLocal, markOffline]);

  // First screen (Settings → Sales screen): favourites while nothing is typed.
  const showFavourites = policy.layout !== "barcode" && policy.favouritesMode !== "none";
  const favouriteIds = offline.snapshot?.favouriteIds;
  const favourites = useMemo(() => {
    if (!showFavourites) return [];
    const byId = new Map((snapshotItems ?? []).map((i) => [i.variantId, i]));
    return (favouriteIds ?? []).flatMap((id) => byId.get(id) ?? []);
  }, [showFavourites, snapshotItems, favouriteIds]);

  const loadParked = useCallback(() => {
    salesApi
      .parked()
      .then(setParked)
      .catch((e: unknown) => e instanceof ApiError && e.status === 0 && markOffline());
  }, [markOffline]);

  useEffect(() => {
    if (isOnline) loadParked();
  }, [isOnline, loadParked]);

  // The eTIMS invoice is sent just after the sale commits; refresh the receipt once to show KRA's details.
  const completedNumber = completed?.etimsStatus === "pending" && !completed.pendingSync ? completed.number : null;
  useEffect(() => {
    if (!completedNumber) return;
    const timer = window.setTimeout(() => {
      salesApi
        .findSale(completedNumber)
        .then((fresh) => setCompleted((current) => (current?.number === fresh.number ? fresh : current)))
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [completedNumber]);

  // Print once the receipt portal is mounted, then unmount it. The customer's and the cashier's copies
  // are separate print jobs, so the printer cuts after each one (a page break inside one job is not always cut).
  useEffect(() => {
    if (!printing) return;
    const timer = window.setTimeout(() => {
      window.print();
      const rest = printing.copies?.slice(1) ?? [];
      setPrinting(rest.length > 0 ? { ...printing, copies: rest } : null);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [printing]);

  /** A reprint, marked as a copy: straight to the printer, else the print dialog. */
  const printSale = useCallback(
    async (sale: Sale, copy: boolean) => {
      const outcome = await printReceipt(policy.printer, sale, { copy });
      if (outcome.via === "browser" && outcome.error) notifications.show({ color: "yellow", message: `The printer did not answer (${outcome.error}). Opening the print dialog instead.` });
      if (outcome.via !== "printer") setPrinting({ sale, copy });
    },
    [policy.printer],
  );

  /**
   * After every sale, and for every bill: the customer's copy, then the cashier's. The cashier does not choose how many.
   * Settings → Receipt printer: straight to the printer, else the print dialog. "No printer" skips the automatic
   * receipts only; a bill was asked for, so it opens the print dialog.
   */
  const printSaleCopies = useCallback(
    async (sale: Sale, link: string | null, bill = false) => {
      const copies: ReceiptCopyFor[] = ["customer", "cashier"];
      for (const [i, copyFor] of copies.entries()) {
        const outcome = await printReceipt(policy.printer, sale, { copyFor, link, bill });
        if (outcome.via === "browser" || (outcome.via === "none" && bill)) {
          if (outcome.via === "browser" && outcome.error) notifications.show({ color: "yellow", message: `The printer did not answer (${outcome.error}). Opening the print dialog instead.` });
          // The print dialog prints the copies not yet printed, one after the other, each as its own job.
          setPrinting({ sale, copy: false, bill, copies: copies.slice(i), link });
          return;
        }
        if (outcome.via === "none") return;
      }
    },
    [policy.printer],
  );

  /** The customer's bill before paying (bars and lounges): nothing is recorded; the sale stays open. */
  const printBill = () => {
    if (!user || lines.length === 0) return;
    void printSaleCopies(buildBill({ occurredAt: new Date().toISOString(), context, user, lines: priced, customer, snapshot: offline.snapshot }), null, true);
  };

  const addItem = useCallback((item: TillItem, quantity = 1, unit: SaleUnit = "bottle") => {
    const now = new Date();
    if (item.alcoholic && licensedHours && !isLicensedOpen(licensedHours, now)) {
      const opens = licensedOpensLabel(licensedHours, now);
      notifications.show({ color: "red", message: `Alcohol cannot be sold outside the licensed hours.${opens ? ` Sales open again ${opens}.` : ""}` });
      return;
    }
    if ((unit === "tot" ? item.totPriceCents : item.priceCents) == null) {
      notifications.show({ color: "yellow", message: `${item.displayName} has no ${unit === "tot" ? "tot" : "retail"} price yet. Ask a manager.` });
      return;
    }
    const key = lineKey({ variantId: item.variantId, unit });
    setLines((current) => {
      const existing = current.find((l) => lineKey(l) === key);
      if (existing) return current.map((l) => (l === existing ? { ...l, quantity: l.quantity + quantity } : l));
      return [...current, newLine(item, quantity, unit, customer?.isWholesale ?? false)];
    });
    setQuery("");
    setResults([]);
    refocus();
  }, [customer, licensedHours]);

  const onEnter = async () => {
    const term = query.trim();
    if (!term) return;
    if (looksLikeBarcode(term)) {
      const addScanned = (found: ScanResult) => {
        addItem(found.item, found.units);
        if (found.packName) notifications.show({ color: "tessera", message: `${found.packName}: ${found.units} bottles added` });
      };
      // From the items saved on this device; the server is only asked about a barcode it does not have yet.
      const saved = scanLocal(term);
      if (saved) {
        addScanned(saved);
        return;
      }
      const notFound = () => {
        notifications.show({ color: "red", message: "No item has this barcode." });
        setQuery("");
      };
      if (!isOnline) {
        notFound();
        return;
      }
      try {
        addScanned(await salesApi.scan(term));
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          markOffline();
          notFound();
          return;
        }
        notifications.show({ color: "red", message: e instanceof Error ? e.message : "Scan failed." });
        setQuery("");
      }
      return;
    }
    if (results.length === 1) addItem(results[0]);
  };

  const changeQty = (line: CartLine, delta: number) => {
    if (line.quantity + delta < 1) {
      void removeLine(line);
      return;
    }
    setLines((current) => current.map((l) => (sameLine(l, line) ? { ...l, quantity: l.quantity + delta } : l)));
  };

  /** Removing a line is logged; above the threshold a manager approves it. */
  const removeLine = async (line: CartLine): Promise<boolean> => {
    const value = lineTotal(line);
    const dropLine = () => {
      setLines((current) => current.filter((l) => !sameLine(l, line)));
      refocus();
    };
    const needsManager = voidApprovalThresholdCents !== null && value > voidApprovalThresholdCents;
    if (!isOnline) {
      if (needsManager) {
        notifications.show({ color: "yellow", message: "Removing this needs a manager's approval, which needs the connection." });
        return false;
      }
      offline.enqueueVoid({ variantId: line.variantId, quantity: line.quantity, valueCents: value });
      dropLine();
      return true;
    }
    let token: string | null = null;
    if (needsManager) {
      const approval = await requestApproval("void", `${lineName(line)}, ${formatKes(value)}.`);
      if (!approval) return false;
      token = approval.token;
    }
    try {
      await salesApi.logVoid(line.variantId, line.quantity, value, null, token);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && !token) {
        markOffline();
        offline.enqueueVoid({ variantId: line.variantId, quantity: line.quantity, valueCents: value });
        dropLine();
        return true;
      }
      notifications.show({ color: "red", message: e instanceof Error ? e.message : "Could not remove the item." });
      return false;
    }
    dropLine();
    return true;
  };

  const clearCart = async () => {
    for (const line of lines) {
      if (!(await removeLine(line))) return;
    }
  };

  const saveLine = async (updated: CartLine) => {
    let line = updated;
    const needed = needsApproval(line, rules);
    if (needed === "blocked") {
      notifications.show({ color: "red", message: `Discounts above ${discountLimitPercent}% are not allowed.` });
      return;
    }
    if (needed && !line.approvalToken && !isOnline) {
      notifications.show({ color: "yellow", message: "Price changes and big discounts need a manager's approval, which needs the connection." });
      return;
    }
    if (needed && !line.approvalToken) {
      const approval = await requestApproval(needed, `${lineName(line)}: ${formatKes(lineTotal(line))}.`);
      if (!approval) return;
      line = { ...line, approvalToken: approval.token, approvedBy: approval.approver.name };
    }
    setLines((current) => current.map((l) => (sameLine(l, line) ? line : l)));
    setEditing(null);
    refocus();
  };

  const finishSale = (sale: Sale) => {
    setPaying(false);
    setCompleted(sale);
    setReceiptLink(null);
    // The drawer opens first (the cashier needs change), then the customer's and the cashier's receipts print.
    void (async () => {
      const drawer = await openDrawerForSale(policy.printer, sale);
      if (drawer.via === "browser" && drawer.error) notifications.show({ color: "yellow", message: `The cash drawer did not open (${drawer.error}).` });
      // A link to the receipt online for the QR; an offline sale has no official number yet, and without the link the receipt prints anyway.
      const token = sale.pendingSync ? null : await salesApi.shareFromTill(sale.number).catch(() => null);
      const link = token ? `${window.location.origin}/r/${token}` : null;
      setReceiptLink(link);
      await printSaleCopies(sale, link);
    })();
    // Then the cashier is signed out (the shift stays open). Offline, signing in again needs the server, so the till stays on.
    if (!sale.pendingSync) {
      setSignOutIn(SIGN_OUT_SECONDS);
      offline.takeFromShelf(lines);
    }
    setLines([]);
    setCustomer(null);
    setMethod(null);
    setClientId(newClientId());
  };

  /** Records the sale on this device and prints a provisional receipt; it is sent when the connection is back. */
  const payOffline = async (tenders: TenderPayload[], customerPin: string | null) => {
    if (!user) return;
    // A payment request or a picked payment needs the connection; a typed code is checked on sync.
    if (tenders.some((t) => t.method === "mpesa" && t.confirmationId)) {
      setPayError("The connection dropped. Ask the customer for the M-PESA code from their message, or take cash or card.");
      return;
    }
    if (tenders.some((t) => t.method === "credit")) {
      setPayError("The connection dropped. A sale on account needs it: try again in a moment, or take cash or card.");
      return;
    }
    const occurredAt = new Date().toISOString();
    const payload = { clientId, occurredAt, customerId: customer?.id ?? null, customerPin, lines: lines.map(toPayload), tenders };
    const localNumber = await offline.enqueueSale(payload, totals.total);
    finishSale(buildOfflineReceipt({ localNumber, occurredAt, context, user, lines: priced, tenders, customer, customerPin, snapshot: offline.snapshot }));
  };

  /** Manager approvals the server asked for, gathered one at a time before sending again. */
  const pay = async (tenders: TenderPayload[], customerPin: string | null, approvals: { stock?: string; credit?: string } = {}) => {
    setPayPending(true);
    setPayError(null);
    try {
      if (!isOnline) {
        await payOffline(tenders, customerPin);
        return;
      }
      // Cash and card sales can be saved on this device, so a slow connection does not hold the queue.
      // M-PESA, account and manager-approved sales wait for the server's answer.
      const quick = tenders.every((t) => t.method === "cash" || t.method === "card") && !approvals.stock && !lines.some((l) => l.approvalToken);
      finishSale(
        await salesApi.completeSale(
          {
            clientId,
            customerId: customer?.id ?? null,
            customerPin,
            stockApprovalToken: approvals.stock ?? null,
            creditApprovalToken: approvals.credit ?? null,
            lines: lines.map(toPayload),
            tenders,
          },
          quick,
        ),
      );
    } catch (e) {
      // Settings: selling more than the shelf holds, or on account over the limit, needs a manager; then send it again.
      const needed = approvalNeeded(e, approvals);
      if (needed) {
        setPayPending(false);
        const approval = await requestApproval(needed.action, needed.message);
        if (approval) await pay(tenders, customerPin, { ...approvals, [needed.key]: approval.token });
        else setPayError(needed.message);
        return;
      }
      if (e instanceof ApiError && e.status === 0) {
        // Same clientId: if the server did get it, the later resend is recorded once.
        markOffline();
        await payOffline(tenders, customerPin);
        return;
      }
      setPayError(e instanceof ApiError ? (Object.values(e.formErrors)[0] ?? e.message) : "The sale did not go through. Try again.");
    } finally {
      setPayPending(false);
    }
  };

  /** Put the cart aside; nothing is charged or taken from stock until it is recalled and paid. */
  const park = async (label: string) => {
    const saved = await salesApi.park(label.trim() || null, lines.map(toParked), totals.total);
    setParking(false);
    setLines([]);
    setCustomer(null);
    setClientId(newClientId());
    setRecalledLabel("");
    notifications.show({ color: "tessera", message: tables ? `Bill kept open for ${saved.label}.` : `Parked as "${saved.label}".` });
    loadParked();
    // On a shared till the waiter is done for now: sign out for the next one.
    if (tables) void lockRef.current();
    else refocus();
  };

  const recall = async (sale: ParkedSale) => {
    const recalled = await salesApi.recall(sale.id);
    const restored = recalled.lines.map((l) => fromParked(l, rules));
    setLines(restored.map((r) => r.line));
    setClientId(newClientId());
    setRecalledLabel(recalled.label);
    setRecalling(false);
    if (restored.some((r) => r.reset)) {
      notifications.show({ color: "yellow", message: "Price changes and big discounts on this sale need a manager again." });
    }
    loadParked();
    refocus();
  };

  const chooseCustomer = (picked: TillCustomer | null) => {
    setCustomer(picked);
    setLines((current) => repriceForCustomer(current, picked?.isWholesale ?? false));
    setPickingCustomer(false);
    refocus();
  };

  /** Settings → Sales screen: confirm the customer's age before taking payment. */
  const startPayment = () => {
    const open = () => {
      setPayError(null);
      setPaying(true);
    };
    if (!policy.ageCheck) {
      open();
      return;
    }
    modals.openConfirmModal({
      title: "Age check",
      centered: true,
      children: <Text size="sm">Is the customer 18 or over? Ask for ID if you are not sure.</Text>,
      labels: { confirm: "Yes, 18 or over", cancel: "No — do not sell" },
      onConfirm: open,
      onCancel: refocus,
    });
  };

  /** Settings → Sales screen → Quick buttons ("customer" is the customer button; Hold sale is always on the panel). */
  const quick = policy.quickButtons.filter((b) => b !== "customer" && b !== "open_drawer" && b !== "hold");
  const editLastLine = () => {
    const last = lines.at(-1);
    if (last) setEditing(last);
  };

  // The product grid (Settings → Sales screen → layout "tiles" or "list"; "barcode" is scan-only).
  // Every item comes from the saved catalogue, so the grid works offline too.
  const showGrid = policy.layout !== "barcode";
  const categories = offline.snapshot?.categories ?? [];
  const favouritesLabel = policy.favouritesMode === "top" ? "Best sellers" : "Favourites";
  const hasFavourites = showFavourites && favourites.length > 0;
  // First screen (Settings → Sales screen): favourites when there are any, else everything.
  const activeChip = chip ?? (hasFavourites ? "favourites" : "all");
  const gridItems: TillItem[] =
    activeChip === "favourites" ? favourites : snapshotItems ? itemsInCategory(snapshotItems, activeChip === "all" ? null : activeChip) : favourites;
  const searchingNow = query.trim().length >= 2;

  // Settings → Payments: M-PESA, Cash and Card as buttons on the panel (split and on account are on the tender screen).
  const quickMethods = (["mpesa", "cash", "card"] as const).filter((m) => policy.paymentMethods.includes(m));

  const renderItems = (items: TillItem[]) => (
    <div className={policy.layout === "list" ? classes.itemList : classes.itemGrid}>
      {items.map((item) => (
        <ProductTile key={item.variantId} item={item} onAdd={addItem} />
      ))}
    </div>
  );

  const lock = async () => {
    if (closed) await forgetOpenShift(context.till.id);
    if (isOnline) await dispatch(logout());
    else {
      await signOutOffline();
      dispatch(sessionExpired());
    }
    onSignedOut();
  };
  const lockRef = useRef(lock);
  useEffect(() => {
    lockRef.current = lock;
  });

  // The connection is back but the server needs the PIN again: ask once no sale is in progress.
  const askPin = offline.pinNeeded && lines.length === 0 && !paying && !completed;
  useEffect(() => {
    if (askPin) void lockRef.current();
  }, [askPin]);

  // The countdown after a sale; the print dialog pauses it while open.
  useEffect(() => {
    if (signOutIn === null) return;
    const timer = window.setTimeout(() => {
      if (signOutIn <= 1) void lockRef.current();
      else setSignOutIn(signOutIn - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [signOutIn]);

  /** Closing the sale-complete window: sign out after an online sale, else carry on selling. */
  const closeCompleted = () => {
    setCompleted(null);
    if (signOutIn !== null) {
      setSignOutIn(null);
      void lock();
    } else refocus();
  };

  return (
    <div className={classes.sell} data-touch={policy.touchMode}>
      <section className={classes.sellMain}>
        <div className={classes.sellHeader}>
          <TillHeader context={context} />
        </div>
        <OfflineBanner offline={offline} />
        {alcoholClosed && (
          <Alert color="yellow" icon={<IconClockOff size={18} />}>
            Outside licensed hours: alcohol cannot be sold.{alcoholOpens ? ` Sales open again ${alcoholOpens}.` : ""} Soft drinks can still be sold.
          </Alert>
        )}

        <TextInput
          ref={searchRef}
          size="lg"
          radius="md"
          autoFocus
          placeholder={policy.layout === "barcode" ? "Scan a barcode" : "Scan a barcode or type a name / SKU"}
          leftSection={looksLikeBarcode(query) ? <IconBarcode size={22} /> : <IconSearch size={22} />}
          rightSection={searching ? <Loader size="sm" color="tessera.4" /> : null}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && void onEnter()}
          classNames={{ input: classes.searchInput }}
        />

        {showGrid && !searchingNow && (hasFavourites || categories.length > 0) && (
          <ScrollArea type="never" className={classes.chips}>
            <Group gap={8} wrap="nowrap" role="tablist" aria-label="Categories">
              {hasFavourites && <CategoryChip label={favouritesLabel} active={activeChip === "favourites"} onClick={() => setChip("favourites")} />}
              <CategoryChip label="All" active={activeChip === "all"} onClick={() => setChip("all")} />
              {categories.map((c) => (
                <CategoryChip key={c.id} label={c.name} active={activeChip === c.id} onClick={() => setChip(c.id)} />
              ))}
            </Group>
          </ScrollArea>
        )}

        <ScrollArea className={classes.results} type="auto">
          {searchingNow && results.length > 0 ? (
            renderItems(results)
          ) : !searchingNow && showGrid && gridItems.length > 0 ? (
            renderItems(gridItems)
          ) : (
            <Stack align="center" justify="center" h={240} gap={6}>
              <IconBarcode size={48} color={brand.slate} stroke={1.2} />
              <Text c="dimmed">
                {searchingNow && !searching ? "No matching items." : showGrid && typeof activeChip === "number" ? "Nothing in this category." : "Scan or search to add items."}
              </Text>
            </Stack>
          )}
        </ScrollArea>
      </section>

      <aside className={classes.cart}>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Text className="tessera-display" fz={22} lh={1.2}>
              Current sale
            </Text>
            <Text c="dimmed" size="xs">
              {user?.name} · {tables ? "till open" : "shift"} since {new Date(shift.openedAt).toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" })}
            </Text>
          </div>
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="lg" aria-label="Till menu">
                <IconDots size={20} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconReceiptRefund size={16} />} disabled={!isOnline} onClick={() => setReturning(true)}>
                Return / reprint{!isOnline && " (needs connection)"}
              </Menu.Item>
              <Menu.Item leftSection={<IconPlayerPause size={16} />} disabled={lines.length === 0 || !isOnline} onClick={() => setParking(true)}>
                {tables ? "Keep bill open (table)" : "Park sale"}
              </Menu.Item>
              <Menu.Item leftSection={<IconPlayerPause size={16} />} disabled={parked.length === 0 || !isOnline} onClick={() => setRecalling(true)}>
                {tables ? "Open table bills" : "Recall parked"} ({parked.length})
              </Menu.Item>
              <Menu.Item leftSection={<IconTrash size={16} />} disabled={lines.length === 0} onClick={() => void clearCart()}>
                Clear sale
              </Menu.Item>
              <Menu.Item leftSection={<IconPrinter size={16} />} onClick={() => setPrinterSetup(true)}>
                Printer
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item leftSection={<IconBuildingBank size={16} />} disabled={!isOnline} onClick={() => setDropping(true)}>
                Cash drop to safe{!isOnline && " (needs connection)"}
              </Menu.Item>
              <Menu.Item leftSection={<IconReceipt2 size={16} />} disabled={!isOnline} onClick={() => setPayingOut(true)}>
                Pay out cash (expense){!isOnline && " (needs connection)"}
              </Menu.Item>
              <Menu.Item leftSection={<IconLock size={16} />} disabled={!isOnline} onClick={() => void lockScreen("manual")}>
                Lock screen (keeps the sale)
              </Menu.Item>
              <Menu.Item leftSection={<IconUsers size={16} />} disabled={lines.length > 0 || (!isOnline && !tables)} onClick={() => void lock()}>
                {tables ? "Sign out" : "Switch cashier"}
              </Menu.Item>
              {isManager && (
                <Menu.Item leftSection={<IconReportMoney size={16} />} disabled={!isOnline} onClick={() => setSummarising(true)}>
                  Till summary (stays open){!isOnline && " (needs connection)"}
                </Menu.Item>
              )}
              {isManager && tables && (
                <Menu.Item leftSection={<IconCoins size={16} />} disabled={!isOnline} onClick={() => setChecking(true)}>
                  Cash check (stays open){!isOnline && " (needs connection)"}
                </Menu.Item>
              )}
              {mayEndShift && (
                <Menu.Item leftSection={<IconLogout size={16} />} disabled={lines.length > 0 || !isOnline || unsent > 0} onClick={() => setEnding(true)}>
                  {tables ? "Close the till and count" : "End shift"}
                  {unsent > 0 ? " (offline sales still sending)" : !isOnline ? " (needs connection)" : ""}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </Group>

        <Group gap={6}>
          <Button variant="light" color={customer ? "amber" : "tessera"} size="compact-sm" leftSection={<IconUser size={14} />} onClick={() => setPickingCustomer(true)}>
            {customer ? `${customer.name}${customer.isWholesale ? " · wholesale" : ""}` : "Walk-in customer"}
          </Button>
          {quick.includes("discount") && (
            <Button size="compact-sm" variant="default" leftSection={<IconDiscount size={14} />} disabled={lines.length === 0} onClick={editLastLine}>
              Discount
            </Button>
          )}
          {quick.includes("returns") && (
            <Button size="compact-sm" variant="default" leftSection={<IconReceiptRefund size={14} />} disabled={!isOnline} onClick={() => setReturning(true)}>
              Returns
            </Button>
          )}
          {quick.includes("price_check") && (
            <Button size="compact-sm" variant="default" leftSection={<IconTag size={14} />} disabled={!isOnline} onClick={() => setCheckingPrice(true)}>
              Price check
            </Button>
          )}
        </Group>

        <ScrollArea className={classes.cartLines} type="auto">
          {lines.length === 0 ? (
            <Text c="dimmed" ta="center" mt="xl">
              Cart is empty
            </Text>
          ) : (
            <Stack gap={8}>
              {priced.map((line) => (
                <div key={lineKey(line)} className={classes.cartLine}>
                  <UnstyledButton onClick={() => setEditing(line)} style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={600} size="sm" truncate>
                      {lineName(line)}
                    </Text>
                    <Text c="dimmed" size="xs">
                      {formatKes(line.unitPriceCents)} each
                      {line.discountCents > 0 && ` · −${formatKes(line.discountCents)}`}
                      {line.approvedBy && ` · approved by ${line.approvedBy}`}
                    </Text>
                    {(line.promotionCents ?? 0) > 0 && (
                      <Text c="tessera.7" size="xs" truncate>
                        {line.promotionName} · −{formatKes(line.promotionCents)}
                      </Text>
                    )}
                  </UnstyledButton>
                  <Group gap={4} wrap="nowrap">
                    <ActionIcon variant="default" size="md" aria-label="One less" onClick={() => changeQty(line, -1)}>
                      <IconMinus size={14} />
                    </ActionIcon>
                    <Text fw={700} w={28} ta="center">
                      {line.quantity}
                    </Text>
                    <ActionIcon variant="default" size="md" aria-label="One more" onClick={() => changeQty(line, 1)}>
                      <IconPlus size={14} />
                    </ActionIcon>
                  </Group>
                  <Text fw={700} w={92} ta="right" size="sm">
                    {formatKes(lineTotal(line))}
                  </Text>
                </div>
              ))}
            </Stack>
          )}
        </ScrollArea>

        <Stack gap={4} className={classes.cartTotals}>
          <TotalRow label={`Subtotal · ${totals.items} ${totals.items === 1 ? "item" : "items"}`} value={formatKes(totals.subtotal)} />
          <TotalRow label={totals.promotions > 0 ? "Discounts & promotions" : "Discount"} value={totals.discount > 0 ? `−${formatKes(totals.discount)}` : formatKes(0)} />
          <TotalRow label="VAT (included)" value={formatKes(vat)} />
          <Group justify="space-between" align="baseline" mt={4} wrap="nowrap">
            <Text fw={700}>Total</Text>
            <Text className="tessera-display" fz={38} c={brand.navy} aria-label="Sale total">
              {formatKes(totals.total)}
            </Text>
          </Group>
        </Stack>

        {quickMethods.length > 0 && (
          <SimpleGrid cols={quickMethods.length} spacing={8}>
            {quickMethods.map((m) => (
              <Button
                key={m}
                size="md"
                px={8}
                className={classes.methodButton}
                variant={method === m ? "filled" : "outline"}
                color="tessera"
                leftSection={METHOD_ICON[m]}
                aria-pressed={method === m}
                onClick={() => setMethod((current) => (current === m ? null : m))}
              >
                {TENDER_LABELS[m]}
              </Button>
            ))}
          </SimpleGrid>
        )}

        {parked.length > 0 && lines.length === 0 && (
          <Button variant="light" color="tessera" leftSection={<IconPlayerPause size={16} />} onClick={() => setRecalling(true)}>
            {tables ? `${parked.length} open table ${parked.length === 1 ? "bill" : "bills"} — open` : `${parked.length} parked ${parked.length === 1 ? "sale" : "sales"} — recall`}
          </Button>
        )}
        <Button size="xl" fullWidth color="tessera" disabled={lines.length === 0} rightSection={<IconArrowRight size={22} />} onClick={startPayment}>
          {lines.length === 0 ? "Complete sale" : `Complete sale · ${formatKes(totals.total)}`}
        </Button>
        <Group grow gap={8}>
          <Button variant="outline" color="tessera" px={8} className={classes.methodButton} leftSection={<IconPrinter size={16} />} disabled={lines.length === 0} onClick={printBill}>
            Print bill
          </Button>
          <Button variant="outline" color="tessera" px={8} className={classes.methodButton} leftSection={<IconPlayerPause size={16} />} disabled={lines.length === 0 || !isOnline} onClick={() => setParking(true)}>
            {tables ? "Save to table" : "Hold sale"}
          </Button>
          <Button variant="filled" color="red" px={8} className={classes.methodButton} leftSection={<IconTrash size={16} />} disabled={lines.length === 0} onClick={() => void clearCart()}>
            Void
          </Button>
        </Group>
      </aside>

      {editing && (
        <LineEditModal
          line={editing}
          canDiscount={canDiscount}
          discountLimitPercent={discountLimitPercent}
          onClose={() => {
            setEditing(null);
            refocus();
          }}
          onSave={(line) => void saveLine(line)}
          onRemove={() => void removeLine(editing).then((removed) => removed && setEditing(null))}
        />
      )}

      {paying && (
        <TenderModal
          totalCents={totals.total}
          mpesaMode={policy.mpesaMode}
          mpesaDemo={policy.mpesaDemo}
          methods={policy.paymentMethods}
          splitAllowed={policy.splitAllowed}
          cashRoundingCents={policy.cashRoundingCents}
          stkPush={policy.stkPush}
          customer={customer}
          offline={!isOnline}
          usedMpesaCodes={offline.usedMpesaCodes}
          initialMethod={method}
          pending={payPending}
          serverError={payError}
          onClose={() => setPaying(false)}
          onPay={(t, pin) => void pay(t, pin)}
        />
      )}

      {completed && (
        <Modal
          opened
          onClose={closeCompleted}
          title={`Sale ${completed.number} complete`}
          centered
        >
          <Stack>
            <ChangeDue sale={completed} />
            <div className={classes.receiptPreview}>
              <Receipt sale={completed} link={receiptLink} />
            </div>
            <Text size="sm" c="dimmed" ta="center">
              {policy.printer.connection === "none" ? "No receipt printer is set up for this till." : "Customer and cashier receipts sent to the printer."}
              {signOutIn !== null && ` Signing out in ${signOutIn} s.`}
            </Text>
            {/* An offline sale has no official number yet, so nothing to link to. Sharing gives the cashier a minute before the sign-out. */}
            {!completed.pendingSync && isOnline && (
              <Group grow onClickCapture={() => setSignOutIn((s) => (s === null ? null : SHARE_SECONDS))}>
                <ShareReceiptButton saleNumber={completed.number} businessName={completed.business.name} createToken={() => salesApi.shareFromTill(completed.number)} />
              </Group>
            )}
            <Button size="lg" fullWidth rightSection={<IconArrowRight size={20} />} data-autofocus onClick={closeCompleted}>
              {signOutIn !== null ? "Done · sign out" : "Next customer"}
            </Button>
          </Stack>
        </Modal>
      )}

      {returning && (
        <ReturnModal
          returnWindowDays={returnWindowDays}
          refundNeedsApproval={policy.refundNeedsApproval}
          requestApproval={requestApproval}
          onClose={() => {
            setReturning(false);
            refocus();
          }}
          onReprint={(sale) => void printSale(sale, true)}
          onReturned={(sale, refund) => {
            setReturning(false);
            // A sale on account is refunded to the account first; only the rest comes from the drawer.
            const toAccount = sale.returns.at(-1)?.toAccountCents ?? 0;
            const cash = refund - toAccount;
            const message = [cash > 0 ? `Give the customer ${formatKes(cash)} from the drawer.` : null, toAccount > 0 ? `${formatKes(toAccount)} went back to their account.` : null].filter(Boolean).join(" ");
            notifications.show({ color: "green", title: `Return on ${sale.number} recorded`, message, autoClose: false });
            refocus();
          }}
        />
      )}

      {parking && <ParkModal totalCents={totals.total} tables={tables} initialLabel={recalledLabel} onClose={() => setParking(false)} onPark={park} />}
      {recalling && <RecallModal parked={parked} cartHasItems={lines.length > 0} tables={tables} onClose={() => setRecalling(false)} onRecall={recall} />}
      {dropping && (
        <CashDropModal
          shift={shift}
          requestApproval={requestApproval}
          onClose={() => setDropping(false)}
          onDropped={() => {
            setDropping(false);
            refocus();
          }}
        />
      )}
      {payingOut && (
        <PayoutModal
          requestApproval={requestApproval}
          onClose={() => setPayingOut(false)}
          onPaid={() => {
            setPayingOut(false);
            refocus();
          }}
        />
      )}
      {ending && !closed && <EndShiftModal shift={shift} blind={policy.blindCashUp} onClose={() => setEnding(false)} onClosed={setClosed} />}
      {closed && <ShiftSummaryModal shift={closed} onDone={() => void lock()} />}
      {summarising && (
        <TillSummaryModal
          shift={shift}
          context={context}
          printedBy={user?.name ?? ""}
          onClose={() => {
            setSummarising(false);
            refocus();
          }}
          onCashCheck={tables ? () => (setSummarising(false), setChecking(true)) : undefined}
        />
      )}
      {checking && !checked && <CashCheckModal shift={shift} blind={policy.blindCashUp} onClose={() => setChecking(false)} onChecked={setChecked} />}
      {checked && (
        <CashCheckResultModal
          check={checked}
          onDone={() => {
            setChecked(null);
            setChecking(false);
            refocus();
          }}
        />
      )}
      {pickingCustomer && (
        <CustomerPicker current={customer} localCustomers={isOnline ? null : (offline.snapshot?.customers ?? [])} onClose={() => setPickingCustomer(false)} onPick={chooseCustomer} />
      )}
      {checkingPrice && (
        <PriceCheckModal
          onClose={() => {
            setCheckingPrice(false);
            refocus();
          }}
        />
      )}
      {approvalModal}
      {locked && user && (
        <LockScreen
          context={context}
          user={user}
          onUnlocked={() => {
            setLocked(false);
            refocus();
          }}
        />
      )}
      {printerSetup && (
        <PrinterModal
          context={context}
          onClose={() => {
            setPrinterSetup(false);
            refocus();
          }}
        />
      )}
      {printing && <ReceiptPrint sale={printing.sale} copy={printing.copy} bill={printing.bill} copies={printing.copies?.slice(0, 1)} link={printing.link} />}
    </div>
  );
}

/** Which manager approval the server asked for (and has not had yet), if any. */
function approvalNeeded(e: unknown, approvals: { stock?: string; credit?: string }): { key: "stock" | "credit"; action: "below_zero" | "credit"; message: string } | null {
  if (!(e instanceof ApiError)) return null;
  if (e.formErrors.stockApproval && !approvals.stock) return { key: "stock", action: "below_zero", message: e.formErrors.stockApproval };
  if (e.formErrors.creditApproval && !approvals.credit) return { key: "credit", action: "credit", message: e.formErrors.creditApproval };
  return null;
}

/** After a sale: time to read the change due, then the cashier is signed out. */
const SIGN_OUT_SECONDS = 10;
const SHARE_SECONDS = 60;

function ChangeDue({ sale }: { sale: Sale }) {
  const change = sale.tenders.find((t) => t.method === "cash")?.changeCents ?? 0;
  const onAccount = sale.tenders.filter((t) => t.method === "credit").reduce((sum, t) => sum + t.amountCents, 0);
  const unverified = sale.tenders.some((t) => t.status === "unverified");

  return (
    <Stack gap={4} align="center">
      <Text c="dimmed" size="sm">
        {change > 0 ? "Change to give" : onAccount >= sale.totalCents ? `On ${sale.customer?.name ?? "the customer"}'s account` : "Paid in full"}
      </Text>
      <Text className="tessera-display" fz={44} c={change > 0 ? "green.7" : undefined}>
        {formatKes(change > 0 ? change : sale.totalCents)}
      </Text>
      {unverified && (
        <Text size="xs" c="dimmed" ta="center">
          Check the M-PESA / card confirmation before the customer leaves.
        </Text>
      )}
    </Stack>
  );
}

const METHOD_ICON = { mpesa: <IconDeviceMobile size={18} />, cash: <IconCash size={18} />, card: <IconCreditCard size={18} /> } as const;

function CategoryChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <UnstyledButton className={classes.chip} data-active={active || undefined} role="tab" aria-selected={active} onClick={onClick}>
      {label}
    </UnstyledButton>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <Group justify="space-between" wrap="nowrap">
      <Text c="dimmed" size="sm">
        {label}
      </Text>
      <Text size="sm" fw={500}>
        {value}
      </Text>
    </Group>
  );
}
