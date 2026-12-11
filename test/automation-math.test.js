import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../scripts/automation-math.js";

test("Bomb Touch dice and bursts follow the text (3d6 at 5th, 4d6 at 8th–9th, 5d6 at 13th, 6d6 at 17th, 7d6 at 20th)", () => {
    assert.deepEqual([1, 5, 8, 9, 13, 17, 20].map((l) => M.bomb(l).dice), [2, 3, 4, 4, 5, 6, 7]);
    assert.deepEqual([1, 9, 17].map((l) => M.bomb(l).burst), [5, 10, 15]);
    assert.deepEqual([1, 9].map((l) => M.bomb(l).max), [1, 2]);
});

test("Meteor Call reads its table", () => {
    assert.equal(M.meteorDice(1, 5, false), 2);
    assert.equal(M.meteorDice(4, 20, true), 4); // below 5th only the 5-ft square
    assert.equal(M.meteorDice(9, 10, true), 16);
    assert.equal(M.meteorDice(20, 5, true), 48);
    assert.deepEqual([1, 5, 11, 17].map(M.meteorSplash), [1, 2, 3, 4]);
    assert.deepEqual(M.meteorSurge(13, true), { dice: 22, burst: 20 });
    assert.deepEqual([5, 11, 20].map((l) => M.meteorSurge(l).dice), [10, 16, 24]);
    assert.deepEqual([5, 15, 17, 20].map((l) => M.meteorSurge(l, true).dice), [12, 26, 27, 31]);
    assert.deepEqual([3, 7, 11, 15, 19].map((l) => M.meteorDice(l, 5, true)), [4, 28, 36, 39, 48]);
    assert.deepEqual([M.meteorDice(15, 10, true), M.meteorDice(15, 10, false)], [20, 12]);
});

test("damage letters", () => {
    assert.deepEqual([1, 5, 9, 13, 17].map(M.dice.D), [1, 2, 3, 4, 5]);
    assert.deepEqual([1, 7].map(M.dice.C), [2, 5]);
    assert.equal(M.dice.S(9), 10);
    assert.equal(M.virusD(9), "2d6+2");
    assert.equal(M.falseSunDice(1), 1);
    assert.equal(M.falseSunDice(9), 4);
});

test("Card Storage dice by Bulk and cap by level", () => {
    assert.equal(M.cardDamage("L"), "2d4");
    assert.equal(M.cardDamage("6"), "8d6");
    assert.equal(M.cardDamage(5), "6d6");
    assert.deepEqual([1, 5, 9, 13, 17].map(M.cardCap), [1, 3, 4, 6, 12]);
});

test("Iron loss steps", () => {
    assert.deepEqual(M.ironLoss(1).conditions, [["sickened", 1]]);
    assert.deepEqual(M.ironLoss(2).conditions, [["sickened", 1], ["slowed", 1]]);
    assert.equal(M.ironLoss(3).suffocating, true);
});

test("zones: who, how big, and what a failure does", () => {
    assert.equal(M.zoneSpec("aging", 9).radius, 30);
    assert.equal(M.zoneSpec("rage-field", 5).radius, 30);
    assert.deepEqual(M.zoneOutcome("rage-field", 1, 0).conditions, [["frightened", 2]]);
    assert.deepEqual(M.zoneOutcome("rage-field", 5, 1).conditions, [["frightened", 2]]);
    assert.deepEqual(M.zoneOutcome("aging", 1, 1).increase, [["drained", 1, 3]]);
    assert.deepEqual(M.zoneOutcome("aging", 1, 1, { ally: true }).increase, []); // allies only on a critical failure
    assert.deepEqual(M.zoneOutcome("aging", 1, 0, { ally: true }).increase, [["drained", 2, 3]]);
    assert.deepEqual(M.zoneOutcome("mold", 1, 1).conditions, []);
    assert.deepEqual(M.zoneOutcome("mold", 5, 1).conditions, [["prone", 1]]);
});

test("grid: distances, bursts, emanations", () => {
    assert.equal(M.feetFor(1, 1), 5);
    assert.equal(M.feetFor(2, 2), 15);
    assert.equal(M.tokenDistance({ x: 0, y: 0 }, { x: 1, y: 0 }), 5);
    assert.equal(M.tokenDistance({ x: 0, y: 0, w: 2, h: 2 }, { x: 3, y: 0 }), 10);
    // a 5-ft burst on grid point (2,2) covers the four squares around it
    const hits = [];
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) if (M.inBurst(2, 2, { x, y }, 5)) hits.push(`${x},${y}`);
    assert.deepEqual(hits.sort(), ["1,1", "1,2", "2,1", "2,2"]);
    assert.equal(M.inEmanation({ x: 5, y: 5 }, { x: 7, y: 5 }, 10), true);
    assert.equal(M.inEmanation({ x: 5, y: 5 }, { x: 8, y: 5 }, 10), false);
});

