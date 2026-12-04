# Christitus.com

The source for [christitus.com](https://christitus.com), built as a fully static
Astro site and deployed with Cloudflare Pages.

## Requirements

- Node.js 24
- npm
- Python 3.12

Install the exact dependency tree and run the complete local gate:

```bash
npm ci
python -m pip install --disable-pip-version-check --require-hashes --requirement scripts/requirements-automation.txt
npm run validate
```

Development commands:

```bash
npm run dev          # production-eligible content only
npm run dev:content  # include draft and future content locally
npm run build        # static output in dist/
npm run preview      # serve the production artifact
```

For article-only edits, run `npm run validate:content`. It checks formatting,
fast unit/content behavior, one production build, and the published route
contract. CI uses this lighter scope for added/modified post Markdown with dated
article images and URL-contract updates. Mixed code/config changes, deletions,
and renames keep the full gate. Browser suites, Lighthouse, automation tests,
audits, and repeatability builds are reserved for the full scope; inspect new
article layouts or commands directly when needed.

Focused validation is available through `npm run check`, `npm test`,
`npm run test:browser`, `npm run test:browser:webkit`, and
`npm run test:lighthouse`. Historical article Markdown is excluded from broad
formatting and Markdown-lint rewrites; source, configuration, migration docs,
and the post template remain enforced.

When another checkout is serving port 4321, run
`SITE_TEST_PORT=14321 npm run validate` to use a separate local test server.
Browser validation starts its own server and refuses to reuse an existing one.

## Create a post

The repository scaffolder is the Astro equivalent of a Hugo archetype. In an
interactive terminal, omit categories to choose from the complete numbered
list:

```bash
npm run new:post -- "My new article"
```

For non-interactive use, pass one or more exact category names:

```bash
npm run new:post -- "My new article" \
  --category Linux \
  --category "Software Dev"
```

The command renders `templates/post.md.tmpl` into
`src/content/posts/<year>/<slug>.md`, defaults the post to `draft: true`, and
refuses file, URL, redirect, static-asset, taxonomy, feed, or pagination
collisions. The available categories are Android, ChromeOS, Development,
FreeBSD, Hardware, Linux, MacOS, Misc, Networking, Software Dev, Titus,
Virtualization, Windows, Windows Server, and YouTube.

Set the featured image at `public/images/<year>-thumbs/<slug>.webp`, edit the
generated front matter and body, then preview drafts with `npm run dev:content`.

## Repository layout

- `src/` contains Astro pages, layouts, components, styles, and browser code.
- `src/content/` contains articles and standalone page Markdown.
- `public/` is copied directly into the published site.
- `data/livestreams.json` and `public/chats/` are maintained by Python
  automation that validates the generated site before publishing directly to
  `master`.
- `scripts/` contains content preparation, validation, the post scaffolder, and
  data automation.
- `tests/` contains unit, route-contract, and browser coverage.
- `SPEC.md` records the product and compatibility contract retained from the
  Astro migration.
