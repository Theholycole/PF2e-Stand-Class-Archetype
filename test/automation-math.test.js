import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../scripts/automation-math.js";

test("Bomb Touch dice and bursts follow the 12-17 book (2d6, 3d6 at 4th, 6d6 at 5th, 8d6 at 9th, 9d6 at 19th)", () => {
    assert.deepEqual([1, 3, 4, 5, 8, 9, 13, 17, 18, 19, 20].map((l) => M.bomb(l).dice), [2, 2, 3, 6, 6, 8, 8, 8, 8, 9, 9]);
    assert.deepEqual([1, 9, 17].map((l) => M.bomb(l).bursts), [[5], [5, 10], [5, 10, 15]]); // a choice of burst
    assert.deepEqual([1, 9].map((l) => M.bomb(l).max), [1, 2]);
    assert.deepEqual([5, 8, 9, 18, 19].map(M.creatureBombDice), [18, 18, 24, 24, 27]);
});

test("Meteor Call reads its table", () => {
    assert.equal(M.meteorDice(1, 5, false), 2);
    assert.equal(M.meteorDice(4, 20, true), 4); // below 5th only the 5-ft square
    assert.equal(M.meteorDice(9, 10, true), 16);
    assert.equal(M.meteorDice(20, 5, true), 48);
    assert.deepEqual([1, 5, 11, 17].map(M.meteorSplash), [1, 2, 3, 4]);
    // (12-17 book) square: 18d6 at 5th, 7th and 9th indoors; 26, 26, 28 under open sky
    assert.deepEqual([5, 7, 9, 11, 13, 17].map((l) => M.meteorDice(l, 5, false)), [18, 18, 18, 22, 24, 30]);
    assert.deepEqual([3, 5, 7, 9, 11, 15, 19].map((l) => M.meteorDice(l, 5, true)), [4, 26, 26, 28, 36, 39, 48]);
    assert.deepEqual([M.meteorDice(15, 10, true), M.meteorDice(15, 10, false)], [20, 12]);
    // surge: 9d6, 12d6 at 7th, +2d6 every 2 levels to 24d6; open sky 11, 16, 18 … 31
    assert.deepEqual([5, 7, 9, 11, 13, 19, 20].map((l) => M.meteorSurge(l).dice), [9, 12, 14, 16, 18, 24, 24]);
    assert.deepEqual([5, 7, 15, 17, 20].map((l) => M.meteorSurge(l, true).dice), [11, 16, 26, 27, 31]);
    assert.deepEqual(M.meteorSurge(13, true), { dice: 22, burst: 20 });
    assert.deepEqual([M.meteorSurge(5).burst, M.meteorSurge(5, true).burst, M.meteorSurge(13).burst, M.meteorSurge(13, false, false).burst], [10, 15, 15, 10]);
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
    // (12-17 book) sizes are a choice
    assert.deepEqual(M.zoneSpec("aging", 9).sizes, [20, 30]);
    assert.equal(M.zoneSpec("aging", 9).radius, 20);
    assert.equal(M.zoneSpec("aging", 9, 30).radius, 30);
    assert.equal(M.zoneSpec("aging", 5, 30).radius, 20); // not allowed yet
    assert.equal(M.zoneSpec("aging", 9).sustain, undefined);
    assert.equal(M.zoneSpec("rage-field", 5, 30).radius, 30);
    assert.deepEqual(M.zoneSpec("virus", 17).sizes, [20, 25, 30]);
    assert.deepEqual(M.zoneOutcome("rage-field", 1, 0).conditions, [["frightened", 2]]);
    assert.deepEqual(M.zoneOutcome("rage-field", 5, 1).conditions, [["frightened", 2]]);
    assert.deepEqual(M.zoneOutcome("aging", 1, 1).increase, [["drained", 1, 3]]);
    assert.deepEqual(M.zoneOutcome("aging", 1, 1, { ally: true }).increase, []); // allies only on a critical failure
    assert.deepEqual(M.zoneOutcome("aging", 1, 0, { ally: true }).increase, [["drained", 2, 3]]);
    assert.deepEqual(M.zoneOutcome("mold", 1, 1).conditions, []);
    assert.deepEqual(M.zoneOutcome("mold", 5, 1).conditions, [["prone", 1]]);
    // (12-17 book) Aging: non-allies enfeebled 2 and drained +2 from 5th, enfeebled 3 from 13th; allies at most enfeebled 1
    assert.deepEqual(M.zoneOutcome("aging", 5, 1).conditions, [["fatigued", 1], ["enfeebled", 2]]);
    assert.deepEqual(M.zoneOutcome("aging", 5, 1).increase, [["drained", 2, 3]]);
    assert.deepEqual(M.zoneOutcome("aging", 13, 1).conditions, [["fatigued", 1], ["enfeebled", 3]]);
    assert.deepEqual(M.zoneOutcome("aging", 13, 0, { ally: true }).conditions, [["fatigued", 1], ["enfeebled", 1]]);
    assert.deepEqual(M.zoneOutcome("aging", 17, 0).conditions.map((c) => c[0]), ["fatigued", "enfeebled"]); // slows only when intensified
    assert.deepEqual(M.zoneOutcome("aging", 17, 0, { ally: true, intense: true }).conditions.at(-1), ["slowed", 1]);
    assert.deepEqual([1, 5, 9].map((l) => M.zoneOutcome("mold", l, 1).damage.dice), [1, 4, 6]);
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
    // (12-17 book) the zombie Fist table, Speed 25
    assert.deepEqual([z.attack, z.damage, z.speed], [10, "2d6+7", 25]);
    assert.deepEqual([1, 9, 17, 20].map((l) => M.minionStats("invisible-dead", l).damage), ["1d6", "2d8+12", "4d8+23", "4d8+23"]);
    // the golem table, not the stand's numbers
    const g = M.minionStats("wish-golem", 9, { attack: 18, damageMinus4: "2d8+1", damageType: "bludgeoning" });
    assert.deepEqual([g.attack, g.damage], [16, "2d8+8"]);
    assert.equal(g.max, 2);
    assert.deepEqual([1, 5, 13, 17, 20].map((l) => M.minionStats("wish-golem", l).attack), [4, 12, 24, 32, 36]);
    // the animal's Bite, plus a Stand Strike from 17th
    assert.deepEqual([5, 9, 15].map((l) => M.minionStats("life-giving", l).damage), ["1d6+10", "2d8+13", "3d8+18"]);
    assert.equal(M.minionStats("life-giving", 16).extraStrikes, undefined);
    assert.deepEqual(M.minionStats("life-giving", 19).extraStrikes[0], { strike: "Stand Strike", attack: 32, damage: "4d10+18", damageType: "bludgeoning" });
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
    assert.deepEqual([13, 15, 17, 20].map(M.seekingBombDice), [17, 17, 17, 17]);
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

test("12-17 book: level tables for automated dice", () => {
    assert.deepEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19].map(M.loopBombDice), [1, 2, 8, 10, 11, 17, 19, 27, 31, 34]);
    assert.deepEqual([5, 7, 9, 11, 13, 15, 17, 19].map((l) => M.volleyDice(l)), [12, 14, 16, 20, 24, 28, 32, 36]);
    assert.deepEqual([17, 19].map((l) => M.volleyDice(l, true)), [16, 18]);
    assert.deepEqual([1, 3, 5, 13].map(M.painLinkDice), [1, 2, 7, 10]);
    assert.deepEqual([1, 5, 17].map((l) => M.woundCapDice(l)), [1, 4, 4]);
    assert.deepEqual([17, 19].map((l) => M.woundCapDice(l, true)), [9, 11]);
    assert.deepEqual([1, 5].map(M.woundTempHP), [5, 8]);
    assert.deepEqual([5, 9, 15, 17, 19].map(M.ironSurge), ["3d6+2", "4d6+2", "6d6+2", "7d6+2", "8d6+2"]);
    assert.deepEqual([1, 5, 13, 17].map(M.phaseFlat), [0, 6, 10, 12]);
    assert.deepEqual([5, 7, 9, 11, 13, 15, 17, 19].map(M.phaseSurge), ["5d6+8", "6d6+8", "7d6+8", "8d6+8", "9d6+16", "10d6+16", "11d6+18", "12d6+18"]);
    assert.deepEqual([1, 9].map((l) => M.unfoldDice(l)), [1, 2]);
    assert.deepEqual([9, 13, 17].map((l) => M.unfoldDice(l, true)), [4, 5, 6]);
    assert.deepEqual([4, 5, 13, 17].map((l) => [M.blowsFrightened(l, false), M.blowsFrightened(l, true)]), [[0, 0], [0, 2], [1, 2], [1, 3]]);
    assert.deepEqual([1, 13, 17, 20].map(M.iceRetaliation), [1, 2, 3, 4]);
    assert.deepEqual([1, 4, 5, 13].map(M.slimeRetaliation), [0, 2, 2, 8]);
    assert.deepEqual([5, 7, 19].map(M.bodyReunionDice), [4, 5, 11]);
    assert.deepEqual([1, 9, 17].map((l) => [M.luckCap(l, "bad"), M.luckCap(l, "good")]), [[2, 2], [3, 2], [4, 4]]);
    assert.deepEqual([1, 2, 3, 4].map(M.badLuckPenalty), [{ attack: 1, ac: 0 }, { attack: 1, ac: 1 }, { attack: 2, ac: 1 }, { attack: 2, ac: 2 }]);
    assert.equal(M.FREE_USES["time-skip"](20), 0);
    assert.equal(M.COMBAT_LIMIT["time-skip"](1), 1);
    assert.deepEqual([5, 9].map(M.FREE_USES["erased-moment"]), [0, 1]);
});

