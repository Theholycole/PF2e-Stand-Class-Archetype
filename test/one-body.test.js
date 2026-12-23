// (Cole 12-23) a Suicidal stand is its user: one sheet, one token, one place in the initiative order
import { test } from "node:test";
import assert from "node:assert/strict";
import { standStats } from "../scripts/stand-math.js";
import { NOT_ONE_BODY, STRIKE_SLUGS, boostRules, halfHealed, isOneBodyType, oneBodyRules } from "../scripts/one-body-math.js";
import { firstMatch } from "../scripts/reminder-math.js";
import { repairGrants } from "../scripts/grant-repair-math.js";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const { isOneBody } = await import("../scripts/one-body.js");
const { resolvedStand } = await import("../scripts/automation.js");

const build = { type: "suicidal-stand", key: "str", size: "med", grades: { power: "B", speed: "A", range: "D", durability: "A", precision: "C", potential: "E" }, primary: { name: "Claw", damageType: "slashing", form: "forceful" }, secondary: { name: "Grasp", damageType: "bludgeoning" }, boosts: {} };
const rulesAt = (level, over = {}, opts = {}) => { const b = { ...build, ...over }; const s = standStats({ ...b, level }); return { s, rules: oneBodyRules(b, s, opts) }; };
const char = ({ feats = [], flags = {}, type = "character" }) => ({ type, uuid: "Actor.c", itemTypes: { feat: feats.map((slug) => ({ system: { slug, traits: { otherTags: /-stand$/.test(slug) ? ["stand-type"] : [] } } })) }, getFlag: (m, k) => flags[k] });

test("one body: the sheet's stand type decides; without one, the saved build's; never an NPC", () => {
    assert.equal(isOneBody(char({ feats: ["suicidal-stand"] })), true);
    assert.equal(isOneBody(char({ feats: ["colony-stand"], flags: { build } })), false, "retyped on the sheet: a separate stand again");
    assert.equal(isOneBody(char({ flags: { build } })), true);
    assert.equal(isOneBody(char({ feats: ["useless-stand"] })), false);
    assert.equal(isOneBody(char({ feats: ["suicidal-stand"], type: "npc" })), false);
    assert.equal(isOneBody(null), false);
    assert.equal(isOneBodyType("suicidal-stand"), true);
});
test("one body: never the eidolon or minion trait (PF2e keeps both out of the initiative order)", () => {
    for (const lv of [1, 7, 13, 20]) {
        const traits = rulesAt(lv).rules.filter((r) => r.key === "ActorTraits").flatMap((r) => r.add);
        assert.deepEqual(traits, ["stand"]);
    }
});
test("one body: both Strikes carry the stand's attack and damage, on themselves only, with separate modifier slugs", () => {
    for (const lv of [1, 5, 7, 15, 20]) {
        const { s, rules } = rulesAt(lv);
        const strikes = rules.filter((r) => r.key === "Strike");
        assert.deepEqual(strikes.map((r) => r.slug), STRIKE_SLUGS);
        const flats = rules.filter((r) => r.key === "FlatModifier");
        STRIKE_SLUGS.forEach((slug, i) => {
            const on = (sel) => flats.filter((r) => r.selector === sel && r.predicate?.includes(`item:slug:${slug}`)).map((r) => r.value);
            assert.deepEqual(on("strike-attack-roll"), [s.strikes[i].bonus]);
            assert.equal(`${strikes[i].damage.base.dice}${strikes[i].damage.base.die}+${on("strike-damage")[0]}`, s.strikes[i].damage);
        });
        const slugs = flats.map((r) => r.slug).filter(Boolean);
        assert.equal(new Set(slugs).size, slugs.length, "PF2e keeps one of two modifiers that share a slug");
        for (const r of rules.filter((r) => r.key === "AdjustModifier")) assert.ok(r.suppress && r.predicate?.length, "the character's own weapons keep their numbers");
    }
});
test("one body: the guard is always on, and resistance, initiative, size and element traits follow the build", () => {
    const { s, rules } = rulesAt(7, {}, { traits: ["fire"], size: "sm" });
    const ac = rules.find((r) => r.selector === "ac");
    assert.deepEqual([ac.value, ac.type, ac.predicate], [2, "circumstance", undefined]);
    assert.equal(rules.find((r) => r.selector === "initiative").value, 2);
    assert.equal(rules.find((r) => r.key === "Resistance").value, s.resistance);
    assert.equal(rules.find((r) => r.key === "CreatureSize").value, "med");
    assert.ok(rules.filter((r) => r.key === "Strike").every((r) => r.traits.includes("fire")));
    assert.equal(rulesAt(7, {}, { size: "med" }).rules.some((r) => r.key === "CreatureSize"), false);
});
test("one body: Boost Eidolon reaches only the stand's Strikes", () => {
    const [r] = boostRules();
    assert.deepEqual(r.predicate, [{ or: STRIKE_SLUGS.map((s) => `item:slug:${s}`) }]);
});
test("one body: a trigger on 'your stand' is a trigger on you", () => {
    const hit = [{ on: "attack", outcome: "hit", who: ["stand"] }], by = [{ on: "attack", outcome: "hit", by: "stand" }];
    const onMe = { kind: "attack", outcome: "success", targetRole: "self", attackerRole: "enemy", targetDist: { self: 0, stand: 0 } };
    const mine = { kind: "attack", outcome: "success", targetRole: "enemy", attackerRole: "self" };
    assert.ok(firstMatch(hit, onMe, { oneBody: true, standToSelf: 0 }));
    assert.equal(firstMatch(hit, onMe, { standToSelf: 5 }), null, "a separate stand: only the stand");
    assert.ok(firstMatch(by, mine, { oneBody: true, standToSelf: 0 }));
    assert.equal(firstMatch(by, mine, {}), null);
});
test("one body: abilities act from the character, even with a stale link to an old stand actor", () => {
    const c = char({ feats: ["suicidal-stand"], flags: { stand: "Actor.old" } });
    globalThis.fromUuidSync = () => { throw new Error("the old stand is never looked up"); };
    assert.equal(resolvedStand(c), c);
});
test("one body: the grant repair doesn't bring Manifest Stand back", () => {
    const granter = { _id: "g", system: { rules: [{ key: "GrantItem", uuid: "X.manifest", flag: "manifestStand" }] }, flags: { pf2e: { itemGrants: { manifestStand: { id: "gone" } } } } };
    assert.equal(repairGrants(granter, [], () => "manifest-stand", () => NOT_ONE_BODY.includes("manifest-stand")), null);
    assert.equal(repairGrants(granter, [], () => "manifest-stand").create.length, 1);
});
test("one body: healing from others is halved, your own isn't, and a card aimed at someone else says nothing", () => {
    const b = [{ id: "a", name: "Anubis" }, { id: "n", name: "Notorious" }];
    assert.deepEqual(halfHealed(b, { healer: "cleric" }).map((x) => x.id), ["a", "n"]);
    assert.deepEqual(halfHealed(b, { healer: "a" }).map((x) => x.id), ["n"]);
    assert.deepEqual(halfHealed(b, { healer: "cleric", target: "n" }).map((x) => x.id), ["n"]);
    assert.deepEqual(halfHealed(b, { healer: "cleric", target: "fighter" }), []);
    assert.deepEqual(halfHealed([], {}), []);
});
