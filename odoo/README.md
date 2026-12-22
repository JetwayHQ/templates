# Odoo

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=odoo)

Business apps in one place: invoicing, accounting, inventory, sales, CRM, purchases, point of sale and HR. The free Community edition.

Website: https://www.odoo.com

**What Jetway creates**

- Postgres database `db`
- Web service `odoo` running `odoo:19.0-20261215` on the `shared-1x-1gb` size, port 8069, health check `/web/health`

**What you are asked**

- Admin email: You sign in to Odoo with it.

**After it is created**

Sign in with the admin email you gave and the password in the service's variables, ODOO_ADMIN_PASSWORD, then change it under your profile and delete that variable. Install the apps you need from the Apps menu. Everything, uploaded files included, is kept in the Postgres database, which is backed up. Odoo Enterprise apps and Odoo's own hosting are not part of the Community edition.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py odoo --keep
open http://localhost:8800
```
