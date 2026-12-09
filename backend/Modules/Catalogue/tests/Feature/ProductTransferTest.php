<?php

namespace Modules\Catalogue\Tests\Feature;

use App\Support\CsvFile;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\PendingCommand;
use Modules\Catalogue\Models\Product;

/** Moving a product list with photos from one shop to another: export, then import. */
class ProductTransferTest extends CatalogueTestCase
{
    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'transfer-'.uniqid();
        mkdir($this->dir.DIRECTORY_SEPARATOR.'in', 0775, true);
        $photo = UploadedFile::fake()->image('jameson.png', 400, 600);
        copy($photo->getRealPath(), $this->dir.DIRECTORY_SEPARATOR.'in'.DIRECTORY_SEPARATOR.'jameson.png');
    }

    private function csv(string $body): string
    {
        $file = $this->dir.DIRECTORY_SEPARATOR.'import.csv';
        file_put_contents($file, "category,brand,product,size_ml,container,sku,retail_price,tax_code,abv,image\n".$body);

        return $file;
    }

    private function import(string $file, bool $commit): PendingCommand
    {
        return $this->artisan('catalogue:import-products', [
            'file' => $file, '--user' => $this->owner()->email, '--images' => $this->dir.DIRECTORY_SEPARATOR.'in',
        ] + ($commit ? ['--commit' => true] : []));
    }

    public function test_import_adds_the_photo_once_per_product_and_only_on_commit(): void
    {
        $file = $this->csv("Irish whiskey,Jameson,Jameson,750,bottle,,2310,B,40,jameson.png\nIrish whiskey,Jameson,Jameson,1000,bottle,,3150,B,40,jameson.png\n");

        $this->import($file, false)->expectsOutputToContain('Photos added:      1')->assertSuccessful();
        $this->assertSame([], Storage::disk('local')->allFiles());

        $this->import($file, true)->expectsOutputToContain('Saved')->assertSuccessful();

        $product = Product::query()->where('name', 'Jameson')->sole();
        $this->assertNotNull($product->image_path);
        Storage::disk('local')->assertExists($product->image_path);
        $this->assertCount(1, Storage::disk('local')->allFiles());
        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.product.image_changed']);
    }

    public function test_a_missing_photo_saves_nothing(): void
    {
        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,2310,B,,nowhere.png\n");

        $this->import($file, true)->expectsOutputToContain('photo nowhere.png not found')->assertFailed();

        $this->assertFalse(Product::query()->where('name', 'Jameson')->exists());
    }

    public function test_export_writes_prices_and_photos_the_import_reads_without_changing_anything(): void
    {
        $this->import($this->csv("Irish whiskey,Jameson,Jameson,750,bottle,JAM-750,\"2,310.00\",B,40,jameson.png\n"), true)->assertSuccessful();
        $product = Product::query()->where('name', 'Jameson')->sole();
        $audits = DB::table('audit_logs')->count();

        $out = $this->dir.DIRECTORY_SEPARATOR.'export.csv';
        $this->artisan('catalogue:export-products', ['file' => $out, '--images' => $this->dir.DIRECTORY_SEPARATOR.'out'])
            ->expectsOutputToContain('Photos:   1')
            ->assertSuccessful();

        $rows = array_values(CsvFile::read($out, ['category', 'product', 'size_ml', 'retail_price', 'image']));
        $jameson = array_values(array_filter($rows, fn ($row) => $row['product'] === 'Jameson'));
        $this->assertSame([[
            'category' => 'Irish whiskey', 'brand' => 'Jameson', 'product' => 'Jameson', 'size_ml' => '750', 'container' => 'bottle',
            'sku' => 'JAM-750', 'retail_price' => '2310.00', 'tax_code' => 'B', 'abv' => (string) $product->abv, 'image' => $product->id.'.webp',
        ]], $jameson);
        $this->assertFileExists($this->dir.DIRECTORY_SEPARATOR.'out'.DIRECTORY_SEPARATOR.$product->id.'.webp');
        $this->assertSame($audits, DB::table('audit_logs')->count());
    }
}
