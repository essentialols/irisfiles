# AGENTS.md

Working notes for coding agents. README.md describes the product, ARCHITECTURE.md the engines and
the deployment; this file says how to work in the repository without breaking the live site.

## What this is

IrisFiles is a static, client-side file converter: 155 root HTML pages (151 tool pages plus
`index.html`, `about.html`, `privacy.html` and `verify-local-file-conversion.html`), plain CSS, and
vanilla JavaScript ES modules. There is no backend and no framework; conversions run in the browser
with the Canvas API, WebAssembly and libraries loaded from jsDelivr. The repository root is the web
root of the live site (`vercel.json` sets `"outputDirectory": "."`, canonical host
`https://irisfiles.com`).

`mcp-app/` is a separate Node project (an MCP App server plus a converter view) with its own
`package.json`, lockfile, tests and `vercel.json`. It is not part of the static site.

## Commands

Root project. `package.json` pins no Node version; the scripts use `import.meta.dirname` and
`node:test`, so they need a Node release that has both.

| Task | Command | Notes |
|---|---|---|
| Install | `npm install` | Dev dependencies only (serve, serve-handler, Playwright, esbuild, and the libraries `build.sh` bundles) |
| Dev server | `npm run dev` (same as `npm start`) | `node test/server.mjs 3000`: serves the root with the headers from `vercel.json`, CSP included |
| Plain preview | `npx serve . -p 3000` | No `vercel.json` headers; `serve.json` turns on clean URLs |
| Unit + validation | `npm test` | Runs `test/archive-name.mjs`, `test/rtf-codepages.mjs`, `npm run test:unit`, `test/validate.mjs`, `test/seo-treatment.mjs` in that order. `validate.mjs` starts `npx serve . -p 3987` itself |
| Unit only | `npm run test:unit` | `node --test` over the result-moment, download-hook, trust-claims, licence, licensing-service, pro and folder specs. No server, browser or network |
| End to end | `npm run test:e2e` | `npx playwright test`, Chromium only, `test/e2e/`, starts `node test/server.mjs` on port 3988 |
| Build vendored files | `npm run build` (`bash build.sh`) | Rewrites `wasm/heic/heic-to.csp.js`, `js/fflate.min.js`, `js/gifenc.min.js` from `node_modules` |
| Stylesheet version | `node scripts/css-version.mjs` / `--write` | Prints the expected `?v=` hash / rewrites every reference to it |
| File-signature table | `node scripts/build-file-sigs.js` | Downloads a third-party signature database over the network and rewrites `data/file-signatures.json` |

There is no lint or format script and no CI workflow.

`mcp-app/` (run inside that directory; `engines.node` is `22.x`):

| Task | Command | Notes |
|---|---|---|
| Install | `npm install` | Its tests also need a Playwright Chromium (`npx playwright install chromium`, per `mcp-app/README.md`) |
| Build | `npm run build` | `node build.mjs` bundles `src/` into `dist/irisfiles-app.html` (gitignored) |
| Run | `npm start` | `node server.mjs`, Streamable HTTP on `127.0.0.1:3001/mcp`; `PORT` and `HOST` override |
| Test | `npm test` | Build, then `test/server-contract.mjs`, `test/vercel-function.mjs`, `test/sandbox-runtime.mjs` |

Playwright configuration is driven by environment variables read in `playwright.config.mjs` and
`test/server.mjs`: `IRIS_TEST_PORT`, `IRIS_TEST_NO_REUSE`, `IRIS_TEST_WORKERS`, `IRIS_TEST_RETRIES`,
`IRIS_TEST_BASE_URL`, `IRIS_TEST_EVIDENCE`. The opt-in evidence specs also read `IRIS_EVIDENCE_DIR`
and `FFPROBE`. `mcp-app/test/vercel-function.mjs` reads `FUNCTION_MODULE`. No `.env` file is used.

## Layout

