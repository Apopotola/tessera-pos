<?php

namespace Modules\Purchasing\Console;

use App\Support\CsvFile;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Modules\AuditTrail\Services\AuditLogger;
use Modules\Auth\Models\User;
use Modules\Authorization\Support\Permissions;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Models\ProductVariant;
use Modules\Purchasing\Models\Supplier;

/**
 * Records a supplier's price list as the buying price of the items the shop already sells
 * (supplier_items.last_cost_cents: it prefills purchase orders to that supplier). Selling prices
 * and products are never touched; lines for items the shop does not have are listed, not created.
 * Without --commit it is a dry run.
 *
 * Columns (header row): product, size_ml, cost_price, and optionally container (default bottle)
 * and supplier_code (the supplier's own code for the item).
 */
class ImportSupplierPrices extends Command
{
    protected $signature = 'purchasing:import-supplier-prices
        {file : CSV file to load}
        {--supplier= : Supplier name as in Purchasing → Suppliers}
        {--user= : Email of the back-office user the change is recorded under}
        {--commit : Write the changes (without it, nothing is saved)}';

    protected $description = "Record a supplier's buying prices for items the shop already has (dry run unless --commit)";

    public function handle(AuditLogger $audit): int
    {
        $user = User::query()->where('email', (string) $this->option('user'))->first();
        if (! $user || ! $user->can(Permissions::PURCHASING_MANAGE)) {
            $this->error('Give --user=<email> of a back-office user who may manage purchasing.');

            return self::FAILURE;
        }

        $supplier = Supplier::query()->whereRaw('lower(name) = ?', [mb_strtolower(trim((string) $this->option('supplier')))])->first();
        if (! $supplier) {
            $this->error("No supplier called '{$this->option('supplier')}'. Add it in Purchasing → Suppliers first.");

            return self::FAILURE;
        }

        try {
            $rows = CsvFile::read((string) $this->argument('file'), ['product', 'size_ml', 'cost_price']);
        } catch (InvalidArgumentException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $matched = [];
        $notStocked = [];
        $errors = [];
        foreach ($rows as $line => $row) {
            $name = trim($row['product'] ?? '');
            $cost = CsvFile::cents($row['cost_price'] ?? '');
            if ($cost === null) {
                $errors[] = "Line {$line} ({$name}): cost price '".($row['cost_price'] ?? '')."' is not an amount";

                continue;
            }

            $variant = ProductVariant::query()
                ->whereHas('product', fn ($q) => $q->whereRaw('lower(name) = ?', [mb_strtolower($name)]))
                ->where('volume_ml', (int) ($row['size_ml'] ?? 0))
                ->where('container', strtolower(trim($row['container'] ?? '') ?: 'bottle'))
                ->first();

            if (! $variant) {
                $notStocked[] = trim("{$name} ".ProductVariant::formatVolume(max(1, (int) ($row['size_ml'] ?? 0))).' '.$this->lookalike($name));

                continue;
            }

            $matched[$variant->id] = [
                'supplier_id' => $supplier->id,
                'variant_id' => $variant->id,
                'supplier_code' => Str::limit(trim($row['supplier_code'] ?? ''), 60, '') ?: null,
                'last_cost_cents' => $cost,
            ];
        }

        $commit = (bool) $this->option('commit') && $errors === [];
        if ($commit && $matched !== []) {
            DB::transaction(function () use ($matched, $supplier, $user, $audit) {
                DB::table('supplier_items')->upsert(array_values($matched), ['supplier_id', 'variant_id'], ['supplier_code', 'last_cost_cents']);
                $audit->log('purchasing.supplier.prices_imported', $supplier,
                    after: ['items' => count($matched), 'file' => basename((string) $this->argument('file'))], userId: $user->id);
            });
        }

        $this->line(($commit ? 'Saved' : 'Dry run, nothing saved')." for {$supplier->name}, recorded under {$user->email}:");
        $this->line('  Buying prices for items the shop has: '.count($matched));
        $this->line('  Not in the shop\'s products (skipped): '.count($notStocked));
        if ($this->option('verbose') || ! $commit) {
            foreach ($notStocked as $item) {
                $this->line("    {$item}");
            }
        }

        if ($errors !== []) {
            $this->error(count($errors).' line(s) need fixing; nothing was saved:');
            foreach ($errors as $error) {
                $this->line("  {$error}");
            }

            return self::FAILURE;
        }

        if (! $commit) {
            $this->info('If a skipped item is one the shop sells under another name, use that name in the file. Run again with --commit to save.');
        }

        return self::SUCCESS;
    }

    /** "(shop has: Jameson Irish Whiskey)" when a product starts with the same word. */
    private function lookalike(string $name): string
    {
        $first = (string) Str::of($name)->lower()->explode(' ')->first();
        if (mb_strlen($first) < 3) {
            return '';
        }

        $similar = Product::query()->whereRaw('lower(name) like ?', [$first.'%'])->limit(3)->pluck('name');

        return $similar->isEmpty() ? '' : '(shop has: '.$similar->implode(', ').')';
    }
}
