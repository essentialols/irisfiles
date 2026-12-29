# IrisFiles

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Privacy-first file converter that runs entirely in the browser. No uploads, no servers, no tracking. Files never leave the user's device.

**Live:** [irisfiles.com](https://irisfiles.com)

## The idea

In March 2025, the FBI warned about malicious online file converters distributing malware. The core problem: most converters upload your files to a remote server. You have no way to know what happens to them after they leave your device.

IrisFiles solves this by doing everything client-side. The entire app is static HTML, CSS, and vanilla JavaScript. There is no backend. Conversions run in the browser using the Canvas API and WebAssembly. The result downloads directly to the user's device.

This makes it:
- **Private by architecture**, not just by policy. There is no server that could be compromised, subpoenaed, or breached.
- **Free to operate.** Near-zero hosting costs (static files on Vercel free tier). No compute, no storage, no bandwidth costs from file processing.
- **Fast.** No upload/download round-trip. Most conversions complete in milliseconds.

## Features

151 tool pages, grouped on the landing page into the categories below (155 HTML pages in total,
counting `index.html`, `about.html`, `privacy.html` and the
`verify-local-file-conversion.html` guide):

| Category | Tools |
|----------|-------|
| **Images** | HEIC, WebP, PNG, JPG, SVG, BMP, GIF, AVIF, TIFF, ICO (cross-convert to JPG/PNG/WebP/PDF), plus PNG-to-ICO |
| **Image Tools** | Background Remover with local AI + edge refinement + manual mask cleanup, Compress, Resize, Strip EXIF, Metadata Viewer/Editor, Images-to-GIF, Image-to-Text OCR |
| **Video** | MOV/AVI/MKV/WebM/MP4 cross-convert, Video-to-GIF, Compress, Speed, Metadata |
| **Video to Audio** | MP4/MOV/WebM/AVI/MKV to MP3 or WAV, with browser decoding first and FFmpeg.wasm fallback |
| **Audio** | MP3, WAV, OGG, FLAC, M4A, AAC cross-convert, Compress |
| **PDF** | PDF-to-Image, Merge, Split, OCR, Compress, Rotate, Delete Pages, Extract Pages, Reorder Pages, PDF-to-Text |
| **Documents** | EPUB/RTF/DOCX/MOBI to TXT and PDF; self-contained HTML to PDF with scripts and remote resources blocked |
| **Fonts** | TTF, OTF, WOFF cross-convert |
| **Archives** | ZIP extract and create |

Most conversion tools include batch processing (up to 50 files), ZIP download, and drag-and-drop. The landing page auto-detects common file types, suggests relevant tools, and hands dropped files to the selected converter without uploading them.

### Tools for AI agents (WebMCP)

In browsers that support [WebMCP](https://github.com/webmachinelearning/webmcp) (`document.modelContext`, Chrome origin trial 149-162), every page registers tools that an in-browser agent can call instead of clicking through the UI ([js/webmcp.js](js/webmcp.js)):

| Tool | Pages | What it does |
|---|---|---|
| `find_tool` | all | Search the catalog by format pair or task and return tool URLs |
| `get_page_info` | all | Accepted types, batch support, quality range, related tools and FAQ for the current page |
| `convert_files` | tool pages | Run the page's tool on base64 files and return the outputs as base64 |

`convert_files` feeds the files to the page's own pipeline, so the person sees the same file list and progress. Files are converted in the browser tab, not on a server, and the outputs go only to the agent that called the tool. A quality argument applies to that call only: the person's saved quality and earlier files are left alone. The person's own files never reach the agent: files they add while a call runs are held off until it ends, and a tool with a start button refuses the call while their files are loaded there, since pressing it would convert them too. Tools that need choices made on the page (which PDF pages to rotate, reorder, delete or extract) report that rather than guess. Browsers without WebMCP ignore the module.

### MCP App (prototype)

[mcp-app/](mcp-app/) is a separate Node project (its own `package.json`, lockfile and `vercel.json`, Node 22.x) that offers a small part of IrisFiles to chat hosts that support MCP Apps. Its server exposes one tool, `open_converter`, with an optional `target` argument (`jpg`, `png`, `webp`, `merge-pdf` or `zip`). The tool shows a converter view in the host's sandboxed iframe, where the person's files are converted on their device; the tool takes no file arguments and the server only serves static HTML. It is kept out of the static site's deploy by the root `.vercelignore`. See [mcp-app/README.md](mcp-app/README.md) for how to run, test, deploy and connect it, and for its known gaps.

## Usage

```bash
# Install dev dependencies (serve, Playwright, esbuild and the libraries build.sh bundles)
npm install

# Start the local dev server on :3000 with the headers from vercel.json, CSP included
npm run dev

# Or serve the files without those headers (clean URLs come from serve.json)
npx serve . -p 3000

# Run the unit specs, the validation suite (155 pages, SEO meta, JSON-LD,
# internal links, sitemap, stylesheet versions, CSP) and the SEO copy checks.
# The validation suite starts its own server on :3987.
npm test

# Only the node:test specs for the result question, the paid-tier switch,
# licence keys, the licensing service, folder mode and the trust claims
npm run test:unit

# Run the Playwright end-to-end suite (Chromium; spins up a server on :3988)
npm run test:e2e

# Build (only needed if updating the HEIC WASM build, fflate or gifenc)
bash build.sh

# After editing any stylesheet other than css/style.css, refresh the ?v= cache-buster
node scripts/css-version.mjs --write
```

No build step is required for day-to-day development: edit HTML/JS/CSS and refresh. The live site is static and deploys from `main` on Vercel.

There is no CI. [.githooks/pre-push](.githooks/pre-push) runs `npm test` and the Playwright suite when `main` is pushed; activate it with `git config core.hooksPath .githooks`. [scripts/merge-pr.sh](scripts/merge-pr.sh) runs both suites against a pull request's merge result and merges it only if they pass. [playwright.config.mjs](playwright.config.mjs) documents the `IRIS_TEST_*` variables (port, server reuse, workers, retries, a deployed base URL, opt-in evidence specs).

## Technology

- **Image encoding:** Browser Canvas API (`toBlob`)
- **HEIC decoding:** [heic-to](https://github.com/hoppergee/heic-to) (WebAssembly, libheif 1.21.2, lazy-loaded ~2.5MB from jsDelivr, with the committed copy in `wasm/heic/` as fallback)
- **Background removal:** BiRefNet-lite 512 fp16/WebGPU best-quality path, U²-Netp ONNX/WASM fast fallback, guided-filter edge refinement, editable alpha matte, full-resolution compositing
- **Video:** FFmpeg.wasm (lazy-loaded from jsDelivr CDN)
- **Video-to-audio:** Web Audio API + lamejs/WAV fast path, FFmpeg.wasm fallback
- **Audio:** lamejs for MP3 encoding, Web Audio API for decoding
- **PDF:** pdf-lib, jsPDF, PDF.js (all lazy-loaded from CDN)
- **OCR:** Tesseract.js with lazy-loaded language models
- **HTML-to-PDF:** sanitized sandboxed HTML rendered with html2canvas + jsPDF; scripts and remote resources blocked
- **ICO writing:** Browser-generated multi-resolution PNG payloads packed directly into an ICO container
- **Metadata:** ExifReader (read all formats) + piexifjs (lossless JPEG write)
- **ZIP:** fflate (~8KB gzipped)
- **Format detection:** Magic bytes, not file extensions
- **Framework:** None. Pure HTML + CSS + vanilla JS modules
- **Hosting:** Vercel free tier, static files only

## Background-removal model strategy

`/background-remover` keeps the uploaded image local in every mode. Only model/runtime files are fetched.

- **Auto** chooses the model based on browser/device capability.
- **Best edges** uses the MIT-licensed browser-tuned BiRefNet-lite 512 model in fp16 on WebGPU. It is roughly 94 MB and is browser-cached after the first load.
- **Fast** uses the Apache-2.0 U²-Netp ONNX model (~4.4 MB) through ONNX Runtime Web/WASM and works on a much wider range of devices.
- The model matte is refined against original-image luminance with an edge-aware guided filter before the user sees it.
- The editor provides Erase/Restore brushes with Undo/Reset, background previews, optional transparent-edge trimming, and transparent PNG or white-background JPG download.
- Final compositing uses the original decoded pixels rather than the model input resolution.

## Support

IrisFiles is free with no limits, no accounts, and no ads. If you find it useful, you can support development via:

- [Ko-fi](https://ko-fi.com/irisfiles)

The project's principles: no ads, no tracking, no data collection, and no artificial limits on free features.

After a download, a tool page asks once whether it did the job ([js/result-moment.js](js/result-moment.js)). "Yes" shows the support link; "Not quite" opens a prefilled issue or email that names the tool only. The answer stays in the browser.

A paid tier exists in the code and is switched off ([js/pro-config.js](js/pro-config.js)): folder mode, which converts a whole folder tree and writes the results to a folder the person picks. While the switch is off no page loads any of it. [scripts/licensing/README.md](scripts/licensing/README.md) says what it is, what is left to decide (price, refund terms, whether to charge at all) and how to turn it on.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for detailed technical architecture: module structure, conversion pipeline, JS patterns, CDN loading strategy, and per-tool documentation. [AGENTS.md](AGENTS.md) holds the working notes for coding agents: commands, conventions, generated files and what not to do without the owner.

## Project structure

Everything at the repo root is published: `vercel.json` sets `"outputDirectory": "."`, so a page's
filename *is* its URL. Root HTML files cannot be moved into subdirectories without changing live
URLs and breaking `sitemap.xml`. The exceptions are the paths listed in `.vercelignore` (`test`,
`scripts`, `mcp-app`, `playwright.config.mjs` and the local-only working files below), which are
kept out of the deploy.

```
irisfiles/
  index.html              # Landing page with smart drop + tool matrix
  about.html, privacy.html
  verify-local-file-conversion.html  # Guide: how to check that a converter does not upload files
  *.html                  # 151 tool pages (one per tool), 132 of them <from>-to-<to>
  css/style.css           # Main stylesheet shim (versioned imported sheets)
  css/style-base.css, css/theme-overhaul.css  # The sheets the shim imports
  css/high-value-tools.css # Additional UI for PDF/high-value/background-removal tools
  css/file-focus.css, css/pdf-rotate.css      # Sheets for the file-focus panel and Rotate PDF
  js/                     # Flat vanilla-JS modules grouped by filename stem
    converter.js          # Core: format detection, Canvas encode, download, ZIP
    ui.js                 # Image converter UI (drag-drop, queue, progress)
    heic-worker.js        # Lazy HEIC WASM loader
    smart-drop.js         # Landing page: magic byte detection, IndexedDB routing
    high-value-landing.js # Adds new tool rows + smart-drop destination handoff
    landing-boot.js, landing-file-workspace.js  # Landing-page bootstrap and active-file workspace
    pending-store.js      # IndexedDB handoff store for files carried from one page to the next
    file-focus.js         # Keeps the selected file and its next actions across tool pages
    webmcp.js             # WebMCP page tools (find_tool, get_page_info, convert_files), on every page
    result-moment.js, result-moment-core.js  # "Did this do the job?" panel shown after a download
    site-config.js        # Source, support and contact addresses shared by pages and scripts
    pro-config.js         # Paid-tier switch (off) and its settings
    license.js, pro.js, pro-ui.js            # Licence-key check, state and offer panel (loaded only when the switch is on)
    folder-core.js, folder-mode.js           # Folder mode, the paid feature (loaded only when the switch is on)
    background-removal-engine.js # BiRefNet/U²-Net inference, refinement, compositing, mask edits
    background-removal-ui.js     # Background-removal editor and download flow
    ffmpeg-shared.js      # Shared FFmpeg.wasm loader for video/audio tools
    media-audio-engine.js # Video-to-MP3/WAV fast path + FFmpeg fallback
    image-ocr-engine.js   # Image-to-text OCR preprocessing + Tesseract
    ico-engine.js         # Multi-resolution ICO writer
    animation.js          # Animated GIF/WebP/APNG detection
    tiff-decoder.js       # Baseline TIFF decoder for browsers without native TIFF support
    archive-name.js       # ZIP member-name sanitizer
    pdf-tools-engine.js   # PDF page edits/text/compression
    html-pdf-engine.js    # Sanitized local HTML-to-PDF rendering
    device-tier.js, meta-panel.js, notice-ui.js, ux-page.js, cities-geo.js
    <tool>-engine.js      # Pure conversion logic where practical
    <tool>-ui.js          # DOM controllers
    <tool>-boot.js        # Per-page bootstrappers (usually 2 lines)
    fflate.min.js         # ZIP library (committed, third-party)
    gifenc.min.js         # GIF encoder (committed, third-party)
  wasm/heic/              # HEIC decoder fallback, CSP-safe build (committed, ~2.6MB)
  data/file-signatures.json   # Magic-byte table, generated by scripts/build-file-sigs.js
  data/revoked-licenses.json  # Refunded licence ids (empty), read only when a licence key is present
  scripts/build-file-sigs.js  # Regenerates data/file-signatures.json
  scripts/css-version.mjs     # Computes and writes the stylesheet ?v= cache-buster
  scripts/merge-pr.sh         # Tests a pull request's merge result, then merges it
  scripts/licensing/          # Key generation, licence signing and payment handlers for the paid tier (not deployed)
  img/                    # og-default.png, favicon sources
  test/validate.mjs       # Validation suite (155 pages, SEO/links/sitemap/CSP)
  test/archive-name.mjs, test/rtf-codepages.mjs  # node:test unit specs
  test/result-moment*.mjs, test/download-hook.mjs, test/ui-convert-one.mjs, test/trust-claims.mjs,
  test/license.mjs, test/licensing-service.mjs, test/pro*.mjs, test/folder-core.mjs  # npm run test:unit
  test/helpers/               # In-memory DOM and folder handles for those specs
  test/seo-treatment.mjs  # Pins the copy and FAQ markup of seven pages
  test/server.mjs         # Static server that sends vercel.json's headers (npm run dev, e2e)
  test/e2e/               # Playwright specs, driven by playwright.config.mjs
  test/fixtures/          # Sample files for the tests
  mcp-app/                # MCP App prototype: separate Node project, see mcp-app/README.md
  .githooks/pre-push      # Test gate for pushes to main (opt-in via core.hooksPath)
  THIRD_PARTY.md          # Licenses of bundled third-party code
  licenses/               # LGPL-3.0 and GPL-3.0 texts for the HEIC decoder
  build.sh                # One-shot: copy WASM + bundle fflate and gifenc from node_modules
  vercel.json             # Clean URLs, CSP headers, WASM/model CDN permissions
  .vercelignore           # Paths kept out of the deploy
  serve.json              # Clean URLs for local `npx serve`
  sitemap.xml             # 155 URLs
  robots.txt
```

`.gitignore` keeps a few local-only working files out of the repository (`PATROL.md`, `patrol.sh`,
`reddit/`, `docs/` and a local agent-notes file). The pre-push hook and some comments refer to them;
a fresh clone does not have them, and the hook skips the patrol step when `patrol.sh` is absent.

## License

MIT, see [LICENSE](LICENSE). Bundled third-party components are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
