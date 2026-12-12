# mock-duet vs a real Duet board — the parity list

**What this is.** An enumeration of where `packages/mock-duet` and a real
Duet 3 running RRF 3.6.3 differ, so the remaining gap is *visible* rather than
rediscovered one feature at a time. GIT_92 requirement 5.

**Why it exists at all.** The mock is not a convenience. It is the thing that
makes a wrong UI observable before a change reaches hardware, and every rule about
proving a change against it leans on it —
`.claude/rules/uat-and-mock.md` § Proving a change against something that behaves like the machine. Two drifts
were found the expensive way: the machine-identity campaign keyed everything off
`boards[].uniqueId` against a mock serving no `boards` at all, and #102 found
`G28` hardcoded to XYZ on a machine with seven axes. Both were found by the
owner failing to use the mock, not by any review. A line in this file would have
caught either.

**A mock that is EASIER than the board is worse than no mock**, because it turns
a UAT pass into evidence of nothing. So "deliberately absent" is a first-class
entry here: a state the mock refuses to make easy is information, and writing it
down is what stops the next session from "fixing" it and removing a failure mode.

## When to update this file

The same trigger as mock parity itself (`CLAUDE.md` § "The mock moves with every
iteration"): **a change to what the UI reads from or writes to the board — a new
object-model key, a new file path, a config version bump, a new endpoint, a new
G-code the UI emits — updates the mock AND this list in the SAME change.** Those
are one rule, not two.

If a gap is found and NOT closed, it belongs here as a row before the task ends.
An unrecorded gap is the only kind that costs anything.

---

## 1. G-code execution — the largest gap, and the one that bites

The mock executes **40** codes. An unhandled code is **not** an error: it returns
an empty reply, so it looks exactly like success and changes nothing
(`src/gcode.ts`, the `default:` arm). That is the shape of #102, and it is why
this section leads the file.

**Executed** (`src/gcode.ts`): `G0 G1 G10 G28 G90 G91 M0 M2 M24 M25 M32 M82 M83 M104
M106 M107 M109 M112 M114 M115 M118 M120 M121 M140 M190 M204 M220 M221 M291 M292 M486
M550 M562 M568 M593 M701 M702 M703 M955 M956 M999`, plus `T<n>` — which the
`case` scan below cannot see, because tool selection is matched by a regexp
above the switch rather than by a case label. That is a hole in the
machine-check, not in the mock: a `T` the UI emitted would be executed here and
still be invisible to `mock-parity.test.ts`. Section 1's tables are about the
switch; `T` is described under § 6 with the rest of what the mock models on
purpose.

**Emitted by the UI and NOT executed by the mock** — verified against
`packages/ui/src/control/commands.ts`:

| Code | What it does on the board | On the mock |
|---|---|---|
| `G4` | Dwell | silently no-ops |
| `G29` | Mesh bed probe; writes `heightmap.csv` | silently no-ops |
| `G32` | Bed tramming from `bed.g` | silently no-ops |
| `M37` | Simulation mode | silently no-ops |
| `M80` / `M81` | ATX power on/off | silently no-ops |
| `M84` | Motors off (drops homed state) | silently no-ops |
| `M98` | **Run a macro file** | silently no-ops |
| `M290` | Babystepping | silently no-ops |
| `M400` | Wait for moves to finish | silently no-ops |
| `M997` | Firmware update | silently no-ops |

Each verified live against a running mock, 2026-08-28: every one returns
`{"err":0}` with an empty `rr_reply` — indistinguishable from success.

Consequence for UAT: a control that emits one of these **cannot be verified on
the mock**. The button will look like it worked. Treat a green mock run of the
bed-tram, heightmap, babystepping, ATX, simulation, firmware-update or
**run-macro** surfaces as *untested*, and say so rather than reporting them
exercised. `M98` deserves its own note: the Macros view's whole purpose is
running macro files, and on the mock every run appears to succeed and does
nothing.

This table is machine-checked by `packages/ui/test/mock-parity.test.ts`, which
fails if the mock gains or loses one of these codes without this file being
updated — the doc going stale is the failure mode a prose parity list normally
has, and it is the one thing here that could be prevented by construction.

## 2. Object model

**Served** (`src/snapshot.ts` `createBaseModel`, or a capture via `--snapshot`):
`boards directories fans global heat inputs job ledStrips limits messages move
network sensors spindles state tools volumes`, plus `seqs`, which the mock
**synthesises** — an SBC capture carries none, and `seqs` is standalone-only
(see the `rrf-object-model` skill).

**The real board's own capture** (`captures/duet3-real-2026-07-15/model/`) was
taken with the keys DWC queries: verbose `boards fans global heat inputs job move
network sensors spindles state tools`, and a live `d99fn` projection carrying
`boards fans heat inputs job move sensors seqs spindles state tools`.

**Two firmware lines** (`--firmware 3.6.3` | `3.7.1`, `src/firmware.ts`). The
stored model is DSF-shaped at both. In 3.7.1 mode its shape follows the real
DSF 3.7.1 capture (`captures/om-snapshot-3.7.1-2026-12-08.json`), and what
`rr_model` shows of it follows the RRF 3.7.1 firmware: obsolete fields need
`o`, six `boards[0]` fields need `v`, `boards[0].maxHeaters` is gone, and
kinematics names are the 3.7 ones. Feed hold: `M25.1` makes the status `held`
and stops the job advancing, `M24` releases it back to the status beneath
(a job paused before the hold is still paused), `M25` is refused during it
and `M0` cancels a held job; in 3.6.3 mode `M25.1` answers "Command is not
supported" and changes nothing. Stop and abort (GIT_254, the Shaping screen's
ABORT): in 3.7.1 mode `M25.1 S1` aborts the job with no macro run (status
`idle`, heaters off, axes still homed) and ends any feed hold; in 3.6.3 mode it
is refused like the bare code. The `abort` meta-command ends the print file at
both lines, and is matched only as the lower-case first word of a line.
**Unmeasured on a board, for both codes:** whether `abort` sent from a console
or HTTP stops a move that is already queued or executing (the documentation
says only that it terminates nested macros and the print file, and the
meta-command page is not vendored under `reference/`); what `abort` does to
heaters (the mock turns them off, as it does for every job that ends); the
reply either code gives; `job.lastFileAborted` and `job.lastFileCancelled`
afterwards (the mock reports them as for `M0`); whether `abort` releases a feed
hold that has no job beneath it (the mock leaves it); whether an upper-case
`ABORT` is accepted (the mock ignores it); and whether `M25.1 S1` reaches the
board ahead of a code already running on the same input in standalone mode as
the documentation says it does. **Not modelled for either code:** queued moves
(a console G0/G1 is applied whole when it arrives, so there is never one to
discard), running macros (the mock runs none), and `abort`'s optional message.
**Not modelled in 3.7.1 mode:** jogging during a hold, and the M581 feed-hold trigger;
a heater fault during a hold (the mock pauses the job beneath the hold; what RRF 3.7.1 does is unverified);
`move.motionSystems` in the live (`f`) projection; the other
fields 3.7 flags obsolete (`move.printingAcceleration`, `move.rotation`,
`move.travelAcceleration`, `move.virtualEPos`, `move.workplaceNumber`,
`state.nextTool`, `state.previousTool`, `state.restorePoints`), which are still
shown without `o`; `network.interfaces[].type` becoming verbose-only; and the
smaller `inputs[]` in live responses. **Unverified:** no standalone 3.7.1
`rr_model` capture exists yet — the rr view is built from the changelog and the
RRF source, not from a board's own replies. The mock's `/machine` WebSocket
sends every subscriber the whole stored model. Measured 2026-12-08 on the real
DSF 3.7.1 printer: the first frame of a `/machine` subscription carries
`boards[0].uniqueId`, `firmwareFileName`, `firmwareDate`,
`move.travelAcceleration` and `heat.bedHeaters` with or without
`?verbose=true&obsolete=true`, so the mock's whole-model first frame matches.
Whether later patches keep an obsolete field such as `travelAcceleration`
current after `M204` is not measured (GIT_246). The UI no longer depends on
it: on 3.7 it reads `move.motionSystems[0].travelAcceleration` and never the
obsolete field (GIT_250). `M204 P/T/S` is executed at both lines: it writes
`move.printingAcceleration` / `move.travelAcceleration`, and in 3.7.1 mode
`move.motionSystems[0]` reports the same two numbers, so the mock's obsolete
field always tracks the new one. **Not modelled:** the reply to a bare `M204`
(the mock answers nothing), any limit on the value, and a second motion system
— `M596` is not executed, so `M204` always sets element 0.

