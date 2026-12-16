# Development tools for Wempo's Forum on macOS: run `brew bundle`.
# Adapted from Discourse's Brewfile (https://github.com/discourse/discourse,
# GPL-2.0-or-later). The forum needs no PostgreSQL or Redis: its D1 database
# runs locally inside `pnpm dev` (wrangler).

# you probably already have git installed; ensure that it is the latest version
brew "git"

# Node.js and pnpm (package.json "packageManager" pins the exact pnpm version)
brew "node"
brew "pnpm"

# Optional: builds the Anubis CAPTCHA to WebAssembly (scripts/build-anubis.mjs)
brew "go"

# Optional: the licence check CI runs (`reuse lint`)
brew "reuse"
