// (Cole 12-23) a Suicidal stand is its user: one sheet, one token, one place in the initiative order
import { test } from "node:test";
import assert from "node:assert/strict";
import { standStats } from "../scripts/stand-math.js";
import { NOT_ONE_BODY, STRIKE_SLUGS, boostRules, halfHealed, isOneBodyType, oneBodyRules, pairState } from "../scripts/one-body-math.js";
import { firstMatch } from "../scripts/reminder-math.js";
import { repairGrants } from "../scripts/grant-repair-math.js";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const { convertOneBody, hasOneBody, isOneBody, leaveOneBody, retireStand, saveBuild, syncOneBody } = await import("../scripts/one-body.js");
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
test("one body: Power A+ goes down one grade (to A) when a sub-stand is out", () => {
    const b = { ...build, grades: { power: "A", speed: "C", range: "D", durability: "B", precision: "C", potential: "E" }, primary: { name: "Claw", damageType: "slashing", form: "maneuver" } };
    for (const type of ["suicidal-stand", "automatic-stand"]) {
        const plain = standStats({ ...b, type, level: 20 }).power, plus = standStats({ ...b, type, level: 20, apex: "power" }).power;
        assert.deepEqual([plain.die, plain.dieDown, plus.die, plus.dieDown], [10, 8, 12, 10], type);
    }
});

/* ---------- conversion and restoration with a server that can refuse (Astra 12-23) ---------- */
const MOD = "pf2e-stand-class-archetype";
let nextId = 0;
function sheet(uuid, { type = "character", feats = ["suicidal-stand"], actions = [], flags = {}, isOwner = true } = {}) {
    const a = { uuid, id: uuid, name: uuid, type, documentName: "Actor", level: 9, isOwner, flags, refuse: {}, _source: { system: { traits: { size: { value: "med" } } } }, items: [] };
    const wrap = (d) => ({ ...structuredClone(d), id: `i${nextId++}`, slug: d.system?.slug, getFlag: (m, k) => d.flags?.[MOD]?.[k], toObject: () => structuredClone(d),
        async update(u) { if (a.refuse.update) return; this.system = { ...this.system, rules: u["system.rules"] }; (d.flags[MOD]).oneBody = u[`flags.${MOD}.oneBody`]; } });
    a.items.push(...feats.map((slug) => wrap({ type: "feat", system: { slug, traits: { otherTags: /-stand$/.test(slug) ? ["stand-type"] : [] } } })), ...actions.map((slug) => wrap({ type: "action", name: slug, system: { slug } })));
    Object.defineProperty(a, "itemTypes", { get: () => ({ feat: a.items.filter((i) => i.type === "feat") }) });
    a.getFlag = (m, k) => flags[k];
    a.setFlag = async (m, k, v) => { if (a.refuse.flag === k) return; flags[k] = structuredClone(v); };
    a.unsetFlag = async (m, k) => { if (a.refuse.unset === k) return null; delete flags[k]; };
    a.update = async (u) => { if (a.refuse.update) return null; for (const [k, v] of Object.entries(u)) flags[k.split(".").pop()] = structuredClone(v); };
    a.createEmbeddedDocuments = async (_k, docs) => { if (a.refuse.create?.(docs[0])) return []; a.items.push(...docs.map(wrap)); if (a.refuse.throwAfter) throw new Error("late"); return docs; };
    a.deleteEmbeddedDocuments = async (_k, ids) => { if (a.refuse.delete) return []; a.items = a.items.filter((i) => !ids.includes(i.id)); };
    return a;
}
function table() {
    const told = [];
    globalThis.foundry = { utils: { mergeObject: (x, y) => ({ ...x, ...y }), escapeHTML: (x) => x } };
    globalThis.ChatMessage = { create: async (d) => told.push(d.content), getWhisperRecipients: () => [{ id: "gm" }] };
    const body = { toObject: () => ({ type: "action", name: "Ghostly Stand Body", system: { slug: "ghostly-stand-body" }, flags: {} }) };
    globalThis.game = { scenes: [], combats: [], packs: { get: () => ({ getIndex: async () => [{ _id: "b", system: { slug: "ghostly-stand-body" } }], getDocument: async () => body }) } };
    return told;
}
const slugs = (a) => a.items.filter((i) => i.type === "action").map((i) => i.slug).sort();
const THREE = ["act-together", "manifest-stand", "share-senses"];