```
*.html                 155 pages at the root; the filename is the URL (clean URLs, no .html)
css/                   style.css is an @import shim over style-base.css and theme-overhaul.css;
                       high-value-tools.css, file-focus.css, pdf-rotate.css are loaded separately
js/                    flat ES modules, grouped by filename stem (see below)
wasm/heic/             committed copy of the HEIC decoder (fallback for the CDN copy)
data/                  file-signatures.json, fetched by js/smart-drop.js on the landing page
img/, favicon.*, apple-touch-icon.png, irisfiles-logo.svg
test/                  validate.mjs, seo-treatment.mjs, two node:test unit specs, server.mjs,
                       e2e/ (72 Playwright spec files + helpers.mjs), fixtures/ (sample files)
scripts/               css-version.mjs, build-file-sigs.js, merge-pr.sh
mcp-app/               separate MCP App project: server.mjs, api/mcp.js, src/, public/, test/
.githooks/pre-push     test gate for pushes to main (not active unless core.hooksPath points here)
licenses/              LGPL-3.0 and GPL-3.0 texts for the HEIC decoder
vercel.json            clean URLs, cache headers, CSP, Origin-Trial header
.vercelignore          paths kept out of the site deploy
sitemap.xml, robots.txt, serve.json, build.sh, playwright.config.mjs
README.md, ARCHITECTURE.md, THIRD_PARTY.md, LICENSE
```

## Conventions the code follows

- **One HTML file per tool.** 132 pages are named `<from>-to-<to>.html`; the rest are named after
  the task (`merge-pdf.html`, `strip-exif.html`, ...). Do not rename or move a root page: its name
  is a live URL, listed in `sitemap.xml` and asserted by `test/validate.mjs`.
- **Engine / UI / boot triad.** `js/<stem>-engine.js` holds conversion logic, `js/<stem>-ui.js` the
  DOM controller, `js/<stem>-boot.js` a few lines that call `init()` and `applyPageUX()` from
  `js/ux-page.js`. Shared pieces: `converter.js` (format detection by magic bytes, Canvas
  conversion, limits, download, ZIP), `ui.js` (generic image converter UI), `ffmpeg-shared.js` (one
  shared FFmpeg.wasm instance; engines must go through `withFFmpeg` so transactions never overlap),
  `pending-store.js` (IndexedDB handoff of files between pages), `file-focus.js`, `notice-ui.js`,
  `device-tier.js`.
- **Pages are configured in markup, not inline script.** Generic converter pages carry
  `<div id="converter-config" data-source-formats=... data-target-mime=... data-target-ext=...
  data-mode=...>` and load `js/boot.js`; `ui.js` reads those attributes in `init()`. Other tools load
  their own `*-boot.js`. The only inline `<script>` blocks are JSON-LD.
- **The CSP in `vercel.json` is enforced in tests.** `script-src` is `'self' 'wasm-unsafe-eval'
  https://cdn.jsdelivr.net`: no inline scripts, no `eval`/`new Function`, third-party libraries only
  from jsDelivr with a pinned version in the URL. `connect-src` additionally allows Hugging Face
  hosts for the background-removal models. A classic Worker script must be same-origin, which is
  why `ffmpeg-shared.js` re-hosts FFmpeg's worker as a blob URL. `npm run dev` and the Playwright
  server send the same headers, so a CSP violation shows up locally.
- **Every page loads `/js/webmcp.js`** as its last module script. Its `find_tool` catalog is built
  from `sitemap.xml` at runtime.
- **Limits live in code and the copy must match them.** `converter.js`: 100 MB per file, 100
  megapixels, 50 files per batch. `validate.mjs` fails any page whose copy promises unlimited
  batches.
- **Files stay on the device.** No analytics, no uploads. Do not add a network request that carries
  user file data, and do not add third-party script hosts.
- **Every download path reports itself.** Code that sets `a.download` must call `notifyDownload()`
  from `js/result-moment.js` after the click (use `downloadBlob()` from `converter.js` where
  possible). `test/download-hook.mjs` fails for a path that does not. The call never throws.
