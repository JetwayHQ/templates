from django.db import connection
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.views.decorators.http import require_GET, require_http_methods

from .models import Note


@require_http_methods(["GET", "POST"])
def index(request):
    if request.method == "POST":
        body = request.POST.get("body", "").strip()[:500]
        if body:
            Note.objects.create(body=body)
        return redirect("index")
    return render(request, "notes/index.html", {"notes": Note.objects.all()[:50]})


@require_GET
def health(request):
    """Jetway's health check: 200 while the app can reach Postgres."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:
        return JsonResponse({"status": "database unreachable"}, status=503)
    return JsonResponse({"status": "ok"})
