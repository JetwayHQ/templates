#!/usr/bin/env python3
"""Writes the README.md of every app template from its jetway.json: scripts/app-readme.py"""
import json, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
for tid in sorted(os.listdir(".")):
    path = os.path.join(tid, "jetway.json")
    if not os.path.isfile(path):
        continue
    m = json.load(open(path))
    if m.get("kind") != "app":
        continue
    lines = [f"# {m['name']}", "",
             f"[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template={tid})", "",
             m["description"], "", f"Website: {m['website']}", "", "**What Jetway creates**", ""]
    for d in m.get("databases", []):
        lines.append(f"- {d['engine'].capitalize() if d['engine'] != 'mysql' else 'MySQL'} database `{d['name']}`")
    for s in m["services"]:
        lines.append(f"- Web service `{s['name']}` running `{s['image']}` on the `{s.get('size', 'default')}` size, port {s['port']}, health check `{s['health_path']}`")
    lines += ["", "**After it is created**", "", m["notes"], "",
              "**Updating**", "",
              f"The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.", "",
              "## Run locally", "", "With Docker, the way Jetway runs it (Postgres with TLS, the same variables, the pre-deploy command, then the app):", "",
              "```sh", f"scripts/run-app.py {tid} --keep", "open http://localhost:8800", "```", ""]
    open(os.path.join(tid, "README.md"), "w").write("\n".join(lines))
    print("wrote", tid)
