// GIT_198 — the config file's uploader accepts only a document minted by the
// merge (config/saveDocument.ts). Kept in its own file so the behaviour tests
// in config-save-merge.test.ts do not depend on this module existing.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Connector } from "@dwc-ng/connector";
import { uploadConfigDocument } from "../src/config/saveDocument.ts";

test("a hand-built document is not something the uploader accepts", () => {
	// Compile-time pin (tsc -b checks test/): if ConfigDocument ever becomes
	// forgeable, the directive below is unused and the typecheck fails.
	const forge = (conn: Connector): Promise<void> =>
		// @ts-expect-error a ConfigDocument is minted only by the merge
		uploadConfigDocument(conn, { text: "{}" });
	assert.equal(typeof forge, "function");
});
