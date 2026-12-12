---
status: 🟢
---
# Reference material

Moved 2026-09-02 from CLAUDE.md § Reference source: read-only, never copy (HARD AND FAST
RULE) and § First tasks item 6; history stays there. Only the project-specific residue is
here — what actually counts as reference in this repo, and what it is pinned to. The ban
on copying, porting, transcribing, translating or paraphrasing any of it is universal and
is deliberately not restated: machinery plugin: rules/reference-sources.md § Reference only.

## What counts as reference here

- Everything under `reference/` is vendored third-party source, held read-only and marked
  excluded from builds: the official DuetWebControl source, `@duet3d/objectmodel`,
  `@duet3d/connectors`, and a verbatim M409 documentation snapshot. So is any installed
  dependency opened in order to study it (`@sindarius/gcodeviewer`, Babylon examples), and
  any code seen on a board, in a repository or on the web. Exact refs and provenance are
  in `reference/README.md`.
- When pinning, vendoring or checking compatibility against the Duet3D ecosystem, pin by RRF release number only: the supported lines are RRF 3.6.3 and RRF 3.7.1, both at once. For each line, take every associated Duet3D library and support release (DuetWebControl, DSF, `@duet3d/objectmodel`, `@duet3d/connectors`) as the set Duet3D ships for that RRF release, and keep no further compatibility matrix. The 3.6.3 line sits at the top of `reference/` and the 3.7.1 line under `reference/3.7/`; neither replaces the other, and the exact refs are in `reference/README.md`. (Gabe, 2026-12-08: "we're now pinning RRF 3.6.3 and 3.7.1 for compatability. Duet generally releases all associated versions of all of the libraries and support based on the RRF release number so we don't have to have any further compatability matrix to track")
