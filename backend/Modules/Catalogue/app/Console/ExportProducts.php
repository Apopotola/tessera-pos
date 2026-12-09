<?php

namespace Modules\Catalogue\Console;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Modules\Catalogue\Enums\PriceTier;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Services\PriceResolver;

/**
 * Writes the shop's product list (names, sizes, shop-wide selling prices and, with --images, the
 * product photos) as a CSV that catalogue:import-products loads into another shop. Read-only:
 * nothing in the database changes. Buying prices, stock, sales and staff are never included.
 */
class ExportProducts extends Command
{
    protected $signature = 'catalogue:export-products
        {file : CSV file to write}
        {--images= : Folder to copy the product photos into (left out: no photos)}';

    protected $description = 'Write active products, sizes and selling prices (and photos) as an import CSV; changes nothing';

    public function handle(PriceResolver $resolver): int
    {
        $imagesDir = $this->option('images') ? rtrim((string) $this->option('images'), '/\\') : null;
        if ($imagesDir !== null && ! is_dir($imagesDir) && ! @mkdir($imagesDir, 0775, true)) {
            $this->error("Cannot create the folder {$imagesDir}.");

            return self::FAILURE;
        }

        $handle = @fopen((string) $this->argument('file'), 'w');
        if ($handle === false) {
            $this->error('Cannot write '.$this->argument('file').'.');

            return self::FAILURE;
        }

        fputcsv($handle, ['category', 'brand', 'product', 'size_ml', 'container', 'sku', 'retail_price', 'tax_code', 'abv', 'image'], escape: '');

        $counts = ['products' => 0, 'sizes' => 0, 'photos' => 0, 'unpriced' => 0];

        Product::query()
            ->where('is_active', true)
            ->with(['category', 'brand', 'variants' => fn ($q) => $q->where('is_active', true)->orderBy('volume_ml'), 'variants.taxRate'])
            ->orderBy('name')
            ->chunk(200, function ($products) use ($handle, $resolver, $imagesDir, &$counts) {
                $prices = $resolver->currentForVariants($products->flatMap->variants->pluck('id')->all(), null);

                foreach ($products as $product) {
                    $image = $imagesDir !== null ? $this->copyImage($product, $imagesDir) : '';
                    $written = false;

                    foreach ($product->variants as $variant) {
                        $price = $prices[$variant->id][PriceTier::Retail->value] ?? null;
                        if (! $price) {
                            $counts['unpriced']++;

                            continue;
                        }

                        fputcsv($handle, [
                            $product->category?->name ?? '',
                            $product->brand?->name ?? '',
                            $product->name,
                            $variant->volume_ml,
                            $variant->container->value,
                            $variant->sku,
                            number_format($price->price_cents / 100, 2, '.', ''),
                            $variant->taxRate?->code ?? 'B',
                            $product->abv ?? '',
                            $image,
                        ], escape: '');
                        $counts['sizes']++;
                        $written = true;
                    }

                    if ($written) {
                        $counts['products']++;
                        $counts['photos'] += $image !== '' ? 1 : 0;
                    } elseif ($image !== '') {
                        @unlink($imagesDir.DIRECTORY_SEPARATOR.$image);
                    }
                }
            });

        fclose($handle);

        $this->line('Written to '.$this->argument('file').' (nothing in the shop was changed):');
        $this->line("  Products: {$counts['products']}");
        $this->line("  Sizes:    {$counts['sizes']}");
        $this->line("  Photos:   {$counts['photos']}".($imagesDir !== null ? " (in {$imagesDir})" : ' (use --images=<folder> to include them)'));
        if ($counts['unpriced'] > 0) {
            $this->warn("  Left out {$counts['unpriced']} size(s) with no selling price.");
        }

        return self::SUCCESS;
    }

    /** Copies the photo as "<product id>.webp" and returns that file name ('' when there is none). */
    private function copyImage(Product $product, string $dir): string
    {
        if (! $product->image_path || ! Storage::disk('local')->exists($product->image_path)) {
            return '';
        }

        $name = $product->id.'.webp';
        file_put_contents($dir.DIRECTORY_SEPARATOR.$name, Storage::disk('local')->get($product->image_path));

        return $name;
    }
}
