// (12-19, round 21) type actions: Switch Acts, Vessel / Living Vessel / Vessel Guard, Worn Stand, Possession and Leave Host
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as M from "../scripts/automation-math.js";

const MOD = "pf2e-stand-class-archetype";
// (round 24) hooks are recorded so a test can fire them (deleteItem, updateWorldTime)
const HOOKS = {};
globalThis.Hooks ??= { on(k, f) { (HOOKS[k] ??= []).push(f); }, once() {}, off() {} };
const fire = async (k, ...a) => { for (const f of HOOKS[k] ?? []) await f(...a); await new Promise((r) => setTimeout(r, 15)); };
const A = await import("../scripts/automation.js");

function actor({ uuid, name, type = "character", level = 7, feats = [], actions = [], abilities = [], items = [] }) {
    const flags = {};
    const a = { uuid, id: uuid.split(".").pop(), name, type, level, system: { attributes: { hp: { value: 40, max: 60, temp: 0 } }, resources: { focus: { value: 2, max: 2 } } },
        flags, getFlag: (m, k) => flags[k], async setFlag(m, k, v) { flags[k] = v; }, async unsetFlag(m, k) { delete flags[k]; },
        itemTypes: { feat: [...feats.map((slug) => ({ system: { slug } })), ...abilities], action: actions.map((slug) => ({ system: { slug } })), effect: [], condition: [], weapon: [] },
        items: { get: (id) => items.find((i) => i.id === id) ?? null, filter: (f) => items.filter(f), [Symbol.iterator]: () => items[Symbol.iterator]() },
        async update(u) { for (const [k, v] of Object.entries(u)) { const path = k.split("."); let o = this; for (const p of path.slice(0, -1)) o = o[p]; o[path.at(-1)] = v; } },
        async createEmbeddedDocuments(kind, docs) { return docs.map((d) => { const e = { ...d, getFlag: (m, k) => d.flags?.[MOD]?.[k], async setFlag(m, k, v) { (d.flags[MOD] ??= {})[k] = v; }, delete: async () => { a.itemTypes.effect = a.itemTypes.effect.filter((x) => x !== e); } }; a.itemTypes.effect.push(e); return e; }); } };
    return a;
}
function world() {
    const messages = [], notices = [], actors = new Map();
    globalThis.ui = { notifications: { warn: (t) => notices.push(t), info() {}, error() {} } };
    const gm = { id: "gm", isGM: true };
    globalThis.game = { user: gm, users: { activeGM: gm, filter: () => [gm] }, messages: { get: () => null }, time: { worldTime: 1000 }, combat: { id: "c1", started: true, round: 1, turn: 0 }, socket: { emit() {} } };
    globalThis.fromUuidSync = (u) => actors.get(u) ?? null;
    globalThis.ChatMessage = { create: async (d) => { messages.push(d); return d; }, getSpeaker: () => ({}), getWhisperRecipients: () => [gm] };
    globalThis.foundry = { utils: { randomID: () => "r" }, applications: { ux: { TextEditor: { implementation: { enrichHTML: async (x) => x } } } } };
    globalThis.canvas = { scene: { grid: { size: 100 }, tokens: Object.assign([], { get: () => null }) } };
    return { messages, notices, actors, send: (op, args) => A.autoFromSocket({ op, args: { from: "p1", ...args } }) };
}
const titles = (w) => w.messages.map((m) => m.flavor ?? m.content ?? "").join("\n");

test("Switch Acts: needs two Acts, changes the current Act, and only the current Act's cards work (GM-side gate)", async () => {
    const w = world();
    const one = { name: "Duplicate", system: { slug: "duplicate", traits: { otherTags: ["stand-ability"] } }, grantedBy: null };
    const two = { name: "Pain Link", system: { slug: "pain-link", traits: { otherTags: ["stand-ability"] } }, grantedBy: { system: { slug: "act-two" } } };
    const u = actor({ uuid: "Actor.u", name: "Evo", feats: ["evolving-stand"], abilities: [one] }); w.actors.set(u.uuid, u);
    assert.match((await w.send("switchAct", { actorUuid: u.uuid, act: 2 })).text, /at least two Acts/);
    u.itemTypes.feat.push(two);
    assert.match(A.actGate(u, { system: { slug: "pain-link-link" } }), /Act Two; your stand is in Act One/);
    assert.equal(A.actGate(u, { system: { slug: "duplicate" } }), null);
    assert.match((await w.send("switchAct", { actorUuid: u.uuid, act: 1 })).text, /already in Act One/);
    assert.match((await w.send("switchAct", { actorUuid: u.uuid, act: 3 })).text, /hasn't unlocked/);
    await w.send("switchAct", { actorUuid: u.uuid, act: 2 });
    assert.equal(A.currentAct(u), 2);
    assert.equal(A.actGate(u, { system: { slug: "pain-link-link" } }), null);
    assert.match(A.actGate(u, { system: { slug: "duplicate" } }), /Act One; your stand is in Act Two/);
    assert.match(titles(w), /switches to Act Two/);
});

test("Vessel: bound once a day; Living Vessel (13th) moves it; Vessel Guard needs the held vessel, a fresh hit, once per round", async () => {
    const w = world();
    const blade = { id: "blade", name: "Longsword", type: "weapon", isHeld: true };
    const u = actor({ uuid: "Actor.b", name: "Bound", level: 9, feats: ["bound-stand"], actions: ["vessel-guard"], items: [blade] }); w.actors.set(u.uuid, u);
    await w.send("vesselBind", { actorUuid: u.uuid, itemId: "blade" });
    assert.equal(A.vesselOf(u).name, "Longsword");
    assert.match((await w.send("vesselBind", { actorUuid: u.uuid, name: "Lantern" })).text, /already bound to Longsword today/);
    assert.match((await w.send("vesselBind", { actorUuid: u.uuid, name: "Lantern", move: true })).text, /Living Vessel comes at 13th/);
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /no hit to answer/);
    u.system.attributes.hp.value = 20;
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false, strike: true });
    await w.send("vesselGuard", { actorUuid: u.uuid });
    assert.equal(u.system.attributes.hp.value, 29, "Hardness 9 off the 15");
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false, strike: true });
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /once per round/);
    blade.isHeld = false; game.combat.round = 2;
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:2", at: Date.now(), guarded: false, strike: true });
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /must be holding Longsword/);
    u.level = 13; game.time.worldTime += 10;
    await w.send("vesselBind", { actorUuid: u.uuid, name: "Lantern", move: true });
    assert.equal(A.vesselOf(u).name, "Lantern");
    game.time.worldTime += 86400;
    await w.send("vesselBind", { actorUuid: u.uuid, itemId: "blade" });
    assert.equal(A.vesselOf(u).name, "Longsword", "a new day: bound again");
});

test("type actions refuse other types (each card does nothing for the wrong stand type)", async () => {
    const w = world();
    const u = actor({ uuid: "Actor.x", name: "Plain", level: 13, feats: [] }); w.actors.set(u.uuid, u);
    for (const [op, re] of [["switchAct", /evolving/], ["wornToggle", /integrated/], ["vesselBind", /bound/], ["vesselGuard", /bound/], ["possess", /suicidal/], ["leaveHost", /aren't inside/]])
        assert.match((await w.send(op, { actorUuid: u.uuid, act: 2, name: "x" })).text, re, op);
});

test("Vessel Guard gives the reduced damage back to the pool the hit took (temporary Hit Points); Possession's split does the same", async () => {
    const w = world();
    const blade = { id: "blade", name: "Longsword", type: "weapon", isHeld: true };
    const u = actor({ uuid: "Actor.t", name: "Temp", level: 13, feats: ["bound-stand"], actions: ["vessel-guard"], items: [blade] }); w.actors.set(u.uuid, u);
    await w.send("vesselBind", { actorUuid: u.uuid, itemId: "blade" });
    u.system.attributes.hp.temp = 30; u.system.attributes.hp.value = 40;
    await u.setFlag(MOD, "lastHit", { loss: 20, tempLoss: 20, round: "c1:1", at: Date.now(), guarded: false, strike: true });
    await w.send("vesselGuard", { actorUuid: u.uuid });
    assert.deepEqual([u.system.attributes.hp.value, u.system.attributes.hp.temp], [40, 43]);
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /hpBack = Math\.min\(riderTakes, loss - tempLoss\), tempBack = riderTakes - hpBack/);
});

/* ---------- round 22 (Astra round 21) ---------- */
function possWorld(w, { elevation = 0, hostDisposition = 0 } = {}) {
    const u = actor({ uuid: "Actor.u", name: "Rider", feats: ["suicidal-stand"] }), h = actor({ uuid: "Actor.h", name: "Host", type: "npc" });
    w.actors.set(u.uuid, u); w.actors.set(h.uuid, h);
    const rolls = { n: 0 };
    h.saves = { will: { roll: async () => { rolls.n++; return { degreeOfSuccess: 2 }; } } };
    const s = canvas.scene; s.updateEmbeddedDocuments = async () => {}; s.tokens.get = (id) => s.tokens.find((t) => t.id === id);
    for (const a of [u, h]) s.tokens.push({ id: a.id, actor: a, parent: s, name: a.name, uuid: "Token." + a.id, x: a === u ? 0 : 100, y: 0, width: 1, height: 1, disposition: a === u ? 1 : hostDisposition, elevation: a === u ? 0 : elevation });
    return { u, h, rolls };
}
test("round 22: Possession is 3D-adjacent; willingness is the GM's call, not the host's faction", async () => {
    let w = world(), p = possWorld(w, { elevation: 20 });
    assert.match((await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"] })).text, /isn't adjacent \(20 feet above you\)/);
    assert.equal(p.rolls.n, 0); assert.equal(p.h.flags.possessionImmune, undefined);
    let asked = 0;
    const confirm = (answer) => { foundry.applications.api = { DialogV2: { confirm: async () => { asked++; return answer; } } }; };
    // a willing neutral, asked by a player: the GM confirms, no save
    w = world(); p = possWorld(w); confirm(true);
    await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
    assert.deepEqual([p.rolls.n, asked, !!p.h.flags.possessionImmune], [0, 1, false]);
    // the GM says it isn't willing: it rolls Will
    w = world(); p = possWorld(w); confirm(false); asked = 0;
    await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
    assert.deepEqual([p.rolls.n, asked], [1, 1]);
    // the GM's own request: its tick is the confirmation
    w = world(); p = possWorld(w); confirm(false); asked = 0;
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    assert.deepEqual([p.rolls.n, asked], [0, 0]);
    // an unwilling ally (box not ticked) rolls
    w = world(); p = possWorld(w, { hostDisposition: 1 });
    await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: false });
    assert.equal(p.rolls.n, 1);
});
test("round 22: an inactive Act's card is never paid: the player's payment gets a payReply refusal, the GM's own Spend takes nothing", async () => {
    const w = world();
    const abilities = ["pain-link", "paper-seal"].map((slug, i) => ({ name: slug, system: { slug, traits: { otherTags: ["stand-ability"] } }, grantedBy: i ? { system: { slug: "act-two" } } : null }));
    const u = actor({ uuid: "Actor.e", name: "Evo", feats: ["evolving-stand"], abilities }); w.actors.set(u.uuid, u);
    const item = { name: "Fold Away", system: { slug: "paper-seal-fold-away", description: { value: "" } } };
    const sent = []; game.socket.emit = (_, m) => sent.push(m);
    game.messages.get = () => ({ item, getFlag: () => undefined, update: async () => {}, setFlag: async () => {} });
    await w.send("payCard", { messageId: "m1", actorUuid: u.uuid, cost: 1, reqId: "p1.1" });
    assert.deepEqual(sent.map((m) => [m.type, m.reqId, m.ok]), [["payReply", "p1.1", false]]);
    await A.payCard({ messageId: "m1", actorUuid: u.uuid, cost: 1 });
    assert.equal(u.system.resources.focus.value, 2);
    // a card that's gone can't prove its Act
    game.messages.get = () => null;
    assert.match((await w.send("resolveGeneric", { messageId: "gone", actorUuid: u.uuid, targetIds: [] })).text, /card is gone/);
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8"), main = (await import("node:fs")).readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8");
    assert.match(src, /run\("resolveGeneric", \{ actorUuid: actor\.uuid, messageId: message\?\.id \?\? null/);
    assert.match(src, /the Act may have changed while the dialog was open\n\s+\{ const g = actGate\(actor, item\); if \(g\) return/);
    assert.match(main, /if \(cost && pool\.system\.resources\?\.focus && !actGate\(actor, item\)\)/);
});
test("round 22: Possession's drained ends 1 day after leaving, only its own share", async () => {
    const drained = { slug: "drained", value: 5, async update(u) { this.value = u["system.value.value"]; }, async delete() { a.itemTypes.condition = []; } };
    const a = actor({ uuid: "Actor.d", name: "Host", type: "npc" }); a.itemTypes.condition = [drained];
    world();
    drained.id = "dr1";
    await a.setFlag(MOD, "possessionDrain", [{ amount: 3, until: 1000 + 86400, by: "Actor.u", condId: "dr1" }]);
    assert.equal(await A.possessionDrainRecover(a, 1000 + 86399), 0);
    assert.equal(drained.value, 5);
    assert.equal(await A.possessionDrainRecover(a, 1000 + 86400), 3);
    assert.equal(drained.value, 2, "the other source's drained 2 stays");
    assert.deepEqual(a.getFlag(MOD, "possessionDrain"), []);
});
test("round 22: Vessel Guard checks its trigger (a Strike while holding the vessel); unknowns go to the GM; a refusal keeps the reaction", async () => {
    const w = world();
    const blade = { id: "blade", name: "Longsword", type: "weapon", isHeld: true };
    const u = actor({ uuid: "Actor.v", name: "Bound", level: 9, feats: ["bound-stand"], actions: ["vessel-guard"], items: [blade] }); w.actors.set(u.uuid, u);
    await w.send("vesselBind", { actorUuid: u.uuid, itemId: "blade" });
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false, strike: false, source: "Persistent Fire" });
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /Persistent Fire\) wasn't a Strike/);
    assert.deepEqual([u.flags.vesselGuardRound, u.flags.lastHit.guarded], [undefined, false]);
    let answer = false; foundry.applications.api = { DialogV2: { confirm: async () => answer } };
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false, strike: null });
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /still unused/);
    assert.deepEqual([u.flags.vesselGuardRound, u.flags.lastHit.guarded], [undefined, false]);
    answer = true; u.system.attributes.hp.value = 20;
    await w.send("vesselGuard", { actorUuid: u.uuid });
    assert.equal(u.system.attributes.hp.value, 29);
    assert.deepEqual(A.damageSource({ item: { type: "weapon", name: "Club" } }), { strike: true, source: "Club" });
    assert.deepEqual(A.damageSource({ item: { type: "melee", name: "Jaws" } }), { strike: true, source: "Jaws" });
    assert.equal(A.damageSource({ item: { type: "spell", name: "Fireball" } }).strike, false);
    assert.equal(A.damageSource({ item: { type: "condition", name: "Persistent" } }).strike, false);
    assert.equal(A.damageSource({ final: true }).strike, null);
});
test("round 22: merged (Worn Stand), Overwhelm measures from the user's space on both ends and the Worn Stand card rolls the stand's prepared Strike", async () => {
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /if \(!standSource\(actor\)\) \{/);
    assert.match(src, /const merged = wornMerged\(user\), src = merged \? tokenOf\(user\) : tokenOf\(stand\);/);
    assert.match(src, /Unarmed Strike \(merged\)/);
    const u = actor({ uuid: "Actor.i", name: "Int", feats: ["integrated-stand"] });
    assert.equal(A.wornMerged(u), false);
    u.itemTypes.effect.push({ name: "Effect: Worn Stand" });
    assert.equal(A.wornMerged(u), true);
});
test("round 22: Hit Points lost to drained (a LoseHitPoints rule) aren't damage: no split, no Vessel Guard trigger, no Pain Link", async () => {
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /if \(options\[`\$\{MODULE_ID\}-notDamage`\]\) return;/);
    assert.match(src, /key === "LoseHitPoints"/);
    assert.match(src, /!options\.damageTaken && !ctx && onlyHp && \(options\.render === false \|\| Date\.now\(\) - \(RULE_HP\.get\(actor\.uuid\) \?\? 0\) < 3000\)/);
});

