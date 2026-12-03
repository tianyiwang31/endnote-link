# Release status

This is a prepared release candidate, not a published Community plugin.

Remaining before publication:

1. Sign in to GitHub, confirm the public repository owner and author attribution, then create a public `endnote-link` repository containing only this directory.
2. Official eslint-plugin-obsidianmd 0.6.0 recommended checks completed with no errors. One advisory remains: settings do not yet use the new declarative settings-search API. Community automated review still applies.
3. Create release tag `1.0.0` and attach root `main.js` and `manifest.json`. Do not prefix the tag with `v`.
4. Sign in at https://community.obsidian.md and link the repository owner's GitHub public profile.
5. Submit the repository through the Community directory dashboard, resolve automated review findings, and publish the listing when permitted.

Official requirements: https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin

Only publish this folder. Never upload the parent workspace, EndNote databases, personal PDF files, plugin data, caches, backups, or the private local bridge package.

The release candidate has unit coverage for generated properties, HTML escaping, exact personal-note preservation, ambiguous headings, failed/missing PDFs, Unicode filename limits, and read-only library access using synthetic data. The underlying local bridge previously passed a saved-PDF EndNote-to-Obsidian check on macOS; this newly packaged candidate still needs final installation testing and official lint review before release.
