// (12-19, Astra round 2 P5) Overwhelm's origin: a missing or unresolved stand link never falls back to the character
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const A = await import("../scripts/automation.js");
const mk = (type, flags) => ({ type, getFlag: (m, k) => flags[k] });

test("resolvedStand: linked stand, the stand itself, never the user for a missing or broken link", () => {
    const stand = mk("npc", { user: "Actor.u" });
    const user = mk("character", { stand: "Actor.s" });
    globalThis.fromUuidSync = (u) => (u === "Actor.s" ? stand : null);
    assert.equal(A.resolvedStand(user), stand);
    assert.equal(A.resolvedStand(stand), stand);
    assert.equal(A.resolvedStand(mk("character", {})), null, "no link");
    assert.equal(A.resolvedStand(mk("character", { stand: "Actor.gone" })), null, "unresolved link");
    assert.equal(A.resolvedStand(mk("npc", {})), null, "an unlinked NPC isn't a stand");
});