// (12-19, Astra review) conditions by degree, removals and mentions apart, durations
test("conditions are sorted by degree and kind", () => {
    const L = (id, label) => `@UUID[Compendium.pf2e.conditionitems.Item.${id}]{${label}}`;
    const html = `<p>Snap Shut: 9d6 slashing (@Check[reflex|against:stand|basic]{basic Reflex}). On a failure, ${L("a", "slowed 1")} until the start of your next turn. On a critical failure, ${L("b", "immobilized")} until the start of your next turn.</p>`;
    const o = conditionOutcomesT(html);
    assert.deepEqual(o.map((x) => [x.slug, x.kind, x.degrees, x.timer]), [["slowed", "apply", [1, 0], "start-user"], ["immobilized", "apply", [0], "start-user"]]);
    const v = conditionOutcomesT(`<p>On a failure, ${L("f", "frightened 1")}. On a critical failure, ${L("f", "frightened 2")} and ${L("o", "off-guard")} for 1 minute.</p>`);
    assert.deepEqual(v.map((x) => [x.slug, x.value, x.degrees]), [["frightened", 1, [1]], ["frightened", 2, [0]], ["off-guard", 1, [0]]]);
    const r = conditionOutcomesT(`<p>Your touch ends ${L("p", "paralyzed")} on an ally. A creature already ${L("s", "slowed")} is immune.</p>`);
    assert.deepEqual(r.map((x) => [x.slug, x.kind]), [["paralyzed", "mention"], ["slowed", "mention"]]);
    const h = conditionOutcomesT(`<p>On a critical hit, the target is ${L("s", "stupefied 2")} for 1 round.</p>`);
    assert.deepEqual(h.map((x) => [x.degrees, x.timer]), [[["crit"], "start-user"]]);
});
import { conditionOutcomes as conditionOutcomesT } from "../scripts/automation-math.js";

