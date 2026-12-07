// Rewind snapshots (0.5.1): which tokens a rewind moves, and what it changes on each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { feetBetween, restorePlan, selectTokens, usesPerCombat } from "../scripts/rewind-math.js";

const rec = (x, y, extra = {}) => ({ name: "t", x, y, elevation: 0, disposition: 1, hp: 50, temp: 0, dying: 0, unconscious: 0, wounded: 0, ...extra });

test("5-10-5 distance on a 100-px grid", () => {
    assert.equal(feetBetween(rec(0, 0), rec(300, 0), 100), 15);
    assert.equal(feetBetween(rec(0, 0), rec(200, 200), 100), 15);
    assert.equal(feetBetween(rec(0, 0), rec(400, 400), 100), 30);
    assert.equal(feetBetween(rec(0, 0), rec(500, 500), 100), 35);
});

test("Loop rewinds every creature in the snapshot that's still there; newcomers are left alone", () => {
    const snap = { tokens: { a: rec(0, 0), b: rec(100, 0, { disposition: -1 }), gone: rec(0, 0) } };
    const now = { a: rec(200, 0), b: rec(100, 0, { disposition: -1 }), newcomer: rec(0, 0) };
    assert.deepEqual(selectTokens("round", snap, now).sort(), ["a", "b"]);
});

test("Rewind 6 seconds: you, your stand and allies within 30 ft, not foes or far allies", () => {
    const snap = { tokens: { me: rec(0, 0), stand: rec(100, 0), near: rec(600, 0), far: rec(700, 0), foe: rec(100, 100, { disposition: -1 }) } };
    const now = { me: rec(0, 0), stand: rec(900, 0), near: rec(600, 0), far: rec(700, 0), foe: rec(100, 100, { disposition: -1 }) };
    assert.deepEqual(selectTokens("turn", snap, now, { userTokenIds: ["me", "stand"], gridSize: 100 }).sort(), ["me", "near", "stand"]);
});

test("restore puts back position, HP and temp HP; leaves conditions alone unless the drop is undone", () => {
    const then = rec(0, 0, { hp: 40, temp: 5, wounded: 1 });
    const now = rec(300, 100, { hp: 0, temp: 0, dying: 2, unconscious: 1, wounded: 1 });
    assert.deepEqual(restorePlan(then, now), { position: { x: 0, y: 0, elevation: 0 }, hp: 40, temp: 5, conditions: { dying: 0, unconscious: 0 } });
    // wounded gained since the snapshot goes back to its old value
    assert.deepEqual(restorePlan(rec(0, 0, { hp: 30 }), rec(0, 0, { hp: 12, wounded: 1 })).conditions, { wounded: 0 });
    // a creature that was already down at the snapshot keeps its conditions
    assert.deepEqual(restorePlan(rec(0, 0, { hp: 0, dying: 1 }), rec(0, 0, { hp: 0, dying: 3 })).conditions, {});
    // nothing changed: nothing to do
    assert.deepEqual(restorePlan(rec(0, 0), rec(0, 0)), { position: null, hp: null, temp: null, conditions: {} });
});

test("uses per combat", () => {
    assert.equal(usesPerCombat("loop-rewind", 5), 1);
    assert.equal(usesPerCombat("loop-rewind", 13), 2);
    assert.equal(usesPerCombat("rewind-ally", 20), 1);
});
