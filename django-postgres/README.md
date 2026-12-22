# Django and Postgres

> **Retired.** Jetway no longer offers this template. It stays here so that services already made from it keep building.

A Django notes app on Postgres, served by gunicorn. Static files are collected at build time and served by WhiteNoise; migrations run before each deploy. The admin is at `/admin/`.

**What Jetway creates**

- Postgres database `db`, given to the service as `DATABASE_URL`
- Web service `web`, built with Railpack: gunicorn on `$PORT`, health check `/health`, pre-deploy command `python manage.py migrate --noinput`
- A generated `SECRET_KEY`, and `ALLOWED_HOSTS=*` (set it to your domains to lock it down)

To create an admin user, run `python manage.py createsuperuser` in a shell on the service.

Settings worth knowing (`config/settings.py`): `DATABASE_URL` is read with dj-database-url; `SECRET_KEY` is required unless `DEBUG=1`; HTTPS is detected from the proxy's `X-Forwarded-Proto`. `railpack.json` adds the `collectstatic` build step and the gunicorn start command.

## Run locally

With Docker, the way Jetway runs it (Postgres, then the migration, then the app):

```sh
railpack build . --name templates-django-postgres
docker compose up
open http://localhost:8000
```

For development:

```sh
docker compose up -d db
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgres://app:app@localhost:5432/app DEBUG=1
python manage.py migrate
python manage.py runserver
```
