<?php

namespace Modules\Purchasing\Providers;

use Illuminate\Console\Scheduling\Schedule;
use Modules\Purchasing\Console\ImportSupplierPrices;
use Nwidart\Modules\Support\ModuleServiceProvider;

class PurchasingServiceProvider extends ModuleServiceProvider
{
    /**
     * The name of the module.
     */
    protected string $name = 'Purchasing';

    /**
     * The lowercase version of the module name.
     */
    protected string $nameLower = 'purchasing';

    /**
     * Command classes to register.
     *
     * @var string[]
     */
    protected array $commands = [
        ImportSupplierPrices::class,
    ];

    /**
     * Provider classes to register.
     *
     * @var string[]
     */
    protected array $providers = [
        EventServiceProvider::class,
        RouteServiceProvider::class,
    ];

    /**
     * Define module schedules.
     *
     * @param  $schedule
     */
    // protected function configureSchedules(Schedule $schedule): void
    // {
    //     $schedule->command('inspire')->hourly();
    // }
}
