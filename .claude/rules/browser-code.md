---
paths:
  - "public/js/**/*.js"
  - "public/index.html"
  - "public/*.css"
---

# Browser code rules (from AGENTS-ONBOARDING.md)

- **Icons come from SVGKit, filled from Iconify** (owner, 2026-12-18/20).
  Look in `docs/svgkit-icons.md` (148 Lucide icons in 11 groups) and use
  `icon()` or `iconButton()` from `public/js/core/icons.js`. Never Font Awesome.
- Plain ES modules: no TypeScript, no build, no bundler, no client-side packages.
  `public/js` is the source. Only `legacy-notice.js` and `polyfill-loader.js` are ES5.
- Each area (read, write, members, desk, online, fun, text) registers its pages in
  its own `index.js`. Added or moved a module? Run `pnpm preloads`.
- Every request goes through `api()` in `public/js/core/api.js`. No direct `fetch`, no XHR.
- Build DOM with `el()` (`public/js/core/dom.js`) and `textContent`, never an
  HTML sink. Post text goes through `renderText()` in `public/js/text/index.js`.
- Every visible string is a key in `public/locales/en.json` AND every other
  locale, read with `t("key")` / `tn("key", n)`.
- `public/js/vendor/**` is third-party and never edited. Browser libraries come
  only from the import map in `public/index.html` (exact version + hash).
- New files start with the 19-line notice from `public/js/core/api.js`.
