// (12-19, Astra round 2 P5) Overwhelm's origin: a missing or unresolved stand link never falls back to the character
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const A = await import("../scripts/automation.js");
const mk = (type, flags, uuid) => ({ type, uuid, getFlag: (m, k) => flags[k] });

test("resolvedStand: linked stand, the stand itself, never the user for a missing or broken link", () => {
    const stand = mk("npc", { user: "Actor.u" }, "Actor.s");
    const user = mk("character", { stand: "Actor.s" }, "Actor.u");
    globalThis.fromUuidSync = (u) => ({ "Actor.s": stand, "Actor.u": user })[u] ?? null;
    assert.equal(A.resolvedStand(user), stand);
    assert.equal(A.resolvedStand(stand), stand);
    assert.equal(A.resolvedStand(mk("character", {})), null, "no link");
    assert.equal(A.resolvedStand(mk("character", { stand: "Actor.gone" })), null, "unresolved link");
    assert.equal(A.resolvedStand(mk("npc", {})), null, "an unlinked NPC isn't a stand");
});

test("resolvedStand needs a pair that resolves and points both ways, from either sheet (round 3)", () => {
    const stand = { uuid: "Actor.s", type: "npc", getFlag: (m, k) => ({ user: "Actor.u" })[k] };
    const user = { uuid: "Actor.u", type: "character", getFlag: (m, k) => ({ stand: "Actor.s" })[k] };
    globalThis.fromUuidSync = (u) => ({ "Actor.s": stand, "Actor.u": user })[u] ?? null;
    assert.equal(A.resolvedStand(user), stand);
    assert.equal(A.resolvedStand(stand), stand);
    const orphan = { uuid: "Actor.o", type: "npc", getFlag: (m, k) => ({ user: "Actor.gone" })[k] };
    assert.equal(A.resolvedStand(orphan), null, "deleted user");
    const other = { uuid: "Actor.x", type: "npc", getFlag: (m, k) => ({ user: "Actor.u" })[k] };
    assert.equal(A.resolvedStand(other), null, "stand points at a user who points elsewhere");
    const u2 = { uuid: "Actor.u2", type: "character", getFlag: (m, k) => ({ stand: "Actor.s" })[k] };
    globalThis.fromUuidSync = (u) => ({ "Actor.s": stand, "Actor.u": user, "Actor.u2": u2 })[u] ?? null;
    assert.equal(A.resolvedStand(u2), null, "character points at a stand that points elsewhere");
});

test("rollSave passes the origin and incapacitation to PF2e's save, once (round 3)", async () => {
    const calls = [];
    globalThis.game = { ...(globalThis.game ?? {}), pf2e: { Modifier: class {} } };
    const saver = { saves: { fortitude: { roll: async (o) => { calls.push(o); return { degreeOfSuccess: 2 }; } } } };
    const origin = { level: 5 };
    assert.equal(await A.rollSave(saver, "fortitude", 23, { traits: ["incapacitation"], origin }), 2);
    assert.equal(calls[0].origin, origin);
    assert.equal(calls[0].extraRollOptions.filter((o) => o === "item:trait:incapacitation").length, 1);
});
