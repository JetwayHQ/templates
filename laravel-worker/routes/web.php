<?php

use App\Jobs\ProcessTask;
use App\Models\Task;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('tasks', [
        'tasks' => Task::latest('id')->limit(20)->get(),
        'processed' => (int) Cache::get('tasks:processed', 0),
    ]);
});

// Queue a job; the worker service picks it up from Redis.
Route::post('/tasks', function (Request $request) {
    $data = $request->validate(['name' => 'required|string|max:100']);
    $task = Task::create(['name' => $data['name']]);
    ProcessTask::dispatch($task);

    return $request->expectsJson() ? response()->json($task, 201) : redirect('/');
});

Route::get('/tasks/{task}', fn (Task $task) => $task);
