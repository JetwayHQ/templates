#!/usr/bin/env python3
"""Runs an app template locally the way Jetway runs it, and checks that it comes up.

    scripts/run-app.py metabase            # start it, wait for it to answer, then remove it
    scripts/run-app.py metabase --keep     # leave it running: http://localhost:8800

What it does, as Jetway does:
  - a Postgres 17 with TLS on for each postgres database of the template (Jetway's need no client certificate),
    and a MySQL 8.4 (Percona Server, as Jetway runs) for each mysql one;
  - the answers to the template's inputs: --set NAME=value, else a stand-in for a required one, else its default;
  - the variables a service is given: PORT, DATABASE_URL, PGHOST, PGPORT, PGUSER, PGPASSWORD and
    PGDATABASE, JETWAY_PUBLIC_URL, then the template's variables in name order, with $(NAME) replaced by
    the value of a variable above it (as Kubernetes does), and the generated secrets;
  - the pre-deploy command in a container of its own, then the service, both with /bin/sh -c;
  - the memory and CPU of the service's size.
Only app templates (an image per service) and Postgres and MySQL databases are run. Needs Docker.
"""
import json, os, re, secrets, socket, subprocess, sys, time, urllib.request

HOST_PORT = 8800
SIZES = {"shared-0.5x-256mb": (0.5, "256m"), "shared-0.5x-512mb": (0.5, "512m"), "shared-1x-1gb": (1, "1g"),
         "shared-1x-2gb": (1, "2g"), "shared-2x-2gb": (2, "2g"), "shared-2x-4gb": (2, "4g")}


def sh(*args, check=True, capture=False):
    r = subprocess.run(args, check=False, text=True, capture_output=capture)
    if check and r.returncode != 0:
        sys.exit(f"failed ({r.returncode}): {' '.join(args)}\n{(r.stderr or '') if capture else ''}")
    return r


def expand(value, env):
    """Kubernetes' $(NAME): the value of NAME if it is set above, else left as it is; $$ is $."""
    def one(m):
        if m.group(0) == "$$":
            return "$"
        return env.get(m.group(1), m.group(0))
    return re.sub(r"\$\$|\$\(([A-Za-z_][A-Za-z0-9_]*)\)", one, value)


def bcrypt_hash(password):
    """bcrypt, as Jetway makes it ($2a$); htpasswd writes the same hash as $2y$."""
    out = sh("htpasswd", "-nbBC", "10", "", password, capture=True).stdout.strip()
    return "$2a$" + out.split("$2y$", 1)[1]


