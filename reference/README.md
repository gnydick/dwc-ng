# Vendored reference source (read-only)

This directory contains **third-party source copied in for reference only**.
It is not our code, is not edited, and is **excluded from builds** (see
"Build exclusion" below). Per CLAUDE.md, read the relevant source here before
reimplementing any `rr_` interaction or object-model handling — it encodes
years of firmware edge cases.

**Do not edit these files.** To update, re-download at a new pinned ref and
replace the directory wholesale, then update the table below.

## Provenance

Two firmware lines are vendored side by side (owner ruling, Gabe, 2026-12-08:
"dwc-ng should support both versions"): the **3.6.3 line** at the top level of
this directory, and the **3.7.1 line** under `3.7/`. The 3.6.3 copies are never
replaced; other code and skills cite them by file and line. The two extracted
npm packages of the 3.6.3 line are versioned by branch, not tag, so the exact
commit SHA is recorded for reproducibility.

| Dir | Upstream repo | Ref | Commit / tag | Pkg version | Role |
|---|---|---|---|---|---|
| `objectmodel/` | [Duet3D/ObjectModel](https://github.com/Duet3D/ObjectModel) | branch `v3.6-dev` | `65b7e87` | `@duet3d/objectmodel` 3.6.3 | **Typed OM classes (TS).** Authoritative shape of the object model; the package CLAUDE.md wants to evaluate for reuse. |
| `connectors/` | [Duet3D/Connectors](https://github.com/Duet3D/Connectors) | branch `v3.6-dev` | `777343d` | `@duet3d/connectors` 3.6.0 | **The real `PollConnector`.** `src/PollConnector.ts` is the authoritative `rr_` poll loop, seqs handling, chunked `rr_model`, upload CRC, and 503 retry logic. |
| `dwc/` | [Duet3D/DuetWebControl](https://github.com/Duet3D/DuetWebControl) | tag `v3.6.3` | `dba59c3` | 3.6.3 | Official DWC Vue app. UI/UX reference. Note: the `rr_` connector logic was extracted to `connectors/` — it is **not** in this repo anymore. |

### 3.7.1 line (`3.7/`)

| Dir | Upstream repo | Ref | Commit / tag | Pkg version | Role |
|---|---|---|---|---|---|
| `3.7/objectmodel/` | [Duet3D/ObjectModel](https://github.com/Duet3D/ObjectModel) | tag `v3.7.3` | `4f6d5a2` | `@duet3d/objectmodel` 3.7.3 | Typed OM classes for 3.7. Shape authority for 3.7 firmware. |
| `3.7/connectors/` | [Duet3D/Connectors](https://github.com/Duet3D/Connectors) | tag `v3.7.2` | `7034e99` | `@duet3d/connectors` 3.7.2 | `PollConnector` for 3.7. |
| `3.7/dwc/` | [Duet3D/DuetWebControl](https://github.com/Duet3D/DuetWebControl) | tag `v3.7.1` | `0e4cb06` | 3.7.1 | Official DWC for 3.7.1. Its `package.json` depends on exactly connectors 3.7.2 and objectmodel 3.7.3. Now a Vite build (`vite.config.mts`), not webpack. |

Full SHAs: objectmodel `4f6d5a2bafe107e59806856a6a48da34e4ab0f06`, connectors
`7034e99d39d413237372103771fd3c0bca2332db`, dwc
`0e4cb063208705d5c8c7b4561bf705a920248bf3`. Vendored 2026-12-08, all files of
each tag except `.git`.

| File | Upstream | Retrieved | Role |
|---|---|---|---|
| `3.7/duet-gcode.md` | [docs.duet3d.com Gcodes](https://docs.duet3d.com/User_manual/Reference/Gcodes) | 2026-12-08 | G/M/T-code dictionary of the current docs, covering RRF 3.7 (M955, M956, M953, M25.1 and the rest). Version-specific text sits in "RRF 3.7 and later" / "RRF 3.6 and earlier" tab blocks. Converted from the page HTML with pandoc, so trust the facts over the formatting. Same lookup-only rule as `duet-gcode.md`. |
| `3.7/gcode-meta-commands.md` | [docs.duet3d.com GCode meta commands](https://docs.duet3d.com/User_manual/Reference/Gcode_meta_commands) | 2026-12-11 | Meta commands (`abort`, `echo`, `if`, `while`, `var`, `set`, `global`) and expression syntax, from the current docs; notes 3.6 vs 3.7 differences inline. Converted from the page HTML with pandoc, `[¶](#…)` heading cruft removed. Lookup only. |
| `rrf-changelog/Changelog-RRF-3.x.md` | [Duet3D/RepRapFirmware wiki](https://github.com/Duet3D/RepRapFirmware/wiki/Changelog-RRF-3.x), wiki commit `385a63a` | 2026-12-11 | RRF release notes for every 3.x release, newest first, through 3.7.1; covers both pinned lines. The repo's `WHATS_NEW*.md` files are stubs at tags 3.6.3 and 3.7.1 that point to this wiki. Verbatim copy. |

Additionally, a documentation snapshot (not source code):

| File | Upstream | Retrieved | Role |
|---|---|---|---|
| `rrf-m409-object-model.md` | [docs.duet3d.com Gcodes `#m409`](https://docs.duet3d.com/User_manual/Reference/Gcodes) | 2026-07-10 | Verbatim M409 section — the authoritative `rr_model` **flag-letter** semantics (`f v n o d a p`) and array-chunking (`a<n>` / `next`) rules, which are not in the connector source. |
| `duet-gcode.md` | [docs.duet3d.com Gcodes](https://docs.duet3d.com/User_manual/Reference/Gcodes) | 2026-07-22 | Full G/M/T-code dictionary — one `## <CODE>: <title>` heading per command, with parameters, examples and notes. **Lookup/verification** reference for what a code does and its parameters. Scraped and hand-cleaned (`[¶](#…)` permalink cruft removed), so trust the facts over the formatting. See the `duet-gcode` skill. |

Downloaded 2026-07-10.

### Note on versions

There is no 3.6.3 release of `@duet3d/connectors`; its 3.6.x line is
**3.6.0** (npm `latest`), which is what the `v3.6-dev` branch carries.
`@duet3d/objectmodel` is exactly 3.6.3. Both are the current 3.6 releases.

## Build exclusion

`3.7/` is covered the same way as the rest of `reference/`: no config
mentions `reference/` by name, and every scanner is scoped to `packages/*`.

These files must never be compiled, bundled, or linted:

- **TypeScript:** no tsconfig excludes `reference/` by name. Each package's
  tsconfig compiles `include: ["src"]` (e.g. `packages/ui/tsconfig.app.json`),
  and the root `tsconfig.json` references only packages, so `tsc -b` never
  sees `reference/`.
- **Vite:** only reaches modules imported from the app entry; nothing under
  `src/` imports from `reference/`, so it is never bundled.
- **pnpm workspace:** `pnpm-workspace.yaml` lists `packages/*` only, so pnpm
  never adopts the vendored `package.json`s as workspace packages. Keep it that
  way: a `**` glob there must add `!reference/**`.
- **Scanners and tests:** the invariants scanner (`packages/invariants/src/scan.ts`)
  and the file-walking tests are scoped to `packages/*`.

## Where to start reading

- `rr_` HTTP mechanics → `connectors/src/PollConnector.ts` (see the
  `duet-http-api` and `rrf-object-model` skills for annotated line pointers).
- OM tree shape → `objectmodel/src/` (one file/dir per top-level key).
- `rr_model`/M409 flag letters & array chunking → `rrf-m409-object-model.md`.
- What a specific G/M/T-code does & its parameters → `duet-gcode.md` (grep
  `^## <CODE>:`; see the `duet-gcode` skill). Reference for understanding a
  code — the **form we emit** is still `packages/ui/src/control/commands.ts`,
  verified against `dwc/` and the real macros, not copied from here.
- Meta-command behaviour (`abort`, `if`, `var`) → `3.7/gcode-meta-commands.md`.
- What changed in a firmware release, or when a behaviour changed →
  `rrf-changelog/Changelog-RRF-3.x.md` (grep `^# RepRapFirmware <version>`).