test("push and pull", () => {
    assert.deepEqual(M.pushDestination({ x: 5, y: 5 }, { x: 6, y: 5 }, 5), { x: 7, y: 5 });
    assert.deepEqual(M.pushDestination({ x: 5, y: 5 }, { x: 6, y: 6 }, 10), { x: 7, y: 7 }); // 5 + 10 > 10: one diagonal, then stop
    assert.deepEqual(M.pullDestination({ x: 0, y: 0 }, { x: 6, y: 0 }, 20), { x: 2, y: 0 });
    assert.deepEqual(M.pullDestination({ x: 0, y: 0 }, { x: 3, y: 0 }, 20), { x: 1, y: 0 }); // stops adjacent
});

test("Slow Shot's line", () => {
    assert.equal(M.onLine({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }), true);
    assert.equal(M.onLine({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }), false);
});

test("minions: level − 2 Low numbers, limits from the text", () => {
    const z = M.minionStats("invisible-dead", 5);
    assert.equal(z.level, 3);
    assert.equal(z.max, 3);
    assert.equal(z.attack, 10); // Moderate attack for level 3
    const g = M.minionStats("wish-golem", 9, { attack: 18, damageMinus4: "2d8+1", damageType: "bludgeoning" });
    assert.equal(g.attack, 18);
    assert.equal(g.max, 2);
    assert.equal(M.minionStats("storybook", 13, { attack: 25, flat: 6 }).damage, "3d6+6");
    assert.equal(M.minionStats("storybook", 5, { attack: 14, damage: "2d8+4", flat: 4 }).damage, "2d8+4");
    assert.deepEqual([1, 3, 4].map((l) => M.minionStats("storybook", l).damage), ["2d6", "2d6+1", "2d6+3"]);
    assert.deepEqual([1, 5, 9, 13, 17].map(M.wrenchDice), [2, 3, 5, 7, 9]);
    assert.equal(M.minionStats("life-giving", 1).size, "tiny");
    assert.deepEqual([1, 9, 17].map(M.stickerCap), [2, 3, 4]);
    assert.deepEqual(M.limbSticker("legs", 13), { speed: -20 });
});

test("0.5.3: hanging shots, seeking bomb, Shared Fate halves, meteor aura, freeze the air", () => {
    assert.equal(M.hangingGuard(5), null);
    assert.deepEqual(M.hangingGuard(9), { max: 2, seconds: 60, range: 5, offGuard: false });
    assert.equal(M.hangingGuard(13).seconds, 600);
    assert.deepEqual([13, 15, 17, 20].map(M.seekingBombDice), [14, 16, 18, 20]);
    assert.deepEqual([5, 9, 17].map(M.sharedFateHalves), [0, 2, 4]);
    assert.equal(M.meteorAura(13), 19);
    assert.equal(M.freezeAir(1), null);
    assert.equal(M.freezeAir(13).slowedFor, "minute");
    assert.equal(M.freezeAir(9).dice, M.dice.halfS(9));
});

test("0.5.3: entering a square along a move", () => {
    assert.equal(M.entered({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 0 }), true); // passed through
    assert.equal(M.entered({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 1 }), false);
    assert.equal(M.entered({ x: 2, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 0 }), false); // started there
    assert.equal(M.entered({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, 2, 2), true); // a large token's footprint
});

test("0.5.3: reading an ability for the resolve dialog", () => {
    const html = `<p>intro @Check[will|against:stand]{Will}</p><ul><li><strong>1:</strong> 2 actions: @Damage[(1+floor((@actor.level - 1)/4))d6[piercing]] damage (@Check[reflex|against:stand|basic]{basic Reflex}); @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{frightened 1} on a failure, @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{prone}.</li><li><strong>9:</strong> @Damage[2d6[bludgeoning],2d6[fire]] @Check[fortitude|against:stand]{Fortitude} @UUID[Compendium.pf2e.conditionitems.Item.xYTAsEpcJE1Ccni3]{slowed} 1</li><li><strong>13:</strong> @Check[will|against:stand]{Will}</li></ul>`;
    const r = M.parseAbility(html, 9);
    assert.deepEqual(r.checks.map((c) => `${c.save}${c.basic ? "*" : ""}`), ["reflex*", "fortitude"]);
    assert.deepEqual(r.damage.map((d) => d.formula), ["(1+floor((@actor.level - 1)/4))d6[piercing]", "2d6[bludgeoning],2d6[fire]"]);
    assert.deepEqual(r.conditions.map((c) => `${c.slug} ${c.value}`), ["frightened 1", "prone 1", "slowed 1"]);
    assert.deepEqual(M.damageParts("2d6[bludgeoning],(1+floor(3/2))d6[persistent,fire]"), [{ formula: "2d6", type: "bludgeoning" }, { formula: "(1+floor(3/2))d6", type: "persistent,fire" }]);
    assert.equal(M.parseAbility(html, 1).checks.length, 1);
    assert.equal(M.parseAbility("<p>@Check[will|against:stand|basic]{basic Will}</p>", 5).checks[0].basic, true); // no level lines: the whole text
});