**Not served, and not currently read by the UI:** `httpEndpoints`,
`userSessions`, `scanner`. SBC-only keys (`sbc`, `plugins`) are dropped from
captures on purpose — this project targets standalone first, and a key the
standalone board never sends must not appear to work here.

**Unverified:** whether the real 3.6.3 board emits any top-level key absent from
both the capture and the list above. The capture is a snapshot of what DWC asked
for, not proof of the board's full surface. Do not read this section as an
exhaustive statement about the firmware.

## 3. HTTP: the `rr_` dialect

**Full parity on the endpoints the UI uses.** The connector
(`packages/connector/src/`) reaches for `rr_connect rr_disconnect rr_model
rr_gcode rr_reply rr_upload rr_download rr_delete rr_mkdir rr_move rr_filelist
rr_fileinfo rr_thumbnail`, and the mock answers every one, plus `rr_files`.

Behaviours the mock models on purpose, because the real server's scarcity is
what the UI has to survive:

- **503 (firmware busy)** on every nth `rr_model` / `rr_filelist` / `rr_files` —
  `--busy-every <n>`, off by default.
- **Session scarcity** — `--max-sessions` (default 4, matching RRF) and
  `--session-timeout`. Raise them ONLY to work around a known leak during UAT; a
  high cap hides that whole class of bug.
