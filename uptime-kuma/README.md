# Uptime Kuma

[![Deploy on Jetway](https://docs.jetway.cloud/button.svg)](https://app.jetway.cloud/new/?template=uptime-kuma)

Watches your websites, APIs and servers every minute and alerts you on Telegram, Slack, email or WhatsApp when one goes down. Public status pages included.

Website: https://uptime.kuma.pet

**What Jetway creates**

- MySQL database `db`
- Web service `kuma` running `louislam/uptime-kuma:2.5.13` on the `shared-0.5x-512mb` size, port 3001, health check `/api/entry-page`; it never sleeps, and it starts behind a setup lock until you finish its setup

**After it is created**

Open the app and create your admin account: until you do, the app's address asks for the setup lock's user and password, shown on this screen, so no one else can claim it. Then remove the setup lock in the service's settings. Your monitors and history are kept in the MySQL database, which is backed up. The app never sleeps, so it keeps checking while no one has it open.

**Updating**

The image's version is pinned. To update, read the app's release notes, then change the service's image to the newer version and deploy. Its data stays in the database.

## Run locally

With Docker, the way Jetway runs it (its databases, the same variables, the pre-deploy command, then the app):

```sh
scripts/run-app.py uptime-kuma --keep
open http://localhost:8800
```
