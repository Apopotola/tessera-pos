<?php

namespace Modules\Catalogue\Tests\Feature;

use Modules\Authorization\Support\Roles;
use Modules\Catalogue\Enums\PriceStatus;
use Modules\Catalogue\Models\Category;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Models\ProductVariant;
use Modules\Catalogue\Models\TaxRate;
use Modules\Catalogue\Models\VariantPrice;

class ImportProductsTest extends CatalogueTestCase
{
    private function csv(string $body): string
    {
        $file = tempnam(sys_get_temp_dir(), 'import').'.csv';
        file_put_contents($file, "\u{FEFF}category,brand,product,size_ml,container,sku,retail_price,tax_code\n".$body);

        return $file;
    }

    private function existingJameson(): ProductVariant
    {
        $product = Product::query()->create(['category_id' => Category::query()->where('name', 'Irish whiskey')->value('id'), 'name' => 'Jameson']);

        return $product->variants()->create([
            'volume_ml' => 750, 'container' => 'bottle', 'sku' => 'JAM-750',
            'tax_rate_id' => TaxRate::query()->where('code', 'B')->value('id'),
        ]);
    }

    public function test_a_dry_run_saves_nothing(): void
    {
        $owner = $this->owner();
        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,\"2,310.00\",B\n");

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email])
            ->expectsOutputToContain('Dry run, nothing saved')
            ->expectsOutputToContain('New products:      1')
            ->assertSuccessful();

        $this->assertDatabaseCount('products', Product::query()->count());
        $this->assertFalse(Product::query()->where('name', 'Jameson')->exists());
    }

    public function test_commit_groups_sizes_under_one_product_and_an_owner_applies_prices(): void
    {
        $owner = $this->owner();
        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,2310,\nIrish whiskey,,Jameson,1000,bottle,,3150,\nBeer,,Tusker Lager,500,can,,205,\n");

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email, '--commit' => true])
            ->expectsOutputToContain('Saved')
            ->assertSuccessful();

        $jameson = Product::query()->where('name', 'Jameson')->sole();
        $this->assertSame([750, 1000], $jameson->variants()->orderBy('volume_ml')->pluck('volume_ml')->all());
        $this->assertSame('JAMESON-750', $jameson->variants()->where('volume_ml', 750)->value('sku'));
        $this->assertSame('TUSKER-LAGER-500-CAN', ProductVariant::query()->where('container', 'can')->value('sku'));

        $price = VariantPrice::query()->where('variant_id', $jameson->variants()->where('volume_ml', 1000)->value('id'))->sole();
        $this->assertSame(315000, $price->price_cents);
        $this->assertSame(PriceStatus::Approved, $price->status);
        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.product.created', 'user_id' => $owner->id]);
    }

    public function test_an_existing_size_gets_a_pending_price_change_from_a_non_approver(): void
    {
        $variant = $this->existingJameson();
        $admin = $this->userWithRole(Roles::ADMIN);
        $file = $this->csv("Irish whiskey,,JAMESON,750,bottle,,2310,\nIrish whiskey,,Jameson,350,bottle,,1320,\n");

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $admin->email, '--commit' => true])
            ->expectsOutputToContain('pending')
            ->assertSuccessful();

        $this->assertSame(1, Product::query()->whereRaw('lower(name) = ?', ['jameson'])->count());
        $this->assertSame(PriceStatus::Pending, VariantPrice::query()->where('variant_id', $variant->id)->sole()->status);
        $this->assertSame(2, $variant->product->variants()->count());
    }

    public function test_a_new_name_like_an_existing_product_is_flagged(): void
    {
        $this->existingJameson();
        $owner = $this->owner();
        $file = $this->csv("Irish whiskey,,Jameson Black Barrel,700,bottle,,4200,\nIrish whiskey,,Jameson Black Barrel,1000,bottle,,5200,\n");

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email])
            ->expectsOutputToContain('Jameson Black Barrel (new) — already have: Jameson')
            ->expectsOutputToContain('New products:      1')
            ->assertSuccessful();
    }

    public function test_an_unchanged_price_is_left_alone(): void
    {
        $owner = $this->owner();
        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,2310,\n");
        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email, '--commit' => true])->assertSuccessful();

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email, '--commit' => true])
            ->expectsOutputToContain('Already up to date: 1')
            ->assertSuccessful();

        $this->assertSame(1, VariantPrice::query()->count());
    }

    public function test_new_only_adds_missing_sizes_and_keeps_existing_prices(): void
    {
        $owner = $this->owner();
        $this->artisan('catalogue:import-products', ['file' => $this->csv("Irish whiskey,,Jameson,750,bottle,,2310,\n"), '--user' => $owner->email, '--commit' => true])->assertSuccessful();

        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,9999,\nIrish whiskey,,Jameson,1000,bottle,,3150,\n");
        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email, '--commit' => true, '--new-only' => true])
            ->expectsOutputToContain('New sizes:         1')
            ->expectsOutputToContain('Already up to date: 1')
            ->assertSuccessful();

        $prices = VariantPrice::query()->orderBy('price_cents')->pluck('price_cents')->all();
        $this->assertSame([231000, 315000], $prices);
    }

    public function test_any_bad_line_saves_nothing(): void
    {
        $owner = $this->owner();
        $file = $this->csv("Irish whiskey,,Jameson,750,bottle,,2310,\nPerfume,,Mystery,750,bottle,,abc,\n");

        $this->artisan('catalogue:import-products', ['file' => $file, '--user' => $owner->email, '--commit' => true])
            ->expectsOutputToContain("unknown category 'Perfume'")
            ->assertFailed();

        $this->assertFalse(Product::query()->where('name', 'Jameson')->exists());
    }

    public function test_a_user_who_may_not_manage_products_is_refused(): void
    {
        $cashier = $this->userWithRole(Roles::CASHIER);

        $this->artisan('catalogue:import-products', ['file' => $this->csv(''), '--user' => $cashier->email])
            ->expectsOutputToContain('may not manage products')
            ->assertFailed();
    }
}
