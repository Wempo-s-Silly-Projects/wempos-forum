---
paths:
  - "src/client/**/*.ts"
  - "public/js/**/*.js"
  - "public/index.html"
  - "public/*.css"
---

# Browser code rules (from AGENTS-ONBOARDING.md)

- **Icons come from SVGKit, filled from Iconify** (owner, 2026-12-18/20).
  Look in `docs/svgkit-icons.md` (148 Lucide icons in 11 groups) and use
  `iconButton(document, "user-plus", { ariaLabel })` or `svgkitIcon()`.
  Missing one? Add a row to `src/client/svgkit-lucide.ts` (Lucide first,
  Tabler only as fallback, never Font Awesome) and run `pnpm icons`.
  Don't hand-draw into `ICON_PATHS` or copy files into
  `public/icons/lucide/`: `tests/iconify-icons.test.ts` freezes both.
- Vanilla ES modules, no bundler, no client-side packages. The source is
  `src/client/**/*.ts`; `pnpm build:client` strips it into `public/js/` (same
  paths and lines) and both are committed. Edit `src/client`, never the built
  `public/js` files (only `legacy-notice.js` / `polyfill-loader.js` are hand-written ES5).
- Every request goes through `api()` in `public/js/api.js`. No direct `fetch`, no XHR.
- Build DOM with `textContent`, never `innerHTML`, for anything holding user text.
  Markdown goes through `public/js/markdown.js` / `render.js`.
- Every visible string is `t("key")` / `tn("key", n)`; add keys to `en.json` AND
  every other locale with `pnpm i18n:add` (tests fail on painted English).
- `public/js/vendor/**` is third-party and never edited. Browser libraries come
  only through a row in `public/js/vendor-cdn.js` + `pnpm vendor:importmap`.
- New `.ts` / `.css` files start with the 17-line AGPL notice + 2 SPDX lines
  (copy from `public/js/api.js`).