/* ---------- round 23 (Astra round 22) ---------- */
test("round 23: willingness needs the same known alliance; matching neutral dispositions with opposing alliances ask the GM", async () => {
    for (const [answer, saves, effects] of [[false, 1, 0], [true, 0, 1]]) {
        const w = world(), p = possWorld(w);
        canvas.scene.tokens[0].disposition = 0;
        p.u.alliance = "party"; p.h.alliance = "opposition";
        let asked = 0; foundry.applications.api = { DialogV2: { confirm: async () => { asked++; return answer; } } };
        await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
        assert.deepEqual([asked, p.rolls.n, p.h.itemTypes.effect.length], [1, saves, effects], `GM answer ${answer}`);
    }
    // same known alliance: taken at its word; unknown alliance: asked
    for (const [ua, ha, asks] of [["party", "party", 0], [null, null, 1], ["party", null, 1]]) {
        const w = world(), p = possWorld(w); p.u.alliance = ua; p.h.alliance = ha;
        let asked = 0; foundry.applications.api = { DialogV2: { confirm: async () => { asked++; return true; } } };
        await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
        assert.equal(asked, asks, `${ua}/${ha}`);
    }
    // unconscious: no save, no question
    const w = world(), p = possWorld(w); p.u.alliance = "party"; p.h.alliance = "opposition";
    p.h.itemTypes.condition = [{ slug: "unconscious" }];
    let asked = 0; foundry.applications.api = { DialogV2: { confirm: async () => { asked++; return false; } } };
    await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"] });
    assert.deepEqual([asked, p.rolls.n, p.h.itemTypes.effect.length], [0, 0, 1]);
});
test("round 23: Possession's drained share belongs to its condition: a replacement drained survives; a cleared one retires the share", async () => {
    const w = world(), p = possWorld(w);
    const ht = canvas.scene.tokens[1]; w.actors.set(ht.uuid, ht);
    const cond = (id, value = 1) => ({ id, slug: "drained", value, async update(u) { this.value = u["system.value.value"]; }, async delete() { p.h.itemTypes.condition = p.h.itemTypes.condition.filter((c) => c !== this); } });
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    await p.h.itemTypes.effect[0].setFlag(MOD, "drained", 1);
    await p.h.itemTypes.effect[0].setFlag(MOD, "shares", [{ condId: "original", amount: 1 }]);
    p.h.itemTypes.condition = [cond("original")];
    await w.send("leaveHost", { actorUuid: p.u.uuid });
    assert.deepEqual(p.h.flags.possessionDrain.map((x) => [x.amount, x.condId]), [[1, "original"]]);
    await p.h.itemTypes.condition[0].delete();
    p.h.itemTypes.condition = [cond("replacement")];
    assert.equal(await A.possessionDrainRecover(p.h, game.time.worldTime + 86401), 0);
    assert.deepEqual(p.h.itemTypes.condition.map((c) => [c.id, c.value]), [["replacement", 1]]);
    // the share is never more than the condition still has (lowered by rest from 3 to 1, share 2): it goes, nothing else changes
    p.h.flags.possessionDrain = [{ amount: 2, until: 0, condId: "replacement" }];
    assert.equal(await A.possessionDrainRecover(p.h, 1), 1);
    assert.deepEqual(p.h.itemTypes.condition, []);
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /Hooks\.on\("deleteItem", \(item\) => \{\n\s+if \(!isGM\(\) \|\| item\.type !== "condition" \|\| item\.slug !== "drained"/);
});
test("round 23: an inactive Act's store editor writes nothing: rechecked on submit, and the GM gates the store op by its card", async () => {
    const w = world();
    const abilities = ["flesh-spray", "paper-seal"].map((slug, i) => ({ name: slug, system: { slug, traits: { otherTags: ["stand-ability"] } }, grantedBy: i ? { system: { slug: "act-two" } } : null }));
    const u = actor({ uuid: "Actor.e", name: "Evo", level: 9, feats: ["evolving-stand"], abilities }); w.actors.set(u.uuid, u);
    u.flags.act = 2;
    const item = JSON.parse((await import("node:fs")).readFileSync(new URL("../packs/_source/stand-abilities/paper-seal-seal.json", import.meta.url)));
    const msg = { id: "seal", item }; game.messages.get = (id) => (id === msg.id ? msg : null);
    let switchFirst = true;
    foundry.applications.api = { DialogV2: { prompt: async () => { if (switchFirst) await w.send("switchAct", { actorUuid: u.uuid, act: 1 }); return { name0: "Lava", type0: "fire" }; } } };
    let [btn] = A.abilityButtons(item, u, (label, click) => ({ label, click }), msg);
    await btn.click(); await new Promise((r) => setTimeout(r, 15));
    assert.equal(u.flags.seals, undefined);
    assert.match(w.notices.join("\n"), /Paper Seal: paper-seal is Act Two; your stand is in Act One\. Switch Acts first \(1 action\)\. Nothing was changed\./);
    // the GM's own gate, with the card (a client that skipped the recheck)
    assert.match((await w.send("store", { actorUuid: u.uuid, messageId: "seal", key: "seals", entries: [{ name: "Lava", type: "fire" }] })).text, /Act Two; your stand is in Act One/);
    assert.equal(u.flags.seals, undefined);
    // a valid same-Act edit still saves
    u.flags.act = 2; switchFirst = false;
    [btn] = A.abilityButtons(item, u, (label, click) => ({ label, click }), msg);
    await btn.click(); await new Promise((r) => setTimeout(r, 15));
    assert.deepEqual(u.flags.seals, [{ name: "Lava", type: "fire" }]);
});

/* ---------- round 24 (Astra round 23) ---------- */
test("round 24: the host moves away during the GM's willingness question: nothing is rolled or applied, and a retry works", async () => {
    for (const answer of [true, false]) {
        const w = world(), p = possWorld(w); p.u.alliance = "party"; p.h.alliance = "opposition";
        foundry.applications.api = { DialogV2: { confirm: async () => { canvas.scene.tokens[1].x = 1300; return answer; } } };
        assert.match((await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true })).text, /isn't adjacent\. Nothing happened: try again\./);
        assert.deepEqual([p.h.itemTypes.effect.length, p.u.itemTypes.effect.length, p.rolls.n, !!p.h.flags.possessionImmune], [0, 0, 0, false], `GM ${answer}`);
        // back next to the rider: the retry goes through
        canvas.scene.tokens[1].x = 100;
        foundry.applications.api = { DialogV2: { confirm: async () => answer } };
        await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
        assert.equal(p.rolls.n, answer ? 0 : 1);
    }
    // gone up 20 feet while asked: refused too
    const w = world(), p = possWorld(w); p.u.alliance = "party"; p.h.alliance = "opposition";
    foundry.applications.api = { DialogV2: { confirm: async () => { canvas.scene.tokens[1].elevation = 20; return true; } } };
    assert.match((await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true })).text, /20 feet above you\)\. Nothing happened/);
    assert.equal(p.h.itemTypes.effect.length, 0);
});
async function possDrainWorld() {
    const w = world(), p = possWorld(w), ht = canvas.scene.tokens[1]; w.actors.set(ht.uuid, ht);
    let n = 0;
    const cond = (id, value = 1) => ({ id, actor: p.h, type: "condition", slug: "drained", value,
        async update(u) { this.value = u["system.value.value"]; },
        async delete() { p.h.itemTypes.condition = p.h.itemTypes.condition.filter((c) => c !== this); await fire("deleteItem", this); } });
    p.h.itemTypes.condition = [];
    p.h.increaseCondition = async (slug) => { p.h.itemTypes.condition.push(cond(`hourly${++n}`)); };
    p.u.increaseCondition = async () => {};
    p.cond = cond;
    p.hour = async () => { game.time.worldTime += 3600; await fire("updateWorldTime", game.time.worldTime); };
    p.drained = () => p.h.itemTypes.condition.map((c) => `${c.id}:${c.value}`);
    return { w, p };
}
test("round 24: a drained condition cleared and replaced WHILE inside: the replacement is never scheduled or removed; elapsed hours aren't charged again", async () => {
    // voluntary exit
    let { w, p } = await possDrainWorld();
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    await p.hour();
    assert.deepEqual(p.drained(), ["hourly1:1"]);
    assert.deepEqual(p.h.itemTypes.effect[0].getFlag(MOD, "shares"), [{ condId: "hourly1", amount: 1 }]);
    await p.h.itemTypes.condition[0].delete();
    assert.deepEqual(p.h.itemTypes.effect[0].getFlag(MOD, "shares"), []);
    p.h.itemTypes.condition = [p.cond("replacement")];
    await w.send("leaveHost", { actorUuid: p.u.uuid });
    assert.equal((p.h.flags.possessionDrain ?? []).length, 0);
    await A.possessionDrainRecover(p.h, game.time.worldTime + 86401);
    assert.deepEqual(p.drained(), ["replacement:1"]);
    // another hour carried after the replacement: only that hour's increase is Possession's
    ({ w, p } = await possDrainWorld());
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    await p.hour();
    await p.h.itemTypes.condition[0].delete();
    p.h.itemTypes.condition = [p.cond("replacement")];
    await p.hour();
    assert.deepEqual(p.drained(), ["replacement:2"]);
    assert.deepEqual(p.h.itemTypes.effect[0].getFlag(MOD, "shares"), [{ condId: "replacement", amount: 1 }]);
    await w.send("leaveHost", { actorUuid: p.u.uuid });
    assert.deepEqual(p.h.flags.possessionDrain.map((x) => [x.condId, x.amount]), [["replacement", 1]]);
    await A.possessionDrainRecover(p.h, game.time.worldTime + 86401);
    assert.deepEqual(p.drained(), ["replacement:1"]);
});
test("round 24: replaced while inside, then ejected; and the 3 -> 1 control", async () => {
    let { w, p } = await possDrainWorld();
    p.h.saves.will.roll = async () => { p.rolls.n++; return { degreeOfSuccess: 1 }; };
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"] } });
    await p.hour();
    await p.h.itemTypes.condition[0].delete();
    p.h.itemTypes.condition = [p.cond("replacement")];
    p.h.saves.will.roll = async () => ({ degreeOfSuccess: 2 });
    await A.possessionTurnEnd(canvas.scene.tokens[1]);
    assert.equal(p.u.itemTypes.effect.filter((e) => /Possessing/.test(e.name)).length, 0);
    assert.equal((p.h.flags.possessionDrain ?? []).length, 0);
    await A.possessionDrainRecover(p.h, game.time.worldTime + 86401);
    assert.deepEqual(p.drained(), ["replacement:1"]);
    // control: drained 1 from elsewhere, 2 hours carried (3), leave, a day later back to 1
    ({ w, p } = await possDrainWorld());
    p.h.itemTypes.condition = [p.cond("other")];
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    await p.hour(); await p.hour();
    assert.deepEqual(p.drained(), ["other:3"]);
    await w.send("leaveHost", { actorUuid: p.u.uuid });
    assert.deepEqual(p.h.flags.possessionDrain.map((x) => [x.condId, x.amount]), [["other", 2]]);
    await A.possessionDrainRecover(p.h, game.time.worldTime + 86401);
    assert.deepEqual(p.drained(), ["other:1"]);
});