test("one body: a stale link to someone else's stand: its build isn't copied, it isn't touched, and nobody is told to delete it", async () => {
    const told = table(), theirs = { ...build, key: "dex" };
    const b = sheet("B", { type: "npc", flags: { user: "Actor.B", build: theirs } }), a = sheet("A", { flags: { stand: "B", build } });
    assert.equal(await convertOneBody(a, b), "foreign");
    assert.deepEqual([a.flags.build.key, a.flags.stand, b.flags.user], ["str", undefined, "Actor.B"]);
    assert.match(told[0], /belongs to someone else/); assert.doesNotMatch(told[0], /delete/);
    assert.deepEqual([pairState("A", null), pairState("A", { type: "npc", user: "A" }), pairState("A", { type: "npc", user: null }), pairState("A", { type: "character", user: "A" })], ["none", "match", "loose", "foreign"]);
});
test("one body: a player who can't edit the old actor leaves both links; the GM finishes with the player's newer build", async () => {
    const told = table(), st = sheet("S", { type: "npc", isOwner: false, flags: { user: "A", build: { ...build, key: "dex" } } }), a = sheet("A", { flags: { stand: "S", build } });
    assert.equal(await retireStand(a, st), "waiting");
    assert.deepEqual([a.flags.stand, st.flags.user, told.length], ["S", "A", 0]);
    st.isOwner = true;
    assert.equal(await convertOneBody(a, st), "retired");
    assert.deepEqual([a.flags.build.key, a.flags.stand, st.flags.user, a.flags.oneBodyWaiting], ["str", undefined, undefined, undefined]);
    assert.match(told[0], /not deleted/);
});
test("one body: a refused or failed write never retires the old actor or loses an action; the next login finishes it", async () => {
    for (const refuse of [{ create: (d) => d.type === "effect" }, { create: (d) => d.type === "action" }, { flag: "oneBodyRemoved" }, { throwAfter: true }, { update: true }, { flag: "oneBodyWaiting" }, { delete: true }]) {
        const told = table(), st = sheet("S", { type: "npc", flags: { user: "A", build } }), a = sheet("A", { actions: THREE, flags: { stand: "S", build } });
        a.refuse = refuse;
        await assert.rejects(() => convertOneBody(a, st));
        assert.deepEqual([a.flags.stand, st.flags.user, told.length], ["S", "A", 0], "still linked");
        if (refuse.flag !== "oneBodyWaiting") assert.ok(THREE.every((s) => slugs(a).includes(s)), "its actions are still there");
        a.refuse = {};
        assert.equal(await convertOneBody(a, st), "retired");
        assert.deepEqual([slugs(a), a.items.filter((i) => i.type === "effect").length], [["ghostly-stand-body"], 1]);
    }
});
test("one body: the way back restores the actions first and keeps every copy that wasn't restored", async () => {
    table();
    const a = sheet("A", { actions: THREE, flags: { build } });
    await syncOneBody(a, build);
    a.refuse = { create: () => true };
    await assert.rejects(() => leaveOneBody(a));
    assert.equal(a.flags.oneBodyRemoved.length, 3); assert.equal(hasOneBody(a), true);
    a.refuse = { throwAfter: true };
    await assert.rejects(() => leaveOneBody(a));
    a.refuse = {};
    await leaveOneBody(a);
    assert.deepEqual([slugs(a), a.flags.oneBodyRemoved, a.items.filter((i) => i.type === "effect").length, hasOneBody(a)], [THREE, undefined, 0, false]);
});
test("one body: a refused build or handoff changes nothing, and the player's newer build always wins later", async () => {
    table();
    const old = { ...build, key: "str" }, mine = { ...build, key: "dex" };
    const st = sheet("S", { type: "npc", isOwner: false, flags: { user: "A", build: old } }), a = sheet("A", { flags: { stand: "S", build: old } });
    a.refuse = { update: true };
    await assert.rejects(() => saveBuild(a, mine, st));
    assert.deepEqual([a.flags.build.key, a.flags.oneBodyWaiting], ["str", undefined]);
    a.refuse = {};
    await saveBuild(a, mine, st);
    // the last note is refused: the build and the actor it replaces are already on record
    a.refuse = { flag: "oneBodyWaiting" };
    await syncOneBody(a, mine); await assert.rejects(() => retireStand(a, st));
    a.refuse = {}; st.isOwner = true;
    assert.equal(await convertOneBody(a, st), "retired");
    assert.equal(a.flags.build.key, "dex");
});
test("one body: a link that couldn't be cleared is an error without delete advice, and the next login finishes it", async () => {
    for (const [who, key] of [["st", "user"], ["a", "stand"]]) {
        const told = table(), st = sheet("S", { type: "npc", flags: { user: "A", build } }), a = sheet("A", { flags: { stand: "S", build } });
        const x = { st, a }[who]; x.refuse = { unset: key };
        await assert.rejects(() => convertOneBody(a, st));
        assert.equal(told.length, 0);
        x.refuse = {};
        assert.equal(await convertOneBody(a, st), "retired");
        assert.deepEqual([a.flags.stand, st.flags.user, a.flags.oneBodyWaiting, told.length], [undefined, undefined, undefined, 1]);
    }
    // linked to another stand meanwhile: that one is left alone
    const told = table(), st = sheet("S", { type: "npc", flags: { user: "A", build } }), a = sheet("A", { flags: { stand: "T", build } });
    await assert.rejects(() => retireStand(a, st)); assert.deepEqual([a.flags.stand, st.flags.user, told.length], ["T", "A", 0]);
});
test("one body: a refused delete on the way back is an error, never both sets of benefits", async () => {
    table(); const a = sheet("A", { actions: THREE, flags: { build } }); await syncOneBody(a, build);
    a.refuse = { delete: true }; await assert.rejects(() => leaveOneBody(a)); assert.equal(hasOneBody(a), true);
    a.refuse = {}; await leaveOneBody(a); assert.deepEqual([slugs(a), hasOneBody(a)], [THREE, false]);
});
test("half-healing: a name PF2e hides from the player isn't given away; a card aimed at that creature speaks of 'this creature'", async () => {
    const hooks = []; const was = globalThis.Hooks; globalThis.Hooks = { on: (k, f) => hooks.push([k, f]) };
    await import("../scripts/half-healing.js"); globalThis.Hooks = was;
    const render = hooks.find(([k]) => k === "renderChatMessageHTML")[1];
    const a = Object.assign(sheet("Actor.x", { isOwner: false }), { id: "x" }); globalThis.fromUuidSync = (u) => (u === "Actor.x" ? a : null);
    const draw = ({ isGM = false, named = false, target = null } = {}) => {
        globalThis.game = { user: { isGM }, settings: { get: (m, k) => (k === "reminders" ? "players" : true) } };
        globalThis.canvas = { scene: { tokens: [{ actor: a, name: "Secret", hidden: false, playersCanSeeName: named }] } };
        globalThis.document = { createElement: () => ({ dataset: {}, style: {} }) };
        const got = { buttons: 0, note: null };
        const heal = { className: "", after: () => got.buttons++, closest: () => ({ after: (n) => (got.note = n.textContent) }) };
        render({ actor: { id: "cleric" }, flags: { pf2e: { context: target ? { target: { actor: target } } : {} } } }, { querySelectorAll: () => [heal], querySelector: () => null });
        return got;
    };
    assert.deepEqual(draw(), { buttons: 0, note: null });
    const aimed = draw({ target: "Actor.x" }); assert.equal(aimed.buttons, 1); assert.match(aimed.note, /^This creature:/);
    assert.match(draw({ named: true }).note, /^Secret:/); assert.match(draw({ isGM: true }).note, /^Secret:/);
});
test("one body: a relink on either side during the retirement stops it: the new pairing stays and nobody gets delete advice", async () => {
    // while the note is being saved, the old stand is linked to someone else
    let told = table(), st = sheet("S", { type: "npc", flags: { user: "A", build } }), a = sheet("A", { flags: { stand: "S", build } });
    const set = a.setFlag; a.setFlag = async (m, k, v) => { await set(m, k, v); if (k === "oneBodyWaiting") st.flags.user = "B"; };
    await assert.rejects(() => retireStand(a, st)); assert.deepEqual([st.flags.user, told.length], ["B", 0]);
    // while its side is being cleared, the character gets another link
    told = table(); st = sheet("S", { type: "npc", flags: { user: "A", build } }); a = sheet("A", { flags: { stand: "S", build } });
    const un = st.unsetFlag; st.unsetFlag = async (m, k) => { await un(m, k); a.flags.stand = "T"; };
    await assert.rejects(() => retireStand(a, st)); assert.deepEqual([a.flags.stand, told.length], ["T", 0]);
    // while ours is being cleared, the old stand is linked again
    told = table(); st = sheet("S", { type: "npc", flags: { user: "A", build } }); a = sheet("A", { flags: { stand: "S", build } });
    const ua = a.unsetFlag; a.unsetFlag = async (m, k) => { await ua(m, k); if (k === "stand") st.flags.user = "B"; };
    await assert.rejects(() => retireStand(a, st)); assert.deepEqual([st.flags.user, told.length], ["B", 0]);
});
test("one body: a leftover handoff note is cleared at the next login or type change, without a second message", async () => {
    const told = table(), st = sheet("S", { type: "npc", flags: { user: "A", build } }), a = sheet("A", { flags: { stand: "S", build } });
    a.refuse = { unset: "oneBodyWaiting" };
    assert.equal(await convertOneBody(a, st), "retired"); assert.equal(told.length, 1); assert.ok(a.flags.oneBodyWaiting);
    a.refuse = {};
    assert.equal(await convertOneBody(a, null), "none"); assert.deepEqual([a.flags.oneBodyWaiting, told.length], [undefined, 1]);
    a.flags.oneBodyWaiting = { stand: "S", ready: true }; assert.equal(hasOneBody(a), true);
    await leaveOneBody(a); assert.equal(a.flags.oneBodyWaiting, undefined);
});
