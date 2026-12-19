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

// (12-19, Astra rounds 5-6) Pull Across through the GM operation: the first use each combat costs nothing and is claimed by the GM
// before its roll, one request at a time per user and ability; stale dialogs and vanished targets roll nothing and use nothing;
// the free card keeps its receipt after the combat; the next card costs one, once; a new combat has its own first use
function pullSetup({ focus = 2 } = {}) {
    const env = setup({ focus });
    const { user, messages } = env;
    const flags = {};
    user.getFlag = (m, k) => (k === "stand" ? "Actor.stand" : flags[k]);
    user.setFlag = async (m, k, v) => { await tick(); flags[k] = v; };
    for (const m of messages.values()) m.item = { system: { slug: "dimension-step-pull-across", description: { value: "<p>Your first Pull Across each combat costs no Stand Point and has the incapacitation trait (first use: …), but on a failure it's stunned 1 instead.</p>" } } };
    game.combat = { id: "c1" };
    globalThis.ChatMessage.getSpeaker = () => ({});
    globalThis.foundry = { applications: { ux: { TextEditor: { implementation: { enrichHTML: async (x) => x } } } } };
    const rolls = [];
    const diego = { name: "Diego", id: "diego", actor: { saves: { will: { roll: async (o) => { await tick(); rolls.push(o.extraRollOptions.includes("item:trait:incapacitation")); return { degreeOfSuccess: 2 }; } } }, itemTypes: { condition: [] } } };
    globalThis.canvas = { scene: { tokens: new Map([["diego", diego]]) } };
    const notices = [];
    globalThis.ui.notifications.warn = (t) => notices.push(t);
    game.socket = { emit() {} };
    const args = (messageId, first = true, combat = "c1") => ({ actorUuid: "Actor.user", title: "Pull Across", targetIds: ["diego"], save: "will", traits: first ? ["incapacitation"] : [], byDegree: first ? { 1: [["stunned", 1, null]] } : {}, firstUseMark: { ownerUuid: "Actor.user", key: "pull-across", combat, first, messageId }, from: "player" });
    const send = (a) => A.autoFromSocket({ op: "resolveGeneric", args: a });
    return { ...env, flags, rolls, notices, args, send, canvas: globalThis.canvas };
}

test("Pull Across: a target gone from the scene rolls nothing, posts nothing and leaves the first use", async () => {
    const t = pullSetup();
    t.canvas.scene.tokens.clear();
    await t.send(t.args("m1"));
    assert.equal(t.flags["firstUse.pull-across"], undefined);
    assert.equal(t.receipts.length, 0);
    assert.match(t.notices[0], /still available/);
});

test("Pull Across: two first-use dialogs (parent and mirror), sent together or one after the other: one incapacitation roll", async () => {
    for (const together of [true, false]) {
        const t = pullSetup();
        if (together) await Promise.all([t.send(t.args("m1")), t.send(t.args("m2"))]);
        else { await t.send(t.args("m1")); await t.send(t.args("m2")); }
        assert.deepEqual(t.rolls, [true], `together=${together}`);
        assert.equal(t.flags["firstUse.pull-across"].messageId, "m1");
        assert.equal(t.receipts.length, 1, "one result card");
        assert.match(t.notices.at(-1), /already resolved.*Open Resolve again/);
    }
});

test("Pull Across: a dialog opened before the combat changed, or opened as a later use when it's now the first, rolls nothing", async () => {
    const t = pullSetup();
    await t.send(t.args("m1", true, "c0"));            // opened in the combat before
    await t.send(t.args("m1", false, "c1"));           // opened as a later use, but nothing has been used in c1
    assert.deepEqual(t.rolls, []);
    assert.match(t.notices[0], /combat changed/);
    assert.match(t.notices[1], /now the free first use/);
    await t.send(t.args("m1"));
    await t.send(t.args("m2", false));                 // a later use after the first: rolls without incapacitation
    assert.deepEqual(t.rolls, [true, false]);
});

