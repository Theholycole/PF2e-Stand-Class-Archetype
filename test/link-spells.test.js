import assert from "node:assert/strict";
import test from "node:test";
import { LINK_SPELLS, missingLinkSpells } from "../scripts/link-spells.js";

test("a stand user gets both link spells", () => {
    for (const f of ["stand-user", "stand-eidolon"]) assert.deepEqual(missingLinkSpells([f]).map((s) => s.slug), ["boost-eidolon", "evolution-surge"]);
});
test("a spell it already has isn't granted twice, and others get nothing", () => {
    assert.deepEqual(missingLinkSpells(["stand-user", "evolution-surge"]).map((s) => s.slug), ["boost-eidolon"]);
    assert.deepEqual(missingLinkSpells(["stand-user", ...LINK_SPELLS.map((s) => s.slug)]), []);
    assert.deepEqual(missingLinkSpells(["fighter"]), []);
});
