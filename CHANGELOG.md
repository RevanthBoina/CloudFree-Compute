# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Sidebar-first mobile shell (phases 1–5 of `docs/mobile-shell-plan.md`): one drawer for
  navigation, pinned chats, projects, search, Compute, Models, Plugins, Library and Settings —
  no bottom tab bar.
- Compact model-aware composer with Chat / Image / Video modes and per-chat drafts.
- Task contract and presets: FLUX.1-schnell (image) and Wan 2.1 T2V 1.3B (video) runs on the
  user's own Kaggle compute, both marked experimental until a real run is verified end to end.
- Library filters, thumbnails and saved-file states for run outputs.
- Code of conduct, issue/PR templates, and CI running the CONTRIBUTING verification set
  (tests, typecheck, generated-API check, build) on every pull request.

### Fixed

- Web root meta tags carried Lovable placeholders; they now use the app's own title,
  description and author.
- Regenerated `expo/lib/api-contract.json`, which had drifted from the API routes
  (`bun run gen:api --check` was failing).
- Stale test fixtures that no longer matched `ComposerSettings` (missing `thinking`)
  and the `SearchCategory` type; `tsc --noEmit` is green again.
