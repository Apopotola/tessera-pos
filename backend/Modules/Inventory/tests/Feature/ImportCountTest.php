<?php

namespace Modules\Inventory\Tests\Feature;

use Illuminate\Testing\PendingCommand;
use Modules\Auth\Models\User;
use Modules\Authorization\Support\Roles;
use Modules\Catalogue\Models\ProductVariant;

/** inventory:import-count: a counted stock sheet posted as a stock count, through the count's own approval. */
class ImportCountTest extends InventoryTestCase
{
    private User $storekeeper;

    private User $manager;

    private ProductVariant $gin;

    private ProductVariant $rum;

    private string $file;

    protected function setUp(): void
    {
        parent::setUp();
        $this->storekeeper = $this->staff(Roles::STOREKEEPER);
        $this->manager = $this->staff(Roles::BRANCH_MANAGER);
        $this->gin = $this->variant('Test Gin', 250, 'TG-250');
        $this->rum = $this->variant('Test Rum', 750, 'TR-750');

        $this->openingStock(20, 300000, $this->floor);
        $this->file = tempnam(sys_get_temp_dir(), 'count');
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    private function sheet(string $csv): void
    {
        file_put_contents($this->file, $csv);
    }

    private function import(array $options = []): PendingCommand
    {
        return $this->artisan('inventory:import-count', ['file' => $this->file, '--location' => 'Shop floor', '--counter' => $this->storekeeper->email] + $options);
    }

    public function test_a_dry_run_shows_the_differences_and_saves_nothing(): void
    {
        $this->sheet("product,size_ml,count\nTest Whisky,750,17\nTest Gin,250,5\n");

        $this->import()->expectsOutputToContain('Dry run, nothing saved')->assertSuccessful();

        $this->assertSame(20, $this->onHand($this->floor));
        $this->assertDatabaseCount('stock_counts', 0);
    }

    public function test_commit_with_an_approver_posts_the_variances_and_keeps_items_not_on_the_sheet(): void
    {
        $this->openingStock(4, 100000, $this->floor);
        // Rum on the floor but not on the sheet: kept as it is.
        $this->openingStockOf($this->rum, 6);

        $this->sheet("product,size_ml,count,container\nTest Whisky,750,17,bottle\nTest Gin,250,5,\n");

        $this->import(['--approver' => $this->manager->email, '--commit' => true])->expectsOutputToContain('approved')->assertSuccessful();

        $this->assertSame(17, $this->onHand($this->floor));
        $this->assertSame(5, $this->onHand($this->floor, $this->gin));
        $this->assertSame(6, $this->onHand($this->floor, $this->rum));
        $this->assertDatabaseHas('stock_counts', ['status' => 'approved', 'submitted_by' => $this->storekeeper->id, 'reviewed_by' => $this->manager->id]);
        $this->assertDatabaseHas('stock_movements', ['movement_type' => 'count_variance', 'variant_id' => $this->whisky->id, 'quantity' => -7]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'inventory.count.approved']);
    }

    public function test_without_an_approver_the_count_waits_for_approval(): void
    {
        $this->sheet("product,size_ml,count\nTest Whisky,750,0\n");

        $this->import(['--commit' => true])->assertSuccessful();

        $this->assertSame(20, $this->onHand($this->floor));
        $this->assertDatabaseHas('stock_counts', ['status' => 'submitted']);
    }

    public function test_unknown_items_and_bad_counts_stop_the_whole_sheet(): void
    {
        $this->sheet("product,size_ml,count\nTest Whisky,750,17\nNo Such Drink,750,3\nTest Gin,250,two\n");

        $this->import(['--approver' => $this->manager->email, '--commit' => true])
            ->expectsOutputToContain('No Such Drink')
            ->expectsOutputToContain('Nothing was saved')
            ->assertFailed();

        $this->assertSame(20, $this->onHand($this->floor));
        $this->assertDatabaseCount('stock_counts', 0);
    }

    public function test_the_counter_cannot_approve_their_own_count(): void
    {
        $this->sheet("product,size_ml,count\nTest Whisky,750,17\n");

        $this->import(['--approver' => $this->storekeeper->email, '--commit' => true])->expectsOutputToContain('Nothing was saved')->assertFailed();

        $this->assertSame(20, $this->onHand($this->floor));
        $this->assertDatabaseCount('stock_counts', 0);
    }

    public function test_an_sku_column_matches_items_named_differently(): void
    {
        $this->sheet("product,size_ml,count,sku\nWhisky as the cashiers call it,0,12,TW-750\n");

        $this->import(['--approver' => $this->manager->email, '--commit' => true])->assertSuccessful();

        $this->assertSame(12, $this->onHand($this->floor));
    }

    private function openingStockOf(ProductVariant $variant, int $qty): void
    {
        $id = $this->actingAs($this->storekeeper)->postJson('/api/v1/inventory/adjustments', [
            'locationId' => $this->floor->id, 'type' => 'opening', 'reason' => 'Opening',
            'lines' => [['variantId' => $variant->id, 'quantity' => $qty, 'unitCostCents' => 100000]],
        ])->assertCreated()->json('data.id');
        $this->actingAs($this->manager)->postJson("/api/v1/inventory/adjustments/{$id}/approve")->assertOk();
    }
}
