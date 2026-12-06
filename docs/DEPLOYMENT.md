# HARU: Deployment (OVH VPS)

Step-by-step setup of HARU Admin at **https://admin.harucookies.com** on the OVH VPS that
already runs `lecturenoteai.space`, plus the public site at **https://harucookies.com**. Every step is a block to copy into the server's
terminal; each ends with a check. Don't skip ahead: if a check fails, stop and ask.

How it fits on the server:

```
Internet ── 80/443 ── Caddy ─┬─ lecturenoteai.space         → 127.0.0.1:8000 (lecture app, unchanged)
                             ├─ harucookies.com             → 127.0.0.1:3001 (public site container, apps/web)
                             ├─ www.harucookies.com         → redirect to harucookies.com
                             └─ admin.harucookies.com       → 127.0.0.1:3000 (admin container, apps/admin)
                                                                └─ PostgreSQL 16 container (no port)
```

- The repo has two apps (`docs/STRUCTURE_AND_STACK.md`): the admin (`apps/admin`, container
  `app`) and the public site (`apps/web`, container `site`, a Next.js server like the admin;
  ARCH D-61, D-62). Both use the same database. `scripts/deploy.sh` rebuilds both on every
  update. Google may index the public site; the admin sends `noindex` on every response. SEO
  setup and upkeep: `docs/SEO.md`.
- DNS (Cloudflare, **DNS only**/grey cloud): A records `@`, `www` and `admin` →
  `51.79.222.104`, plus the Google Search Console `google-site-verification` TXT record on `@`
  (keep it).

- HARU runs in Docker (`docker-compose.prod.yml`): the admin, the public site and their own
  database. Nothing of
  HARU is reachable from the internet except through Caddy.
- Data: the database lives in the Docker volume `haru-prod_haru-prod-pgdata`; cookie images in
  `~/HARU/storage/`. Both are in every backup.
- Secrets live only in `~/HARU/.env` on the server (created in step 5, never shown or committed).

Sign in to the server from your Mac with `ssh ubuntu@51.79.222.104`.

## 1. Back up the lecture app and Caddy first

Nothing below should affect the lecture app, but a backup makes any mistake recoverable.

```bash
sudo tar --exclude='.venv' -czf ~/before-haru-$(date +%F).tar.gz \
  /home/ubuntu/lecture-demo /etc/caddy /var/www/lecture-demo /var/lib/lecture-demo \
  /etc/systemd/system/lecture-demo* 2>/dev/null
sudo chown ubuntu: ~/before-haru-*.tar.gz && ls -lh ~/before-haru-*.tar.gz
```

Then, **on your Mac** (a new terminal window), download it:

```bash
scp ubuntu@51.79.222.104:~/before-haru-*.tar.gz ~/Downloads/
```

Check: the file is in your Downloads folder.

## 2. Add 2 GB of swap

Building the app needs memory; swap stops a build from running the server out of it.

```bash
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi
free -h
```

Check: the `Swap:` line shows `2.0Gi`.

## 3. Install Docker

From Docker's own package repository (the official instructions for Ubuntu):

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker ubuntu
```

Then **sign out and back in** (`exit`, then `ssh ubuntu@51.79.222.104` again) and run:

```bash
docker version --format '{{.Server.Version}}' && docker compose version && id -u
```

Check: a Docker version, a Compose version, and `1000`.

## 4. Download HARU

The GitHub repository is private, so the server gets its own read-only key.

```bash
[ -f ~/.ssh/haru_deploy ] || ssh-keygen -t ed25519 -N "" -C "haru-deploy@vps" -f ~/.ssh/haru_deploy
cat >> ~/.ssh/config <<'CFG'
Host github-haru
  HostName github.com
  User git
  IdentityFile ~/.ssh/haru_deploy
  IdentitiesOnly yes
