import test from "node:test";
import assert from "node:assert/strict";
import { countUp, hitIdOf, isNewUse, lostBetween, messageCost, penaltyStep, raceResult, remaining, spend, takeFrom, togetherSplits, undoHit, within, validSplit } from "../scripts/shared-math.js";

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
test("undoing both hits gives everything back, in either order, whatever happened since", () => {
    const run = (start, raws, undo, since = 0) => {
        const bodies = { a: { raw: raws[0] }, b: { raw: raws[1] } };
        let pool = takeFrom(takeFrom(start, raws[0]), remaining(raws[1], raws[0])), lost = lostBetween(start, pool);
        pool = takeFrom(pool, since);
        const seen = [pool.value + pool.temp];
        for (const who of undo) {
            const { back, lost: left } = undoHit({ before: start, lost }, bodies[who].raw, bodies[who === "a" ? "b" : "a"]);
            pool = within(pool, back); lost = left; delete bodies[who]; seen.push(pool.value + pool.temp);
        }
        return seen;
    };
    const temp = { value: 50, temp: 4, max: 50 }, full = { value: 50, temp: 0, max: 50 };
    assert.deepEqual(run(temp, [10, 20], "ab"), [34, 34, 54]);
    assert.deepEqual(run(temp, [10, 20], "ba"), [34, 44, 54]);
    assert.deepEqual(run(temp, [20, 10], "ab"), [34, 44, 54]);
    assert.deepEqual(run(temp, [80, 60], "ab"), [0, 0, 54]);
    // healed back to full, or hurt again, in between
    assert.deepEqual(run(full, [10, 20], "ab", -20), [50, 50, 50]);
    assert.deepEqual(run(full, [10, 20], "ba", -20), [50, 50, 50]);
    assert.deepEqual(run(full, [10, 20], "ab", 30), [0, 0, 20]);
    // healing: capped, then undone
    assert.deepEqual(run({ value: 40, temp: 0, max: 50 }, [-5, -20], "ba"), [50, 45, 40]);
    assert.deepEqual(run({ value: 40, temp: 0, max: 50 }, [-5, -20], "ab"), [50, 50, 40]);
});
test("attacks this turn: the pair's count, an Autonomous stand's own, a new turn starts again", () => {
    let c = countUp(undefined, "t1");
    c = countUp(c, "t1"); assert.deepEqual(c, { key: "t1", n: 2, away: 0 });
    c = countUp(c, "t1", true); assert.deepEqual(c, { key: "t1", n: 2, away: 1 });
    assert.deepEqual(countUp(c, "t2"), { key: "t2", n: 1, away: 0 });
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
