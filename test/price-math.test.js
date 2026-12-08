// The point calculator (scripts/price-math.js) against the book's step 4 budgets, step 6 prices and the step 14 walkthrough.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DICE, PIECE, PIECES, budget, evaluate, rowPrice } from "../scripts/price-math.js";

test("budgets and shifts", () => {
    assert.deepEqual(budget("A"), { lo: 18, hi: 23 });
    assert.deepEqual(budget("A", { mild: true }), { lo: 19, hi: 24 });  // (the Magic Paintbrush walkthrough)
    assert.deepEqual(budget("C", { strict: true, friendly: true }), { lo: 27, hi: 28 });  // (the top never passes 28)
});

test("table prices by level column", () => {
    const r = (piece, more = {}) => (lv) => rowPrice({ piece, from: 1, ...more }, lv);
    assert.deepEqual([1, 8, 9, 16, 17, 20].map(r("prone")), [11, 11, 19, 19, 25, 25]);
    assert.deepEqual([1, 9, 17].map(r("sickened", { qty: 2 })), [10, 14, 16]);
    assert.equal(r("off-guard", { when: "crit" })(9), 1.5);
    assert.deepEqual([1, 2, 3].map((q) => rowPrice({ piece: "frightened", qty: q, when: "crit" }, 9)), [1, 3.5, 6]);
    assert.equal(r("restrained", { incap: true })(9), 20 * 8 / 17);
    assert.equal(r("controlled", { incap: true })(9), 17.5);
    assert.deepEqual([1, 5, 9, 17].map(r("reach")), [18, 0, -10, -8]);
    assert.equal(r("you-ac", { qty: 2 })(1), 9);
    assert.equal(r("confused")(20), 2);
    assert.equal(r("enfeebled", { minute: true })(5), 8);
    assert.equal(r("off-guard", { minute: true })(5), 4 * 1.4);
    assert.equal(r("off-guard", { targets: 2 })(5), 6);
    assert.equal(r("off-guard", { surge: true })(5), 4 / 3);
    assert.equal(r("off-guard", { setting: "rain" })(5), 4 * 0.15);
    assert.equal(r("off-guard", { when: "success" })(5), 7);
    assert.equal(rowPrice({ piece: "custom", custom: [2, 4, 6] }, 13), 4);
    for (const p of PIECES) assert.ok(Number.isFinite(rowPrice({ piece: p.id, qty: 1 }, 10)), p.id);
});

test("rows count from their level until replaced", () => {
    const row = { piece: "sickened", qty: 1, from: 5, until: 13 };
    assert.deepEqual([1, 5, 9, 13, 17].map((l) => rowPrice(row, l)), [0, 5, 7, 0, 0]);
});

test("defaults' dice by level", () => {
    assert.deepEqual([1, 5, 9, 13, 17, 20].map(DICE.D.at), [1, 2, 3, 4, 5, 5]);
    assert.deepEqual([1, 5, 9, 19].map(DICE.S.at), [2, 6, 10, 20]);
    assert.deepEqual([1, 3, 5].map(DICE.C.at), [2, 3, 4]);
    assert.equal(rowPrice({ piece: "damage-d6", dice: "S", surge: true, from: 5 }, 5), 6);  // (6d6 surge, a third as often)
});

test("evaluate: verdicts from 5th, drops, the fighter line", () => {
    const calc = { tier: "B", type: 71, rows: [
        { piece: "damage-d6", dice: "D", from: 1 },
        { piece: "frightened", qty: 1, from: 1, until: 9 },
        { piece: "frightened", qty: 2, from: 9 },
        { piece: "prone", from: 5, surge: true },
    ] };
    const ev = evaluate(calc);
    assert.deepEqual(ev.budget, { lo: 21, hi: 25 });
    const at = Object.fromEntries(ev.levels.map((l) => [l.level, l]));
    assert.equal(at[1].verdict, "core");
    assert.equal(at[5].total, 6 + 5 + 11 / 3);
    assert.equal(at[5].verdict, "under");
    assert.equal(at[9].total, 3 * 2 + 16 + 19 / 3);  // (D is 3d6 at 9th, 2 points a die)
    assert.equal(at[9].verdict, "over");
    assert.equal(at[9].user, 71 + at[9].total);
    assert.equal(ev.levels.some((l) => l.drop), false);
    const dropped = evaluate({ tier: "B", rows: [{ piece: "prone", from: 5, until: 9 }] });
    assert.equal(dropped.levels.find((l) => l.level === 9).drop, true);
    assert.ok(PIECE.controlled.rough);
});
