<?php

namespace Modules\Inventory\Console;

use App\Support\CsvFile;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Modules\Auth\Models\User;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Models\ProductVariant;
use Modules\Inventory\Services\CountService;
use Modules\Organisation\Models\Location;
use Throwable;

/**
 * Posts a paper stock count (e.g. the bar's closing stock sheet) as a stock count at one location:
 * started and submitted by --counter, and approved by --approver when given (otherwise it waits in
 * Inventory → Stock counts). Approval posts each difference to the stock ledger as a count variance,
 * so nothing is overwritten. Items at the location that are not in the file keep their quantity.
 * Without --commit it is a dry run that shows every line, its quantity now and the difference.
 *
 * Columns (header row): product, size_ml, count, and optionally container (default bottle) and
 * sku (matches the item by its SKU instead of name and size).
 */
class ImportCount extends Command
{
    protected $signature = 'inventory:import-count
        {file : CSV file to load}
        {--location= : Location code or name, e.g. FLOOR or "Shop floor"}
        {--counter= : Email of the user the count is recorded as counted by}
        {--approver= : Email of a different user who approves it (leave out to approve in the back office)}
        {--note= : Note on the count, e.g. "Closing stock sheet 30/11"}
        {--commit : Save the count (without it, nothing is saved)}';

    protected $description = 'Post a counted stock sheet as a stock count at one location (dry run unless --commit)';

    public function handle(CountService $counts): int
    {
        $counter = User::query()->where('email', (string) $this->option('counter'))->first();
        if (! $counter) {
            $this->error('Give --counter=<email> of the user who counted.');

            return self::FAILURE;
        }
        $approver = null;
        if ($this->option('approver')) {
            $approver = User::query()->where('email', (string) $this->option('approver'))->first();
            if (! $approver) {
                $this->error("No user with the email {$this->option('approver')}.");

                return self::FAILURE;
            }
        }

        $wanted = mb_strtolower(trim((string) $this->option('location')));
        $location = Location::query()->where('is_active', true)
            ->where(fn ($q) => $q->whereRaw('lower(code) = ?', [$wanted])->orWhereRaw('lower(name) = ?', [$wanted]))
            ->get();
        if ($location->count() !== 1) {
            $this->error($location->isEmpty() ? 'Give --location=<code or name>. Locations:' : 'More than one location matches; use its code:');
            Location::query()->with('branch')->where('is_active', true)->orderBy('branch_id')->get()
                ->each(fn (Location $l) => $this->line("  {$l->code}  {$l->name}  ({$l->branch->name})"));

            return self::FAILURE;
        }
        $location = $location->first();

        try {
            $rows = CsvFile::read((string) $this->argument('file'), ['product', 'size_ml', 'count']);
        } catch (InvalidArgumentException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $counted = [];
        $report = [];
        $unmatched = [];
        $errors = [];
        foreach ($rows as $line => $row) {
            $name = trim($row['product'] ?? '');
            $size = (int) ($row['size_ml'] ?? 0);
            $quantity = trim($row['count'] ?? '');
            if (! preg_match('/^\d+$/', $quantity)) {
                $errors[] = "Line {$line} ({$name}): count '{$quantity}' is not a whole number (0 or more)";

                continue;
            }

            $sku = trim($row['sku'] ?? '');
            $variant = ProductVariant::query()->with('product')
                ->when($sku !== '', fn ($q) => $q->where('sku', $sku), fn ($q) => $q
                    ->whereHas('product', fn ($p) => $p->whereRaw('lower(name) = ?', [mb_strtolower($name)]))
                    ->where('volume_ml', $size)
                    ->where('container', strtolower(trim($row['container'] ?? '') ?: 'bottle')))
                ->first();

            if (! $variant) {
                $unmatched[] = "Line {$line}: {$name} ".ProductVariant::formatVolume(max(1, $size)).' '.$this->lookalike($name);

                continue;
            }
            if (isset($counted[$variant->id])) {
                $errors[] = "Line {$line} ({$name}): the same item is already on line {$report[$variant->id]['line']}";

                continue;
            }

            $counted[$variant->id] = (int) $quantity;
            $report[$variant->id] = ['line' => $line, 'item' => "{$variant->product->name} ".ProductVariant::formatVolume($variant->volume_ml)];
        }

        // Items held at the location that the sheet does not mention keep their quantity.
        $onHand = DB::table('stock_balances')->where('location_id', $location->id)->pluck('quantity', 'variant_id')->map(fn ($q) => (int) $q);
        $kept = $onHand->filter(fn ($q, $id) => $q !== 0 && ! isset($counted[$id]));

        $this->line("Count at {$location->name} ({$location->code}), counted by {$counter->email}".($approver ? ", approved by {$approver->email}" : ', to approve in the back office').':');
        $this->table(['Line', 'Item', 'Now', 'Counted', 'Difference'], collect($counted)->map(fn ($qty, $id) => [
            $report[$id]['line'], $report[$id]['item'], $onHand[$id] ?? 0, $qty, sprintf('%+d', $qty - ($onHand[$id] ?? 0)),
        ])->values()->all());

        if ($kept->isNotEmpty()) {
            $this->line('Not on the sheet, kept as they are:');
            $names = ProductVariant::query()->with('product')->whereIn('id', $kept->keys())->get()->keyBy('id');
            foreach ($kept as $id => $qty) {
                $this->line("  {$names[$id]->product->name} ".ProductVariant::formatVolume($names[$id]->volume_ml).": {$qty}");
            }
        }

        if ($unmatched !== []) {
            $this->error(count($unmatched).' line(s) match no item in the system; use the name and size as in Catalogue → Products, or add an sku column:');
            foreach ($unmatched as $item) {
                $this->line("  {$item}");
            }
        }
        if ($errors !== []) {
            $this->error(count($errors).' line(s) need fixing:');
            foreach ($errors as $error) {
                $this->line("  {$error}");
            }
        }
        if ($unmatched !== [] || $errors !== [] || $counted === []) {
            $this->line('Nothing was saved.');

            return self::FAILURE;
        }

        if (! $this->option('commit')) {
            $this->info('Dry run, nothing saved. Run again with --commit to post the count.');

            return self::SUCCESS;
        }

        try {
            $count = DB::transaction(function () use ($counts, $counter, $approver, $location, $counted, $kept) {
                $count = $counts->create(['locationId' => $location->id, 'variantIds' => array_keys($counted),
                    'note' => $this->option('note') ?: 'Stock sheet '.basename((string) $this->argument('file'))], $counter);
                $lines = collect($counted)->map(fn ($qty, $id) => ['variantId' => $id, 'countedQuantity' => $qty])
                    ->merge($kept->map(fn ($qty, $id) => ['variantId' => $id, 'countedQuantity' => $qty]))
                    ->values()->all();
                $counts->record($count, $counter, $lines);
                $count = $counts->submit($count, $counter);

                return $approver ? $counts->approve($count, $approver, 'Posted from the counted stock sheet') : $count;
            });
        } catch (Throwable $e) {
            $this->error('Nothing was saved: '.$e->getMessage());

            return self::FAILURE;
        }

        $this->info("Stock count {$count->number} saved".($approver ? ' and approved; the differences are posted to stock.' : '; approve it in Inventory → Stock counts.'));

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
