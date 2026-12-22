#!/bin/sh
# Validates every <template>/jetway.json against the manifest format in README.md.
# Usage: scripts/check.sh   (needs python3, nothing else)
set -eu
cd "$(dirname "$0")/.."
exec python3 - "$@" <<'PY'
import json, os, re, sys

LABEL = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
ENV_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
LANGUAGES = {"Node.js", "Python", "Go", "PHP", "Ruby"}
ENGINES = {"postgres", "mysql", "redis"}
KINDS = {"web", "worker", "cron"}
BUILDERS = {"railpack", "dockerfile"}
RESERVED = {"PORT", "DATABASE_URL", "REDIS_URL", "MYSQL_URL"}  # set by the platform
TOP_KEYS = {"id", "kind", "name", "category", "website", "notes", "description", "language", "databases", "services",
            "retired", "inputs"}
CATEGORIES = {"Analytics", "Automation", "Monitoring", "Developer tools", "Databases", "Productivity", "Marketing", "Business"}
MOVING_TAGS = {"latest", "stable", "main", "master", "nightly", "edge", "beta"}
IMAGE = re.compile(r"^[a-z0-9][a-z0-9._/:-]*[a-z0-9](:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})$")
SERVICE_KEYS = {"name", "kind", "builder", "image", "size", "dockerfile_path", "port", "start_command",
                "pre_deploy_command", "health_path", "health_command", "schedule",
                "database", "attach", "variables", "secrets", "always_on", "setup_lock"}
INPUT_KEYS = {"name", "label", "help", "type", "default", "required", "secret", "services"}

