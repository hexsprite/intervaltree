# Agent Instructions

This project uses **bd** (beads) for issue tracking. Run `bd onboard` to get started.

## Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work atomically
bd close <id>         # Complete work
bd sync               # Sync with git
```

## Testing

```bash
npm test             # Run tests once using Vitest (with --globals --no-watch)
npm run test:watch   # Run tests in watch mode
npm run model-check  # Property-based model check against the array oracle, ~1-3 min
npm run oracle-check # Oracle law tests, ~1 s
npm run test:all     # npm test, then npm run oracle-check, then npm run model-check
```

CI runs `pnpm oracle-check` on every PR to master, and it fails when a law
fails. Do not use `pnpm test:oracles` as that check: it exits 0 when the gap
check completes, so read its report instead.

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

Oracle files match `src/**/*.oracle.test.ts`. Run `pnpm test:oracles` for the
baseline and gap check. Read the baseline result and the report even when the
command exits successfully. Run repository-wide lint after the gap check
cleans up its temporary files.

Work oracle first. Probe the public API and preserve a runnable witness for
each finding. Propose laws with their authority and limits for maintainer
approval. Write a model independent of production, construct a history for
each required state, and calibrate each law with a wrong answer it must reject.

For a defect, show the oracle fail on unchanged production, then pass after
the fix. Preserve the approved laws, histories, and comparisons. Use the
report to add coverage for missed changes and raise decisions about behavior
the laws leave open. Lint and typecheck the oracle and production changes.

Read the matching installed skill in full before starting each kind of work.

- Explore behavior or propose laws with [oracles-explore](node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md).
- Write or edit an oracle or its owned production code with [oracles-design](node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md).
- Review an oracle with [oracles-review](node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md).
- Evaluate review findings with [oracles-evaluate-review](node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md).
- Set up or upgrade the integration with [oracles-setup](node_modules/@tanstack/oracles/skills/oracles-setup/SKILL.md).

Use the gap check for oracle runs. Capture a long run in its own temporary log
and track its process ID. For the first oracle's evidence and remaining gaps,
see [Length-query oracle](docs/design/length-query-oracle.md).

<!-- END @tanstack/oracles -->

## Non-Interactive Shell Commands

**ALWAYS use non-interactive flags** with file operations to avoid hanging on confirmation prompts.

Shell commands like `cp`, `mv`, and `rm` may be aliased to include `-i` (interactive) mode on some systems, causing the agent to hang indefinitely waiting for y/n input.

**Use these forms instead:**
```bash
# Force overwrite without prompting
cp -f source dest           # NOT: cp source dest
mv -f source dest           # NOT: mv source dest
rm -f file                  # NOT: rm file

# For recursive operations
rm -rf directory            # NOT: rm -r directory
cp -rf source dest          # NOT: cp -r source dest
```

**Other commands that may prompt:**
- `scp` - use `-o BatchMode=yes` for non-interactive
- `ssh` - use `-o BatchMode=yes` to fail instead of prompting
- `apt-get` - use `-y` flag
- `brew` - use `HOMEBREW_NO_AUTO_UPDATE=1` env var

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->
