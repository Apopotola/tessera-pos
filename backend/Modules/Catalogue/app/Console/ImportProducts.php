<?php

namespace Modules\Catalogue\Console;

use App\Support\CsvFile;
use Illuminate\Console\Command;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Modules\Auth\Models\User;
use Modules\Authorization\Support\Permissions;
use Modules\Catalogue\Enums\PriceTier;
use Modules\Catalogue\Http\Requests\ProductRules;
use Modules\Catalogue\Http\Requests\Rules\CatalogueRules;
use Modules\Catalogue\Models\Brand;
use Modules\Catalogue\Models\Category;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Models\ProductVariant;
use Modules\Catalogue\Models\TaxRate;
use Modules\Catalogue\Services\CatalogueService;
use Modules\Catalogue\Services\PriceResolver;
use Modules\Catalogue\Services\PriceService;

/**
 * Loads a shop's product list from a CSV in one go (onboarding a new shop), through the same
 * services, validation and audit trail as the Products screen. Without --commit it is a dry run:
 * everything is written and then rolled back, so the report shows exactly what would happen.
 *
 * Columns (header row, any order): category, product, size_ml, container, retail_price,
 * and optionally brand, sku, tax_code (default B, VAT 16%), abv, and image: a photo file in the
 * --images folder (as catalogue:export-products writes them), given to products that have none.
 * An existing product (same name) gets the new size; an existing size gets a price change only
 * when the price differs. Prices follow maker–checker: applied at once when --user may approve
 * prices (Owner), otherwise left pending for an owner to approve in Products → Prices.
 */
class ImportProducts extends Command
{
    protected $signature = 'catalogue:import-products
        {file : CSV file to load}
        {--user= : Email of the back-office user the changes are recorded under}
        {--images= : Folder holding the photos named in the image column}
        {--new-only : Only add products and sizes the shop does not have; leave existing prices alone}
        {--commit : Write the changes (without it, nothing is saved)}';

    protected $description = 'Load products, sizes and retail prices from a CSV (dry run unless --commit)';

    /** @var list<string> */
    private array $errors = [];

    /** @var array<string, int> */
    private array $counts = ['products' => 0, 'sizes' => 0, 'prices' => 0, 'unchanged' => 0, 'photos' => 0];

    /** @var array<int, string> product id => photo file, added once the rows are committed */
    private array $photos = [];

    /** @var list<string> */
    private array $notes = [];

    /** @var list<string> */
    private array $lookalikes = [];

    /** @var list<int> products made by this run (not lookalikes of the shop's own) */
    private array $createdIds = [];