test("Overwhelm's burst: 10 ft, 15 ft from 13th", async () => {
    const { overwhelmRadius } = await import("../scripts/automation-math.js");
    assert.deepEqual([7, 12, 13, 20].map(overwhelmRadius), [10, 10, 15, 15]);
});

test("PF2e's labelled strike formula becomes a damage formula", async () => {
    const { strikeFormula } = await import("../scripts/automation-math.js");
    assert.equal(strikeFormula("{2d6 + 3 bludgeoning}"), "(2d6+3)[bludgeoning]");
    assert.equal(strikeFormula("{2d6 + 3 bludgeoning, 1d6 fire, 1d4 persistent fire}"), "{(2d6+3)[bludgeoning],(1d6)[fire],(1d4)[persistent,fire]}");
    assert.equal(strikeFormula("bludgeoning"), null);
});

test("Restore numbers: Mend Wound 1/2/4/5d6, Surge d4s, Close Repair, Reassemble's passives by level", async () => {
    const M = await import("../scripts/automation-math.js");
    assert.deepEqual([1, 8, 9, 12, 13, 16, 17, 20].map(M.mendDice), [1, 1, 2, 2, 4, 4, 5, 5]);
    assert.deepEqual([1, 2, 5, 6, 7, 18].map(M.restoreSurgeDice), [1, 2, 2, 3, 3, 6]);
    assert.equal(M.closeRepairFormula(7), "{(1d6)[healing],(1d4)[healing]}");
    assert.deepEqual(M.reassembleExtras(4), []);
    assert.deepEqual(M.reassembleExtras(7).map((o) => [o.slug, o.degrees]), [["off-guard", [1, 0]]]);
    assert.deepEqual(M.reassembleExtras(9).map((o) => o.slug), ["off-guard", "clumsy"]);
});

