// (12-19, round 21) type actions: Switch Acts, Vessel / Living Vessel / Vessel Guard, Worn Stand, Possession and Leave Host
import { test } from "node:test";
import assert from "node:assert/strict";

const MOD = "pf2e-stand-class-archetype";
globalThis.Hooks ??= { on() {}, once() {}, off() {} };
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
    await a.setFlag(MOD, "possessionDrain", [{ amount: 3, until: 1000 + 86400, by: "Actor.u" }]);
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
