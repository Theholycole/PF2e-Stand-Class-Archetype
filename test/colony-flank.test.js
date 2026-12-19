// Colony Stand, Many Hands: flanking from inside an enemy's space. One exception in PF2e's opposite-sides test, for the target whose
// space a Colony stand token shares; everything else goes to PF2e's own geometry.
import { test } from "node:test";
import assert from "node:assert/strict";

const MOD = "pf2e-stand-class-archetype";
let readyFns = [];
globalThis.Hooks = { on() {}, once(k, f) { if (k === "ready") readyFns.push(f); }, off() {} };
const actors = new Map();
globalThis.fromUuidSync = (u) => actors.get(u) ?? null;
globalThis.canvas = { grid: { size: 100 } };
let origCalls = 0;
class Token { onOppositeSides() { origCalls++; return "original"; } }
globalThis.CONFIG = { Token: { objectClass: Token } };
const C = await import("../scripts/colony-flank.js");
C.registerColonyFlank();
for (const f of readyFns) f();

const actor = (uuid, flags = {}, feats = []) => { const a = { uuid, flags, getFlag: (m, k) => flags[k], itemTypes: { feat: feats.map((slug) => ({ system: { slug } })) } }; actors.set(uuid, a); return a; };
const user = actor("Actor.u", { build: { type: "colony-stand" } });
const other = actor("Actor.o", { build: { type: "suicidal-stand" } });
const colonyActor = actor("Actor.cs", { user: "Actor.u" });
const plainStand = actor("Actor.ps", { user: "Actor.o" });
const tok = (a, x, y, { w = 1, z = 0 } = {}) => ({ actor: a, document: { x: x * 100, y: y * 100, width: w, height: w, elevation: z, _source: { x: x * 100, y: y * 100, width: w, height: w, elevation: z } } });

test("Colony: a Colony stand token inside the target's space counts as opposite (both argument orders); the real geometry decides everything else", () => {
    const p = new Token(), foe = tok(actor("Actor.f"), 5, 5), ally = tok(actor("Actor.a"), 4, 5);
    const inside = tok(colonyActor, 5, 5);
    assert.equal(p.onOppositeSides(ally, inside, foe), true, "ally attacks, Colony inside");
    assert.equal(p.onOppositeSides(inside, ally, foe), true, "Colony attacks from inside");
    origCalls = 0;
    // Colony next to the target (not inside): PF2e's own geometry
    assert.equal(p.onOppositeSides(ally, tok(colonyActor, 6, 6), foe), "original");
    // a non-Colony stand inside the target: PF2e's own geometry
    assert.equal(p.onOppositeSides(ally, tok(plainStand, 5, 5), foe), "original");
    // the Colony inside a different enemy: no exception for this target
    // (the Colony shares the square of another enemy at 6,5, next to this target)
    assert.equal(p.onOppositeSides(ally, tok(colonyActor, 6, 5), foe), "original");
    // vertical: inside the square but 30 ft above the target
    assert.equal(p.onOppositeSides(ally, tok(colonyActor, 5, 5, { z: 30 }), foe), "original");
    assert.equal(origCalls, 4);
    // a Large target: the Colony in any of its squares
    const big = tok(actor("Actor.L"), 5, 5, { w: 2 });
    assert.equal(p.onOppositeSides(ally, tok(colonyActor, 6, 6), big), true);
    // a user's feature when no build is recorded
    const u2 = actor("Actor.u2", {}, ["colony-stand"]), cs2 = actor("Actor.cs2", { user: "Actor.u2" });
    assert.equal(C.isColonyStand(cs2), true);
    assert.equal(C.isColonyStand(user), false, "the user isn't the stand");
    assert.equal(C.isColonyStand(other), false);
});

test("Colony: the patch is installed once and keeps PF2e's original for every other case", () => {
    for (const f of readyFns) f();
    const p = new Token();
    origCalls = 0;
    assert.equal(p.onOppositeSides(tok(actor("Actor.x"), 1, 1), tok(actor("Actor.y"), 3, 1), tok(actor("Actor.z"), 2, 1)), "original");
    assert.equal(origCalls, 1, "not wrapped twice");
});