CFG
chmod 600 ~/.ssh/config
cat ~/.ssh/haru_deploy.pub
```

Copy the line it prints (it starts with `ssh-ed25519`; this is the **public** key, safe to
copy). On GitHub open the HARU repository → **Settings** → **Deploy keys** → **Add deploy
key**: title `OVH VPS`, paste the key, leave **Allow write access unticked**, **Add key**. Then:

```bash
ssh -o StrictHostKeyChecking=accept-new -T github-haru 2>&1 | head -1
git clone github-haru:hashenkottegoda/HARU.git ~/HARU && cd ~/HARU && git log --oneline -1
```

Check: "successfully authenticated" and the latest commit line.

## 5. Create the settings and start HARU

```bash
cd ~/HARU
bash scripts/init-server-env.sh https://admin.harucookies.com
bash scripts/deploy.sh
```

The first build takes several minutes. Check: `✔ HARU Admin is running.`

Then create your admin login (it asks for your name, email and a password of at least 12
characters; the password isn't shown while you type):

```bash
docker compose -f docker-compose.prod.yml exec app pnpm admin:create
docker compose -f docker-compose.prod.yml exec app pnpm -s health http://127.0.0.1:3000
```

Check: `✔ Created the admin…`, and all four health checks `✔`.

Also save the secrets in your password manager: `cat ~/HARU/.env` shows them (only you can
read this file). Don't paste them anywhere else.

## 6. Add HARU to Caddy

HARU gets its own file; the Caddyfile gets one `import` line at the end. Caddy checks the new
configuration before it's used, and a reload keeps the lecture site running.

```bash
cd ~/HARU
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-haru
sudo cp deploy/haru.caddy /etc/caddy/haru.caddy
grep -q '^import /etc/caddy/haru.caddy$' /etc/caddy/Caddyfile \
  || printf '\nimport /etc/caddy/haru.caddy\n' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
```

Check: `Valid configuration`. Then, after a minute (Caddy gets the HTTPS certificate):

```bash
curl -sI https://admin.harucookies.com/login | head -1
curl -sI https://lecturenoteai.space/ | head -1
```

Check: both lines say `HTTP/2 200` (or a redirect for the lecture site, as before).

If validation fails, nothing changed; to undo anyway:
`sudo cp /etc/caddy/Caddyfile.before-haru /etc/caddy/Caddyfile && sudo systemctl reload caddy`.

**Lecture repo:** add the same line, `import /etc/caddy/haru.caddy`, at the end of that
repository's `deploy/Caddyfile`, so installing it again later keeps HARU.

## 7. Daily off-site backups (Cloudflare R2, free up to 10 GB)

In the Cloudflare dashboard: **R2 Object Storage** → **Create bucket** named `haru-backups`
(private, the default). Then **R2** → **Manage API tokens** → **Create API token**: permission
**Object Read & Write**, limited to the bucket `haru-backups`. Keep the page open: it shows an
**Access Key ID**, a **Secret Access Key** and an **endpoint** (`https://<id>.r2.cloudflarestorage.com`).