- **The paid tier is off and must stay unloaded while off.** `js/pro-config.js` ships with
  `enabled: false`. `pro.js`, `pro-ui.js`, `folder-mode.js`, `folder-core.js` and `license.js` may
  only be reached through a dynamic `import()` behind `proIsLive()`; `test/pro-switch.mjs` walks
  every page's import graph to enforce it. Do not flip the switch, set a price or add a key: those
  are the owner's steps, listed in `scripts/licensing/README.md`.
- **What the pages say about storage and the site is tested.** `test/trust-claims.mjs` ties
  `about.html` and `privacy.html` to the code (tool count, source link, every localStorage key).
  A new stored key needs a line in `privacy.html`.

### Adding or changing a page

`test/validate.mjs` checks every page in its `PAGES` list, and the list, `sitemap.xml` and the root
HTML files must agree (same count, each sitemap URL has a file). A new page therefore needs: the
HTML file, a `sitemap.xml` entry, a `PAGES` entry, and links from wherever it should be reachable.
Each page must have a title, meta description, the `og:*` and `twitter:*` tags, a canonical link
starting with `https://irisfiles.com`, `href="/favicon.png"`, the current `css/style.css?v=<hash>`
link, and (except `about` and `privacy`) a JSON-LD array of exactly two entries: `WebApplication` +
`FAQPage` for tools, `HowTo` + `FAQPage` for the guide. All internal links and local script paths
must resolve to files. For `<from>-to-<to>` pages with a `#converter-config`, the data attributes
and the file input's `accept` must agree with the URL; a lossy target (jpg, webp, avif) must have
`#quality-slider` and a PNG target must not.

`test/seo-treatment.mjs` pins the H1, canonical, required and forbidden phrases, and the match
between JSON-LD FAQ questions and visible FAQ buttons for seven pages (`heic-to-pdf`, `m4a-to-wav`,
`mp3-to-ogg`, `mov-to-gif`, `gif-to-png`, `ttf-to-otf`, `avi-to-webm`). Editing their copy means
editing that spec too.

### Changing CSS

After editing any file in `css/` other than `style.css`, run `node scripts/css-version.mjs --write`.
It recomputes a content hash and rewrites the `?v=` in `css/style.css`, in every root HTML page and
in `js/file-focus.js`. `npm test` fails while any reference is stale. JavaScript has no such
cache-buster.

### Tests

- e2e specs take inputs from `test/fixtures/` through `test/e2e/helpers.mjs` or build them in the
  page. They must not fetch a fixture over HTTP: `test/` is not deployed, and the suite can be
  pointed at a real deployment with `IRIS_TEST_BASE_URL`.
- Many e2e tests download libraries from jsDelivr (FFmpeg.wasm, PDF.js, Tesseract and others), so
  the suite needs network access.
- Specs tagged `@evidence` are excluded unless `IRIS_TEST_EVIDENCE=1`. The spec that holds them,
  `test/e2e/avi-to-webm-privacy.spec.mjs`, calls a system `ffprobe` (also in its untagged tests).
- Fixed ports: 3000 dev, 3987 `validate.mjs`, 3988 Playwright default, 3989 pre-push hook, 3990 and
  up `scripts/merge-pr.sh`. Playwright reuses a server already listening on its port unless
  `IRIS_TEST_NO_REUSE=1`, and a reused server serves its own directory, not yours.

## Generated or vendored files: do not hand-edit

| File | Produced by |
|---|---|
| `wasm/heic/heic-to.csp.js` | `build.sh`, from `node_modules/heic-to` (LGPL notice prepended) |
| `js/fflate.min.js`, `js/gifenc.min.js` | `build.sh`, esbuild bundles of the npm packages |
| `data/file-signatures.json` | `scripts/build-file-sigs.js` |
| `js/cities-geo.js` | Committed city table for offline reverse geocoding (its header names GeoNames, CC BY 4.0); no generator script is in the repo |
| `?v=<hash>` on stylesheet references | `scripts/css-version.mjs --write` |
| `package-lock.json`, `mcp-app/package-lock.json` | npm |
| `mcp-app/dist/` | `npm run build` in `mcp-app/` (gitignored) |

