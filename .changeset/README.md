# Changesets

This directory holds changeset files. `bun run version-packages` consumes them and updates `CHANGELOG.md`. Publishing uses npm Trusted Publishing (`id-token: write` and `npm publish --provenance`); no `NPM_TOKEN` is required once the trusted publisher is configured for this repository.