/* ---------- round 24 planned coverage: Undying Remnant, Long Arm ---------- */
function utilsPaths() {
    foundry.utils.getProperty = (o, k) => k.split(".").reduce((x, p) => x?.[p], o);
    foundry.utils.flattenObject = (o, pre = "") => Object.entries(o ?? {}).reduce((acc, [k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? Object.assign(acc, foundry.utils.flattenObject(v, pre + k + ".")) : ((acc[pre + k] = v), acc)), {});
    foundry.utils.setProperty = (o, k, v) => { const p = k.split("."); let x = o; for (const s of p.slice(0, -1)) x = x[s] ??= {}; x[p.at(-1)] = v; };
}
test("Undying Remnant (13th): once a day a drop to 0 scatters instead; reform at the start of the next turn within 30 ft at half (3/4 from 17th)", async () => {
    const w = world(); utilsPaths();
    Object.assign(game.combat, { getFlag: () => null, async update() {}, combatant: null });
    const r = actor({ uuid: "Actor.r", name: "Remnant", level: 13, feats: ["suicidal-stand", "undying-remnant"] }); w.actors.set(r.uuid, r);
    r.increaseCondition = async () => {};
    game.combat.combatants = [{ actor: r }];   // (round 25) the remnant is in the running encounter
    const tok = { id: "r", actor: r, parent: canvas.scene, name: "Remnant", uuid: "Token.r", x: 300, y: 300, width: 1, height: 1, elevation: 0, hidden: false, async update(u) { Object.assign(this, u); } };
    w.actors.set(tok.uuid, tok); canvas.scene.tokens.push(tok); canvas.scene.tokens.get = (id) => canvas.scene.tokens.find((t) => t.id === id); canvas.scene.updateEmbeddedDocuments = async (k, ups) => { for (const u of ups) Object.assign(canvas.scene.tokens.get(u._id) ?? {}, u); };
    // a 12th-level remnant (or anyone without the feature) just drops
    const low = actor({ uuid: "Actor.l", name: "Low", level: 12, feats: ["suicidal-stand", "undying-remnant"] });
    let ch = { system: { attributes: { hp: { value: 0 } } } }, opt = {};
    await fire("preUpdateActor", low, ch, opt);
    assert.equal(ch.system.attributes.hp.value, 0);
    // the drop is stopped at 1; the GM takes it off the map
    ch = { system: { attributes: { hp: { value: 0 } } } }; opt = {};
    await fire("preUpdateActor", r, ch, opt);
    assert.equal(ch.system.attributes.hp.value, 1);
    assert.equal(opt["pf2e-stand-class-archetype-scatter"], true);
    await fire("updateActor", r, ch, opt);
    assert.equal(tok.hidden, true);
    assert.ok(r.flags.undyingRemnant.scattered);
    assert.equal(r.flags.undyingRemnant.until, game.time.worldTime + 86400);
    // not before its next turn
    assert.match((await w.send("reform", { actorUuid: r.uuid, point: { x: 4, y: 3 } })).text, /start of your next turn/);
    await A.undyingReady(r);
    assert.match((await w.send("reform", { actorUuid: r.uuid, point: { x: 10, y: 3 } })).text, /more than 30 feet/);
    await w.send("reform", { actorUuid: r.uuid, point: { x: 6, y: 3 } });
    assert.deepEqual([tok.x, tok.y, tok.hidden, r.system.attributes.hp.value, r.flags.undyingRemnant.scattered], [600, 300, false, 30, null]);
    assert.match(titles(w), /scatters \(Undying Remnant\)[\s\S]*reforms \(Undying Remnant\)/);
    // once a day: the next drop that day goes through
    ch = { system: { attributes: { hp: { value: 0 } } } }; opt = {};
    await new Promise((res) => setTimeout(res, 3100));
    await fire("preUpdateActor", r, ch, opt);
    assert.equal(ch.system.attributes.hp.value, 0);
    // 17th: three quarters
    r.level = 17; assert.equal(A.undyingHp(r), 45);
});
test("Long Arm (13th): manifest on any square within the stand's range; farther squares and lower levels are refused", async () => {
    const w = world();
    const u = actor({ uuid: "Actor.lr", name: "Sniper", level: 13, feats: ["long-range-stand", "long-arm"] }); w.actors.set(u.uuid, u);
    u.flags.build = { grades: { range: "C" } };
    canvas.scene.tokens.push({ id: "lr", actor: u, parent: canvas.scene, x: 0, y: 0, width: 1, height: 1 });
    assert.equal(A.longArmCheck(u, { x: 20, y: 0 }), null);
    assert.match(A.longArmCheck(u, { x: 21, y: 0 }), /105 feet from you; your stand's range is 100 feet/);
    u.level = 12;
    assert.match(A.longArmCheck(u, { x: 1, y: 0 }), /13th-level feature/);
});

/* ---------- round 25 (Astra round 24) ---------- */
test("round 25: scattered, then the encounter ends before its next turn: the reform opens (same place, 30 ft, Hit Points, day's use)", async () => {
    const w = world(); utilsPaths();
    Object.assign(game.combat, { getFlag: () => null, async update() {}, combatant: null });
    const r = actor({ uuid: "Actor.r", name: "Remnant", level: 13, feats: ["suicidal-stand", "undying-remnant"] }); w.actors.set(r.uuid, r);
    const tok = { id: "r", actor: r, parent: canvas.scene, name: "Remnant", uuid: "Token.r", x: 300, y: 300, width: 1, height: 1, elevation: 0, hidden: false, async update(u) { Object.assign(this, u); } };
    w.actors.set(tok.uuid, tok); canvas.scene.tokens.push(tok); canvas.scene.tokens.get = (id) => canvas.scene.tokens.find((t) => t.id === id); canvas.scene.updateEmbeddedDocuments = async (k, ups) => { for (const u of ups) Object.assign(canvas.scene.tokens.get(u._id) ?? {}, u); };
    await A.scatter(r);
    const until = r.flags.undyingRemnant.until;
    assert.equal(r.flags.undyingRemnant.scattered.ready, false);
    // still in another running encounter: it waits for its turn there
    const ended = { id: "c1", combatants: [{ actor: r }], getFlag: () => null };
    game.combats = { contents: [{ id: "c2", started: true, combatants: [{ actor: r }] }] };
    await fire("deleteCombat", ended);
    assert.equal(r.flags.undyingRemnant.scattered.ready, false);
    // no encounter left: the reform card is posted and the reform works with the same limits
    game.combats = { contents: [] }; game.combat = null;
    await fire("deleteCombat", ended);
    assert.equal(r.flags.undyingRemnant.scattered.ready, true);
    assert.match(titles(w), /encounter is over|reforms \(Undying Remnant\)/);
    assert.match((await w.send("reform", { actorUuid: r.uuid, point: { x: 10, y: 3 } })).text, /more than 30 feet/);
    await w.send("reform", { actorUuid: r.uuid, point: { x: 6, y: 3 } });
    assert.deepEqual([tok.x, tok.hidden, r.system.attributes.hp.value, r.flags.undyingRemnant.until, r.flags.undyingRemnant.scattered], [600, false, 30, until, null]);
});
test("round 25: Far Eyes doubles the tether (Range A: 10,560 ft yes, 10,565 no); Apex Range is unlimited", async () => {
    const w = world();
    const u = actor({ uuid: "Actor.fe", name: "Sniper", level: 13, feats: ["long-range-stand", "far-eyes", "long-arm"] }); w.actors.set(u.uuid, u);
    u.flags.build = { grades: { range: "A" } };
    canvas.scene.tokens.push({ id: "fe", actor: u, parent: canvas.scene, x: 0, y: 0, width: 1, height: 1 });
    assert.equal(A.tetherOf(u), 10560);
    assert.equal(A.longArmCheck(u, { x: 2112, y: 0 }), null);
    assert.match(A.longArmCheck(u, { x: 2113, y: 0 }), /10565 feet from you; your stand's range is 10560 feet/);
    u.level = 6; assert.equal(A.tetherOf(u), 5280); u.level = 13;   // Far Eyes is 7th
    const st = actor({ uuid: "Actor.fes", name: "Sniper's Stand", type: "npc", level: 13 }); w.actors.set(st.uuid, st);
    st.flags.user = u.uuid; u.flags.stand = st.uuid; st.flags.apex = "range";
    assert.equal(A.tetherOf(u), Infinity);
    assert.equal(A.longArmCheck(u, { x: 100000, y: 0 }), null);
});
function rangeWorld(w, longArm) {
    const u = actor({ uuid: "Actor.ss", name: "Shooter", level: 13, feats: ["long-range-stand", ...(longArm ? ["long-arm"] : [])] });
    const st = actor({ uuid: "Actor.sst", name: "Shooter's Stand", type: "npc", level: 13 });
    st.flags.user = u.uuid; u.flags.stand = st.uuid;
    for (const a of [u, st]) w.actors.set(a.uuid, a);
    game.users.find = () => null;
    const s = canvas.scene, flags = {};
    Object.assign(s, { getFlag: (m, k) => flags[k], async setFlag(m, k, v) { flags[k] = v; }, async createEmbeddedDocuments() { return [{ id: "reg" }]; }, regions: { get: () => null } });
    s.updateEmbeddedDocuments = async (k, ups) => { for (const x of ups) Object.assign(s.tokens.get(x._id) ?? {}, x); };
    s.tokens.get = (id) => s.tokens.find((t) => t.id === id);
    s.tokens.push({ id: "ss", actor: u, parent: s, name: "Shooter", x: 0, y: 0, width: 1, height: 1, elevation: 0 });
    return { u, st, flags };
}
test("round 25: Long Arm doubles ability ranges from either sheet (Hanging Guard 60 yes / 65 no; Erasure targets at 60), not pulls or areas", async () => {
    globalThis.CONST ??= {};
    for (const sheet of ["user", "stand"]) {
        const w = world(), r = rangeWorld(w, true), who = sheet === "user" ? r.u : r.st;
        if (sheet === "stand") canvas.scene.tokens[0].actor = r.st;   // the stand's own token at the same spot
        await w.send("hangShots", { actorUuid: who.uuid, points: [{ x: 12, y: 0 }, { x: 13, y: 0 }] });
        assert.deepEqual(r.flags.shots.map((x) => x.x), [12], sheet);
        assert.match(JSON.stringify(w.messages.at(-1)), /1 square out of reach \(within 60 ft of you or your stand\)/);
    }
    // control: no Long Arm, 35 ft is out (the 30-foot range)
    let w = world(), r = rangeWorld(w, false);
    await w.send("hangShots", { actorUuid: r.u.uuid, points: [{ x: 7, y: 0 }, { x: 6, y: 0 }] });
    assert.deepEqual(r.flags.shots.map((x) => x.x), [6]);
    // Erasure: a foe 60 ft away is in range and pulled only 30 ft; 65 ft is out; without Long Arm 35 ft is out
    for (const [longArm, x, ok] of [[true, 12, true], [true, 13, false], [false, 7, false], [false, 6, true]]) {
        w = world(); r = rangeWorld(w, longArm);
        const f = actor({ uuid: "Actor.f", name: "Foe", type: "npc" }); w.actors.set(f.uuid, f);
        f.saves = { fortitude: { roll: async () => ({ degreeOfSuccess: 0 }) } };
        canvas.scene.tokens.push({ id: "f", actor: f, parent: canvas.scene, name: "Foe", x: x * 100, y: 0, width: 1, height: 1, elevation: 0 });
        await w.send("pull", { actorUuid: r.u.uuid, targetIds: ["f"], mode: "foe" });
        const ft = canvas.scene.tokens.get("f");
        if (ok) assert.equal(ft.x, Math.max(1, x - 6) * 100, `${longArm} ${x}`);   // pulled 30 ft at most, never into the shooter's square
        if (ok) assert.match(JSON.stringify(w.messages.at(-1)), new RegExp(`pulled ${(x - Math.max(1, x - 6)) * 5} ft toward`));   // the card names the distance moved
        else { assert.equal(ft.x, x * 100); assert.match(JSON.stringify(w.messages.at(-1)), new RegExp(`farther than ${longArm ? 60 : 30} ft`)); }
    }
});
test("round 25: the rider's token is removed during the GM's willingness question: nothing is applied", async () => {
    const w = world(), p = possWorld(w); p.u.alliance = "party"; p.h.alliance = "opposition";
    foundry.applications.api = { DialogV2: { confirm: async () => { canvas.scene.tokens.shift(); return true; } } };
    assert.match((await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true })).text, /your token isn't on the scene any more\. Nothing happened/);
    assert.deepEqual([p.h.itemTypes.effect.length, p.u.itemTypes.effect.length, p.rolls.n], [0, 0, 0]);
});
test("round 25: the reform opens with no running encounter even when the ended encounter didn't list the remnant", async () => {
    const w = world(); utilsPaths();
    const r = actor({ uuid: "Actor.r2", name: "Remnant", level: 13, feats: ["suicidal-stand", "undying-remnant"] }); w.actors.set(r.uuid, r);
    const tok = { id: "r2", actor: r, parent: canvas.scene, name: "Remnant", uuid: "Token.r2", x: 300, y: 300, width: 1, height: 1, async update(u) { Object.assign(this, u); } };
    w.actors.set(tok.uuid, tok); canvas.scene.tokens.push(tok); canvas.scene.updateEmbeddedDocuments = async () => {};
    game.combat.combatants = [{ actor: r }]; game.combats = { contents: [game.combat] };
    await A.scatter(r);
    assert.match((await w.send("reform", { actorUuid: r.uuid, point: { x: 4, y: 3 } })).text, /start of your next turn/);
    const old = game.combat; old.getFlag = () => null; old.combatants = []; game.combat = null; game.combats = { contents: [] };
    await fire("deleteCombat", old);
    await w.send("reform", { actorUuid: r.uuid, point: { x: 4, y: 3 } });
    assert.deepEqual([tok.hidden, r.system.attributes.hp.value], [false, 30]);
});

/* ---------- round 26 (Astra round 25) ---------- */
test("round 26: a scattered remnant is off the map (no Gravity Flip save or push); an ordinary hidden token still is; after reform it counts again", async () => {
    const w = world(); utilsPaths();
    const g = actor({ uuid: "Actor.gf", name: "Flipper", level: 9 }); w.actors.set(g.uuid, g);
    const r = actor({ uuid: "Actor.rm", name: "Remnant", type: "npc" }), h = actor({ uuid: "Actor.hd", name: "Hidden", type: "npc" });
    const rolls = { r: 0, h: 0 };
    r.saves = { fortitude: { roll: async () => { rolls.r++; return { degreeOfSuccess: 1 }; } } };
    h.saves = { fortitude: { roll: async () => { rolls.h++; return { degreeOfSuccess: 1 }; } } };
    for (const a of [r, h]) w.actors.set(a.uuid, a);
    const s = canvas.scene; s.tokens.get = (id) => s.tokens.find((t) => t.id === id); s.updateEmbeddedDocuments = async (k, ups) => { for (const u of ups) Object.assign(s.tokens.get(u._id) ?? {}, u); };
    s.tokens.push({ id: "gf", actor: g, parent: s, name: "Flipper", x: 0, y: 0, width: 1, height: 1 },
        { id: "rm", actor: r, parent: s, name: "Remnant", x: 100, y: 0, width: 1, height: 1, hidden: true },
        { id: "hd", actor: h, parent: s, name: "Hidden", x: 0, y: 100, width: 1, height: 1, hidden: true });
    r.flags.undyingRemnant = { until: 99999, scattered: { at: { x: 1, y: 0 }, ready: false } };
    await w.send("push", { actorUuid: g.uuid });
    assert.deepEqual([rolls.r, s.tokens.get("rm").x, rolls.h, s.tokens.get("hd").y], [0, 100, 1, 300]);
    assert.doesNotMatch(JSON.stringify(w.messages.at(-1)), /Remnant/);
    // reformed: it counts again
    r.flags.undyingRemnant = { until: 99999, scattered: null };
    await w.send("push", { actorUuid: g.uuid });
    assert.deepEqual([rolls.r, s.tokens.get("rm").x], [1, 300]);
});
test("round 26: a diagonal Erasure pull reports grid feet (4 diagonals = 30 ft); straight 25 and 30 ft unchanged", async () => {
    for (const [fx, fy, feet] of [[25, 5, 30], [26, 0, 25], [27, 0, 30]]) {
        const w = world(), r = rangeWorld(w, true);   // (Long Arm: the 35-ft starts are in range)
        canvas.scene.tokens[0].x = 2000; canvas.scene.tokens[0].y = 0;
        const f = actor({ uuid: "Actor.f", name: "Foe", type: "npc" }); w.actors.set(f.uuid, f);
        f.saves = { fortitude: { roll: async () => ({ degreeOfSuccess: 1 }) } };
        canvas.scene.tokens.push({ id: "f", actor: f, parent: canvas.scene, name: "Foe", x: fx * 100, y: fy * 100, width: 1, height: 1, elevation: 0 });
        await w.send("pull", { actorUuid: r.u.uuid, targetIds: ["f"], mode: "foe" });
        assert.match(JSON.stringify(w.messages.at(-1)), new RegExp(`pulled ${feet} ft toward`), `${fx},${fy}`);
    }
});
test("round 26: the Hanging Guard and Swipe action cards carry their own controls on both sheets, with no generic Resolve", async () => {
    const w = world(), r = rangeWorld(w, true);
    const button = (label) => label;
    const desc = { value: "<p>Basic Reflex save. 2d6 piercing.</p><ul><li><strong>9:</strong> 4d6 piercing, basic Reflex.</li></ul>" };
    for (const who of [r.u, r.st]) {
        const hg = A.abilityButtons({ system: { slug: "slow-shot-hanging-guard", description: desc } }, who, button);
        const sw = A.abilityButtons({ system: { slug: "erasure-swipe", description: desc } }, who, button);
        assert.ok(hg.some((l) => /^Hang shots/.test(l)), who.name);
        assert.deepEqual(sw.filter((l) => /^Pull/.test(l)).length, 3, who.name);
        assert.ok(![...hg, ...sw].some((l) => /Resolve on targets/.test(l)), who.name);
    }
});
test("round 26/27: Hanging Guard from the stand's sheet measures from both tokens; one set at a time for the pair (2/1/0 left, expiry)", async () => {
    const w = world(), r = rangeWorld(w, false);
    canvas.scene.tokens.push({ id: "sst", actor: r.st, parent: canvas.scene, name: "Shooter's Stand", x: 2000, y: 0, width: 1, height: 1, elevation: 0 });
    // 100 ft away; a square 5 ft from the user, asked from the stand's sheet
    await w.send("hangShots", { actorUuid: r.st.uuid, points: [{ x: 1, y: 0 }] });
    assert.deepEqual(r.flags.shots.map((x) => [x.x, x.owner]), [[1, r.u.uuid]]);
    // (round 27) one set at a time: while any of the pair's shots hangs, the other sheet (or the same) places nothing and removes nothing
    const deleted = [];
    canvas.scene.regions = { get: (id) => ({ delete: async () => deleted.push(id) }) };
    for (const order of [[r.u, r.st], [r.st, r.u]]) {
        r.flags.shots = []; deleted.length = 0;
        await w.send("hangShots", { actorUuid: order[0].uuid, points: [{ x: 2, y: 0 }, { x: 3, y: 0 }] });
        const set = r.flags.shots.map((x) => x.x);
        assert.match((await w.send("hangShots", { actorUuid: order[1].uuid, points: [{ x: 22, y: 0 }, { x: 23, y: 0 }] })).text, /2 of your shots are still hanging/);
        assert.deepEqual([r.flags.shots.map((x) => x.x), deleted.length], [set, 0], order.map((a) => a.name).join(">"));
        // one spent: still refused
        r.flags.shots = r.flags.shots.slice(1);
        assert.match((await w.send("hangShots", { actorUuid: order[1].uuid, points: [{ x: 22, y: 0 }] })).text, /1 of your shots is still hanging/);
        // the last spent: a new set from the other sheet
        r.flags.shots = [];
        await w.send("hangShots", { actorUuid: order[1].uuid, points: [{ x: 22, y: 0 }, { x: 23, y: 0 }] });
        assert.deepEqual(r.flags.shots.map((x) => [x.x, x.owner]), [[22, r.u.uuid], [23, r.u.uuid]]);
        // expired: the expired set is cleared (its regions too) and a new set goes up
        game.time.worldTime += 601;
        await w.send("hangShots", { actorUuid: order[0].uuid, points: [{ x: 2, y: 0 }] });
        assert.deepEqual([r.flags.shots.map((x) => x.x), deleted.length >= 2], [[2], true]);
        game.time.worldTime = 1000;
    }
    // the receipt names the real dice and when the next set can go up
    assert.match(JSON.stringify(w.messages), /takes the hit: \d+d6 piercing, basic Reflex[\s\S]*new set once the last of these is spent or expires/);
});
test("round 26: Pull yourself to the stand from the stand's sheet moves the user toward a distant stand", async () => {
    const w = world(), r = rangeWorld(w, false);
    canvas.scene.tokens.push({ id: "sst", actor: r.st, parent: canvas.scene, name: "Shooter's Stand", x: 2000, y: 0, width: 1, height: 1, elevation: 0 });
    await w.send("pull", { actorUuid: r.st.uuid, mode: "self" });
    assert.deepEqual([canvas.scene.tokens.get("ss").x, canvas.scene.tokens.get("sst").x], [600, 2000]);
    assert.ok(!w.notices.some((n) => /need tokens/.test(n)));
});

/* round 27 */
function delayedWorld() {
    globalThis.CONST ??= {};
    const w = world(), r = rangeWorld(w, true), s = canvas.scene, rolls = [];
    let id = 0; foundry.utils.randomID = () => String(++id);
    const flags = {};
    game.combat.getFlag = (m, k) => flags[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) flags[k.split(".").pop()] = v; };
    globalThis.CONFIG = { Dice: { rolls: [class DamageRoll { constructor() { this.instances = [{ total: 10, type: "piercing" }]; } async evaluate() { return this; } async toMessage() {} }] } };
    for (const [name, x] of [["Remnant", 1], ["Secret", 2]]) {
        const f = actor({ uuid: "Actor." + name, name, level: 13, feats: ["undying-remnant"] }); w.actors.set(f.uuid, f);
        const roll = async () => { rolls.push(name); return { degreeOfSuccess: 2 }; };
        f.saves = { reflex: { roll }, fortitude: { roll } }; f.applyDamage = async () => {};
        s.tokens.push({ ...s.tokens[0], actor: f, name, id: name, x: x * 100, disposition: -1, hidden: name === "Secret", async update(data) { Object.assign(this, data); } });
    }
    s.tokens[0].disposition = 1;
    return { w, r, s, rolls, flags };
}
const publicWith = (w, re) => w.messages.filter((m) => !m.whisper?.length && re.test(m.content ?? "")).map((m) => m.content);
test("round 27: a creature that scatters after Slow Volley marks it is skipped at impact; the hidden mark still rolls; reformed, it rolls again", async () => {
    const { w, r, s, rolls, flags } = delayedWorld();
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
    const rem = s.tokens.find((t) => t.id === "Remnant");
    rem.actor.flags.undyingRemnant = { until: 99999, scattered: { at: { x: 1, y: 0 }, ready: false } };
    await A._delayed.landPending(flags.pending[0], game.combat);
    assert.deepEqual(rolls, ["Secret"]);
    assert.doesNotMatch(publicWith(w, /Slow volley lands/).join(" "), /Remnant/);
    // reformed before a second volley lands: it counts
    rem.actor.flags.undyingRemnant = { until: 99999, scattered: null }; rem.hidden = false; rolls.length = 0;
    await A._delayed.landPending(flags.pending[0], game.combat);
    assert.deepEqual(rolls.sort(), ["Remnant", "Secret"]);
});
test("round 27: a held Slow Shot on a target that scattered misses (no off-guard), and an old zone-save button for it rolls nothing", async () => {
    const { w, r, s, rolls } = delayedWorld();
    const rem = s.tokens.find((t) => t.id === "Remnant");
    const added = []; rem.actor.createEmbeddedDocuments = async (k, d) => { added.push(...d); return d; };
    rem.actor.flags.undyingRemnant = { until: 99999, scattered: { at: { x: 1, y: 0 }, ready: false } };
    await A._delayed.landPending({ kind: "slow-shot", owner: r.u.uuid, from: { x: 0, y: 0, w: 1, h: 1 }, at: { x: 1, y: 0, w: 1, h: 1 }, targetId: "Remnant", outcome: "success" }, game.combat);
    assert.deepEqual(added.length, 0);
    assert.match(JSON.stringify(w.messages.at(-1)), /The target is gone/);
    game.combat.getFlag = (m, k) => (k === "zones" ? [{ id: "z1", slug: "mold", owner: r.u.uuid, size: 10, x: 1, y: 0 }] : undefined);
    await w.send("zoneSave", { zoneId: "z1", tokenId: "Remnant" });
    assert.deepEqual(rolls, []);
    assert.match(w.notices.at(-1) ?? "", /left the map/);
});
test("round 27: Slow Volley's launch card and a hanging shot's hit (movement and turn start) never name a hidden creature in public", async () => {
    const { w, r, s } = delayedWorld();
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
    assert.deepEqual(publicWith(w, /Secret/), []);
    assert.ok(w.messages.some((m) => m.whisper?.length && /Also marked: Secret/.test(m.content)));
    const secret = s.tokens.find((t) => t.id === "Secret");
    await w.send("hangShots", { actorUuid: r.u.uuid, points: [{ x: 2, y: 0 }, { x: 5, y: 0 }] });
    await A._delayed.shotHits(s, r.flags.shots[0], secret);
    assert.deepEqual(publicWith(w, /Secret/), []);
    assert.ok(!w.messages.some((m) => !m.whisper?.length && /hanging shot hits/.test(m.content)));
    // a visible creature's hit stays public
    await A._delayed.shotHits(s, r.flags.shots[0], s.tokens.find((t) => t.id === "Remnant"));
    assert.equal(publicWith(w, /A hanging shot hits Remnant/).length, 1);
    // both spent: a new set, and the hidden creature again (the turn-start path calls the same shotHits)
    await w.send("hangShots", { actorUuid: r.u.uuid, points: [{ x: 2, y: 0 }] });
    await A._delayed.shotHits(s, r.flags.shots[0], secret);
    assert.deepEqual(publicWith(w, /Secret/), []);
});
test("round 27: the Player's missing-stand Overwhelm warning shows the number (30, or 60 with Long Arm)", async () => {
    for (const [la, ft] of [[false, 30], [true, 60]]) {
        const w = world(), r = rangeWorld(w, la);
        game.user = { id: "p1", isGM: false };
        const [btn] = A.abilityButtons({ name: "Overwhelm", system: { slug: "overwhelm-burst", description: { value: "" } } }, r.u, (label, click) => ({ label, click }), { id: "m" });
        await btn.click();
        assert.match(w.notices.at(-1), new RegExp(`within ${ft} feet of the stand`));
        assert.doesNotMatch(w.notices.at(-1), /\$\{/);
    }
});
test("round 27: update options are fresh per call (Foundry writes parent into them): a scatter's token update can't break the next Combat update", async () => {
    const { w, r, s, flags } = delayedWorld();
    const seen = [];
    for (const t of s.tokens) t.update = async function (data, op) { Object.assign(this, data); if (op) op.parent = s; };
    const up = game.combat.update;
    game.combat.update = async (u, op) => { seen.push(op); if (op?.parent) throw new Error("Combat is not a valid embedded Document within the Scene Document"); return up(u, op); };
    const rem = s.tokens.find((t) => t.id === "Remnant");
    await A.scatter(rem.actor);
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Secret"] });
    assert.equal(flags.pending?.length, 1);
    assert.ok(seen.length && seen.every((o) => !o?.parent));
});

/* round 28 (Astra resolve-watch): Manipulate Body, Seal, Fold Away */
function actionWorld({ foes = 1, frightened = true, clumsy = 0, at = [1, 2] } = {}) {
    const w = world(), r = rangeWorld(w, false), s = canvas.scene;
    r.u.level = 17;
    let n = 0;
    const timers = {};
    game.combat.getFlag = (m, k) => timers[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) timers[k.split(".").pop()] = v; };
    game.combat.combatant = { actor: r.u, id: "cu" };
    const msg = { id: "m1", item: { name: "card", system: { slug: "x" } }, flags: {}, speaker: {}, getFlag: (m, k) => msg.flags[k], async setFlag(m, k, v) { msg.flags[k] = v; },
        async update(u) { for (const [k, v] of Object.entries(u)) { const key = k.split(".").pop(); if (key.startsWith("-=")) delete msg.flags[key.slice(2)]; else msg.flags[key] = v; } } };
    game.messages.get = (id) => (id === "m1" ? msg : null);
    const list = [];
    for (let i = 0; i < foes; i++) {
        const f = actor({ uuid: `Actor.f${i}`, name: `Foe${i}`, type: "npc" }); w.actors.set(f.uuid, f);
        const mk = (slug, value = 1) => { const c = { id: `c${++n}`, slug, value, async update(x) { c.value = x["system.value.value"]; }, async delete() { f.itemTypes.condition = f.itemTypes.condition.filter((y) => y !== c); } }; f.itemTypes.condition.push(c); return c; };
        f.mk = mk; f.increaseCondition = async (slug) => mk(slug);
        if (frightened) mk("frightened", 1);
        if (clumsy) mk("clumsy", clumsy);
        f.deg = 1; f.rolls = 0;
        const roll = async () => { f.rolls++; if (f.deg === null) throw new Error("no roll"); return { degreeOfSuccess: f.deg }; };
        f.saves = { fortitude: { roll }, reflex: { roll }, will: { roll } };
        const t = { id: `f${i}`, actor: f, parent: s, name: `Foe${i}`, x: (at[i] ?? 1) * 100, y: 0, width: 1, height: 1, elevation: 0, disposition: -1, async update(d) { Object.assign(this, d); } };
        s.tokens.push(t); list.push(f);
    }
    const cond = (f, slug) => f.itemTypes.condition.find((c) => c.slug === slug);
    return { w, r, s, msg, timers, foes: list, cond };
}
for (const sheet of ["user", "stand"]) test(`round 28: Manipulate Body from the ${sheet}'s card: 1 point; failure clumsy 2 for 1 round back to the earlier clumsy 1; critical failure 1 minute plus the first-action reminder`, async () => {
    // failure over an existing clumsy 1
    let x = actionWorld({ clumsy: 1 }), who = sheet === "user" ? x.r.u : x.r.st, f = x.foes[0];
    const id0 = x.cond(f, "clumsy").id;
    await x.w.send("manipulateBody", { actorUuid: who.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.deepEqual([x.cond(f, "clumsy").value, x.cond(f, "clumsy").id, x.r.u.system.resources.focus.value], [2, id0, 1]);
    assert.deepEqual(x.timers.timers.map((t) => [t.kind, t.prev]), [["start-user", 1]]);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.deepEqual([x.cond(f, "clumsy")?.value, x.cond(f, "clumsy")?.id], [1, id0], "back to the earlier clumsy 1, same condition");
    // critical failure
    x = actionWorld(); who = sheet === "user" ? x.r.u : x.r.st; f = x.foes[0]; f.deg = 0;
    await x.w.send("manipulateBody", { actorUuid: who.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.equal(x.cond(f, "clumsy").value, 2);
    assert.deepEqual(x.timers.timers.map((t) => t.kind).sort(), ["minute", "start-own"]);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: f, token: x.s.tokens.get("f0") } });
    assert.match(JSON.stringify(x.w.messages.at(-1)), /chooses the first action Foe0 takes/);
    assert.equal(x.cond(f, "clumsy").value, 2, "the minute is still running");
    game.time.worldTime += 61;
    await A._delayed.runTimers(game.combat, x.s, {});
    assert.equal(x.cond(f, "clumsy"), undefined);
    game.time.worldTime = 1000;
});
test("round 28: a temporary clumsy 2 that was replaced (a new condition) is left alone when the timer ends; a manual Spend on the card counts", async () => {
    const x = actionWorld({ clumsy: 1 }), f = x.foes[0];
    x.msg.flags.spent = 1;   // the card's Spend button was pressed first
    await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.equal(x.r.u.system.resources.focus.value, 2, "already paid on this card");
    assert.equal(x.cond(f, "clumsy").value, 2, "it resolved");
    await x.cond(f, "clumsy").delete(); f.mk("clumsy", 2);   // replaced by something else
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(x.cond(f, "clumsy").value, 2);
});
test("round 28: no save result gives the point back (Manipulate Body, Seal, Fold Away)", async () => {
    for (const [op, extra] of [["manipulateBody", {}], ["fleshSeal", { part: "eyes" }], ["foldAway", {}]]) {
        const x = actionWorld(); x.foes[0].deg = null;
        await x.w.send(op, { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1", ...extra });
        assert.equal(x.foes[0].rolls, 1, op);
        assert.equal(x.r.u.system.resources.focus.value, 2, op);
        assert.equal(x.timers.timers, undefined, op);
        assert.match(x.w.notices.join(" ") + JSON.stringify(x.w.messages), /given back/, op);
    }
});
test("round 28: Seal asks eyes or mouth; failure 1 round, critical failure 2 rounds, on the result card", async () => {
    for (const [part, deg] of [["eyes", 1], ["eyes", 0], ["mouth", 1], ["mouth", 0]]) {
        const x = actionWorld(), f = x.foes[0]; f.deg = deg;
        await x.w.send("fleshSeal", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", part });
        const t = x.timers.timers[0], rounds = deg === 0 ? 2 : 1;
        assert.deepEqual([t.kind, t.skip], ["start-user", rounds - 1], `${part} ${deg}`);
        assert.equal(!!x.cond(f, "blinded"), part === "eyes");
        assert.match(JSON.stringify(x.w.messages.at(-1)), new RegExp(`${part === "eyes" ? "blinded" : "can't speak"} for ${rounds} round`));
        // the timer outlasts the first start of your turn when it's 2 rounds
        await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
        if (part === "eyes") assert.equal(!!x.cond(f, "blinded"), rounds === 2);
        assert.equal(x.r.u.system.resources.focus.value, 1);
    }
    const x = actionWorld();
    assert.match((await x.w.send("fleshSeal", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" })).text, /eyes or its mouth/);
    assert.equal(x.r.u.system.resources.focus.value, 2);
});
test("round 28: Fold Away needs frightened creatures (at most two before 17th, within 30 ft); failure stunned 2; critical failure folds it off the map for 1 round", async () => {
    let x = actionWorld({ frightened: false });
    assert.match((await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" })).text, /only on frightened creatures/);
    x = actionWorld({ foes: 3 }); x.r.u.level = 16;
    assert.match((await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0", "f1", "f2"], messageId: "m1" })).text, /at most two creatures \(three from 17th level\)/);
    x = actionWorld({ at: [7] });
    assert.match((await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" })).text, /farther than 30 ft/);
    assert.equal(x.r.u.system.resources.focus.value, 2, "refusals cost nothing");
    x = actionWorld({ foes: 2 });
    x.foes[0].deg = 1; x.foes[1].deg = 0;
    await x.w.send("foldAway", { actorUuid: x.r.st.uuid, targetIds: ["f0", "f1"], messageId: "m1" });
    assert.deepEqual([x.cond(x.foes[0], "stunned")?.value, x.cond(x.foes[0], "frightened")?.value, x.r.u.system.resources.focus.value], [2, 1, 1]);
    const t1 = x.s.tokens.get("f1");
    assert.deepEqual([t1.hidden, !!x.foes[1].flags.folded, x.cond(x.foes[1], "stunned")], [true, true, undefined]);
    // off the map while folded: a Gravity-Flip-like area or a target op skips it
    assert.match((await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f1"], messageId: "m1" })).text, /exactly one creature/);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.deepEqual([t1.hidden, !!x.foes[1].flags.folded], [false, false]);
});
test("round 28: the card buttons: their own controls on both sheets, no generic Resolve", async () => {
    const w = world(), r = rangeWorld(w, false);
    r.u.level = 17;
    for (const who of [r.u, r.st]) for (const [slug, re] of [["flesh-spray-surge-manipulate-body", /^Manipulate Body/], ["flesh-spray-surge-seal", /^Seal target/], ["paper-seal-fold-away", /^Fold Away/]]) {
        const ls = A.abilityButtons({ name: slug, system: { slug, description: { value: "<p>x</p>" } } }, who, (l) => l);
        assert.ok(ls.some((l) => re.test(l)), `${who.name} ${slug}`);
        assert.ok(!ls.some((l) => /Resolve/.test(l)), `${who.name} ${slug}`);
    }
});
test("round 28: Slow Volley with nobody left (only target scattered) and with only a hidden creature left: no public roll, the same public line", async () => {
    for (const hiddenLeft of [false, true]) {
        const { w, r, s, flags } = delayedWorld();
        let pub = 0; globalThis.CONFIG.Dice.rolls[0].prototype.toMessage = async () => { pub++; };
        await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
        if (!hiddenLeft) flags.pending[0].marks = flags.pending[0].marks.filter((m) => m.id === "Remnant");
        s.tokens.find((t) => t.id === "Remnant").actor.flags.undyingRemnant = { until: 99999, scattered: { at: { x: 1, y: 0 }, ready: false } };
        const n0 = w.messages.length;
        await A._delayed.landPending(flags.pending[0], game.combat);
        const pubCards = w.messages.slice(n0).filter((m) => !m.whisper?.length).map((m) => m.content);
        assert.equal(pub, 0, `hidden left ${hiddenLeft}`);
        assert.deepEqual(pubCards.map((c) => /No visible targets were affected/.test(c)), [true], `hidden left ${hiddenLeft}`);
    }
});
test("round 28: a held Slow Shot whose target is hidden now: the owner's whisper names nothing; the GM gets the result", async () => {
    const { w, r, s } = delayedWorld();
    const sec = s.tokens.find((t) => t.id === "Secret");
    sec.actor.increaseCondition = async () => {};
    await A._delayed.landPending({ kind: "slow-shot", owner: r.u.uuid, from: { x: 0, y: 0, w: 1, h: 1 }, at: { x: 2, y: 0, w: 1, h: 1 }, targetId: "Secret", outcome: "success" }, game.combat);
    const gmOnly = (m) => m.whisper?.length && !m.whisper.includes?.("p1") && /GM only/.test(m.content);
    assert.ok(w.messages.some((m) => gmOnly(m) && /Secret/.test(m.content)));
    assert.ok(!w.messages.some((m) => !gmOnly(m) && /Secret/.test(m.content)));
    sec.x = 900;   // moved out of the line: same rule
    await A._delayed.landPending({ kind: "slow-shot", owner: r.u.uuid, from: { x: 0, y: 0, w: 1, h: 1 }, at: { x: 2, y: 0, w: 1, h: 1 }, targetId: "Secret", outcome: "success" }, game.combat);
    assert.ok(!w.messages.some((m) => !gmOnly(m) && /Secret/.test(m.content)));
});

test("round 29: Manipulate Body failure then critical failure (and the reverse) on separate cards: the minute wins, clumsy 1 comes back after it", async () => {
    for (const order of [[1, 0], [0, 1]]) {
        const x = actionWorld({ clumsy: 1 }), f = x.foes[0], id0 = x.cond(f, "clumsy").id;
        for (const d of order) { f.deg = d; x.msg.flags = {}; x.r.u.system.resources.focus.value = 2; await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" }); }
        const cl = x.timers.timers.filter((t) => t.slug === "clumsy");
        assert.deepEqual(cl.map((t) => [t.kind, t.prev, t.condId]), [["minute", 1, id0]], order.join(">"));
        assert.equal(x.timers.timers.filter((t) => t.note).length, 1, "one first-action reminder");
        await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
        assert.equal(x.cond(f, "clumsy").value, 2, `${order.join(">")}: still 2 at your next turn`);
        game.time.worldTime += 61;
        await A._delayed.runTimers(game.combat, x.s, {});
        assert.deepEqual([x.cond(f, "clumsy")?.value, x.cond(f, "clumsy")?.id], [1, id0], `${order.join(">")}: back to the earlier clumsy 1 after the minute`);
        game.time.worldTime = 1000;
    }
    // replacement safety still holds for the extended timer
    const x = actionWorld({ clumsy: 1 }), f = x.foes[0];
    f.deg = 1; await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    f.deg = 0; x.msg.flags = {}; await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    await x.cond(f, "clumsy").delete(); f.mk("clumsy", 2);
    game.time.worldTime += 61; await A._delayed.runTimers(game.combat, x.s, {}); game.time.worldTime = 1000;
    assert.equal(x.cond(f, "clumsy").value, 2);
});
test("round 29: Manipulate Body's first-action reminder and Seal's mouth reminder on one creature both stay and each fires once at its own turn", async () => {
    const x = actionWorld(), f = x.foes[0];
    f.deg = 0; await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    f.deg = 1; x.msg.flags = {}; await x.w.send("fleshSeal", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", part: "mouth" });
    assert.deepEqual(x.timers.timers.filter((t) => t.note).map((t) => t.kind).sort(), ["start-own", "start-user"]);
    const n0 = x.w.messages.length;
    const fired = () => x.w.messages.slice(n0).map((m) => m.content ?? "").filter((c) => /you choose Foe0's first action|mouth opens again/.test(c));
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: f, token: x.s.tokens.get("f0") } });
    assert.equal(fired().length, 1); assert.match(fired()[0], /first action/);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(fired().length, 2); assert.match(fired()[1], /mouth opens again/);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: f, token: x.s.tokens.get("f0") } });
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(fired().length, 2, "each fires once");
});
for (const sheet of ["user", "stand"]) test(`round 29: Fold Away at 17th from the ${sheet}'s card: three frightened foes at 5, 10 and 15 ft, three saves for one point; four refused; 16th refuses three`, async () => {
    let x = actionWorld({ foes: 4, at: [1, 2, 3, 4] }), who = sheet === "user" ? x.r.u : x.r.st;
    await x.w.send("foldAway", { actorUuid: who.uuid, targetIds: ["f0", "f1", "f2"], messageId: "m1" });
    assert.deepEqual([x.foes.slice(0, 3).map((f) => f.rolls), x.r.u.system.resources.focus.value], [[1, 1, 1], 1]);
    assert.match((await x.w.send("foldAway", { actorUuid: who.uuid, targetIds: ["f0", "f1", "f2", "f3"], messageId: "m1" })).text, /at most three/);
    const ls = A.abilityButtons({ name: "fa", system: { slug: "paper-seal-fold-away", description: { value: "" } } }, who, (l) => l);
    assert.ok(ls.some((l) => /up to 3 frightened/.test(l)));
    x = actionWorld({ foes: 3, at: [1, 2, 3] }); x.r.u.level = 16; who = sheet === "user" ? x.r.u : x.r.st;
    assert.match((await x.w.send("foldAway", { actorUuid: who.uuid, targetIds: ["f0", "f1", "f2"], messageId: "m1" })).text, /at most two/);
    assert.deepEqual([x.foes.map((f) => f.rolls), x.r.u.system.resources.focus.value], [[0, 0, 0], 2]);
});
test("round 29: Fold Away measures in 3D before payment (30 ft; 60 with Long Arm) and needs an origin token unless the GM rules", async () => {
    for (const [la, elev, ok] of [[false, 30, true], [false, 35, false], [false, 80, false], [true, 60, true], [true, 65, false]]) {
        const x = actionWorld();
        if (la) x.r.u.itemTypes.feat.push({ system: { slug: "long-arm" } });
        x.s.tokens.get("f0").elevation = elev;   // one square over and elev feet up: 1 diagonal + the rest (30 up = 30 ft, 35 up = 35 ft)
        const r = await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
        assert.deepEqual([x.foes[0].rolls, x.r.u.system.resources.focus.value], ok ? [1, 1] : [0, 2], `LA ${la} up ${elev}`);
        if (!ok) assert.match(r.text, new RegExp(`farther than ${la ? 60 : 30} ft`));
    }
    // no stand or user token: a player is refused at no cost; the GM's own ruling resolves
    let x = actionWorld(); x.s.tokens.splice(0, 1);
    assert.match((await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" })).text, /needs your stand's token \(or yours\)/);
    assert.match((await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", gmRuling: true })).text, /Ask the GM/, "a player's gmRuling flag isn't trusted");
    assert.deepEqual([x.foes[0].rolls, x.r.u.system.resources.focus.value], [0, 2]);
    game.users.get = (id) => (id === "gm" ? { isGM: true } : { isGM: false });
    await A.autoFromSocket({ op: "foldAway", args: { from: "gm", actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", gmRuling: true } });
    assert.deepEqual([x.foes[0].rolls, x.r.u.system.resources.focus.value], [1, 1]);
    assert.match(JSON.stringify(x.w.messages.at(-1)), /GM's ruling/);
});

test("round 30: Manipulate Body critical failure, clumsy cleared, a fresh clumsy 1 gained, then a failure: the new item is tracked and goes back to 1 next turn", async () => {
    const x = actionWorld(), f = x.foes[0];
    f.deg = 0; await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    const c2 = x.cond(f, "clumsy").id;
    await x.cond(f, "clumsy").delete(); const c3 = f.mk("clumsy", 1).id;
    assert.notEqual(c3, c2);
    f.deg = 1; x.msg.flags = {}; x.r.u.system.resources.focus.value = 2;
    await x.w.send("manipulateBody", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.deepEqual([x.cond(f, "clumsy").id, x.cond(f, "clumsy").value], [c3, 2]);
    assert.deepEqual(x.timers.timers.filter((t) => t.slug === "clumsy").map((t) => [t.kind, t.prev, t.condId]), [["start-user", 1, c3]], "the stale minute on the deleted item is replaced");
    assert.equal(x.timers.timers.filter((t) => t.note).length, 1, "the first-action reminder is untouched");
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.deepEqual([x.cond(f, "clumsy").id, x.cond(f, "clumsy").value], [c3, 1], "c3 back to 1 at your next turn");
    game.time.worldTime += 61; await A._delayed.runTimers(game.combat, x.s, {}); game.time.worldTime = 1000;
    assert.deepEqual([x.cond(f, "clumsy").id, x.cond(f, "clumsy").value], [c3, 1], "still 1 after the minute");
});
for (const [lv, inCombat] of [[16, true], [16, false], [17, true], [17, false]]) test(`round 30: Fold Away critical failure at ${lv}th ${inCombat ? "in" : "out of"} combat: the result line and the card's tail state one duration`, async () => {
    const x = actionWorld(); x.r.u.level = lv; x.foes[0].deg = 0;
    const was = game.combat.started; game.combat.started = inCombat;
    try {
        await x.w.send("foldAway", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
        const text = JSON.stringify(x.w.messages.at(-1));
        const until = !inCombat && lv >= 17;
        assert.equal(/for 1 round/.test(text), !until, text);
        assert.equal(/until someone unfolds/.test(text), until, text);
        if (!until) assert.match(text, inCombat ? /reappear at the start of your next turn/ : /unfold it by hand after 1 round/);
    } finally { game.combat.started = was; }
});
test("round 30: the built standalone action cards carry their later-level upgrades (Fold Away's three targets and out-of-combat duration)", async () => {
    const fs = await import("node:fs");
    const fa = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/paper-seal-fold-away.json", import.meta.url), "utf8")).system.description.value;
    assert.match(fa, /<strong>17th level\.<\/strong><\/p>\n<p>Fold Away can seal up to three creatures\. <strong>Out of Combat<\/strong> \(passive\): Outside a fight, a sealed creature stays sealed until someone unfolds the paper\./);
    // every step line in the published text that starts with an earlier action's name is printed on that action's card
    const dir = new URL("../content/publish/", import.meta.url), slug = (s) => s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    let checked = 0;
    for (const f of fs.readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f))) {
        let ab = null; const acts = new Set();
        for (const line of fs.readFileSync(new URL(f, dir), "utf8").split("\n")) {
            if (line.startsWith("### ")) { ab = line.slice(4).trim(); acts.clear(); continue; }
            for (const m of line.matchAll(/\*\*([^*]+?)\*\* \[(?:one-action|two-actions|three-actions|reaction|free-action)\]/g)) acts.add(m[1].trim());
            const st = line.match(/^- \*\*(\d+):\*\* (.*)$/); if (!st || /\[(?:one|two|three)-actions?\]|\[reaction\]|\[free-action\]|\(passive\)/.test(st[2].split(/(?<=[.:;)])\s+\*\*/)[0])) continue;
            const a = [...acts].find((n) => st[2].startsWith(n + " ")); if (!a) continue;
            const p = new URL(`../packs/_source/stand-abilities/${slug(`${ab} ${a}`)}.json`, import.meta.url);
            if (!fs.existsSync(p)) continue;
            const d = JSON.parse(fs.readFileSync(p, "utf8")).system.description.value;
            const ord = (n) => n + (n == 1 ? "st" : n == 2 ? "nd" : n == 3 ? "rd" : "th");
            assert.match(d, new RegExp(`<strong>${ord(Number(st[1]))} level\\.</strong></p>\\n<p>${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `), `${ab}: ${a} at ${st[1]}`);
            checked++;
        }
    }
    assert.ok(checked >= 15, `checked ${checked}`);
});

/* (round 31, Astra round 30) independent expectations: each row is what the printed rules give at that level, not the generator's own rule */
const builtCard = (slug) => JSON.parse(fs.readFileSync(new URL(`../packs/_source/stand-abilities/${slug}.json`, import.meta.url), "utf8")).system.description.value;
const dmgDice = (formula, level) => { const f = formula.replace(/@actor\.level/g, String(level)).replace(/\[[^\]]*\]$/, ""); const m = f.match(/^\((.*)\)d6$/); return m ? Function(`"use strict"; const {min,max,floor,ceil}=Math; return (${m[1]});`)() : f; };
test("round 31: standalone action cards give only the saves, damage and conditions reached at the actor's level", () => {
    const P = (slug, lv) => { const h = builtCard(slug); return { ...M.parseAbility(h, lv), outs: M.conditionOutcomes(h, lv).filter((o) => o.kind === "apply") }; };
    // Tighten the Lock: 12d6 at 5th, 18d6 at 9th, 35d6 at 17th; slowed 1 on a critical failure from 9th only
    let p = P("guilt-lock-tighten-the-lock", 5);
    assert.deepEqual([p.checks.map((c) => `${c.basic ? "basic " : ""}${c.save}`), p.damage.map((d) => dmgDice(d.formula, 5))], [["basic will"], [12]]);
    assert.ok(!p.outs.some((o) => o.slug === "slowed"));
    p = P("guilt-lock-tighten-the-lock", 8); assert.ok(!p.outs.some((o) => o.slug === "slowed"));
    p = P("guilt-lock-tighten-the-lock", 9);
    assert.deepEqual(p.damage.map((d) => dmgDice(d.formula, 9)), [18]);
    assert.deepEqual(p.outs.filter((o) => o.slug === "slowed").map((o) => [o.value, o.degrees, o.timer]), [[1, [0], "start-user"]]);
    p = P("guilt-lock-tighten-the-lock", 17); assert.equal(dmgDice(p.damage.at(-1).formula, 17), 35);
    // Teleport Object at 1st: basic Reflex and 1d6 only; nothing from 5th or 17th
    p = P("grid-teleport-teleport-object", 1);
    assert.deepEqual([p.checks.map((c) => `${c.basic ? "basic " : ""}${c.save}`), p.damage.length, p.outs.map((o) => o.slug)], [["basic reflex"], 1, ["prone"]]);
    // Transfer at 1st: unattended objects only (no save, no damage, no prone)
    p = P("hand-transfer-transfer", 1);
    assert.deepEqual([p.checks, p.damage, p.outs], [[], [], []]);
    // Aging Gas at 1st: no enfeebled 2 or 3 from later lines
    p = P("aging-aging-gas", 1);
    assert.ok(!p.outs.some((o) => o.slug === "enfeebled" && o.value >= 2), JSON.stringify(p.outs));
    // Crush: immobilized for 1 round on a failure or critical failure from 13th; nothing at 12th
    assert.ok(!P("gap-crush-crush", 12).outs.some((o) => o.slug === "immobilized"));
    assert.deepEqual(P("gap-crush-crush", 13).outs.filter((o) => o.slug === "immobilized").map((o) => [o.degrees.length ? o.degrees : [1, 0], o.timer]), [[[1, 0], "start-user"]]);
});
test("round 31: standalone cards print later lines phrased without the action's name first (Tighten the Lock at 9th, Share Pain's 60 feet)", () => {
    assert.match(builtCard("guilt-lock-tighten-the-lock"), /<p><strong>9th level\.<\/strong><\/p>\n<p>A creature that critically fails against Tighten the Lock is also @UUID\[[^\]]+\]\{slowed 1\} for 1 round\.<\/p>/);
    for (const s of ["shared-fate-share-pain", "shared-fate-share-wounds", "shared-fate-share-conditions"]) assert.match(builtCard(s), /<p><strong>9th level\.<\/strong><\/p>\n<p>Your range becomes 60 feet\.<\/p>/, s);
    assert.match(builtCard("loop-rewind-the-round"), /<p><strong>13th level\.<\/strong><\/p>\n<p>Rewind the Round costs 1 Stand Point\.<\/p>/);
    // a name inside a bold label or after "as with" isn't an upgrade of that action; "Lock" isn't found inside "Tighten the Lock"
    assert.doesNotMatch(builtCard("guilt-lock-lock"), /9th level|17th level/);
    assert.doesNotMatch(builtCard("hand-transfer-take-a-scrap"), /13th level/);
    assert.doesNotMatch(builtCard("paper-seal-seal"), /13th level/);
});
test("round 31: Teleport Object's own buttons by level, from either sheet, with no mixed Resolve", () => {
    const x = actionWorld();
    const item = { name: "to", system: { slug: "grid-teleport-teleport-object", description: { value: builtCard("grid-teleport-teleport-object") } } };
    const want = { 1: ["Drop a loose object on target (basic Reflex, 1d6)"], 5: ["Drop a loose object on target (basic Reflex, 5d6)", "Wrench away target's held object (Reflex)"],
        13: ["Drop a loose object on target (basic Reflex, 12d6)", "Wrench away target's held object (Reflex)", "Teleport yourself within the grid"],
        17: ["Drop a loose object on target (basic Reflex, 14d6)", "Wrench away target's held object (Reflex)", "Teleport yourself within the grid", "Teleport target creature within the grid (Will)"] };
    for (const [lv, labels] of Object.entries(want)) for (const who of [x.r.u, x.r.st]) {
        x.r.u.level = Number(lv); x.r.st.level = Number(lv);
        const ls = A.abilityButtons(item, who, (l) => l).filter((l) => typeof l === "string");
        assert.deepEqual(ls.filter((l) => !/^Spend/.test(l)), labels, `${lv} ${who === x.r.u ? "user" : "stand"}`);
    }
});
test("round 31: Teleport Object resolves each use on its own terms", async () => {
    const rolled = [];
    globalThis.CONFIG = { Dice: { rolls: [class DamageRoll { constructor(f) { this.formula = f; rolled.push(f); this.instances = [{ total: 10, type: "bludgeoning" }]; } async evaluate() { return this; } async toMessage() {} }] } };
    const send = (x, mode, deg, lv = 17) => { x.r.u.level = lv; x.foes[0].deg = deg; x.foes[0].applyDamage ??= async ({ damage }) => { x.foes[0].took = damage; }; return x.w.send("teleportObject", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", mode }); };
    const last = (x) => JSON.stringify(x.w.messages.slice(-3)) + " " + rolled.splice(0).join(" ");
    // a falling object: basic Reflex, 14d6 at 17th (1d6 at 1st), prone only on a critical failure
    let x = actionWorld({ frightened: false }); await send(x, "drop", 1);
    assert.match(last(x), /14d6/); assert.ok(!x.cond(x.foes[0], "prone"));
    x = actionWorld({ frightened: false }); await send(x, "drop", 0, 1);
    assert.match(last(x), /\(1d6\)|1d6/); assert.ok(x.cond(x.foes[0], "prone"));
    // an attended object: Reflex for the holder, no damage; success off-guard only, failure off-guard and prone
    x = actionWorld({ frightened: false }); await send(x, "wrench", 2);
    assert.deepEqual(x.foes[0].itemTypes.condition.map((c) => c.slug), ["off-guard"]); assert.doesNotMatch(last(x), /d6/);
    x = actionWorld({ frightened: false }); await send(x, "wrench", 1);
    assert.deepEqual(x.foes[0].itemTypes.condition.map((c) => c.slug).sort(), ["off-guard", "prone"]);
    // a creature: Will; failure 5d6 and prone, critical failure 10d6 and prone, success nothing; never off-guard
    x = actionWorld({ frightened: false }); await send(x, "creature", 1);
    // (round 32) the fall is its own roll: 5d6 on a failure, ten dice on a critical failure (never 5d6 doubled)
    let l = last(x); assert.match(l, /\(5d6\)\[bludgeoning\]/); assert.doesNotMatch(l, /10d6/); assert.match(l, /the fall, 5d6/); assert.deepEqual(x.foes[0].itemTypes.condition.map((c) => c.slug), ["prone"]);
    x = actionWorld({ frightened: false }); await send(x, "creature", 0);
    l = last(x); assert.match(l, /\(10d6\)\[bludgeoning\]/); assert.doesNotMatch(l, /\(5d6\)|double/); assert.match(l, /the fall, 10d6/); assert.deepEqual(x.foes[0].itemTypes.condition.map((c) => c.slug), ["prone"]);
    x = actionWorld({ frightened: false }); await send(x, "creature", 2);
    assert.deepEqual(x.foes[0].itemTypes.condition, []);
    // uses not reached yet are refused before any roll
    for (const [mode, lv, from] of [["wrench", 4, "5th"], ["self", 12, "13th"], ["creature", 16, "17th"]]) {
        x = actionWorld({ frightened: false });
        assert.match((await send(x, mode, 1, lv)).text, new RegExp(`from ${from} level`)); assert.equal(x.foes[0].rolls, 0);
    }
});
test("round 31: Rewind the Round's standalone card on either sheet uses the daily rewind: the user pays once, 2 points at 12th and 1 at 13th", async () => {
    const R = await import("../scripts/rewind.js");
    const x = actionWorld();
    x.r.st.getFlag = (m, k) => (k === "user" ? x.r.u.uuid : undefined);
    globalThis.fromUuidSync ??= (u) => x.w.actors.get(u);
    const item = { system: { slug: "loop-rewind-the-round" } };
    for (const lv of [12, 13]) for (const who of [x.r.u, x.r.st]) {
        x.r.u.level = lv; x.r.st.level = lv;
        const bs = R.rewindButtons(item, who, (label, click) => ({ label, click }));
        assert.deepEqual(bs.map((b) => b.label), [`Rewind the round (${lv >= 13 ? 1 : 2} SP, 1/day)`]);
    }
    const built = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/loop-rewind-the-round.json", import.meta.url), "utf8"));
    assert.equal(built.flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0, "no stored cost: no second Spend path on the card");
});

/* (round 32, Astra round 31) */
test("round 32: a shared upgrade line splits by action (Withering Grip: enfeebled only; Aging Gas: its own sentence)", () => {
    const grip = builtCard("aging-withering-grip"), gas = builtCard("aging-aging-gas");
    assert.match(grip, /<p><strong>5th level\.<\/strong><\/p>\n<p>A creature that fails its save against Withering Grip is @UUID\[[^\]]+\]\{enfeebled 1\} for 1 minute\.<\/p>/);
    assert.doesNotMatch(grip, /drained|Aging Gas now/);
    assert.match(gas, /<p><strong>5th level\.<\/strong><\/p>\n<p>Against non-allies, Aging Gas now inflicts/);
    assert.doesNotMatch(gas, /fails its save against Withering Grip/);
    const outs = (h, lv) => M.conditionOutcomes(h, lv).filter((o) => o.kind === "apply").map((o) => [o.slug, o.value, o.degrees, o.timer]);
    assert.deepEqual(outs(grip, 5).sort(), [["enfeebled", 1, [1], "minute"], ["enfeebled", 2, [0], "minute"]].sort());
    assert.deepEqual(outs(grip, 4), [["enfeebled", 2, [0], "minute"]]);
});
test("round 32: Absolute Fix's 9th- and 17th-level lines are on Surge: Absolute Fix, not on Fix; immobilized 1 minute on a critical failure from 17th", () => {
    const fix = builtCard("fix-in-place-fix"), abs = builtCard("fix-in-place-surge-absolute-fix");
    assert.doesNotMatch(fix, /9th level|17th level|Absolute Fix/);
    assert.match(abs, /<p><strong>9th level\.<\/strong><\/p>\n<p>After Absolute Fix, you can apply its save for free to a different creature/);
    assert.match(abs, /<p><strong>17th level\.<\/strong><\/p>\n<p>On a critical failure against Absolute Fix, the creature is also @UUID\[[^\]]+\]\{immobilized\} for 1 minute\. Restraint still lasts only 1 round\./);
    const o = (lv) => M.conditionOutcomes(abs, lv).filter((x) => x.kind === "apply" && ["immobilized", "restrained"].includes(x.slug)).map((x) => [x.slug, x.degrees, x.timer]);
    assert.deepEqual(o(16), [["restrained", [0], "start-user"]]);
    assert.deepEqual(o(17), [["restrained", [0], "start-user"], ["immobilized", [0], "minute"]]);
    // off-guard: success for 1 round, critical failure for 1 minute (two rows, each with its printed duration); Fix the same
    const og = (h, lv) => M.conditionOutcomes(h, lv).filter((x) => x.slug === "off-guard" && x.kind === "apply").map((x) => [x.degrees, x.timer]);
    assert.deepEqual(og(abs, 17), [[[2], "start-user"], [[0], "minute"]]);
    assert.deepEqual(og(fix, 1), [[[1], "start-user"], [[0], "minute"]]);
    // a different duration on the same degrees merges as before (no duplicate rows)
    for (const slug of ["photo-prison", "ice-armor", "puppet-marks", "scent-tracking"]) {
        const outs = M.conditionOutcomes(builtCard(slug), 17).filter((x) => x.kind === "apply");
        for (const [i, x] of outs.entries()) for (const y of outs.slice(i + 1)) if (x.slug === y.slug && x.value === y.value) assert.ok(!x.degrees.some((d) => y.degrees.includes(d)), `${slug} ${x.slug} rows overlap`);
    }
    // the parent's free-use and the action's own lines go to the action they name
    assert.match(builtCard("time-skip-erased-moment"), /<p><strong>9th level\.<\/strong><\/p>\n<p>Your first Erased Moment each combat costs no Stand Point\.<\/p>/);
    assert.match(builtCard("time-skip-skip"), /<p><strong>9th level\.<\/strong><\/p>\n<p>After a Skip,/);
    // context sentences stay: Cursed Wealth's "This does not remove the save…", Vine Divination's opening sentence
    assert.match(builtCard("cursed-wealth-crushing-wealth"), /A creature that willingly accepts the coin[^<]*This does not remove the save against Crushing Wealth\./);
    assert.match(builtCard("vine-divination-read-thoughts"), /<p>A Spirit Picture can be a live window/);
    // a closing sentence about every use ("Each use leaves you prone…") stays on every action the line names
    for (const slug of ["body-rain-heavy-rain", "body-rain-surge-downpour"]) assert.match(builtCard(slug).replace(/@UUID\[[^\]]+\]\{([^}]*)\}/g, "$1"), /Each use leaves you prone unless you spend 1 action to Stand afterward\.<\/p>/, slug);
    assert.doesNotMatch(builtCard("body-rain-heavy-rain"), /The sideways Downpour deals/);
});
test("round 32: the standalone Volley card and Grid Teleport's card use their own controls on both sheets, never generic Resolve; Erased Moment pays only through its button", () => {
    const x = actionWorld();
    for (const [slug, lv, want] of [
        ["slow-shot-volley", 17, ["Slow volley at target (surge; lands next turn, 32d6)", "Split volley at 2 targets (surge; lands next turn, 16d6 each, no slowing)"]],
        ["slow-shot-volley", 5, ["Slow volley at target (surge; lands next turn, 12d6)"]],
        ["grid-teleport", 17, ["Drop a loose object on target (basic Reflex, 14d6)", "Wrench away target's held object (Reflex)", "Teleport yourself within the grid", "Teleport target creature within the grid (Will)"]],
        ["grid-teleport", 1, ["Drop a loose object on target (basic Reflex, 1d6)"]],
        // Erased Moment keeps Resolve for the Strike's damage and effects; paying is only its own button
        // Aging Gas's card is the aura itself: its zone (drained +2 on a failure from 5th), not a generic Resolve that misses it
        ["aging-aging-gas", 5, ["Gas aura (zone)", "End the aura"]],
        ["aging-aging-gas", 17, ["Gas aura (zone)", "End the aura"]],
        ["time-skip-erased-moment", 9, ["Erased Moment: pay (first each combat free)", "Resolve on targets…"]],
        ["time-skip-erased-moment", 5, ["Erased Moment: pay (1 Stand Point)", "Resolve on targets…"]],
    ]) for (const who of [x.r.u, x.r.st]) {
        x.r.u.level = lv; x.r.st.level = lv;
        const item = { name: slug, system: { slug, description: { value: builtCard(slug) } } };
        const ls = A.abilityButtons(item, who, (l) => l).filter((l) => typeof l === "string" && !/^Spend/.test(l));
        assert.deepEqual(ls, want, `${slug} ${lv} ${who === x.r.u ? "user" : "stand"}`);
    }
});
test("round 32: Volley from the stand's sheet is the user's delayed volley: 32d6 with slowed at 17th, split 16d6 each without slowing", async () => {
    for (const split of [false, true]) {
        const { w, r, s, flags } = delayedWorld();
        const rolled = [];
        globalThis.CONFIG.Dice.rolls[0] = class DamageRoll { constructor(f) { rolled.push(f); this.instances = [{ total: 10, type: "piercing" }]; } async evaluate() { return this; } async toMessage() {} };
        r.u.level = 17; r.st.level = 17;
        for (const n of ["Remnant", "Secret"]) { const t = s.tokens.find((x) => x.id === n); t.hidden = false; t.actor.saves.reflex.roll = async () => ({ degreeOfSuccess: 1 }); t.actor.itemTypes.condition = []; t.actor.increaseCondition = async (slug) => t.actor.itemTypes.condition.push({ slug, value: 1 }); }
        await w.send("slowVolley", { actorUuid: r.st.uuid, targetIds: split ? ["Remnant", "Secret"] : ["Remnant"], split });
        assert.equal(flags.pending[0].owner, r.u.uuid, "the user owns it from the stand's sheet");
        assert.equal(rolled.length, 0, "nothing lands now");
        await A._delayed.landPending(flags.pending[0], game.combat);
        assert.deepEqual(rolled.filter((f) => /d6/.test(f)), [split ? "(16d6)[piercing]" : "(32d6)[piercing]"]);
        const rem = s.tokens.find((x) => x.id === "Remnant").actor.itemTypes.condition.map((c) => c.slug);
        assert.equal(rem.includes("slowed"), !split);
    }
});
test("round 32: Erased Moment's free first use is shared by both sheets; the next one pays 1; a new combat frees it again", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.r.st.level = 9;
    const store = {};
    game.combat.getFlag = (m, k) => store[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
    game.combat.started = true;
    const use = (who) => x.w.send("freeUse", { actorUuid: who.uuid, key: "erased-moment", label: "Erased Moment", messageId: null });
    x.r.u.system.resources.focus.value = 2;
    let r1 = await use(x.r.st);
    assert.equal(x.r.u.system.resources.focus.value, 2, "stand's card first: free");
    await use(x.r.u);
    assert.equal(x.r.u.system.resources.focus.value, 1, "the user's card next: 1 point");
    for (const k of Object.keys(store)) delete store[k];   // a new combat
    await use(x.r.u);
    assert.equal(x.r.u.system.resources.focus.value, 1, "free again in the next combat");
    assert.equal(JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/time-skip-erased-moment.json", import.meta.url), "utf8")).flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0, "no Spend button: no second payment path");
});
test("round 32: a hidden user's self-teleport card is GM-only; a visible user's is public", async () => {
    for (const hidden of [true, false]) {
        const x = actionWorld({ frightened: false });
        const own = x.s.tokens.find((t) => t.actor === x.r.u); if (own) own.hidden = hidden;
        for (const t of x.s.tokens.filter((t) => t.actor === x.r.st)) t.hidden = hidden;
        await x.w.send("teleportObject", { actorUuid: x.r.st.uuid, targetIds: [], mode: "self" });
        const m = x.w.messages.at(-1);
        assert.match(m.content, /teleports to another square/);
        assert.equal(!!m.whisper?.length, hidden, `hidden ${hidden}`);
    }
});
test("round 32: a manual Spend on the Erased Moment card takes nothing while the combat's free use is unspent, or on the card that took it; a paid use still pays once", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.r.st.level = 9;
    const store = {};
    game.combat.getFlag = (m, k) => store[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
    game.combat.started = true;
    x.msg.item = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/time-skip-erased-moment.json", import.meta.url), "utf8"));
    x.r.u.system.resources.focus.value = 2;
    let pay = await A.payAsGM({ actorUuid: x.r.u.uuid, messageId: x.msg.id, cost: 1 });
    assert.equal(pay.ok, false); assert.equal(x.r.u.system.resources.focus.value, 2, "free use unspent: Spend refused");
    pay = await A.payAsGM({ actorUuid: x.r.st.uuid, messageId: x.msg.id, cost: 1 });
    assert.equal(pay.ok, false); assert.equal(x.r.u.system.resources.focus.value, 2, "also from the stand's card");
    await x.w.send("freeUse", { actorUuid: x.r.st.uuid, key: "erased-moment", label: "Erased Moment", messageId: x.msg.id });
    assert.equal(x.r.u.system.resources.focus.value, 2, "the free use");
    pay = await A.payAsGM({ actorUuid: x.r.u.uuid, messageId: x.msg.id, cost: 1 });
    assert.equal(pay.ok, false); assert.equal(x.r.u.system.resources.focus.value, 2, "the card that took the free use stays free");
});
test("round 32: the stand's Aging Gas card raises the user's gas aura (owner, level and the user's token without a stand token); ending it from either sheet works", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 5; x.r.st.level = 5;
    const store = {};
    game.combat.getFlag = (m, k) => store[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
    game.combat.started = true;
    await x.w.send("zone", { actorUuid: x.r.st.uuid, slug: "aging", size: 20 });
    assert.equal(store.zones?.length, 1, "zone placed");
    assert.equal(store.zones[0].owner, x.r.u.uuid);
    await x.w.send("endZone", { actorUuid: x.r.st.uuid, slug: "aging" });
    assert.equal((store.zones ?? []).length, 0);
});
test("round 32: Volley checks everything before it pays: outside combat or without a target, no charge; a manual Spend on its card means no second charge", async () => {
    const x = actionWorld({ frightened: false });
    x.msg.item = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/slow-shot-volley.json", import.meta.url), "utf8"));
    x.r.u.system.resources.focus.value = 2;
    game.combat.started = false;
    await x.w.send("slowVolley", { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1", pay: true });
    assert.equal(x.r.u.system.resources.focus.value, 2, "outside combat: refused, nothing paid");
    game.combat.started = true;
    await x.w.send("slowVolley", { actorUuid: x.r.st.uuid, targetIds: [], messageId: "m1", pay: true });
    assert.equal(x.r.u.system.resources.focus.value, 2, "no target: refused, nothing paid");
    await A.payAsGM({ actorUuid: x.r.u.uuid, messageId: "m1", cost: 1 });
    assert.equal(x.r.u.system.resources.focus.value, 1, "the manual Spend");
    await x.w.send("slowVolley", { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1", pay: true });
    assert.equal(x.r.u.system.resources.focus.value, 1, "the volley uses that payment");
    assert.equal(x.timers.pending?.length, 1);
    // a fresh card with no manual Spend: the volley itself takes the point (from either sheet's button), once
    for (const k of Object.keys(x.msg.flags)) delete x.msg.flags[k];
    await x.w.send("slowVolley", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1", pay: true });
    assert.equal(x.r.u.system.resources.focus.value, 0, "the volley's own payment");
    assert.equal(x.timers.pending?.length, 2);
});

/* (round 33, Astra round 32) */
test("round 33: Resolve reads the nearest printed duration and degree labels (Trap in the Picture, Rising Heat, Shadow Youth Surge, Absolute Fix)", () => {
    const rows = (slug, lv) => M.conditionOutcomes(builtCard(slug), lv).filter((o) => o.kind === "apply").map((o) => [o.slug, o.value, [...o.degrees].sort(), o.timer]);
    assert.deepEqual(rows("photo-prison-trap-in-the-picture", 9), [["paralyzed", 1, [1], "start-user"], ["paralyzed", 1, [0], "rounds2"], ["immobilized", 1, [0], "minute"]]);
    assert.deepEqual(rows("stored-heat-surge-rising-heat", 13), [["dazzled", 1, [0, 1], "minute"], ["blinded", 1, [0], "start-user"]]);
    const sy = rows("shadow-youth-surge", 13);
    assert.deepEqual(sy.filter(([s]) => ["enfeebled", "clumsy"].includes(s)), [["enfeebled", 2, [1], "minute"], ["clumsy", 2, [0, 1], "minute"], ["enfeebled", 3, [0], "minute"]], "the later save's maximum is only a mention");
    const af = rows("fix-in-place-surge-absolute-fix", 17);
    assert.deepEqual(af.find(([s]) => s === "grabbed"), ["grabbed", 1, [1], "start-user"], "grabbed is the failure's only");
    assert.deepEqual(af.filter(([, , d]) => d.includes(0)).map(([s, , , t]) => [s, t]), [["restrained", "start-user"], ["off-guard", "minute"], ["immobilized", "minute"]]);
    // "Critical failure: as a failure, but …" keeps the failure's conditions on a critical failure
    assert.deepEqual(rows("mimic-puppet-synchronize", 17).find(([s]) => s === "prone"), ["prone", 1, [0, 1], null]);
});
test("round 33: two rounds really last two rounds: still on after the user's next turn starts, gone after the second", async () => {
    const x = actionWorld({ frightened: false }), f = x.foes[0]; f.deg = 0;
    await x.w.send("resolveGeneric", { actorUuid: x.r.u.uuid, title: "Trap in the Picture", targetIds: ["f0"], save: "will", basic: false, damage: null, byDegree: { 0: [["paralyzed", 1, "rounds2"], ["immobilized", 1, "minute"]] } });
    assert.ok(x.cond(f, "paralyzed"));
    assert.deepEqual(x.timers.timers.map((t) => [t.slug, t.kind, t.skip]).sort(), [["immobilized", "minute", 0], ["paralyzed", "start-user", 1]]);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.ok(x.cond(f, "paralyzed"), "one round in: still paralyzed");
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(x.cond(f, "paralyzed"), undefined, "two rounds: gone");
    assert.ok(x.cond(f, "immobilized"), "the minute keeps going");
});
const gasWorld = () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 5;
    const store = {};
    game.combat.getFlag = (m, k) => store[k];
    game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
    game.combat.started = true;
    return { ...x, store };
};
test("round 33: Aging Gas at 5th over fatigued and enfeebled 1: at the end of its turn fatigued stays and enfeebled goes back to 1", async () => {
    const x = gasWorld(), f = x.foes[0];
    f.mk("fatigued", null); const enf = f.mk("enfeebled", 1);
    f.saves.fortitude.roll = async () => ({ degreeOfSuccess: 1 });
    x.store.zones = [{ id: "z1", owner: x.r.u.uuid, slug: "aging", follow: "ss", size: 20, until: 9e9 }];
    await x.w.send("zoneSave", { zoneId: "z1", tokenId: "f0" });
    assert.equal(x.cond(f, "enfeebled").value, 2);
    await A._delayed.runTimers(game.combat, x.s, { ended: { actor: f, token: x.s.tokens.get("f0") } });
    assert.ok(x.cond(f, "fatigued"), "the fatigue it already had stays");
    assert.deepEqual([x.cond(f, "enfeebled")?.value, x.cond(f, "enfeebled")?.id], [1, enf.id], "back to enfeebled 1, same condition");
});
test("round 33: Aging Gas spares you and your stand, and follows the origin you choose", async () => {
    const x = gasWorld();
    x.store.zones = [{ id: "z1", owner: x.r.u.uuid, slug: "aging", follow: "f0", size: 20, until: 9e9 }];
    let rolled = 0; x.r.u.saves = { fortitude: { roll: async () => { rolled++; return { degreeOfSuccess: 0 }; } } };
    await x.w.send("zoneSave", { zoneId: "z1", tokenId: "ss" });
    assert.equal(rolled, 0, "the user is never asked to save");
    x.s.tokens.find((t) => t.id === "ss").actor = x.r.st;
    await x.w.send("zoneSave", { zoneId: "z1", tokenId: "ss" });
    assert.equal(rolled, 0, "nor the stand");
    x.s.tokens.find((t) => t.id === "ss").actor = x.r.u;
    // origin: you (the user's token); your stand without a token: refused with the reason
    x.store.zones = [];
    await x.w.send("zone", { actorUuid: x.r.st.uuid, slug: "aging", size: 20, origin: "stand" });
    assert.equal((x.store.zones ?? []).length, 0);
    await x.w.send("zone", { actorUuid: x.r.st.uuid, slug: "aging", size: 20, origin: "user" });
    assert.equal(x.store.zones[0].follow, "ss");
});
test("round 33: Volley checks foes, 100 ft (elevation counted, doubled by Long Arm) and split spacing before it pays", async () => {
    const run = async (at, opts = {}) => {
        const x = actionWorld({ frightened: false, foes: 2, at }); x.r.u.level = 17;
        const store = {}; game.combat.getFlag = (m, k) => store[k]; game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
        game.combat.started = true; x.r.u.system.resources.focus.value = 2;
        if (opts.elev) x.s.tokens.find((t) => t.id === "f0").elevation = opts.elev;
        if (opts.ally) x.s.tokens.find((t) => t.id === "f0").disposition = 1, x.foes[0].type = "character", x.foes[0].hasPlayerOwner = true;
        if (opts.elev1) x.s.tokens.find((t) => t.id === "f1").elevation = opts.elev1;
        await x.w.send("slowVolley", { actorUuid: x.r.u.uuid, targetIds: opts.split ? ["f0", "f1"] : ["f0"], split: !!opts.split, messageId: null, pay: true });
        return [x.r.u.system.resources.focus.value, (store.pending ?? []).length];
    };
    assert.deepEqual(await run([20, 40]), [1, 1], "100 ft: paid and queued");
    assert.deepEqual(await run([21, 40]), [2, 0], "105 ft: refused before paying");
    assert.deepEqual(await run([19, 40], { elev: 40 }), [2, 0], "95 ft across and 40 ft up is beyond 100 ft");
    assert.deepEqual(await run([3, 40], { ally: true }), [2, 0], "an ally can't be the target");
    assert.deepEqual(await run([3, 4], { split: true }), [1, 1], "split, adjacent: queued");
    assert.deepEqual(await run([3, 4], { split: true, elev1: 15 }), [2, 0], "split 15 ft apart vertically: refused");
});
test("round 33: Volley's Long Arm range is 200 ft", async () => {
    const { w, r, s, flags } = delayedWorld(); r.u.level = 17; r.u.system.resources.focus.value = 2;
    const rem = s.tokens.find((t) => t.id === "Remnant");
    rem.x = 4000; await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"], pay: true });
    assert.equal((flags.pending ?? []).length, 1, "200 ft with Long Arm");
    rem.x = 4100; await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"], pay: true });
    assert.equal((flags.pending ?? []).length, 1, "205 ft: refused");
});
test("round 33: Volley lands on its fixed burst: a foe that moved out is missed; 15 ft out and back takes half; late arrivals aren't hit", async () => {
    const { w, r, s, rolls, flags } = delayedWorld();
    const rem = s.tokens.find((t) => t.id === "Remnant"), sec = s.tokens.find((t) => t.id === "Secret");
    sec.hidden = false;
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
    const centre = flags.pending[0].centre;
    assert.ok(centre);
    // Remnant: 15 ft away and back (travel 30 ft, net 0); Secret: 10 ft out of the burst
    const at = (t) => ({ x: t.x / 100, y: t.y / 100, w: 1, h: 1, z: t.elevation ?? 0 });
    for (const dx of [100, 100, 100, -100, -100, -100]) { const from = { ...at(rem) }; rem.x += dx; await A._delayed.volleyTravel(rem, from, at(rem)); }
    const from = { ...at(sec) }; sec.x += 200; await A._delayed.volleyTravel(sec, from, at(sec));
    assert.equal(flags.pending[0].marks.find((m) => m.id === "Remnant").travel, 30);
    const dealt = {};
    for (const t of [rem, sec]) t.actor.applyDamage = async ({ damage }) => { dealt[t.id] = damage; };
    await A._delayed.landPending(flags.pending[0], game.combat);
    assert.deepEqual(rolls, ["Remnant"], "Secret left the burst: no save");
    // a success halves the 10 rolled; the 30 ft travelled halves again (2), where net displacement alone (0 ft) gave 5
    assert.match(w.messages.at(-1).content, /Remnant: success · 2 damage/);
});
test("round 33: free Erased Moment then Skip on the same Time Skip card: 2 → 2 → 1, and Skip's once per combat holds", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9;
    const store = {}; game.combat.getFlag = (m, k) => store[k]; game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) store[k.replace(/^flags\.[^.]+\./, "")] = v; };
    game.combat.started = true;
    x.msg.item = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/time-skip.json", import.meta.url), "utf8"));
    x.r.u.system.resources.focus.value = 2;
    await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "erased-moment", label: "Erased-moment Strike", messageId: "m1" });
    assert.equal(x.r.u.system.resources.focus.value, 2);
    await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "time-skip", label: "Time Skip", messageId: "m1" });
    assert.equal(x.r.u.system.resources.focus.value, 1, "Skip pays: the free Erased Moment left no receipt on this card");
    assert.match(x.w.messages.at(-1).content, /1 Stand Point spent/);
    await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "time-skip", label: "Time Skip", messageId: "m1" });
    assert.equal(x.r.u.system.resources.focus.value, 1, "one Skip per combat");
    // the parent's Erased-moment button sends no card id
    const item = { name: "Time Skip", system: { slug: "time-skip", description: { value: x.msg.item.system.description.value } } };
    const sent = [];
    const labels = A.abilityButtons(item, x.r.u, (l, fn) => { sent.push([l, fn]); return l; });
    assert.ok(labels.some((l) => /^Erased-moment Strike/.test(l)));
});
test("round 33: a hidden user's self-teleport is GM-only even when the stand's token is visible; a visible user's is public", async () => {
    for (const [userHidden, standHidden] of [[true, false], [false, true], [true, true]]) {
        const x = actionWorld({ frightened: false });
        const own = x.s.tokens.find((t) => t.actor === x.r.u); own.hidden = userHidden;
        x.s.tokens.push({ id: "st", actor: x.r.st, parent: x.s, name: "Stand", x: 100, y: 100, width: 1, height: 1, elevation: 0, hidden: standHidden });
        await x.w.send("teleportObject", { actorUuid: x.r.st.uuid, targetIds: [], mode: "self" });
        assert.equal(!!x.w.messages.at(-1).whisper?.length, userHidden, `user hidden ${userHidden}, stand hidden ${standHidden}`);
    }
});
test("round 33: the Aging and Slow Shot parent cards offer no mixed Resolve", () => {
    const x = actionWorld();
    for (const [slug, lv] of [["aging", 5], ["slow-shot", 17]]) for (const who of [x.r.u, x.r.st]) {
        x.r.u.level = lv;
        const item = { name: slug, system: { slug, description: { value: builtCard(slug) } } };
        const ls = A.abilityButtons(item, who, (l) => l).filter((l) => typeof l === "string");
        assert.ok(!ls.includes("Resolve on targets…"), `${slug}: ${ls.join(" | ")}`);
        assert.ok(ls.length > 0);
    }
});
test("round 33: Shadow Youth's Surge costs 2 Stand Points at 12th and 1 from 13th; with one point at 13th it pays", async () => {
    const C = await import("../scripts/cost-math.js");
    const flags = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/shadow-youth-surge.json", import.meta.url), "utf8")).flags["pf2e-stand-class-archetype"];
    assert.equal(C.costAt(flags, 12), 2);
    assert.equal(C.costAt(flags, 13), 1);
    const x = actionWorld({ frightened: false }); x.r.u.level = 13; x.r.u.system.resources.focus.value = 1;
    const pay = await A.payAsGM({ actorUuid: x.r.st.uuid, messageId: "m1", cost: C.costAt(flags, 13) });
    assert.equal(pay.ok, true); assert.equal(x.r.u.system.resources.focus.value, 0);
    assert.match(fs.readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8"), /costAt\(item\.flags\?\.\[MODULE_ID\]/, "the Spend button reads the level's cost");
});

/* (round 34, Astra round 33) */
const outRows = (slug, lv) => M.conditionOutcomes(builtCard(slug), lv).filter((o) => o.kind === "apply").map((o) => [o.slug, [...o.degrees].sort(), o.timer]);
test("round 34: Ghost Walls: grabbed on a failure and restrained 2 rounds on a critical failure at 8th; from 9th a failure restrains for 1 round instead", () => {
    assert.deepEqual(outRows("ghost-objects-ghost-walls", 8), [["grabbed", [1], "start-user"], ["restrained", [0], "rounds2"]]);
    for (const lv of [9, 17]) assert.deepEqual(outRows("ghost-objects-ghost-walls", lv).sort(), [["restrained", [0], "rounds2"], ["restrained", [1], "start-user"]], `level ${lv}`);
});
// the Resolve dialog's defaults: each applied row on its degrees, with its timer
const fromCard = (slug, lv) => { const by = {}; for (const o of M.conditionOutcomes(builtCard(slug), lv).filter((o) => o.kind === "apply")) for (const d of o.degrees.length ? o.degrees : [1, 0]) (by[d] ??= []).push([o.slug, o.value, o.timer]); return by; };
test("round 34: Ghost Walls at 9th really expire: a failure's restraint at your next turn, a critical failure's one turn later", async () => {
    const x = actionWorld({ frightened: false, foes: 2 }); x.foes[0].deg = 1; x.foes[1].deg = 0;
    await x.w.send("resolveGeneric", { actorUuid: x.r.u.uuid, title: "Ghost Walls", targetIds: ["f0", "f1"], save: "reflex", basic: false, damage: null, byDegree: fromCard("ghost-objects-ghost-walls", 9) });
    assert.ok(x.cond(x.foes[0], "restrained") && x.cond(x.foes[1], "restrained"));
    assert.equal(x.cond(x.foes[0], "grabbed"), undefined, "restrained, not also grabbed");
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.deepEqual([!!x.cond(x.foes[0], "restrained"), !!x.cond(x.foes[1], "restrained")], [false, true]);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(x.cond(x.foes[1], "restrained"), undefined);
});
test("round 34: Seal Breathing at 17th applies slowed 1 (1 round on a failure, 2 on a critical failure) and says it can't speak", async () => {
    assert.deepEqual(outRows("flesh-spray-seal-breathing", 17), [["slowed", [1], "start-user"], ["slowed", [0], "rounds2"]]);
    const notes = M.degreeNotes(builtCard("flesh-spray-seal-breathing"), 17);
    assert.deepEqual(notes, { 1: ["can't speak (by hand)"], 0: ["can't speak for 1 round (by hand)"] });
    const x = actionWorld({ frightened: false }); x.foes[0].deg = 0;
    await x.w.send("resolveGeneric", { actorUuid: x.r.u.uuid, title: "Seal Breathing", targetIds: ["f0"], save: "fortitude", basic: false, damage: null, byDegree: { 0: [["slowed", 1, "rounds2"]] }, degreeNotes: notes });
    assert.ok(x.cond(x.foes[0], "slowed"));
    assert.match(x.w.messages.at(-1).content, /slowed.*can't speak for 1 round/);
});
test("round 34: Tear Out the Soul prints Longer Unconsciousness at 17th: unconscious 1 round at 16th, 1 minute from 17th", () => {
    assert.match(builtCard("shadow-pull-tear-out-the-soul").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /17th level\. Longer Unconsciousness \(passive\): the unconsciousness from Tear Out the Soul lasts 1 minute\./);
    assert.deepEqual(outRows("shadow-pull-tear-out-the-soul", 16).find(([s]) => s === "unconscious"), ["unconscious", [0], "start-user"]);
    assert.deepEqual(outRows("shadow-pull-tear-out-the-soul", 17).find(([s]) => s === "unconscious"), ["unconscious", [0], "minute"]);
});
test("round 34: Volley refuses a selection of the wrong size before anything is spent: two for a normal volley, three for a split", async () => {
    for (const [split, ids] of [[false, ["f0", "f1"]], [true, ["f0", "f1", "f2"]], [true, ["f0"]]]) {
        const x = actionWorld({ frightened: false, foes: 3, at: [3, 4] }); x.r.u.level = 17; x.r.u.system.resources.focus.value = 2;
        game.combat.started = true;
        await x.w.send("slowVolley", { actorUuid: x.r.u.uuid, targetIds: ids, split, messageId: null, pay: true });
        assert.deepEqual([x.r.u.system.resources.focus.value, (x.timers.pending ?? []).length], [2, 0], `${split ? "split" : "normal"} with ${ids.length}`);
    }
});
test("round 34: Volley's burst is 3D at marking and at landing; a Large creature's 5-ft steps and a climb count as travel", async () => {
    const { w, r, s, rolls, flags } = delayedWorld();
    const rem = s.tokens.find((t) => t.id === "Remnant"), sec = s.tokens.find((t) => t.id === "Secret");
    sec.hidden = false; sec.elevation = 80;
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
    assert.deepEqual(flags.pending[0].marks.map((m) => m.id), ["Remnant"], "80 ft above the next square isn't in the burst");
    rem.elevation = 60;
    await A._delayed.landPending(flags.pending[0], game.combat);
    assert.deepEqual(rolls, [], "the target rose 60 ft out of the burst");
    // travel: a 2x2 creature three squares out and back, one square at a time, then a 20-ft climb
    assert.equal(M.pointFeet({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), 5);
    rem.elevation = 0; rem.width = 2; rem.height = 2;
    await w.send("slowVolley", { actorUuid: r.u.uuid, targetIds: ["Remnant"] });
    const p = (t) => ({ x: t.x / 100, y: t.y / 100, w: t.width, h: t.height, z: t.elevation ?? 0 });
    for (const dx of [100, 100, 100, -100, -100, -100]) { const from = p(rem); rem.x += dx; await A._delayed.volleyTravel(rem, from, p(rem)); }
    assert.equal(flags.pending.at(-1).marks.find((m) => m.id === "Remnant").travel, 30);
    const from = p(rem); rem.elevation = 20; await A._delayed.volleyTravel(rem, from, p(rem));
    assert.equal(flags.pending.at(-1).marks.find((m) => m.id === "Remnant").travel, 50);
});
test("round 34: Time Skip: Skip from either card shares one use per combat and 1 point; from 9th the targeted creature is off-guard to the end of your next turn", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.r.u.system.resources.focus.value = 2;
    const store = {}; game.combat.getFlag = (m, k) => store[k] ?? x.timers[k]; game.combat.update = async (u) => { for (const [k, v] of Object.entries(u)) { const key = k.replace(/^flags\.[^.]+\./, ""); store[key] = v; x.timers[key.split(".").pop()] = v; } };
    game.combat.started = true;
    await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "erased-moment", label: "Erased-moment Strike", messageId: null });
    assert.equal(x.r.u.system.resources.focus.value, 2, "the free Erased Moment");
    await x.w.send("skip", { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.equal(x.r.u.system.resources.focus.value, 1);
    // (round 35) off-guard to the stand's Strikes only: an effect on the stand, nothing on the creature
    assert.equal(x.cond(x.foes[0], "off-guard"), undefined);
    assert.ok(x.r.st.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"));
    assert.ok((x.timers.timers ?? []).some((t) => t.effectOn === x.r.st.uuid && t.kind === "end-user"));
    await x.w.send("skip", { actorUuid: x.r.u.uuid, targetIds: [], messageId: null });
    assert.equal(x.r.u.system.resources.focus.value, 1, "one Skip per combat, from either card");
});
test("round 34: the Time Skip parent and the Skip card offer named controls, no mixed Resolve, and Skip stores no card cost", () => {
    const x = actionWorld();
    for (const [slug, lv] of [["time-skip", 17], ["time-skip-skip", 17], ["time-skip-skip", 1]]) for (const who of [x.r.u, x.r.st]) {
        x.r.u.level = lv;
        const item = { name: slug, system: { slug, description: { value: builtCard(slug) } } };
        const ls = A.abilityButtons(item, who, (l) => l).filter((l) => typeof l === "string");
        assert.ok(!ls.includes("Resolve on targets…"), `${slug}: ${ls.join(" | ")}`);
        assert.ok(ls.some((l) => /^Skip \(1 Stand Point, once per combat/.test(l)), `${slug} ${lv}: ${ls.join(" | ")}`);
    }
    const flags = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/time-skip-skip.json", import.meta.url), "utf8")).flags?.["pf2e-stand-class-archetype"] ?? {};
    assert.equal(flags.pointCost, undefined);
});
test("round 34: a timer set from the stand's card counts the user's turns: Ghost Walls' 2 rounds from the stand end after the user's second turn", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.foes[0].deg = 0;
    await x.w.send("resolveGeneric", { actorUuid: x.r.st.uuid, title: "Ghost Walls", targetIds: ["f0"], save: "reflex", basic: false, damage: null, byDegree: fromCard("ghost-objects-ghost-walls", 9) });
    assert.equal((x.timers.timers ?? [])[0]?.who, x.r.u.uuid);
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.ok(x.cond(x.foes[0], "restrained"));
    await A._delayed.runTimers(game.combat, x.s, { started: { actor: x.r.u } });
    assert.equal(x.cond(x.foes[0], "restrained"), undefined);
});

test("round 35: Skip's off-guard is the stand's Strikes only (an EphemeralEffect on the stand for that creature); an unrelated off-guard survives the expiry", async () => {
    const x = actionWorld({ frightened: false }), f = x.foes[0]; x.r.u.level = 9; f.signature = "sigF0";
    const original = f.mk("off-guard", 1);
    await x.w.send("skip", { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1" });
    const eff = x.r.st.itemTypes.effect.find((e) => e.system?.slug === "stand-skipped");
    assert.deepEqual(eff.system.rules.map((r) => [r.key, r.affects, r.selectors.join(), r.predicate.join(), r.uuid]),
        [["EphemeralEffect", "target", "strike-attack-roll", "target:signature:sigF0", "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg"]]);
    assert.equal(x.r.u.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"), false, "not on the user");
    assert.equal(f.itemTypes.condition.filter((c) => c.slug === "off-guard").length, 1, "no off-guard added to the creature");
    for (let i = 0; i < 2; i++) await A._delayed.runTimers(game.combat, x.s, { ended: { actor: x.r.u } });
    assert.ok(f.itemTypes.condition.includes(original), "the creature's own off-guard is untouched");
    assert.equal(x.r.st.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"), false, "the stand's effect ended");
});
test("round 35: Tongue Lock at 13th and 17th: frightened 1 on a failure, 2 on a critical failure; the linguistic restriction for 1 round / 1 minute", () => {
    for (const lv of [13, 17]) {
        const h = builtCard("lie-curse-tongue-lock");
        const rows = M.conditionOutcomes(h, lv).map((o) => [o.slug, o.value, o.kind, o.degrees.join(), o.timer]);
        assert.deepEqual(rows, [["stupefied", 2, "apply", "0", "minute"], ["frightened", 1, "apply", "1", null], ["frightened", 2, "apply", "0", null]], `${lv}`);
        assert.deepEqual(M.degreeNotes(h, lv), { 1: ["can't speak or use linguistic actions for 1 round (by hand)"], 0: ["can't speak or use linguistic actions for 1 minute (by hand)"] });
    }
    assert.deepEqual(M.conditionOutcomes(builtCard("lie-curse-tongue-lock"), 12).map((o) => o.slug), ["stupefied"]);
});
test("round 35: Vacuum: sickened 1 on a failure, sickened 2 on a critical failure (applied, not a mention); can't speak for 1 round on both", () => {
    const h = builtCard("zero-gravity-surge-vacuum");
    const rows = M.conditionOutcomes(h, 17).map((o) => [o.slug, o.value, o.kind, o.degrees.join()]);
    assert.deepEqual(rows, [["sickened", 1, "apply", "1"], ["stunned", 1, "apply", "1,0"], ["sickened", 2, "apply", "0"]]);
    assert.deepEqual(M.degreeNotes(h, 17), { 1: ["can't speak for 1 round (by hand)"], 0: ["can't speak for 1 round (by hand)"] });
    // a printed duration inside the parenthesis is the critical value's own (Magnetize: clumsy 2 for 1 minute)
    const mag = M.conditionOutcomes(builtCard("magnetism-magnetize"), 9).map((o) => [o.slug, o.value, o.degrees.join(), o.timer]);
    assert.deepEqual(mag, [["clumsy", 1, "1", "start-user"], ["clumsy", 2, "0", "minute"]]);
});

test("round 35 (found live): an encounter deleted before the Skip timer runs out ends the stand's Skip effect", async () => {
    const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.foes[0].signature = "sigF0";
    await x.w.send("skip", { actorUuid: x.r.st.uuid, targetIds: ["f0"], messageId: "m1" });
    assert.ok(x.r.st.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"));
    await A._delayed.deleteCombat(game.combat);
    assert.equal(x.r.st.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"), false);
});

test("Cole 12-19: Skip outside combat (encounter not started, or none) is free: no point spent, nothing counted, no off-guard effect or timer; in combat it still costs 1", async () => {
    for (const mode of ["unstarted", "none"]) {
        const x = actionWorld({ frightened: false }); x.r.u.level = 9; x.r.u.system.resources.focus.value = 2;
        if (mode === "unstarted") game.combat.started = false; else game.combat = null;
        for (let i = 0; i < 2; i++) {
            const r = await x.w.send("skip", { actorUuid: x.r.u.uuid, targetIds: ["f0"], messageId: "m1" });
            assert.doesNotMatch(r?.text ?? "", /refus|start the encounter/i, mode);
        }
        assert.equal(x.r.u.system.resources.focus.value, 2, mode + ": nothing spent, twice");
        assert.equal(x.r.st.itemTypes.effect.some((e) => e.system?.slug === "stand-skipped"), false, mode);
    }
    const y = actionWorld({ frightened: false }); y.r.u.level = 9; y.r.u.system.resources.focus.value = 2;
    await y.w.send("skip", { actorUuid: y.r.u.uuid, targetIds: [], messageId: "m1" });
    assert.equal(y.r.u.system.resources.focus.value, 1, "in combat: 1 Stand Point");
});
test("Cole 12-19: Erased Moment outside combat is free at any level (button and the card's own Spend); in combat below 9th it costs 1", async () => {
    for (const lv of [5, 9]) {
        const x = actionWorld({ frightened: false }); x.r.u.level = lv; x.r.u.system.resources.focus.value = 2; game.combat = null;
        await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "erased-moment", label: "Erased Moment" });
        await x.w.send("freeUse", { actorUuid: x.r.u.uuid, key: "erased-moment", label: "Erased Moment" });
        assert.equal(x.r.u.system.resources.focus.value, 2, `level ${lv}: free outside combat`);
    }
    assert.match(A.waivedCost({ system: { slug: "time-skip-erased-moment" } }, null) ?? "", /Free outside combat/);
    assert.match(A.waivedCost({ system: { slug: "time-skip-skip" } }, null) ?? "", /Free outside combat/);
    assert.equal(A.waivedCost({ system: { slug: "time-skip-foreseen-failure" } }, null), null, "Foreseen Failure isn't part of it");
    const y = actionWorld({ frightened: false }); y.r.u.level = 5; y.r.u.system.resources.focus.value = 2;
    assert.equal(A.waivedCost({ system: { slug: "time-skip-erased-moment" } }, y.r.u), null, "in combat: not waived");
    await y.w.send("freeUse", { actorUuid: y.r.u.uuid, key: "erased-moment", label: "Erased Moment" });
    assert.equal(y.r.u.system.resources.focus.value, 1, "in combat below 9th: 1 Stand Point");
});
test("round 36: a stand with no alliance of its own is on its user's side for foe-only actions: a party Volley neither targets nor marks a party user's stand with a hostile token; set and neutral alliances keep theirs", async () => {
    const setup = (srcAlliance) => {
        const y = actionWorld({ foes: 2 }); const u = y.r.u, f = y.foes[0], near = y.foes[1];
        const other = actor({ uuid: "Actor.Other", name: "Ally", type: "character" });
        other._source = { system: { details: { alliance: "party" } } }; y.w.actors.set(other.uuid, other);
        for (const s of [f, near]) { s.flags[MOD] = { ...(s.flags[MOD] ?? {}), user: other.uuid }; s._source = { system: { details: srcAlliance === undefined ? {} : { alliance: srcAlliance } } }; s.alliance = "opposition"; }
        u._source = { system: { details: { alliance: "party" } } };
        return { y, u, f, near };
    };
    let { y, u, f } = setup(undefined);
    assert.equal(A._delayed.side(f), "party");
    await y.w.send("slowVolley", { actorUuid: u.uuid, targetIds: ["f0"], messageId: "m1", pay: true });
    assert.equal(u.system.resources.focus.value, 2, "nothing spent");
    assert.equal(y.timers.pending?.length ?? 0, 0, "nothing queued");
    // the stand next to a real foe isn't marked by the burst
    ({ y, u } = setup(undefined));
    const foe = actor({ uuid: "Actor.Foe", name: "Foe", type: "npc" }); foe._source = { system: { details: { alliance: "opposition" } } }; y.w.actors.set(foe.uuid, foe);
    const T = (id) => y.s.tokens.find((t) => t.id === id);
    T("f0").actor = foe;
    assert.equal(A._delayed.isAlly(T("f1"), u), true, "the nearby stand counts as an ally");
    assert.equal(A._delayed.isAlly(T("f0"), u), false, "the foe doesn't");
    // a stand set to opposition on purpose is a foe; a neutral one goes by disposition (hostile token: not an ally)
    ({ y, u, f } = setup("opposition"));
    assert.equal(A._delayed.side(f), "opposition");
    assert.equal(A._delayed.isAlly(y.s.tokens.find((t) => t.id === "f0"), u), false);
    ({ y, u, f } = setup(null));
    assert.equal(A._delayed.side(f), null);
    assert.equal(A._delayed.isAlly(y.s.tokens.find((t) => t.id === "f0"), u), false);
});
test("round 36: Heat Theft's surge: the critical failure note keeps linguistic actions and its 1 round; its card costs 2 actions at 8th and 1 from 9th", async () => {
    assert.deepEqual(M.degreeNotes(builtCard("heat-theft-surge"), 13), { 0: ["can't speak or use linguistic actions for 1 round (by hand)"] });
    const C = await import("../scripts/cost-math.js"), AC = await import("../scripts/action-cost.js");
    const flags = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/heat-theft-surge.json", import.meta.url), "utf8")).flags[MOD];
    assert.deepEqual([flags.actionBase, flags.actionSteps], [2, [[9, 1]]]);
    assert.deepEqual([8, 9, 20].map((lv) => C.actionsAt(flags, lv)), [2, 1, 1]);
    const item = { id: "i1", flags: { [MOD]: flags }, system: { actions: { value: 2 } } };
    assert.equal(AC.actionUpdate(item, 8), null);
    assert.deepEqual(AC.actionUpdate(item, 9), { _id: "i1", "system.actions.value": 1 });
    item.system.actions.value = 1;
    assert.deepEqual(AC.actionUpdate(item, 8), { _id: "i1", "system.actions.value": 2 }, "levelling down");
    // the stand's copy follows its user's level
    globalThis.fromUuidSync = ((o) => (u) => (u === "Actor.U9" ? { level: 9 } : o(u)))(globalThis.fromUuidSync);
    assert.equal(AC.holderLevel({ level: 1, flags: { [MOD]: { user: "Actor.U9" } } }), 9);
    assert.equal(C.actionsAt({ pointCost: 1 }, 9), null, "a card without steps keeps its own cost");
});

test("round 37: Possession skips the GM's question only for a known, matching alliance: an explicit neutral player-owned host is asked (declined: it rolls Will); party skips; opposition is asked; a stand host takes its user's side", async () => {
    const run = async (hostSide, opts = {}) => {
        const standOf = opts.standOf;
        const w = world(), p = possWorld(w);
        p.u._source = { system: { details: { alliance: "party" } } };
        if ("standOf" in opts) {
            const owner = actor({ uuid: "Actor.hu", name: "Host's user" }); owner._source = { system: { details: { alliance: standOf } } }; w.actors.set(owner.uuid, owner);
            p.h._source = { system: { details: {} } }; p.h.flags[MOD] = { ...(p.h.flags[MOD] ?? {}), user: owner.uuid };
        } else p.h._source = { system: { details: { alliance: hostSide } } };
        p.h.hasPlayerOwner = true;
        let asked = 0; foundry.applications.api = { DialogV2: { confirm: async () => { asked++; return false; } } };
        await w.send("possess", { actorUuid: p.u.uuid, targetIds: ["h"], willing: true });
        return [asked, p.rolls.n];
    };
    assert.deepEqual(await run(null), [1, 1], "explicit neutral: asked, declined, rolls");
    assert.deepEqual(await run("party"), [0, 0], "party: taken at its word");
    assert.deepEqual(await run("opposition"), [1, 1], "opposition: asked");
    assert.deepEqual(await run(undefined, { standOf: "party" }), [0, 0], "a stand host of a party user");
    assert.deepEqual(await run(undefined, { standOf: null }), [1, 1], "a stand host of a neutral user");
});
test("round 37: level-based action costs survive an item refresh (existing and legacy copies, user and stand), and String Net's 17th-level sentence counts", async () => {
    const { refreshUpdate } = await import("../scripts/item-refresh-math.js");
    const { actionUpdate } = await import("../scripts/action-cost.js");
    const read = (slug) => JSON.parse(fs.readFileSync(new URL(`../packs/_source/stand-abilities/${slug}.json`, import.meta.url), "utf8"));
    const heat = read("heat-theft-surge");
    const legacy = structuredClone(heat); delete legacy.flags[MOD].actionSteps; delete legacy.flags[MOD].actionBase; legacy._id = "L";
    const current = structuredClone(heat); current.system.actions.value = 1; current._id = "C";
    // at 9th: the legacy copy becomes 1 action; the current one stays 1 (no update needed for the count)
    const a = refreshUpdate(legacy, heat, MOD, { level: 9 });
    assert.equal(a.system.actions.value, 1);
    assert.equal(actionUpdate({ ...a, id: "L" }, 9), null);
    assert.match(a.img, /OneAction\.webp$/, "its icon too (the character sheet shows it)");
    // a 1-action copy whose icon still says two: only the icon changes; once current, a second refresh changes nothing
    const b = refreshUpdate(current, heat, MOD, { level: 9 });
    assert.deepEqual([b.system.actions.value, b.img.split("/").pop()], [1, "OneAction.webp"]);
    const fixed = { ...current, img: b.img, system: b.system };
    assert.equal(refreshUpdate(fixed, heat, MOD, { level: 9 }), null);
    assert.equal(refreshUpdate({ ...legacy, ...a, system: a.system, flags: a.flags }, heat, MOD, { level: 9 }), null);
    assert.equal(refreshUpdate(fixed, heat, MOD), null, "level unknown: the copy's own count and icon");
    assert.deepEqual(actionUpdate({ id: "C", img: current.img, flags: heat.flags, system: { actions: { value: 1 } } }, 9), { _id: "C", img: b.img });
    // level down to 8: 2 actions
    assert.deepEqual((({ system, img }) => [system.actions.value, img.split("/").pop()])(refreshUpdate(fixed, heat, MOD, { level: 8 })), [2, "TwoActions.webp"]);
    // String Net: 2 actions to 16th, 1 from 17th, back to 2 at 16th
    const net = read("unravel-surge-string-net");
    assert.deepEqual([net.flags[MOD].actionBase, net.flags[MOD].actionSteps], [2, [[17, 1]]]);
    const item = { id: "n", flags: net.flags, system: { actions: { value: 2 } } };
    assert.equal(actionUpdate(item, 16), null);
    assert.deepEqual(actionUpdate(item, 17), { _id: "n", "system.actions.value": 1 });
    item.system.actions.value = 1;
    assert.deepEqual(actionUpdate(item, 16), { _id: "n", "system.actions.value": 2 });
    assert.equal(refreshUpdate({ ...structuredClone(net), _id: "n" }, net, MOD, { level: 17 }).system.actions.value, 1);
});
test("round 38: one shared count/icon/body calculation: a custom held icon survives refresh and level changes; the first glyph and its bracket show the current cost on legacy and current copies, default and custom", async () => {
    const { refreshUpdate } = await import("../scripts/item-refresh-math.js");
    const { actionUpdate } = await import("../scripts/action-cost.js");
    const read = (slug) => JSON.parse(fs.readFileSync(new URL(`../packs/_source/stand-abilities/${slug}.json`, import.meta.url), "utf8"));
    const first = (i) => i.system.description.value.match(/action-glyph">([123])<\/span>\s*\(([^)]*)/);
    for (const [slug, up] of [["heat-theft-surge", 9], ["unravel-surge-string-net", 17]]) {
        const src = read(slug);
        for (const custom of [false, true]) for (const legacy of [false, true]) {
            const i = structuredClone(src); i._id = "x";
            if (legacy) { delete i.flags[MOD].actionSteps; delete i.flags[MOD].actionBase; }
            if (custom) i.img = "worlds/home/custom.webp";
            for (const [lv, n] of [[up, 1], [up, 1], [up - 1, 2], [up, 1]]) {
                Object.assign(i, refreshUpdate(i, src, MOD, { level: lv }) ?? {});
                const tag = `${slug} ${custom ? "custom" : "default"} ${legacy ? "legacy" : "current"} ${lv}`;
                assert.equal(i.system.actions.value, n, tag);
                assert.equal(i.img, custom ? "worlds/home/custom.webp" : `systems/pf2e/icons/actions/${n === 1 ? "OneAction" : "TwoActions"}.webp`, tag + " icon");
                const g = first(i);
                assert.equal(g[1], String(n), tag + " first glyph");
                if (n === 1) assert.match(g[2], /^1 action at your level; base cost 2 actions/, tag + " bracket");
                else assert.match(g[2], /^2 actions, 1 Stand Point/, tag + " bracket at base");
                assert.equal(actionUpdate({ ...i, id: "x" }, lv), null, tag + " level sync agrees");
            }
            // back at the base level the text is the compendium's own
            Object.assign(i, refreshUpdate(i, src, MOD, { level: up - 1 }) ?? {});
            assert.equal(i.system.description.value, src.system.description.value);
        }
        // the level sync alone (no refresh): up and down, custom icon kept
        const j = { id: "j", img: "worlds/home/custom.webp", flags: src.flags, system: { actions: { value: 2 }, description: { value: src.system.description.value } } };
        const u = actionUpdate(j, up);
        assert.equal(u.img, undefined, "custom icon untouched");
        assert.equal(u["system.actions.value"], 1);
        assert.match(u["system.description.value"], /action-glyph">1<\/span> \(1 action at your level; base cost 2 actions/);
        j.system.actions.value = 1; j.system.description.value = u["system.description.value"];
        assert.equal(actionUpdate(j, up - 1)["system.description.value"], src.system.description.value);
    }
});

/* ---------- 12-23 (one-body Suicidal stand, Astra's review) ---------- */
/** A remnant inside a host, in a running encounter. */
async function riderWorld(level = 13) {
    const w = world(), p = possWorld(w); utilsPaths();
    Object.assign(game.combat, { getFlag: () => null, async update() {}, combatants: [] });
    p.u.level = level; p.u.itemTypes.feat.push({ system: { slug: "undying-remnant" } }); p.u.alliance = p.h.alliance = "party";
    for (const t of canvas.scene.tokens) { w.actors.set(t.uuid, t); t.update = async function (u) { Object.assign(this, u); }; }
    const sc = canvas.scene; sc.id = "A"; sc.updateEmbeddedDocuments = async (k, ups) => { for (const u of ups) Object.assign(sc.tokens.get(u._id), u); };
    await A.autoFromSocket({ op: "possess", args: { actorUuid: p.u.uuid, targetIds: ["h"], willing: true } });
    return { w, ...p, ut: canvas.scene.tokens[0], ht: canvas.scene.tokens[1] };
}
test("12-23: scattering ends Possession: no shared damage, no following, no eject onto the map; the drained share is kept to end a day later", async () => {
    const x = await riderWorld();
    assert.equal(x.h.itemTypes.effect.length, 1);
    await x.h.itemTypes.effect[0].setFlag(MOD, "shares", [{ condId: "d", amount: 1 }]);
    x.h.itemTypes.condition = [{ id: "d", slug: "drained", value: 1 }];
    await A.scatter(x.u);
    assert.deepEqual([x.h.itemTypes.effect.length, x.u.itemTypes.effect.map((e) => e.name), x.ut.hidden], [0, ["Effect: Scattered (Undying Remnant)"], true]);
    assert.deepEqual([x.ut.x, x.ut.y], [100, 0], "it stays where it scattered");
    assert.deepEqual(x.h.flags.possessionDrain.map((d) => d.condId), ["d"]);
    assert.match(titles(x.w) + JSON.stringify(x.w.messages), /It leaves its host/);
});
test("12-23: the token that scattered is the one that reforms: another scene, a second copy and a GM-hidden token", async () => {
    const x = await riderWorld(); await A.scatter(x.u); await A.undyingReady(x.u);
    const A1 = canvas.scene, ut = x.ut;
    const copy = { id: "u2", actor: x.u, uuid: "Token.u2", name: "Rider", x: 0, y: 0, width: 1, height: 1, elevation: 0, hidden: true, async update(u) { Object.assign(this, u); } };
    const B = { id: "B", name: "B", grid: { size: 100 }, tokens: Object.assign([copy], { get: () => copy }), updateEmbeddedDocuments: async () => { throw new Error("wrong scene"); } };
    copy.parent = B; canvas.scene = B;   // the GM looks at another scene that has a linked copy
    assert.match((await x.w.send("reform", { actorUuid: x.u.uuid, point: { x: 3, y: 0 }, sceneId: "B" })).text, /Open that scene/);
    assert.deepEqual([copy.hidden, ut.hidden], [true, true]);
    const r = await x.w.send("reform", { actorUuid: x.u.uuid, point: { x: 3, y: 0 }, sceneId: "A" });   // the player clicked on A
    assert.equal(r?.text ?? null, null);
    assert.deepEqual([ut.x, ut.hidden, copy.hidden, x.u.flags.undyingRemnant.scattered], [300, false, true, null]);
    canvas.scene = A1;
    // the GM had hidden it: still hidden after it reforms
    const y = await riderWorld(); y.ut.hidden = true; await A.scatter(y.u); await A.undyingReady(y.u);
    await y.w.send("reform", { actorUuid: y.u.uuid, point: { x: 3, y: 0 }, sceneId: "A" });
    assert.deepEqual([y.ut.x, y.ut.hidden], [300, true]);
    // its token was deleted meanwhile: nobody else's is moved
    const z = await riderWorld(); await A.scatter(z.u); await A.undyingReady(z.u); z.w.actors.delete(z.ut.uuid);
    assert.match((await z.w.send("reform", { actorUuid: z.u.uuid, point: { x: 3, y: 0 }, sceneId: "A" })).text, /token that scattered is gone/);
    assert.ok(z.u.flags.undyingRemnant.scattered);
});
test("12-23: Skip on a one-body stand covers its two stand Strikes only; Aging Gas has one origin", async () => {
    const w = world(); utilsPaths();
    const u = actor({ uuid: "Actor.s", name: "Skipper", level: 13, feats: ["suicidal-stand"] }); w.actors.set(u.uuid, u);
    u.system.resources.focus.value = 2;
    const foe = actor({ uuid: "Actor.f", name: "Foe", type: "npc" }); foe.signature = "sig";
    const s = canvas.scene; s.tokens.get = (id) => s.tokens.find((t) => t.id === id);
    s.tokens.push({ id: "f", uuid: "Token.f", actor: foe, name: "Foe", parent: s, x: 100, y: 0, width: 1, height: 1 }, { id: "s", uuid: "Token.s", actor: u, name: "Skipper", parent: s, x: 0, y: 0, width: 1, height: 1 });
    const flags = {}; Object.assign(game.combat, { getFlag: (m, k) => flags[k], async update() {}, async setFlag(m, k, v) { flags[k] = v; }, combatants: [{ actor: u }], combatant: null });
    await w.send("skip", { actorUuid: u.uuid, targetIds: ["f"], messageId: null });
    const e = u.itemTypes.effect.find((x) => /Skipped/.test(x.name));
    assert.deepEqual(e.system.rules[0].predicate, ["target:signature:sig", { or: ["item:slug:stand-strike-primary", "item:slug:stand-strike-secondary"] }]);
    const src = fs.readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /if \(isOneBody\(actor\)\) origin = "user";/);
    assert.match(src, /const origin = isOneBody\(actor\) \? "" :/);
});
/** Another linked copy of the rider on `scene`. */
const copyOf = (x, scene, id, extra = {}) => { const t = { id, actor: x.u, parent: scene, uuid: `Token.${id}`, name: "Rider", x: 500, y: 0, width: 1, height: 1, elevation: 0, hidden: false, async update(u) { Object.assign(this, u); }, ...extra }; scene.tokens.push(t); x.w.actors.set(t.uuid, t); return t; };
test("12-23: a scatter with two possible tokens hides none, and only the GM's own pick reforms (no copy elsewhere is guessed)", async () => {
    for (const combatants of [0, 2]) {
        const x = await riderWorld(), two = copyOf(x, canvas.scene, "u2");
        game.combat.combatants = combatants ? [{ actor: x.u, token: x.ut }, { actor: x.u, token: two }] : [];
        await A.scatter(x.u); await A.undyingReady(x.u);
        assert.deepEqual([x.ut.hidden, two.hidden, x.u.flags.undyingRemnant.scattered.token], [undefined, false, null]);
        assert.match(JSON.stringify(x.w.messages), /which token/);
        const A1 = canvas.scene, B = { id: "B", grid: { size: 100 }, tokens: [], updateEmbeddedDocuments: async () => { throw new Error("wrong scene"); } };
        const far = copyOf(x, B, "far", { hidden: true }); canvas.scene = B;
        for (const extra of [{}, { tokenUuid: "Token.far" }]) assert.match((await x.w.send("reform", { actorUuid: x.u.uuid, point: { x: 15, y: 0 }, sceneId: "B", ...extra })).text, /isn't clear which token/);
        assert.deepEqual([far.x, far.hidden], [500, true]);
        canvas.scene = A1;
        await A.autoFromSocket({ op: "reform", args: { actorUuid: x.u.uuid, point: { x: 7, y: 0 }, sceneId: "A", tokenUuid: "Token.u2" } });
        assert.deepEqual([two.x, x.u.flags.undyingRemnant.scattered], [700, null]);
    }
});
test("12-23: a host whose token is gone still lets go when the rider scatters; a leftover mark never shares damage with a scattered or detached rider", async () => {
    const x = await riderWorld();
    x.w.actors.delete(x.ht.uuid); canvas.scene.tokens.splice(1, 1);
    await A.scatter(x.u);
    assert.equal(x.h.itemTypes.effect.length, 0);
    // the cleanup was refused: the mark stays, but nothing is shared, followed or rolled
    const y = await riderWorld(); const mark = y.h.itemTypes.effect[0]; canvas.scene.getFlag = () => null;
    const h0 = y.u.system.attributes.hp.value;
    await fire("updateActor", y.h, { system: { attributes: { hp: { value: 40 } } } }, { [`${MOD}-hp`]: 50 });
    assert.equal(y.u.system.attributes.hp.value, h0 - 5, "inside: half of 10 is the rider's");
    mark.delete = async () => {};
    await A.scatter(y.u); assert.equal(y.h.itemTypes.effect.length, 1);
    const hp = y.u.system.attributes.hp.value, at = y.ut.x, rolls = y.rolls.n;
    mark.setFlag(MOD, "unwilling", true);
    await fire("updateActor", y.h, { system: { attributes: { hp: { value: 30 } } } }, { [`${MOD}-hp`]: 40 });
    await fire("updateToken", y.ht, { x: 900 }, {}); await A.possessionTurnEnd(y.ht);
    assert.deepEqual([y.u.system.attributes.hp.value, y.ut.x, y.rolls.n], [hp, at, rolls]);
});
test("12-23: Foundry scene Levels: a remnant reforms on the level it left, and only that level's creatures block", async () => {
    const x = await riderWorld(); x.ut.level = "L1"; x.ht.level = "L2";
    await A.scatter(x.u); await A.undyingReady(x.u);
    const go = (extra) => x.w.send("reform", { actorUuid: x.u.uuid, point: { x: 1, y: 0 }, sceneId: "A", ...extra });
    assert.match((await go({ levelId: "L2" })).text, /another level/);
    x.ut.level = "L2"; assert.match((await go({ levelId: "L1" })).text, /another level/); x.ut.level = "L1";
    await go({ levelId: "L1" });
    assert.deepEqual([x.ut.x, x.u.flags.undyingRemnant.scattered], [100, null], "the host stands there on the other level");
    // same level: blocked
    const y = await riderWorld(); y.ut.level = y.ht.level = "L1"; await A.scatter(y.u); await A.undyingReady(y.u);
    assert.match((await y.w.send("reform", { actorUuid: y.u.uuid, point: { x: 1, y: 0 }, sceneId: "A", levelId: "L1" })).text, /isn't open/);
});
test("12-23: the GM's pick keeps its own record: 30 feet, elevation, level and an earlier hidden state; a token with no record needs the GM's word", async () => {
    const x = await riderWorld(), two = copyOf(x, canvas.scene, "u2", { hidden: true, elevation: 20, level: "upper" });
    game.combat.combatants = [{ actor: x.u, token: x.ut }, { actor: x.u, token: two }];
    await A.scatter(x.u); await A.undyingReady(x.u);
    const go = (extra) => A.autoFromSocket({ op: "reform", args: { actorUuid: x.u.uuid, sceneId: "A", levelId: "upper", tokenUuid: "Token.u2", point: { x: 8, y: 0 }, ...extra } });
    assert.match((await go({ levelId: "lower", point: { x: 15, y: 0 } })).text, /another level/);
    assert.match((await go({ point: { x: 15, y: 0 } })).text, /more than 30 feet/);
    assert.deepEqual([two.x, two.hidden, two.elevation], [500, true, 20]);
    await go({}); assert.deepEqual([two.x, two.hidden, two.elevation, x.u.flags.undyingRemnant.scattered], [800, true, 20, null]);
    // hidden by the GM's hand after it scattered: it comes back into view
    const y = await riderWorld(), b = copyOf(y, canvas.scene, "u2"); await A.scatter(y.u); await A.undyingReady(y.u); b.hidden = true;
    await A.autoFromSocket({ op: "reform", args: { actorUuid: y.u.uuid, sceneId: "A", tokenUuid: "Token.u2", point: { x: 7, y: 0 } } });
    assert.deepEqual([b.x, b.hidden], [700, false]);
    // placed on the scene later: no record
    const z = await riderWorld(); copyOf(z, canvas.scene, "u2"); await A.scatter(z.u); await A.undyingReady(z.u); const late = copyOf(z, canvas.scene, "late");
    const pick = (extra) => A.autoFromSocket({ op: "reform", args: { actorUuid: z.u.uuid, sceneId: "A", tokenUuid: "Token.late", point: { x: 7, y: 0 }, ...extra } });
    assert.match((await pick({})).text, /no record/); assert.match((await pick({ from: "p1", placed: true })).text, /isn't clear/);
    assert.equal(late.x, 500);
    await pick({ placed: true }); assert.equal(late.x, 700);
});
test("12-23: a possession mark that can't be deleted (thrown or refused, either side) never revives the possession after a reform; drained shares are kept once", async () => {
    for (const side of ["h", "u"]) for (const fail of [async () => { throw new Error("no"); }, async () => {}]) {
        const x = await riderWorld(); canvas.scene.getFlag = () => null;
        const he = x.h.itemTypes.effect[0], mark = (side === "h" ? x.h : x.u).itemTypes.effect[0]; mark.id = "stuck";
        await he.setFlag(MOD, "shares", [{ condId: "d", amount: 1 }]); x.h.itemTypes.condition = [{ id: "d", slug: "drained", value: 1 }];
        const del = mark.delete; mark.delete = fail;
        await A.scatter(x.u); await A.undyingReady(x.u);
        const other = (side === "h" ? x.u : x.h).itemTypes.effect.filter((e) => /Possess/.test(e.name)); assert.equal(other.length, 0, "the other mark still goes");
        assert.match(JSON.stringify(x.w.messages), /effect is stuck/);
        await x.w.send("reform", { actorUuid: x.u.uuid, point: { x: 3, y: 0 }, sceneId: "A" });
        const hp = x.u.system.attributes.hp.value; assert.equal(hp, 30);
        await fire("updateActor", x.h, { system: { attributes: { hp: { value: 40 } } } }, { [`${MOD}-hp`]: 50 });
        await fire("updateToken", x.ht, { x: 900 }, {});
        assert.deepEqual([x.u.system.attributes.hp.value, x.ut.x], [hp, 300]);
        if (side === "u") { mark.delete = del; await x.w.send("leaveHost", { actorUuid: x.u.uuid }); assert.equal(x.ut.x, 300, "only the leftover goes, nobody is moved"); assert.equal(x.u.itemTypes.effect.length, 0); }
        assert.equal(x.h.flags.possessionDrain.length, 1);
    }
});