The heic-to version is pinned in several places that must move together: `CDN_URL` in
`js/heic-worker.js`, the `modulepreload` link on the four `heic-to-*.html` pages, the committed
file's header, `package.json`, and the versions and source links in `THIRD_PARTY.md`. The decoder
is LGPL; `THIRD_PARTY.md` is the notice that goes with it.

## Never commit or print

- `.env`, `.env.local`, `.vercel/` (all gitignored; nothing in the code reads a secret).
- Anything that is not meant to be public: a file committed outside the paths in `.vercelignore` is
  served by the live site.
- Real personal files as fixtures. The existing fixtures are synthetic samples and third-party
  fonts listed in `THIRD_PARTY.md`.

The `Origin-Trial` value in `vercel.json` is a public browser token bound to
`https://irisfiles.com` for the WebMCP trial, not a credential. It carries an expiry (2027-03-30);
leave it as it is.

## Gotchas found by reading

- **Pushing `main` deploys the site**, and merging a pull request on GitHub does too, without
  running any test. The only gates are local: `.githooks/pre-push` and `scripts/merge-pr.sh`.
- `.gitignore` excludes local-only working files that tracked files still mention (`patrol.sh`,
  `PATROL.md`, `docs/`, `reddit/`, and an agent-notes file named in the pre-push hook). They are
  absent from a clone. The hook only starts the patrol when `PATROL_ON_PUSH=1` and `patrol.sh` is
  executable.
- ARCHITECTURE.md is partly behind the code: it says pages configure `ui.js` from an inline module
  script calling `configure()` (pages use `#converter-config` and `js/boot.js`), that `converter.js`
  has no DOM access (it creates canvases and script elements), and that `mcp-app/` is undeployed
  (it now has `api/mcp.js`, `vercel.json` and deploy instructions; the repo does not record whether
  a deployment exists).
- `about.html` links heic-to to a different GitHub repository than `THIRD_PARTY.md` does.
- Library versions are pinned per engine file, not centrally: `doc-engine.js` loads jsPDF 2.5.2
  while `pdf-engine.js` and `html-pdf-engine.js` load 4.2.0, and Tesseract is referenced as
  `tesseract.js@5` (major only). The `devDependencies` in `package.json` are for `build.sh` and
  tests; the browser loads the CDN URLs written in the engines.
- `mcp-app/test/sandbox-runtime.mjs` reads fixtures from the root `test/fixtures/`.
- The root `.vercelignore` is written for the static site; `mcp-app/.vercelignore` takes precedence
  inside that project.
- The cache behaviour described in ARCHITECTURE.md (a CDN setting in front of Vercel) is outside
  the repository and cannot be checked from here.

## Do not do without the owner

- Push or merge to `main`, or run `scripts/merge-pr.sh` (it merges with `gh pr merge --squash
  --delete-branch`). Both deploy the live site.
- Bypass the test gate with the override variable documented in `.githooks/pre-push` and
  `scripts/merge-pr.sh`.
- Deploy `mcp-app/` (its README describes `npx vercel --prod`) or change its tool contract: the
  server must keep taking no file arguments.
- Change `vercel.json` (CSP, cache headers, Origin-Trial), `.vercelignore`, `sitemap.xml` entries
  for existing pages, or any root page filename.
- Add a CDN host, an analytics or tracking script, or any request that sends user files anywhere.
- Run `scripts/build-file-sigs.js` or `build.sh` and commit the result without review: both replace
  committed third-party artifacts, and a changed HEIC build needs `THIRD_PARTY.md` updated with it.
- Edit `THIRD_PARTY.md`, `LICENSE` or `licenses/`.
