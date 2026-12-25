import test from "node:test";
import assert from "node:assert/strict";
import { hitIdOf, messageCost, penaltyStep, remaining, sameUse, spend, togetherSplits, validSplit } from "../scripts/shared-math.js";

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
test("a use lasts for the turn, 10 minutes outside an encounter, 5 seconds for a plain number", () => {
    assert.equal(sameUse({ at: 0, turn: "c.1.0" }, { turn: "c.1.0", now: 9e9 }), true);
    assert.equal(sameUse({ at: 0, turn: "c.1.0" }, { turn: "c.1.1", now: 1 }), false);
    assert.equal(sameUse({ at: 0, turn: null }, { now: 599999 }), true);
    assert.equal(sameUse({ at: 0, turn: null }, { now: 600001 }), false);
    assert.equal(sameUse({ at: 0, turn: "c.1.0" }, { turn: "c.1.0", now: 6000, plain: true }), false);
    assert.equal(sameUse(undefined, { now: 0 }), false);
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
