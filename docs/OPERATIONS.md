# HARU Admin: Operations

How to run, back up and restore HARU Admin, and what to check before and after release. The
production server setup (OVH VPS, Docker, Caddy, nightly off-site backups) is in
`docs/DEPLOYMENT.md`; on the server, run the backup scripts as `bash scripts/backup.sh` /
`bash scripts/restore.sh` (no Node there), with `HARU_COMPOSE_FILE` set in `.env`.

## 1. What holds business data

| Data | Where | Backed up by |
|---|---|---|
| Everything in the app (ingredients, stock ledger, recipes, sessions, costs, admins) | PostgreSQL database in `DATABASE_URL` | `pnpm backup` (`pg_dump`) |
| Cookie type images | `IMAGE_STORAGE_DIR` (default `storage/cookie-images`), outside `public/` | `pnpm backup` (`images.tar.gz`) |
| Secrets (`BETTER_AUTH_SECRET`, database password) | `.env` on the server | **Not** in backups. Keep a copy in a password manager. |

Losing `BETTER_AUTH_SECRET` only signs everyone out; set a new one and sign in again.

## 2. Configuration

Copy `.env.example` to `.env` and set:

- `DATABASE_URL`: the PostgreSQL 16 database.
- `BETTER_AUTH_SECRET`: at least 32 random characters (`openssl rand -base64 32`).
- `BETTER_AUTH_URL`: the address admins open. Must be `https://…` anywhere except localhost.
- `IMAGE_STORAGE_DIR` (optional): where cookie type images are kept.

Then `pnpm health` checks the settings, the database and pending migrations
(`pnpm health https://your-address` also checks the running app).

## 3. Release checklist

1. `pnpm install --frozen-lockfile`
2. `pnpm verify` (format, lint, types, unit + integration tests, production build).
3. `pnpm test:e2e` and `pnpm test:e2e:web` (4 screen widths, accessibility and overflow checks).
4. `pnpm audit --prod` shows no high or critical issues (dev-only advisories are listed in ARCH §11).
5. **Take a backup** (§4) of the current data before migrating.
6. `pnpm db:deploy` (never `migrate dev` or `migrate reset` on real data).
7. `pnpm build`, then `pnpm --filter @haru/admin start` (and `pnpm web:start`) behind HTTPS. `pnpm start` listens on 127.0.0.1 only: put a reverse
   proxy (with TLS) in front, and add `Strict-Transport-Security` there.
8. `pnpm admin:create` for the first admin (sign-up is disabled).
9. `pnpm health https://your-address`, then sign in and open the dashboard.

## 4. Backups

```
pnpm backup                 # writes backups/haru-<UTC time>/
pnpm backup /some/folder    # or into another folder
```

Each backup folder holds `database.dump` (`pg_dump` custom format), `images.tar.gz` and
`SHA256SUMS`. Files are created readable by the current user only. The script uses the
PostgreSQL 16 client tools if installed, otherwise the local Docker Compose `db` container
(local databases only). Passwords are passed through environment variables, never on the
command line.

**Schedule backups once hosting is chosen** (plan §11: required before production):

- at least daily, and before every release or migration;
- copy each backup off the machine (another disk or cloud storage), encrypted;
- keep at least 7 daily and 4 weekly backups;
- test a restore (§5) at least once a month and after any change to the scripts.

Example cron line (daily at 02:30, Colombo time on the server):

```
30 2 * * * cd /path/to/haru && pnpm backup >> backups/backup.log 2>&1
```

## 5. Restore

Stop the app first, then:

```
pnpm restore backups/haru-20261019T013000Z
```

- The target is `RESTORE_DATABASE_URL` if set, otherwise `DATABASE_URL`. Images go to
  `RESTORE_IMAGE_DIR` if set, otherwise `IMAGE_STORAGE_DIR`.
- It checks the checksums, shows the target and asks you to type the database name (`--yes`
  skips the question, for scripts).
- The database restore runs in one transaction: if it fails, the database is left as it was.
- Existing images are moved aside to `<folder>.before-restore-<time>`, not deleted.
- Restore into an empty database, or the database the backup came from.

After a restore: `pnpm db:deploy` (if the backup is older than the code),
`pnpm health`, start the app, sign in and check the dashboard's stock value and recent sessions.

**Practice restore** (recommended monthly), without touching real data:

```
createdb haru_restore_check
RESTORE_DATABASE_URL="postgresql://…/haru_restore_check" RESTORE_IMAGE_DIR=/tmp/haru-images \
  pnpm restore backups/haru-<time> --yes
```

