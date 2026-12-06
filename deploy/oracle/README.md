# Oracle Cloud deployment (prod + qa)

Both environments run on one Oracle Cloud **Always Free** VM (Ampere A1 or AMD micro, Ubuntu or Oracle Linux)
with Docker. Each environment has its own PostgreSQL database, API and web container. A shared
[caddy-docker-proxy](https://github.com/lucaslorentz/caddy-docker-proxy) terminates HTTPS with automatic Let's Encrypt
certificates and routes each domain using the `caddy` labels on the web containers. If the server already runs such a
proxy for other apps (attached to the Docker network `web`), `deploy.sh` reuses it; otherwise it starts
`edge/docker-compose.yml`.

```
                  ┌──────────────── Oracle VM ────────────────┐
 https://prod ──▶ │ Caddy :443 ─▶ tasker-prod: web ─▶ api ─▶ db │
 https://qa   ──▶ │            └▶ tasker-qa:   web ─▶ api ─▶ db │
                  └──────────────────────────────────────────┘
```

## One-time setup

1. **Create the VM** (Ubuntu 22.04/24.04 recommended) and note its public IP.
   In *Networking → Virtual cloud network → Security list*, add ingress rules for **TCP 80 and 443** from `0.0.0.0/0`.
2. **Optional DNS:** point two names (for example `tasks.example.com` and `qa.tasks.example.com`) at the IP.
   Without your own domain the scripts use free `sslip.io` names such as `tasker.<ip>.sslip.io`.
3. **Bootstrap the server** (installs Docker, opens the host firewall, adds swap on small shapes, creates
   `/opt/tasker/{prod,qa}.env` with random secrets and schedules nightly backups):

   ```bash
   scp deploy/oracle/bootstrap.sh ubuntu@<ip>:
   ssh ubuntu@<ip> 'sudo bash bootstrap.sh tasks.example.com qa.tasks.example.com'   # or no args for sslip.io
   ```

   The generated admin passwords (user `admin`) are in `/opt/tasker/prod.env` and `qa.env`.
4. **Brevo:** verify a sender address (*Senders, domains & dedicated IPs*) and create either an API key
   (*SMTP & API → API keys*, `xkeysib-…`) or an SMTP key (*SMTP & API → SMTP*, `xsmtpsib-…`; sent through
   `smtp-relay.brevo.com:587`). Put them in `/opt/tasker/prod.env` and `/opt/tasker/qa.env`:

   ```
   BREVO_API_KEY=xkeysib-...          # or xsmtpsib-...
   EMAIL_SENDER_ADDRESS=hello@your-domain.com
   # BREVO_SMTP_LOGIN=...@smtp-brevo.com   # SMTP keys only, if the login is not the sender address
   ```

   On QA also set `EMAIL_OVERRIDE_RECIPIENT=you@example.com` so test emails never reach real people.
5. **GitHub:** create a deploy key pair (`ssh-keygen -t ed25519 -f tasker-deploy -N ''`), append
   `tasker-deploy.pub` to `~/.ssh/authorized_keys` on the server, then add these **repository secrets**
   (or per-environment secrets in the `oracle-prod` / `oracle-qa` environments):

   | Secret | Value |
   | --- | --- |
   | `ORACLE_HOST` | Server IP or hostname |
   | `ORACLE_USER` | SSH user (usually `ubuntu` or `opc`) |
   | `ORACLE_SSH_KEY` | Contents of the private key `tasker-deploy` |
   | `ORACLE_KNOWN_HOSTS` | Strongly recommended: output of `ssh-keyscan <ip>` (pins the host key). Without it the deploy trusts the key on first use and prints a warning |

   Optionally set an `APP_URL` **environment variable** in each GitHub environment (for example
   `https://tasks.example.com`) so the deploy job runs a smoke test.
6. **Deploy:** push to `master` (prod) or create and push a `qa` branch (QA). The *CI/CD* workflow runs all
   tests, uploads the code and runs `deploy.sh` on the server.

## Security settings to apply in GitHub and on the server

These cannot be done in code; the owner does them by hand once.

1. **Environment-scoped secrets.** In *Settings → Environments*, create `oracle-prod` and `oracle-qa` and put
   `ORACLE_HOST`, `ORACLE_USER`, `ORACLE_SSH_KEY` and `ORACLE_KNOWN_HOSTS` (and `APP_URL`) there, not as repository
   secrets, so a QA job can never read the prod key. On `oracle-prod` add **required reviewers** (and limit the
   environment to the `master` branch; limit `oracle-qa` to `qa`).
2. **Branch protection** for `master` and `qa` (*Settings → Branches*): require a pull request and the CI checks
   (backend, frontend, dependency audit), block force pushes and deletions.
3. **Restrict the deploy SSH key** in `~/.ssh/authorized_keys` on the server so it can only run the deploy, for example
   `command="/opt/tasker/ssh-gate.sh",restrict ssh-ed25519 AAAA... tasker-deploy`. The gate script should allow only
   `rsync --server ...` into `/opt/tasker/src/` and `bash /opt/tasker/src/(prod|qa)/deploy/oracle/deploy.sh (prod|qa)`
   (check `$SSH_ORIGINAL_COMMAND`) and refuse everything else.
4. **Enable Dependabot** (*Settings → Code security*): alerts and security updates, plus version updates for
   `pip` (`/backend`), `npm` (`/frontend`), `github-actions` and `docker` if wanted.
5. **Rotate `ADMIN_PASSWORD`** in `/opt/tasker/prod.env` and `qa.env` if the early default `admin123` was ever used
   (also change the admin's password in the app, because the env value only seeds a new admin), then deploy again.
6. **File modes on the server:** `chmod 600 /opt/tasker/*.env` (also `offsite.env`) and `chmod 700 /opt/tasker/backups`;
   check with `ls -l /opt/tasker`. Dumps hold family data, so the folder must not be readable by other users.
7. **Live server proxy:** the live server already has its own shared Caddy. Never start `edge/docker-compose.yml`
   there (it mounts the Docker socket); `deploy.sh` only starts it on a server with nothing on ports 80/443.

## Serving on a shared domain (e.g. https://shimonr.com/tasker/)

Add these lines to the environment's env file and deploy again:

```
PUBLIC_HOST=shimonr.com
BASE_PATH=/tasker
```

`deploy.sh` then also loads `docker-compose.public.yml`: the frontend is built for `/tasker/`, the shared proxy
routes `shimonr.com/tasker/*` to this environment (stripping the prefix, like the other apps on the domain), email
links use `https://shimonr.com/tasker`, and the `APP_DOMAIN` name redirects there. Prod uses `BASE_PATH=/tasker` and QA uses `BASE_PATH=/qa.tasker`. Point the domain's DNS at the server first.

## Day to day

- Promote to QA: `git push origin HEAD:qa`. Release to prod: merge to `master`.
- Logs: `docker logs -f tasker-prod-backend-1` (or `-web-1`, `-db-1`, `proxy-caddy-1`).
- Change configuration: edit `/opt/tasker/<env>.env`, then re-run the workflow or `bash /opt/tasker/src/<env>/deploy/oracle/deploy.sh <env>`.
- Backups: `/opt/tasker/backups/prod-*.sql.gz` (nightly, 14 days). Manual: `bash /opt/tasker/src/prod/deploy/oracle/backup.sh prod`.
- Restore a backup: `gunzip -c <file> | docker exec -i tasker-prod-db-1 psql -U tasker -d tasker`.

## Push notifications

Phone and browser notifications need a VAPID key pair in `/opt/tasker/<env>.env` (prod and qa). Generate it once on any
machine with the backend's dependencies installed (`pip install pywebpush`), then add both lines to both env files:

```python
import base64
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid

v = Vapid()
v.generate_keys()
b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
print("VAPID_PUBLIC_KEY=" + b64(v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)))
print("VAPID_PRIVATE_KEY=" + b64(v.private_key.private_numbers().private_value.to_bytes(32, "big")))
```

Keep the private key secret. Changing it makes every device re-enable notifications. Users open the app and tap
*Turn on notifications*. On iPhone the app must first be added to the Home Screen.

## Later phase: off-site backups (suggestion)

Not in use yet. Copying the nightly dumps to Oracle Object Storage is a suggestion for a later phase.

`offsite-backup.sh` copies the newest nightly dump to a bucket and keeps 14 days there. It runs at 03:30 UTC
once `/opt/tasker/offsite.env` exists (the file holds rclone settings for the `oci` remote; see the script header).
Setup in the Oracle console (home region):

1. *Storage → Buckets → Create bucket* named `family-chores-prod` (Standard tier).
2. *Identity & Security → Users → your user → Customer secret keys → Generate secret key*. Copy the access key and
   secret right away; the secret is shown only once.
3. Your namespace is shown under *Storage → Object Storage → Bucket details* (or *Tenancy details*).

Then on the server, create `/opt/tasker/offsite.env` (chmod 600) with `BACKUP_BUCKET`, `RCLONE_CONFIG_OCI_ENDPOINT`
(`https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`), `RCLONE_CONFIG_OCI_ACCESS_KEY_ID` and
`RCLONE_CONFIG_OCI_SECRET_ACCESS_KEY`, and run `bash /opt/tasker/src/prod/deploy/oracle/offsite-backup.sh prod` once.

