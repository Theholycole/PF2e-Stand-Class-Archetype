import { test } from "node:test";
import assert from "node:assert/strict";
import { runeRules, standRunes } from "../scripts/stand-runes-math.js";

const wraps = { name: "Handwraps", slug: "handwraps-of-mighty-blows", type: "equipment", runes: { potency: 2, striking: 1, property: ["flaming", "ghost-touch"] }, invested: true, worn: true };
const sword = { name: "Longsword", slug: "longsword", type: "weapon", runes: { potency: 1, striking: 2, property: [] }, held: true };
const armor = { name: "Chain", slug: "chain-mail", type: "armor", runes: { potency: 1, resilient: 2 }, worn: true };

test("nothing magic: no effect", () => assert.equal(standRunes({ items: [{ type: "armor", worn: true, runes: {} }] }), null));
test("invested handwraps win over a held weapon; armor gives AC and saves", () => {
    const b = standRunes({ items: [wraps, sword, armor] });
    assert.deepEqual([b.attack, b.striking, b.ac, b.saves, b.strikeSource], [2, 1, 1, 2, "Handwraps"]);
    assert.deepEqual(b.energy, [["fire", "d6", "flaming"]]);
    assert.deepEqual(b.otherRunes, ["ghost-touch"]);
});
test("handwraps not invested: the held weapon is shared", () => {
    const b = standRunes({ items: [{ ...wraps, invested: false }, sword] });
    assert.deepEqual([b.attack, b.striking, b.strikeSource], [1, 2, "Longsword"]);
});
test("bands of force beat a weaker armor", () => {
    const b = standRunes({ items: [armor, { name: "Bands", slug: "bands-of-force-greater", type: "equipment", invested: true, worn: true, runes: {} }] });
    assert.deepEqual([b.ac, b.saves], [2, 2]);
});
test("rules: potency, striking dice, forceful per die, energy, AC, saves", () => {
    const f = [{ key: "FlatModifier", selector: ["p-damage"], slug: "forceful-second", type: "circumstance", value: 1, predicate: ["stand-forceful-second"] }];
    const r = runeRules(standRunes({ items: [wraps, armor] }), f);
    assert.ok(r.some((x) => x.selector === "strike-attack-roll" && x.value === 2));
    assert.ok(r.some((x) => x.key === "DamageDice" && x.override?.diceNumber === 2));
    assert.ok(r.some((x) => x.key === "RollOption" && x.option === "stand-dice:2"));
    assert.ok(r.some((x) => x.slug === "forceful-second-dice" && x.value === 2 && x.selector[0] === "p-damage"));
    assert.ok(r.some((x) => x.damageType === "fire"));
    assert.ok(r.some((x) => x.selector === "ac" && x.value === 1) && r.some((x) => x.selector === "saving-throw" && x.value === 2));
});
