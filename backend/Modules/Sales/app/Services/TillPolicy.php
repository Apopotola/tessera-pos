<?php

namespace Modules\Sales\Services;

use Modules\Auth\Models\User;
use Modules\Compliance\Models\Licence;
use Modules\Organisation\Models\Till;
use Modules\Sales\Models\SaleTender;
use Modules\Sales\Support\LicensedHours;
use Modules\Settings\Services\SettingsService;

/**
 * The owner's till rules (Settings), resolved for one till: most specific wins
 * (till → branch → business → default). The till screen gets them up front through
 * forTill(); the sale, return and void endpoints re-check them on every request.
 */
class TillPolicy
{
    public function __construct(private readonly SettingsService $settings) {}

    public function value(string $key, Till $till): mixed
    {
        return $this->settings->get($key, $till->branch_id, $till->id);
    }

    /** Largest discount (% of the line) this person may give without a manager: the best of their roles. */
    public function discountLimitPercent(User $user, Till $till): int
    {
        $limits = (array) $this->value('staff.max_discount', $till);

        return (int) $user->roles->map(fn ($role) => $limits[$role->name] ?? 0)->max();
    }

    /** Invoice number prefix, e.g. "INV-" ("" = the original BRANCH-S-000001 format). */
    public function invoicePrefix(Till $till): string
    {
        return (string) $this->value('receipts.invoice_prefix', $till);
    }

    /** "approval" | "blocked" */
    public function discountAboveLimit(Till $till): string
    {
        return (string) $this->value('approvals.discount_above_limit', $till);
    }

    public function priceChangeNeedsApproval(Till $till): bool
    {
        return $this->value('approvals.price_change', $till) === 'approval';
    }

    public function refundNeedsApproval(Till $till): bool
    {
        return $this->value('approvals.refund', $till) === 'approval';
    }

    /** Removing a line from an open sale: null = never needs a manager; otherwise lines worth more than this do. */
    public function voidApprovalThresholdCents(Till $till): ?int
    {
        return match ($this->value('approvals.remove_item', $till)) {
            'approval' => 0,
            'over_amount' => (int) $this->value('approvals.remove_item_threshold', $till),
            default => null,
        };
    }

    /** "allow" | "approval" | "block" */
    public function belowZero(Till $till): string
    {
        return (string) $this->value('stock.below_zero', $till);
    }

    /** @return list<string> tender methods the till may take, in the owner's button order */
    public function paymentMethods(Till $till): array
    {
        $accepted = (array) $this->value('payments.accepted_methods', $till);
        $order = (array) $this->value('sales.payment_methods_order', $till);
        $methods = [SaleTender::MPESA, SaleTender::CASH, SaleTender::CARD];
        $ordered = array_values(array_unique([...array_intersect($order, $methods), ...$methods]));
        $ordered = array_values(array_filter($ordered, fn ($m) => in_array($m, $accepted, true)));

        // Customer credit is switched on by its own setting and always comes last.
        return $this->creditSales($till) ? [...$ordered, SaleTender::CREDIT] : $ordered;
    }

    /** Settings → Payments → Customer credit. */
    public function creditSales(Till $till): bool
    {
        return $this->value('payments.customer_credit', $till) === 'on';
    }

    /** Every sale on account needs a manager (otherwise only those over the limit). */
    public function creditNeedsManager(Till $till): bool
    {
        return $this->value('payments.credit_approval', $till) === 'manager';
    }

    public function splitAllowed(Till $till): bool
    {
        return in_array('split', (array) $this->value('payments.accepted_methods', $till), true);
    }

    /** Cash is rounded to this many cents (0 = no rounding). */
    public function cashRoundingCents(Till $till): int
    {
        return (int) $this->value('payments.cash_rounding', $till) * 100;
    }

    public function stkPush(Till $till): bool
    {
        return (bool) $this->value('payments.stk_push', $till);
    }

    public function etimsEnabled(Till $till): bool
    {
        return (bool) $this->value('integrations.etims_enabled', $till);
    }

    /** Categories this branch sells (empty = all). @return list<int> */
    public function categoryIds(Till $till): array
    {
        return array_map('intval', (array) $this->value('branch.products_sold', $till));
    }

    public function sellByTot(Till $till): bool
    {
        return (bool) $this->value('features.sell_by_tot', $till);
    }

    /** Settings → Licensed-hours lock: the licence's hours, or null when alcohol may be sold at any time. */
    public function licensedHours(Till $till): ?LicensedHours
    {
        $schedule = $this->licensedSchedule($till);

        return $schedule !== null ? new LicensedHours($schedule) : null;
    }