def check(tid):
    errs = []
    err = errs.append
    try:
        with open(os.path.join(tid, "jetway.json")) as f:
            m = json.load(f)
    except Exception as e:
        return [f"jetway.json: {e}"]
    if not isinstance(m, dict):
        return ["jetway.json must be an object"]

    for k in sorted(set(m) - TOP_KEYS):
        err(f"unknown key {k!r}")
    if m.get("id") != tid:
        err(f"id {m.get('id')!r} must equal the directory name {tid!r}")
    if not LABEL.match(tid):
        err("id must be [a-z0-9-]")
    for k in ("name", "description"):
        if not isinstance(m.get(k), str) or not m[k].strip():
            err(f"{k} must be a non-empty string")
    app = m.get("kind") == "app"
    if m.get("kind", "starter") not in ("starter", "app"):
        err("kind must be starter or app")
    if app:
        if m.get("category") not in CATEGORIES:
            err(f"an app's category must be one of {sorted(CATEGORIES)}")
        if not str(m.get("website", "")).startswith("https://"):
            err("an app needs its website, an https URL")
        if not isinstance(m.get("notes"), str) or not m["notes"].strip() or len(m["notes"]) > 2000:
            err("an app needs notes (what to do once it is made), at most 2000 characters")
    elif m.get("language") not in LANGUAGES:
        err(f"language must be one of {sorted(LANGUAGES)}")

    retired = m.get("retired", False)
    if not isinstance(retired, bool):
        err("retired must be true or false")
    if app and not retired:
        logo = os.path.join(tid, "logo.svg")
        if not os.path.isfile(logo):
            err("an app needs logo.svg")
        elif os.path.getsize(logo) > 48 << 10:
            err("logo.svg is at most 48 KiB")
        elif b"<script" in open(logo, "rb").read().lower():
            err("logo.svg must not have a script")

    dbs = {}
    for i, d in enumerate(m.get("databases", [])):
        where = f"databases[{i}]"
        if not isinstance(d, dict) or set(d) - {"name", "engine"}:
            err(f"{where}: only name and engine are allowed")
            continue
        n = d.get("name", "")
        if not isinstance(n, str) or not LABEL.match(n) or len(n) > 30:
            err(f"{where}: name must be a DNS label of at most 30 characters")
        if n in dbs:
            err(f"{where}: duplicate database name {n!r}")
        if d.get("engine") not in ENGINES:
            err(f"{where}: engine must be one of {sorted(ENGINES)}")
        dbs[n] = d.get("engine")

    services = m.get("services")
    if not isinstance(services, list) or not services:
        return errs + ["services must be a non-empty list"]
    seen = set()
    for i, s in enumerate(services):
        where = f"services[{i}]"
        if not isinstance(s, dict):
            err(f"{where}: must be an object")
            continue
        for k in sorted(set(s) - SERVICE_KEYS):
            err(f"{where}: unknown key {k!r}")
        n = s.get("name", "")
        if not isinstance(n, str) or not LABEL.match(n) or len(n) > 30:
            err(f"{where}: name must be a DNS label of at most 30 characters")
        if n in seen:
            err(f"{where}: duplicate service name {n!r}")
        seen.add(n)
        where = f"service {n!r}"

        kind = s.get("kind")
        if kind not in KINDS:
            err(f"{where}: kind must be one of {sorted(KINDS)}")
        builder = s.get("builder")
        image = s.get("image")
        if app:
            if not isinstance(image, str) or not IMAGE.match(image):
                err(f"{where}: an app's service runs an image with its version: name:version or name@sha256:digest")
            elif "@" not in image and image.rsplit(":", 1)[1] in MOVING_TAGS:
                err(f"{where}: image must name a version, not {image.rsplit(':', 1)[1]}")
            if builder or "dockerfile_path" in s:
                err(f"{where}: an app's service runs its image; builder and dockerfile_path are for starters")
        elif image:
            err(f"{where}: image is for apps")
        elif builder not in BUILDERS:
            err(f"{where}: builder must be one of {sorted(BUILDERS)}")
        if builder == "dockerfile":
            p = s.get("dockerfile_path", "Dockerfile")
            if not isinstance(p, str) or p.startswith("/") or ".." in p.split("/") \
                    or not os.path.isfile(os.path.join(tid, p)):
                err(f"{where}: dockerfile_path {p!r} must be a file inside the template directory")
        elif "dockerfile_path" in s:
            err(f"{where}: dockerfile_path is only for builder dockerfile")

        for k in ("start_command", "pre_deploy_command", "health_command", "schedule", "health_path"):
            if k in s and (not isinstance(s[k], str)):
                err(f"{where}: {k} must be a string")
        if kind == "web":
            port = s.get("port")
            if not isinstance(port, int) or isinstance(port, bool) or not 1 <= port <= 65535:
                err(f"{where}: a web service needs a port (1-65535)")
            hp = s.get("health_path")
            if not isinstance(hp, str) or not hp.startswith("/"):
                err(f"{where}: a web service needs a health_path starting with /")
        else:
            for k in ("port", "health_path"):
                if k in s:
                    err(f"{where}: {k} is only for web services")
        if "always_on" in s and (s["always_on"] is not True or kind != "web"):
            err(f"{where}: always_on is true or left out, and only for web services")
        if "setup_lock" in s and (s["setup_lock"] is not True or kind != "web"):
            err(f"{where}: setup_lock is true or left out, and only for web services")
        if s.get("health_command") and kind != "worker":
            err(f"{where}: health_command is only for workers")
        if kind == "cron":
            if not isinstance(s.get("schedule"), str) or len(s["schedule"].split()) != 5:
                err(f"{where}: a cron service needs a 5-field UTC cron schedule")
        elif s.get("schedule"):
            err(f"{where}: schedule is only for cron services")

        if "database" in s and dbs.get(s["database"]) != "postgres":
            err(f"{where}: database {s['database']!r} must name a postgres database of this template")
        attach = s.get("attach", [])
        if not isinstance(attach, list):
            err(f"{where}: attach must be a list")
            attach = []
        for a in attach:
            if dbs.get(a) not in ("redis", "mysql"):
                err(f"{where}: attach {a!r} must name a redis or mysql database of this template")
        engines = [dbs.get(a) for a in attach]
        for e in ("redis", "mysql"):
            if engines.count(e) > 1:
                err(f"{where}: attaches more than one {e} database (both would be {e.upper()}_URL)")

        variables = s.get("variables", {})
        if not isinstance(variables, dict):
            err(f"{where}: variables must be an object")
            variables = {}
        for k, v in variables.items():
            if not ENV_NAME.match(k) or k in RESERVED:
                err(f"{where}: variable {k!r} is not a valid, non-reserved name")
            if not isinstance(v, str):
                err(f"{where}: variable {k!r} must be a string")
        secrets = s.get("secrets", {})
        if not isinstance(secrets, dict):
            err(f"{where}: secrets must be an object")
            secrets = {}
        for k, spec in secrets.items():
            if not ENV_NAME.match(k) or k in RESERVED:
                err(f"{where}: secret {k!r} is not a valid, non-reserved name")
            if k in variables:
                err(f"{where}: {k!r} is both a variable and a secret")
            if not isinstance(spec, dict) or set(spec) - {"generate", "bytes", "prefix", "of", "visible", "show_once"}:
                err(f"{where}: secret {k!r} takes only generate, bytes, prefix, of, visible and show_once")
                continue
            if spec.get("visible") and spec.get("show_once"):
                err(f"{where}: secret {k!r}: visible or show_once, not both")
            if spec.get("generate") == "bcrypt":
                of = secrets.get(spec.get("of"))
                if not isinstance(of, dict) or of.get("generate") not in ("hex", "base64") or "bytes" in spec or "prefix" in spec:
                    err(f"{where}: secret {k!r}: a bcrypt secret is the hash of another hex or base64 secret of the service, named by of")
                continue
            if "of" in spec:
                err(f"{where}: secret {k!r}: of is for bcrypt secrets")
            if spec.get("generate") not in ("hex", "base64"):
                err(f"{where}: secret {k!r}: generate must be hex, base64 or bcrypt")
            b = spec.get("bytes")
            if not isinstance(b, int) or isinstance(b, bool) or not 16 <= b <= 64:
                err(f"{where}: secret {k!r}: bytes must be an integer from 16 to 64")
            if "prefix" in spec and not isinstance(spec["prefix"], str):
                err(f"{where}: secret {k!r}: prefix must be a string")

    names = {s.get("name") for s in services if isinstance(s, dict)}
    asked = set()
    for i, q in enumerate(m.get("inputs", [])):
        where = f"inputs[{i}]"
        if not isinstance(q, dict) or set(q) - INPUT_KEYS:
            err(f"{where}: takes only {sorted(INPUT_KEYS)}")
            continue
        n = q.get("name", "")
        if not isinstance(n, str) or not ENV_NAME.match(n) or n in RESERVED or n in asked:
            err(f"{where}: name must be a unique, non-reserved variable name")
        asked.add(n)
        if not isinstance(q.get("label"), str) or not 0 < len(q["label"]) <= 80:
            err(f"{where}: a label of at most 80 characters")
        if len(q.get("help", "")) > 300:
            err(f"{where}: help is at most 300 characters")
        if q.get("type", "text") not in ("text", "email", "url"):
            err(f"{where}: type must be text, email or url")
        if q.get("default") and (q.get("required") or q.get("secret")):
            err(f"{where}: a required or secret input has no default")
        targets = q.get("services") or sorted(names)
        for t in targets:
            if t not in names:
                err(f"{where}: {t!r} is not a service of the template")
        for s in services:
            if isinstance(s, dict) and s.get("name") in targets and (n in s.get("variables", {}) or n in s.get("secrets", {})):
                err(f"{where}: service {s.get('name')!r} sets {n} already")

    for f in ("README.md",) if app else ("README.md", ".gitignore", "docker-compose.yml"):
        if not os.path.isfile(os.path.join(tid, f)):
            err(f"missing {f}")
    readme = os.path.join(tid, "README.md")
    button = os.path.isfile(readme) and f"https://app.jetway.cloud/new/?template={tid}" in open(readme).read()
    if not retired and not button:
        err("README.md has no deploy button for this template")
    if retired and button:
        err("a retired template's README has no deploy button: it is no longer offered")
    return errs

templates = sorted(d for d in os.listdir(".") if os.path.isfile(os.path.join(d, "jetway.json")))
if not templates:
    sys.exit("no templates found")
failed = False
for tid in templates:
    errs = check(tid)
    print(f"{'ok  ' if not errs else 'FAIL'} {tid}")
    for e in errs:
        print(f"     - {e}")
    failed |= bool(errs)
sys.exit(1 if failed else 0)
PY
