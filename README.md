<p align="center">
  <a href="https://www.entcornell.com"><img src="public/logo_new.svg" alt="ENT at Cornell" width="220" /></a>
</p>

<p align="center">
  The website of Epsilon Nu Tau at Cornell, the nation's first entrepreneurship fraternity.
</p>

<p align="center">
  <a href="https://github.com/ent-cornell/ent-website/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ent-cornell/ent-website/actions/workflows/ci.yml/badge.svg?branch=main"></a>
</p>

<table>
  <tr>
    <td width="77%"><img src="docs/readme/home.webp" alt="The home page on a computer" /></td>
    <td width="23%"><img src="docs/readme/home-mobile.webp" alt="The home page on a phone" /></td>
  </tr>
</table>

**[www.entcornell.com](https://www.entcornell.com)** presents the chapter: who we are, our members,
the ventures they started and how to join. It is a static site with no backend or login. The member
portal is a separate app, [ent-portal](https://github.com/ent-cornell/ent-portal).

Built with React 19, React Router 7 and Vite 8, and hosted on Vercel.

## Getting started

You need [Node.js](https://nodejs.org) 24 (`.nvmrc`).

```sh
git clone https://github.com/ent-cornell/ent-website.git
cd ent-website
npm ci
npm run hooks:install   # once: blocks commits with .env files or build output
npm run dev             # http://localhost:3000
```

| Command                 | What it does                                              |
| ----------------------- | --------------------------------------------------------- |
| `npm run dev`           | Development server                                        |
| `npm run build`         | Production build in `dist/`; `npm run preview` serves it  |
| `npm run check`         | Everything CI checks: lint, format, tests and unused code |
| `npm run check:content` | The quick check, for a change to content only             |
| `npm test`              | Tests once; `npm run test:watch` runs them on save        |
| `npm run lint`          | oxlint                                                    |
| `npm run format`        | Formats every file; `npm run format:check` only checks    |
| `npm run deadcode`      | Unused files, exports and dependencies                    |
| `npm run images`        | Resizes photos and converts them to WebP                  |
| `npm run readme:assets` | Takes the screenshots above again                         |

## Update the content

Most updates are a change to one file, with no need to touch the code of a page.
[Updating the content](docs/content.md) has the steps.

| To change                     | Edit                                    |
| ----------------------------- | --------------------------------------- |
| Members and executive board   | `src/components/BrothersData.js`        |
| Recruitment dates and rounds  | `src/components/recruitmentEvents.js`   |
| Application form link         | `src/components/applicationConfig.js`   |
| Student ventures              | `src/components/StudentVenturesData.js` |
| Ventures on the home page     | `src/components/founders/homeData.js`   |
| Page titles and link previews | `src/pageMeta.js`, `index.html`         |

`/brothers` and `/studentVentures` show what members publish from the portal. For members and
ventures, these files set the board and the order, and are what shows if the portal is down.

## Pages

| Route              | Page                                                          |
| ------------------ | ------------------------------------------------------------- |
| `/`                | Home                                                          |
| `/about`           | Our story, new member education, a year at ENT and values     |
| `/brothers`        | The executive board and members by pledge class               |
| `/brothers/:slug`  | One brother                                                   |
| `/studentVentures` | Ventures started by members, with search and filters          |
| `/recruitment`     | How to join                                                   |
| `/apply`           | Opens the application form; `/recruitment` while it is closed |
| `/contact`         | How to reach us                                               |
| `/privacy`         | What the member portal keeps                                  |

Any other address (`*`) shows "Page not found". Old addresses redirect: `/members` to `/brothers`,
`/Values` to `/about`, `/new`, `/newsletter` and `/newsletter/:id` to the home page, and `/portal/*`
to the member portal. [How the pages work](docs/pages.md) has the detail.

## Project structure

```
index.html         Title and link preview of the home page
public/            Photos, videos, logos and icons
src/
  App.jsx          Routes and shared layout
  components/      Pages, their styles, content files and tests
  shared/          Code that ent-portal has a copy of: change both
scripts/           Image, build and check scripts
docs/              Guides and decisions
vercel.json        Hosting
```

## Deployment

Every merge to `main` publishes the site, and every pull request gets a preview from Vercel. Changes
go through a pull request that passes CI and that the VP of Tech approves.

## Documentation

- [Contributing](CONTRIBUTING.md): roles, workflow and standards
- [Updating the content](docs/content.md): members, recruitment, ventures and images
- [How the pages work](docs/pages.md)
- [Checks, hosting and brand](docs/development.md)
- [Decisions](docs/decisions/README.md) and [changelog](CHANGELOG.md)
- [Security](SECURITY.md): how to report a problem

## Contact

[ent.cornell@gmail.com](mailto:ent.cornell@gmail.com) ·
[Instagram](https://www.instagram.com/entcornell) ·
[LinkedIn](https://www.linkedin.com/company/epsilon-nu-tau)

© Epsilon Nu Tau, Tau Chapter at Cornell University. All rights reserved.
