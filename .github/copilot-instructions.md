# Copilot instructions

How to contribute is in [CONTRIBUTING.md](../CONTRIBUTING.md). The rules that come up on every
change:

- A content-only change (the data files in the table under the README's "Update the content",
  files in `public/` or `docs/`, or Markdown) is checked with `npm run check:content`. Don't run
  the full test suite for it: CI runs everything on the pull request.
- Any other change, or one that `npm run check:content` sends to the full check:
  `npm run check && npm run build` must pass.
- Add a line to `CHANGELOG.md` under `[Unreleased]`, and update `README.md` when it describes
  what you changed.
- Never push to `main`. Branch and open a pull request, then stop. Don't merge it: merging
  publishes the site, so an approver (see `CONTRIBUTING.md`) approves and merges it once CI is
  green and the Vercel preview looks right.
