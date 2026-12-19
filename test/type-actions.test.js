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
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false });
    await w.send("vesselGuard", { actorUuid: u.uuid });
    assert.equal(u.system.attributes.hp.value, 29, "Hardness 9 off the 15");
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:1", at: Date.now(), guarded: false });
    assert.match((await w.send("vesselGuard", { actorUuid: u.uuid })).text, /once per round/);
    blade.isHeld = false; game.combat.round = 2;
    await u.setFlag(MOD, "lastHit", { loss: 15, round: "c1:2", at: Date.now(), guarded: false });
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
    await u.setFlag(MOD, "lastHit", { loss: 20, tempLoss: 20, round: "c1:1", at: Date.now(), guarded: false });
    await w.send("vesselGuard", { actorUuid: u.uuid });
    assert.deepEqual([u.system.attributes.hp.value, u.system.attributes.hp.temp], [40, 43]);
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8");
    assert.match(src, /hpBack = Math\.min\(riderTakes, loss - tempLoss\), tempBack = riderTakes - hpBack/);
});
