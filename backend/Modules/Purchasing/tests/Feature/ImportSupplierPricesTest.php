<?php

namespace Modules\Purchasing\Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Modules\Auth\Models\User;
use Modules\Authorization\Support\Roles;
use Modules\Catalogue\Models\Category;
use Modules\Catalogue\Models\Product;
use Modules\Catalogue\Models\ProductVariant;
use Modules\Catalogue\Models\TaxRate;
use Modules\Catalogue\Models\VariantPrice;
use Modules\Purchasing\Models\Supplier;
use Tests\TestCase;

class ImportSupplierPricesTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $owner;

    private Supplier $supplier;

    private ProductVariant $jameson;

    protected function setUp(): void
    {
        parent::setUp();
        $this->owner = User::factory()->create();
        $this->owner->assignRole(Roles::OWNER);
        $this->supplier = Supplier::query()->create(['name' => 'Epasha Wines and Spirits']);

        $product = Product::query()->create(['category_id' => Category::query()->where('name', 'Irish whiskey')->value('id'), 'name' => 'Jameson Irish Whiskey']);
        $this->jameson = $product->variants()->create([
            'volume_ml' => 750, 'container' => 'bottle', 'sku' => 'JAM-750',
            'tax_rate_id' => TaxRate::query()->where('code', 'B')->value('id'),
        ]);
    }

    private function csv(string $body): string
    {
        $file = tempnam(sys_get_temp_dir(), 'costs').'.csv';
        file_put_contents($file, "\u{FEFF}product,size_ml,container,supplier_code,cost_price\n".$body);

        return $file;
    }

    /** @return array<string, mixed> */
    private function args(string $file, bool $commit = false): array
    {
        return ['file' => $file, '--supplier' => 'epasha wines and spirits', '--user' => $this->owner->email] + ($commit ? ['--commit' => true] : []);
    }

    public function test_new_stock_is_costed_at_the_last_buying_price(): void
    {
        $storekeeper = User::factory()->create();
        $storekeeper->assignRole(Roles::STOREKEEPER);
        $url = "/api/v1/purchasing/buying-cost/{$this->jameson->id}";

        $this->actingAs($storekeeper)->getJson($url)->assertOk()->assertJsonPath('data.unitCostCents', null);

        DB::table('supplier_items')->insert(['supplier_id' => $this->supplier->id, 'variant_id' => $this->jameson->id, 'last_cost_cents' => 231000]);
        $this->actingAs($storekeeper)->getJson($url)->assertOk()->assertJsonPath('data.unitCostCents', 231000);

        $cashier = User::factory()->create();
        $cashier->assignRole(Roles::CASHIER);
        $this->actingAs($cashier)->getJson($url)->assertForbidden();
    }

    public function test_buying_prices_are_recorded_for_items_the_shop_has_and_others_are_skipped(): void
    {
        $file = $this->csv("Jameson Irish Whiskey,750,bottle,INV-149,\"2,310.00\"\nJameson,1000,bottle,INV-146,3150\nGrey Goose,750,bottle,INV-118,3970\n");

        $this->artisan('purchasing:import-supplier-prices', $this->args($file, commit: true))
            ->expectsOutputToContain('Buying prices for items the shop has: 1')
            ->expectsOutputToContain("Not in the shop's products (skipped): 2")
            ->assertSuccessful();

        $item = DB::table('supplier_items')->where('supplier_id', $this->supplier->id)->sole();
        $this->assertSame($this->jameson->id, $item->variant_id);
        $this->assertSame(231000, (int) $item->last_cost_cents);
        $this->assertSame('INV-149', $item->supplier_code);
        $this->assertSame(0, Product::query()->where('name', 'Grey Goose')->count());
        $this->assertSame(0, VariantPrice::query()->count(), 'selling prices are never touched');
        $this->assertDatabaseHas('audit_logs', ['action' => 'purchasing.supplier.prices_imported', 'user_id' => $this->owner->id]);
    }

    public function test_a_dry_run_saves_nothing_and_hints_at_the_shops_name(): void
    {
        $file = $this->csv("Jameson,750,bottle,,2310\n");

        $this->artisan('purchasing:import-supplier-prices', $this->args($file))
            ->expectsOutputToContain('Dry run, nothing saved')
            ->expectsOutputToContain('Jameson 750ml (shop has: Jameson Irish Whiskey)')
            ->assertSuccessful();

        $this->assertSame(0, DB::table('supplier_items')->count());
    }

    public function test_a_bad_amount_saves_nothing(): void
    {
        $file = $this->csv("Jameson Irish Whiskey,750,bottle,,2310\nJameson Irish Whiskey,750,bottle,,free\n");

        $this->artisan('purchasing:import-supplier-prices', $this->args($file, commit: true))
            ->expectsOutputToContain("cost price 'free' is not an amount")
            ->assertFailed();

        $this->assertSame(0, DB::table('supplier_items')->count());
    }

    public function test_an_unknown_supplier_or_a_cashier_is_refused(): void
    {
        $file = $this->csv("Jameson Irish Whiskey,750,bottle,,2310\n");

        $this->artisan('purchasing:import-supplier-prices', ['--supplier' => 'Nobody'] + $this->args($file))
            ->expectsOutputToContain("No supplier called 'Nobody'")
            ->assertFailed();

        $cashier = User::factory()->create();
        $cashier->assignRole(Roles::CASHIER);
        $this->artisan('purchasing:import-supplier-prices', ['--user' => $cashier->email] + $this->args($file))
            ->expectsOutputToContain('may manage purchasing')
            ->assertFailed();
    }
}
