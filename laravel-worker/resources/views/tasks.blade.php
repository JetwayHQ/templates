<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    @if ($tasks->contains('status', 'queued'))
        <meta http-equiv="refresh" content="2">
    @endif
    <title>Tasks</title>
    <style>
        body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; color: #1a1a1a; }
        form { display: flex; gap: .5rem; margin-bottom: 1.5rem; }
        input { flex: 1; padding: .5rem; font: inherit; }
        button { padding: .5rem 1rem; font: inherit; cursor: pointer; }
        table { width: 100%; border-collapse: collapse; }
        td, th { text-align: left; padding: .35rem .5rem; border-bottom: 1px solid #eee; }
        .queued { color: #b26b00; } .processed { color: #1a7f37; }
        .muted { color: #777; font-size: .85em; }
    </style>
</head>
<body>
    <h1>Tasks</h1>
    <p>Each task is a queued job. The worker service processes it in the background. Processed so far: <strong>{{ $processed }}</strong></p>

    <form method="post" action="/tasks">
        @csrf
        <input name="name" placeholder="Task name" maxlength="100" required>
        <button type="submit">Queue a job</button>
    </form>
    @error('name') <p class="queued">{{ $message }}</p> @enderror

    @if ($tasks->isEmpty())
        <p>No tasks yet.</p>
    @else
        <table>
            <tr><th>#</th><th>Name</th><th>Status</th><th>Processed</th></tr>
            @foreach ($tasks as $task)
                <tr>
                    <td>{{ $task->id }}</td>
                    <td>{{ $task->name }}</td>
                    <td class="{{ $task->status }}">{{ $task->status }}</td>
                    <td class="muted">{{ $task->processed_at?->format('H:i:s') }} {{ $task->processed_by }}</td>
                </tr>
            @endforeach
        </table>
    @endif
</body>
</html>
