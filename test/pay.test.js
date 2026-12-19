// (12-19, Astra round 2 S4) payAsGM: two cards can't share the last point; a failed receipt still reports the debit
import { test } from "node:test";
import assert from "node:assert/strict";

const MOD = "pf2e-stand-class-archetype";
const tick = () => new Promise((r) => setTimeout(r, 5));
function setup({ focus = 1, receiptFails = false } = {}) {
    const actors = new Map();
    const user = { uuid: "Actor.user", name: "Lena", type: "character", system: { resources: { focus: { value: focus, max: 2 } } },
        getFlag: (m, k) => (k === "stand" ? "Actor.stand" : undefined),
        async update(u) { await tick(); this.system.resources.focus.value = u["system.resources.focus.value"]; } };
    const stand = { uuid: "Actor.stand", name: "Loom", type: "npc", system: {}, getFlag: (m, k) => (k === "user" ? "Actor.user" : undefined) };
    actors.set(user.uuid, user); actors.set(stand.uuid, stand);
    const msg = (id) => ({ id, flags: {}, speaker: {}, getFlag(m, k) { return this.flags[k]; },
        async setFlag(m, k, v) { await tick(); this.flags[k] = v; },
        async update(u) { await tick(); for (const [k, v] of Object.entries(u)) { const key = k.split(".").pop(); if (key.startsWith("-=")) delete this.flags[key.slice(2)]; else this.flags[key] = v; } } });
    const messages = new Map([["m1", msg("m1")], ["m2", msg("m2")]]);
    const receipts = [];
    const gm = { id: "gm" };
    globalThis.game = { user: gm, users: { activeGM: gm }, messages: { get: (id) => messages.get(id) } };
    globalThis.fromUuidSync = (u) => actors.get(u) ?? null;
    globalThis.ChatMessage = { create: async (d) => { await tick(); if (receiptFails) throw new Error("receipt"); receipts.push(d); } };
    globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
    return { user, messages, receipts };
}

globalThis.Hooks ??= { on() {}, once() {}, off() {} };
const A = await import("../scripts/automation.js");

test("two cards, one point left: only one is paid (player via stand mirror and GM via user, at once)", async () => {
    const { user, messages, receipts } = setup({ focus: 1 });
    const [a, b] = await Promise.all([
        A.payAsGM({ actorUuid: "Actor.stand", messageId: "m1", cost: 1 }),
        A.payAsGM({ actorUuid: "Actor.user", messageId: "m2", cost: 1 })]);
    assert.deepEqual([a.ok, b.ok], [true, false]);
    assert.equal(user.system.resources.focus.value, 0);
    assert.equal(messages.get("m1").flags.spent, 1);
    assert.equal(messages.get("m2").flags.spent, undefined);
    assert.equal(receipts.length, 1);
});

test("the same card clicked twice at once pays once", async () => {
    const { user } = setup({ focus: 2 });
    const r = await Promise.all([1, 2, 3].map(() => A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1 })));
    assert.equal(user.system.resources.focus.value, 1);
    assert.equal(r.filter((x) => x.ok && !x.already).length, 1);
});

test("a failed receipt after the debit reports the payment (ok, with a warning), and the paid use completes once", async () => {
    const { user, messages } = setup({ focus: 1, receiptFails: true });
    const r = await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1, use: true });
    assert.equal(r.ok, true);
    assert.match(r.text, /spent 1 Stand Point \(0 left\).*receipt/);
    assert.equal(user.system.resources.focus.value, 0);
    assert.equal(messages.get("m1").flags.used, true);
    const again = await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1, use: true });
    assert.equal(again.ok, false, "the paid use is done");
});