    public function handle(CatalogueService $catalogue, PriceService $prices, PriceResolver $resolver): int
    {
        // The command object is reused when run twice in one process (a dry run, then --commit).
        $this->errors = $this->notes = $this->lookalikes = $this->createdIds = $this->photos = [];
        $this->counts = array_fill_keys(array_keys($this->counts), 0);

        $user = User::query()->where('email', (string) $this->option('user'))->first();
        if (! $user) {
            $this->error('Give --user=<email> of an active back-office user who may manage products.');

            return self::FAILURE;
        }
        if (! $user->can(Permissions::CATALOGUE_MANAGE) || ! $user->can(Permissions::PRICES_MANAGE)) {
            $this->error("{$user->email} may not manage products and prices.");

            return self::FAILURE;
        }

        try {
            $rows = CsvFile::read((string) $this->argument('file'), ['category', 'product', 'size_ml', 'retail_price']);
        } catch (InvalidArgumentException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        // The audit trail records the import under this user, as if done on the Products screen.
        Auth::setUser($user);
        request()->setUserResolver(fn () => $user);
        $commit = (bool) $this->option('commit');

        DB::beginTransaction();
        try {
            foreach ($rows as $line => $row) {
                $this->importRow($line, $row, $user, $catalogue, $prices, $resolver);
            }
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }

        if ($this->errors !== [] || ! $commit) {
            DB::rollBack();
        } else {
            DB::commit();
            // Photos are files on disk, so they are added only after the rows are saved.
            foreach ($this->photos as $productId => $photo) {
                $catalogue->setProductImage(Product::query()->findOrFail($productId), new UploadedFile($photo, basename($photo), null, null, true));
            }
        }

        $this->report($user, $commit);

        return $this->errors === [] ? self::SUCCESS : self::FAILURE;
    }

    /** @param array<string, string> $row */
    private function importRow(int $line, array $row, User $user, CatalogueService $catalogue, PriceService $prices, PriceResolver $resolver): void
    {
        $name = trim($row['product'] ?? '');
        $label = "Line {$line} ({$name})";

        $category = Category::query()->whereRaw('lower(name) = ?', [mb_strtolower(trim($row['category'] ?? ''))])->first();
        $tax = TaxRate::query()->where('code', strtoupper(trim($row['tax_code'] ?? '') ?: 'B'))->where('is_active', true)->first();
        $priceCents = CsvFile::cents($row['retail_price'] ?? '');

        $problems = [];
        if (! $category) {
            $problems[] = "unknown category '".($row['category'] ?? '')."'";
        }
        if (! $tax) {
            $problems[] = "unknown tax code '".($row['tax_code'] ?? '')."'";
        }
        if ($priceCents === null) {
            $problems[] = "retail price '".($row['retail_price'] ?? '')."' is not an amount";
        }
        if ($problems !== []) {
            $this->errors[] = "{$label}: ".implode('; ', $problems);

            return;
        }

        $brand = $this->brand(trim($row['brand'] ?? ''), $catalogue);
        $variantData = [
            'volumeMl' => (int) ($row['size_ml'] ?? 0),
            'container' => strtolower(trim($row['container'] ?? '') ?: 'bottle'),
            'sku' => strtoupper(trim($row['sku'] ?? '')) ?: $this->sku($name, (int) ($row['size_ml'] ?? 0), $row['container'] ?? 'bottle'),
            'taxRateId' => $tax->id,
        ];

        $product = Product::query()->whereRaw('lower(name) = ?', [mb_strtolower($name)])->get();
        if ($product->count() > 1) {
            $this->errors[] = "{$label}: more than one product is called {$name}; load it by hand.";

            return;
        }
        $product = $product->first();
        $photo = $this->photo($label, $row);
        if ($photo === false) {
            return;
        }
        if ($photo !== null && $product && ! $product->image_path) {
            $this->addPhoto($product->id, $photo);
        }

        $variant = $product?->variants()
            ->where('volume_ml', $variantData['volumeMl'])
            ->where('container', $variantData['container'])
            ->first();

        if ($variant) {
            $current = $resolver->current($variant->id, null, PriceTier::Retail);
            if ($current?->price_cents === $priceCents || $this->option('new-only')) {
                $this->counts['unchanged']++;

                return;
            }
            $prices->request($variant, ['tier' => 'retail', 'priceCents' => $priceCents, 'reason' => 'Price list import'], $user);
            $this->counts['prices']++;
            $this->notes[] = "{$variant->display_name}: price ".($current ? number_format($current->price_cents / 100, 2) : 'none').' → '.number_format($priceCents / 100, 2);

            return;
        }

        $variantData['retailPriceCents'] = $priceCents;
        $rules = CatalogueRules::variantFields() + ['retailPriceCents' => ['required', 'integer', 'min:1', 'max:100000000']];

        if ($product) {
            if ($this->invalid($label, $variantData, $rules)) {
                return;
            }
            $catalogue->createVariant($product, $variantData, $user);
            $this->counts['sizes']++;
            $this->counts['prices']++;

            return;
        }

        $productData = ['brandId' => $brand?->id, 'categoryId' => $category->id, 'name' => $name, 'abv' => ($row['abv'] ?? '') !== '' ? $row['abv'] : null];
        if ($this->invalid($label, $productData, ProductRules::product()) || $this->invalid($label, $variantData, $rules)) {
            return;
        }
        $this->warnIfLookalike($name);
        $this->createdIds[] = $productId = $catalogue->createProduct($productData + ['variants' => [$variantData]], $user)['product']->id;
        if ($photo !== null) {
            $this->addPhoto($productId, $photo);
        }
        $this->counts['products']++;
        $this->counts['sizes']++;
        $this->counts['prices']++;
    }

    /**
     * The row's photo file: null when it names none, false (and an error) when it cannot be read.
     *
     * @param  array<string, string>  $row
     */
    private function photo(string $label, array $row): string|false|null
    {
        $name = trim($row['image'] ?? '');
        if ($name === '') {
            return null;
        }
        $dir = (string) $this->option('images');
        $path = rtrim($dir, '/\\').DIRECTORY_SEPARATOR.basename($name);
        if ($dir === '' || ! is_readable($path)) {
            $this->errors[] = "{$label}: photo {$name} not found".($dir === '' ? ' (give --images=<folder>)' : " in {$dir}");

            return false;
        }

        return $path;
    }

    private function addPhoto(int $productId, string $path): void
    {
        if (! isset($this->photos[$productId])) {
            $this->photos[$productId] = $path;
            $this->counts['photos']++;
        }
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $rules
     */
    private function invalid(string $label, array $data, array $rules): bool
    {
        $validator = Validator::make($data, $rules);
        if ($validator->fails()) {
            $this->errors[] = "{$label}: ".implode(' ', $validator->errors()->all());

            return true;
        }

        return false;
    }

    /**
     * A shop may already have the drink under a longer or shorter name ("Jameson Irish Whiskey"
     * against "Jameson"). Flag it so the dry run shows it before a second product is made.
     */
    private function warnIfLookalike(string $name): void
    {
        $first = Str::of($name)->lower()->explode(' ')->first();
        if (mb_strlen((string) $first) < 3) {
            return;
        }

        $similar = Product::query()
            ->whereRaw('lower(name) like ?', [$first.'%'])
            ->whereRaw('lower(name) <> ?', [mb_strtolower($name)])
            ->whereKeyNot($this->createdIds)
            ->limit(3)
            ->pluck('name');

        if ($similar->isNotEmpty()) {
            $this->lookalikes[] = "{$name} (new) — already have: ".$similar->implode(', ');
        }
    }

    private function brand(string $name, CatalogueService $catalogue): ?Brand
    {
        if ($name === '') {
            return null;
        }

        return Brand::query()->whereRaw('lower(name) = ?', [mb_strtolower($name)])->first()
            ?? $catalogue->createBrand(['name' => $name]);
    }

    /** "Jameson", 750, bottle → "JAMESON-750"; cans and others add the container. */
    private function sku(string $name, int $ml, string $container): string
    {
        $base = Str::upper(Str::limit(Str::slug($name), 28, ''));
        $suffix = strtolower(trim($container)) === 'bottle' || trim($container) === '' ? '' : '-'.Str::upper(trim($container));
        $sku = "{$base}-{$ml}{$suffix}";

        for ($i = 2; ProductVariant::query()->where('sku', $sku)->exists(); $i++) {
            $sku = "{$base}-{$ml}{$suffix}-{$i}";
        }

        return $sku;
    }

    private function report(User $user, bool $commit): void
    {
        $approves = $user->can(Permissions::PRICES_APPROVE);
        $this->line(($commit && $this->errors === [] ? 'Saved' : 'Dry run, nothing saved').", recorded under {$user->email}:");
        $this->line("  New products:      {$this->counts['products']}");
        $this->line("  New sizes:         {$this->counts['sizes']}");
        $this->line("  Prices set:        {$this->counts['prices']}".($approves ? ' (applied at once: this user approves prices)' : ' (pending: an owner approves them in Products → Prices)'));
        $this->line("  Already up to date: {$this->counts['unchanged']}");
        $this->line("  Photos added:      {$this->counts['photos']}");

        foreach ($this->notes as $note) {
            $this->line("  Changed price: {$note}");
        }

        if ($this->lookalikes !== []) {
            $this->warn(count($this->lookalikes).' new product(s) look like ones the shop already has. If they are the same drink, use the existing name in the file:');
            foreach ($this->lookalikes as $lookalike) {
                $this->line("  {$lookalike}");
            }
        }

        if ($this->errors !== []) {
            $this->error(count($this->errors).' line(s) need fixing; nothing was saved:');
            foreach ($this->errors as $error) {
                $this->line("  {$error}");
            }
        } elseif (! $commit) {
            $this->info('Looks good. Run again with --commit to save.');
        }
    }
}