test("Pull Across: a resolution that throws gives the first use back", async () => {
    const t = pullSetup();
    t.canvas.scene.tokens.get("diego").actor.saves.will.roll = async () => { throw new Error("roll failed"); };
    // (12-19, Astra round 20) a thrown roll is no result: the op refuses (SaveIncomplete) instead of throwing, and the use is given back
    await t.send(t.args("m1"));
    assert.equal(t.flags["firstUse.pull-across"] ?? null, null);
    assert.equal(A.firstUseOf(t.messages.get("m1").item, t.user, "m2").available, true);
});

test("Pull Across: free card (Spend refused, paid use free), still free after resolving and after the combat; the next card pays once", async () => {
    const t = pullSetup({ focus: 2 });
    const spend1 = await A.payAsGM({ actorUuid: "Actor.stand", messageId: "m1", cost: 1 });
    assert.equal(spend1.ok, false);
    assert.match(spend1.text, /free first use/);
    assert.deepEqual(await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1, use: true }), { ok: true, free: true });
    await t.send(t.args("m1"));                                     // resolved from m1 (the stand's mirror card in play)
    assert.equal(t.messages.get("m1").flags.free, true, "m1 keeps its free receipt");
    assert.equal(A.firstUseOf(t.messages.get("m1").item, { type: "npc", getFlag: (m, k) => (k === "user" ? "Actor.user" : undefined) }, "m2").available, false, "the mirror sees the user's first use");
    assert.equal((await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1 })).ok, false);
    const r = await Promise.all([1, 2].map(() => A.payAsGM({ actorUuid: "Actor.stand", messageId: "m2", cost: 1 })));
    assert.equal(r.filter((x) => x.ok && !x.already).length, 1);
    assert.equal(t.user.system.resources.focus.value, 1);
    delete game.combat;                                             // the combat ends
    assert.equal((await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1 })).ok, false, "m1 is still free after the combat");
    assert.equal(t.user.system.resources.focus.value, 1);
    t.messages.set("m3", { ...t.messages.get("m2"), id: "m3", flags: {} });
    t.messages.get("m3").getFlag = function (m, k) { return this.flags[k]; };
    t.messages.get("m3").update = async function (u) { for (const [k, v] of Object.entries(u)) this.flags[k.split(".").pop()] = v; };
    assert.equal((await A.payAsGM({ actorUuid: "Actor.user", messageId: "m3", cost: 1 })).ok, true, "a new card out of combat costs one");
    assert.equal(t.user.system.resources.focus.value, 0);
    game.combat = { id: "c2" };
    assert.equal(A.firstUseOf(t.messages.get("m1").item, t.user, "m3").available, true, "a new combat has its own first use");
});

// (12-19, Astra round 7) interruptions around the first use
for (const change of ["targets", "combat"]) test(`Pull Across: the ${change} change while the claim is being written: nothing rolled, the use given back, a notice`, async () => {
    const t = pullSetup();
    const write = t.user.setFlag;
    let once = true;
    t.user.setFlag = async (...a) => { await write(...a); if (once) { once = false; if (change === "targets") t.canvas.scene.tokens.clear(); else game.combat = { id: "c2" }; } };
    await t.send(t.args("m1"));
    assert.deepEqual(t.rolls, []);
    assert.equal(t.receipts.length, 0);
    assert.equal(t.flags["firstUse.pull-across"] ?? null, null);
    assert.match(t.notices.at(-1), change === "targets" ? /still available/ : /combat changed/);
});

test("Pull Across: a save with no result applies nothing and gives the use back; a real critical failure still counts", async () => {
    const t = pullSetup();
    const target = t.canvas.scene.tokens.get("diego").actor;
    const applied = [];
    target.saves.will.roll = async () => null;
    target.increaseCondition = async (slug) => applied.push(slug);
    await t.send(t.args("m1"));
    assert.deepEqual(applied, []);
    assert.equal(t.receipts.length, 0);
    assert.equal(t.flags["firstUse.pull-across"] ?? null, null);
    assert.ok(t.notices.some((n) => /gave no result/.test(n)));
    target.saves.will.roll = async () => ({ degreeOfSuccess: 0 });
    await t.send(t.args("m1"));
    assert.equal(t.flags["firstUse.pull-across"].messageId, "m1", "degree 0 is a result");
    assert.equal(t.receipts.length, 1);
});

