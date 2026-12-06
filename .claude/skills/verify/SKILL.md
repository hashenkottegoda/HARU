---
name: verify
description: Run after implementing a feature, before finishing a step of the plan, and before release. Executes automated formatting, linting, type checking, unit/integration tests, production build, security checks, and relevant end-to-end tests; investigates and fixes failures.
---

# Verify

Prove the current state of the HARU repo (both apps and the shared packages) with real command output. The result of this skill is a truthful report: what passed, what failed, what could not run.

## Ground rules (never break these)

1. **Only report a check as passed if its command ran and exited 0 in this run.** No "should pass", no reusing results from before a code change, no inferring from partial output.
2. **Never weaken tests to get green.** Do not delete, skip (`.skip`, `.todo`, `test.fails`), narrow, or rewrite assertions/expected values; do not lower coverage thresholds, add `eslint-disable`, `@ts-ignore`/`@ts-expect-error`, `any`, or loosen `tsconfig`/ESLint/Playwright config to silence a failure. If a test itself is wrong (contradicts `docs/ARCHITECTURE.md`, `docs/STRUCTURE_AND_STACK.md` or the public site's requirements in `docs/web/`), stop and report it — do not change it on your own.
3. **Fix only failures caused by the current changes.** Pre-existing or unrelated failures are reported, not "fixed" by scope creep. If a fix needs a design decision or contradicts the docs, stop and ask.
4. **No destructive or production actions.** Use only the local dev DB and the `haru_test` DB. Never run `prisma migrate reset` on the dev DB, `db push --force-reset`, `git reset --hard`, `git clean`, `git push`, `rm -rf` outside build/test output dirs, deploy commands, or anything against a non-local host. Never modify `.env` files. Never print secret values.
5. Report every check that **could not run** with the reason (missing script, Docker not running, browsers not installed, network unavailable, etc.) — never silently drop it.

## Step 1 — Discover what this project actually has

Do not assume; read the configuration:

```bash
cat package.json pnpm-workspace.yaml  # scripts, engines, packageManager, workspace and version catalog
ls pnpm-lock.yaml .nvmrc docker-compose.yml eslint.config.* .prettierrc* apps/*/package.json apps/*/playwright.config.* apps/*/vitest.config.* packages/*/package.json 2>/dev/null
git status --short && git diff --stat # what changed (scope for fixes and e2e selection)
```

Map each step below to the real script names (CLAUDE.md lists them: `lint`, `typecheck`, `test`, `test:integration`, `test:e2e`, `test:e2e:web`, `verify`, `db:up`). Root scripts run every workspace package (`pnpm -r`). If a script does not exist, record that step as "not configured" — do not invent an ad-hoc substitute and call it passed. Use `pnpm` (check `packageManager`); run `pnpm install --frozen-lockfile` only if `node_modules` is missing or the lockfile changed.

## Step 2 — Run the checks (in this order, keep going after failures to get the full picture)

| # | Check | Typical command | Notes |
|---|---|---|---|
| 1 | Formatting | `pnpm exec prettier --check .` (or `pnpm format:check`) | Check mode first. Only run `--write` on files changed in this work, then re-check. |
| 2 | Lint | `pnpm lint` | Includes the custom rules (no hex colours in components, no `$queryRawUnsafe`, Prisma import boundaries). |
| 3 | Types | `pnpm typecheck` | `tsc --noEmit`, strict. |
| 4 | Unit tests | `pnpm test` | Every package. Includes golden examples and coverage thresholds on `lib/**`, `*.calc.ts` and `packages/domain`. |
| 5 | Integration tests | `pnpm db:up` (if Postgres not running), then `pnpm test:integration` | Must target the `*_test` database. If Docker is unavailable, report "could not run". |
| 6 | Production build | `pnpm build` | Both apps. Catches Server/Client boundary and env errors. |
| 7 | E2E | `pnpm test:e2e` (admin) and `pnpm test:e2e:web` (public site), all 4 viewport projects | Run for the app whose UI, routing, auth or actions changed, and always before a release. If browsers are missing: `pnpm --filter @haru/web exec playwright install chromium` (local only). Report overflow and axe results. |
| 8 | Dependency audit | `pnpm audit --prod` then `pnpm audit` | Report high/critical with package, path and fix version. Do not run `pnpm audit --fix` or bump majors without asking. |
| 9 | Secrets exposure | see below | |

`pnpm verify` (if present) covers 2–6 in one go; still run the steps individually when something fails so the report is precise.

### Secrets exposure checks

```bash
git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$'          # must be empty
git check-ignore -q .env && echo ".env ignored"                            # .gitignore covers .env*
git grep -nIE '(BEGIN [A-Z ]*PRIVATE KEY|postgres(ql)?://[^ :]+:[^@ ]+@|sk_(live|test)_|AKIA[0-9A-Z]{16}|BETTER_AUTH_SECRET\s*=\s*\S+)' -- . ':!*.example' ':!pnpm-lock.yaml'
git grep -nE 'NEXT_PUBLIC_[A-Z_]*(SECRET|TOKEN|KEY|PASSWORD|DATABASE)' -- apps packages
git grep -nE '\$(queryRaw|executeRaw)Unsafe' -- apps packages scripts
git grep -nE 'console\.(log|info|error)\(.*(password|token|cookie|req\.body|formData)' -- apps packages
```

Also confirm server modules (`apps/*/src/features/*/queries.ts`, `service.ts`, `apps/*/src/lib/db.ts`, `apps/*/src/lib/env.ts`, `apps/admin/src/lib/auth/**`) start with `import "server-only"`. When a match is found, report file:line and the key name only — never echo the value. For a deeper review of auth/authorization changes, recommend running the `security-reviewer` agent.

## Step 3 — Investigate and fix

For each failure:
1. Read the full error output; reproduce with the narrowest command (single test file / `-t "<name>"` / single Playwright spec and project).
2. Find the root cause in the code changed by this work (`git diff`). Check it against `docs/ARCHITECTURE.md` §0 and §4 (admin) or the public site's requirements — the test may be right and the code wrong.
3. Fix the production code (or a genuinely wrong *new* test written in this same change, explaining why). Respect file ownership in CLAUDE.md if running as a subagent.
4. Re-run the narrow command, then **re-run every check from Step 2 that the fix could affect** (at minimum lint, typecheck, unit; plus integration/build/e2e if touched). The final report must reflect results from after the last code change.

Stop after three unsuccessful fix attempts on the same failure and report it with your findings instead of thrashing.

## Step 4 — Report

```
## Verification report — <date>, <git short sha or "uncommitted">
| Check | Command | Result |
|---|---|---|
| Formatting | pnpm exec prettier --check . | ✅ passed / ❌ failed / ⚠️ could not run (reason) / — not configured |
| ...
### Failures (verbatim excerpts, file:line, cause, status: fixed / open)
### Fixes made (files, one line each)
### Could not run (check, reason, how to enable)
### Security notes (audit findings by severity, secrets scan results)
```

End with a one-line verdict: "All configured checks passed" **only** if every configured check ran and passed after the last change; otherwise "Not verified: <n> failing, <m> not run".
