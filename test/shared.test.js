import test from "node:test";
import assert from "node:assert/strict";
import { hitIdOf, isNewUse, messageCost, penaltyStep, raceResult, remaining, spend, takeFrom, togetherSplits, undoShortfall, validSplit } from "../scripts/shared-math.js";

test("one effect on both bodies counts once, the greater amount", () => {
    assert.equal(remaining(12, 10), 2);
    assert.equal(remaining(10, 12), 0);
    assert.equal(remaining(10, 0), 10);
    assert.equal(remaining(-8, -5), -3);
    assert.equal(remaining(-5, -8), 0);
    assert.equal(remaining(10, -5), 10);   // damage and healing never cancel
});
test("the effect id is read from the roll's parts, a plain number has none", () => {
    assert.equal(hitIdOf({ instances: [{ options: {} }, { options: { k: "a" } }] }, "k"), "a");
    assert.equal(hitIdOf({ options: { k: "b" } }, "k"), "b");
    assert.equal(hitIdOf(7, "k"), null);
    assert.equal(hitIdOf({ instances: [] }, "k"), null);
});
test("a body hit again by the same effect starts a new use", () => {
    assert.equal(isNewUse(undefined, "a"), false);
    assert.equal(isNewUse({ b: { raw: 5 } }, "a"), false);
    assert.equal(isNewUse({ a: { raw: 5 }, b: { raw: 5 } }, "a"), true);
});
test("temporary Hit Points go first, whichever body is hit first", () => {
    const pool = { value: 50, temp: 5, max: 50 };
    assert.deepEqual(takeFrom(pool, 10), { value: 45, temp: 0, max: 50 });
    assert.deepEqual(takeFrom(takeFrom({ value: 50, temp: 10, max: 50 }, 5), remaining(10, 5)), { value: 50, temp: 0, max: 50 });
    assert.deepEqual(takeFrom({ value: 40, temp: 3, max: 50 }, -20), { value: 50, temp: 3, max: 50 });
});
test("undoing one hit leaves what the other body's own result does", () => {
    // stand 10, then user 20 (10 more): undoing the stand's leaves the user's 20
    assert.equal(undoShortfall({ raw: 10, applied: 10 }, { raw: 20, applied: 10 }), 10);
    assert.equal(undoShortfall({ raw: 20, applied: 20 }, { raw: 10, applied: 0 }), 10);
    assert.equal(undoShortfall({ raw: 10, applied: 10 }, undefined), 0);
});
test("two clients hitting both bodies at once end at the greater hit", () => {
    const before = { value: 60, temp: 0, max: 60 };
    assert.deepEqual(raceResult({ raw: 10, credit: 0, before }, { raw: 20, credit: 0, before }), { value: 40, temp: 0, max: 60 });
    assert.equal(raceResult({ raw: 10, credit: 0, before }, { raw: 20, credit: 10, before }), null);
});
test("the shared penalty only ever asks to raise the one picked", () => {
    assert.equal(penaltyStep(0, 0), null);
    assert.equal(penaltyStep(1, 0), 1);
    assert.equal(penaltyStep(1, 1), null);
    assert.equal(penaltyStep(5, 1), 2);
    assert.equal(penaltyStep(2, 2), null);
    assert.equal(penaltyStep(2, undefined), null);
});
test("Act Together's splits", () => {
    assert.deepEqual(togetherSplits().map((s) => `${s.you}/${s.stand}=${s.cost}`), ["1/1=1", "2/1=2", "1/2=2", "3/1=3", "1/3=3"]);
    assert.equal(validSplit(2, 2, false), null);
    assert.equal(validSplit(2, 2, true).cost, 3);
    assert.equal(validSplit(3, 3, true), null);
});
test("spending stays within what each body was given", () => {
    const state = { you: 2, stand: 1, done: { you: 1, stand: 0 } };
    assert.deepEqual(spend(state, "you", 3), { you: 2, stand: 0 });
    assert.deepEqual(spend(state, "stand", -1), { you: 1, stand: 0 });
});
test("what a chat message spends", () => {
    assert.deepEqual(messageCost({ type: "attack-roll", itemType: "melee" }), { n: 1, activity: false });
    assert.equal(messageCost({ type: "attack-roll", itemType: "melee", inActivity: true }), null);
    assert.equal(messageCost({ type: "attack-roll", itemType: "melee", reroll: true }), null);
    assert.deepEqual(messageCost({ type: null, itemType: "action", actions: 2, text: "Make two Strikes." }), { n: 2, activity: true });
    assert.equal(messageCost({ type: null, itemType: "action", actions: null }), null);
    assert.equal(messageCost({ type: "damage-roll", itemType: "action", actions: 1 }), null);
    assert.deepEqual(messageCost({ type: "spell-cast", itemType: "spell", actions: 2 }), { n: 2, activity: true });
});
