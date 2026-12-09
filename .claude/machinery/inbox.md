
## FILED 2026-09-01T02:33:29Z PRULE 5942f385-b431-4ed9-a34e-c7ab7230cb2b

rule: the test loop shouldn't feed the agent unless there is a failure

(Transcribed by hand on 2026-09-02 during the migration to the machinery plugin. The
automatic capture did not fire under the new hook because this was dictated on
2026-09-01 to the old `RULE:` hook, which wrote it to docs/rule-inbox.md; that file is
now retired. Verbatim text and original stamp/session kept.)

disposition: filed → .claude/rules/test-loop.md § What a test run feeds back

## DISMISSED 2026-09-03T12:18:06Z PRULE d2748bd0-1095-4b4b-a6d4-a6540958dde8

PRULE: the test loop shouldn't feed the agent unless there is a failure

disposition: dismissed: duplicate of 2026-09-01T02:33:29Z, filed 2026-09-03 to .claude/rules/test-loop.md § What a test run feeds back (commit 336a25b); the rule stands, this re-dictation adds nothing to it

## FILED 2026-09-17T20:51:19Z PRULE 56a12759-a8ee-4242-8b64-e31b0cd4e36c

Use GitHub Issues on gnydick/dwc-ng, via the gh CLI. Every work item is a ticket PAIR — a full parent and one child titled 'Context: #N' — per .claude/rules/tracking-work.md.

Note: automatic capture did not fire. This answer was given in plain words in the issue-tracking setup conversation, which asks for no mark, and was recorded by issue-tracking.mjs record-project.

disposition: filed → .claude/rules/project_issue_tracking.md

## FILED 2026-12-09T05:16:40Z PRULE c05bd64a-ef32-4dee-a63a-1790ae6547a6

PRULE: we're now pinning RRF 3.6.3 and 3.7.1 for compatability. Duet generally releases all associated versions of all of the libraries and support based on the RRF release number so we don't have to have any further compatability matrix to track

disposition: filed → .claude/rules/reference-material.md § What counts as reference here

## FILED 2026-12-09T18:02:49Z PRULE c05bd64a-ef32-4dee-a63a-1790ae6547a6

PRULE: whenever we encounter a deprecatation we adopt the replacement immediately

disposition: filed → .claude/rules/architecture.md § Deprecations

## FILED 2026-12-09T18:58:35Z PRULE c05bd64a-ef32-4dee-a63a-1790ae6547a6

PRULE: the design of loading tool scripts should always be that they end up at a safe position for anything, which is how they are designed

disposition: filed → .claude/rules/architecture.md § Machine motion after a tool load
