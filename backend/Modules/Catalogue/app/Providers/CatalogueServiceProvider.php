<?php

namespace Modules\Catalogue\Providers;

use Illuminate\Console\Scheduling\Schedule;
use Modules\Catalogue\Console\ExportProducts;
use Modules\Catalogue\Console\ImportProducts;
use Nwidart\Modules\Support\ModuleServiceProvider;

class CatalogueServiceProvider extends ModuleServiceProvider
{
    /**
     * The name of the module.
     */
    protected string $name = 'Catalogue';

    /**
     * The lowercase version of the module name.
     */
    protected string $nameLower = 'catalogue';

    /**
     * Command classes to register.
     *
     * @var string[]
     */
    protected array $commands = [
        ExportProducts::class,
        ImportProducts::class,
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