test("Reassemble at 7 gives off-guard on a failure as well as a critical failure; at 9 clumsy 1 on both; no duplicate rows", async () => {
    const M = await import("../scripts/automation-math.js");
    const fs = await import("node:fs");
    const html = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/restore-reassemble.json", import.meta.url))).system.description.value;
    const at7 = M.mergeOutcomes(M.conditionOutcomes(html, 7), M.reassembleExtras(7)).filter((o) => o.kind === "apply");
    const og = at7.filter((o) => o.slug === "off-guard");
    assert.equal(og.length, 1);
    assert.deepEqual([...og[0].degrees].sort(), [0, 1]);
    const at9 = M.mergeOutcomes(M.conditionOutcomes(html, 9), M.reassembleExtras(9)).filter((o) => o.kind === "apply");
    assert.deepEqual(at9.find((o) => o.slug === "clumsy").degrees.sort(), [0, 1]);
    assert.equal(at9.find((o) => o.slug === "clumsy").id, "i3OJZU2nk64Df3xm");
});

test("(Astra P4) Accelerated Strike: off-guard against it is a prerequisite; the critical hit's conditions replace the hit's", async () => {
    const M = await import("../scripts/automation-math.js");
    const fs = await import("node:fs");
    const read = (s) => JSON.parse(fs.readFileSync(new URL(`../packs/_source/stand-abilities/${s}.json`, import.meta.url))).system.description.value;
    const o = M.conditionOutcomes(read("accelerate-accelerated-strike"), 7).filter((x) => x.kind === "apply").map((x) => [x.slug, x.value, x.degrees]);
    assert.deepEqual(o, [["off-guard", 1, ["hit"]], ["slowed", 1, ["hit"]], ["stunned", 1, ["crit"]], ["slowed", 2, ["crit"]]]);
    // Snap Shut keeps its critical-only immobilized
    assert.deepEqual(M.conditionOutcomes(read("web-control-snap-shut"), 7).filter((x) => x.slug === "immobilized").map((x) => x.degrees), [[0]]);
});
test("(Astra P4) Cube a Part: one part, Fortitude degrees (value 1 on failure, 2 on critical failure)", async () => {
    const M = await import("../scripts/automation-math.js");
    assert.deepEqual(M.cubeOutcomes("hands").map((o) => [o.slug, o.value, o.degrees]), [["clumsy", 1, [1]], ["clumsy", 2, [0]]]);
    assert.deepEqual(M.cubeOutcomes("head").map((o) => [o.slug, o.value, o.degrees]), [["stupefied", 1, [1]], ["stupefied", 2, [0]]]);
    assert.deepEqual(M.cubeOutcomes("legs").map((o) => [o.slug, o.degrees]), [["prone", [1, 0]]]);
});

test("(Astra P5) Overwhelm tells the next Strike's shared MAP tier", async () => {
    const M = await import("../scripts/automation-math.js");
    assert.match(M.mapGuide(1), /second tier: –5 \(–4 agile\)/);
    assert.match(M.mapGuide(2), /third tier/);
    assert.match(M.mapGuide(null), /next multiple attack penalty tier/);
    assert.equal(M.overwhelmRadius(12), 10);
    assert.equal(M.overwhelmRadius(13), 15);
});