    /** @return array<string, list<array{0: string, 1: string}>>|null */
    private function licensedSchedule(Till $till): ?array
    {
        $schedule = $this->value('sales.licensed_hours', $till);

        // The lock does nothing until the hours are entered.
        return $this->value('features.licensed_hours_lock', $till) && is_array($schedule) ? $schedule : null;
    }

    /** One open till session that every waiter sells on (Settings → Sales → All waiters share one till). */
    public function sharedTill(Till $till): bool
    {
        return (bool) $this->value('sales.shared_till', $till);
    }

    public function blindCashUp(Till $till): bool
    {
        return (bool) $this->value('shifts.blind_cashup', $till);
    }

    /**
     * Everything the till screen needs before anyone signs in (no secrets).
     *
     * @return array<string, mixed>
     */
    public function forTill(Till $till): array
    {
        $limits = (array) $this->value('staff.max_discount', $till);

        return [
            'discountLimits' => array_map('intval', $limits),
            'discountAboveLimit' => $this->discountAboveLimit($till),
            'priceChangeNeedsApproval' => $this->priceChangeNeedsApproval($till),
            'refundNeedsApproval' => $this->refundNeedsApproval($till),
            'voidApprovalThresholdCents' => $this->voidApprovalThresholdCents($till),
            'belowZero' => $this->belowZero($till),
            'paymentMethods' => $this->paymentMethods($till),
            'splitAllowed' => $this->splitAllowed($till),
            'creditNeedsManager' => $this->creditNeedsManager($till),
            'cashRoundingCents' => $this->cashRoundingCents($till),
            'stkPush' => $this->stkPush($till),
            'etimsEnabled' => $this->etimsEnabled($till),
            'sellByTot' => $this->sellByTot($till),
            'ageCheck' => (bool) $this->value('sales.age_check_prompt', $till),
            'licensedHours' => $this->licensedSchedule($till),
            'blindCashUp' => $this->blindCashUp($till),
            'sharedTill' => $this->sharedTill($till),
            'autoLockMinutes' => (int) $this->value('staff.till_auto_lock_minutes', $till),
            'layout' => $this->value('sales.layout', $till),
            'touchMode' => $this->value('sales.touch_mode', $till),
            'quickButtons' => array_values((array) $this->value('sales.quick_buttons', $till)),
            'favouritesMode' => $this->value('sales.favourites_mode', $till),
            'receipt' => $this->receipt($till->branch_id, $till->id),
            // How this till reaches its receipt printer; the device itself is paired in the browser.
            'printer' => [
                'connection' => $this->value('hardware.receipt_printer', $till),
                'baudRate' => (int) $this->value('hardware.printer_baud_rate', $till),
                // The drawer opens through the printer, so only when receipts go straight to it.
                'cashDrawer' => $this->value('hardware.cash_drawer', $till) === 'printer',
            ],
        ];
    }

    /**
     * How receipts look at a branch or till; sent with every sale so reprints match.
     *
     * @return array<string, mixed>
     */
    public function receipt(int $branchId, ?int $tillId): array
    {
        $get = fn (string $key) => $this->settings->get($key, $branchId, $tillId);

        return [
            'headerLines' => $this->lines($get('receipts.header_lines')),
            'footerLines' => $this->lines($get('receipts.footer_lines')),
            // Blank hides the line.
            'paymentLine' => $get('receipts.payment_line') ?: null,
            'contactLine' => $get('receipts.contact_line') ?: null,
            'show' => array_values((array) $get('receipts.show')),
            'paperSize' => $get('receipts.paper_size'),
            'returnWindowDays' => (int) config('sales.return_window_days', 7),
            // Licence numbers marked "print on receipt"; a renewed licence prints only its newest entry.
            'licenceLines' => Licence::query()->from('licences as l')->where('l.branch_id', $branchId)->where('l.print_on_receipt', true)->whereDate('l.expires_on', '>=', now())
                ->whereNotExists(fn ($q) => $q->from('licences as n')->whereColumn('n.branch_id', 'l.branch_id')->whereColumn('n.type', 'l.type')
                    ->whereColumn('n.name', 'l.name')->whereColumn('n.expires_on', '>', 'l.expires_on'))
                ->orderBy('l.type')->get(['l.name', 'l.number'])->map(fn (Licence $l) => "{$l->name} No. {$l->number}")->values()->all(),
            'logo' => $this->settings->present($this->settings->definition('branding.receipt_logo'), $get('branding.receipt_logo')),
        ];
    }

    /** @return list<string> */
    private function lines(mixed $value): array
    {
        return $value === null || $value === '' ? [] : explode("\n", (string) $value);
    }
}
