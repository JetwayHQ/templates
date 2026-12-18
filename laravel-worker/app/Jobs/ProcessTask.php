<?php

namespace App\Jobs;

use App\Models\Task;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Runs on the worker service (`php artisan queue:work`), not in the web request.
 */
class ProcessTask implements ShouldQueue
{
    use Queueable;

    public function __construct(public Task $task) {}

    public function handle(): void
    {
        sleep(1); // stand-in for real work: sending email, resizing an image, calling an API...

        $this->task->update([
            'status' => 'processed',
            'processed_by' => gethostname(),
            'processed_at' => now(),
        ]);
        Cache::increment('tasks:processed');

        Log::info('Processed task', ['id' => $this->task->id]);
    }
}