def secret(spec):
    raw = secrets.token_bytes(spec["bytes"])
    import base64
    v = raw.hex() if spec["generate"] == "hex" else base64.b64encode(raw).decode()
    return spec.get("prefix", "") + v


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    tid, keep = sys.argv[1], "--keep" in sys.argv
    given = dict(a.split("=", 1) for a in sys.argv[2:] if "=" in a and not a.startswith("--"))
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    with open(os.path.join(tid, "jetway.json")) as f:
        m = json.load(f)
    if m.get("kind") != "app":
        sys.exit(f"{tid} is not an app; run a starter with its docker compose")
    net = f"jt-{tid}"
    made = []

    def cleanup():
        for c in reversed(made):
            sh("docker", "rm", "-f", c, check=False, capture=True)
        sh("docker", "network", "rm", net, check=False, capture=True)

    cleanup_names = [f"jt-{tid}-{d['name']}" for d in m.get("databases", [])] + [f"jt-{tid}-{s['name']}" for s in m["services"]]
    for c in cleanup_names:
        sh("docker", "rm", "-f", c, check=False, capture=True)
    sh("docker", "network", "rm", net, check=False, capture=True)
    sh("docker", "network", "create", net, capture=True)
    try:
        dbs = {}
        for d in m.get("databases", []):
            name, pw = f"jt-{tid}-{d['name']}", secrets.token_hex(16)
            if d["engine"] == "mysql":
                made.append(name)
                sh("docker", "run", "-d", "--name", name, "--network", net, "-e", f"MYSQL_ROOT_PASSWORD={secrets.token_hex(16)}",
                   "-e", "MYSQL_DATABASE=app", "-e", "MYSQL_USER=app", "-e", f"MYSQL_PASSWORD={pw}",
                   "docker.io/percona/percona-server:8.4.11-11.1", capture=True)
                dbs[d["name"]] = {"engine": "mysql", "host": name, "port": "3306", "user": "app", "password": pw, "dbname": "app",
                                  "uri": f"mysql://app:{pw}@{name}:3306/app"}
                continue
            if d["engine"] != "postgres":
                sys.exit(f"database {d['name']}: only postgres and mysql are run here")
            made.append(name)
            # TLS with the image's snake-oil certificate, as CloudNativePG serves TLS with its own.
            sh("docker", "run", "-d", "--name", name, "--network", net, "-e", "POSTGRES_USER=app", "-e", f"POSTGRES_PASSWORD={pw}",
               "-e", "POSTGRES_DB=app", "postgres:17", "-c", "ssl=on",
               "-c", "ssl_cert_file=/etc/ssl/certs/ssl-cert-snakeoil.pem", "-c", "ssl_key_file=/etc/ssl/private/ssl-cert-snakeoil.key",
               capture=True)
            dbs[d["name"]] = {"engine": "postgres", "host": name, "port": "5432", "user": "app", "password": pw, "dbname": "app",
                              "uri": f"postgresql://app:{pw}@{name}:5432/app"}
        for name, d in dbs.items():
            ready = (["pg_isready", "-U", "app", "-d", "app", "-h", "127.0.0.1"] if d["engine"] == "postgres"
                     else ["mysql", "-uapp", f"-p{d['password']}", "-h127.0.0.1", "-e", "select 1", "app"])
            for _ in range(120):
                if sh("docker", "exec", f"jt-{tid}-{name}", *ready, check=False, capture=True).returncode == 0:
                    break
                time.sleep(1)
            else:
                sys.exit(f"database {name} did not start")

        answers = {}
        for q in m.get("inputs", []):
            v = given.get(q["name"]) or ("admin@example.com" if q.get("type") == "email" else "https://example.com" if q.get("type") == "url" else "Example") \
                if q.get("required") else given.get(q["name"], q.get("default", ""))
            if v:
                answers[q["name"]] = (v, q)
        made_secrets = {}
        failed = False
        for s in m["services"]:
            env = {}
            if s["kind"] == "web":
                env["PORT"] = str(s["port"])
            if s.get("database"):
                d = dbs[s["database"]]
                env["DATABASE_URL"] = d["uri"]
                env.update({"PGHOST": d["host"], "PGPORT": d["port"], "PGUSER": d["user"], "PGPASSWORD": d["password"], "PGDATABASE": d["dbname"]})
            for a in s.get("attach", []):
                d = dbs[a]
                if d["engine"] == "mysql":
                    env["MYSQL_URL"] = d["uri"]
                    env.update({"MYSQL_HOST": d["host"], "MYSQL_PORT": d["port"], "MYSQL_USER": d["user"], "MYSQL_PASSWORD": d["password"], "MYSQL_DATABASE": d["dbname"]})
            if s["kind"] == "web":
                env["JETWAY_PUBLIC_URL"] = f"http://localhost:{HOST_PORT}"
            # Secrets come from the service's Secret (envFrom), so a variable can be made from them too.
            own = {}
            specs = s.get("secrets", {})
            for k in sorted(specs, key=lambda k: specs[k]["generate"] == "bcrypt"):
                spec = specs[k]
                if k not in made_secrets:
                    made_secrets[k] = bcrypt_hash(made_secrets[spec["of"]]) if spec["generate"] == "bcrypt" else secret(spec)
                own[k] = made_secrets[k]
            visible = {k: v for k, v in own.items() if s["secrets"][k].get("visible")}
            hidden = {k: v for k, v in own.items() if k not in visible}
            for k, (v, q) in answers.items():
                if not q.get("services") or s["name"] in q["services"]:
                    (hidden if q.get("secret") else visible)[k] = v
            plain = dict(s.get("variables", {}), **visible)
            scope = dict(hidden, **env)
            for k in sorted(plain):
                if k in env:
                    continue  # the platform's wins, as in Jetway
                env[k] = expand(plain[k], scope)
                scope[k] = env[k]
            env.update({k: v for k, v in hidden.items() if k not in env})

            cpus, mem = SIZES.get(s.get("size", ""), (0.5, "512m"))
            base = ["--network", net, f"--cpus={cpus}", f"--memory={mem}"]
            for k, v in env.items():
                base += ["-e", f"{k}={v}"]
            if s.get("pre_deploy_command"):
                print(f"→ {s['name']}: pre-deploy: {s['pre_deploy_command']}")
                r = sh("docker", "run", "--rm", *base, "--entrypoint", "/bin/sh", s["image"], "-c", s["pre_deploy_command"], check=False)
                if r.returncode != 0:
                    print(f"FAIL {tid}/{s['name']}: the pre-deploy command exited {r.returncode}")
                    failed = True
                    continue
            name = f"jt-{tid}-{s['name']}"
            made.append(name)
            args = ["docker", "run", "-d", "--name", name, *base]
            if s["kind"] == "web":
                args += ["-p", f"127.0.0.1:{HOST_PORT}:{s['port']}"]
            if s.get("start_command"):
                args += ["--entrypoint", "/bin/sh", s["image"], "-c", s["start_command"]]
            else:
                args += [s["image"]]
            print(f"→ {s['name']}: starting {s['image']} ({cpus} CPU, {mem})")
            sh(*args, capture=True)
            if s["kind"] != "web":
                continue
            path = s.get("health_path")
            start, ok, last = time.time(), False, ""
            while time.time() - start < 600:
                state = sh("docker", "inspect", "-f", "{{.State.Status}}", name, capture=True).stdout.strip()
                if state != "running":
                    last = f"the container is {state}"
                    break
                try:
                    if path:
                        with urllib.request.urlopen(f"http://127.0.0.1:{HOST_PORT}{path}", timeout=5) as r:
                            ok = r.status == 200
                    else:
                        socket.create_connection(("127.0.0.1", HOST_PORT), timeout=5).close()
                        with urllib.request.urlopen(f"http://127.0.0.1:{HOST_PORT}/", timeout=5) as r:
                            ok = r.status < 500
                except Exception as e:  # not up yet
                    last = str(e)
                if ok:
                    break
                time.sleep(2)
            took = int(time.time() - start)
            if ok:
                print(f"ok   {tid}/{s['name']}: answered {path or '/'} after {took}s")
                shown = {k: v for k, v in own.items() if specs[k].get("visible") or specs[k].get("show_once")}
                if shown:
                    print("     " + ", ".join(f"{k}={v}" for k, v in shown.items()))
                for db, d in dbs.items():
                    q = "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema','mysql','performance_schema','sys')"
                    cmd = (["psql", "-U", "app", "-d", "app", "-tAc", q] if d["engine"] == "postgres"
                           else ["mysql", "-uapp", f"-p{d['password']}", "-h127.0.0.1", "-N", "-e", q, "app"])
                    n = sh("docker", "exec", f"jt-{tid}-{db}", *cmd, check=False, capture=True).stdout.strip()
                    print(f"     database {db}: {n} tables")
            else:
                failed = True
                print(f"FAIL {tid}/{s['name']}: no answer after {took}s ({last})")
                print(sh("docker", "logs", "--tail", "40", name, check=False, capture=True).stdout +
                      sh("docker", "logs", "--tail", "40", name, check=False, capture=True).stderr)
        if keep and not failed:
            print(f"running at http://localhost:{HOST_PORT}; remove with: docker rm -f {' '.join(made)}; docker network rm {net}")
            made.clear()
        sys.exit(1 if failed else 0)
    finally:
        if made:
            cleanup()


if __name__ == "__main__":
    main()
