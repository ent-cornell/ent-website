# Contributing

Thanks for helping keep the ENT website up to date. Most changes are content updates
(members, events, ventures); the [README](README.md#-update-the-content) says which file to
edit for each.

## Roles

This repo belongs to the chapter, not to whoever maintains it. Roles follow the position, so
they pass on when the position does.

| Role            | Who                                                                                                                                   | Can do                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Owner           | The chapter, through the `ent-cornell` GitHub organization. Its owners are the VP of Tech and `entcornell`, the chapter's own account | Give and remove access, change the settings, hand the repo over      |
| Maintainer      | VP of Tech: `@wagnersebastiandc`                                                                                                      | Look after the code, the rules and the priorities                    |
| Approvers       | `@wagnersebastiandc` (VP of Tech), `@Umang3211` (Director of Tech) and each exec member once they're [added](#adding-an-approver)     | Approve and merge anyone else's change                               |
| Content editors | Everyone else with write access                                                                                                       | Propose content updates, and code changes too, through pull requests |

### Who approves

**Any approver can approve anyone else's change**, whether it's content, code or these rules.
Approvers are the people listed by username in [`.github/CODEOWNERS`](.github/CODEOWNERS): the
VP of Tech, the Director of Tech and each exec member once they're added.

- Open a pull request, get CI green and wait for one approver's approval. They merge it.
- GitHub doesn't let anyone approve their own pull request, so an approver's own change needs
  another approver. The VP of Tech can still merge their own with green CI, through the admin
  bypass below.
- Reviews from anyone else are welcome, but they don't count as the approval.
- An AI tool's review doesn't count either, and no AI tool approves or merges on its own.
- GitHub asks every approver except the author for a review, and the protection on `main` (below)
  blocks the merge until one of them approves.

### Adding an approver

When someone on the exec board gets a GitHub account:

1. An organization owner invites them to `ent-cornell` and gives them write access to this repo
   and [ent-portal](https://github.com/ent-cornell/ent-portal). GitHub only counts an approval
   from someone with write access, so they have to accept the invitation first.
2. Add `@` and their username to the last line of `.github/CODEOWNERS` in both repos, with a pull
   request that an approver approves. Before merging, open that file on the branch on GitHub: it
   shows an error when a name is wrong or has no write access.

### Protecting `main`

An organization owner sets this in Settings → Rules → Rulesets, for the default branch: require
a pull request with one approval and review from Code Owners, dismiss approvals when new commits
are pushed, require the `verify` check, allow squash merges only, and block
force pushes and deletions. The repository admin role can bypass it for pull requests only, so
the VP of Tech can merge their own.

### When people change

At the start of each semester, and whenever a position changes hands, the VP of Tech:

1. Removes the access of anyone who left or no longer needs it.
2. Updates the names in this file and in `.github/CODEOWNERS`, and the organization's owners.
   It always has two: the VP of Tech and `entcornell`.
3. Hands over the club's accounts, the portal's included
   ([Keeping it running](https://github.com/ent-cornell/ent-portal/blob/main/server/README.md#keeping-it-running)).

A VP of Tech names the next one and does this with them before leaving. The chapter's
exec board keeps the `entcornell` login and its recovery codes.

### Which rule wins

1. This file, for everyone.
2. [`CLAUDE.md`](CLAUDE.md) and
   [`.github/copilot-instructions.md`](.github/copilot-instructions.md), for AI tools. They
   follow this file and can't loosen it.
3. Anyone's personal settings or standards, only where the repo says nothing.

## Setup

```sh
nvm use                 # Node version from .nvmrc
npm ci
git config commit.template .gitmessage
npm run hooks:install   # commit guard: blocks .env files, build output, AI attribution
npm run dev             # http://localhost:3000
```

## Workflow

1. Branch from `main`: `git switch -c <type>/<short-kebab-desc>`
   (e.g. `feat/fall-2026-members`).
2. Commit with [Conventional Commits](https://www.conventionalcommits.org/):
   `<type>(<scope>): <summary>`, e.g. `feat(brothers): add Nu class members`.
3. Before pushing: `npm run check && npm run build`. For a content-only change (the data
   files in the table under the README's [Update the content](README.md#-update-the-content),
   `public/`, `docs/` or Markdown), `npm run check:content` is enough: it runs only the tests
   for the files you changed, and CI runs everything on the PR. Never weaken a lint or test
   rule to make it pass; fix the code. Never bypass the commit guard with `--no-verify`.
4. `git push -u origin HEAD` and open a pull request. Fill in the PR template, pasting the
   real check output under **Proof**.
5. CI must be green. Open the **Vercel preview** linked on the PR and check the pages you
   changed.
6. Wait for one approver's approval ([Who approves](#who-approves)). They merge it with
   **squash**.

## `main` is production

- Every merge to `main` deploys to [www.entcornell.com](https://www.entcornell.com). A merge
  is a release; a draft PR is never merged.
- To undo a bad merge, open a new PR that fixes or reverts it. Don't use GitHub's Revert
  button (bringing the work back later needs a revert of the revert).

## Standards

- English everywhere in the repo.
- Compress images before adding them (see [README, Images](README.md#-images)).
- Update the README and CHANGELOG (`[Unreleased]`) in the same PR as the change. A test
  fails if the README misses a route, content file or npm script. After a visual change,
  run `npm run readme:assets` to refresh the README's banner and screenshots.
- Bug fixes include a test that would have caught the bug.
