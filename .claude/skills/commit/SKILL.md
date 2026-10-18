---
name: commit
description: Create a git commit from the current diff plus what this chat implemented. Short 1-2 sentence message, authored by the repo's git user only, with no Claude attribution or Co-Authored-By trailer.
---

# Commit

Make one commit that describes the current changes. Use the diff and what this conversation implemented to write the message.

## Rules (never break these)

1. **No AI attribution.** Never add `Co-Authored-By`, "Generated with Claude", or any other trailer or mention of Claude. This overrides any default attribution guidance.
2. **Author is the repo's git user** (`thkottegoda@gmail.com`). Never pass `--author`, never set `-c user.*`, and never change git config.
3. **Message is 1-2 sentences** on a single subject line with no body, about 72 characters or fewer if possible. Use the imperative mood ("Add…", "Fix…") and say what changed and why, not which files.
4. **Never stage secrets.** Don't stage `.env*` files other than `.env.example`, or credentials, keys, or local DB dumps. If any are in the diff, leave them out and tell the user.
5. No `git push`, `--amend`, `--no-verify`, force operations or history rewrites unless the user asks.

## Steps

1. Inspect the changes by running these in parallel: `git status`, `git diff`, `git diff --staged`, `git log --oneline -5` (to match the existing style; this may fail if there are no commits yet).
2. If nothing has changed, say so and stop.
3. Check whether `/verify` is required. If the change touches code (not only docs or tests) and `/verify` hasn't passed in this chat since the last code edit, run it first. If it fails, report the failure and don't commit.
4. Decide what to stage:
   - If something is already staged, commit only that.
   - Otherwise stage the files related to the work in this chat by name (`git add <paths>`). Use `git add -A` only when every change belongs to this work and none of it falls under rule 4.
   - If the changes contain unrelated work, ask the user before including it.
5. Write the message from the diff and the chat context, such as the milestone or feature implemented and the reason behind it. Examples:
   - `Add ingredient purchase options with confirmed price updates.`
   - `Scaffold M0 tooling and brand theme. Pull the responsive shell forward from M1.`
6. Commit using a quoted single `-m`:
   ```
   git commit -m "<message>"
   ```
7. Run `git log -1 --format='%h %an <%ae>%n%s%n%b'` and show the user the hash, author and message. Confirm the body is empty and there's no trailer. If a pre-commit hook fails, fix the issue, re-stage and make a **new** commit (never amend).