- **Chunked `rr_model`** — `--chunk-size`, default 8 elements per response, so
  the connector's stitching loop is exercised rather than assumed.
- **`rr_reply` expiry** — `--reply-expiry`, default 3000 ms.
- **CRC32 verification on `rr_upload`**, with a bad CRC rejected.

**Not modelled:** the real server's connection ceiling and its behaviour under
genuine socket exhaustion. The mock is a Node HTTP server and will happily accept
more concurrency than a Duet ever would. Load-shaped defects do not show up here.

## 4. HTTP: the DSF (SBC) surface

Served under `--dsf` (`src/dsf.ts`): `machine/connect`, `machine/disconnect`,
`machine/noop`, `machine/model`, `machine/status`, `machine/code`,
`machine/file/*`, `machine/file/move`, `machine/directory/*`,
`machine/fileinfo/*`, and the `/machine` WebSocket push loop.

The connector uses `machine/connect`, `machine/model`, `machine/status` and
`machine/code`, so those are covered. **Not served:** the plugin surface
(`machine/plugins`, `startPlugin`, `systemPackages`) and everything else DSF
exposes for the SBC's own management. The UI does not use them, and a mock that
answered them would invite code that depends on a mode this project targets
second.

**Deployment asymmetry, and it is a real one:** DuetWebServer (Kestrel) neither
compresses on the fly nor serves `.gz` transparently — verified on hardware
2026-07-24, and a `.gz` deploy 404s every asset. The mock does not model asset
serving at all, so **no packaging or compression decision can be validated
here.** See `CLAUDE.md` § Hard constraints.

## 5. Files and the SD card

The virtual SD (`src/files.ts`) seeds `0:/sys` (including `config.g`, `bed.g`,
`homeall.g`, the pause/resume/stop scripts and `dwc-ng-config.json`),
`0:/macros`, `0:/gcodes`, `0:/filaments` (as directories holding their macros,
which is how the real board carries them), `0:/firmware`, `0:/menu`, `0:/www`.

`rr_fileinfo` and `rr_thumbnail` serve real captured metadata, including the
seat-support QOI thumbnail across multiple chunks.

**Not modelled:** free-space and card-full behaviour, write failures mid-upload,
a second volume being unmounted while in use, and file timestamps drifting from
the board's clock. `rr_filelist` DOES report err 1 (unmounted) and err 2
(missing).

## 6. States the mock can present ON PURPOSE

The point of this section: each of these exists because the UI has real
behaviour for the state, and closing an earlier gap would otherwise have made it
unreachable. **Do not remove one to make the default machine tidier.**

| Flag / option | Presents |
|---|---|
| *(default)* | An identified 4-tool, 7-axis toolchanger with a current-version config — the owner's machine |
| `--unidentified` | No `boards[].uniqueId`, no interface MAC: the UI's unidentified path — the identity card's "Not identified" branch, and `nullCanvasKeys`, the in-memory canvas that writes nowhere (verified live 2026-08-28: zero `dwc-ng.m.*` keys in the browser) |
| `--frozen-screen` | A pre-#86 `screens.layouts` override naming a SUBSET of a screen's coded cards, with no tombstones — the state every operator who ever pressed Save was in |
| `--config-version 1` / `2` | A pre-v3 config file on the card, so the migration path a real SD can still carry is reachable live, not only in the parser's own tests |
| `--firmware 3.7.1` | An RRF 3.7.1 board: the 3.7 object model, the 3.7 `rr_model` flag behaviour and the 3.7 M955/M956 form, all at once. Default is 3.6.3 |
| `--snapshot ""` | The bare synthetic Duet 3 Mini 5+ instead of the toolchanger capture: one tool, fewer axes |
| `--state <file>` | State that survives a restart, so a migration has something an older build actually wrote |
| `--busy-every`, `--max-sessions`, `--session-timeout` | A server as scarce as the real one |
| `-s heater-fault`, `-s disconnect`, `-s mid-print`, `-s shaping` | Fault, outage, an active job, and a shaping run with synthesised accelerometer CSVs |

