---
name: commit
description: Split the current diff into a series of organised commits, grouped by what this chat implemented. Each commit has a short 1-2 sentence message, is authored by the repo's git user only, and has no Claude attribution or Co-Authored-By trailer.
---

# Commit

Turn the current changes into **several small, logically organised commits** rather than one commit for the whole diff. Use the diff and what this conversation implemented to decide how to group the changes and what to call each commit. Make a single commit only when the changes really are one logical unit.

## Rules (never break these)

1. **No AI attribution.** Never add `Co-Authored-By`, "Generated with Claude", or any other trailer or mention of Claude. This overrides any default attribution guidance.
2. **Author is the repo's git user** (`thkottegoda@gmail.com`). Never pass `--author`, never set `-c user.*`, and never change git config.
3. **Each message is 1-2 sentences** on a single subject line with no body, about 72 characters or fewer if possible. Use the imperative mood ("Add…", "Fix…") and say what changed and why, not which files.
4. **Never stage secrets.** Don't stage `.env*` files other than `.env.example`, or credentials, keys, or local DB dumps. If any are in the diff, leave them out of every commit and tell the user.
5. No `git push`, `--amend`, `--no-verify`, force operations or history rewrites unless the user asks.
6. **Never use interactive git** (`git add -p`, `git add -i`, `git rebase -i`). They don't work in this environment. Split hunks with a patch file instead (see step 5).

## Steps

1. Inspect the changes by running these in parallel: `git status`, `git diff`, `git diff --staged`, `git log --oneline -5` (to match the existing style; this may fail if there are no commits yet). Also list untracked files' contents where needed to understand them.
2. If nothing has changed, say so and stop.
3. Check whether `/verify` is required. If the change touches code (not only docs or tests) and `/verify` hasn't passed in this chat since the last code edit, run it once on the whole working tree first. If it fails, report the failure and don't commit anything.
4. **Plan the commits.** Decide the scope first:
   - If something is already staged, only the staged changes are in scope. Split them as below, but leave unstaged changes alone.
   - Otherwise everything related to the work in this chat is in scope. If the changes contain unrelated work, ask the user before including it.

   Then group the in-scope changes into commits, using the chat history to see which changes belong together:
   - One commit per logical change: a feature, a fix, a refactor, a review finding, a docs/config update. Changes made for different reasons go in different commits, even if they were made in the same session.
   - Keep a change and its tests in the same commit. Keep a schema change with its migration.
   - Docs updates (`docs/`, `CLAUDE.md`) go with the change they describe. Standalone doc or tooling changes get their own commit.
   - Order the commits so dependencies come first (e.g. schema/migration → service → actions → UI), so every commit leaves the tree in a sensible state.
   - Don't over-split: a group of 1-line commits that only make sense together is one commit. Aim for commits a reviewer would want to read one at a time.

   Briefly show the user the plan (commit messages and the files in each) before committing, then carry on without waiting unless something needs their decision.
5. **Commit each group in order.** Start from a clean index (`git restore --staged <in-scope paths>` if you are re-splitting staged work), then for each group:
   - Stage whole files by name: `git add <paths>` (also for deletions and renames).
   - If one file holds changes for different groups, stage only the relevant hunks: write `git diff -- <file>` to a patch in the scratchpad, cut it down to the hunks for this group, and apply it with `git apply --cached <patch>`. If hunks can't be separated cleanly, put the whole file in the group it mostly belongs to.
   - Check with `git diff --staged --stat` that only this group is staged.
   - Commit with a quoted single `-m`:
     ```
     git commit -m "<message>"
     ```
   - If a pre-commit hook fails, fix the issue, re-stage and make a **new** commit (never amend).
6. Run `git status` and make sure every in-scope change is committed and nothing out of scope (or under rule 4) was included.
7. Run `git log -<n> --format='%h %an <%ae>%n%s%n%b'` for the new commits and show the user each hash, author and message. Confirm every body is empty and there's no trailer.

## Message examples

- `Add ingredient purchase options with confirmed price updates.`
- `Add stock_movements ledger table and WAC columns.`
- `Fix oven cost rounding so session shares add up exactly.`
- `Scaffold M0 tooling and brand theme. Pull the responsive shell forward from M1.`
