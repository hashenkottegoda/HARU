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
3. `pnpm test:e2e` (4 screen widths, accessibility and overflow checks).
4. `pnpm audit --prod` shows no high or critical issues (dev-only advisories are listed in ARCH §11).
5. **Take a backup** (§4) of the current data before migrating.
6. `pnpm exec prisma migrate deploy` (never `migrate dev` or `migrate reset` on real data).
7. `pnpm build && pnpm start` behind HTTPS. `pnpm start` listens on 127.0.0.1 only: put a reverse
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

After a restore: `pnpm exec prisma migrate deploy` (if the backup is older than the code),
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