### Tool changes, and the one thing they model

`T<n>` is executed (§ 1), and since #51 it also PARKS THE CARRIAGE: a change
that really changes the tool moves X and Y to the far end of their own declared
travel and leaves them there. `tfree`/`tpre`/`tpost` are not run — the mock has
no macro engine, `M98` is one of § 1's no-ops — so this is a stand-in for the
dock trip, not a simulation of it.

It is deliberately the harder behaviour, and belongs in this section for the
reason the section exists: a mock that left the carriage put would make a
caller that plans its own approach after a change indistinguishable from one
that assumes a tool change is free, and the Shaping Lab's correctness turns on
exactly that. Selecting the tool that is ALREADY active does nothing at all —
no state change, no motion — which is what RRF documents and what lets a caller
skip a redundant `T` and still have a correct restore.

What it does not model is in § 7: how long a change takes, and every way one
can fail.

### Tool offsets: user and machine positions differ

Since #226 an axis's `userPosition` is its `machinePosition` plus the selected
tool's `offsets[<axis index>]`, as on the board (RRF subtracts the offset from
the requested position). `machinePosition` is the one stored number and
`userPosition` is computed from it when read (`src/axisPosition.ts`), so the
two differ whenever a tool with a non-zero offset is selected — on the bundled
toolchanger capture, T0 puts X 40.273 mm apart. With no tool selected they are
equal.

- `G0`/`G1` words are user coordinates. `G28` homes to MACHINE `min`. A tool
  change parks in machine coordinates.
- `G10 P<n> X.. Y..` (and `L1`) sets a tool's offsets and bumps `seqs.tools`.
  `G10 P<n> R.. S..` sets its temperatures, like `M568`.
- NOT modelled: workplace offsets (`G10 L2`/`L20`, `G54`–`G59`,
  `workplaceOffsets`), babystepping, bed compensation and axis mapping — all of
  which also separate the two positions on a real board. `G10` with no `P` and
  no `L` (retract) is a silent no-op.

**Combinations are legal and are the interesting cases** — an unidentified
four-tool machine with a seeded config is one call, and the flags read no state
from each other by design.

### States that are NOT presentable, and should be

Recorded here rather than discovered later. Each is a real UI path with no way
to drive it on the mock today; closing one means a flag, in the shape of the
table above.

- **"Claimed, not adopted"** — an IDENTIFIED machine reading an SD config
  stamped for a DIFFERENT machine. The seed is always stamped for the mock's own
  id, and `--unidentified` does not produce it either: `loadFromMachine` takes
  its `handle === null` branch while unidentified and sets no claim at all
  (`config/store.ts`). This was assumed to fall out of `--unidentified` while
  writing this file, and checking it in a browser is what showed otherwise.
- **A second machine.** Every machine-identity behaviour that involves moving
  between two boards — a layout or profile written for machine A being refused
  on machine B — needs two mocks on two ports and a browser pointed at each in
  turn. Nothing stops that, but no single invocation presents it.
- **An SD card that fills up mid-upload**, and every other write failure (§5).

## 7. What the mock cannot tell you, in one list

Read this before reporting anything as "verified on the mock":

1. Any control emitting `G29 G32 M290 M400 M80 M81 M84 M997` (§1).
2. Anything about asset packaging, compression or `.gz` serving (§4).
3. Anything about real concurrency limits or socket exhaustion (§3).
4. Anything about card-full, write failure, or clock skew (§5).
5. Motion physics: the mock moves axes instantly to their target and does not
   model acceleration, jerk, or a move queue. Timing-dependent UI (progress
   estimation, live position smoothness) behaves better here than on hardware.
6. Whether the real firmware accepts a G-code's exact spelling. The mock parses
   what it was taught; `reference/dwc` and the board are the authorities, per
   `CLAUDE.md`.
7. What a tool change COSTS. The mock changes tools instantly (§ 6); on the real
   changer a `T` is tens of seconds of dock cycle plus whatever `tpost<N>.g`
   waits for, which is the reason the Shaping Lab sends one with a three-minute
   request deadline (`shaping/procedure.ts`, `TOOL_CHANGE_SEND_MS`). A mock run
   cannot tell you whether that ceiling is generous or mean.
8. Whether a tool change can FAIL. The mock's only refusal is a tool the machine
   does not have; a real changer can jam, drop a head, or decline a cold tool.
   A run that survives a tool change here has not been shown to survive one
   there.