test("(Astra 04) the resolver shows Snap Shut's Speed penalty and follow-on as written", async () => {
    const M = await import("../scripts/automation-math.js");
    const fs = await import("node:fs");
    const h = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/web-control-snap-shut.json", import.meta.url))).system.description.value;
    const s = M.degreeSentences(h);
    assert.equal(s.length, 2);
    assert.match(s[0], /^On a failure, the –10-foot Speed penalty/);
    assert.match(s[1], /immobilized until the start of your next turn, then the penalty for 1 round/);
});

// (12-19, Astra round 2 P4)
test("Strike-like resolver: one roll, a critical hit doubles that target only, a hit stays x1, conditions by result", async () => {
    const M = await import("../scripts/automation-math.js");
    const byDegree = { hit: [["slowed", 1, null]], crit: [["stunned", 1, null], ["slowed", 2, null]] };
    const ctx = { save: null, strike: true, results: { a: "hit", b: "crit" }, byDegree };
    const a = M.genericOutcome(ctx, null, "a"), b = M.genericOutcome(ctx, null, "b");
    assert.equal(a.mult, 1); assert.equal(b.mult, 2);
    assert.deepEqual(a.conditions, [["slowed", 1]]);
    assert.deepEqual(b.conditions, [["stunned", 1], ["slowed", 2]]);
    const saved = M.genericOutcome({ save: "fortitude", strike: false, byDegree: { 1: [["clumsy", 1, null]] } }, 1, "a");
    assert.equal(saved.mult, undefined, "a save's own multiplier is left alone");
});
test("Cube a Part: arms only from 9th, enfeebled 1 / enfeebled 2 + slowed 1 for a round", async () => {
    const M = await import("../scripts/automation-math.js");
    assert.deepEqual(M.cubeParts(8), ["legs", "hands", "head"]);
    assert.deepEqual(M.cubeParts(9), ["legs", "hands", "head", "arms"]);
    assert.deepEqual(M.cubeOutcomes("arms").map((o) => [o.slug, o.value, o.degrees, o.timer]),
        [["enfeebled", 1, [1], "minute"], ["enfeebled", 2, [0], "minute"], ["slowed", 1, [0], "start-user"]]);
});
test("Disassemble Surge: eyes/ears/throat on failure and critical failure, two parts from 17th, throat by hand with the 2-action note before 9th", async () => {
    const M = await import("../scripts/automation-math.js");
    assert.equal(M.surgePartCount(16), 1); assert.equal(M.surgePartCount(17), 2);
    assert.deepEqual(M.surgeOutcomes(["eyes", "ears"]).map((o) => [o.slug, o.degrees]), [["blinded", [1, 0]], ["deafened", [1, 0]]]);
    assert.deepEqual(M.surgeOutcomes(["throat"]), []);
    assert.match(M.surgeNotes(["throat"], 5).join(" "), /2 actions before 9th/);
    assert.doesNotMatch(M.surgeNotes(["throat"], 9).join(" "), /2 actions/);
});

test("round 3: incapacitation from traits or the cost line; distinct Surge parts; Cube text per part", () => {
    assert.deepEqual(M.incapTraits([], "<p><strong>Surge</strong> (1 action, 1 Stand Point; incapacitation): …</p>"), ["incapacitation"]);
    assert.deepEqual(M.incapTraits(["incapacitation"], ""), ["incapacitation"]);
    assert.deepEqual(M.incapTraits([], "a creature immune to incapacitation effects"), []);
    for (const pair of [["eyes", "ears"], ["eyes", "throat"], ["ears", "throat"]]) assert.ok(M.surgePartsOk(pair, 17), pair.join("+"));
    assert.ok(!M.surgePartsOk(["eyes", "eyes"], 17));
    assert.ok(!M.surgePartsOk(["eyes", "ears"], 16), "one part below 17th");
    assert.ok(M.surgePartsOk(["throat"], 16));
    assert.deepEqual(M.surgeOutcomes(["eyes", "ears"]).map((o) => o.slug), ["blinded", "deafened"]);
    assert.ok(M.cubeSentences("legs").join(" ").includes("–20 feet"));
    assert.ok(!M.cubeSentences("hands").join(" ").includes("feet"), "no Speed text beside Hands");
});

test("round 3: otherPart moves a Surge picker off the other's part", () => {
    assert.equal(M.otherPart("eyes"), "ears");
    assert.equal(M.otherPart("ears"), "eyes");
    assert.equal(M.otherPart("throat"), "eyes");
});