On the server (the values are typed at prompts, so they don't land in the shell history):

```bash
# The current rclone: Ubuntu 24.04's 1.60 gets "501 Not Implemented" from R2 on its first try.
cd /tmp && curl -fsSLO https://downloads.rclone.org/rclone-current-linux-amd64.deb \
  && sudo apt-get install -y ./rclone-current-linux-amd64.deb && rm rclone-current-linux-amd64.deb
read -rp "Access Key ID: " R2_ID; read -rsp "Secret Access Key: " R2_SECRET; echo
read -rp "Endpoint (https://…r2.cloudflarestorage.com): " R2_ENDPOINT
rclone config create haru-offsite s3 provider=Cloudflare access_key_id="$R2_ID" \
  secret_access_key="$R2_SECRET" endpoint="$R2_ENDPOINT" acl=private no_check_bucket=true >/dev/null
unset R2_ID R2_SECRET R2_ENDPOINT
cd ~/HARU && bash scripts/offsite-backup.sh
```

Check: `✔ Copied haru-… off-site`. Then schedule it every night at 02:00 Sri Lanka time
(20:30 UTC):

```bash
echo '30 20 * * * ubuntu cd /home/ubuntu/HARU && bash scripts/offsite-backup.sh >> backups/backup.log 2>&1' \
  | sudo tee /etc/cron.d/haru-backup >/dev/null
cat /etc/cron.d/haru-backup
```

## 8. Final checks

A restore drill on the server, into a scratch database (your data isn't touched):

```bash
cd ~/HARU
docker compose -f docker-compose.prod.yml exec -T db createdb -U haru haru_restore_check
RESTORE_DATABASE_NAME=haru_restore_check RESTORE_IMAGE_DIR=/tmp/haru-restore-check \
  bash scripts/restore.sh "$(ls -d backups/haru-* | sort | tail -n 1)" --yes
docker compose -f docker-compose.prod.yml exec -T db dropdb -U haru haru_restore_check
rm -rf /tmp/haru-restore-check
```

Check: `✔ Restored …`.

From **your Mac**, in the HARU project folder (checks HTTPS, headers, and that the app and
database ports are closed to the internet):

```bash
bash scripts/smoke.sh https://admin.harucookies.com 51.79.222.104
```

Check: `✔ All checks passed.` Finally, reboot once to prove everything comes back by itself:
`sudo reboot`, wait two minutes, then open https://admin.harucookies.com and sign in on
your phone and your computer.

## Updating HARU later

**Automatically:** every push to `master` runs `.github/workflows/deploy.yml` on GitHub. It
first runs `pnpm verify` (format, lint, types, unit and integration tests against a throwaway
database, and both apps' production builds) and the public site's browser tests; only if that
passes does it sign in to the server and run
`git pull --ff-only && bash scripts/deploy.sh`. A failed check deploys nothing, and a failed
build leaves the running version in place. Watch it under the repository's **Actions** tab;
GitHub emails the repository owner when a run fails. **Run workflow** there redeploys by hand.

How it is locked down:

- The workflow has its own SSH key (GitHub secret `DEPLOY_SSH_KEY`, with the server's host key
  pinned in `DEPLOY_KNOWN_HOSTS`). On the server that key is limited in
  `~/.ssh/authorized_keys` to exactly one command, with no shell, port forwarding or terminal:

  ```
  restrict,command="cd /home/ubuntu/HARU && git pull --ff-only && bash scripts/deploy.sh" ssh-ed25519 AAAA… haru-github-actions
  ```

- To stop automatic deploys, delete that line on the server (or disable the workflow in the
  Actions tab). To replace the key, make a new one, update the secret and the line.

**By hand** (still works, e.g. if GitHub is down):

```bash
cd ~/HARU && git pull --ff-only && bash scripts/deploy.sh
```

`deploy.sh` takes a backup first, rebuilds the app and the public site (`app` and `site`),
applies any database migrations and restarts HARU.
The lecture app isn't touched. If the new Caddy file changed (`deploy/haru.caddy`), repeat the
`cp` and `validate` lines of step 6; the automatic deploy doesn't do this (it has no `sudo`).

## Moving to harucookies.com (2026-10-20)

One-time change from the earlier domain to the layout above (ARCH D-51, D-52). Do the DNS step
first: Caddy can't get a certificate for a name that doesn't point at the server yet. Caddy may
take a few minutes to get the certificates for a newly registered domain; it retries by itself.

1. Cloudflare → `harucookies.com` → DNS: A records `@`, `www` and `admin` → `51.79.222.104`,
   proxy **off** (grey cloud). Check from your Mac until each prints the IP:
   `for h in harucookies.com www.harucookies.com admin.harucookies.com; do dig +short $h; done`.
2. On the server (the automatic deploy has usually pulled the new site files already; running
   it again is harmless):

   ```bash
   cd ~/HARU && git pull --ff-only
   sudo cp /etc/caddy/haru.caddy /etc/caddy/haru.caddy.before-harucookies
   cp .env .env.before-harucookies
   sed -i 's#^BETTER_AUTH_URL=.*#BETTER_AUTH_URL=https://admin.harucookies.com#' .env
   bash scripts/deploy.sh
   sudo cp deploy/haru.caddy /etc/caddy/haru.caddy
   sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
   ```

3. From your Mac: `bash scripts/smoke.sh https://admin.harucookies.com 51.79.222.104`
   (all `✔`), open https://harucookies.com (the public page) and sign in again at
   https://admin.harucookies.com (login cookies belong to one address).
4. The earlier addresses (D-52): delete their DNS records that point at the server.
5. Google: `docs/SEO.md` §5.

To undo: copy `haru.caddy.before-harucookies` back to `/etc/caddy/haru.caddy` and `.env.before-harucookies`
to `.env`, reload Caddy and run `bash scripts/deploy.sh`.

## Public site as a Next.js app (2026-11-03, ARCH D-59)

(History: superseded by "Two apps in one repo" below; the paths here are the old ones.)

The public site moved from the static `site/` folder to the Next.js app in `web/`, built as a
static export and still served by nginx on `127.0.0.1:3001`. Every URL stays the same. The
automatic deploy builds the new `site` image by itself, but the site's CSP in
`deploy/haru.caddy` changed (it now allows the site's own scripts and the page-data fetches,
and Google Fonts is gone), and Caddy is only updated by hand.

This first deploy takes harucookies.com down for a few minutes: `git pull` removes `site/`
while the old `site` container still serves that folder, until `deploy.sh` has built the new
image and started it (404s meanwhile, including the signature card images). Later deploys don't,
because the running container serves its own copy of the files.

Once, on the server, after the deploy has run:

```bash
cd ~/HARU && sudo cp deploy/haru.caddy /etc/caddy/haru.caddy
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
```

Check: `Valid configuration`. Then open https://harucookies.com, tap **Contact Us** and go back:
the reel keeps playing without reloading, and the browser console shows no CSP errors.
Until the new Caddy file is in place, the old CSP blocks the site's scripts, fonts and reel, so
the page loads without them and every link reloads it.

## Two apps in one repo (2026-12-06, ARCH D-61, D-62)

The repo became a pnpm workspace: the admin moved to `apps/admin`, the public site to
`apps/web`, the database schema to `packages/db`. The public site is now a Next.js server in
its own container (it was a static export served by nginx), still on `127.0.0.1:3001`, so
Caddy's address for it is unchanged. Every URL stays the same. The deploy key's command
(`git pull --ff-only && bash scripts/deploy.sh`), the backups, `.env` and `storage/` are
unchanged.

The automatic deploy builds and starts both new images by itself. The first one takes longer
(two Node images instead of one). The public site is down for a few seconds while its container
is swapped.

Once, on the server, after that deploy has run: the public site now sends its own security
headers, so Caddy keeps only HSTS for it.

```bash
cd ~/HARU && sudo cp /etc/caddy/haru.caddy /etc/caddy/haru.caddy.before-two-apps
sudo cp deploy/haru.caddy /etc/caddy/haru.caddy
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
docker compose -f docker-compose.prod.yml ps
docker image prune -f
```

Check: `Valid configuration`; `app`, `site` and `db` are `running` (`healthy`). Then open
https://harucookies.com and https://harucookies.com/cookies/ on your phone, and sign in at
https://admin.harucookies.com. Until Caddy is updated, its old headers replace the app's, which
is harmless today but would block order forms later.

To undo the Caddy step: copy `haru.caddy.before-two-apps` back and reload Caddy.

On your Mac:

| Command | Does |
|---|---|
| `pnpm web:dev` | Public site dev server at http://127.0.0.1:4321 |
| `pnpm web:build` | Production build of the public site (also part of `pnpm verify`) |
| `pnpm web:start` | Serve that build at http://127.0.0.1:4321, as the server does |
| `pnpm test:e2e:web` | Build the site and run its Playwright tests (`apps/web/tests/e2e/`) |

## Automatic email replies (Gmail Apps Script, ARCH D-53)

Customers who write to `orders@harucookies.com` get a short automatic "we've received your
message" reply. Cloudflare keeps forwarding every email to Gmail as before; a free Google
Apps Script in that Gmail account sends the reply from `orders@` to the address in the email's
`From` line (not the `SRS0=…` address Gmail's own auto-replies use), once per conversation.
Nothing on the server, in Cloudflare or in DNS changes. The code is
`deploy/gmail-auto-reply.gs`; its top part explains what it skips.

Before you start: Gmail → Settings → **Accounts and Import** → *Send mail as* must list
`orders@harucookies.com` (it does if your manual replies come from it). Turn off Gmail's
vacation responder and any filter that sends a template, so customers don't get two replies.

1. Signed in to the Gmail account that receives the mail, open https://script.google.com →
   **New project**, name it `HARU auto-reply`. Replace the contents of `Code.gs` with
   `deploy/gmail-auto-reply.gs` and press **Save**.
2. Test first. In the file, put a second email address of your own (not this Gmail account,
   whose mail is never answered) in `TEST_SENDERS`, e.g. `"me.test@gmail.com",`, and keep
   `TEST_MODE = true`. Save.
3. Choose `setup` in the function menu → **Run**. Google asks for permission: **Review
   permissions** → your account → *Google hasn't verified this app* → **Advanced** → **Go to
   HARU auto-reply** → **Allow** (it's your own script). Check: the log says `Set up.
   TEST_MODE=true`, and Gmail has the labels `HARU/auto-replied` and `HARU/auto-skipped`.
4. From the test address, email `orders@harucookies.com`. Within about a minute the test
   address gets the reply from `HARU Cookies <orders@harucookies.com>`, and the email in
   Gmail is labelled `HARU/auto-replied`. Send a second email in the same conversation: no
   second reply. Script editor → **Executions** shows each run and any error.
5. Go live: set `TEST_MODE = false`, save, and run `setup` again (it starts counting from
   now, so earlier emails are never answered).

The reply is the designed HTML email in `replyHtml_()` plus the same text in `REPLY_TEXT` for
apps that show plain text; change both together. The signature is the box sticker's layout as a
small card (logo and "Your Cookie Moment", a rose line, then phone, email, website, Instagram and
Facebook with the sticker's icons). It is made of images (`apps/web/public/brand/email/card-*.png`, drawn by
`apps/admin/scripts/email-signature.ts` when you run `pnpm icons`), because Gmail's dark mode recolours HTML
backgrounds and text but not images, so the card looks the same in light and dark mode. Each
contact row is its own image and link; Facebook becomes a link once `FACEBOOK_URL` is filled in.
To change a contact, edit it in `apps/admin/scripts/email-signature.ts` and in the script's settings, run
`pnpm icons`, deploy the site, raise `CARD_VERSION` and paste the script again.
Save after a change (no
need to run `setup`, except after changing `CHECK_EVERY_MINUTES`). To stop, run `stop`.
Limits: at most one reply per customer address a day and 80 replies a day (Gmail allows 100).

**Where it runs (live since 2026-10-20):** Apps Script project `HARU auto-reply` in
`haruinternational.cookies@gmail.com` (https://script.google.com), `TEST_MODE = false`, checked
every minute. The repo file is the source; the live copy differs only in `TEST_MODE`.

- To change it: edit `deploy/gmail-auto-reply.gs`, then paste the whole file into `Code.gs`, set
  `TEST_MODE = false` and save.
- Is it running? **Triggers** shows one `processInbox`, every minute; **Executions** shows a run
  each minute that logs `New emails to orders@harucookies.com: …`. The trigger's
  *Failure notification* is set to *Notify me immediately*.
- To test again from an address that already got a reply today: **Project Settings → Script
  Properties**, delete `state` (keep `startedAt`), then send a new email.
- The signature card is loaded from `https://harucookies.com/brand/email/` (`card-*.png`, made
  by `pnpm icons`). Deploy the site before pasting a script that uses new images. Gmail caches
  images by URL, so raise `CARD_VERSION` in the script whenever the card images change; otherwise
  Gmail keeps showing its cached copy. The older `email-logo.png`, `email-badge.png` and
  `email/{phone,email,web,instagram,facebook}.png` are no longer generated and are only kept so
  replies already sent keep their images.

## Useful commands

| What | Command (in `~/HARU`) |
|---|---|
| Status | `docker compose -f docker-compose.prod.yml ps` |
| App logs | `docker compose -f docker-compose.prod.yml logs --tail 100 app` |
| Restart the app | `docker compose -f docker-compose.prod.yml restart app` |
| Reset a password | `docker compose -f docker-compose.prod.yml exec app pnpm admin:create --reset` |
| Backup now | `bash scripts/offsite-backup.sh` |
| Restore | see `docs/OPERATIONS.md` §5 (stop the app first: `… stop app`) |

## Removing HARU from the server

Only if you ever want it gone (take a backup first; this deletes the database):

```bash
cd ~/HARU && docker compose -f docker-compose.prod.yml down -v
sudo sed -i '/^import \/etc\/caddy\/haru.caddy$/d' /etc/caddy/Caddyfile
sudo rm /etc/caddy/haru.caddy /etc/cron.d/haru-backup && sudo systemctl reload caddy
```