test("Pull Across: the free receipt kept on the user when the card's flag can't be written: not chargeable after the combat", async () => {
    const t = pullSetup({ focus: 2 });
    t.messages.get("m1").setFlag = async () => { throw new Error("receipt failed"); };
    await t.send(t.args("m1"));
    delete game.combat;
    assert.equal((await A.payAsGM({ actorUuid: "Actor.user", messageId: "m1", cost: 1 })).ok, false);
    assert.equal(t.user.system.resources.focus.value, 2);
    assert.equal(A.freeReceipt(t.messages.get("m1"), t.user), true);
    assert.equal(A.freeReceipt(t.messages.get("m2"), t.user), false);
});

test("Pull Across: a result card that fails to post keeps the rolled use spent, warns, and is posted with the next result", async () => {
    const t = pullSetup();
    const post = ChatMessage.create;
    ChatMessage.create = async () => { throw new Error("post failed"); };
    await t.send(t.args("m1"));
    ChatMessage.create = post;
    assert.equal(t.flags["firstUse.pull-across"].messageId, "m1", "the use stays spent");
    assert.equal(t.messages.get("m1").flags.free, true);
    assert.match(t.notices.at(-1), /couldn't be posted/);
    await t.send(t.args("m2"));                                     // stale: the first use is spent; no second incapacitation roll
    assert.deepEqual(t.rolls, [true]);
    await t.send(t.args("m2", false));                              // the next (paid) use: its card and the missed one are both posted
    assert.deepEqual(t.rolls, [true, false]);
    assert.equal(t.receipts.length, 2);
});

// (12-19, Astra round 8) result cards: one consumer, one card per completed resolution; a failed card is told to its own requester
// once, never blocks the cards after it, and is posted once when posting works again, without another roll
test("result cards: two resolutions together give exactly one card each", async () => {
    const t = pullSetup();
    await Promise.all(["One", "Two"].map((title) => t.send({ ...t.args("m1"), title, firstUseMark: null })));
    assert.equal(t.rolls.length, 2);
    assert.deepEqual(t.receipts.map((r) => r.content.match(/One|Two/)?.[0]).sort(), ["One", "Two"]);
});

test("result cards: Alpha's post fails; Beta and Gamma (other players) post; Alpha's requester alone is told; Alpha posts once later", async () => {
    const t = pullSetup();
    const post = ChatMessage.create, told = [];
    game.socket.emit = (_, d) => told.push(`${d.to}:${d.text.split(":")[0]}`);
    let alphaFails = true;
    ChatMessage.create = async (d) => { if (alphaFails && d.content.includes("Alpha")) throw new Error("Alpha failed"); return post(d); };
    for (const title of ["Alpha", "Beta", "Gamma"]) await t.send({ ...t.args("m1"), title, from: title, firstUseMark: null });
    assert.equal(t.rolls.length, 3);
    assert.deepEqual(t.receipts.map((r) => r.content.match(/Alpha|Beta|Gamma/)?.[0]), ["Beta", "Gamma"]);
    assert.deepEqual(told, ["Alpha:Alpha"]);
    alphaFails = false;
    assert.equal(await A.retryResultCards(), true);
    assert.equal(await A.retryResultCards(), true);
    assert.deepEqual(t.receipts.map((r) => r.content.match(/Alpha|Beta|Gamma/)?.[0]), ["Beta", "Gamma", "Alpha"], "Alpha once");
    assert.equal(t.rolls.length, 3, "no roll again");
    ChatMessage.create = post;
});

test("first use: a give-back that can't be written is reported as such, never as 'still available'", async () => {
    const t = pullSetup();
    const write = t.user.setFlag;
    let n = 0;
    t.user.setFlag = async (...a) => { if (++n >= 2) throw new Error("restore failed"); await write(...a); t.canvas.scene.tokens.clear(); };
    await t.send(t.args("m1"));
    assert.deepEqual(t.rolls, []);
    assert.equal(t.flags["firstUse.pull-across"]?.messageId, "m1", "the record is still claimed");
    assert.ok(t.notices.some((x) => /couldn't be given back/.test(x)));
    assert.ok(!t.notices.some((x) => /still available/.test(x)));
});

test("direct saves: a missing result is null (never a failure); every direct rollSave caller stops on null before applying anything", async () => {
    const t = pullSetup();
    const target = t.canvas.scene.tokens.get("diego").actor;
    target.saves.will.roll = async () => null;
    assert.equal(await A.rollSave(target, "will", 23), null);
    target.saves.will.roll = async () => ({ degreeOfSuccess: 0 });
    assert.equal(await A.rollSave(target, "will", 23), 0, "a real critical failure");
    assert.equal(await A.rollSave({ saves: {} }, "will", 23), null);
    const src = (await import("node:fs")).readFileSync(new URL("../scripts/automation.js", import.meta.url), "utf8").split("\n");
    const calls = src.map((l, i) => [l, i]).filter(([l]) => /await rollSave\(/.test(l));
    assert.equal(calls.length, 8, "resolve() (round 20), Bomb Touch, Pain Link, Redirect Misfortune, Erasure, Gravity Flip, Possession and its end-of-turn save (round 21)");
    for (const [l, i] of calls) assert.match(src[i + 1], /d === null/, `line ${i + 1}: ${l.trim()}`);
});

// (12-19, Astra round 9) direct operations: a price taken for a save that gives no result is given back; a retry then pays once
function directSetup() {
    const t = pullSetup({ focus: 2 });
    const target = t.canvas.scene.tokens.get("diego").actor, msg = t.messages.get("m1");
    t.user.level = 7; t.user.id = "user";
    msg.item = { system: { slug: "x", description: { value: "x" } } };
    const counters = {};
    Object.assign(game.combat, { started: true, round: 3, getFlag: (m, k) => counters[`flags.${m}.${k}`], update: async (u) => Object.assign(counters, u) });
    t.canvas.scene.tokens.filter = (fn) => Array.from(t.canvas.scene.tokens.values()).filter(fn);
    target.itemTypes.effect = [{ name: "Effect: Pain Link", getFlag: () => t.user.uuid }];
    const moved = [];
    t.user.itemTypes = { condition: [{ slug: "frightened", value: 1, delete: async () => moved.push("removed from user") }] };
    target.increaseCondition = async (slug) => moved.push(`${slug} on Diego`);
    let result = null, attempts = 0;
    target.saves.will = target.saves.fortitude = { roll: async () => { attempts++; return result; } };
    const send = (op, extra = {}) => A.autoFromSocket({ op, args: { actorUuid: t.user.uuid, creature: true, targetIds: ["diego"], messageId: "m1", loss: 8, conditions: [{ slug: "frightened", value: 1 }], ...extra } });
    return { ...t, msg, counters, moved, send, setResult: (r) => { result = r; }, attempts: () => attempts };
}

for (const op of ["bombArm", "painTransfer"]) test(`${op}: a save with no result gives the point back and reopens the card; a manually paid card isn't refunded; no second debit`, async () => {
    const t = directSetup();
    await t.send(op);
    assert.equal(t.user.system.resources.focus.value, 2, "the point is given back");
    assert.deepEqual(t.msg.flags, {}, "the card is unpaid again");
    assert.match(t.notices.at(-1), /no .* save result.*1 Stand Point given back/);
    await t.send(op);
    assert.equal(t.attempts(), 2, "the retry reaches the roll");
    assert.equal(t.user.system.resources.focus.value, 2);
    // the card was paid by hand first: a null save reopens its use but keeps the payment, and refunds nothing
    await A.payAsGM({ actorUuid: t.user.uuid, messageId: "m1", cost: 1 });
    assert.equal(t.user.system.resources.focus.value, 1);
    await t.send(op);
    assert.equal(t.msg.flags.spent, 1);
    assert.equal(t.msg.flags.used, undefined);
    assert.equal(t.user.system.resources.focus.value, 1, "no refund of the hand payment");
    if (op === "painTransfer") {
        t.setResult({ degreeOfSuccess: 0 });                 // a real critical failure: the condition moves, no second debit
        await t.send(op);
        assert.equal(t.user.system.resources.focus.value, 1, "net cost one point");
        assert.deepEqual(t.moved, ["removed from user", "frightened on Diego"]);
    }
});

test("redirect: a save with no result gives back its free use and its once-per-round mark", async () => {
    const t = directSetup();
    await t.send("redirect");
    assert.equal(t.counters["flags.pf2e-stand-class-archetype.free.user.redirect-misfortune"] ?? 0, 0);
    assert.equal(t.counters["flags.pf2e-stand-class-archetype.round.user.redirect-misfortune"] ?? null, null);
    assert.equal(t.user.system.resources.focus.value, 2);
    assert.match(t.notices.at(-1), /given back/);
});

test("first use correction: GM card with a button that clears that claim only; the player is told to ask the GM", async () => {
    const t = pullSetup();
    const write = t.user.setFlag, told = [];
    t.user.name = "Lena Example";
    game.socket.emit = (_, d) => told.push(d.text);
    ChatMessage.getWhisperRecipients = () => [{ id: "gm" }];
    game.users.filter = () => [];
    let n = 0;
    t.user.setFlag = async (...a) => { if (++n > 1) throw new Error("write failed"); await write(...a); t.canvas.scene.tokens.clear(); };
    await t.send(t.args("m1"));
    assert.ok(t.notices.some((x) => /Restore the free first use/.test(x)) && !t.notices.some((x) => /unsetFlag/.test(x)), "no unguarded command");
    assert.ok(told.some((x) => /Ask the GM to restore it/.test(x)));
    const gmCard = t.receipts.find((r) => /still marked used/.test(r.content));
    assert.ok(gmCard, "a GM card");
    const action = gmCard.flags["pf2e-stand-class-archetype"].auto[0];
    assert.deepEqual([action.op, action.who, action.args.messageId], ["clearFirstUse", "gm", "m1"]);
    // a newer claim isn't cleared
    t.user.unsetFlag = async (m, k) => { delete t.flags[k]; };
    t.flags["firstUse.pull-across"] = { combat: "c1", messageId: "m9" };
    await A.autoFromSocket({ op: "clearFirstUse", args: action.args });
    assert.equal(t.flags["firstUse.pull-across"].messageId, "m9");
    t.flags["firstUse.pull-across"] = { combat: "c1", messageId: "m1", attempt: "a later attempt on the same card" };
    await A.autoFromSocket({ op: "clearFirstUse", args: action.args });
    assert.ok(t.flags["firstUse.pull-across"], "a later claim on the same card isn't cleared");
    t.flags["firstUse.pull-across"] = { combat: "c1", messageId: "m1", attempt: action.args.attempt };
    assert.equal(await A.autoFromSocket({ op: "clearFirstUse", args: action.args }), true);
    assert.equal(t.flags["firstUse.pull-across"], undefined);
});

// (12-19, Astra round 10, optional hardening) refunds reverse only this attempt, inside the payment queue
test("refunds: a payment made elsewhere during the save, or just before, is never undone; a rejected roll and a failed refund keep a paid retry", async () => {
    for (const mode of ["other card during redirect", "manual spend before bomb", "roll throws", "refund fails"]) {
        const t = directSetup(), target = t.canvas.scene.tokens.get("diego").actor;
        const pay = (id) => A.payAsGM({ actorUuid: t.user.uuid, messageId: id, cost: 1 });
        t.messages.get("m2").item = t.msg.item;
        if (mode === "other card during redirect") { target.saves.will.roll = async () => { await pay("m2"); return null; }; await t.send("redirect"); assert.equal(t.user.system.resources.focus.value, 1, mode); assert.equal(t.messages.get("m2").flags.spent, 1, mode); }
        if (mode === "manual spend before bomb") { await Promise.all([pay("m1"), t.send("bombArm")]); assert.equal(t.user.system.resources.focus.value, 1, mode); assert.equal(t.msg.flags.spent, 1, mode); assert.equal(t.msg.flags.used, undefined, mode); }
        if (mode === "roll throws") { target.saves.fortitude.roll = async () => { throw new Error("roll interrupted"); }; await t.send("bombArm"); assert.equal(t.user.system.resources.focus.value, 2, mode); assert.deepEqual(t.msg.flags, {}, mode); }
        if (mode === "refund fails") {
            const update = t.user.update.bind(t.user);
            t.user.update = async (u) => { if (u["system.resources.focus.value"] === 2) throw new Error("refund interrupted"); return update(u); };
            await t.send("bombArm");
            assert.equal(t.user.system.resources.focus.value, 1, mode);
            assert.equal(t.msg.flags.spent, 1, "the card stays paid");
            assert.equal(t.msg.flags.used, undefined, "its use is reopened: a retry costs nothing");
            assert.ok(t.notices.some((x) => /stays paid/.test(x)), mode);
            t.setResult({ degreeOfSuccess: 3 }); t.user.update = update;
            await t.send("bombArm");
            assert.equal(t.user.system.resources.focus.value, 1, "no second debit");
        }
    }
});

// (12-19, Astra round 20) behaviour checks for the round-20 findings
function r20Setup({ level = 17, focus = 2 } = {}) {
    const t = directSetup();
    t.user.level = level; t.user.system.resources.focus.value = focus;
    const target = t.canvas.scene.tokens.get("diego").actor;
    target.saves.reflex = target.saves.will;
    target.applyDamage = async () => {};
    target.name = "Diego";
    const formulas = [];
    globalThis.CONFIG = { Dice: { rolls: [class DamageRoll { constructor(f) { formulas.push(f); this.formula = f; this.total = 10; this.instances = [{ total: 10, type: "bludgeoning" }]; } async evaluate() { return this; } async toMessage() {} }] } };
    const sent = []; game.socket = { emit: (s, d) => sent.push(d) };
    const send = (op, extra = {}) => A.autoFromSocket({ op, args: { actorUuid: t.user.uuid, targetIds: ["diego"], messageId: "m1", from: "p1", ...extra } });
    return { ...t, target, formulas, sent, send };
}
test("round 20: a paid surge blow keeps surge:true through a Stored blows edit; an edited row can't add surge; discard frees it", async () => {
    const t = r20Setup();
    t.setResult({ degreeOfSuccess: 2 });
    await t.send("phaseStoreSurge", { where: "Door" });
    assert.equal(t.user.system.resources.focus.value, 1);
    const door = t.flags.phase[0];
    await t.send("store", { key: "phase", entries: [{ keep: 0, where: "Door" }, { where: "Gate", dice: "2d8", type: "piercing", surge: true }] });
    assert.deepEqual(t.flags.phase, [door, { where: "Gate", dice: "2d8", type: "piercing" }], "the surge is kept; the forged flag is dropped");
    await t.send("store", { key: "phase", entries: [{ keep: 0, where: "Door" }, { keep: 0, where: "Door" }] });
    assert.equal(t.flags.phase.length, 1, "one stored surge can't be kept twice");
    await t.send("phaseRelease", { index: 0, entry: door });
    assert.ok(t.formulas.includes("(11d6+18)[bludgeoning]"), t.formulas.join(" "));
    await t.send("phaseStoreSurge", { where: "Door" });
    await t.send("store", { key: "phase", entries: [] });
    assert.deepEqual(t.flags.phase, [], "discarded");
});
test("round 20: payment refusals go back to the requester (Card Burst, Surge Blow at zero points)", async () => {
    const t = r20Setup({ focus: 0 });
    t.flags.deck = [{ name: "cart", bulk: "4" }];
    await t.send("cardFlick", { index: 0, entry: t.flags.deck[0], surge: true });
    await t.send("phaseStoreSurge", { where: "Door" });
    const toP1 = t.sent.filter((x) => x.type === "notice" && x.to === "p1").map((x) => x.text);
    assert.equal(toP1.length, 2, JSON.stringify(t.sent));
    assert.match(toP1[0], /^Card Burst: /);
    assert.equal(t.flags.deck.length, 1, "the cart stays");
    assert.equal((t.flags.phase ?? []).length, 0);
});
test("round 20: an eligible save that throws is no result: cart, point and use restored", async () => {
    const t = r20Setup({ focus: 2 });
    t.flags.deck = [{ name: "cart", bulk: "4" }];
    t.target.saves.reflex = { roll: async () => { throw new Error("rejected roll"); } };
    await t.send("cardFlick", { index: 0, entry: t.flags.deck[0], surge: true });
    assert.equal(t.flags.deck.length, 1);
    assert.equal(t.user.system.resources.focus.value, 2);
    assert.ok(!t.msg.flags.used && !t.msg.flags.spent, JSON.stringify(t.msg.flags));
    assert.match(t.sent.at(-1).text, /no result|gave no result/);
});
test("round 20: Unfold once per turn before 9th (different papers, the second stays sealed); at 9th both unfold", async () => {
    for (const level of [8, 9]) {
        const t = r20Setup({ level });
        t.setResult({ degreeOfSuccess: 2 });
        t.flags.seals = [{ name: "fire paper", type: "fire" }, { name: "cold paper", type: "cold" }];
        await t.send("unfold", { index: 0, entry: t.flags.seals[0] });
        await t.send("unfold", { actorUuid: "Actor.stand", index: 0, entry: t.flags.seals[0] });
        if (level === 8) { assert.deepEqual(t.flags.seals.map((x) => x.name), ["cold paper"]); assert.match(t.sent.at(-1).text, /only once per turn/); }
        else assert.deepEqual(t.flags.seals, []);
        if (level === 8) { game.combat.turn = 1; await t.send("unfold", { index: 0, entry: t.flags.seals[0] }); assert.deepEqual(t.flags.seals, [], "next turn it works"); }
    }
});
test("round 20: Pain Flare checks the trigger and the round before paying, pays once, refunds on no result", async () => {
    const t = r20Setup({ level: 7, focus: 2 });
    const eff = { name: "Effect: Pain Link", flags: { origin: "Actor.stand" }, getFlag(m, k) { return this.flags[k]; }, async setFlag(m, k, v) { this.flags[k] = v; } };
    t.target.itemTypes.effect = [eff];                                // a link recorded under the stand still counts as the user's
    await t.send("painFlare");
    assert.match(t.sent.at(-1).text, /hasn't taken damage through the link/);
    assert.equal(t.user.system.resources.focus.value, 2);
    eff.flags.linkHit = { round: "c1:3", at: Date.now(), flared: false };
    t.setResult(null);
    await t.send("painFlare");
    assert.equal(t.user.system.resources.focus.value, 2, "no result: the point is given back");
    assert.equal(eff.flags.linkHit.flared, false, "and the trigger is still open");
    t.setResult({ degreeOfSuccess: 1 });
    await t.send("painFlare");
    assert.equal(t.user.system.resources.focus.value, 1);
    assert.ok(t.formulas.includes("(8d6)[mental]"), t.formulas.join(" "));
    eff.flags.linkHit = { round: "c1:3", at: Date.now(), flared: false };
    await t.send("painFlare");
    assert.match(t.sent.at(-1).text, /once per round/);
    assert.equal(t.user.system.resources.focus.value, 1);
});