The automated round trip (`tests/integration/operations/backup-restore.test.ts`, part of
`pnpm test:integration`) does the same against the test database and checks that every row,
the stock ledger (stock and average cost replay from the movements) and the database guards
survive.

## 6. Manual checks before release

Automated tests cover keyboard navigation, 320 px reflow, 200 % zoom, axe (WCAG 2.2 AA) and the
four screen widths. These need a person:

- **Screen reader (VoiceOver)**: on a Mac (⌘F5) or iPhone, sign in, add a purchase, run the
  calculator and confirm a baking session. Check that headings, form labels, errors and the
  confirmation summary are read out, and that status messages ("Saved…") are announced.
- **Real phone**: the same journey on the owner's phone, in portrait.

## 7. Routine care

- `pnpm audit` monthly; update pinned versions deliberately (ARCH §11) and run the release
  checklist after.
- Sign-in attempts are rate limited (5 per minute per address, 10 per 15 minutes per account).
  An admin who is locked out waits 15 minutes; a forgotten password is reset with
  `pnpm admin:create --reset`.
- Cookie type images are cached privately by the browser. On a shared computer, sign out and
  clear the browser's data.
- Logs never contain passwords, tokens or cookies. Don't add logging that would.

## 8. Production status: open gaps and accepted limits

Assessment of 2026-10-19, after go-live. The app, its tests, the deployment and the nightly
backups are done and verified. What is **not** yet in place, most important first. Closing
gaps 1–4 was proposed to the owner and is not approved yet. Before the public site takes real
orders or payments, these gaps matter more: settle them with the owner first.

### Open gaps (to fix)

1. **No alerts.** Nobody is told if the site goes down or a nightly backup fails. Fix: a free
   uptime monitor on `https://admin.harucookies.com/login` that emails the owner, and a
   check-in ping (e.g. healthchecks.io) at the end of `scripts/offsite-backup.sh`, which emails
   when a night's ping doesn't arrive.
2. **SSH accepts password logins.** Anyone on the internet can try to guess the `ubuntu`
   password. Fix: key-only SSH (`PasswordAuthentication no`) once the owner's key login is
   confirmed working, plus `fail2ban`. Do it with a second session open so a mistake can't lock
   the owner out.
3. **Container logs aren't size-limited.** Docker keeps every log line by default; over months
   this can fill the disk. Fix: log rotation (`max-size`, `max-file`) in
   `docker-compose.prod.yml`.
4. **Docker images aren't updated on a schedule.** Ubuntu installs its own security updates
   automatically, but the Node and PostgreSQL 16 images only change when rebuilt. Fix: a
   monthly routine (`docker compose pull`, `bash scripts/deploy.sh`) and a reboot when Ubuntu
   says a new kernel is pending (`/var/run/reboot-required`).

### Accepted limits (fine for v1, revisit as the business grows)

- **One server.** If the VPS is lost, recovery is a new server set up from
  `docs/DEPLOYMENT.md` plus a restore from R2: about 1–2 hours, losing at most the day since
  the last nightly backup.
- **Shared server.** HARU runs next to `lecturenoteai.space`. Docker separates them, but a
  compromise of that app or of the server reaches HARU too. A separate small VPS removes this.
- **No staging site.** Updates go straight to the live site. `scripts/deploy.sh` takes a backup
  first, so a bad update can be undone with a restore (§5).
- **Backups are encrypted at rest by Cloudflare, not by us.** The R2 bucket is private and the
  token can reach only that bucket. Client-side encryption (rclone `crypt`) would protect them
  even from a leaked token.
- **Admins are root-equivalent on the server.** The `ubuntu` user is in the `docker` group,
  which is effectively root. Only the owner signs in to the server.
- **Images are cached privately in the browser.** On a shared computer, sign out and clear the
  browser's data (§7).
- **Small known app items** (no data risk):
  - focus after confirming or reversing a session;
  - no length limit on the reversal reason box;
  - item estimates and the session estimate may differ by up to Rs. 0.0001;
  - the ledger sorts by the time its transaction started;
  - a database guard allows the "corrected by" link on any confirmed session (the app never
    does this);
  - an open owner decision: whether "Recent baking sessions" hides drafts and cancelled ones.
- **Dev-only advisory.** `braces@3.0.3` (high, DoS) is in the linting and shadcn tools, not
  in the running app; no fixed version exists yet (ARCH §11).

### Owner to-dos

- Save the secrets from `~/HARU/.env` (and the R2 token) in a password manager.
- Add `import /etc/caddy/haru.caddy` at the end of the lecture repo's `deploy/Caddyfile`.
- Do the VoiceOver check in §6.
