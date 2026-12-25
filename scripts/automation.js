// Ability automation (0.5.2). Chat-card buttons and GM-side hooks for the Stand Abilities that need the most tracking at the table:
//   1 start-of-turn upkeep (rule elements in content/abilities.mjs) and melee retaliation (Ice Armor, Devouring Flesh)
//   2 delayed hits (Slow Shot, Meteor Call, Time Stop, Bomb Touch, Loop's bomb)
//   3 damage mirroring (Pain Link, Shared Fate, Redirect Misfortune)
//   4 counters and marks (Iron Blood, Lucky Break, Puppet Marks, Duplicate, Card Storage, Phase Store, Paper Seal, free uses)
//   5 zones that prompt saves (Aging, Mold, Rage Field, Liquid Ground, Virus, False Sun, Fog Puppets)
//   6 minions (Wish Golems, Invisible Dead, Storybook, Life-Giving)
//   7 forced movement (Erasure, Gravity Flip)
// Everything that changes a document runs on the active GM's client (players' clicks go through the module socket). Saves roll
// against the user's stand DC; damage is rolled once and applied per creature by its degree of success, through PF2e's
// applyDamage, so resistances and weaknesses apply. What a card can't know (who the area really spares, cover, "the GM decides")
// stays with the GM: every card lists what it did.
import { isOneBody, oneBodyStrikes } from "./one-body.js";
import { ONLY_STAND, boostRules } from "./one-body-math.js";
import * as M from "./automation-math.js";
import * as P from "./placement-math.js";
import { payDecision } from "./cost-math.js";
import { reciprocal } from "./stand-pairs-math.js";

import { registerActTogether } from "./act-together.js";
import { registerSharedAttacks } from "./shared-attacks.js";
import { stampHit } from "./shared-hits.js";
import { countUp } from "./shared-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const SOCKET = `module.${MODULE_ID}`;
const EFFECTS = `${MODULE_ID}.stand-effects`;
const isGM = () => game.user === game.users.activeGM;
const flagKey = (k) => `flags.${MODULE_ID}.${k}`;
// (round 27) a fresh options object per call: Foundry writes the operation back into the object it is given (parent, etc.), so a shared
// constant used once on a token carried that token's scene into every later Combat update ("Combat is not a valid embedded Document")
const quietOpts = () => ({ [MODULE_ID]: { quiet: true } });

/* ==================================================================== */
/* Helpers                                                              */
/* ==================================================================== */

const grid = () => canvas.scene?.grid.size ?? 100;
/** A token document as squares: { id, x, y, w, h }. */
function sq(t) {
    const g = t.parent?.grid.size ?? grid();
    return { id: t.id, x: Math.round(t.x / g), y: Math.round(t.y / g), w: t.width ?? 1, h: t.height ?? 1 };
}
const tokenOf = (actor, scene = canvas.scene) => scene?.tokens.find((t) => t.actor?.id === actor?.id) ?? null;
function standActor(user) {
    if (isOneBody(user)) return null;   // (Cole 12-23) a Suicidal stand is its user: never a second actor, even a stale link
    const uuid = user?.getFlag(MODULE_ID, "stand");
    return uuid ? fromUuidSync(uuid) : null;
}
function userActor(stand) {
    const uuid = stand?.getFlag(MODULE_ID, "user");
    return uuid ? fromUuidSync(uuid) : null;
}
/** (12-19, Astra round 2 P5) The stand itself, resolved: a stand actor acting for itself, or the user's linked stand. Never the user
 *  standing in for a missing or unresolved link. */
export function resolvedStand(actor) {
    if (!actor) return null;
    if (isOneBody(actor)) return actor;   // you are the stand
    // (12-19, Astra round 3 P5) only a pair that resolves and points both ways, from either sheet (the same test as the link checks)
    const stand = actor.type === "character" ? standActor(actor) : actor;
    const user = actor.type === "character" ? actor : userActor(actor);
    if (!stand || !user || stand === user || stand.type === "character" || user.type !== "character") return null;
    return reciprocal(user.uuid, stand.getFlag(MODULE_ID, "user"), user.getFlag(MODULE_ID, "stand"), stand.uuid) ? stand : null;
}
/** Ranges are measured from the stand: its token if it's on the scene, else the user's. */
/** (Cole 12-23) "Your stand": the linked stand, or yourself when you are the stand (Suicidal). */
const standBody = (user) => (isOneBody(user) ? user : standActor(user));
/** The stand's own Strikes' traits and first damage, from its attack items or a one-body character's prepared Strikes. */
const standStrikeTraits = (stand) => (isOneBody(stand) ? oneBodyStrikes(stand).map((a) => a.item) : stand?.itemTypes?.melee ?? []).flatMap((m) => m.system.traits.value);
const sourceToken = (user) => tokenOf(standActor(user)) ?? tokenOf(user);
const standDC = (actor) => actor?.getStatistic?.("stand")?.dc?.value ?? 10 + (actor?.level ?? 0);
const lvOf = (actor) => actor?.level ?? 1;
/** (round 36) The side an actor is known to be on: its set alliance (null = neutral, then disposition decides), a stand without one
 *  takes its user's (as for flanking, stand-alliance.js), a player-owned actor is party, else unknown. */
function side(x, depth = 0) {
    if (!x) return null;
    const src = x._source?.system?.details;
    if (src && src.alliance !== undefined) return src.alliance;
    const u = x.flags?.[MODULE_ID]?.user ?? x.getFlag?.(MODULE_ID, "user");
    if (u && depth < 2) { const ua = actorFrom(u); if (ua && ua !== x) return side(ua, depth + 1); }
    if (!src && x.alliance !== undefined && x.alliance !== null && !x.hasPlayerOwner) return x.alliance;
    return x.hasPlayerOwner ? "party" : null;
}
/** Allies of a user: PF2e's alliance (party / opposition) when both have one, else the token disposition. */
function isAlly(t, user) {
    const a = t.actor;
    // (12-19) PF2e reads an unset alliance as "opposition" for an actor no player owns (unassigned premades, GM-run stands):
    // trust only a set alliance or a player-owned one, else go by token disposition
    if (side(a) && side(user)) return side(a) === side(user);
    const disp = tokenOf(user)?.disposition ?? user.prototypeToken?.disposition ?? 1;
    return t.disposition === disp;
}
const isUserSide = (t, user) => t.actor && (t.actor.id === user.id || t.actor.id === standActor(user)?.id);
const targetsNow = () => [...(game.user?.targets ?? [])].map((t) => t.document);
const names = (list) => list.map((t) => t.name).join(", ");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const DamageRoll = () => CONFIG.Dice.rolls.find((r) => r.name === "DamageRoll");

async function rollDamage(formula) {
    const roll = await new (DamageRoll())(formula).evaluate();
    return roll;
}
/** A damage roll's parts, so the same roll can be applied to several creatures at different multipliers. */
const partsOf = (roll) => roll.instances.map((i) => ({ total: i.total, type: i.type, persistent: !!i.persistent, formula: i.head?.formula ?? i.formula }));

/** Apply rolled parts to a token at a multiplier (basic saves: 2, 1, ½, 0). Persistent parts land only at full or double. */
// (12-19, Astra round 12) area damage (bursts, emanations, cones, lines) carries PF2e's area options, so area weakness and area
// exceptions (Worn Stand, Colony) apply
const AREA_OPTIONS = ["area-damage", "area-effect"];
let HITS = 0;
/** An id for one use of an effect, shared by every creature it hits. */
const newHit = (title) => `${title}.${Date.now()}.${++HITS}`;
async function applyParts(t, parts, mult = 1, { persistent = mult >= 1, shield = null, area = false, hit = null } = {}) {
    if (!t?.actor || mult <= 0) return 0;
    // one instance per damage type: halving and IWR (weaknesses above all) apply to the total once, as for one PF2e damage roll
    const merged = [];
    for (const p of parts) {
        const same = !p.persistent && merged.find((m) => !m.persistent && m.type === p.type);
        if (same) same.total += p.total; else merged.push({ ...p });
    }
    parts = merged;
    const bits = [];
    let total = 0;
    for (const p of parts) {
        if (p.persistent) { if (persistent) bits.push(`${p.formula.replace(/\[.*$/, "")}[persistent,${p.type}]`); continue; }
        let n = Math.floor(p.total * mult);
        // a resistance against the whole effect (Meteor aura), used up across its parts
        if (shield?.left > 0 && n > 0) { const cut = Math.min(n, shield.left); n -= cut; shield.left -= cut; }
        if (n > 0) { bits.push(`(${n})[${p.type}]`); total += n; }
    }
    if (!bits.length) return 0;
    const roll = await rollDamage(bits.length === 1 ? bits[0] : `{${bits.join(",")}}`);
    // (one id for every creature the effect hits: a stand and its user take it once)
    if (hit) stampHit(roll, hit, true);
    await t.actor.applyDamage({ damage: roll, token: t, ...(area ? { rollOptions: new Set(AREA_OPTIONS) } : {}) });
    return total;
}

/** (12-19, Astra review) a creature immune to a condition never gets it (PF2e immunities by condition slug, or "<slug>" traits). */
function immuneTo(actor, slug) {
    const imm = actor?.system?.attributes?.immunities ?? actor?.attributes?.immunities ?? [];
    return imm.some((i) => (i.type ?? i) === slug || ((i.type ?? i) === "fear-effects" && slug === "frightened"));
}
async function addCondition(actor, slug, value = 1) {
    if (!actor || immuneTo(actor, slug)) return false;
    let cur = actor.itemTypes.condition.find((c) => c.slug === slug);
    if (!cur) { await actor.increaseCondition(slug); cur = actor.itemTypes.condition.find((c) => c.slug === slug); }
    if (cur && cur.value !== null && cur.value !== undefined && value > cur.value) await cur.update({ "system.value.value": value });
    return true;
}
async function raiseCondition(actor, slug, by, max = 99) {
    const cur = actor?.itemTypes.condition.find((c) => c.slug === slug);
    const next = Math.min(max, (cur?.value ?? 0) + by);
    if (next > 0) await addCondition(actor, slug, next);
    return next;
}
async function removeCondition(actor, slug) {
    const cur = actor?.itemTypes.condition.find((c) => c.slug === slug);
    if (cur) await cur.delete();
}

/** Roll a creature's save against a DC. Returns the degree of success (0 critical failure … 3 critical success). */
export async function rollSave(actor, save, dc, opts = {}) {
    // (12-19, Astra rounds 8, 10) no fallback: null when no save was rolled (or the roll threw), so no caller treats a missing result
    // as a failure and every caller stops before its effects
    try { return await rollSaveResult(actor, save, dc, opts); }
    catch (e) { console.error(MODULE_ID, `${opts.label ?? "Stand"} save`, e); return null; }
}
/** (12-19, Astra round 8) whether a creature has the save at all (checked before a price is paid) */
const hasSave = (actor, save) => !!actor?.saves?.[save];
const msgFrom = (messageId) => { const m = messageId ? game.messages.get(messageId) : null; return m?.author?.id ?? m?.user?.id ?? null; };
const noSave = (name, save, label) => `${label}: ${name} has no ${save} save result, so nothing was applied.`;
/* (12-19, Astra rounds 9-10) A price taken for a save that then gave no result is given back, and only this attempt's part of it:
 * payments return a receipt from inside the GM's payment queue (what this call debited, whether it set the card's payment, the card's
 * earlier "used"), and the give-back runs in the same queue, so a payment made by anyone else in between is never touched. If the
 * point can't be given back, the card stays paid and only its use is reopened (a retry costs nothing), and the GM and the requester
 * are told. */
async function spendReceipt(actor, n = 1, messageId = null, { quiet = false } = {}) {
    if (!isGM()) return { ok: await spendPoint(actor, n, messageId), unknown: true };
    if (messageId) {
        const r = await payAsGM({ actorUuid: actor.uuid, messageId, cost: n, use: true, receipt: true });
        if (r.text && !quiet) ui.notifications.warn(r.text);
        return r;
    }
    const run = PAY_CHAIN.then(async () => {
        const pool = pointPool(actor), focus = pool?.system?.resources?.focus;
        if (!focus || focus.value < n) { const text = `${pool?.name ?? actor.name} doesn't have ${n} Stand Point${n > 1 ? "s" : ""}.`; if (!quiet) ui.notifications.warn(text); return { ok: false, text }; }
        await pool.update({ "system.resources.focus.value": focus.value - n });
        return { ok: true, debited: n, pool };
    });
    PAY_CHAIN = run.catch(() => {});
    return run;
}
/** (12-19, Astra round 20) an op's payment: the receipt, or a Refusal that autoFromSocket returns to the requester */
async function payOrRefuse(actor, n = 1, messageId = null, label = "") {
    const r = await spendReceipt(actor, n, messageId, { quiet: true });
    return r.ok ? r : refuse(`${label ? `${label}: ` : ""}${r.text ?? `no Stand Point to spend`}`);
}
const pointPool = (actor) => { const u = actor?.type !== "character" ? userActor(actor) : null; return u?.system?.resources?.focus ? u : actor; };
function refundAttempt(rec, { label, from = null } = {}) {
    const run = PAY_CHAIN.then(async () => {
        if (!rec?.ok || rec.unknown) return 0;
        const msg = rec.messageId ? game.messages.get(rec.messageId) : null;
        let back = 0, failed = false;
        if (rec.debited && rec.pool) {
            const before = rec.pool.system?.resources?.focus?.value;
            try { await rec.pool.update({ "system.resources.focus.value": before + rec.debited }); } catch (e) { console.error(MODULE_ID, "refund", e); }
            if (rec.pool.system?.resources?.focus?.value === before + rec.debited) back = rec.debited; else failed = true;
        }
        if (msg) {
            const u = {};
            if (!rec.prevUsed && msg.getFlag(MODULE_ID, "used")) u[`flags.${MODULE_ID}.-=used`] = null;
            // the card's payment goes only with its point, and only if this attempt made it
            if (back && rec.attempt && msg.getFlag(MODULE_ID, "spentBy") === rec.attempt) Object.assign(u, { [`flags.${MODULE_ID}.-=spent`]: null, [`flags.${MODULE_ID}.-=spentBy`]: null });
            try { if (Object.keys(u).length) await msg.update(u); } catch (e) { console.error(MODULE_ID, "refund card", e); }
            if (!rec.prevUsed && msg.getFlag(MODULE_ID, "used")) failed = true;
        }
        if (failed) notice(from, `${label}: the save gave no result, but ${back ? "its card" : `the Stand Point`} couldn't be ${back ? "reopened" : "given back"}. ${msg && !msg.getFlag(MODULE_ID, "used") ? "The card stays paid: Resolve it again at no cost." : "GM: give the point back by hand (or reopen the card)."}`);
        return back;
    });
    PAY_CHAIN = run.catch(() => {});
    return run;
}
async function uncount(c) {
    if (!c?.combat?.started) return;
    if ((c.combat.getFlag(MODULE_ID, c.path) ?? 0) === c.now) await c.combat.update({ [flagKey(c.path)]: c.was || null }, quietOpts());
}
async function unmarkRound(actor, key, round, was) {
    const c = game.combat, path = `round.${actor.id}.${key}`;
    if (c?.started && c.getFlag(MODULE_ID, path) === round) await c.update({ [flagKey(path)]: was ?? null }, quietOpts());
}
const giveBackText = (refund, what = "Stand Point") => (refund ? ` ${refund} ${what}${refund > 1 ? "s" : ""} given back.` : "");
/** (12-19, Astra round 7) the same, but null when no save was rolled (no such statistic, no roll): the resolver never treats that as a failure */
export async function rollSaveResult(actor, save, dc, { mod = 0, label = "Stand", traits = [], origin = null, quiet = false } = {}) {
    const stat = actor?.saves?.[save];
    if (!stat) return null;
    const modifiers = mod ? [new game.pf2e.Modifier({ label, modifier: mod, type: "circumstance" })] : [];
    const roll = await stat.roll({ dc: { value: dc }, skipDialog: true, modifiers, extraRollOptions: ["stand", ...traits.map((t) => `item:trait:${t}`)], ...(origin ? { origin } : {}), ...(quiet ? { createMessage: false } : {}) });
    // (12-19, Astra round 3 P4) with the origin given, PF2e's own incapacitation rule compares the saver's level with the origin's
    const d = roll?.degreeOfSuccess;
    return Number.isInteger(d) && d >= 0 && d <= 3 ? d : null;
}
/** (12-19, Astra round 7) a requested save that produced no result: nothing of the resolution is applied */
export class SaveIncomplete extends Error {}
const DEGREE = ["critical failure", "failure", "success", "critical success"];
/** The GM users' ids, for GM-only messages. */
const gmIds = () => (ChatMessage.getWhisperRecipients?.("GM") ?? game.users?.filter?.((u) => u.isGM) ?? []).map((u) => u.id);
/** (12-19, Astra round 15) tokens the GM has hidden: while the module resolves them, their save and damage messages are GM-only. */
const HIDDEN_SPEAKERS = new Set();
Hooks.on("preCreateChatMessage", (doc) => {
    const id = doc.speaker?.token;
    if (!id || !HIDDEN_SPEAKERS.has(id)) return;
    // a whispered roll still shows players its header ("<name> rolled privately"): the roll's speaker becomes anonymous; the GM-only
    // result card names the creature
    doc.updateSource({ whisper: gmIds(), ...(doc.rolls?.length ? { speaker: { scene: doc.speaker.scene, actor: null, token: null, alias: "A hidden creature" } } : {}) });
});
const BASIC = [2, 1, 0.5, 0];

async function effectSource(name) {
    const pack = game.packs.get(EFFECTS);
    const doc = (await pack?.getDocuments({ name }))?.[0];
    return doc?.toObject() ?? null;
}
/** Put (or refresh) a module effect on an actor. `badge` sets a counter; `extraRules` adds rule elements; `data` merges. */
async function putEffect(actor, name, { badge = null, extraRules = [], data = {}, flags = {} } = {}) {
    const src = await effectSource(name);
    if (!src || !actor) return null;
    const existing = actor.itemTypes.effect.find((e) => e.name === name && e.getFlag(MODULE_ID, "origin") === flags.origin);
    if (existing) {
        const upd = { "system.start.value": game.time.worldTime, "system.start.initiative": game.combat?.combatant?.initiative ?? null };
        if (badge !== null) upd["system.badge.value"] = badge;
        await existing.update(upd);
        return existing;
    }
    src.system.rules.push(...extraRules);
    if (badge !== null) src.system.badge = { ...(src.system.badge ?? { type: "counter", labels: null }), value: badge };
    src.system.start = { value: game.time.worldTime, initiative: game.combat?.combatant?.initiative ?? null };
    foundry.utils.mergeObject(src, data);
    src.flags[MODULE_ID] = { ...(src.flags[MODULE_ID] ?? {}), ...flags };
    const [made] = await actor.createEmbeddedDocuments("Item", [src]);
    return made;
}
const effectOn = (actor, name, origin) => actor?.itemTypes?.effect?.find((e) => e.name === name && (!origin || e.getFlag(MODULE_ID, "origin") === origin)) ?? null;

/** Foundry's "displace" movement (no path, no animation). */
async function displace(scene, moves) {
    if (!moves.length) return;
    const g = scene.grid.size;
    const docs = moves.map((m) => ({ _id: m.id, x: m.x * g, y: m.y * g }));
    await scene.updateEmbeddedDocuments("Token", docs, {
        animate: false, [MODULE_ID]: { rewind: true },
        movement: Object.fromEntries(docs.map((m) => [m._id, { waypoints: [{ x: m.x, y: m.y, action: "displace" }], showRuler: false, autoRotate: false }])),
    });
}

/** Whisper to the GM and the user's owners, or post publicly. */
async function card(actor, title, lines, { actions = [], whisperGM = false, gmOnly = false, html = "" } = {}) {
    let content = `<p><strong>${title}</strong></p>${lines.length ? `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : ""}${html}`;
    content = await foundry.applications.ux.TextEditor.implementation.enrichHTML(content, { rollData: actor?.getRollData?.() ?? {} });
    const data = { content, speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined, flags: { [MODULE_ID]: { auto: actions } } };
    if (gmOnly) data.whisper = gmIds();
    else if (whisperGM) data.whisper = [...new Set([...ChatMessage.getWhisperRecipients("GM"), ...game.users.filter((u) => actor?.testUserPermission(u, "OWNER"))].map((u) => u.id))];
    return ChatMessage.create(data);
}

/** (12-19, Astra round 18) run fn with these GM-hidden tokens' messages (saves, damage taken) made GM-only. */
async function hiddenScope(tokens, fn) {
    const ids = tokens.filter((t) => t?.hidden && !HIDDEN_SPEAKERS.has(t.id)).map((t) => t.id);
    ids.forEach((id) => HIDDEN_SPEAKERS.add(id));
    try { return await fn(); } finally { ids.forEach((id) => HIDDEN_SPEAKERS.delete(id)); }
}
/** (12-19, Astra round 18) a result card split by visibility: rows about visible creatures on the public card, rows about GM-hidden
 *  ones on a GM-only card. rows: [{ t, text }] or plain strings (public). */
async function splitCard(actor, title, rows, empty = null) {
    const pub = rows.filter((r) => typeof r === "string" || !r.t?.hidden).map((r) => (typeof r === "string" ? r : r.text));
    const gm = rows.filter((r) => typeof r !== "string" && r.t?.hidden).map((r) => r.text);
    if (gm.length) await card(actor, `${title} (hidden, GM only)`, gm, { gmOnly: true });
    if (pub.length || !gm.length) return card(actor, title, pub.length ? pub : empty ? [empty] : []);
    return card(actor, title, empty ? [empty] : []);
}
/** A name for messages players may see: GM-hidden tokens stay unnamed. */
const shownName = (t, fallback = "the creature") => (t?.hidden ? fallback : t?.name);

/** Stand Points: spend one (false and a warning if there are none). With a chat card's messageId, the card is paid once only
 *  (12-19, Astra S4): its "Spend" button and its automation buttons share one payment, recorded on the message by the GM. */
async function spendPoint(actor, n = 1, messageId = null) {
    if (messageId) return payCard({ actorUuid: actor.uuid, messageId, cost: n, use: true });
    // (0.5.28) a linked stand spends its user's Stand Points
    const user = actor?.type !== "character" ? userActor(actor) : null;
    if (user?.system?.resources?.focus) actor = user;
    const focus = actor.system.resources?.focus;
    if (!focus || focus.value < n) { ui.notifications.warn(`${actor.name} doesn't have ${n} Stand Point${n > 1 ? "s" : ""}.`); return false; }
    await actor.update({ "system.resources.focus.value": focus.value - n });
    return true;
}

/* One payment per card (12-19, Astra S4). The GM is the only writer: it checks the message's "spent" flag, claims it, then takes the
 * points (and gives the claim back if that fails), one card at a time. A player's client asks the GM and waits for the answer. */
const PAY_WAIT = new Map();
let payReq = 0;
export async function payCard({ actorUuid, messageId, cost, use = false }) {
    if (!isGM()) {
        if (!game.users.activeGM) { ui.notifications.warn("A GM must be logged in to spend Stand Points from a card."); return false; }
        const reqId = `${game.user.id}.${++payReq}`;
        const answer = new Promise((resolve) => { PAY_WAIT.set(reqId, resolve); setTimeout(() => { if (PAY_WAIT.delete(reqId)) resolve({ ok: false, text: "the GM didn't answer" }); }, 10000); });
        game.socket.emit(SOCKET, { type: "auto", op: "payCard", args: { actorUuid, messageId, cost, use, reqId, from: game.user.id } });
        const r = await answer;
        if (r.text) ui.notifications.warn(r.text);
        return r.ok;
    }
    const r = await payAsGM({ actorUuid, messageId, cost, use });
    if (r.text) ui.notifications.warn(r.text);
    return r.ok;
}
export function payReply({ reqId, ok, text }) {
    const resolve = PAY_WAIT.get(reqId);
    if (resolve) { PAY_WAIT.delete(reqId); resolve({ ok, text }); }
}
/* (12-19, Astra round 2 S4) Payments run one at a time on the GM's client, so two cards can't both take the last point: each payment
 * reads the card's flags and the pool's balance inside the queue, after the one before it has finished writing. */
let PAY_CHAIN = Promise.resolve();
export function payAsGM(args) {
    const run = PAY_CHAIN.then(() => payNow(args));
    PAY_CHAIN = run.catch(() => {});
    return run;
}
async function payNow({ actorUuid, messageId, cost, use = false, receipt = false }) {
    const message = game.messages.get(messageId);
    if (!message) return { ok: false, text: "That card is gone." };
    // (round 22) an evolving stand's card from an Act that isn't current is never paid (the GM's own Spend included)
    { const gate = actGate(actorFrom(actorUuid), message.item); if (gate) return { ok: false, text: gate }; }
    // a paid use (an automation button) happens once per card; the plain Spend button only pays (cost-math.js payDecision)
    let pool = actorFrom(actorUuid);
    const user = pool?.type !== "character" ? userActor(pool) : null;
    if (user?.system?.resources?.focus) pool = user;
    const before = pool?.system?.resources?.focus?.value;
    // (12-19, Astra round 5) a free first use (Pull Across) is never charged: its card stays free, also after it's resolved
    const fu = firstUseOf(message.item, actorFrom(actorUuid), messageId);
    if (waivedCost(message.item, actorFrom(actorUuid))) return use ? { ok: true, free: true, ...(receipt ? { messageId, prevUsed: !!message.getFlag(MODULE_ID, "used") } : {}) } : { ok: false, text: `No Stand Point to spend. ${waivedCost(message.item, actorFrom(actorUuid))}.` };
    // (round 32) a card whose ability has a per-combat free use still unspent (Erased Moment from 9th): a manual Spend takes nothing
    if (!use && combatFreeLeft(message.item, actorFrom(actorUuid)) > 0) return { ok: false, text: "This combat's free use isn't spent yet: use the card's own button (no Stand Point to spend)." };
    if (fu?.free || freeReceipt(message, actorFrom(actorUuid))) return use ? { ok: true, free: true, ...(receipt ? { messageId, prevUsed: !!message.getFlag(MODULE_ID, "used") } : {}) } : { ok: false, text: "This card is the free first use: no Stand Point to spend." };
    const d = payDecision({ spent: message.getFlag(MODULE_ID, "spent"), used: message.getFlag(MODULE_ID, "used"), cost, use, paying: false, focus: before });
    if (d.act === "refuse") return { ok: false, text: d.text };
    // (12-19, Astra round 10) a receipt of this call's own changes, for refundAttempt
    const prevUsed = !!message.getFlag(MODULE_ID, "used"), attempt = `pay${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const rec = (extra) => (receipt ? { messageId, prevUsed, pool, ...extra } : extra);
    if (d.act === "already") { if (d.markUsed) await message.setFlag(MODULE_ID, "used", true); return rec({ ok: true, already: true }); }
    try {
        await message.update({ [`flags.${MODULE_ID}.spent`]: cost, [`flags.${MODULE_ID}.spentBy`]: attempt, ...(use ? { [`flags.${MODULE_ID}.used`]: true } : {}) });
        try { await pool.update({ "system.resources.focus.value": before - cost }); }
        catch (e) { await message.update({ [`flags.${MODULE_ID}.-=spent`]: null, [`flags.${MODULE_ID}.-=spentBy`]: null, [`flags.${MODULE_ID}.-=used`]: null }).catch(() => {}); throw e; }
    } catch (e) {
        console.error(MODULE_ID, "payCard", e);
        return { ok: false, text: "Spending failed; nothing was taken. Check F12." };
    }
    // the points are taken: a receipt that fails to post is only a warning, never "nothing was taken"
    try {
        await ChatMessage.create({ speaker: message.speaker, content: `<p>${esc(pool.name)} spends ${cost} Stand Point${cost > 1 ? "s" : ""} (${before - cost} left).</p>` });
    } catch (e) {
        console.error(MODULE_ID, "payCard receipt", e);
        return rec({ ok: true, debited: cost, attempt, text: `${pool.name} spent ${cost} Stand Point${cost > 1 ? "s" : ""} (${before - cost} left), but the chat receipt couldn't be posted.` });
    }
    return rec({ ok: true, debited: cost, attempt });
}

/** Per-combat free uses (Time Skip, Redirect Misfortune, Accelerate, Rage Field): free while any are left, then a surge. */
/** (round 32) free uses left this combat for an action card that pays through the per-combat count (the user's, from either sheet) */
const COMBAT_FREE_CARDS = { "time-skip-erased-moment": "erased-moment" };
function combatFreeLeft(item, actor) {
    const key = COMBAT_FREE_CARDS[item?.system?.slug], combat = game.combat;
    if (!key || !combat?.started || !actor) return 0;
    const user = linkUser(actor) ?? actor;
    return (M.FREE_USES[key]?.(lvOf(user)) ?? 0) - (combat.getFlag(MODULE_ID, `free.${user.id}.${key}`) ?? 0);
}
async function useFree(actor, key, { surge = true, messageId = null } = {}) {
    const combat = game.combat;
    // (Cole 12-19) outside combat, Skip and Erased Moment are free and not counted
    if (OUT_OF_COMBAT_FREE_KEYS.has(key) && !combat?.started) return { ok: true, outside: true, text: "free outside combat (no Stand Point)" };
    const free = M.FREE_USES[key]?.(lvOf(actor)) ?? 0;
    const used = combat?.getFlag(MODULE_ID, `free.${actor.id}.${key}`) ?? 0;
    // (12-17 book) uses capped per combat even when paid (Time Skip: one Skip per encounter)
    const limit = M.COMBAT_LIMIT[key]?.(lvOf(actor));
    if (combat?.started && limit !== undefined && used >= limit) return { ok: false, text: "already used this combat" };
    const count = async () => { if (combat?.started) await combat.update({ [flagKey(`free.${actor.id}.${key}`)]: used + 1 }, quietOpts()); };
    // (12-19, Astra round 10) what this use changed, for a give-back: the counter it raised and the point it paid
    const counted = { combat, path: `free.${actor.id}.${key}`, was: used, now: used + 1 };
    if (used < free) { await count(); return { ok: true, counted, text: `free (${free - used - 1} free left this combat)` }; }
    if (!surge) return { ok: false, text: "already used this combat" };
    // (12-17 book) a use counts only once it's paid for
    const pay = await spendReceipt(actor, 1, messageId);
    if (!pay.ok) return { ok: false, text: "no Stand Points" };
    await count();
    // (round 33) the receipt says what the payment did
    return { ok: true, counted, pay, text: pay.free ? "no Stand Point spent (this card is free)" : pay.already ? "paid with this card's earlier Spend" : "1 Stand Point spent" };
}

/**
 * Condition timers (0.5.3), kept in the combat's flags and run at turn boundaries:
 *   end-own     until the end of the creature's own turn (its current one if it's acting now)
 *   start-own   until the start of the creature's next turn ("for 1 round" from its own turn; 12-17 book)
 *   start-user  until the start of the user's next turn ("for 1 round", "until the start of your next turn")
 *   end-user    until the end of the user's next turn (not the current one)
 *   end-turn    until the end of the turn going on now
 *   minute      1 minute of game time
 */
async function addTimer(t, slug, value, kind, user, extra = {}) {
    const combat = game.combat;
    if (!combat?.started || !t) return;
    const list = combat.getFlag(MODULE_ID, "timers") ?? [];
    // (round 28) the value the creature had before this timed increase, and the condition item it raised: expiry puts that value back
    // on that same item (a removed or replaced condition is left alone). An earlier timer on the same condition passes its value on.
    const cond = slug ? t.actor?.itemTypes?.condition?.find((c) => c.slug === slug) : null;
    // (round 30) an older timer counts only while it still tracks the live condition item: one left over from a removed condition
    // passes on no baseline, expiry or ownership
    const older = slug ? list.find((x) => sameTimer(x, { tokenId: t.id, slug }) && liveCond(x, cond?.id)) : null;
    extra = { prev: older?.prev ?? extra.prev ?? 0, condId: cond?.id ?? null, ...(({ prev, ...rest }) => rest)(extra) };
    const cur = combat.combatant?.actor;
    // (round 34) "your next turn" is the user's: a timer set from the stand's card counts the user's turns (the stand isn't in the
    // initiative), or it never ran out
    user = linkUser(user) ?? user;
    const who = kind === "end-turn" ? combat.combatant?.id ?? null : user?.uuid ?? null;
    const skip = kind === "end-user" && cur && (cur.uuid === who || cur.id === standActor(user)?.id) ? 1 : 0;
    // (12-17 book) "start-own" set at the start of the creature's own turn must outlast that turn's start
    const entry = kind === "start-own"
        ? { id: foundry.utils.randomID(), tokenId: t.id, slug, value: value ?? 1, kind, who: null, skip: 0, until: null, ...extra }
        : { id: foundry.utils.randomID(), tokenId: t.id, slug, value: value ?? 1, kind, who, skip, until: kind === "minute" ? game.time.worldTime + 60 : null, ...extra };
    return addTimerEntry(combat, list, entry);
}
/** (round 29) one identity rule for both insertion paths: a condition timer is replaced only by a timer for the same creature and
 *  condition; reminders and fold endings (no condition) never replace each other. */
const sameTimer = (x, e) => !!x.slug && !!e.slug && x.tokenId === e.tokenId && x.slug === e.slug;
/** (round 30) does this timer still track that condition item? (a timer from before round 28 has no condId and counts) */
const liveCond = (x, id) => !x.condId || !id || x.condId === id;
/** (round 29) a module-owned increase extended by a second use keeps the longer expiry (a minute outlasts a round) and its first
 *  baseline (prev and condId come from the older timer). */
const timerSpan = (x) => (x.kind === "minute" ? (x.until ?? 0) - game.time.worldTime : 6 * (1 + (x.skip ?? 0)));
async function addTimerEntry(combat, list, entry) {
    const older = list.find((x) => sameTimer(x, entry));
    let keep = entry;
    // (round 30) a stale timer (its condition item was removed and a new one gained) is simply replaced
    if (older && liveCond(older, entry.condId)) {
        const longer = timerSpan(older) > timerSpan(entry) ? older : entry;
        keep = { ...longer, value: Math.max(older.value ?? 1, entry.value ?? 1), prev: older.prev ?? entry.prev ?? 0, condId: older.condId ?? entry.condId ?? null };
    }
    await combat.update({ [flagKey("timers")]: [...list.filter((x) => !sameTimer(x, entry)), keep] }, quietOpts());
}
/** Take a timed condition off (not if it has since gone higher than the value the timer put on). */
async function endTimer(scene, x) {
    const t = scene.tokens.get(x.tokenId), a = t?.actor;
    // (round 28) a reminder (Manipulate Body's first action) or a fold ending (Fold Away), not a condition
    if (x.note) return card(actorFrom(x.owner) ?? a, x.note.title, x.note.lines, x.note.gmOnly || t?.hidden ? { gmOnly: true } : { whisperGM: true });
    if (x.unfold) return unfoldToken(scene, x.tokenId);
    // (round 35) an effect this module put on an actor (Skip's off-guard to the stand's Strikes): only that effect ends
    if (x.effectOn) { const on = actorFrom(x.effectOn); const e = on?.itemTypes?.effect?.find((y) => y.getFlag?.(MODULE_ID, "skipId") === x.skipId); if (e) await e.delete(); return; }
    const c = x.condId ? a?.itemTypes.condition.find((y) => y.id === x.condId) : a?.itemTypes.condition.find((y) => y.slug === x.slug);
    if (!c || (c.value ?? 1) > (x.value ?? 1)) return;   // replaced or removed (a new item), or raised since by something else
    // (round 28) a temporary increase over an earlier value goes back to that value (clumsy 1 under Manipulate Body's clumsy 2)
    if (x.prev > 0 && c.value !== null && c.value !== undefined) await c.update({ "system.value.value": x.prev });
    else await c.delete();
}
async function runTimers(combat, scene, { ended = null, started = null, now = game.time.worldTime } = {}) {
    const list = combat.getFlag(MODULE_ID, "timers") ?? [];
    if (!list.length) return;
    const keep = [];
    let changed = false;
    for (const x of list) {
        let done = false;
        if (ended && x.kind === "end-own" && x.tokenId === ended.token?.id) done = true;
        if (ended && x.kind === "end-user" && x.who === ended.actor?.uuid) { if (x.skip > 0) { keep.push({ ...x, skip: x.skip - 1 }); changed = true; continue; } done = true; }
        if (ended && x.kind === "end-turn" && x.who === ended.id) done = true;
        if (started && x.kind === "start-user" && x.who === started.actor?.uuid) { if (x.skip > 0) { keep.push({ ...x, skip: x.skip - 1 }); changed = true; continue; } done = true; }
        if (started && x.kind === "start-own" && x.tokenId === started.token?.id) { if (x.skip > 0) { keep.push({ ...x, skip: x.skip - 1 }); changed = true; continue; } done = true; }
        if (x.kind === "minute" && x.until <= now) done = true;
        if (!scene.tokens.get(x.tokenId)) done = true;
        if (done) { await endTimer(scene, x); changed = true; } else keep.push(x);
    }
    if (changed) await combat.update({ [flagKey("timers")]: keep }, quietOpts());
}

/* ==================================================================== */
/* Resolving: saves, damage and conditions, on the GM's client           */
/* ==================================================================== */

/**
 * Resolve an effect on creatures. damage: a formula (rolled once for everyone) or null. save: "fortitude" | "reflex" | "will" |
 * null (no save). basic: damage by degree. outcome(degree, t) → { conditions:[[slug, value]], increase:[[slug, by, max]], notes,
 * remove:[slug], mult } for extra rules. Returns the lines for the card.
 */
async function resolve({ actor, tokens, title, damage = null, save = null, basic = true, outcome = null, mod = 0, traits = [], noSaveMult = 1, perToken = null, resist = null, area = false, extra = null, split = true, hit = newHit(title) }) {
    const dc = standDC(actor);
    // (round 27) a scattered remnant left the map after the effect was aimed (a delayed volley, a held shot, an old save button):
    // it's skipped here, at the moment of resolution, with a GM-only note; ordinary hidden creatures still resolve
    const offMap = (tokens ?? []).filter((t) => t?.actor && !onMap(t));
    if (offMap.length) {
        await card(actor, `${title}: off the map (GM only)`, [`${names(offMap)}: scattered (Undying Remnant), not affected.`], { gmOnly: true });
        tokens = tokens.filter((t) => !offMap.includes(t));
    }
    // (round 28) nobody left to resolve on: no save, no damage roll (a public roll with no target would still say something happened)
    if (!tokens.some((t) => t?.actor)) return { lines: [], roll: null, dc, degrees: new Map(), byToken: new Map(), gmRows: [] };
    // (12-19, Astra round 7) every requested save first: one without a result stops the resolution before any damage or condition
    const degrees = new Map(), byToken = new Map();
    const hiddenHere = tokens.filter((t) => t?.hidden && !HIDDEN_SPEAKERS.has(t.id)).map((t) => t.id);
    hiddenHere.forEach((id) => HIDDEN_SPEAKERS.add(id));
    try {
    if (save) for (const t of tokens) {
        if (!t?.actor) continue;
        // (12-19, Astra round 16) a GM-hidden creature's save posts no message (a whispered roll still shows players a header)
        // (12-19, Astra round 20) a roll that throws counts as no result (rollSave), so the recovery below handles it before any effect
        const d = await rollSave(t.actor, save, dc, { mod, label: title, traits, origin: userActor(actor) ?? actor, quiet: !!t.hidden });
        if (d === null) {
            const text = `${title}: ${t.name}'s ${save} save gave no result, so nothing was applied.`;
            ui.notifications?.warn?.(text);
            throw new SaveIncomplete(text);
        }
        degrees.set(t, d);
    }
    const roll = damage ? await rollDamage(damage) : null;
    const parts = roll ? partsOf(roll) : [];
    // (12-19, Astra round 16) when every creature it lands on is GM-hidden, even a whispered roll's header would tell players something
    // went off: the GM gets the roll as a plain GM-only card instead
    const allHidden = tokens.length && tokens.every((t) => t?.hidden);
    if (roll && allHidden) await card(actor, `${title}: damage (GM only)`, [`${esc(roll.formula)} = ${roll.total}`], { gmOnly: true });
    else if (roll) await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${title}: damage (applied below)` });
    const lines = [], gmRows = [];
    for (const t of tokens) {
        if (!t?.actor) continue;
        const degree = save ? degrees.get(t) : null;
        const o = outcome ? (outcome(degree, t) ?? {}) : {};
        let mult = save && basic ? BASIC[degree] : save ? (degree <= 1 ? 1 : 0) : noSaveMult;
        if (o.mult !== undefined) mult = o.mult;
        if (perToken?.[t.id] !== undefined) mult *= perToken[t.id];
        const shield = resist?.[t.id] ? { left: resist[t.id] } : null;
        // (12-19, Astra round 13) a token's extra parts (overlapping bursts) join the one damage roll: one save multiplier, IWR once
        const own = extra?.[t.id]?.length ? [...parts, ...extra[t.id]] : parts;
        const dealt = own.length ? await applyParts(t, own, mult, { persistent: o.persistent ?? (save ? degree <= 1 : true), shield, area, hit }) : 0;
        if (shield) {
            const used = resist[t.id] - shield.left;
            resist[t.id] = shield.left;
            if (used) (o.notes ??= []).push(`Meteor aura resisted ${used}`);
            // a meteor the aura takes to 0 brings none of its conditions
            if (!dealt && mult > 0) { o.conditions = []; o.increase = []; o.timers = []; }
        }
        // (12-19, Astra round 20) a condition the creature already had at that value or higher came from elsewhere: no timer takes it off
        const pre = new Map((t.actor.itemTypes?.condition ?? []).map((c) => [c.slug, c.value ?? 1]));
        // (round 29) unless a module timer already owns it on this creature: then the new use extends that timer (longer expiry kept)
        // (round 30) and only while that timer tracks the live condition item
        const owned = new Set((game.combat?.getFlag?.(MODULE_ID, "timers") ?? []).filter((x) => x.tokenId === t.id && x.slug && liveCond(x, t.actor?.itemTypes?.condition?.find((c) => c.slug === x.slug)?.id)).map((x) => x.slug));
        o.timers = (o.timers ?? []).filter(([x]) => !x || owned.has(x) || !(pre.has(x) && pre.get(x) >= ((o.conditions ?? []).find((c) => c[0] === x)?.[1] ?? 1)));
        for (const [slug, v] of o.conditions ?? []) if (immuneTo(t.actor, slug)) { (o.notes ??= []).push(`immune to ${slug}`); o.timers = (o.timers ?? []).filter(([x]) => x !== slug); } else await addCondition(t.actor, slug, v);
        if (o.conditions) o.conditions = o.conditions.filter(([slug]) => !immuneTo(t.actor, slug));
        for (const [slug, by, max] of o.increase ?? []) await raiseCondition(t.actor, slug, by, max);
        for (const slug of o.remove ?? []) await removeCondition(t.actor, slug);
        // (round 33) "until the end of its turn" keeps the same baselines as other timers: a condition it already had at that value or
        // higher stays (fatigued), and a raised one goes back to its earlier value (enfeebled 1)
        for (const u of o.untilEnd ?? []) {
            const [slug, v] = Array.isArray(u) ? u : [u, 1];
            if (!owned.has(slug) && pre.has(slug) && pre.get(slug) >= v) continue;
            await addTimer(t, slug, v, "end-own", actor, { prev: pre.get(slug) ?? 0 });
        }
        for (const tm of o.timers ?? []) { const [slug, kind, opts = {}] = tm; await addTimer(t, slug, (o.conditions ?? []).find((c) => c[0] === slug)?.[1] ?? 1, kind, actor, { prev: pre.get(slug) ?? 0, ...opts }); }
        const bits = [];
        if (degree !== null) bits.push(DEGREE[degree]);
        if (parts.length) bits.push(dealt ? `${dealt} damage${mult === 2 ? " (double)" : mult === 0.5 ? " (half)" : ""}` : "no damage");
        const conds = [...(o.conditions ?? []).map(([s, v]) => `${s}${v > 1 || ["frightened", "sickened", "clumsy", "enfeebled", "drained", "stupefied", "slowed", "stunned"].includes(s) ? ` ${v}` : ""}`), ...(o.increase ?? []).map(([s, by]) => `${s} +${by}`)];
        if (conds.length) bits.push(conds.join(", "));
        if (o.notes?.length) bits.push(o.notes.join("; "));
        const line = `${esc(t.name)}: ${bits.join(" · ") || "no effect"}`;
        // (12-19, Astra round 19) a GM-hidden creature's row goes on a GM-only card here; callers' public cards get visible rows only
        // (split: false for the callers that sort rows themselves, such as Bomb Touch's blast cards)
        if (!(split && t.hidden)) lines.push(line);
        else gmRows.push(line);
        byToken.set(t, line);
    }
    if (gmRows.length) await card(actor, `${title}: hidden creatures (GM only)`, gmRows, { gmOnly: true });
    return { lines, roll, dc, degrees, byToken, gmRows, hit };
    } finally { hiddenHere.forEach((id) => HIDDEN_SPEAKERS.delete(id)); }
}

/* ==================================================================== */
/* GM operations (players' clicks are sent here)                        */
/* ==================================================================== */

const OPS = {};
// (12-19, Astra S4) the GM side of payCard
OPS.payCard = async ({ actorUuid, messageId, cost, use, reqId, from }) => {
    const r = await payAsGM({ actorUuid, messageId, cost, use });
    if (reqId) game.socket.emit(SOCKET, { type: "payReply", reqId, to: from, ok: r.ok, text: r.text ?? "" });
    return r;
};
/** Run an operation: here if this is the active GM, else on the GM's client. */
export function run(op, args = {}) {
    if (isGM()) return autoFromSocket({ op, args });
    if (!game.users.activeGM) return ui.notifications.warn("A GM must be logged in for this.");
    game.socket.emit(SOCKET, { type: "auto", op, args: { ...args, from: game.user.id } });
}
/* (12-19, Astra round 19) an operation's refusal goes to the player who asked, and only to them: an op refuses by returning
   refuse(text), and the GM's socket handler sends that returned value to the request's own sender (no global relay, so concurrent
   requests and unrelated GM notifications stay apart). A save without a result (SaveIncomplete) goes back the same way. */
export class Refusal { constructor(text) { this.text = text; } }
function refuse(text) { ui.notifications?.warn?.(text); return new Refusal(text); }
/** A relayed text never names a GM-hidden token on the scene. */
export function scrubHidden(text, tokens = canvas?.scene?.tokens ?? []) {
    let out = String(text);
    for (const t of tokens) if (t?.hidden && t.name && !tokens.some((o) => !o.hidden && o.name === t.name)) out = out.split(t.name).join("a creature");
    return out;
}
export async function autoFromSocket({ op, args }) {
    if (!OPS[op]) return;
    const from = args?.from, toSender = (text) => { if (from && from !== game.user?.id) game.socket?.emit?.(SOCKET, { type: "notice", to: from, text: scrubHidden(text) }); };
    try {
        // (12-19, round 21) an evolving stand: only the current Act's Stand Ability works (checked on the GM for every card's op)
        // (round 22) a card that's gone can't prove its Act; a refused payment answers through the payment channel (payReply)
        const msg = args?.messageId ? game.messages?.get?.(args.messageId) : null, gActor = actorFrom(args?.actorUuid);
        const gate = actGate(gActor, msg?.item ?? null) ?? (args?.messageId && !msg && actsOf(typeUser(gActor)).length >= 2 ? "That card is gone: post it again from the sheet." : null);
        if (gate) {
            const r = refuse(gate);
            if (op === "payCard" && args.reqId) game.socket?.emit?.(SOCKET, { type: "payReply", reqId: args.reqId, to: from, ok: false, text: scrubHidden(gate) });
            else toSender(r.text);
            return r;
        }
        const r = await OPS[op](args);
        if (r instanceof Refusal) toSender(r.text);
        return r;
    } catch (e) {
        if (e instanceof SaveIncomplete) { toSender(e.message); return new Refusal(e.message); }
        throw e;
    }
}
/** (round 26) Undying Remnant: a scattered remnant has left the map until it reforms. Its (hidden) token is skipped by every area, save,
 *  move and trigger; an ordinary hidden token still counts. */
// (round 28) a creature folded into a paper (Fold Away's critical failure) is off the map the same way until it reappears
const scatteredActor = (a) => !!a?.getFlag?.(MODULE_ID, "undyingRemnant")?.scattered || !!a?.getFlag?.(MODULE_ID, "folded");
const onMap = (t) => !!t?.actor && !scatteredActor(t.actor);
const toks = (ids, scene = canvas.scene) => (ids ?? []).map((id) => scene?.tokens.get(id)).filter((t) => t && !scatteredActor(t.actor));
const actorFrom = (uuid) => (uuid ? fromUuidSync(uuid) : null);

/* ---------- group 1: retaliation ---------- */

OPS.retaliate = async ({ actorUuid, attackerId, amount, type, source }) => {
    const actor = actorFrom(actorUuid), t = canvas.scene.tokens.get(attackerId);
    if (!t) return;
    const dealt = await applyParts(t, [{ total: amount, type }], 1);
    await card(actor, `${source}: ${t.name} takes ${dealt} ${type}`, []);
};

/* ---------- group 2: delayed hits ---------- */

/** A delayed effect lands at the start of the owner's turn: { id, kind, owner, turns, ... } in combat flags. */
async function addPending(entry) {
    const combat = game.combat;
    if (!combat?.started) { ui.notifications.warn("Delayed effects need a running combat."); return false; }
    const list = combat.getFlag(MODULE_ID, "pending") ?? [];
    await combat.update({ [flagKey("pending")]: [...list, { id: foundry.utils.randomID(), ...entry }] }, quietOpts());
    return true;
}

OPS.slowShot = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), user = tokenOf(actor);
    const target = toks(targetIds)[0];
    if (!target || !user) return refuse("Target the creature you shot first.");
    // the held attack: this actor's last attack roll
    const msg = game.messages.contents.findLast((m) => m.actor?.id === actor.id && m.flags.pf2e?.context?.type === "attack-roll");
    const ok = await addPending({ kind: "slow-shot", owner: actorUuid, turns: 1, from: sq(user), at: sq(target), targetId: target.id, messageId: msg?.id ?? null, outcome: msg?.flags.pf2e.context.outcome ?? null });
    if (ok) await card(actor, `Slow Shot hangs in the air toward ${shownName(target)}`, [`It lands at the start of ${actor.name}'s next turn if ${shownName(target)} is still in the shot's line.`, msg ? `Held result: ${msg.flags.pf2e.context.outcome ?? "?"}.` : "Roll the Strike now; the card at your next turn reads its result."]);
};

OPS.slowVolley = async ({ actorUuid, targetIds, split, messageId, pay = false }) => {
    // (round 32) from either sheet the volley is the user's (its DC, its owner at landing)
    const actor = linkUser(actorFrom(actorUuid)) ?? actorFrom(actorUuid), lv = lvOf(actor);
    actorUuid = actor.uuid;
    // (12-17 book) 17th: you may split it between two creatures within 10 ft of each other (each takes the split dice, no slowing)
    // (round 34) the whole selection is checked before anything is dropped: exactly one creature, or exactly two for a split (17th)
    if (split && lv < 17) return refuse("A split Volley comes at 17th level.");
    const picked = toks(targetIds), want = split ? 2 : 1;
    const target = picked[0];
    if (!target) return refuse("Target the creature first.");
    if (picked.length !== want) return refuse(split ? `A split Volley takes exactly two targeted foes (${picked.length} targeted).` : `Volley takes exactly one targeted creature (${picked.length} targeted); use the split volley for two.`);
    // (round 33) every check before the payment: foes only, within 100 ft of you (doubled by Long Arm, elevation counted), split spacing
    const foe = (t) => !isAlly(t, actor) && !isUserSide(t, actor);
    const notFoe = picked.filter((t) => !foe(t));
    if (notFoe.length) return refuse(`Volley's shots hit only foes: ${notFoe.map((t) => shownName(t)).join(", ")} ${notFoe.length > 1 ? "aren't foes" : "isn't a foe"}.`);
    const from = tokenOf(actor), range = abilityFt(actor, 100);
    if (!from) return refuse("Volley needs your token on the scene to measure its 100 ft.");
    const far = picked.filter((t) => dist3(from, t) > range);
    if (far.length) return refuse(`Volley: ${far.map((t) => shownName(t)).join(", ")} ${far.length > 1 ? "are" : "is"} farther than ${range} ft from you.`);
    if (split && dist3(picked[0], picked[1]) > 10) return refuse("A split Volley needs two targeted foes within 10 ft of each other.");
    // (round 34) the 5-ft burst is 3D: a creature 80 ft above the next square isn't in it
    const marked = split ? picked : canvas.scene.tokens.filter((t) => onMap(t) && (t.id === target.id || (foe(t) && M.boxFeet3(sqz(target), sqz(t)) <= 5)));
    // (round 32) every check first (a running combat included), then one payment from the card (a manual Spend on it counts)
    if (!game.combat?.started) return refuse("Delayed effects need a running combat.");
    if (pay) { const p = await payOrRefuse(actor, 1, messageId, "Volley"); if (p instanceof Refusal) return p; }
    // (round 33) the burst stays where it was placed: its centre is the target's square now; each mark counts how far it travels
    const ok = await addPending({ kind: "slow-volley", owner: actorUuid, turns: 1, split: !!split, centre: sqz(target), marks: marked.map((t) => ({ id: t.id, ...sqz(t), travel: 0 })) });
    // (round 27) players see visible creatures only; the full list goes to the GM
    if (ok) {
        const seenPicked = picked.filter((t) => !t.hidden), seenMarked = marked.filter((t) => !t.hidden), hidden = marked.filter((t) => t.hidden);
        await card(actor, `Slow volley loosed${seenPicked.length ? ` at ${names(seenPicked)}` : ""}${split ? " (split)" : ""}`, [seenMarked.length ? `Lands at the start of your next turn on: ${names(seenMarked)}.` : "Lands at the start of your next turn.", "A creature that moves more than 10 ft before then takes half."]);
        if (hidden.length) await card(actor, "Slow volley: hidden creatures (GM only)", [`Also marked: ${names(hidden)}.`], { gmOnly: true });
    }
};

/* Slow Shot's hanging guard (9th): shots hanging in squares, kept in the scene's flags so they work out of combat too. */
OPS.hangShots = async ({ actorUuid, points }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), g = M.hangingGuard(lv), scene = canvas.scene;
    if (!g) return;
    // (round 26) one owner for both sheets: the linked user. Origins are the user's and the stand's tokens; the two-shot cap and the
    // shots kept count the user's shots (and any an earlier version recorded under the stand)
    const user = linkUser(actor), stand = standActor(user), owner = user?.uuid ?? actorUuid;
    const me = tokenOf(user), st = tokenOf(stand);
    // (round 25) Long Arm doubles the placement range (never the shots' squares)
    const range = abilityFt(actor, g.range);
    const ok = [], bad = [];
    for (const p of points ?? []) {
        const near = [me, st].filter(Boolean).some((t) => M.tokenDistance(sq(t), { x: p.x, y: p.y }) <= range);
        (near ? ok : bad).push(p);
    }
    const mine = (x) => x.owner === owner || (!!stand && x.owner === stand.uuid);
    // (round 27) "a new set as soon as the last shot is spent or expires": expired shots go first; while one of the pair's shots is
    // still hanging, nothing is placed and nothing is removed
    await expireShots(scene);
    const live = (scene.getFlag(MODULE_ID, "shots") ?? []).filter(mine);
    if (live.length) {
        const mins = Math.max(1, Math.ceil((Math.max(...live.map((x) => x.until)) - game.time.worldTime) / 60));
        return refuse(`Hanging Guard: ${live.length} of your shots ${live.length === 1 ? "is" : "are"} still hanging. You can place a new set once the last is spent or expires (at most ${mins} minute${mins === 1 ? "" : "s"}).`);
    }
    const made = [];
    for (const p of ok.slice(0, g.max)) {
        const region = await drawArea({ label: "Hanging shot", point: p, radius: 0, square: true, user: actor, alpha: 0.15 });
        made.push({ id: foundry.utils.randomID(), owner, x: p.x, y: p.y, until: game.time.worldTime + g.seconds, region: region?.id ?? null });
    }
    const others = (scene.getFlag(MODULE_ID, "shots") ?? []).filter((x) => !mine(x));
    await scene.setFlag(MODULE_ID, "shots", [...others, ...made]);
    const lines = [`${made.length} shot${made.length === 1 ? "" : "s"} hanging for ${g.seconds / 60} minute${g.seconds > 60 ? "s" : ""} (at most ${g.max}).`, `The first creature to enter a shot's square (ally or foe), or a foe that starts its turn in one, takes the hit: ${M.dice.D(lv)}d6 piercing, basic Reflex.`, "You can place a new set once the last of these is spent or expires."];
    if (bad.length) lines.push(`${bad.length} square${bad.length > 1 ? "s" : ""} out of reach (${range === 5 ? "adjacent to you or your stand" : `within ${range} ft of you or your stand`}): not placed.`);
    await card(actor, `${actor.name} leaves slowed shots hanging`, lines, { whisperGM: true });
};
async function expireShots(scene) {
    const list = scene?.getFlag(MODULE_ID, "shots") ?? [];
    const live = list.filter((x) => x.until > game.time.worldTime);
    if (live.length === list.length) return;
    for (const x of list.filter((y) => !live.includes(y))) if (x.region) await scene.regions.get(x.region)?.delete();
    await scene.setFlag(MODULE_ID, "shots", live);
}
/** A hanging shot hits a creature and is spent. */
async function shotHits(scene, shot, t) {
    const list = scene.getFlag(MODULE_ID, "shots") ?? [];
    if (!list.some((x) => x.id === shot.id)) return; // already spent
    await scene.setFlag(MODULE_ID, "shots", list.filter((x) => x.id !== shot.id));
    if (shot.region) await scene.regions.get(shot.region)?.delete();
    const actor = actorFrom(shot.owner), lv = lvOf(actor), g = M.hangingGuard(lv);
    const { lines } = await resolve({ actor, tokens: [t], title: "Hanging shot", damage: `(${M.dice.D(lv)}d6)[piercing]`, save: "reflex", outcome: (d) => (d === 0 && g?.offGuard ? { conditions: [["off-guard", 1]], timers: [["off-guard", "end-own"]], notes: ["off-guard until the end of its turn"] } : {}) });
    // (round 27) a hidden creature: its rows (and the damage) went to the GM only, and no public card names it
    if (t.hidden) return null;
    return card(actor, `A hanging shot hits ${t.name}`, lines);
}
let shotQueue = Promise.resolve();
function checkShotsOnMove(token, from, to) {
    const scene = token.parent, list = scene?.getFlag(MODULE_ID, "shots") ?? [];
    if (!list.length || !onMap(token) || !from) return;   // (round 26) a scattered remnant (or its reform placement) triggers nothing
    for (const shot of list) {
        if (shot.until <= game.time.worldTime) continue;
        const owner = actorFrom(shot.owner);
        if (owner && isUserSide(token, owner)) continue; // your own shots don't hit you or your stand
        if (M.entered(from, to, shot, to.w, to.h)) { shotQueue = shotQueue.then(() => shotHits(scene, shot, token)).catch((e) => console.error(MODULE_ID, e)); return; }
    }
}

OPS.meteor = async ({ actorUuid, point, size, openSky, indoors, follow, surge, wide, messageId }) => {
    const actor = actorFrom(actorUuid);
    // the surge's meteor lands at once
    if (surge) return landPending({ kind: "meteor", owner: actorUuid, point, size, openSky, surge: true, wide: wide !== false, follow: follow ?? null }, game.combat);
    const ok = await addPending({ kind: "meteor", owner: actorUuid, turns: indoors ? 2 : 1, point, size, openSky, follow: follow ?? null });
    if (!ok) return;
    const region = await drawArea({ label: "Meteor", point, radius: size === 5 ? 0 : size, square: size === 5, user: actor });
    const combat = game.combat;
    const list = combat.getFlag(MODULE_ID, "pending");
    list.at(-1).region = region?.id ?? null;
    await combat.update({ [flagKey("pending")]: list }, quietOpts());
    await card(actor, `${actor.name} calls a meteor`, [`It lands at the start of ${indoors ? "your turn after next (indoors)" : "your next turn"}${follow ? ", following the marked creature" : ""}.`]);
};

async function landPending(entry, combat) {
    const actor = actorFrom(entry.owner), lv = lvOf(actor), scene = combat?.scene ?? canvas.scene;
    if (entry.kind === "slow-shot") {
        // (round 27) a target that scattered (Undying Remnant) since the shot left the map: the shot misses
        const t0 = scene.tokens.get(entry.targetId), t = t0 && onMap(t0) ? t0 : null;
        const inLine = t && M.onLine(entry.from, entry.at, sq(t));
        const msg = entry.messageId ? game.messages.get(entry.messageId) : null;
        const out = msg?.flags.pf2e?.context?.outcome ?? entry.outcome;
        if (t?.actor && inLine && ["success", "criticalSuccess"].includes(out)) { await addCondition(t.actor, "off-guard", 1); await addTimer(t, "off-guard", 1, "start-user", actor); }
        const rows = [
            t ? (inLine ? `${t.name} is still in the shot's line: the held result applies (${msg?.flags.pf2e?.context?.outcome ?? "see the held roll"}).` : `${t.name} moved out of the line: the shot misses.`) : "The target is gone.",
            "The target was off-guard to it and couldn't react; on a hit it's off-guard for 1 round (put on, and it comes off by itself). Roll damage from the held Strike's card.",
        ];
        // (round 28) a target that is GM-hidden now (hidden after the shot was held): its name and result go to the GM only; the owner is
        // told the shot came down, nothing more
        if (t0?.hidden) {
            await card(actor, `Slow Shot lands on ${t0.name} (hidden, GM only)`, rows, { gmOnly: true });
            return card(actor, "Slow Shot lands", ["The GM resolves where it came down."], { whisperGM: true });
        }
        return card(actor, `Slow Shot lands${t ? ` on ${t.name}` : ""}`, rows, { whisperGM: true });
    }
    if (entry.kind === "slow-volley") {
        const dice = M.volleyDice(lv, entry.split);
        const tokens = [], half = {};
        for (const m of entry.marks) {
            const t = scene.tokens.get(m.id);
            if (!t || !onMap(t)) continue;   // (round 27) gone, or scattered since it was marked
            // (round 33) an ordinary Volley lands on its fixed 5-foot burst: a marked foe that left it is missed (late arrivals were
            // never marked); a split Volley follows its two creatures
            // (round 34) in 3D: a creature that rose or dropped out of the burst is missed too
            if (!entry.split && entry.centre && M.boxFeet3(entry.centre, sqz(t)) > 5) continue;
            tokens.push(t);
            // (round 33) the distance travelled since the shot, not the net displacement: 15 ft out and back still halves
            // (round 34) the net displacement too is one fixed point's, elevation included
            if (Math.max(m.travel ?? 0, M.pointFeet(m, sqz(t))) > 10) half[t.id] = 0.5;
        }
        // (12-17 book) a failure: slowed 1 for 1 round and off-guard to the end of this turn; a split Volley: off-guard on a critical failure only, never slowed
        const outcome = (d) => {
            if (entry.split) return d === 0 ? { conditions: [["off-guard", 1]], timers: [["off-guard", "end-turn"]], notes: ["off-guard until the end of this turn"] } : {};
            return d <= 1 ? { conditions: [["off-guard", 1], ["slowed", 1]], timers: [["off-guard", "end-turn"], ["slowed", "start-user"]], notes: ["off-guard until the end of this turn, slowed 1 for 1 round (they come off by themselves)"] } : {};
        };
        const { lines } = await resolve({ actor, tokens, title: "Slow volley", damage: `(${dice}d6)[piercing]`, save: "reflex", perToken: half, outcome });
        // (round 28) the same public feedback whether nobody was left or only hidden creatures were hit
        return card(actor, "Slow volley lands", lines.length ? lines : ["No visible targets were affected."]);
    }
    if (entry.kind === "meteor") {
        let point = entry.point;
        if (entry.follow) { const f = scene.tokens.get(entry.follow); if (f) point = { x: sq(f).x, y: sq(f).y, square: true }; }
        const inArea = (t) => (entry.size === 5 && !entry.surge ? M.tokenDistance({ x: point.x, y: point.y }, sq(t)) === 0 || (sq(t).x <= point.x && point.x < sq(t).x + sq(t).w && sq(t).y <= point.y && point.y < sq(t).y + sq(t).h) : M.inBurst(point.x, point.y, sq(t), entry.surge ? M.meteorSurge(lv, entry.openSky, entry.wide !== false).burst : entry.size));
        const hit = scene.tokens.filter((t) => onMap(t) && inArea(t) && !isUserSide(t, actor));
        // Meteor aura: allies within 30 ft of the stand resist 1½ × level, once against this meteor's total (meteorite and splash)
        const src = sourceToken(actor), aura = M.meteorAura(lv), resist = {};
        if (src) for (const t of scene.tokens) if (onMap(t) && !isUserSide(t, actor) && isAlly(t, actor) && M.tokenDistance(sq(src), sq(t)) <= 30) resist[t.id] = aura;
        let lines;
        if (entry.surge) {
            const s = M.meteorSurge(lv, entry.openSky, entry.wide !== false);
            const half = Math.ceil(s.dice / 2), rest = s.dice - half;
            ({ lines } = await resolve({ actor, tokens: hit, title: "Meteor (surge)", area: true, damage: `{(${half}d6)[bludgeoning],(${rest}d6)[fire]}`, save: "reflex", resist, outcome: (d) => ({ conditions: [...(d <= 1 ? [["frightened", d === 0 ? 2 : 1]] : []), ...(d === 0 || (entry.openSky && d <= 1) ? [["prone", 1]] : []), ...(entry.openSky && d <= 1 ? [["dazzled", 1]] : [])], timers: entry.openSky && d <= 1 ? [["dazzled", "start-user"]] : [] }) }));
            if (lv >= 17) lines.push("A second meteor lands too: each creature in it takes half the first's damage again, on the same save (apply it by hand).");
        } else {
            const n = M.meteorDice(lv, entry.size, entry.openSky), meteor = newHit("Meteorite");
            const half = Math.ceil(n / 2), rest = n - half;
            ({ lines } = await resolve({ actor, tokens: hit, title: "Meteorite", hit: meteor, area: true, damage: `{(${half}d6)[bludgeoning],(${rest}d6)[fire]}`, save: "reflex", resist, outcome: (d) => ({ conditions: [...(d <= 1 ? [["frightened", d === 0 ? 2 : 1]] : []), ...(d === 0 && entry.openSky ? [["prone", 1]] : [])] }) }));
            // splash on creatures within 5 ft of the square, allies included (not you: your meteors burn up before you)
            const splash = M.meteorSplash(lv);
            const near = scene.tokens.filter((t) => onMap(t) && !hit.includes(t) && !isUserSide(t, actor) && M.tokenDistance({ x: point.x, y: point.y }, sq(t)) <= 5);
            for (const t of near) {
                const shield = resist[t.id] ? { left: resist[t.id] } : null;
                const dealt = await applyParts(t, [{ total: splash, type: "fire" }], 1, { shield, area: true, hit: meteor });
                if (shield) resist[t.id] = shield.left;
                lines.push(`${esc(t.name)}: ${dealt} fire splash${shield && dealt < splash ? ` (Meteor aura resisted ${splash - dealt})` : ""}`);
            }
        }
        if (entry.region) await scene.regions.get(entry.region)?.delete();
        if (Object.keys(resist).length) lines.push(`Meteor aura: allies within 30 ft of ${src.name} resisted up to ${aura} of this meteor (already taken off).`);
        return card(actor, "The meteor lands", lines);
    }
}

/* Time Stop: charges (the ability's "time-stop" resource), held Strikes. */
OPS.timeStop = async ({ actorUuid, mode, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    if (mode === "stop" || mode === "surge") {
        if (actor.getFlag(MODULE_ID, "timeStop")) return refuse("Time is already stopped.");
        if (mode === "stop") {
            const r = actor.getResource?.("time-stop");
            if (!r || r.value < 1) return refuse("No Time Stop charges left (they come back after 10 minutes of rest).");
            await actor.updateResource("time-stop", r.value - 1);
        } else { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
        await actor.setFlag(MODULE_ID, "timeStop", { at: Date.now() });
        // (12-17 book) 1 action; from 5th one action of your choice or two Strikes/throws (one may be a Stride from 9th); 3 actions from 17th
        const what = lv >= 17 ? "up to 3 actions (no more than 2 Strikes or throws)" : lv >= 5 ? `1 action of your choice, or 2 actions that are each a Strike or a throw${lv >= 9 ? " (one can be a Stride instead)" : ""}` : "1 extra action";
        return card(actor, `${actor.name} stops time`, [`Take ${what} while every other creature is frozen.`, "Strikes and throws made now hang in the air: press Time resumes when you're done."]);
    }
    if (mode === "resume") {
        const st = actor.getFlag(MODULE_ID, "timeStop");
        if (!st) return refuse("Time isn't stopped.");
        await actor.unsetFlag(MODULE_ID, "timeStop");
        const stand = standActor(actor);
        const held = game.messages.contents.filter((m) => m.timestamp >= st.at && [actor.id, stand?.id].includes(m.actor?.id) && m.flags.pf2e?.context?.type === "attack-roll");
        const lines = [];
        for (const m of held) {
            const ctx = m.flags.pf2e.context, t = ctx.target?.token ? fromUuidSync(ctx.target.token) : null;
            const out = ctx.outcome ?? "?";
            lines.push(`${m.item?.name ?? "Strike"} at ${t?.name ?? "?"}: ${out} (the target was off-guard: +2 to that roll against its AC)`);
            // (12-17 book) a critical hit frightens 2 (3 from 17th); a normal hit frightens 1 from 13th
            const v = ["success", "criticalSuccess"].includes(out) ? M.blowsFrightened(lv, out === "criticalSuccess") : 0;
            if (v && t?.actor) {
                await addCondition(t.actor, "frightened", v);
                lines.push(`${esc(t.name)}: frightened ${v} as the blows land at once`);
            }
        }
        return card(actor, "Time resumes", lines.length ? lines : ["No Strikes were held."]);
    }
    if (mode === "refill") {
        const r = actor.getResource?.("time-stop");
        if (r) await actor.updateResource("time-stop", r.max);
        return card(actor, `${actor.name}'s Time Stop charges come back (10 minutes of rest)`, []);
    }
};

/* Bomb Touch. Object bombs are squares on the scene; creature bombs are an effect on the creature. */
/* (12-19, Astra round 15) Bomb Touch's bombs belong to the user (the stand's mirror sheet reads the same ones): object bombs and armed
   creatures share one limit (1, 2 from 9th), the oldest goes when a new one is armed past it. */
const ARMED = "Effect: Armed (Bomb Touch)";
const bombOwner = (actor) => (actor?.type === "character" ? actor : userActor(actor) ?? actor);
function armedEffect(a, owner) {
    const stand = standActor(owner);
    return effectOn(a, ARMED, owner.uuid) ?? (stand ? effectOn(a, ARMED, stand.uuid) : null);
}
/** Armed bombs, oldest first: { kind: "object", p } or { kind: "creature", t, e }. */
function armedBombs(owner) {
    const objs = (owner.getFlag(MODULE_ID, "bombs") ?? []).map((p, i) => ({ kind: "object", p, at: p.at ?? i }));
    const crs = (canvas.scene?.tokens ?? []).filter((t) => t.actor && armedEffect(t.actor, owner)).map((t) => { const e = armedEffect(t.actor, owner); return { kind: "creature", t, e, at: e.getFlag(MODULE_ID, "at") ?? 0 }; });
    return [...objs, ...crs].sort((a, b) => a.at - b.at);
}
async function disarm(owner, bomb) {
    if (bomb.kind === "creature") return bomb.e.delete().catch(() => {});
    const left = (owner.getFlag(MODULE_ID, "bombs") ?? []).filter((p) => p !== bomb.p && !(p.x === bomb.p.x && p.y === bomb.p.y && p.at === bomb.p.at));
    await owner.setFlag(MODULE_ID, "bombs", left);
    if (bomb.p.region) await canvas.scene.regions.get(bomb.p.region)?.delete();
    else { const regions = owner.getFlag(MODULE_ID, "bombRegions") ?? []; if (regions.length) { await canvas.scene.regions.get(regions[0])?.delete(); await owner.setFlag(MODULE_ID, "bombRegions", regions.slice(1)); } }
}
/** Room for one more bomb: disarm the oldest past the limit. Returns what was disarmed: names, or { hidden: name } for GM-hidden creatures. */
async function disarmNote(actor, gone, max) {
    const pub = gone.filter((g) => typeof g === "string"), hid = gone.filter((g) => typeof g !== "string").map((g) => g.hidden);
    if (hid.length) await card(actor, "Bomb Touch: disarmed (GM only)", [`${esc(hid.join(", "))} (hidden) is no longer armed: only ${max} bomb${max > 1 ? "s" : ""} at a time.`], { gmOnly: true });
    return pub.length ? `Disarmed (only ${max} armed at a time): ${esc(pub.join(", "))}.` : hid.length ? "An older bomb was disarmed." : "";
}
async function makeRoom(owner, max) {
    const out = [];
    let armed = armedBombs(owner);
    while (armed.length >= max) { const old = armed[0]; await disarm(owner, old); out.push(old.kind === "creature" ? (old.t.hidden ? { hidden: old.t.name } : old.t.name) : "an object bomb"); armed = armedBombs(owner); }
    return out;
}
OPS.bombArm = async ({ actorUuid, point, targetIds, creature, burst, messageId }) => {
    const actor = actorFrom(actorUuid), owner = bombOwner(actor), lv = lvOf(owner), b = M.bomb(lv);
    if (creature) {
        const t = toks(targetIds)[0];
        if (!t) return refuse("Target the creature your stand touched.");
        if (!hasSave(t.actor, "fortitude")) return refuse(noSave(t.name, "Fortitude", "Bomb Touch"));
        // (12-17 book) from 13th, arming a creature costs no Stand Point (still 1 action)
        const pay = lv < 13 ? await spendReceipt(actor, 1, messageId) : null;
        if (pay && !pay.ok) return;
        const d = await rollSave(t.actor, "fortitude", standDC(owner), { quiet: !!t.hidden, label: "Bomb Touch" });
        if (d === null) { const back = await refundAttempt(pay, { label: "Bomb Touch", from: msgFrom(messageId) }); return refuse(noSave(t.hidden ? "the creature" : t.name, "Fortitude", "Bomb Touch") + giveBackText(back)); }
        // (12-19, Astra round 17) a GM-hidden creature: every outcome is GM-only (its save already posts nothing)
        if (d === 3) return card(actor, `${t.name} shrugs off the creature bomb`, ["critical success: not armed"], { gmOnly: !!t.hidden });
        // (12-17 book) Detonate Creature rolls its own dice: half on a successful arming save, full on a failure, double on a critical failure
        const mult = d === 2 ? 0.5 : d === 0 ? 2 : 1;
        const old = armedEffect(t.actor, owner);
        if (old) await old.delete();
        const gone = await makeRoom(owner, b.max);
        await putEffect(t.actor, ARMED, { flags: { origin: owner.uuid, mult, at: Date.now() } });
        const dn = await disarmNote(actor, gone, b.max);
        return card(actor, `${t.name} is armed as a bomb`, [`${DEGREE[d]}: detonating deals ${mult === 2 ? "twice" : mult === 0.5 ? "half" : "all of"} a ${M.creatureBombDice(lv)}d6 force roll, no save.`, ...(dn ? [dn] : [])], { gmOnly: !!t.hidden });
    }
    // (12-17 book) each bomb keeps the burst chosen when it was armed
    const size = b.bursts.includes(Number(burst)) ? Number(burst) : b.bursts[0];
    const gone = await makeRoom(owner, b.max);
    const region = await drawArea({ label: "Bomb", point, radius: 0, square: true, user: owner, alpha: 0.15 });
    const keep = [...(owner.getFlag(MODULE_ID, "bombs") ?? []), { ...point, burst: size, at: Date.now(), ...(region ? { region: region.id } : {}) }];
    await owner.setFlag(MODULE_ID, "bombs", keep);
    const dn = await disarmNote(actor, gone, b.max);
    await card(actor, `${owner.name}'s stand arms a bomb (${size}-ft burst)`, [`${armedBombs(owner).length} of ${b.max} bomb${b.max > 1 ? "s" : ""} armed (objects and creatures together).${dn ? ` ${dn}` : ""}`], { whisperGM: true });
};

/** The creatures a set of object bombs' bursts cover (token -> number of bursts). */
function burstCover(going) {
    const count = new Map();
    for (const p of going) for (const t of canvas.scene.tokens) if (onMap(t) && M.inBurst(p.x, p.y, sq(t), p.burst ?? 5)) count.set(t.id, (count.get(t.id) ?? 0) + 1);
    return count;
}
/** (12-19, Astra round 15) Ask the GM about blast occupants the requester couldn't see (GM-hidden), privately. Returns ids to spare, or null. */
async function gmSpareHidden(actor, list, title) {
    if (!list.length) return [];
    const rows = list.map((t) => `<div class="form-group"><label>${esc(t.name)}</label><input type="checkbox" name="spare-${t.id}" ${isAlly(t, actor) || isUserSide(t, actor) ? "checked" : ""}><span>spare</span></div>`).join("");
    const r = await promptForm(`${title}: hidden creatures in the blast (GM only)`, `<p>The player can't see these. Who does the blast spare?</p>${rows}`);
    if (!r) return null;
    return list.filter((t) => r[`spare-${t.id}`]).map((t) => t.id);
}
/** Post a blast's results: visible creatures on the public card, GM-hidden ones on a GM-only card. */
async function blastCards(actor, title, { hit, spared, byToken, extraNote = new Map() }) {
    const pub = [], gm = [];
    for (const t of hit) { const to = t.hidden ? gm : pub; if (byToken?.get(t)) to.push(byToken.get(t)); if (extraNote.get(t.id)) to.push(extraNote.get(t.id)); }
    const sv = spared.filter((t) => !t.hidden), sh = spared.filter((t) => t.hidden);
    if (sv.length) pub.push(hit.some((t) => !t.hidden) ? `Spared (you chose): ${names(sv)}` : `Everyone in the blast was spared (you chose): ${names(sv)}`);
    if (sh.length) gm.push(`Spared (hidden, GM chose): ${names(sh)}`);
    await card(actor, title, pub.length ? pub : ["The blast hit no one."]);
    if (gm.length) await card(actor, `${title}: hidden creatures (GM only)`, gm, { gmOnly: true });
}

OPS.bombDetonate = async ({ actorUuid, which, touchIds, all: allAtOnce, spareIds = null, seen = null, seenCounts = null, creatureIds = null, from = null }) => {
    const actor = actorFrom(actorUuid), owner = bombOwner(actor), lv = lvOf(owner), b = M.bomb(lv), scene = canvas.scene;
    const formula = `(${b.dice}d6)[force]`;
    if (which === "touch") {
        const t = toks(touchIds)[0];
        if (!t) return refuse("Target the creature your stand hit.");
        const { lines } = await resolve({ actor, tokens: [t], title: "Killer Queen's touch", damage: formula });
        return card(actor, "The touched creature detonates (no save)", lines);
    }
    const every = lv >= 17 && allAtOnce;
    const armed = armedBombs(owner);
    // (12-19, Astra round 15) Detonate Creature sets off the chosen charge (one), or every bomb at once from 17th
    const armedCreatures = armed.filter((x) => x.kind === "creature");
    // (12-19, Astra round 16) exactly the one chosen charge; anything else is refused with every charge left armed
    const chosen = which === "creature" && !every ? armedCreatures.filter((x) => (creatureIds ?? []).includes(x.t.id)) : [];
    if (which === "creature" && !every && (chosen.length !== 1 || (creatureIds ?? []).length !== 1))
        return notice(from, armedCreatures.length ? "Detonate Creature: target exactly one armed creature (nothing went off)." : "No armed creature on this scene.");
    const creatures = every ? armedCreatures : chosen;

    const objects = which === "creature" && !every ? [] : armed.filter((x) => x.kind === "object");
    const going = every ? objects.map((x) => x.p) : objects.slice(0, 1).map((x) => x.p);
    if (!going.length && !creatures.length) return notice(from, "No bomb is armed.");
    // (12-19, Astra round 16) every check and choice first (the blast's coverage, a newcomer, the GM's hidden choices); only then
    // does anything roll, creatures and objects alike. A stop leaves every charge armed and every HP as it was.
    // (12-19, Astra round 17) the occupants and their overlap counts are read again after every dialog: a visible creature that came,
    // left or changed how many bursts cover it stops the blast; a hidden newcomer goes back to the GM; the latest coverage is used
    let count = burstCover(going);
    const tokAt = (m) => [...m.keys()].map((id) => scene.tokens.get(id)).filter(Boolean);
    let all = tokAt(count);
    const STOP = "Nothing was rolled and every bomb is still armed; press Detonate again";
    if (seen && going.length) {
        const newcomers = all.filter((t) => !t.hidden && !seen.includes(t.id));
        if (newcomers.length) return notice(from, `Detonate: ${names(newcomers)} moved into the blast after you looked. ${STOP} to choose.`);
        const gone = seen.map((id) => scene.tokens.get(id)).filter((t) => t && !t.hidden && !count.has(t.id));
        if (gone.length) return notice(from, `Detonate: ${names(gone)} left the blast after you looked. ${STOP}.`);
        const shifted = seenCounts ? all.filter((t) => !t.hidden && seenCounts[t.id] !== undefined && seenCounts[t.id] !== count.get(t.id)) : [];
        if (shifted.length) return notice(from, `Detonate: ${names(shifted)} moved within the blast after you looked. ${STOP}.`);
    }
    const visKey = (m) => [...m].filter(([id]) => !scene.tokens.get(id)?.hidden).map(([id, n]) => `${id}:${n}`).sort().join();
    const hiddenSpare = [];
    let ask = seen ? all.filter((t) => t.hidden && !seen.includes(t.id)) : [];
    for (let round = 0; ask.length; round++) {
        if (round >= 3) return notice(from, `Detonate: the blast kept changing while it was being set up. ${STOP}.`);
        const more = await gmSpareHidden(owner, ask, "Detonate");
        if (more === null) return notice(from, `Detonate: the GM cancelled. ${STOP}.`);
        hiddenSpare.push(...more);
        const asked = new Set([...count.keys()]);
        const now = burstCover(going);
        if (visKey(now) !== visKey(count)) {
            const moved = [...new Set([...now.keys(), ...count.keys()])].map((id) => scene.tokens.get(id)).filter((t) => t && !t.hidden && now.get(t.id) !== count.get(t.id));
            return notice(from, `Detonate: ${names(moved)} moved while the blast was being set up. ${STOP}.`);
        }
        ask = tokAt(now).filter((t) => t.hidden && !asked.has(t.id) && !seen.includes(t.id));
        count = now; all = tokAt(now);
    }
    // a charge someone removed meanwhile doesn't go off
    for (let i = creatures.length - 1; i >= 0; i--) if (!armedEffect(creatures[i].t?.actor, owner)) creatures.splice(i, 1);
    const cpub = [], cgm = [];
    for (const { t, e } of creatures) {
        const r = await resolve({ actor, tokens: [t], title: "Creature bomb",  split: false,damage: `(${M.creatureBombDice(lv)}d6)[force]`, noSaveMult: e.getFlag(MODULE_ID, "mult") ?? 1 });
        (t.hidden ? cgm : cpub).push(...r.lines);
        await e.delete();
    }
    if (cpub.length) await card(actor, `Creature bomb${cpub.length > 1 ? "s" : ""} detonate${cpub.length > 1 ? "" : "s"} (no save)`, cpub);
    if (cgm.length) await card(actor, "Creature bomb (hidden, GM only)", cgm, { gmOnly: true });
    if (!going.length) return;
    const spareSet = new Set(spareIds ?? all.filter((t) => isAlly(t, owner) || isUserSide(t, owner)).map((t) => t.id));
    hiddenSpare.forEach((id) => spareSet.add(id));
    const spared = all.filter((t) => spareSet.has(t.id)), hit = all.filter((t) => !spareSet.has(t.id));
    // (12-17 book; 12-19 Astra round 13) a creature in several bursts takes the damage once plus 1d6 per extra burst, in its one roll
    const extra = {}, extraNote = new Map();
    for (const t of hit) {
        const more = (count.get(t.id) ?? 1) - 1;
        if (more <= 0) continue;
        const r = await rollDamage(`(${more}d6)[force]`);
        extra[t.id] = partsOf(r);
        extraNote.set(t.id, `${esc(t.name)}: in ${more + 1} bursts, +${more}d6 (${r.total}) in the same roll`);
    }
    const res = hit.length ? await resolve({ actor, tokens: hit, title: "Bomb Touch", area: true, split: false, damage: formula, save: "reflex", extra, outcome: (d) => (d === 0 ? { conditions: [["prone", 1]] } : {}) }) : { byToken: new Map() };
    for (const p of going) await disarm(owner, { kind: "object", p });
    return blastCards(actor, `${owner.name} detonates ${going.length > 1 ? "every bomb" : "a bomb"} (${going.map((p) => `${p.burst ?? 5}-ft`).join(", ")} burst)`, { hit, spared, byToken: res.byToken, extraNote });
};

/* Bomb Touch's seeking bomb (13th surge). (12-19, Astra rounds 13-14) The user picks the burst at release (Bigger Bursts); the GM, who
   knows which creature is hottest, targets it and clicks the burst's centre, which must cover it; the dialog shows who the burst covers.
   Every creature in it takes the damage once, except those spared, as with Detonate: allies start ticked, the chased creature starts
   unticked and labelled (its Price: it may chase an ally), and any box can be changed deliberately. One release explodes once. */
OPS.seekingRelease = async ({ actorUuid, messageId, burst = 5 }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    if (lv < 13) return refuse("That comes at 13th level.");
    { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    const size = M.bomb(lv).bursts.includes(Number(burst)) ? Number(burst) : 5;
    const releaseId = `sb${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await card(actor, `${actor.name} releases a seeking bomb (${size}-ft burst)`, [`A minion with 20-ft Speed runs to the hottest creature within 60 ft (the GM decides which; it may be an ally) and explodes in a ${size}-ft burst: ${M.seekingBombDice(lv)}d6 force, basic Reflex.`, "GM: target the creature it reaches (only that one), press the button and click the burst's centre (a grid point the burst covers it from)."], {
        whisperGM: true, actions: [{ label: "Explode: pick the burst's centre", op: "seekingBomb", args: { actorUuid, burst: size, releaseId }, who: "gm", targets: true, pick: "seeking" }],
    });
};
/** The creatures a seeking bomb's burst covers, and the ones the user's side spares by default. */
function seekingCover(actor, point, burst, chasedId = null) {
    const inside = canvas.scene.tokens.filter((t) => onMap(t) && M.inBurst(point.x, point.y, sq(t), burst));
    return inside.map((t) => ({ t, spare: t.id !== chasedId && (isAlly(t, actor) || isUserSide(t, actor)) }));
}
/** (12-19, Astra round 14) Detonate: who the next blast covers, with the user's spare choices (allies ticked; any creature, a neutral
 *  hostage included, can be ticked or unticked). Nobody covered: no dialog, the GM reports it. */
async function pickDetonateSpares(actor, lv, allAtOnce) {
    const owner = bombOwner(actor);
    const bombs = owner.getFlag(MODULE_ID, "bombs") ?? [];
    if (!bombs.length) return { spareIds: null, seen: null };
    const going = lv >= 17 && allAtOnce ? bombs : [bombs[0]];
    // (12-19, Astra round 15) a player sees only creatures the GM hasn't hidden; the GM decides for hidden ones, privately
    const cover = canvas.scene.tokens.filter((t) => onMap(t) && (game.user.isGM || !t.hidden) && going.some((p) => M.inBurst(p.x, p.y, sq(t), p.burst ?? 5)));
    if (!cover.length) return { spareIds: [], seen: [], seenCounts: {} };
    // (12-19, Astra round 18) how many bursts cover each creature, as previewed: the GM compares before rolling
    const seenCounts = Object.fromEntries(cover.map((t) => [t.id, going.filter((p) => M.inBurst(p.x, p.y, sq(t), p.burst ?? 5)).length]));
    const rows = cover.map((t) => `<div class="form-group"><label>${esc(t.name)}</label><input type="checkbox" name="spare-${t.id}" ${isAlly(t, owner) || isUserSide(t, owner) ? "checked" : ""}><span>spare</span></div>`).join("");
    const r = await promptForm("Detonate: the blast spares creatures you choose", `<p>The blast covers:</p>${rows}`);
    if (!r) return null;
    return { spareIds: cover.filter((t) => r[`spare-${t.id}`]).map((t) => t.id), seen: cover.map((t) => t.id), seenCounts };
}
/** (12-19, Astra round 15) Detonate Creature: which armed creature goes off: the targeted one, the only one, or ask to target one. */
async function pickArmedCreature(actor) {
    const owner = bombOwner(actor);
    const armed = armedBombs(owner).filter((x) => x.kind === "creature" && (game.user.isGM || !x.t.hidden));
    if (!armed.length) { ui.notifications.warn("No armed creature on this scene."); return null; }
    const tgt = targetsNow().map((t) => t.id);
    // (12-19, Astra round 16) targets given: exactly one, and armed; no targets: the only armed creature
    if (tgt.length) {
        const hit = armed.filter((x) => tgt.includes(x.t.id));
        if (tgt.length === 1 && hit.length === 1) return [hit[0].t.id];
        ui.notifications.warn(tgt.length > 1 ? "Detonate Creature: target only one creature." : "Detonate Creature: that creature isn't armed.");
        return null;
    }
    if (armed.length === 1) return [armed[0].t.id];
    ui.notifications.warn(`Detonate Creature: target the one to set off (armed: ${names(armed.map((x) => x.t))}).`);
    return null;
}
async function pickSeeking(args) {
    const actor = actorFrom(args.actorUuid), T = targetsNow();
    if (seekingDone(args.releaseId, actor)) { ui.notifications.warn("This seeking bomb has already exploded."); return null; }
    if (T.length !== 1) { ui.notifications.warn("Seeking bomb: target the one creature it chased (the hottest), then press again."); return null; }
    const chased = T[0];
    const point = await pickPoint(`Seeking bomb: click the ${args.burst}-ft burst's centre (a grid point next to ${chased.name})`);
    if (!point) return null;
    const cover = seekingCover(actor, point, args.burst, chased.id);
    if (!cover.some(({ t }) => t.id === chased.id)) { ui.notifications.warn(`That burst doesn't cover ${chased.name}, the creature it chased; pick again.`); return null; }
    const rows = cover.map(({ t, spare }) => `<div class="form-group"><label>${esc(t.name)}${t.id === chased.id ? " — the creature it chased (spare only on purpose)" : ""}</label><input type="checkbox" name="spare-${t.id}" ${spare ? "checked" : ""}><span>spare</span></div>`).join("");
    const r = await promptForm("Seeking bomb burst", `<p>${args.burst}-ft burst covers:</p>${rows}<p style="font-size:var(--font-size-12)">The user chooses who the blast spares (allies are ticked).</p>`);
    if (!r) return null;
    return { point, chasedId: chased.id, spareIds: cover.filter(({ t }) => r[`spare-${t.id}`]).map(({ t }) => t.id), seen: cover.map(({ t }) => t.id) };
}
const SEEKING_BUSY = new Set(), SEEKING_FINISHED = new Set();
const seekingRelease = (releaseId) => (releaseId ? game.messages?.find?.((m) => (m.getFlag(MODULE_ID, "auto") ?? []).some((a) => a.args?.releaseId === releaseId) || m.getFlag(MODULE_ID, "seekingDone") === releaseId) ?? null : null);
/** A release that exploded: this client saw it, the user's record (kept across reloads) or its card says so. */
const seekingDone = (releaseId, actor = null) => !!releaseId && (SEEKING_FINISHED.has(releaseId) || !!actor?.getFlag?.(MODULE_ID, "seekingDone")?.includes?.(releaseId) || seekingRelease(releaseId)?.getFlag(MODULE_ID, "seekingDone") === releaseId);
OPS.seekingBomb = async ({ actorUuid, burst = 5, point = null, spareIds = [], chasedId = null, releaseId = null, seen = null, from = null }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    if (!releaseId) return notice(from, "Seeking bomb: press the button on its release card.");
    if (SEEKING_BUSY.has(releaseId) || seekingDone(releaseId, actor)) return notice(from, "This seeking bomb has already exploded.");
    const release = seekingRelease(releaseId);
    const chased = chasedId ? canvas.scene.tokens.get(chasedId) : null;
    if (!point || !chased?.actor) return notice(from, "Seeking bomb: target the creature it chased and click the burst's centre.");
    if (!M.inBurst(point.x, point.y, sq(chased), burst)) return notice(from, `Seeking bomb: that burst doesn't cover ${chased.name}, the creature it chased. Nothing was rolled; press the button again.`);
    SEEKING_BUSY.add(releaseId);
    try {
        const cover = canvas.scene.tokens.filter((t) => onMap(t) && M.inBurst(point.x, point.y, sq(t), burst));
        // (12-19, Astra round 15) a creature that came into the burst after the GM's preview: ask again (the release stays usable)
        const newcomers = seen ? cover.filter((t) => !seen.includes(t.id)) : [];
        if (newcomers.length) return notice(from, `Seeking bomb: ${names(newcomers)} came into the burst after the preview. Nothing was rolled; press the button again.`);
        const hit = cover.filter((t) => !spareIds.includes(t.id)), spared = cover.filter((t) => spareIds.includes(t.id));
        const res = hit.length ? await resolve({ actor, tokens: hit, title: "Seeking bomb", area: true, split: false, damage: `(${M.seekingBombDice(lv)}d6)[force]`, save: "reflex", outcome: (d) => (d === 0 ? { conditions: [["prone", 1]] } : {}) }) : { byToken: new Map() };
        // done: remembered here and on the user; the release card shows it and loses its button
        SEEKING_FINISHED.add(releaseId);
        await actor.setFlag?.(MODULE_ID, "seekingDone", [...(actor.getFlag(MODULE_ID, "seekingDone") ?? []), releaseId].slice(-20));
        await release?.update({ [`flags.${MODULE_ID}.seekingDone`]: releaseId, [`flags.${MODULE_ID}.auto`]: [], content: `${release.content}<p><em>${chased.hidden ? "Exploded." : `Exploded at ${esc(chased.name)}.`}</em></p>` });
        return blastCards(actor, `The seeking bomb ${chased.hidden ? "" : `reaches ${esc(chased.name)} and `}explodes (${burst}-ft burst)`, { hit, spared, byToken: res.byToken });
    } finally { SEEKING_BUSY.delete(releaseId); }
};

/* Loop's bomb in a willing ally: goes off on the first enemy that Strikes or targets it. */
OPS.loopPlant = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), t = toks(targetIds)[0];
    if (!t || !isAlly(t, actor)) return refuse("Target the willing ally to hide the bomb in.");
    for (const tok of canvas.scene.tokens) { const e = effectOn(tok.actor, "Effect: Loop Bomb", actor.uuid); if (e) await e.delete(); }
    await putEffect(t.actor, "Effect: Loop Bomb", { flags: { origin: actor.uuid } });
    await card(actor, `${actor.name} plants Loop's bomb in ${t.name}`, ["The first enemy that Strikes or targets them sets it off."], { whisperGM: true });
};

async function loopTrigger(hostToken, attackerToken) {
    const e = hostToken.actor?.itemTypes.effect.find((x) => x.name === "Effect: Loop Bomb");
    if (!e) return;
    const owner = actorFrom(e.getFlag(MODULE_ID, "origin"));
    if (!owner || !attackerToken?.actor || isAlly(attackerToken, hostToken.actor)) return;
    const lv = lvOf(owner);
    await e.delete();
    if (lv >= 9) {
        return card(owner, `Loop's bomb: ${attackerToken.name} targeted ${hostToken.name}`, ["You choose whether it goes off."], {
            whisperGM: true,
            actions: [{ label: "Set it off", op: "loopBoom", args: { actorUuid: owner.uuid, attackerId: attackerToken.id }, who: `owner:${owner.uuid}` }, { label: "Keep it (put it back)", op: "loopPlant", args: { actorUuid: owner.uuid, targetIds: [hostToken.id] }, who: `owner:${owner.uuid}` }],
        });
    }
    return OPS.loopBoom({ actorUuid: owner.uuid, attackerId: attackerToken.id });
}
OPS.loopBoom = async ({ actorUuid, attackerId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), t = canvas.scene.tokens.get(attackerId);
    if (!t) return;
    const n = M.loopBombDice(lv);  // (12-17 book)
    const { lines } = await resolve({ actor, tokens: [t], title: "Loop's bomb", damage: `(${n}d6)[force]` });
    if (lv >= 17) lines.push(`${esc(t.name)} loses its remaining actions this turn.`);
    return card(actor, `Loop's bomb goes off on ${t.name} (no save)`, lines);
};

/* ---------- group 3: damage mirroring ---------- */

/** (12-19, Astra round 20) Pain Link belongs to the user, from either sheet: links record the user, and every check reads it. A link an
 *  earlier version recorded under the stand still counts. */
const linkUser = (actor) => (actor?.type === "character" ? actor : userActor(actor) ?? actor);
const linkOf = (t, user) => effectOn(t?.actor, "Effect: Pain Link", user?.uuid) ?? (standActor(user) ? effectOn(t?.actor, "Effect: Pain Link", standActor(user).uuid) : null);
const linkedHosts = (user) => (canvas.scene?.tokens ?? []).filter((t) => linkOf(t, user));
const roundKey = () => (game.combat?.started ? `${game.combat.id}:${game.combat.round}` : null);

OPS.painLink = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor), lv = lvOf(user);
    const max = lv >= 9 ? 2 : 1;
    const linked = linkedHosts(user);
    const lines = [];
    for (const t of toks(targetIds)) {
        if (linked.length >= max) { lines.push(`${esc(shownName(t))}: you can link only ${max} creature${max > 1 ? "s" : ""}.`); continue; }
        const { lines: l, degrees: dg } = await resolve({ actor, tokens: [t], title: "Pain Link", damage: `(${M.painLinkDice(lv)}d6)[mental]`, save: "will", outcome: (d) => (d <= 1 ? { notes: ["linked for 1 minute"] } : {}) });  // (12-17 book)
        lines.push(...l);
        if ((dg.get(t) ?? 3) <= 1) {
            await putEffect(t.actor, "Effect: Pain Link", { flags: { origin: user.uuid }, extraRules: lv >= 13 ? [{ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm", inMemoryOnly: true, alterations: [{ mode: "override", property: "badge-value", value: 1 }] }] : [] });
            linked.push(t);
        }
    }
    return card(actor, `${actor.name} reaches for a Pain Link`, lines.length ? lines : ["The GM resolves it."]);
};

/** When a user loses Hit Points: Pain Link hurts the hosts, and Shared Fate / Redirect Misfortune offer their reactions. */
const recentLoss = new Map();
async function onUserDamaged(actor, loss, { stand = false } = {}) {
    if (!actor || loss <= 0) return;
    // (12-17 book) Redirect also triggers on your stand's damage; with shared Hit Points the two updates are one hit (one offer)
    const last = recentLoss.get(actor.id);
    recentLoss.set(actor.id, { loss, at: Date.now() });
    const sameHit = !!last && last.loss === loss && Date.now() - last.at < 2000;
    const has = (slug) => actor.itemTypes.feat.some((i) => i.system.slug === slug);
    const lv = lvOf(actor), combat = game.combat, round = combat?.round ?? 0;
    // Pain Link
    for (const t of stand ? [] : canvas.scene?.tokens ?? []) {
        const e = linkOf(t, actor);
        if (!e) continue;
        const half = Math.floor(loss / 2);
        // (12-19, Astra round 19) a host the GM has hidden (even after linking): its damage and stun stay GM-only
        const dealt = await hiddenScope([t], () => applyParts(t, [{ total: half, type: "untyped" }]));
        // (12-19, Astra round 20) the trigger for Pain Flare: this host took damage through the link (one Flare per link hit)
        await e.setFlag(MODULE_ID, "linkHit", { round: roundKey(), at: Date.now(), flared: false });
        const lines = [`${esc(t.name)} takes ${dealt} (half of ${loss})`];
        if (lv >= 17 && e.getFlag(MODULE_ID, "stunRound") !== round) {
            await hiddenScope([t], () => addCondition(t.actor, "stunned", 1));
            await e.setFlag(MODULE_ID, "stunRound", round);
            lines.push(`${esc(t.name)} is stunned 1 (first time this round)`);
        }
        if (lv >= 5 && !t.hidden) lines.push("Pain Flare can answer this (reaction, 1 Stand Point): use the Pain Flare button.");
        await card(actor, `Pain Link: ${actor.name} took ${loss}${t.hidden ? " (hidden host, GM only)" : ""}`, lines, { gmOnly: !!t.hidden });
    }
    const used = (k) => combat?.getFlag(MODULE_ID, `round.${actor.id}.${k}`) === round;
    if (!stand && has("shared-fate") && !used("shared-fate")) {
        const half = Math.floor(loss / 2), args = { actorUuid: actor.uuid, amount: half, loss };
        const halvesLeft = M.sharedFateHalves(lv) - (actor.getFlag(MODULE_ID, "sharedFateHalves") ?? 0);
        // (12-17 book: the conditions surge is Share Conditions, a Share Wounds; see woundShare)
        const actions = [{ label: `Share ${half} with the target${lv >= 13 ? "(s)" : ""}`, op: "sharedFate", args, who: `owner:${actor.uuid}`, targets: true }];
        if (halvesLeft > 0) actions.push({ label: `…and take only half (${halvesLeft} left today)`, op: "sharedFate", args: { ...args, halfBack: true }, who: `owner:${actor.uuid}`, targets: true });
        await card(actor, `Shared Fate: ${actor.name} took ${loss} damage`, [`Reaction (once per round): ${lv >= 13 ? "up to two creatures" : "a creature"} within ${lv >= 9 ? 60 : 30} ft take${lv >= 13 ? "" : "s"} half (${half}), basic Will. Target, then press a button.`], { whisperGM: true, actions });
    }
    if (has("redirect-misfortune") && !used("redirect-misfortune") && !sameHit) {
        const amount = Math.floor((loss * 3) / 4);
        await card(actor, `Redirect Misfortune: ${stand ? "the stand" : actor.name} took ${loss} damage`, [`Reaction (once per round, in a shaft of light): ¾ (${amount}) goes to an enemy within ${lv >= 13 ? 60 : 30} ft (+15 ft when you pay) instead (Will: half of it on a success, none on a critical success${lv >= 5 ? "; all of it on a failure" : ""}). Target it, then press the button.`], {
            whisperGM: true, actions: [{ label: "Redirect to the target", op: "redirect", args: { actorUuid: actor.uuid, loss }, who: `owner:${actor.uuid}`, targets: true }, ...(lv >= 9 ? [{ label: "…with one condition", op: "redirect", args: { actorUuid: actor.uuid, loss }, who: `owner:${actor.uuid}`, targets: true, pick: "condition" }] : [])],
        });
    }
}
async function markRound(actor, key) {
    const combat = game.combat;
    if (combat?.started) await combat.update({ [flagKey(`round.${actor.id}.${key}`)]: combat.round }, quietOpts());
}

OPS.sharedFate = async ({ actorUuid, amount, loss, targetIds, halfBack }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), list = toks(targetIds).slice(0, lv >= 13 ? 2 : 1);
    if (!list.length) return refuse("Target the creature to share with.");
    if (halfBack) {
        const used = actor.getFlag(MODULE_ID, "sharedFateHalves") ?? 0;
        if (used >= M.sharedFateHalves(lv)) return refuse("No \"take only half\" uses left today.");
        await actor.setFlag(MODULE_ID, "sharedFateHalves", used + 1);
    }
    await markRound(actor, "shared-fate");
    // (12-17 book) Share Pain deals force damage
    const { lines } = await resolve({ actor, tokens: list, title: "Shared Fate", damage: `(${amount})[force]`, save: "will", outcome: (d) => (lv >= 5 && d <= 2 ? { notes: ["linked for 1 minute at any distance"] } : {}) });
    if (halfBack && loss) {
        const back = Math.floor(loss / 2), hp = actor.system.attributes.hp;
        await actor.update({ "system.attributes.hp.value": Math.min(hp.max, hp.value + back) }, quietOpts());
        lines.push(`${esc(actor.name)} takes only half: ${back} Hit Points back (${M.sharedFateHalves(lv) - (actor.getFlag(MODULE_ID, "sharedFateHalves") ?? 0)} use${M.sharedFateHalves(lv) > 1 ? "s" : ""} left today).`);
    }
    return card(actor, `Shared Fate: ${actor.name} shares the hurt`, lines);
};
/** Pain Link's 5th-level surge: move one of your conditions onto a host (Will negates). */
OPS.painTransfer = async ({ actorUuid, targetIds, conditions, messageId }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor), c = (conditions ?? [])[0];
    const hosts = linkedHosts(user);
    const t = toks(targetIds).find((x) => hosts.includes(x)) ?? hosts[0];
    if (!t) return refuse("You have no Pain Link host on this scene.");
    if (!c) return refuse("Pick a condition to move.");
    if (!hasSave(t.actor, "will")) return refuse(noSave(t.name, "Will", "Pain Link"));
    const pay = await payOrRefuse(actor, 1, messageId, "Pain Link");
    if (pay instanceof Refusal) return pay;
    const d = await rollSave(t.actor, "will", standDC(actor), { quiet: !!t.hidden, label: "Pain Link" });
    if (d === null) { const back = await refundAttempt(pay, { label: "Pain Link", from: msgFrom(messageId) }); return refuse(noSave(shownName(t, "the host"), "Will", "Pain Link") + giveBackText(back)); }
    // (12-19, Astra round 18) a GM-hidden host: the GM gets its name and degree; players read what happened to their condition
    const moved = d <= 1;
    if (moved) await hiddenScope([t], async () => { await removeCondition(user, c.slug); await addCondition(t.actor, c.slug, c.value ?? 1); });
    const what = `${c.slug}${c.value > 1 ? ` ${c.value}` : ""}`;
    const title = "Pain Link: a condition passes down the link (surge)";
    if (t.hidden) {
        await card(actor, `${title} (hidden, GM only)`, [`${esc(t.name)}: ${DEGREE[d]}`, moved ? `${what} moves from ${esc(actor.name)} to ${esc(t.name)}.` : "Negated."], { gmOnly: true });
        return card(actor, title, [moved ? `${what} moves from ${esc(actor.name)} down the link.` : "Negated: you keep it."]);
    }
    return card(actor, title, [`${esc(t.name)}: ${DEGREE[d]}`, moved ? `${what} moves from ${esc(actor.name)} to ${esc(t.name)}.` : "Negated: you keep it."]);
};
/** (12-19, Astra round 20) Pain Link's Pain Flare (5th, reaction, 1 Stand Point, once per round; trigger: a host takes damage through
 *  the link): extra mental damage, basic Will; failure sickened 1, critical failure sickened 2 and slowed 1 for 1 round. The GM checks
 *  the host, the trigger and the round before paying; the round is claimed before rolling and given back with the point on no result. */
OPS.painFlare = async (args) => storeQueue(linkUser(actorFrom(args.actorUuid)), "painFlare", () => painFlareNow(args));
async function painFlareNow({ actorUuid, targetIds, messageId }) {
    const actor = actorFrom(actorUuid), user = linkUser(actor), lv = lvOf(user);
    if (lv < 5) return refuse("Pain Flare comes at 5th level.");
    const hosts = linkedHosts(user);
    const t = toks(targetIds).find((x) => hosts.includes(x)) ?? (hosts.length === 1 ? hosts[0] : null);
    if (!t) return refuse(hosts.length ? "Pain Flare: target the host that took damage through the link." : "Pain Flare: you have no Pain Link host on this scene.");
    const e = linkOf(t, user), hit = e.getFlag(MODULE_ID, "linkHit");
    const fresh = hit && !hit.flared && (hit.round ? hit.round === roundKey() : !roundKey() && Date.now() - hit.at < 600000);
    if (!fresh) return refuse(`Pain Flare: ${shownName(t, "the host")} hasn't taken damage through the link since the last Flare (that's its trigger).`);
    const rk = roundKey(), prevRound = user.getFlag(MODULE_ID, "painFlareRound") ?? null;
    if (rk && prevRound === rk) return refuse("Pain Flare: once per round.");
    if (!hasSave(t.actor, "will")) return refuse(noSave(shownName(t, "the host"), "Will", "Pain Flare"));
    const pay = await payOrRefuse(actor, 1, messageId, "Pain Flare");
    if (pay instanceof Refusal) return pay;
    if (rk) await user.setFlag(MODULE_ID, "painFlareRound", rk);
    await e.setFlag(MODULE_ID, "linkHit", { ...hit, flared: true });
    let lines;
    try {
        ({ lines } = await resolve({ actor, tokens: [t], title: "Pain Flare", damage: `(${M.painFlareDice(lv)}d6)[mental]`, save: "will", traits: ["mental"],
            outcome: (d) => (d === 1 ? { conditions: [["sickened", 1]] } : d === 0 ? { conditions: [["sickened", 2], ["slowed", 1]], timers: [["slowed", "start-user"]], notes: ["slowed 1 for 1 round (comes off by itself)"] } : {}) }));
    } catch (err) {
        if (!(err instanceof SaveIncomplete)) throw err;
        if (rk) await user.setFlag(MODULE_ID, "painFlareRound", prevRound);
        await e.setFlag(MODULE_ID, "linkHit", hit);
        const back = await refundAttempt(pay, { label: "Pain Flare", from: msgFrom(messageId) });
        return refuse(`${err.message}${giveBackText(back)} The Flare is still available.`);
    }
    return card(actor, `Pain Flare: the link burns ${shownName(t, "the host")} (reaction)`, lines.length ? lines : ["The GM resolves it."]);
}
/** Share Wounds, Share Conditions (5th surge) and Deep Share (17th), as the 12-17 book has them. */
OPS.woundShare = async ({ actorUuid, targetIds, surge, deep, conditions, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), list = toks(targetIds).slice(0, lv >= 13 ? 2 : 1);
    if (!list.length) return refuse("Target the creature to share your wounds with.");
    if (surge) { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    const hp = actor.system.attributes.hp;
    const capRoll = await rollDamage(`(${M.woundCapDice(lv, deep && lv >= 17)}d6)[force]`);
    const n = Math.min(hp.max - hp.value, capRoll.total);
    const share = (conditions ?? []).filter((c) => c.slug);
    const outcome = (d) => {
        const own = share.map((c) => [c.slug, c.value ?? 1]);
        if (surge && d <= 1) return { conditions: [...own, ["sickened", d === 0 ? 2 : 1]], notes: lv >= 5 ? ["linked for 1 minute at any distance"] : [] };
        const o = d === 0 ? { conditions: [["sickened", 1]] } : {};
        if (lv >= 5 && d <= 2) o.notes = ["linked for 1 minute at any distance"];
        return o;
    };
    const { lines } = await resolve({ actor, tokens: list, title: surge ? "Share Conditions" : deep ? "Deep Share" : "Share Wounds", damage: `(${n})[force]`, save: "will", outcome });
    const temp = M.woundTempHP(lv);
    if ((hp.temp ?? 0) < temp) await actor.update({ "system.attributes.hp.temp": temp }, quietOpts());
    lines.push(`Missing ${hp.max - hp.value} HP, cap rolled ${capRoll.total}: ${n} force. ${esc(actor.name)} gains ${temp} temporary HP (1 minute).`);
    return card(actor, `${actor.name} shares their wounds${surge ? " and conditions (surge)" : ""}`, lines);
};
OPS.redirect = async ({ actorUuid, loss, targetIds, conditions }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), t = toks(targetIds)[0];
    if (!t) return refuse("Target the creature to redirect to.");
    if (!hasSave(t.actor, "will")) return refuse(noSave(t.name, "Will", "Redirect Misfortune"));
    const roundWas = game.combat?.getFlag(MODULE_ID, `round.${actor.id}.redirect-misfortune`) ?? null;
    const cost = await useFree(actor, "redirect-misfortune");
    if (!cost.ok) return;
    await markRound(actor, "redirect-misfortune");
    const d = await rollSave(t.actor, "will", standDC(actor), { quiet: !!t.hidden, label: "Redirect Misfortune" });
    if (d === null) {
        const back = await refundAttempt(cost.pay, { label: "Redirect Misfortune" });
        await uncount(cost.counted); await unmarkRound(actor, "redirect-misfortune", game.combat?.round, roundWas);
        return refuse(noSave(shownName(t), "Will", "Redirect Misfortune") + " Its use this round was given back." + giveBackText(back)); }
    // (12-19, Astra round 18) a GM-hidden target: names and its degree on a GM-only card; its damage message GM-only too
    const nm = (x) => esc(x === t ? (t.hidden ? "the creature" : t.name) : x.name);
    const lines = [`${nm(t)}: ${t.hidden ? "resolved by the GM" : DEGREE[d]} (${cost.text})`], gmLines = [`${esc(t.name)}: ${DEGREE[d]}`];
    // (12-17 book) a success still takes half its share (no conditions); a critical success negates
    if (d <= 2) {
        const share = Math.floor((loss * 3) / 4);
        const amount = d <= 1 && lv >= 5 ? loss : d === 2 ? Math.floor(share / 2) : share;
        const hp = actor.system.attributes.hp;
        await actor.update({ "system.attributes.hp.value": Math.min(hp.max, hp.value + amount) }, quietOpts());
        const dealt = await hiddenScope([t], () => applyParts(t, [{ total: amount, type: "untyped" }]));
        lines.push(t.hidden ? `${amount} redirected: ${esc(actor.name)} gets it back.` : `${amount} redirected: ${esc(actor.name)} gets it back, ${esc(t.name)} takes ${dealt}.`);
        gmLines.push(`${esc(t.name)} takes ${dealt}.`);
        const c = lv >= 9 && d <= 1 ? (conditions ?? [])[0] : null;
        if (c?.slug) { await hiddenScope([t], async () => { await removeCondition(actor, c.slug); await addCondition(t.actor, c.slug, c.value ?? 1); }); lines.push(`${c.slug}${c.value > 1 ? ` ${c.value}` : ""} goes with it.`); }
    } else lines.push(t.hidden ? "You keep the damage." : "Negated: you keep the damage.");
    if (t.hidden) await card(actor, "Redirect Misfortune (hidden, GM only)", gmLines, { gmOnly: true });
    return card(actor, "Redirect Misfortune", lines);
};

/* ---------- group 4: counters and marks ---------- */

OPS.ironBlood = async ({ actorUuid, targetIds, surge, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const list = toks(targetIds).slice(0, surge && lv >= 13 ? 2 : 1);
    if (!list.length) return refuse("Target the creature first.");
    if (surge) { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    const formula = surge ? `(${M.ironSurge(lv)})[slashing]` : `{(${M.dice.D(lv)}d6)[slashing]}`;  // (12-17 book) surge table
    const { lines, hit } = await resolve({
        actor, tokens: list, title: "Iron Blood", damage: formula, save: "fortitude",
        outcome: (d) => {
            const o = { conditions: [] };
            if (d <= 1) { o.ironLoss = true; if (surge) o.conditions.push(["sickened", 2]); if (lv >= 13) { o.conditions.push(["clumsy", 1]); o.timers = [["clumsy", "start-user"]]; } }
            // (12-17 book) the bleed is Iron Razors' only, not the surge's
            if (d === 0) { if (lv >= 17) o.conditions.push(["drained", 1]); if (!surge) o.notes = ["1d6 persistent bleed"]; }
            return o;
        },
    });
    for (const t of list) {
        const line = lines.find((l) => l.startsWith(esc(t.name)));
        if (!/failure/.test(line ?? "")) continue;
        if (/critical failure/.test(line) && !surge) await applyParts(t, [{ persistent: true, formula: "1d6", type: "bleed" }], 1, { hit });
        const e = effectOn(t.actor, "Effect: Iron Loss");
        const n = Math.min(3, (e?.system.badge?.value ?? 0) + 1);
        await putEffect(t.actor, "Effect: Iron Loss", { badge: n, flags: { origin: actor.uuid, raisedAt: game.time.worldTime } });
        for (const [slug, v] of M.ironLoss(n).conditions) await addCondition(t.actor, slug, v);
        lines.push(`${esc(t.name)}: iron loss ${n}${M.ironLoss(n).suffocating ? " (suffocating: a Fortitude save at the end of each of its turns)" : ""}`);
    }
    return card(actor, `${actor.name} pulls iron from the blood${surge ? " (surge)" : ""}`, lines);
};

OPS.luck = async ({ actorUuid, targetIds, kind, points }) => {
    const actor = actorFrom(actorUuid), cap = M.luckCap(lvOf(actor), kind === "bad" ? "bad" : "good");  // (12-17 book) separate caps
    const name = kind === "bad" ? "Effect: Bad Luck" : "Effect: Luck";
    const lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, name);
        const n = Math.min(cap, (e?.system.badge?.value ?? 0) + points);
        await putEffect(t.actor, name, { badge: n, flags: { origin: e?.getFlag(MODULE_ID, "origin") ?? actor.uuid } });
        lines.push(`${esc(t.name)}: ${n} ${kind === "bad" ? "bad luck" : "luck"} (max ${cap}; the minute restarts)`);
    }
    return card(actor, kind === "bad" ? "Tear Cutter: bad luck" : "Lucky Break: luck", lines);
};

OPS.puppetMark = async ({ actorUuid, targetIds, limbs }) => {
    const actor = actorFrom(actorUuid), lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, "Effect: Puppet Marks", actor.uuid);
        const n = Math.min(4, (e?.system.badge?.value ?? 0) + limbs);
        await putEffect(t.actor, "Effect: Puppet Marks", { badge: n, flags: { origin: actor.uuid } });
        lines.push(`${esc(t.name)}: ${n} limb${n > 1 ? "s" : ""} marked${n >= 4 ? " (all four: controlled for 1 round, once per minute, with the 17th-level surge)" : ""}`);
    }
    return card(actor, "Puppet Marks", lines);
};
OPS.wrench = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const marked = toks(targetIds).filter((t) => effectOn(t.actor, "Effect: Puppet Marks", actor.uuid));
    if (!marked.length) return refuse("Target a creature with one of your marks.");
    const { lines } = await resolve({ actor, tokens: marked.slice(0, 1), title: "Wrench", damage: `(${M.wrenchDice(lv)}d6)[bludgeoning]`, save: "fortitude", outcome: (d) => (d <= 1 ? { conditions: [["prone", 1], ["off-guard", 1], ...(d === 0 ? [["stunned", 1]] : [])], timers: [["off-guard", "start-user"]], notes: ["off-guard until the start of your next turn (comes off by itself)"] } : {}) });
    return card(actor, "Wrench", lines);
};

OPS.sticker = async ({ actorUuid, targetIds, part, surge, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), cap = M.stickerCap(lv);
    const have = canvas.scene.tokens.filter((t) => effectOn(t.actor, "Effect: Sticker", actor.uuid)).length;
    const lines = [];
    let n = have;
    for (const t of toks(targetIds)) {
        if (n >= cap) { lines.push(`You can keep only ${cap} creature stickers at once.`); break; }
        if (surge) { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
        const enemy = !isAlly(t, actor);
        const rules = [];
        if (enemy) {
            rules.push({ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg", inMemoryOnly: true });
            const l = M.limbSticker(part, lv);
            if (l.condition) rules.push({ key: "GrantItem", uuid: { clumsy: "Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm", enfeebled: "Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7" }[l.condition[0]], inMemoryOnly: true, alterations: [{ mode: "override", property: "badge-value", value: l.condition[1] }] });
            if (l.speed) rules.push({ key: "FlatModifier", selector: "all-speeds", type: "status", value: l.speed, label: "Duplicate limb" });
        } else if (["hands", "arms", "legs", "limb"].includes(part)) {
            rules.push({ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.nlCjDvLMf2EkV2dl", inMemoryOnly: true });
        }
        await putEffect(t.actor, "Effect: Sticker", { extraRules: rules, flags: { origin: actor.uuid, part, surge: !!surge, round: game.combat?.round ?? 0, enemy }, data: { name: "Effect: Sticker" } });
        n++;
        lines.push(`${esc(t.name)}: ${surge ? "duplicate-body sticker" : `${part} sticker`}${enemy ? " (off-guard until it comes off)" : ""}`);
    }
    return card(actor, "Duplicate: stickers", [...lines, `${n} of ${cap} creature stickers in use. They come off at the end of your next turn (the reunion).`]);
};
async function reunion(actor, t, e) {
    const lv = lvOf(actor);
    // (12-17 book) surge reunion 4d6 → 11d6 on an enemy; you and willing creatures always take 1d6
    const enemy = e.getFlag(MODULE_ID, "enemy");
    const formula = !enemy ? "(1d6)[force]" : e.getFlag(MODULE_ID, "surge") ? `(${M.bodyReunionDice(lv)}d6)[force]` : `(${M.reunionDice(lv)}d6)[force]`;
    await e.delete();
    const { lines } = await resolve({ actor, tokens: [t], title: "Reunion", damage: formula, outcome: () => (lv >= 9 && e.getFlag(MODULE_ID, "enemy") ? { conditions: [["prone", 1]] } : {}) });
    return lines;
}
OPS.reunion = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, "Effect: Sticker", actor.uuid);
        if (e) lines.push(...(await reunion(actor, t, e)));
    }
    return card(actor, "Duplicate: the reunion (no save)", lines.length ? lines : ["No sticker of yours on the target."]);
};

/* Card Storage, Phase Store, Paper Seal: what's stored, kept as flags on the user. */
/* (12-19, Astra round 18) Card Storage's deck, Phase Store's blows and Paper Seal's papers belong to the user: the stand's mirror
   cards edit, pick and use the same list. The deck's Bulk is checked against the storage cap here and again on use. */
const storeOwner = (actor) => bombOwner(actor);
const STORE_MAX = { deck: () => 4, phase: (lv) => (lv >= 17 ? 2 : 1), seals: () => 6 };
const bulkValue = (b) => (b === "L" ? 0.1 : Number(b));
const bulkFits = (b, lv) => Number.isFinite(bulkValue(b)) && bulkValue(b) <= M.cardCap(lv);
OPS.store = async (args) => (STORE_MAX[args.key] ? storeQueue(storeOwner(actorFrom(args.actorUuid)), args.key, () => storeNow(args)) : undefined);
async function storeNow({ actorUuid, key, entries, from = null }) {
    const owner = storeOwner(actorFrom(actorUuid)), lv = lvOf(owner), was = owner.getFlag(MODULE_ID, key) ?? [];
    // (12-19, Astra round 20) a kept surge blow is the stored one (found again by its place); an edited row never carries surge
    const kept = new Set();
    let list = (entries ?? []).map((e) => {
        if (key !== "phase") return e;
        if (e?.keep !== undefined) { const old = was[e.keep]; if (!old?.surge || old.where !== e.where || kept.has(e.keep)) return null; kept.add(e.keep); return old; }
        const { surge, keep, ...rest } = e ?? {}; return rest;
    }).filter(Boolean).slice(0, STORE_MAX[key](lv));
    if (key === "deck") {
        const over = list.filter((e) => !bulkFits(e.bulk, lv));
        if (over.length) notice(from, `Card Storage: ${esc(over.map((e) => e.name).join(", "))} is over your ${M.cardCap(lv)}-Bulk cap and wasn't stored.`);
        list = list.filter((e) => bulkFits(e.bulk, lv));
    }
    await owner.setFlag(MODULE_ID, key, list);
};
/** (12-19, Astra round 19) uses of one user's store run one at a time, so two requests can't both find the same entry; the entry is
 *  taken out before rolling and put back if the resolution doesn't complete. */
const STORE_CHAIN = new Map();
function storeQueue(owner, key, fn) {
    const id = `${owner?.uuid}:${key}`, run = (STORE_CHAIN.get(id) ?? Promise.resolve()).then(fn);
    STORE_CHAIN.set(id, run.catch(() => {}));
    return run;
}
async function claimEntry(owner, key, index) {
    const list = [...(owner.getFlag(MODULE_ID, key) ?? [])];
    const [taken] = list.splice(index, 1);
    await owner.setFlag(MODULE_ID, key, list);
    return async () => { const now = [...(owner.getFlag(MODULE_ID, key) ?? [])]; now.splice(Math.min(index, now.length), 0, taken); await owner.setFlag(MODULE_ID, key, now); };
}
/** The entry picked on a client, found again on the GM: same index and contents, else the first matching one, else null. */
function storedEntry(list, index, entry) {
    const same = (e) => e && entry && Object.keys(entry).every((k) => String(e[k] ?? "") === String(entry[k] ?? ""));
    if (!entry) return list[index] ? index : -1;
    if (same(list[index])) return index;
    return list.findIndex(same);
}
OPS.cardFlick = async (args) => storeQueue(storeOwner(actorFrom(args.actorUuid)), "deck", () => cardFlickNow(args));
async function cardFlickNow({ actorUuid, targetIds, index, entry, surge, messageId }) {
    const actor = actorFrom(actorUuid), owner = storeOwner(actor), lv = lvOf(owner), deck = owner.getFlag(MODULE_ID, "deck") ?? [];
    const t = toks(targetIds)[0];
    if (!t) return refuse("Target the creature first.");
    if (surge && lv < 9) return refuse("Card Burst comes at 9th level.");
    // (12-19, Astra round 18) the picked object must still be in the deck and within the cap; refusals come before any payment
    index = storedEntry(deck, index, entry);
    const card0 = deck[index];
    if (!card0) return refuse(deck.length ? "That object is no longer in the deck (pick again)." : "Card Storage: nothing stored.");
    if (!bulkFits(card0.bulk, lv)) return refuse(`Card Storage: ${esc(card0.name)} is over your ${M.cardCap(lv)}-Bulk cap.`);
    // (12-19, Astra round 19) no Reflex save: refused before the point or the object is touched
    if (!hasSave(t.actor, "reflex")) return refuse(noSave(shownName(t), "Reflex", surge ? "Card Burst" : "Card Storage"));
    let pay = null;
    if (surge) { pay = await payOrRefuse(actor, 1, messageId, "Card Burst"); if (pay instanceof Refusal) return pay; }
    // take it out before rolling, so a second click can't use it again; put back (and this attempt's payment given back) if no result
    const putBack = await claimEntry(owner, "deck", index);
    const formula = surge ? `(${M.dice.S(lv)}d6)[bludgeoning]` : `(${M.cardDamage(card0.bulk)})[bludgeoning]`;
    let lines;
    try { ({ lines } = await resolve({ actor, tokens: [t], title: surge ? "Card Burst" : "Card Storage", damage: formula, save: "reflex" })); }
    catch (e) {
        if (!(e instanceof SaveIncomplete)) throw e;
        await putBack();
        const back = pay ? await refundAttempt(pay, { label: "Card Burst", from: msgFrom(messageId) }) : 0;
        return refuse(`${e.message} ${esc(card0.name)} is back in the deck.${giveBackText(back)}`);
    }
    return card(actor, `A card bursts open at ${shownName(t)}: ${esc(card0.name)}${surge ? " (Card Burst)" : ""}`, [...lines, "The object lands next to the target."]);
}
OPS.phaseRelease = async (args) => storeQueue(storeOwner(actorFrom(args.actorUuid)), "phase", () => phaseReleaseNow(args));
async function phaseReleaseNow({ actorUuid, targetIds, index, entry }) {
    const actor = actorFrom(actorUuid), owner = storeOwner(actor), lv = lvOf(owner), list = owner.getFlag(MODULE_ID, "phase") ?? [];
    index = storedEntry(list, index, entry);
    const blow = list[index], t = toks(targetIds)[0];
    if (!blow || !t) return refuse("Pick a stored blow and target the creature that touched it.");
    // (12-17 book) a stored Strike adds 6 at 5th, 10 at 13th, 12 at 17th; the surge blow is 5d6+8 … 12d6+18 bludgeoning
    const flat = M.phaseFlat(lv);
    const formula = blow.surge ? `(${M.phaseSurge(lv)})[bludgeoning]` : `(${blow.dice}${flat ? `+${flat}` : ""})[${blow.type || "bludgeoning"}]`;
    if (!hasSave(t.actor, "reflex")) return refuse(noSave(shownName(t), "Reflex", "Phase Store"));
    const putBack = await claimEntry(owner, "phase", index);
    let lines;
    try { ({ lines } = await resolve({ actor, tokens: [t], title: "Phase Store", damage: formula, save: "reflex", outcome: (d) => (d === 0 && lv >= 5 ? { conditions: [["off-guard", 1], ...(lv >= 17 ? [["immobilized", 1]] : [])], timers: [["off-guard", "end-user"], ...(lv >= 17 ? [["immobilized", "start-user"]] : [])], notes: ["thrown off its footing: off-guard until the end of your next turn (comes off by itself)", ...(lv >= 17 ? ["immobilized by the object's shape for 1 round (comes off by itself)"] : [])] } : {}) }));
    } catch (e) { if (e instanceof SaveIncomplete) { await putBack(); return refuse(`${e.message} The blow stays stored.`); } throw e; }
    return card(actor, `A stored blow lands on ${shownName(t)}`, lines.length ? lines : ["The GM resolves it."]);
}
/** (12-19, round-20 button pass) Phase Store's surge: pay 1 Stand Point and store the surge blow (released like any stored blow). */
OPS.phaseStoreSurge = async (args) => storeQueue(storeOwner(actorFrom(args.actorUuid)), "phase", async () => {
    const { actorUuid, where, messageId } = args;
    const actor = actorFrom(actorUuid), owner = storeOwner(actor), lv = lvOf(owner), list = [...(owner.getFlag(MODULE_ID, "phase") ?? [])];
    if (lv < 5) return refuse("Surge Blow comes at 5th level.");
    const max = STORE_MAX.phase(lv);
    if (list.length >= max) return refuse(`Phase Store holds ${max} blow${max > 1 ? "s" : ""}: release one first.`);
    { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    list.push({ where: String(where ?? "an object").slice(0, 80), dice: M.phaseSurge(lv), type: "bludgeoning", surge: true });
    await owner.setFlag(MODULE_ID, "phase", list);
    return card(actor, `${actor.name}'s stand stores a surge blow`, [`In ${esc(list.at(-1).where)}: ${M.phaseSurge(lv)} bludgeoning to the next creature that touches it (basic Reflex).`]);
});
OPS.unfold = async (args) => storeQueue(storeOwner(actorFrom(args.actorUuid)), "seals", () => unfoldNow(args));
async function unfoldNow({ actorUuid, targetIds, index, entry, focused }) {
    const actor = actorFrom(actorUuid), owner = storeOwner(actor), lv = lvOf(owner), list = owner.getFlag(MODULE_ID, "seals") ?? [];
    index = storedEntry(list, index, entry);
    const seal = list[index], tokens = toks(targetIds);
    if (!seal || !tokens.length) return refuse("Pick a sealed paper and target the creature (from 5th, every creature in the 10-ft burst).");
    const type = seal.type || "fire";
    // (12-17 book) 1d6, 2d6 at 9th; from 9th a Focused Unfold on one creature: 4d6, 5d6 at 13th, 6d6 at 17th
    const focus = !!focused && lv >= 9;
    const n = M.unfoldDice(lv, focus);
    const hit = lv >= 5 && !focus ? tokens : tokens.slice(0, 1);
    const noRef = hit.find((x) => !hasSave(x.actor, "reflex"));
    if (noRef) return refuse(noSave(shownName(noRef), "Reflex", "Paper Seal"));
    // (12-19, Astra round 20) until 9th level, once per turn (from either sheet); claimed with the paper, given back with it
    const tk = lv < 9 ? turnKey() : null, prevTurn = owner.getFlag(MODULE_ID, "unfoldTurn") ?? null;
    if (tk && prevTurn === tk) return refuse("Until 9th level, you can Unfold only once per turn. The paper stays sealed.");
    if (tk) await owner.setFlag(MODULE_ID, "unfoldTurn", tk);
    const putBack0 = await claimEntry(owner, "seals", index);
    const putBack = async () => { await putBack0(); if (tk) await owner.setFlag(MODULE_ID, "unfoldTurn", prevTurn); };
    const paper = newHit("Paper Seal");
    let lines, degrees;
    try {
        ({ lines, degrees } = await resolve({
            actor, tokens: hit, title: focus ? "Paper Seal (focused)" : "Paper Seal", hit: paper, damage: `(${n}d6)[${type}]`, save: "reflex", area: lv >= 5 && !focus,
            outcome: (d) => (d === 1 ? { conditions: [["frightened", 1]] } : d === 0 ? { conditions: [["frightened", 2]], notes: [`1d6 persistent ${type}`] } : {}),
        }));
    } catch (e) { if (e instanceof SaveIncomplete) { await putBack(); return refuse(`${e.message} The paper stays sealed.`); } throw e; }
    for (const t of hit) if (degrees.get(t) === 0) await hiddenScope([t], () => applyParts(t, [{ persistent: true, formula: "1d6", type }], 1, { hit: paper }));
    return card(actor, `${actor.name} unfolds a sealed paper: ${esc(seal.name)}`, lines.length ? lines : ["The GM resolves it."]);
}


/* ==================================================================== */
/* Type actions (12-19, round 21): Vessel, Living Vessel, Vessel Guard    */
/* (Bound); Worn Stand (Integrated); Switch Acts (Evolving); Possession   */
/* and Leave Host (Suicidal)                                              */
/* ==================================================================== */
/** Put a token at a point (pixels) at once: Foundry's "displace" movement, no path or animation (a plain x/y update can lag a move). */
async function placeAt(doc, x, y, elevation = undefined) {
    if (!doc) return;
    const z = elevation ?? doc.elevation ?? 0;
    await doc.parent.updateEmbeddedDocuments("Token", [{ _id: doc.id, x, y, elevation: z }], { animate: false, [MODULE_ID]: { follow: true },
        movement: { [doc.id]: { waypoints: [{ x, y, elevation: z, action: "displace" }], showRuler: false, autoRotate: false } } });
}
const OFF_GUARD_UUID = "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg";
const hasFeat = (a, slug) => !!a?.itemTypes?.feat?.some((i) => i.system?.slug === slug);
const typeUser = (actor) => (actor?.type === "character" ? actor : userActor(actor) ?? actor);
const DAY = 86400;
const dayOf = (t = game.time.worldTime) => Math.floor(t / DAY);
/** A free square next to a token (the first of the eight around it that no other token covers), in grid squares. */
/* ---------- (round 35) Placement: one test for every token this module puts on the map ---------- */
/** The playable area in squares (the scene's padding is outside). */
function sceneBounds(scene = canvas.scene) {
    const g = scene.grid.size, r = scene.dimensions?.sceneRect;
    // (round 35) the real edges in squares, unrounded: a 960-px-wide map on a 100-px grid ends 40 px into its last square, which is outside
    return r ? { x: r.x / g, y: r.y / g, w: r.width / g, h: r.height / g } : null;
}
/** Where a token is (or is going): its stored position, not a point of a movement still animating on this client. */
const srcSq = (t) => { const src = t._source ?? t, g = t.parent?.grid.size ?? grid(); return { id: t.id, x: Math.round((src.x ?? t.x) / g), y: Math.round((src.y ?? t.y) / g), w: src.width ?? t.width ?? 1, h: src.height ?? t.height ?? 1 }; };
const srcZ = (t) => t._source?.elevation ?? t.elevation ?? 0;
/** No wall (or level surface) of this kind between two points: "sight" for seeing, "move" for line of effect (a window blocks it). */
function wallClear(type, a, b, elevation = 0) {
    const o = { x: a.x, y: a.y, elevation }, d = { x: b.x, y: b.y, elevation };
    try { if (canvas.scene?.testSurfaceCollision?.(o, d, { type, mode: "any" })) return false; } catch (e) { /* no surfaces on this scene */ }
    const be = globalThis.CONFIG?.Canvas?.polygonBackends?.[type];
    return !be || !be.testCollision(o, d, { type, mode: "any" });
}
const PLACE_TEXT = {
    bounds: "That space is outside the map.",
    adjacent: "Manifest Stand needs an open space adjacent to you (diagonals count).",
    occupied: "That space isn't open.",
    sight: "You can't see that space.",
    effect: "Something solid is in the way (no line of effect to that space).",
    dark: "That space is too dark for you to see.",
};
/** (round 35) Can this token's own senses make out the point (lighting and its darkvision), whatever this client can see? Scene light
 *  per PF2e (dark at a light level of 0.25 or less, darkness regions included), light sources, darkness sources. Never the GM's view,
 *  shared vision or explored fog. */
function sensesReach(ut, point, z) {
    const fx = canvas.effects, a = ut?.actor;
    if (!fx || !a) return true;
    const pt = { x: point.x, y: point.y, elevation: z };
    let lit = false, magical = false;
    try { lit = fx.testInsideLight?.(pt) || (1 - (fx.getDarknessLevel?.(pt) ?? canvas.environment?.darknessLevel ?? 0)) > 0.25; } catch (e) { lit = true; }
    try { magical = !!fx.testInsideDarkness?.(pt); } catch (e) { magical = false; }
    const senses = (a.system?.perception?.senses ?? []).map((x) => x.type ?? x);
    return P.senseSees({ lit, magical, senses, blinded: !!a.hasCondition?.("blinded") });
}
/**
 * (round 35) Why this footprint can't take a token, as text, or null. spot {x,y,w,h} in squares; `ut` the creature it's placed by
 * (adjacency, sight and line of effect are from its token; elevation is its elevation). Occupants are every token on the map, hidden
 * ones too (the text never says who is there); `knownOnly` (a player's own pre-check) skips the ones hidden from them. Sight is tested
 * from the user's token against walls (and a blinded user sees nothing), never from the GM's view, shared sight or explored fog.
 */
export function placementProblem({ scene = canvas.scene, spot, ut = null, mode = null, ignore = [], sight = true, effect = true, knownOnly = false, level = null }) {
    const g = scene.grid.size, z = ut ? srcZ(ut) : spot.z ?? 0, from = ut ? { ...srcSq(ut), z } : null;
    const skip = new Set([...ignore, ut?.id].filter(Boolean));
    const occupants = scene.tokens.filter((t) => !skip.has(t.id) && onMap(t) && !(level && t.level && t.level !== level) && !(knownOnly && t.hidden && !game.user.isGM)).map((t) => ({ ...srcSq(t), z: srcZ(t) }));
    const eye = from ? { x: (from.x + from.w / 2) * g, y: (from.y + from.h / 2) * g } : null, mid = (c) => ({ x: (c.x + 0.5) * g, y: (c.y + 0.5) * g });
    const blind = !!ut?.actor?.hasCondition?.("blinded");
    const code = P.spaceProblem({
        spot: { ...spot, z }, bounds: sceneBounds(scene), occupants, from, mode,
        sees: sight && eye ? (c) => !blind && wallClear("sight", eye, mid(c), z) : null,
        reaches: effect && eye ? (c) => wallClear("move", eye, mid(c), z) : null,
        lit: sight && eye ? (c) => sensesReach(ut, mid(c), z) : null,
    });
    return code ? PLACE_TEXT[code] : null;
}
/** The first open space adjacent to `t` for a w×h token (right, then clockwise), or null: never a blocked or off-map fallback. */
function freeNextTo(t, scene = canvas.scene, { w = 1, h = 1, ignore = [], sight = false } = {}) {
    const g = scene.grid.size;
    const p = P.adjacentSpots(srcSq(t), w, h).find((s) => !placementProblem({ scene, spot: s, ut: t, mode: "adjacent", ignore, sight }));
    return p ? { x: p.x * g, y: p.y * g } : null;
}
/** The nearest open space within `rings` squares of `t` (Leave Host: you come out where there's room). */
function freeNear(t, scene = canvas.scene, { w = 1, h = 1, ignore = [], rings = 6 } = {}) {
    const g = scene.grid.size, me = srcSq(t);
    for (let r = 1; r <= rings; r++) {
        for (let y = me.y - r - h + 1; y <= me.y + me.h + r - 1; y++) for (let x = me.x - r - w + 1; x <= me.x + me.w + r - 1; x++) {
            const s = { x, y, w, h };
            if (M.tokenDistance(me, s) !== r * 5) continue;
            if (!placementProblem({ scene, spot: s, ut: t, ignore, sight: false })) return { x: x * g, y: y * g };
        }
    }
    return null;
}
/** The stand's footprint in squares. */
export function standFootprint(user) {
    const st = standActor(typeUser(user)), pt = st?.prototypeToken;
    return { w: pt?.width ?? 1, h: pt?.height ?? 1 };
}
/** (round 35) Manifest Stand's checks for one footprint: "adjacent" (an open space next to you) or "longArm" (anywhere in range). */
export const OFF_MAP_TEXT = "You're off the map right now (folded away or scattered): your stand can't manifest until you're back.";
export function standSpotProblem(user, spot, mode = "adjacent", { knownOnly = false } = {}) {
    user = typeUser(user);
    const st = standActor(user), ut = tokenOf(user);
    if (!st) return "You have no stand built yet.";
    if (wornMerged(user)) return "Your stand is merged with you (Worn Stand): separate it with Worn Stand instead.";
    if (!ut) return `${user.name} has no token on this scene.`;
    // (round 36) folded into a paper or scattered (Undying Remnant): the user can't act or perceive, so no stand comes out. An ordinary
    // hidden token (the GM's) is still on the map.
    if (!onMap(ut)) return OFF_MAP_TEXT;
    const fp = standFootprint(user), s = { x: spot.x, y: spot.y, w: fp.w, h: fp.h };
    if (mode === "longArm") { const no = longArmCheck(user, s); if (no) return no; }
    const ignore = canvas.scene.tokens.filter((t) => t.actorId === st.id).map((t) => t.id);
    return placementProblem({ spot: s, ut, mode: mode === "adjacent" ? "adjacent" : null, ignore, knownOnly });
}
/** (round 35) Make the stand's token at a picked space after the full check (run where the token is made, just before). Refusal or null. */
export async function placeStand(user, at, mode = "adjacent") {
    user = typeUser(user);
    const st = standActor(user), scene = canvas.scene;
    // (round 35) merged (Worn Stand): it's in your space already; separating is Worn Stand's own action
    if (wornMerged(user)) return "Your stand is merged with you (Worn Stand): separate it with Worn Stand instead.";
    if (!st) return "You have no stand built yet.";
    // (round 35) one placement at a time per scene and stand: two picks in flight never make two stands, and the second is refused
    // (never turned into an unmanifest)
    return withPlacementLock(`${scene.id}:${st.id}`, async () => {
        if (scene.tokens.some((t) => t.actorId === st.id)) return "Your stand is already manifested.";
        const no = standSpotProblem(user, at, mode);
        if (no) return no;
        const g = scene.grid.size, ut = tokenOf(user, scene);
        const td = await st.getTokenDocument({ x: at.x * g, y: at.y * g, elevation: ut ? srcZ(ut) : 0 });
        const made = await scene.createEmbeddedDocuments("Token", [td.toObject()]);
        // another client (a player allowed to make tokens) may have placed one at the same moment: every client keeps the oldest
        const mine = scene.tokens.filter((t) => t.actorId === st.id);
        if (mine.length > 1) {
            const keep = [...mine].sort((a, b) => (a._stats?.createdTime ?? 0) - (b._stats?.createdTime ?? 0) || String(a.id).localeCompare(String(b.id)))[0];
            const drop = (made ?? []).map((d) => d?.id).filter((id) => id && id !== keep.id);
            if (drop.length) { await scene.deleteEmbeddedDocuments("Token", drop); return "Your stand is already manifested."; }
        }
        return null;
    });
}
/** (round 35) Run placements one at a time per key (scene and stand). */
const PLACING = new Map();
function withPlacementLock(key, fn) {
    const prev = PLACING.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    PLACING.set(key, run.catch(() => {}));
    return run;
}
/** The open spaces next to the user the stand could take (what a player can know: hidden tokens left out on their client). */
export function openStandSpots(user, { knownOnly = true } = {}) {
    user = typeUser(user);
    const ut = tokenOf(user); if (!ut) return [];
    const fp = standFootprint(user);
    return P.adjacentSpots(srcSq(ut), fp.w, fp.h).filter((s) => !standSpotProblem(user, s, "adjacent", { knownOnly }));
}

/* ---------- Evolving: the current Act ---------- */
/** The user's Acts: Act One is the Stand Ability not granted by Act Two or Act Three. [{ act, item }] */
export function actsOf(user) {
    if (!hasFeat(user, "evolving-stand")) return [];
    const abil = (user.itemTypes?.feat ?? []).filter((i) => i.system?.traits?.otherTags?.includes("stand-ability"));
    const actOf = (i) => { const by = i.grantedBy?.system?.slug; return by === "act-two" ? 2 : by === "act-three" ? 3 : 1; };
    return abil.map((item) => ({ act: actOf(item), item })).sort((a, b) => a.act - b.act);
}
const ACT_NAME = ["", "Act One", "Act Two", "Act Three"];
export const currentAct = (user) => Number(user?.getFlag?.(MODULE_ID, "act") ?? 1) || 1;
/** Why an evolving stand's card can't be used now (its Act isn't the current one), or null. */
export function actGate(actor, item) {
    const user = typeUser(actor);
    if (!item || !user || !hasFeat(user, "evolving-stand")) return null;
    const acts = actsOf(user);
    if (acts.length < 2) return null;
    const slug = item.system?.slug ?? "";
    const own = acts.find((a) => slug === a.item.system.slug || slug.startsWith(`${a.item.system.slug}-`));
    if (!own) return null;
    const cur = currentAct(user);
    return own.act === cur ? null : `${own.item.name} is ${ACT_NAME[own.act]}; your stand is in ${ACT_NAME[cur]}. Switch Acts first (1 action).`;
}
OPS.switchAct = async ({ actorUuid, act }) => {
    const user = typeUser(actorFrom(actorUuid));
    if (!hasFeat(user, "evolving-stand")) return refuse("Switch Acts: only an evolving stand has Acts.");
    const acts = actsOf(user), want = acts.find((a) => a.act === Number(act));
    if (acts.length < 2) return refuse("Switch Acts: your stand needs at least two Acts (Act Two comes at 7th level).");
    if (!want) return refuse("Switch Acts: your stand hasn't unlocked that Act.");
    const cur = currentAct(user);
    if (want.act === cur) return refuse(`Switch Acts: your stand is already in ${ACT_NAME[cur]}.`);
    await user.setFlag(MODULE_ID, "act", want.act);
    return card(user, `${user.name}'s stand switches to ${ACT_NAME[want.act]}`, [`Now: ${esc(want.item.name)}. Only this Act's Stand Ability works until you switch again.`, `Was: ${ACT_NAME[cur]} (${esc(acts.find((a) => a.act === cur)?.item.name ?? "")}).`]);
};

/* ---------- Integrated: Worn Stand ---------- */
/** (round 22) merged: the integrated stand acts from its user's space (Worn Stand) */
export const wornMerged = (user) => !!user?.itemTypes?.effect?.some((e) => e.name === "Effect: Worn Stand") && hasFeat(user, "integrated-stand");
/** Where the stand acts from: its own token, or its user's token while merged. */
export const standSource = (user) => { const u = typeUser(user), st = standActor(u); return wornMerged(u) ? tokenOf(u) : st ? tokenOf(st) : null; };
/** The stand's prepared Strike (runes, Power, item bonuses): what a merged unarmed Strike uses. */
export const standPreparedStrike = (user) => standActor(typeUser(user))?.system?.actions?.find((a) => a.type === "strike") ?? null;
OPS.wornToggle = async ({ actorUuid }) => {
    const user = typeUser(actorFrom(actorUuid)), stand = standActor(user), scene = canvas.scene;
    if (!hasFeat(user, "integrated-stand")) return refuse("Worn Stand: only an integrated stand merges with its user.");
    if (!stand) return refuse("Worn Stand: you have no stand built yet.");
    const worn = user.itemTypes.effect.find((e) => e.name === "Effect: Worn Stand");
    const ut = tokenOf(user, scene);
    if (worn) {
        // (round 35) "separate it into an adjacent space": the stand comes out first, and the merge ends only once it has a token. With no
        // open space next to you it stays merged (never merged and separate at once, never neither).
        // (round 36) the merge ends only once the stand's token actually exists on this scene: no user token, a refused or cancelled
        // creation (an empty result) or no space keeps it merged, to try again
        if (!ut) return refuse("Worn Stand: you have no token on this scene to separate from; the stand stays merged.");
        if (!onMap(ut)) return refuse(`Worn Stand: ${OFF_MAP_TEXT} It stays merged.`);
        const has = () => scene.tokens.some((t) => t.actorId === stand.id || t.actor?.id === stand.id);
        if (!has()) {
            const fp = standFootprint(user), p = freeNextTo(ut, scene, { w: fp.w, h: fp.h, ignore: [] });
            if (!p) return refuse("Worn Stand: there's no open space next to you to separate into; the stand stays merged.");
            await withPlacementLock(`${scene.id}:${stand.id}`, async () => {
                if (has()) return;
                try { await scene.createEmbeddedDocuments("Token", [(await stand.getTokenDocument({ x: p.x, y: p.y, elevation: srcZ(ut) })).toObject()]); } catch (e) { console.error(MODULE_ID, e); }
            });
            if (!has()) return refuse("Worn Stand: the stand's token wasn't made; it stays merged. Try again.");
        }
        await worn.delete();
        return card(user, `${user.name}'s stand separates into an adjacent space (Worn Stand)`, ["It acts from its own space again; the merged bonuses end."]);
    }
    await putEffect(user, "Effect: Worn Stand", { flags: { origin: user.uuid } });
    const st = scene ? scene.tokens.filter((t) => t.actor?.id === stand.id).map((t) => t.id) : [];
    if (st.length) await scene.deleteEmbeddedDocuments("Token", st);
    const lv = lvOf(user);
    const ps = standPreparedStrike(user);
    return card(user, `${user.name} merges with the stand (Worn Stand)`, [`It shares your space: your unarmed Strikes use its attack modifier and damage${ps ? ` (${esc(ps.label)} ${ps.totalModifier >= 0 ? "+" : ""}${ps.totalModifier}; use the Worn Stand card's "Unarmed Strike (merged)" buttons)` : ""}, and Act Together happens from your space.`, `Ghostly resistance ${lv >= 17 ? Math.floor(lv * 3 / 4) : Math.max(1, Math.floor(lv / 2))} (not force, spirit, ghost touch or area)${lv >= 7 ? "; +1 status to Athletics (Second Skin)" : ""}.`]);
};

/** Roll the merged unarmed Strike with the stand's prepared Strike, after checking the merge is still on. */
async function mergedStrike(actor, fn) {
    const u = typeUser(actor);
    if (!wornMerged(u)) return ui.notifications.warn("Worn Stand: your stand isn't merged with you any more.");
    const ps = standPreparedStrike(u);
    if (!ps) return ui.notifications.warn("Worn Stand: your stand has no Strike yet (build it).");
    return fn(ps);
}

/* ---------- Bound: Vessel, Living Vessel, Vessel Guard ---------- */
export const vesselOf = (user) => user?.getFlag?.(MODULE_ID, "vessel") ?? null;
OPS.vesselBind = async ({ actorUuid, name, itemId = null, tokenId = null, move = false }) => {
    const user = typeUser(actorFrom(actorUuid)), lv = lvOf(user);
    if (!hasFeat(user, "bound-stand")) return refuse("Vessel: only a bound stand lives in an object.");
    if (move && lv < 13) return refuse("Living Vessel comes at 13th level.");
    const item = itemId ? user.items.get(itemId) : null, vt = tokenId ? canvas.scene?.tokens.get(tokenId) : null;
    if (vt && !move) return refuse("Vessel: binding the stand to a vehicle is Living Vessel (13th level).");
    if (vt && vt.actor?.type !== "vehicle") return refuse(`Living Vessel: ${shownName(vt)} isn't a vehicle.`);
    const label = String(vt?.name ?? item?.name ?? name ?? "").trim().slice(0, 80);
    if (!label) return refuse("Vessel: name the object (or pick an item you hold).");
    const was = vesselOf(user), gone = was?.itemId && !user.items.get(was.itemId);
    if (!move && was && was.day === dayOf() && !gone) return refuse(`Vessel: your stand is already bound to ${esc(was.name)} today.${lv >= 13 ? " Living Vessel (1 action) moves it." : ""}`);
    await user.setFlag(MODULE_ID, "vessel", { name: label, itemId: item?.id ?? null, tokenId: vt?.id ?? null, day: dayOf() });
    const lines = [`Bound to ${esc(label)}${vt ? " (a vehicle)" : ""}${item?.type === "weapon" ? ": Strikes with it can use the stand's attack modifier and damage" : ""}.`, `Hardness ${lv}. While the stand is manifested, it can't be disarmed or taken from you against your will.`];
    if (was && was.name !== label) lines.push(`Left: ${esc(was.name)}.`);
    return card(user, move ? `Living Vessel: ${user.name}'s stand moves into ${label}` : `${user.name} binds the stand to ${label} (Vessel)`, lines);
};
OPS.vesselGuard = async (args) => storeQueue(typeUser(actorFrom(args.actorUuid)), "vesselGuard", () => vesselGuardNow(args));
async function vesselGuardNow({ actorUuid }) {
    const user = typeUser(actorFrom(actorUuid)), lv = lvOf(user), v = vesselOf(user);
    if (!hasFeat(user, "bound-stand")) return refuse("Vessel Guard: only a bound stand's vessel can take the blow.");
    if (!v) return refuse("Vessel Guard: bind the vessel first (the Vessel card).");
    const held = v.itemId ? user.items.get(v.itemId) : null;
    if (v.tokenId || (v.itemId && !held?.isHeld)) return refuse(`Vessel Guard: you must be holding ${esc(v.name)}.`);
    const hit = user.getFlag(MODULE_ID, "lastHit");
    const rk = roundKey();
    const fresh = hit && !hit.guarded && (hit.round ? hit.round === rk : !rk && Date.now() - hit.at < 120000);
    if (!fresh) return refuse("Vessel Guard: no hit to answer (its trigger is a Strike hitting you).");
    if (rk && user.getFlag(MODULE_ID, "vesselGuardRound") === rk) return refuse("Vessel Guard: once per round.");
    // (round 22) the trigger is a Strike, while you hold the vessel: known from the damage's source and the held item; the GM
    // answers what isn't known (damage typed in by hand, a named object). A refusal leaves the reaction unused.
    if (hit.strike === false) return refuse(`Vessel Guard: that damage${hit.source ? ` (${esc(hit.source)})` : ""} wasn't a Strike (its trigger is a Strike hitting you).`);
    const ask = [hit.strike == null ? `Was the last ${hit.loss} damage to ${esc(user.name)} from a Strike?` : null, !v.itemId ? `Is ${esc(user.name)} holding ${esc(v.name)}?` : null].filter(Boolean);
    if (ask.length) {
        const ok = await foundry.applications?.api?.DialogV2?.confirm?.({ window: { title: "Vessel Guard" }, content: `<p>${ask.join("</p><p>")}</p><p>Yes to all: the vessel takes the blow.</p>`, rejectClose: false });
        if (!ok) return refuse("Vessel Guard: the GM ruled the trigger isn't met (a Strike hitting you while you hold the vessel). The reaction is still unused.");
    }
    // the reduced damage is the last of the hit: it comes off the Hit Points it took first, then the temporary Hit Points
    const hp = user.system.attributes.hp, back = Math.min(lv, hit.loss);
    const hpPart = Math.min(back, hit.loss - (hit.tempLoss ?? 0)), tempPart = back - hpPart;
    if (rk) await user.setFlag(MODULE_ID, "vesselGuardRound", rk);
    await user.setFlag(MODULE_ID, "lastHit", { ...hit, guarded: true });
    await user.update({ "system.attributes.hp.value": hp.value + hpPart, "system.attributes.hp.temp": (hp.temp ?? 0) + tempPart }, quietOpts());
    return card(user, `Vessel Guard: ${esc(v.name)} takes the blow (reaction)`, [`The hit's damage is reduced by the vessel's Hardness ${lv}: ${back} back${tempPart ? ` (${tempPart} of it temporary Hit Points)` : ""}; the hit dealt ${hit.loss}.`]);
}

/* ---------- Suicidal: Possession and Leave Host ---------- */
/** This possession is over even though one of its marks couldn't be deleted. */
const bondEnded = (rider, mark) => (rider?.getFlag?.(MODULE_ID, "endedBonds") ?? []).includes(mark?.id);
/** Who a host really carries: its rider, on the map and still marked as inside this host. */
const riderIn = (host) => {
    const rider = actorFrom(hostEffect(host)?.getFlag(MODULE_ID, "rider") ?? "");
    const mark = rider ? riderEffect(rider) : null;
    return mark && !scatteredActor(rider) && !bondEnded(rider, mark) && mark.getFlag(MODULE_ID, "hostActor") === host.uuid ? rider : null;
};
const riderEffect = (actor) => actor?.itemTypes?.effect?.find((e) => e.name === "Effect: Possessing") ?? null;
const hostEffect = (actor) => actor?.itemTypes?.effect?.find((e) => e.name === "Effect: Possessed") ?? null;
async function makeEffect(actor, name, flags, description, rules = []) {
    const [e] = await actor.createEmbeddedDocuments("Item", [{ type: "effect", name, img: "icons/magic/unholy/silhouette-evil-horned-giant.webp", system: { description: { value: description }, duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, start: { value: game.time.worldTime }, rules, tokenIcon: { show: true } }, flags: { [MODULE_ID]: flags } }]);
    return e;
}
OPS.possess = async ({ actorUuid, targetIds, willing = false, objectName = "", from = null }) => {
    // (a mirror card on a prepared stand actor still means the suicidal stand itself)
    const me = typeUser(actorFrom(actorUuid)), lv = lvOf(me), scene = canvas.scene;
    if (!hasFeat(me, "suicidal-stand")) return refuse("Possession: only a suicidal stand possesses.");
    if (lv < 7) return refuse("Possession comes at 7th level.");
    if (riderEffect(me)) return refuse("Possession: you're already inside a host (Leave Host first).");
    const mt = tokenOf(me, scene);
    const t = toks(targetIds)[0];
    if (!t && objectName) {
        await makeEffect(me, "Effect: Possessing", { object: String(objectName).slice(0, 80) }, `<p>Inside ${esc(objectName)}.</p>`);
        return card(me, `${me.name} slips into ${String(objectName).slice(0, 80)} (Possession)`, ["You're inside the held object. Leave Host takes 1 action."]);
    }
    if (!t?.actor || !mt) return refuse("Possession: target the adjacent creature (or name a held object).");
    // (round 22) adjacent in 3D: next to you on the grid and within 5 feet of your elevation
    // (round 24) checked again after the GM's willingness question: either token may have moved, or the host may have been taken
    // (round 25) both tokens are looked up again: the rider's may be gone too
    const present = (x) => !!x && (scene.tokens?.get ? !!scene.tokens.get(x.id) : !!(scene.tokens ?? []).includes?.(x));
    const reach = () => {
        if (!present(t)) return `Possession: ${shownName(t)} is gone.`;
        if (!present(mt)) return "Possession: your token isn't on the scene any more.";
        if (riderEffect(me)) return "Possession: you're already inside a host (Leave Host first).";
        const dz = Math.abs((mt.elevation ?? 0) - (t.elevation ?? 0));
        if (M.tokenDistance(sq(mt), sq(t)) > 5 || dz > 5) return `Possession: ${shownName(t)} isn't adjacent${dz > 5 ? ` (${dz} feet ${(t.elevation ?? 0) > (mt.elevation ?? 0) ? "above" : "below"} you)` : ""}.`;
        if (hostEffect(t.actor)) return `Possession: ${shownName(t)} already carries a stand.`;
        return null;
    };
    { const r = reach(); if (r) return refuse(r); }
    const imm = t.actor.getFlag(MODULE_ID, "possessionImmune");
    if (imm && imm.until > game.time.worldTime && imm.by === me.uuid) return refuse(`Possession: ${shownName(t)} resisted you today and is immune for 1 day.`);
    const unconscious = t.actor.itemTypes?.condition?.some((c) => c.slug === "unconscious");
    // (round 22) willingness isn't a faction: an ally on your side is taken at its word; anyone else's willingness is the GM's call
    // (round 23) "on your side" means the same PF2e alliance (party / opposition), both known: matching dispositions prove nothing
    // (round 24) only a set alliance (or a player-owned actor) counts: PF2e reads an unset alliance on an unowned actor as "opposition",
    // so two GM-run actors with nothing set would look allied
    // (round 37) the one shared side (side()): an explicit neutral (null) host is never "on your side", even player-owned; a stand without
    // its own alliance takes its user's. Only a known, matching alliance skips the GM's question.
    const ally = !!side(me) && side(me) === side(t.actor), byGM = !from || !!game.users?.get?.(from)?.isGM;
    let isWilling = false;
    if (willing && !unconscious) isWilling = ally || byGM || !!(await foundry.applications?.api?.DialogV2?.confirm?.({ window: { title: "Possession" }, content: `<p>${esc(me.name)} says ${esc(t.name)} is willing to be possessed. Is it willing (no save)? No: it rolls Will.</p>`, rejectClose: false }));
    const noSaveNeeded = unconscious || isWilling;
    // (round 24) the question took time: nothing is rolled or applied unless the host is still there and adjacent (try again)
    { const r = reach(); if (r) return refuse(`${r} Nothing happened: try again.`); }
    const lines = [];
    if (!noSaveNeeded) {
        if (!hasSave(t.actor, "will")) return refuse(noSave(shownName(t), "Will", "Possession"));
        const d = await rollSave(t.actor, "will", standDC(me), { label: "Possession", traits: ["incapacitation"], origin: me, quiet: !!t.hidden });
        if (d === null) return refuse(noSave(shownName(t), "Will", "Possession"));
        if (d >= 2) {
            await t.actor.setFlag(MODULE_ID, "possessionImmune", { by: me.uuid, until: game.time.worldTime + DAY });
            return card(me, `Possession: ${shownName(t)} resists`, [`${esc(shownName(t))}: ${DEGREE[d]}. It's immune to your Possession for 1 day.`], { gmOnly: !!t.hidden });
        }
        lines.push(`${esc(shownName(t))}: ${DEGREE[d]} (unwilling: it tries again at the end of each of its turns).`);
    } else lines.push(unconscious ? "It's unconscious: no save." : "It's willing: no save.");
    const unwilling = !noSaveNeeded;
    await makeEffect(me, "Effect: Possessing", { host: t.uuid, hostActor: t.actor.uuid, unwilling }, `<p>Inside ${esc(t.name)}: you share its space and move with it. Area effects that hit it also hit you.</p>`);
    await makeEffect(t.actor, "Effect: Possessed", { rider: me.uuid, riderToken: mt.uuid, unwilling, since: game.time.worldTime, drained: 0 }, `<p>Carries ${esc(me.name)}. Damage it takes is split: half to it, half to the stand.</p>`);
    await placeAt(mt, t.x, t.y, t.elevation ?? 0);
    lines.push("You share its space and move with it, and can Strike through its body with your numbers or its weapon's damage die.", "Damage it takes is split: it takes half and you take the other half. Area effects that hit it also hit you.", "Price: each hour a living host carries you, it's drained 1 more (ends 1 day after you leave). Leave Host takes 1 action.");
    return card(me, `${me.name} possesses ${shownName(t)} (Possession)`, lines, { gmOnly: !!t.hidden });
};
async function eject(me, { stun = false, why = "", out = {}, place = true } = {}) {
    const e = riderEffect(me), scene = canvas.scene;
    if (!e) return null;
    const host = e.getFlag(MODULE_ID, "host") ? fromUuidSync(e.getFlag(MODULE_ID, "host")) : null;
    // its token may be gone while the actor stays
    const hostActor = host?.actor ?? actorFrom(e.getFlag(MODULE_ID, "hostActor") ?? "");
    const he = hostEffect(hostActor);
    if (he && he.getFlag(MODULE_ID, "rider") === me.uuid) {
        // (round 22) Price: the drained this possession gave ends 1 day after the rider leaves (only this source's share)
        // (round 23) the share belongs to this drained condition: if it's removed, the share is retired with it
        // (round 24) the shares were recorded when each hour's drained was applied (condition id + the actual increase);
        // a condition cleared while inside took its share with it, so a replacement is never scheduled
        const due = [];
        for (const x of he.getFlag(MODULE_ID, "shares") ?? []) {
            const cond = hostActor.itemTypes?.condition?.find((c) => c.slug === "drained" && c.id === x.condId);
            // a retry never counts a share twice
            if ((hostActor.getFlag(MODULE_ID, "possessionDrain") ?? []).some((y) => y.bond === e.id && y.condId === x.condId)) continue;
            if (cond && x.amount > 0) due.push({ bond: e.id, amount: Math.min(x.amount, cond.value ?? x.amount), until: game.time.worldTime + DAY, by: me.uuid, condId: cond.id });
        }
        if (due.length) {
            const saved = () => hostActor.getFlag(MODULE_ID, "possessionDrain") ?? [];
            try { await hostActor.setFlag(MODULE_ID, "possessionDrain", [...saved(), ...due]); } catch (x) { console.error(MODULE_ID, "Possession", x); }
            const lost = due.filter((d) => !saved().some((y) => y.bond === d.bond && y.condId === d.condId)).reduce((n, d) => n + d.amount, 0);
            if (lost) await card(me, "Possession's Price: by hand (GM only)", [`Take ${lost} drained off ${esc(hostActor.name)} in 1 day.`], { gmOnly: true });
        }
    }
    // each mark on its own, and read back: one that stays never keeps the other, or the possession, going
    const gone = async (mark, still) => { try { await mark.delete(); } catch (x) { console.error(MODULE_ID, "Possession", x); } return !still(); };
    const mine = !!he && he.getFlag(MODULE_ID, "rider") === me.uuid, was = bondEnded(me, e);
    const left = [];
    if (mine && !(await gone(he, () => hostEffect(hostActor)?.getFlag(MODULE_ID, "rider") === me.uuid))) left.push(["Effect: Possessed", hostActor]);
    const bonds = me.getFlag(MODULE_ID, "endedBonds") ?? [];
    if (left.length && !bonds.includes(e.id)) await me.setFlag(MODULE_ID, "endedBonds", [...bonds, e.id]);
    if (!(await gone(e, () => !!riderEffect(me)))) {
        left.push(["Effect: Possessing", me]);
        if (!(me.getFlag(MODULE_ID, "endedBonds") ?? []).includes(e.id)) await me.setFlag(MODULE_ID, "endedBonds", [...bonds, e.id]);
    }
    if (left.length) await card(me, `${me.name} left its host, but an effect is stuck (GM only)`, left.map(([n, a]) => `Delete "${n}" from ${esc(a.name)} by hand. It no longer does anything.`), { gmOnly: true });
    if (was) place = false;   // it left before: only the leftover mark was cleared
    const mt = tokenOf(me, scene);
    // (round 35) out next to the host, or the nearest open space: never stacked on someone or off the map
    if (place && mt && host) {
        const fp = { w: mt.width ?? 1, h: mt.height ?? 1 }, next = freeNextTo(host, scene, { ...fp, ignore: [mt.id] }), p = next ?? freeNear(host, scene, { ...fp, ignore: [mt.id] });
        // (round 35) the card says where it actually went
        if (p) {
            await placeAt(mt, p.x, p.y, srcZ(host));
            const g = scene.grid.size, ft = M.tokenDistance(srcSq(host), { x: Math.round(p.x / g), y: Math.round(p.y / g), ...fp });
            out.where = next ? "Into an adjacent space." : `No adjacent space was open: out into the nearest open space, ${ft} feet from the host.`;
        } else {
            out.where = "No open space nearby: the GM moves the token by hand.";
            await card(me, `${me.name} leaves its host: no open space nearby (GM only)`, ["Move the token by hand."], { gmOnly: true });
        }
    }
    if (stun) await addCondition(me, "stunned", 1);
    return host;
}
OPS.leaveHost = async ({ actorUuid }) => {
    const me = typeUser(actorFrom(actorUuid));
    if (!riderEffect(me)) return refuse("Leave Host: you aren't inside a host.");
    const obj = riderEffect(me).getFlag(MODULE_ID, "object");
    const out = {};
    const host = await eject(me, { out });
    return card(me, `${me.name} leaves ${obj ? obj : host ? shownName(host, "its host") : "its host"} (Leave Host)`, [out.where ?? "Move the token by hand."]);
};
/** GM hooks: the rider moves with its host; a host's damage is split; an unwilling host saves at the end of its turns; the hourly Price. */
Hooks.on("updateToken", (doc, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.follow || !("x" in changes || "y" in changes || "elevation" in changes)) return;
    const he = hostEffect(doc.actor);
    if (!he || !riderIn(doc.actor)) return;
    const rt = fromUuidSync(he.getFlag(MODULE_ID, "riderToken") ?? "");
    // (round 22) the rider follows its host's elevation too (a vertical-only move included)
    if (rt && rt.parent?.id === doc.parent?.id) placeAt(rt, changes.x ?? doc.x, changes.y ?? doc.y, changes.elevation ?? doc.elevation ?? 0).catch((e) => console.error(MODULE_ID, e));
});
async function splitHostDamage(host, loss, tempLoss = 0) {
    const rider = riderIn(host);
    if (!rider) return;
    const hostTakes = Math.floor(loss / 2), riderTakes = loss - hostTakes;
    // the rider's half goes back to the pools the hit took from (Hit Points first, then temporary Hit Points)
    const hp = host.system.attributes.hp, hpBack = Math.min(riderTakes, loss - tempLoss), tempBack = riderTakes - hpBack;
    await host.update({ "system.attributes.hp.value": hp.value + hpBack, "system.attributes.hp.temp": (hp.temp ?? 0) + tempBack }, quietOpts());
    const rh = rider.system.attributes.hp, fromTemp = Math.min(rh.temp ?? 0, riderTakes);
    await rider.update({ "system.attributes.hp.temp": (rh.temp ?? 0) - fromTemp, "system.attributes.hp.value": Math.max(0, rh.value - (riderTakes - fromTemp)) });
    const t = tokenOf(host);
    await card(rider, `Possession: the hit is split${t?.hidden ? " (hidden host, GM only)" : ""}`, [`${esc(t ? (t.hidden ? t.name : shownName(t)) : host.name)} takes ${hostTakes}; ${esc(rider.name)} takes ${riderTakes} (of ${loss}).`], { gmOnly: !!t?.hidden });
}
export async function possessionTurnEnd(pt) {
    const he = hostEffect(pt.actor);
    if (!he?.getFlag(MODULE_ID, "unwilling")) return;
    const me = riderIn(pt.actor);
    if (!me) return;
    const d = await rollSave(pt.actor, "will", standDC(me), { label: "Possession", traits: ["incapacitation"], origin: me, quiet: !!pt.hidden });
    if (d === null) return card(me, "Possession: the host's save gave no result", ["The GM rolls it by hand."], { gmOnly: true });
    if (d >= 2) {
        await pt.actor.setFlag(MODULE_ID, "possessionImmune", { by: me.uuid, until: game.time.worldTime + DAY });
        const out = {};
        await eject(me, { stun: true, out });
        return card(me, `Possession: ${shownName(pt, "the host")} throws ${me.name} out`, [`${DEGREE[d]}: ${esc(me.name)} is thrown out, stunned 1. ${out.where ?? ""} The host is immune for 1 day.`]);
    }
    return card(me, `Possession: ${shownName(pt, "the host")} fails to throw ${me.name} out`, [`${DEGREE[d]}.`], { gmOnly: !!pt.hidden });
}
/** (round 22) Possession's drained ends 1 day after the rider left: take off this source's share, keep any other drained. */
export async function possessionDrainRecover(actor, now = game.time.worldTime) {
    const list = actor?.getFlag?.(MODULE_ID, "possessionDrain") ?? [];
    const due = list.filter((x) => x.until <= now);
    if (!due.length) return 0;
    await actor.setFlag(MODULE_ID, "possessionDrain", list.filter((x) => x.until > now));
    // (round 23) only the drained condition the share went onto, and never more than it still has; a replacement is never touched
    let taken = 0;
    for (const x of due) {
        const cur = actor.itemTypes?.condition?.find((c) => c.slug === "drained" && c.id === x.condId);
        if (!cur) continue;
        const share = Math.min(Number(x.amount) || 0, cur.value ?? 1), next = (cur.value ?? 1) - share;
        if (next > 0) await cur.update({ "system.value.value": next }); else await cur.delete();
        taken += share;
    }
    return taken;
}
/* (round 23) a drained condition that's removed takes Possession's share with it (a later drained is a new condition) */
Hooks.on("deleteItem", (item) => {
    if (!isGM() || item.type !== "condition" || item.slug !== "drained" || !item.actor) return;
    const list = item.actor.getFlag(MODULE_ID, "possessionDrain") ?? [];
    if (list.some((x) => x.condId === item.id)) item.actor.setFlag(MODULE_ID, "possessionDrain", list.filter((x) => x.condId !== item.id)).catch((e) => console.error(MODULE_ID, e));
    // (round 24) and the active share of a possession still going on (its elapsed hours stay: past hours aren't applied again)
    const he = hostEffect(item.actor), sh = he?.getFlag(MODULE_ID, "shares") ?? [];
    if (sh.some((x) => x.condId === item.id)) he.setFlag(MODULE_ID, "shares", sh.filter((x) => x.condId !== item.id)).catch((e) => console.error(MODULE_ID, e));
});
Hooks.on("updateWorldTime", (now) => {
    if (!isGM()) return;
    const seen = new Set();
    for (const a of [...(game.actors ?? []), ...(canvas.scene?.tokens ?? []).map((t) => t.actor)]) {
        if (!a || seen.has(a.uuid) || !(a.getFlag?.(MODULE_ID, "possessionDrain") ?? []).length) continue;
        seen.add(a.uuid);
        possessionDrainRecover(a, now).then((n) => n && card(a, `Possession's Price ends for ${a.name}`, [`1 day after the stand left: drained ${n} lower (any other drained stays).`], { gmOnly: true })).catch((e) => console.error(MODULE_ID, e));
    }
    for (const t of canvas.scene?.tokens ?? []) {
        const he = hostEffect(t.actor);
        if (!he || !riderIn(t.actor)) continue;
        const living = !t.actor.traits?.has?.("undead") && !t.actor.traits?.has?.("construct") && t.actor.type !== "vehicle";
        const hours = Math.floor((now - (he.getFlag(MODULE_ID, "since") ?? now)) / 3600), done = he.getFlag(MODULE_ID, "drained") ?? 0;
        if (!living || hours <= done) continue;
        (async () => {
            // "drained" counts the hours already charged; "shares" records which condition got how much (the actual increase)
            await he.setFlag(MODULE_ID, "drained", hours);
            const before = t.actor.itemTypes.condition.find((c) => c.slug === "drained"), b = before?.value ?? 0;
            await raiseCondition(t.actor, "drained", hours - done);
            const after = t.actor.itemTypes.condition.find((c) => c.slug === "drained"), add = (after?.value ?? 0) - (after?.id === before?.id ? b : 0);
            if (after && add > 0) {
                const sh = [...(he.getFlag(MODULE_ID, "shares") ?? [])], x = sh.find((y) => y.condId === after.id);
                if (x) x.amount += add; else sh.push({ condId: after.id, amount: add });
                await he.setFlag(MODULE_ID, "shares", sh);
            }
            await card(actorFrom(he.getFlag(MODULE_ID, "rider")), `Possession's Price: ${shownName(t, "the host")} is drained`, [`${hours} hour${hours > 1 ? "s" : ""} carried: drained ${hours - done} more.`], { gmOnly: !!t.hidden }); })().catch((e) => console.error(MODULE_ID, e));
    }
});

/* Free uses and quickened (Time Skip, Accelerate, Rage Field's 17th-level free surge). */
OPS.freeUse = async ({ actorUuid, key, label, messageId }) => {
    // (round 32) from either sheet: the user's per-combat count and points (the parent card and its action cards share them)
    const actor = linkUser(actorFrom(actorUuid)) ?? actorFrom(actorUuid);
    const r = await useFree(actor, key, { surge: key !== "accelerate-quicken", messageId });
    if (!r.ok) return refuse(`${label}: ${r.text}.`);
    const lines = [r.text];
    // (round 32) the card that took the free use stays free: a later Spend on it takes nothing
    // (round 33) only on the action's own card: a receipt on a card with other paid actions would waive them too
    if (r.ok && !r.pay && messageId && game.combat?.started && COMBAT_FREE_CARDS[game.messages.get(messageId)?.item?.system?.slug] === key) await keepFreeReceipt(firstUseOwner(actor) ?? actor, messageId, actor);
    if (key === "accelerate-quicken") {
        const stand = standBody(actor);
        if (stand) await putEffect(stand, "Effect: Accelerated", { flags: { origin: actor.uuid } });
        lines.push(`${stand?.name ?? "Your stand"} is quickened for 1 minute (the extra action only to Stride, Step or Strike${lvOf(actor) >= 13 ? "; from 13th, any action" : ""}).`);
    }
    return card(actor, `${actor.name}: ${label}`, lines);
};
/** (round 34) Time Skip's Skip from the parent or its own card: one use per combat shared by both sheets, 1 Stand Point; from 9th the
 *  creature whose attack or effect you skipped (the one targeted) is off-guard to your stand's Strikes until the end of your next turn. */
OPS.skip = async ({ actorUuid, targetIds = [], messageId }) => {
    const actor = linkUser(actorFrom(actorUuid)) ?? actorFrom(actorUuid), lv = lvOf(actor);
    const T = toks(targetIds);
    if (lv >= 9 && T.length > 1) return refuse("Skip: target only the creature whose attack or effect you skipped (or none).");
    // (round 36) once per combat, and its off-guard runs to the end of your next turn: it needs a running encounter (checked before paying)
    // (Cole 12-19) outside combat it's free and isn't counted; the off-guard (to the end of your next turn) needs turns, so only in combat
    const r = await useFree(actor, "time-skip", { surge: true, messageId });
    if (!r.ok) return refuse(`Time Skip: ${r.text}.`);
    const lines = [r.text, `${actor.name} or the stand Strides up to ${lv >= 13 ? "its Speed (and can carry one adjacent ally)" : "half its Speed"}; the attack or effect resolves against the old space and misses. Until your next turn you can't attack or take reactions.`];
    const t = lv >= 9 && game.combat?.started ? T[0] : null;
    if (lv >= 9 && !game.combat?.started) lines.push("Outside combat there are no turns: no off-guard is applied.");
    else if (t?.actor) {
        // (round 35) off-guard to the stand's Strikes only: an effect on the stand that makes that creature off-guard against its Strikes
        // (PF2e's EphemeralEffect, matched by the creature's signature). No condition on the creature, so everyone else's attacks and any
        // off-guard it has from elsewhere are untouched; the effect (only it) ends after your next turn.
        const stand = standBody(actor), skipId = foundry.utils.randomID();
        const sig = t.actor.signature ?? t.actor.uuid;
        if (stand) {
            await stand.createEmbeddedDocuments("Item", [{ type: "effect", name: `Effect: Skipped (${t.actor.name})`, img: "icons/svg/clockwork.svg",
                system: { slug: "stand-skipped", rules: [{ key: "EphemeralEffect", affects: "target", selectors: ["strike-attack-roll"], predicate: [`target:signature:${sig}`, ...(isOneBody(stand) ? ONLY_STAND : [])], uuid: OFF_GUARD_UUID }],
                    duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, description: { value: `<p>${esc(t.actor.name)} is off-guard to this stand's Strikes until the end of its user's next turn (Time Skip).</p>` } },
                flags: { [MODULE_ID]: { origin: actor.uuid, skipId, skipTarget: t.actor.uuid } } }]);
            await addTimer(t, null, 1, "end-user", actor, { effectOn: stand.uuid, skipId });
        }
        lines.push(`${shownName(t)} is off-guard to your stand's Strikes until the end of your next turn (comes off by itself).`);
    } else if (lv >= 9) lines.push("No creature targeted: put off-guard on the creature you skipped by hand (to your stand's Strikes, until the end of your next turn).");
    return card(actor, `${actor.name}: Skip`, lines, t?.hidden ? { gmOnly: true } : {});
};
OPS.accelerateSurge = async ({ actorUuid, size, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    const stand = standActor(actor);
    for (const a of [actor, stand].filter(Boolean)) await putEffect(a, "Effect: Accelerated", { flags: { origin: actor.uuid } });
    const src = sourceToken(actor) ?? tokenOf(actor);
    const radius = lv >= 9 && Number(size) === 20 ? 20 : 10;  // (12-17 book) choose 10 or 20 ft from 9th
    const others = canvas.scene.tokens.filter((t) => onMap(t) && !isUserSide(t, actor) && src && M.inEmanation(sq(src), sq(t), radius));
    const { lines } = await resolve({ actor, tokens: others, title: "Accelerate", save: "will", basic: false, outcome: (d) => (d <= 1 ? { notes: [`–10-ft Speed for 1 round${lv >= 9 ? ", off-guard to you" : ""}`] } : {}) });
    for (const t of others) { const l = lines.find((x) => x.startsWith(esc(t.name))); if (/failure/.test(l ?? "")) await putEffect(t.actor, "Effect: Accelerated World", { flags: { origin: actor.uuid }, data: { system: { duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false } } } }); }
    return card(actor, `${actor.name} and the stand are quickened (surge)`, [`Everyone else in the ${radius}-ft emanation:`, ...lines]);
};

/* ---------- Ice Armor (0.5.3): freeze the air, absolute cold ---------- */

/** Who wears the ice: you with an integrated stand, else the stand (its token if it's on the scene). */
function iceWearer(user) {
    const integrated = user.rollOptions?.all?.["stand-type:integrated"] || !standActor(user);
    return integrated ? tokenOf(user) : tokenOf(standActor(user));
}
OPS.freezeAir = async ({ actorUuid, messageId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), f = M.freezeAir(lv);
    if (!f) return;
    const w = iceWearer(actor);
    if (!w) return refuse("The ice's wearer (you or your stand) needs a token on the scene.");
    { const p = await payOrRefuse(actor, 1, messageId); if (p instanceof Refusal) return p; }
    const inside = canvas.scene.tokens.filter((t) => onMap(t) && t.id !== w.id && M.inEmanation(sq(w), sq(t), f.radius));
    const friendly = new Set(inside.filter((t) => isAlly(t, actor) || isUserSide(t, actor)).map((t) => t.id));
    const { lines } = await resolve({
        actor, tokens: inside, title: "Freeze the air", area: true, damage: `(${f.dice}d6)[cold]`, save: "fortitude",
        outcome: (d, t) => {
            if (friendly.has(t.id) && d > 0) return { mult: 0, notes: ["an ally: only a critical failure"] };
            return d === 0 ? { conditions: [["slowed", 1]], timers: [["slowed", f.slowedFor === "minute" ? "minute" : "start-user"]], notes: [`slowed for 1 ${f.slowedFor}`] } : {};
        },
    });
    return card(actor, `${actor.name} freezes the air (10-ft emanation around ${w.name})`, lines.length ? lines : ["Nobody was in it."]);
};
/** Absolute cold (17th): a creature that starts its turn adjacent to the wearer attempts Fortitude; slowed 1 on a critical failure. */
async function absoluteCold(ct) {
    for (const t of ct.parent.tokens) {
        const user = t.actor?.type === "character" ? t.actor : null;
        if (!user || lvOf(user) < 17 || !user.itemTypes.feat.some((i) => i.system.slug === "ice-armor")) continue;
        const w = iceWearer(user);
        if (!w || w.id === ct.id || isUserSide(ct, user) || M.tokenDistance(sq(w), sq(ct)) > 5) continue;
        const { lines } = await resolve({ actor: user, tokens: [ct], title: "Absolute cold", save: "fortitude", basic: false, outcome: (d) => (d === 0 ? { conditions: [["slowed", 1]], timers: [["slowed", "start-own"]], notes: ["slowed 1 for 1 round"] } : {}) });  // (12-17 book)
        await card(user, `Absolute cold: ${ct.name} starts its turn beside ${w.name}`, lines);
    }
}

/* ---------- Stand Guard (0.5.3): the guard's roll option follows adjacency ---------- */

async function standGuard(token, at = null) {
    const a = token.actor;
    if (!a) return;
    const user = a.type === "character" ? a : userActor(a);
    if (!user || (user.id !== a.id && standActor(user)?.id !== a.id)) return;
    const effect = user.itemTypes.effect.find((e) => e.system.rules?.some((r) => r.key === "RollOption" && r.option === "stand-guard"));
    if (!effect) return;
    let ut = tokenOf(user, token.parent), st = tokenOf(standActor(user), token.parent);
    if (at && ut?.id === token.id) ut = at;
    if (at && st?.id === token.id) st = at;
    if (!ut) return;
    const adjacent = !!st && M.tokenDistance(sq(ut), sq(st)) <= 5;
    const now = !!user.rollOptions?.all?.["stand-guard"];
    if (now !== adjacent) await user.toggleRollOption("all", "stand-guard", effect.id, adjacent);
}
Hooks.on("createToken", (token) => { if (isGM()) { standGuard(token).catch((e) => console.error(MODULE_ID, e)); standPower(token).catch((e) => console.error(MODULE_ID, e)); } });
Hooks.on("deleteToken", (token) => {
    if (!isGM() || !token.actor) return;
    const user = userActor(token.actor);
    const ut = user && tokenOf(user, token.parent);
    if (ut) standGuard(ut).catch((e) => console.error(MODULE_ID, e));
});

/* ---------- Stand Power (0.5.6): Power grade drops and forceful, automated ---------- */

/** The stand's "Effect: Stand Power" (made by the builder). */
const powerEffectOf = (stand) => stand?.itemTypes?.effect.find((e) => e.getFlag(MODULE_ID, "power")) ?? null;
/** Set several of the effect's toggles in one update; only the ones that change.
 *  (12-19, Astra round 11) one writer at a time per stand, each reading the rules when it runs, so Point-Blank Power, Sub-Stand and
 *  the target toggles never overwrite each other; on a player's client the target toggles go to the GM (standTargetSet), so the GM
 *  is the only writer while one is logged in. */
const POWER_CHAIN = new Map();
function setPowerOptions(stand, values) {
    if (!stand) return Promise.resolve();
    const key = stand.uuid ?? stand.id;
    const run = (POWER_CHAIN.get(key) ?? Promise.resolve()).then(() => setPowerOptionsNow(stand, values));
    POWER_CHAIN.set(key, run.catch(() => {}));
    return run;
}
async function setPowerOptionsNow(stand, values) {
    const effect = powerEffectOf(stand);
    if (!effect) return;
    const rules = effect.toObject().system.rules;
    let changed = false;
    for (const r of rules) {
        if (r.key !== "RollOption" || !(r.option in values) || !!r.value === values[r.option]) continue;
        r.value = values[r.option];
        changed = true;
    }
    if (changed) await effect.update({ "system.rules": rules });
}
/**
 * Point-Blank Power: within 10 feet of the user the primary gains forceful (or +1 status); beyond, Power counts one grade lower.
 * Sub-Stand's Price: while "Effect: Sub-Stand Out" is on the user, Power counts one grade lower.
 */
async function standPower(token, at = null) {
    const a = token?.actor;
    if (!a) return;
    const user = a.type === "character" ? a : userActor(a);
    const stand = standActor(user);
    if (!user || !stand || (user.id !== a.id && stand.id !== a.id) || !powerEffectOf(stand)) return;
    const pointBlank = powerEffectOf(stand).system.rules.some((r) => r.option === "stand-point-blank");
    const values = {};
    let far = false;
    if (pointBlank) {
        const scene = token.parent ?? canvas.scene;
        let ut = tokenOf(user, scene), st = tokenOf(stand, scene);
        if (at && ut?.id === token.id) ut = at;
        if (at && st?.id === token.id) st = at;
        // Merged (worn) or both off the scene: treat the stand as close.
        const close = !ut || !st || !!user.rollOptions?.all?.["worn-stand"] || M.tokenDistance(sq(ut), sq(st)) <= 10;
        values["stand-point-blank"] = close;
        far = !close;
    }
    values["stand-power-down"] = far || !!user.rollOptions?.all?.["sub-stand-out"];
    await setPowerOptions(stand, values);
}
// The sub-stand effect going on or off (or the user's worn-stand state) changes the stand's Power.
for (const hook of ["createItem", "deleteItem"])
    Hooks.on(hook, (item) => {
        if (!isGM() || item.type !== "effect" || item.actor?.type !== "character") return;
        if (!["effect-sub-stand-out", "effect-worn-stand"].includes(item.system.slug)) return;
        const t = tokenOf(item.actor) ?? tokenOf(standActor(item.actor));
        const run = t ? standPower(t) : setPowerOptions(standActor(item.actor), { "stand-power-down": !!item.actor.rollOptions?.all?.["sub-stand-out"] });
        run.catch((e) => console.error(MODULE_ID, e));
    });

/** Forceful counts the attacks you and your stand make this turn together, like the multiple attack penalty. */
const turnKey = () => (game.combat?.started ? `${game.combat.id}.${game.combat.round}.${game.combat.turn}` : null);
/** The turn the shared penalty counts for: the encounter this pair is in, its round and who is acting (moving in the order changes nothing). */
const combatOf = (user, stand) => [game.combat, ...(game.combats ?? [])].find((c) => c?.started && [...(c.combatants ?? [])].some((x) => [user.id, stand.id].includes(x.actor?.id))) ?? null;
const mapKey = (c) => (c ? `${c.id}.${c.round}.${c.combatant?.id ?? c.turn}` : null);
const attackQueues = new Map();
function countAttack(actor, { forceful = true } = {}) {
    const user = actor?.type === "character" ? actor : userActor(actor);
    const stand = standActor(user);
    if (!user || !stand || (user.id !== actor.id && stand.id !== actor.id)) return Promise.resolve(null);
    // (12-19, Astra P5) the shared count, Forceful or not: returns this attack's number this turn (null outside an encounter)
    // (the turn is the one it was made in; one at a time, so two attacks at once count as two)
    const key = mapKey(combatOf(user, stand)), apart = stand.id === actor.id && countsAlone(user, stand);
    const next = (attackQueues.get(user.id) ?? Promise.resolve()).then(async () => {
        let count = null;
        if (key) {
            const now = countUp(user.getFlag(MODULE_ID, "mapCount"), key, apart);
            await user.setFlag(MODULE_ID, "mapCount", now);
            count = apart ? now.away : now.n;
        }
        if (forceful) await countForceful(stand);
        return count;
    });
    attackQueues.set(user.id, next.catch(() => null));
    return next;
}
/** An Autonomous stand (Set Program, 7th) out of its user's sight keeps its own multiple attack penalty. */
const countsAlone = (user, stand) => !!stand?.getFlag(MODULE_ID, "outOfSight") && user.level >= 7 && user.itemTypes.feat.some((i) => i.system.slug === "set-program");
/** The attacks this pair has made on its own turn, for the shared penalty; null at any other time. */
function attacksMade(actor) {
    const user = actor?.type === "character" ? actor : userActor(actor), stand = resolvedStand(user);
    const combat = user && stand ? combatOf(user, stand) : null, key = mapKey(combat), acting = combat?.combatant?.actor?.id;
    if (!key || stand.id === user.id || ![user.id, stand.id].includes(acting) || ![user.id, stand.id].includes(actor.id)) return null;
    const count = user.getFlag(MODULE_ID, "mapCount");
    if (count?.key !== key) return null;
    const n = actor.id === stand.id && countsAlone(user, stand) ? count.away ?? 0 : count.n;
    return n ? { n, user: user.name, stand: stand.name } : null;
}
registerSharedAttacks({ attacksMade, inPair: (actor) => { const user = actor?.type === "character" ? actor : userActor(actor), stand = resolvedStand(user); return !!stand && [user.id, stand.id].includes(actor.id); } });
registerActTogether({ standActor: (user) => { const s = resolvedStand(user); return s?.id === user?.id ? null : s; }, userActor, run, OPS, refuse });
async function countForceful(stand) {
    const effect = powerEffectOf(stand);
    if (!effect?.system.rules.some((r) => r.option === "stand-forceful-second")) return;
    const key = turnKey();
    if (!key) return; // outside an encounter, set the forceful toggles by hand
    const prev = effect.getFlag(MODULE_ID, "attacks");
    const n = (prev?.key === key ? prev.n : 0) + 1;
    await effect.setFlag(MODULE_ID, "attacks", { key, n });
    // the toggles describe the NEXT damage roll: the attack just rolled was the n-th this turn
    await setPowerOptions(stand, { "stand-forceful-second": n === 2, "stand-forceful-third": n >= 3 });
}
Hooks.on("updateCombat", (combat, changes) => {
    if (!isGM() || !("turn" in changes || "round" in changes)) return;
    for (const c of combat.combatants) {
        const stand = c.actor?.type === "character" ? standActor(c.actor) : c.actor;
        if (powerEffectOf(stand)) setPowerOptions(stand, { "stand-forceful-second": false, "stand-forceful-third": false }).catch((e) => console.error(MODULE_ID, e));
    }
});

/* ---------- Stand Eidolon (0.5.3): no Manifest Eidolon action (Manifest Stand replaces it) ---------- */

const MANIFEST_EIDOLON = "Compendium.pf2e.actionspf2e.Item.n5vwBnLSlIXL9ptp";
async function dropManifestEidolon(actor) {
    if (actor?.type !== "character" || !actor.itemTypes.feat.some((i) => i.system.slug === "stand-eidolon")) return;
    const ids = actor.items.filter((i) => i.sourceId === MANIFEST_EIDOLON).map((i) => i.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
}
Hooks.on("createItem", (item) => {
    if (!isGM() || !item.actor) return;
    if (item.sourceId === MANIFEST_EIDOLON || item.system?.slug === "stand-eidolon") dropManifestEidolon(item.actor).catch((e) => console.error(MODULE_ID, e));
});
Hooks.once("ready", () => { if (isGM()) for (const a of game.actors) dropManifestEidolon(a).catch((e) => console.error(MODULE_ID, e)); });

// Shared Fate's "take only half" uses come back with a night's rest.
Hooks.on("pf2e.restForTheNight", (actor) => { if (actor?.getFlag(MODULE_ID, "sharedFateHalves")) actor.unsetFlag(MODULE_ID, "sharedFateHalves"); });

/* ---------- group 7: forced movement ---------- */

OPS.pull = async ({ actorUuid, targetIds, mode }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), scene = canvas.scene;
    // (round 26) the linked pair, from either sheet: "you" is the user, the stand is the user's stand
    const user = linkUser(actor), standT = tokenOf(standActor(user)), userT = tokenOf(user);
    const reach = lv >= 9 ? 30 : 20;
    // (round 25) Long Arm doubles the range a target can be in; the pull itself stays ${reach} feet
    const range = abilityFt(actor, reach);
    if (mode === "self") {
        // (book, Remnant) one body: the pull toward the stand is a move through the space you just erased
        if (isOneBody(user)) return card(user, `${user.name} moves through the erased space`, ["Move up to 20 feet in a straight line through the space you just erased: move your token. This doesn't trigger reactions."]);
        if (!standT || !userT) return refuse("Both you and your stand need tokens on the scene.");
        const dest = M.pullDestination(sq(standT), sq(userT), reach);  // (12-17 book) "your pulls reach 30 ft" at 9th
        await displace(scene, [{ id: userT.id, ...dest }]);
        return card(actor, `${actor.name} erases the space to the stand`, [`Pulled up to ${reach} ft toward the stand.`]);
    }
    const toward = standT ?? userT;
    const lines = [];
    for (const t of toks(targetIds)) {
        if (M.tokenDistance(sq(toward), sq(t)) > range) { lines.push({ t, text: `${esc(t.name)}: farther than ${range} ft.` }); continue; }
        const willing = mode === "ally" && lv >= 9 && isAlly(t, actor);
        const d = willing ? 0 : await rollSave(t.actor, "fortitude", standDC(actor), { quiet: !!t.hidden, label: "Erasure" });
        if (d === null) { lines.push({ t, text: `${esc(t.name)}: no Fortitude save result, not pulled` }); continue; }
        if (!willing && d >= 2) { lines.push({ t, text: `${esc(t.name)}: ${DEGREE[d]}, not pulled` }); continue; }
        const dest = M.pullDestination(sq(toward), sq(t), reach);
        // (round 25) the distance is measured before the move (afterwards the token is already there: it read 0 ft)
        // (round 26) on the grid's alternating diagonal costs (5, 10, 5…), the same rule pullDestination moves by
        const moved = M.feetFor(dest.x - sq(t).x, dest.y - sq(t).y);
        await displace(scene, [{ id: t.id, ...dest }]);
        lines.push({ t, text: `${esc(t.name)}: ${willing ? "willing ally, no save" : DEGREE[d]}; pulled ${moved} ft toward the stand (off-guard until the start of your next turn if it crossed erased space)` });
    }
    return splitCard(actor, "Erasure: pull", lines, "Nobody was pulled.");
};
OPS.push = async ({ actorUuid }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), scene = canvas.scene, me = tokenOf(actor);
    if (!me) return refuse("Your token isn't on the scene.");
    const radius = lv >= 13 ? 20 : 10, dist = lv >= 9 ? 10 : 5;
    const near = scene.tokens.filter((t) => onMap(t) && t.id !== me.id && M.inEmanation(sq(me), sq(t), radius));
    const lines = [], moves = [];
    for (const t of near) {
        const d = await rollSave(t.actor, "fortitude", standDC(actor), { quiet: !!t.hidden, label: "Gravity Flip" });
        if (d === null) { lines.push({ t, text: `${esc(t.name)}: no Fortitude save result, not moved` }); continue; }
        if (d >= 2) { lines.push({ t, text: `${esc(t.name)}: ${DEGREE[d]}` }); continue; }
        const dest = M.pushDestination(sq(me), sq(t), dist);
        moves.push({ id: t.id, ...dest });
        if (d === 0 && lv >= 9) await hiddenScope([t], () => addCondition(t.actor, "prone", 1));
        lines.push({ t, text: `${esc(t.name)}: ${DEGREE[d]}, pushed ${dist} ft away${d === 0 && lv >= 9 ? ", prone" : ""}` });
    }
    await displace(scene, moves);
    return splitCard(actor, `Gravity Flip: everything within ${radius} ft falls away from ${actor.name}`, lines, "Nobody was in range.");
};

/* ---------- group 5: zones ---------- */

/** Draw a circle region for an area: point in squares (a grid point for bursts, a square for square:true). */
async function drawArea({ label, point, radius, square = false, user, follow = null, alpha = 0.2 }) {
    const scene = canvas.scene, g = scene.grid.size;
    try {
        const color = game.users.find((u) => u.character?.id === user?.id)?.color?.css ?? "#c06020";
        let shape;
        if (follow) {
            const t = scene.tokens.get(follow);
            shape = { type: "circle", x: t.x + (t.width * g) / 2, y: t.y + (t.height * g) / 2, radius: (radius / 5 + t.width / 2) * g };
        } else if (square || !radius) shape = { type: "rectangle", x: point.x * g, y: point.y * g, width: g, height: g, rotation: 0 };
        else shape = { type: "circle", x: point.x * g, y: point.y * g, radius: (radius / 5) * g };
        const [r] = await scene.createEmbeddedDocuments("Region", [{ name: label, color, shapes: [shape], visibility: CONST.REGION_VISIBILITY?.ALWAYS ?? 2, displayMeasurements: true, flags: { [MODULE_ID]: { area: true } } }]);
        return r;
    } catch (e) {
        console.warn(MODULE_ID, "couldn't draw the area", e);
        return null;
    }
}

OPS.zone = async ({ actorUuid, slug, point, size, intense, origin = null }) => {
    // (round 32) from the stand's sheet (the standalone Aging Gas card) the zone is the user's: its level, its owner, its stand's token
    actorUuid = (linkUser(actorFrom(actorUuid)) ?? actorFrom(actorUuid))?.uuid ?? actorUuid;
    const actor = actorFrom(actorUuid), lv = lvOf(actor), spec = M.zoneSpec(slug, lv, size), combat = game.combat;
    if (isOneBody(actor)) origin = "user";   // you are the stand: one token, one origin
    if (!spec) return;
    if (!combat?.started) return refuse("Zones are tracked in a running combat.");
    // (round 33) a chosen origin (Aging Gas: you or your stand) is followed as chosen; otherwise the stand's token, else yours
    const src = origin === "user" ? tokenOf(actor) : origin === "stand" ? tokenOf(standActor(actor)) : sourceToken(actor);
    if (spec.shape === "emanation" && !src) return refuse(origin === "user" ? "You need a token on the scene to release the gas." : origin === "stand" ? "Your stand needs a token on the scene to release the gas (or release it yourself)." : "Your stand (or you) needs a token on the scene.");
    const zones = (combat.getFlag(MODULE_ID, "zones") ?? []).filter((z) => !(z.owner === actorUuid && z.slug === slug && slug !== "virus"));
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (z.owner === actorUuid && z.slug === slug && slug !== "virus" && z.region) await canvas.scene.regions.get(z.region)?.delete();
    const region = await drawArea({ label: spec.label, point, radius: spec.radius, user: actor, follow: spec.shape === "emanation" ? src.id : null });
    // (12-17 book) the size chosen keeps until the zone ends; Aging at 17th can be intensified
    const z = { id: foundry.utils.randomID(), owner: actorUuid, slug, point: point ?? null, follow: spec.shape === "emanation" ? src.id : null, until: game.time.worldTime + 60, region: region?.id ?? null, size: spec.radius, intense: !!intense && slug === "aging" && lv >= 17 };
    await combat.update({ [flagKey("zones")]: [...zones, z] }, quietOpts());
    const lines = [`${spec.shape === "emanation" ? `${spec.radius}-ft emanation around ${src.name}` : `${spec.radius}-ft burst`} for 1 minute${spec.sustain ? " (keep concentrating on it)" : ""}${z.intense ? ", intensified" : ""}.`];
    if (spec.when === "start") lines.push(`${spec.who === "enemies" ? "Enemies" : "Non-allies"} that start their turn in it get a ${spec.save} save card.`);
    if (spec.when === "end") lines.push(`Enemies that end their turn in it get a ${spec.save} save card.`);
    if (spec.when === "move") lines.push("Any creature that moves through it gets the bite (basic Fortitude).");
    if (spec.when === "aura") lines.push("Wounded creatures in it take –1 status to attack rolls (the effect is put on and taken off as they come and go).");
    await card(actor, `${actor.name}: ${spec.label}`, lines);
    if (slug === "fog-puppets") await refreshFog(combat);
};
OPS.endZone = async ({ actorUuid, slug }) => {
    actorUuid = (linkUser(actorFrom(actorUuid)) ?? actorFrom(actorUuid))?.uuid ?? actorUuid;
    const combat = game.combat;
    const zones = combat?.getFlag(MODULE_ID, "zones") ?? [];
    // (round 32) nothing to end: say so instead of doing nothing
    if (!zones.some((x) => x.owner === actorUuid && (!slug || x.slug === slug))) return refuse("You have no such aura or zone up.");
    for (const z of zones.filter((x) => x.owner === actorUuid && (!slug || x.slug === slug))) if (z.region) await canvas.scene.regions.get(z.region)?.delete();
    await combat?.update({ [flagKey("zones")]: zones.filter((x) => !(x.owner === actorUuid && (!slug || x.slug === slug))) }, quietOpts());
    if (slug === "fog-puppets" || !slug) await refreshFog(combat);
};

function zoneHas(z, t, lv) {
    if (!onMap(t)) return false;   // (round 26) a scattered remnant is off the map
    const spec = M.zoneSpec(z.slug, lv, z.size);
    const scene = canvas.scene;
    if (z.follow) { const src = scene.tokens.get(z.follow); return !!src && src.id !== t.id && M.inEmanation(sq(src), sq(t), spec.radius); }
    return M.inBurst(z.point.x, z.point.y, sq(t), spec.radius);
}

/** (round 33) Aging Gas spares its user and the stand, whichever of them released it. */
const zoneExempt = (z, t, user) => z.slug === "aging" && !!t.actor && (t.actor.id === user?.id || t.actor.id === standActor(user)?.id);
/** One creature in one zone at the start or end of its turn. NPCs roll at once; a player's creature gets a button. */
async function zoneTick(z, t) {
    const actor = actorFrom(z.owner), lv = lvOf(actor), spec = M.zoneSpec(z.slug, lv, z.size);
    if (!actor || !t.actor) return;
    const ally = isAlly(t, actor) || isUserSide(t, actor);
    // (round 33) "each creature except you and your stand": neither the user nor the stand is ever asked to save
    if (zoneExempt(z, t, actor)) return;
    if (spec.who === "enemies" && ally) return;
    if (z.slug === "mold" && ally && lv >= 13) return;
    if (t.actor.hasPlayerOwner && !game.user.isGM) return;
    if (t.actor.hasPlayerOwner) {
        return card(actor, `${t.name} is in ${spec.label}`, [`${spec.save[0].toUpperCase()}${spec.save.slice(1)} save against DC ${standDC(actor)}.`], { actions: [{ label: `Roll ${t.name}'s save`, op: "zoneSave", args: { zoneId: z.id, tokenId: t.id }, who: `owner:${t.actor.uuid}` }] });
    }
    return OPS.zoneSave({ zoneId: z.id, tokenId: t.id });
}
OPS.zoneSave = async ({ zoneId, tokenId }) => {
    const combat = game.combat, z = (combat?.getFlag(MODULE_ID, "zones") ?? []).find((x) => x.id === zoneId), t = canvas.scene.tokens.get(tokenId);
    if (!z || !t) return;
    const actor = actorFrom(z.owner), lv = lvOf(actor), spec = M.zoneSpec(z.slug, lv, z.size);
    // (round 27) an old save button for a creature that has since scattered (Undying Remnant): nothing to roll
    if (!onMap(t)) return refuse(`${spec.label}: ${shownName(t)} has left the map (scattered); nothing was rolled.`);
    if (zoneExempt(z, t, actor)) return refuse(`${spec.label}: you and your stand are never affected by your own gas.`);
    const ally = isAlly(t, actor) || isUserSide(t, actor);
    let o0;
    const { lines } = await resolve({
        actor, tokens: [t], title: spec.label, save: spec.save, mod: spec.saveMod ?? 0, basic: true, area: true,
        damage: (() => { o0 = M.zoneOutcome(z.slug, lv, 1); const d = o0.damage; return d ? d.formula ? `(${d.formula})[${d.type}]` : d.persistent ? `(${d.dice}d${d.die})[persistent,${d.type}]` : `(${d.dice}d${d.die})[${d.type}]` : null; })(),
        outcome: (d) => {
            const o = M.zoneOutcome(z.slug, lv, d, { ally, intense: !!z.intense });
            const r = { conditions: o.conditions, increase: o.increase, notes: o.notes, untilEnd: o.untilEnd, timers: o.timers };
            if (o0.damage?.persistent) { r.mult = d <= 1 ? 1 : 0; r.persistent = d <= 1; }
            else if (!o.damage && o0.damage) r.mult = 0;
            return r;
        },
    });
    if (t.hidden) return null;   // (round 27) a hidden creature's rows went on resolve's GM-only card
    return card(actor, `${spec.label}: ${t.name}`, lines);
};

/** Fog Puppets: wounded creatures in the fog get Effect: Puppet Fog; everyone else loses it. */
async function refreshFog(combat) {
    const zones = (combat?.getFlag(MODULE_ID, "zones") ?? []).filter((z) => z.slug === "fog-puppets");
    for (const t of canvas.scene?.tokens ?? []) {
        if (!t.actor) continue;
        const hp = t.actor.system.attributes?.hp;
        const z = zones.find((x) => zoneHas(x, t, lvOf(actorFrom(x.owner))));
        const wounded = hp && hp.value < hp.max;
        const e = effectOn(t.actor, "Effect: Puppet Fog");
        if (z && wounded && !e) {
            const lv = lvOf(actorFrom(z.owner));
            await putEffect(t.actor, "Effect: Puppet Fog", { flags: { origin: z.owner }, extraRules: lv >= 17 ? [{ key: "FlatModifier", selector: "ac", type: "status", value: -1, label: "Fog Puppets" }] : [] });
        } else if ((!z || !wounded) && e) await e.delete();
    }
}

/* ---------- group 6: minions ---------- */

function standStrike(user) {
    // (Cole 12-23) you are the stand: its Strike as built, with your handwraps' runes
    if (isOneBody(user)) {
        const a = oneBodyStrikes(user)[0], base = a?.item?.system?.damage;
        if (!a) return null;
        const flat = (a.item.rule?.item?.system?.rules ?? []).find((r) => r.slug === "stand-damage-1")?.value ?? 0;
        const dice = `${base.dice}${base.die}`, plus = (n) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : "");
        return { attack: a.totalModifier ?? 0, damage: `${dice}${plus(flat)}`, damageMinus4: `${dice}${plus(Math.max(0, flat - 4))}`, flat, damageType: base.damageType };
    }
    const stand = standActor(user);
    const strike = stand?.itemTypes?.melee?.[0];
    if (!strike) return null;
    const dmg = Object.values(strike.system.damageRolls ?? {})[0];
    const m = String(dmg?.damage ?? "").match(/^(\d+d\d+)\s*([+-]\s*\d+)?/);
    const flat = m?.[2] ? Number(m[2].replace(/\s/g, "")) : 0;
    return { attack: strike.system.bonus?.value ?? 0, damage: dmg?.damage ?? "1d6", damageMinus4: `${m?.[1] ?? "1d6"}${flat - 4 > 0 ? `+${flat - 4}` : ""}`, flat, damageType: dmg?.damageType };
}

async function minionActor(user, kind) {
    const s = M.minionStats(kind, lvOf(user), standStrike(user));
    const name = `${user.name}'s ${s.name}`;
    let a = game.actors.find((x) => x.getFlag(MODULE_ID, "minionOf") === user.id && x.getFlag(MODULE_ID, "minionKind") === kind);
    const save = { value: s.save };
    const system = {
        details: { level: { value: s.level } },
        attributes: { hp: { value: s.hp, max: s.hp }, ac: { value: s.ac }, speed: { value: s.speed }, resistances: s.resistPhysical ? [{ type: "physical", value: s.resistPhysical }] : [] },
        movement: { speeds: { land: { value: s.speed } } },
        perception: { mod: s.perception },
        saves: { fortitude: save, reflex: save, will: save },
        traits: { value: s.traits, size: { value: s.size } },
    };
    if (!a) {
        a = await Actor.create({
            name, type: "npc", img: "icons/magic/earth/strike-body-stone-crumble.webp", system, ownership: user.ownership,
            prototypeToken: { name: s.name, actorLink: false, disposition: user.prototypeToken.disposition },
            flags: { [MODULE_ID]: { minionOf: user.id, minionKind: kind } },
        });
    } else await a.update({ name, system });
    for (const i of a.itemTypes.melee) await i.delete();
    // (12-17 book) a 17th-level living object keeps its Bite and gains a Stand Strike
    const strikes = [{ strike: s.strike, attack: s.attack, damage: s.damage, damageType: s.damageType }, ...(s.extraStrikes ?? [])];
    await a.createEmbeddedDocuments("Item", strikes.map((x) => ({ name: x.strike, type: "melee", system: { bonus: { value: x.attack }, damageRolls: { main: { damage: x.damage, damageType: x.damageType } }, traits: { value: [] } } })));
    return { a, s };
}

OPS.spawn = async ({ actorUuid, kind }) => {
    const user = actorFrom(actorUuid), scene = canvas.scene, g = scene.grid.size;
    const { a, s } = await minionActor(user, kind);
    const mine = scene.tokens.filter((t) => t.actor?.getFlag(MODULE_ID, "minionKind") === kind && t.actor?.getFlag(MODULE_ID, "minionOf") === user.id);
    if (mine.length >= s.max) return refuse(`${user.name} already has ${s.max} ${s.name}${s.max > 1 ? "s" : ""} (the most at this level).`);
    const near = sourceToken(user) ?? tokenOf(user);
    if (!near) return refuse("Your stand (or you) needs a token on the scene.");
    // (round 35) an open space next to the stand (or within 10 feet), checked like every placement: no stacking, nothing off the map
    // or behind a wall, no silent fallback
    const ring = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2], [-2, 0], [0, -2]];
    const base = sq(near);
    const spot = ring.map(([dx, dy]) => ({ x: base.x + (dx > 0 ? base.w - 1 + dx : dx), y: base.y + (dy > 0 ? base.h - 1 + dy : dy), w: 1, h: 1 })).find((p) => !placementProblem({ scene, spot: p, ut: near, sight: false }));
    if (!spot) return refuse(`No open space next to ${near.name} for the ${s.name}.`);
    const td = await a.getTokenDocument({ x: spot.x * g, y: spot.y * g, elevation: near.elevation ?? 0, disposition: near.disposition, flags: { [MODULE_ID]: { until: game.time.worldTime + 60, owner: actorUuid } } });
    const [t] = await scene.createEmbeddedDocuments("Token", [td.toObject()]);
    if (s.invisible) await t.actor.increaseCondition("invisible");
    await card(user, `${user.name} makes a ${s.name}`, [`Level ${s.level} minion: AC ${s.ac}, ${s.hp} HP, saves +${s.save}, ${[{ strike: s.strike, attack: s.attack, damage: s.damage, damageType: s.damageType }, ...(s.extraStrikes ?? [])].map((x) => `${x.strike} +${x.attack} (${x.damage} ${x.damageType})`).join(", ")}. It lasts 1 minute; command it with 1 action.`, `${mine.length + 1} of ${s.max}.`]);
};
OPS.dismiss = async ({ actorUuid, kind }) => {
    const user = actorFrom(actorUuid), scene = canvas.scene;
    const mine = scene.tokens.filter((t) => t.actor?.getFlag(MODULE_ID, "minionOf") === user.id && (!kind || t.actor?.getFlag(MODULE_ID, "minionKind") === kind));
    await scene.deleteEmbeddedDocuments("Token", mine.map((t) => t.id));
};

/* ==================================================================== */
/* Hooks (the active GM's client)                                        */
/* ==================================================================== */

// Remember Hit Points before an update so the GM can tell how much damage a user took.
Hooks.on("preUpdateActor", (actor, changes, options) => {
    if (!("system" in changes) || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.rewind) return;
    const hp = actor.system.attributes?.hp;
    if (hp) { options[`${MODULE_ID}-hp`] = (hp.value ?? 0) + (hp.temp ?? 0); options[`${MODULE_ID}-temp`] = hp.temp ?? 0; }
    // (round 22) the source of damage PF2e is applying (recorded by the applyDamage wrapper on this client; travels with the update)
    const ctx = DMG_CTX.get(actor.uuid) ?? DMG_CTX.get(actor.id);
    if (ctx) options[`${MODULE_ID}-dmg`] = ctx;
    // (round 22) Hit Points lost to a condition's rule (drained's LoseHitPoints) aren't damage: no split, no Vessel Guard trigger, no Pain Link
    const onlyHp = Object.keys(foundry.utils.flattenObject(changes)).every((k) => k === "system.attributes.hp.value" || k === "_id");
    if (!options.damageTaken && !ctx && onlyHp && (options.render === false || Date.now() - (RULE_HP.get(actor.uuid) ?? 0) < 3000)) options[`${MODULE_ID}-notDamage`] = true;
});
const RULE_HP = new Map();
const losesHp = (doc) => (doc?._source?.system?.rules ?? doc?.system?.rules ?? []).some((r) => r?.key === "LoseHitPoints");
Hooks.on("preCreateItem", (item) => { if (item.actor && losesHp(item)) RULE_HP.set(item.actor.uuid, Date.now()); });
Hooks.on("preUpdateItem", (item) => { if (item.actor && losesHp(item)) RULE_HP.set(item.actor.uuid, Date.now()); });
/* (round 22) Vessel Guard's trigger: was the damage from a Strike? PF2e's applyDamage knows the item it comes from. */
const DMG_CTX = new Map();
export function damageSource({ item = null, final = false } = {}) {
    if (final) return { strike: null, source: null };            // a Hit Point edit (the sheet or token bar): unknown
    if (!item) return { strike: null, source: null };
    return { strike: ["weapon", "melee"].includes(item.type), source: item.name ?? null };
}
Hooks.once("ready", () => {
    let proto = CONFIG.PF2E?.Actor?.documentClasses?.character?.prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, "applyDamage")) proto = Object.getPrototypeOf(proto);
    if (!proto || proto.applyDamage.__stand) return;
    const orig = proto.applyDamage;
    const wrapped = async function (args = {}) {
        const ctx = damageSource(args), keys = [this.uuid, this.id];
        for (const k of keys) DMG_CTX.set(k, ctx);
        try { return await orig.call(this, args); } finally { for (const k of keys) if (DMG_CTX.get(k) === ctx) DMG_CTX.delete(k); }
    };
    wrapped.__stand = true;
    proto.applyDamage = wrapped;
});
Hooks.on("updateActor", (actor, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.rewind) return;
    const before = options[`${MODULE_ID}-hp`];
    if (before === undefined) return;
    const hp = actor.system.attributes?.hp;
    const loss = before - ((hp?.value ?? 0) + (hp?.temp ?? 0));
    if (options[`${MODULE_ID}-notDamage`]) return;   // (round 22) a condition's Hit Point loss (drained) isn't damage
    // (12-19, round 21) Vessel Guard's trigger (the last hit a bound user took) and Possession's split (a host's damage)
    if (loss > 0 && actor.type === "character" && actor.itemTypes?.action?.some((i) => i.system.slug === "vessel-guard"))
        actor.setFlag(MODULE_ID, "lastHit", { loss, tempLoss: Math.max(0, (options[`${MODULE_ID}-temp`] ?? 0) - (hp?.temp ?? 0)), round: roundKey(), at: Date.now(), guarded: false,
            // (round 22) the damage's source, when PF2e applied it: true from a Strike (a weapon or NPC attack), false from anything else, null unknown
            strike: options[`${MODULE_ID}-dmg`]?.strike ?? null, source: options[`${MODULE_ID}-dmg`]?.source ?? null }).catch((e) => console.error(MODULE_ID, e));
    if (loss > 0 && hostEffect(actor)) splitHostDamage(actor, loss, Math.max(0, (options[`${MODULE_ID}-temp`] ?? 0) - (hp?.temp ?? 0))).catch((e) => console.error(MODULE_ID, e));
    const holds = (a) => a?.itemTypes?.feat?.some((i) => ["pain-link", "shared-fate", "redirect-misfortune"].includes(i.system.slug));
    if (loss > 0 && actor.type === "character" && (holds(actor) || holds(standActor(actor))))
        onUserDamaged(actor, loss).catch((e) => console.error(MODULE_ID, e));
    // (12-17 book) Redirect: "you or your stand take damage"
    const owner = loss > 0 && actor.type !== "character" ? userActor(actor) : null;
    if (owner && standActor(owner)?.id === actor.id && owner.itemTypes.feat.some((i) => i.system.slug === "redirect-misfortune"))
        onUserDamaged(owner, loss, { stand: true }).catch((e) => console.error(MODULE_ID, e));
});

// Forceful's attack count (Stand Power): every attack roll by a user or their stand, target or not.
Hooks.on("createChatMessage", (message) => {
    if (!isGM()) return;
    const ctx = message.flags.pf2e?.context;
    // (a Grapple or Trip counts toward the penalty, not toward Forceful; a rerolled attack is still the same attack)
    const attack = ["attack-roll", "spell-attack-roll"].includes(ctx?.type);
    if (ctx?.isReroll || !(attack || (ctx?.type === "skill-check" && Number.isInteger(ctx.mapIncreases)))) return;
    const actor = message.actor ?? message.token?.actor;
    if (actor) countAttack(actor, { forceful: attack }).catch((e) => console.error(MODULE_ID, e));
});

// Retaliation (Ice Armor, Devouring Flesh) and Loop's bomb read attack and damage messages.
Hooks.on("createChatMessage", (message) => {
    if (!isGM()) return;
    const ctx = message.flags.pf2e?.context;
    if (!ctx?.target?.token) return;
    const target = fromUuidSync(ctx.target.token);
    const attacker = message.token ?? (ctx.token ? fromUuidSync(ctx.token) : null);
    if (!target?.actor || !attacker) return;
    if (["attack-roll", "spell-attack-roll"].includes(ctx.type)) loopTrigger(target, attacker).catch((e) => console.error(MODULE_ID, e));
    if (ctx.type === "damage-roll" && message.item?.isMelee) retaliation(target, attacker).catch((e) => console.error(MODULE_ID, e));
});
async function retaliation(target, attacker) {
    // the wearer: an integrated stand's user, or the stand itself
    let user = target.actor.type === "character" ? target.actor : userActor(target.actor);
    if (!user) return;
    const integrated = user.rollOptions?.all?.["stand-type:integrated"];
    const isStand = target.actor.id !== user.id;
    if (!integrated && !isStand && standActor(user)) return; // a separate stand wears the armor, not you
    const lv = lvOf(user);
    const has = (slug) => user.itemTypes.feat.some((i) => i.system.slug === slug);
    const offers = [];
    // (12-17 book) Ice Armor: the first creature each round only; Devouring Flesh: half level, 2 from 5th, 8 from 13th
    const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : null;
    const iceKey = `iceRound.${target.actor.id}`;
    if (has("ice-armor") && !(round && game.combat.getFlag(MODULE_ID, iceKey) === round)) {
        offers.push({ source: "Ice Armor", amount: M.iceRetaliation(lv), type: "cold" });
        if (round) await game.combat.setFlag(MODULE_ID, iceKey, round);
    }
    const acid = M.slimeRetaliation(lv);
    if (has("devouring-flesh") && acid > 0) offers.push({ source: "Devouring Flesh", amount: acid, type: "acid" });
    for (const o of offers)
        await card(user, `${o.source}: ${attacker.name} hit ${target.name} in melee`, [`Retaliation: ${o.amount} ${o.type} to ${attacker.name}.`], { whisperGM: true, actions: [{ label: `Apply ${o.amount} ${o.type} to ${attacker.name}`, op: "retaliate", args: { actorUuid: user.uuid, attackerId: attacker.id, amount: o.amount, type: o.type, source: o.source }, who: "gm" }] });
}

// Mold: a creature in your mold that falls prone takes the mold's persistent poison.
Hooks.on("createItem", (item) => {
    if (!isGM() || item.type !== "condition" || item.slug !== "prone" || !game.combat?.started) return;
    const t = item.actor?.getActiveTokens?.(false, true)?.[0];
    if (!t) return;
    for (const z of game.combat.getFlag(MODULE_ID, "zones") ?? []) {
        if (z.slug !== "mold") continue;
        const owner = actorFrom(z.owner), lv = lvOf(owner);
        // (12-17 book) from 5th; an ally takes only 1d6 (none from 13th)
        if (lv < 5) continue;
        const friend = isAlly(t, owner) || isUserSide(t, owner);
        if (lv >= 13 && friend) continue;
        if (!zoneHas(z, t, lv)) continue;
        const n = M.moldDice(lv, friend);
        applyParts(t, [{ persistent: true, formula: `${n}d6`, type: "poison" }]).then(() => card(owner, `Mold: ${t.name} goes down into the mold`, [`${n}d6 persistent poison.`]));
        break;
    }
});

// Hanging shots (and Stand Guard): remember where a token was before it moved.
// (Foundry 14 moves tokens through its movement API: the update's options aren't the ones preUpdate saw, so keep a map.)
const lastSquare = new Map();
// (round 34) with the elevation (z): a Volley's travel counts climbing and flying too
const sqz = (t) => ({ ...sq(t), z: t.elevation ?? 0 });
Hooks.on("canvasReady", () => { lastSquare.clear(); for (const t of canvas.scene?.tokens ?? []) lastSquare.set(t.uuid, sqz(t)); });
Hooks.on("createToken", (token) => lastSquare.set(token.uuid, sqz(token)));
Hooks.on("preUpdateToken", (token, changes) => {
    if (!("x" in changes) && !("y" in changes) && !("elevation" in changes)) return;
    lastSquare.set(token.uuid, sqz(token));
});
/** Where a token is going: Foundry 14 still reports the old x/y on the document while it animates the move. */
const movedTo = (token, changes) => ({ id: token.id, x: changes.x ?? token.x, y: changes.y ?? token.y, elevation: changes.elevation ?? token.elevation, width: changes.width ?? token.width, height: changes.height ?? token.height, parent: token.parent, actor: token.actor, name: token.name, disposition: token.disposition });
Hooks.on("updateToken", (token, changes, options) => {
    const moved = "x" in changes || "y" in changes;
    if (!moved && !("elevation" in changes)) return;
    const from = lastSquare.get(token.uuid) ?? null, at = movedTo(token, changes);
    lastSquare.set(token.uuid, sqz(at));
    if (!isGM() || options?.[MODULE_ID]?.rewind) return;
    // (round 34) a marked creature's climb or fall counts toward a Volley's travel too
    if (from) volleyTravel(token, from, sqz(at)).catch((e) => console.error(MODULE_ID, e));
    if (!moved) return;
    checkShotsOnMove(token, from, sq(at));
    standGuard(token, at).catch((e) => console.error(MODULE_ID, e));
    standPower(token, at).catch((e) => console.error(MODULE_ID, e));
});

/* (12-19, Astra round 11) Distant Precision (long-range) and Point-Blank Fury (close-range, 7th) depend on whether the target is
 * adjacent to the user. Each client sets its own stands' toggle from its current target (a player-owned stand is left to its
 * player's client while they're logged in), when the target changes and when a token moves. The toggles can be flipped by hand. */
const TARGET_OPTIONS = ["stand-target-adjacent", "stand-target-not-adjacent"];
// one at a time, each reading the targets when it runs, so a stale call never overwrites a newer one (target changes fire in bursts)
let TARGET_CHAIN = Promise.resolve();
export function standTargetOptions(moved = null) {
    const run = TARGET_CHAIN.then(() => targetOptionsNow(moved));
    TARGET_CHAIN = run.catch(() => {});
    return run;
}
async function targetOptionsNow(moved = null) {
    const scene = canvas.scene;
    const targets = [...(game.user.targets ?? [])].map((t) => t.document).filter(Boolean);
    if (!scene || !targets.length) return;
    const pos = (d) => (moved && moved.id === d.id ? moved : d);
    for (const st of scene.tokens) {
        const stand = st.actor;
        if (!stand || stand.type === "character" || !stand.isOwner) continue;
        const fx = powerEffectOf(stand);
        if (!fx?.system.rules.some((r) => r.key === "RollOption" && TARGET_OPTIONS.includes(r.option))) continue;
        if (game.user.isGM && game.users.some((u) => u.active && !u.isGM && stand.testUserPermission(u, "OWNER"))) continue;
        const user = userActor(stand), ut = user ? tokenOf(user, scene) : null;
        const t = targets.find((x) => x.id !== ut?.id && x.id !== st.id);
        if (!ut || !t) continue;
        // adjacent: next to the user on the grid and within 5 feet of its elevation (a flyer 20 feet up isn't adjacent)
        const adjacent = M.tokenDistance(sq(pos(ut)), sq(pos(t))) <= 5 && Math.abs((pos(ut).elevation ?? 0) - (pos(t).elevation ?? 0)) <= 5;
        const values = { "stand-target-adjacent": adjacent, "stand-target-not-adjacent": !adjacent };
        if (!game.user.isGM && game.users.activeGM) game.socket.emit(SOCKET, { type: "auto", op: "standTargetSet", args: { standUuid: stand.uuid, values } });
        else await setPowerOptions(stand, values);
    }
}
OPS.standTargetSet = async ({ standUuid, values }) => {
    const stand = actorFrom(standUuid);
    const ok = Object.keys(values ?? {}).every((k) => TARGET_OPTIONS.includes(k));
    if (stand && ok) await setPowerOptions(stand, values);
};
Hooks.on("targetToken", (user) => { if (user === game.user) standTargetOptions().catch((e) => console.error(MODULE_ID, e)); });
// a rebuilt Stand Power effect (Update stand, a level-up) or a newly placed token (Manifest) starts from the current target
Hooks.on("createItem", (item) => {
    if (item.type !== "effect" || !item.getFlag?.(MODULE_ID, "power")) return;
    // (12-19, Astra round 12) a rebuilt effect starts from the builder's defaults: the GM recomputes Point-Blank Power and Sub-Stand
    // from the scene right away, and each client its target toggles
    if (isGM()) {
        const stand = item.actor, user = stand ? userActor(stand) : null, t = (stand && tokenOf(stand)) ?? (user && tokenOf(user));
        (t ? standPower(t) : setPowerOptions(stand, { "stand-power-down": !!user?.rollOptions?.all?.["sub-stand-out"] })).catch((e) => console.error(MODULE_ID, e));
    }
    if (game.user.targets?.size) standTargetOptions().catch((e) => console.error(MODULE_ID, e));
});
Hooks.on("createToken", () => { if (game.user.targets?.size) standTargetOptions().catch((e) => console.error(MODULE_ID, e)); });
Hooks.on("updateToken", (token, changes) => {
    if ((!("x" in changes) && !("y" in changes) && !("elevation" in changes)) || !game.user.targets?.size) return;
    standTargetOptions(movedTo(token, changes)).catch((e) => console.error(MODULE_ID, e));
});

// Virus: a creature that moves through a lingering virus takes the bite.
Hooks.on("updateToken", (token, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.rewind || !game.combat?.started) return;
    if (!("x" in changes) && !("y" in changes)) return;
    const combat = game.combat;
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) {
        const owner = actorFrom(z.owner);
        if (!owner) continue;
        if (z.follow === token.id && z.region) {
            const g = token.parent.grid.size, spec = M.zoneSpec(z.slug, lvOf(owner), z.size);
            const at = movedTo(token, changes);
            token.parent.regions.get(z.region)?.update({ shapes: [{ type: "circle", x: at.x + (token.width * g) / 2, y: at.y + (token.height * g) / 2, radius: (spec.radius / 5 + token.width / 2) * g }] });
        }
        if (z.slug === "virus" && token.actor && zoneHas(z, movedTo(token, changes), lvOf(owner))) zoneTick(z, token).catch((e) => console.error(MODULE_ID, e));
    }
    if (combat.getFlag(MODULE_ID, "zones")?.some((z) => z.slug === "fog-puppets")) refreshFog(combat);
});
Hooks.on("updateActor", (actor, changes) => {
    if (!isGM() || foundry.utils.getProperty(changes, "system.attributes.hp.value") === undefined) return;
    if (game.combat?.getFlag(MODULE_ID, "zones")?.some((z) => z.slug === "fog-puppets")) refreshFog(game.combat);
});

// Turn boundaries: delayed hits land, zones prompt saves, stickers come off, iron loss suffocates, things expire.
let turnQueue = Promise.resolve();
Hooks.on("preUpdateCombat", (combat, changes, options) => {
    if (!("turn" in changes) && !("round" in changes)) return;
    options[`${MODULE_ID}-prev`] = combat.combatant?.id ?? null;
    options[`${MODULE_ID}-prevRound`] = combat.round;
});
Hooks.on("updateCombat", (combat, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.snapshot) return;
    if (!("turn" in changes) && !("round" in changes)) return;
    // one turn change at a time: the end of a turn waits for what the start of that turn set up (a fast GM can click Next quickly)
    const prev = options[`${MODULE_ID}-prev`], prevRound = options[`${MODULE_ID}-prevRound`] ?? combat.round;
    turnQueue = turnQueue.then(() => turnChange(combat, prev, prevRound)).catch((e) => console.error(MODULE_ID, e));
});
Hooks.on("deleteCombat", (combat) => onDeleteCombat(combat));
async function onDeleteCombat(combat) {
    if (!isGM()) return;
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (z.region) await canvas.scene?.regions.get(z.region)?.delete();
    for (const p of combat.getFlag(MODULE_ID, "pending") ?? []) if (p.region) await canvas.scene?.regions.get(p.region)?.delete();
    for (const t of canvas.scene?.tokens ?? []) for (const e of t.actor?.itemTypes?.effect ?? []) if (["Effect: Puppet Fog", "Effect: Puppet Marks"].includes(e.name)) await e.delete();
    // (round 35, found live) Skip's off-guard-to-the-stand effect lasts to the end of the user's next turn: an encounter that ends first ends it
    for (const x of combat.getFlag(MODULE_ID, "timers") ?? []) if (x.effectOn) { const e = actorFrom(x.effectOn)?.itemTypes?.effect?.find((y) => y.getFlag?.(MODULE_ID, "skipId") === x.skipId); if (e) await e.delete(); }
    // (round 25) Undying Remnant: a remnant that scattered in this encounter and never reached its next turn reforms now (same
    // place, same 30 feet, same Hit Points; the day's use stays spent), unless it's still in another running encounter
    await reformAfterCombat(combat);
}
/** Is this actor in a running encounter (other than one being deleted)? */
const inRunningCombat = (a, except = null) => (game.combats?.contents ?? (game.combat ? [game.combat] : [])).some((c) => c && c.id !== except && c.started && (c.combatants ?? []).some((x) => x.actor === a || (x.actor && x.actor.uuid === a?.uuid)));
export async function reformAfterCombat(combat) {
    // the encounter's combatants, and any scattered remnant on the scene or in the world (a token removed from the tracker counts too)
    const seen = new Set(), all = [...(combat?.combatants ?? []).map((c) => c.actor), ...(canvas.scene?.tokens ?? []).map((t) => t.actor), ...(game.actors?.contents ?? [])];
    for (const a of all) {
        if (!a || seen.has(a.uuid) || !a.getFlag?.(MODULE_ID, "undyingRemnant")?.scattered) continue;
        seen.add(a.uuid);
        if (!inRunningCombat(a, combat?.id)) await undyingReady(a, "The encounter is over: click a square within 30 feet of where it scattered.");
    }
}

async function turnChange(combat, prevId, prevRound) {
    const scene = combat.scene ?? canvas.scene;
    const now = game.time.worldTime;
    // end of the previous creature's turn
    const prev = prevId ? combat.combatants.get(prevId) : null;
    const pt = prev?.token;
    if (pt?.actor) {
        // conditions that last "until the end of its turn" (Aging's fatigued and enfeebled 1)
        const ends = combat.getFlag(MODULE_ID, `untilEnd.${pt.id}`);
        if (ends?.length) {
            for (const slug of ends) { const c = pt.actor.itemTypes.condition.find((x) => x.slug === slug); if (c && (c.value ?? 1) <= 1) await c.delete(); }
            await combat.update({ [`flags.${MODULE_ID}.untilEnd.-=${pt.id}`]: null }, quietOpts());
        }
        await runTimers(combat, scene, { ended: prev });
        await possessionTurnEnd(pt);
        for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (M.zoneSpec(z.slug, 1)?.when === "end" && zoneHas(z, pt, lvOf(actorFrom(z.owner)))) await zoneTick(z, pt);
        const iron = effectOn(pt.actor, "Effect: Iron Loss");
        if (iron && (iron.system.badge?.value ?? 0) >= 3) {
            const owner = actorFrom(iron.getFlag(MODULE_ID, "origin"));
            const { lines } = await resolve({ actor: owner, tokens: [pt], title: "Iron loss 3 (suffocating)", save: "fortitude", basic: false, outcome: (d) => (d <= 1 ? { conditions: [["unconscious", 1]], notes: ["unconscious until it regains Hit Points"] } : {}) });
            await card(owner, `${pt.name} is suffocating (iron loss 3)`, lines);
        }
        // Duplicate: stickers placed before this turn of their owner come off now
        for (const t of scene.tokens) {
            for (const e of t.actor?.itemTypes?.effect ?? []) {
                if (e.name !== "Effect: Sticker" || e.getFlag(MODULE_ID, "origin") !== pt.actor.uuid) continue;
                if ((e.getFlag(MODULE_ID, "round") ?? 0) < prevRound) {
                    const lines = await reunion(pt.actor, t, e);
                    await card(pt.actor, "Duplicate: a sticker comes off (the reunion)", lines);
                }
            }
        }
    }
    // start of the new creature's turn
    const cur = combat.combatant, ct = cur?.token;
    if (cur?.actor) await runTimers(combat, scene, { started: cur });
    if (ct?.actor) await undyingReady(ct.actor);
    if (ct?.actor) {
        // (round 26) a scattered remnant is off the map: nothing that depends on where it stands
        if (onMap(ct)) await absoluteCold(ct);
        // a foe that starts its turn in a hanging shot's square
        for (const shot of onMap(ct) ? scene.getFlag(MODULE_ID, "shots") ?? [] : []) {
            const owner = actorFrom(shot.owner);
            if (!owner || shot.until <= now || isUserSide(ct, owner) || isAlly(ct, owner)) continue;
            if (M.covers(sq(ct), shot)) { await shotHits(scene, shot, ct); break; }
        }
        const pending = combat.getFlag(MODULE_ID, "pending") ?? [];
        const keep = [];
        for (const p of pending) {
            if (p.owner !== ct.actor.uuid) { keep.push(p); continue; }
            if (p.turns > 1) { keep.push({ ...p, turns: p.turns - 1 }); continue; }
            await landPending(p, combat);
        }
        if (keep.length !== pending.length || keep.some((p, i) => p.turns !== pending[i]?.turns)) await combat.update({ [flagKey("pending")]: keep }, quietOpts());
        for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) {
            const owner = actorFrom(z.owner), lv = lvOf(owner);
            if (!zoneHas(z, ct, lv)) continue;
            if (M.zoneSpec(z.slug, lv, z.size).when === "start") await zoneTick(z, ct);
            if (z.slug === "liquid-ground" && lv >= 9 && ct.actor.itemTypes.condition.some((c) => c.slug === "immobilized") && !isAlly(ct, owner)) {
                const { lines } = await resolve({ actor: owner, tokens: [ct], title: "Liquid Ground squeeze", damage: `(${M.dice.D(lv)}d6)[bludgeoning]` });
                await card(owner, `Liquid Ground squeezes ${ct.name} (no save)`, lines);
            }
        }
    }
    // expiry: zones, minions; iron loss fades by 1 each minute
    const zones = combat.getFlag(MODULE_ID, "zones") ?? [];
    const live = zones.filter((z) => z.until > now);
    for (const z of zones.filter((x) => !live.includes(x))) if (z.region) await scene.regions.get(z.region)?.delete();
    if (live.length !== zones.length) await combat.update({ [flagKey("zones")]: live }, quietOpts());
    const expired = scene.tokens.filter((t) => (t.getFlag(MODULE_ID, "until") ?? Infinity) <= now);
    if (expired.length) await scene.deleteEmbeddedDocuments("Token", expired.map((t) => t.id));
    for (const t of scene.tokens) {
        const iron = effectOn(t.actor, "Effect: Iron Loss");
        if (!iron) continue;
        const at = iron.getFlag(MODULE_ID, "raisedAt") ?? now;
        if (now - at >= 60) {
            const n = (iron.system.badge?.value ?? 1) - 1;
            if (n <= 0) await iron.delete();
            else await iron.update({ "system.badge.value": n, [`flags.${MODULE_ID}.raisedAt`]: now });
        }
    }
    if (zones.some((z) => z.slug === "fog-puppets")) await refreshFog(combat);
    await runTimers(combat, scene, { now });
    await expireShots(scene);
}

/* ==================================================================== */
/* Chat buttons                                                          */
/* ==================================================================== */

/** Buttons a module card carries (flags.auto): who may press each one. */
export function autoButtons(message, button) {
    const out = [];
    for (const a of message.getFlag(MODULE_ID, "auto") ?? []) {
        const ok = a.who === "gm" ? game.user.isGM : a.who?.startsWith("owner:") ? game.user.isGM || fromUuidSync(a.who.slice(6))?.isOwner : true;
        if (!ok) continue;
        out.push(button(a.label, async () => {
            const extra = a.targets ? { targetIds: targetsNow().map((t) => t.id) } : {};
            if (a.pick === "square") {
                // the GM's explicit choice when it isn't known which token left the map
                const chosen = game.user.isGM ? (canvas.tokens?.controlled ?? []).filter((t) => t.actor?.uuid === a.args?.actorUuid) : [];
                if (chosen.length === 1) {
                    extra.tokenUuid = chosen[0].document.uuid;
                    const sc = a.op === "reform" ? actorFrom(a.args.actorUuid)?.getFlag(MODULE_ID, "undyingRemnant")?.scattered : null;
                    if (sc && !sc.token && !(sc.candidates ?? []).some((c) => c.token === extra.tokenUuid)) {
                        extra.placed = !!(await foundry.applications.api.DialogV2.confirm({ window: { title: "Undying Remnant" }, content: `<p>There's no record of where ${esc(chosen[0].name)} was when it scattered. Is the selected token on that square, at that elevation and level now? It reforms within 30 feet of it, visible to everyone.</p>`, rejectClose: false }));
                        if (!extra.placed) return;
                    }
                }
                const p = await pickPoint(a.label, { square: true });
                if (!p) return;
                extra.point = p;
                extra.sceneId = canvas.scene?.id ?? null;
                extra.levelId = canvas.level?.id ?? null;
            } else if (a.pick === "seeking") {
                const r = await pickSeeking(a.args);
                if (!r) return;
                Object.assign(extra, r);
            } else if (a.pick) {
                const conditions = await pickConditions(actorFrom(a.args.actorUuid), { multi: a.pick === "conditions" });
                if (!conditions) return;
                extra.conditions = conditions;
            }
            run(a.op, { ...a.args, ...extra });
        }));
    }
    return out;
}

/** Pick one (or several) of an actor's conditions: [{ slug, value }], or null if cancelled. */
async function pickConditions(actor, { multi = false } = {}) {
    const list = (actor?.itemTypes.condition ?? []).filter((c) => !c.isLocked && c.active !== false);
    if (!list.length) { ui.notifications.warn(actor?.name ? `${actor.name} has no conditions to pass on.` : "You have no conditions to pass on."); return null; }
    const rows = list.map((c, i) => `<div class="form-group"><label><input type="${multi ? "checkbox" : "radio"}" name="${multi ? `c${i}` : "c"}" value="${i}" ${i === 0 && !multi ? "checked" : ""}> ${esc(c.name)}</label></div>`).join("");
    const r = await promptForm(multi ? "Conditions to share" : "Condition to pass on", rows);
    if (!r) return null;
    const picked = multi ? list.filter((_, i) => r[`c${i}`]) : [list[Number(r.c)]].filter(Boolean);
    return picked.map((c) => ({ slug: c.slug, value: c.value ?? 1 }));
}

/** Ask for a point on the canvas (a grid point for a burst, or the square under the cursor). */
export function pickPoint(prompt, { square = false, w = 1, h = 1 } = {}) {
    return new Promise((resolve) => {
        ui.notifications.info(`${prompt} (right-click to cancel)`);
        const stage = canvas.stage;
        const done = (p) => { stage.off("pointerdown", down); resolve(p); };
        const down = (ev) => {
            if (ev.button === 2) return done(null);
            const pos = ev.getLocalPosition(canvas.tokens);
            const g = canvas.grid.size;
            // (round 35) a footprint larger than a square is centred on the click
            if (square && (w > 1 || h > 1)) { const p = P.spotAt(pos.x, pos.y, g, w, h); return done({ x: p.x, y: p.y }); }
            if (square) return done({ x: Math.floor(pos.x / g), y: Math.floor(pos.y / g) });
            return done({ x: Math.round(pos.x / g), y: Math.round(pos.y / g) });
        };
        stage.on("pointerdown", down);
    });
}
/** A burst's centre: the targeted creature's corner if one is targeted, else a click. */
async function burstCentre(prompt) {
    const t = targetsNow()[0];
    if (t) { const s = sq(t); return { x: s.x + Math.floor(s.w / 2), y: s.y + Math.floor(s.h / 2) }; }
    return pickPoint(prompt);
}

/** (12-19) A dialog form's values with checkboxes as booleans: FormData entries give unchecked boxes as the string "false", which
 *  is truthy (Meteor's open-sky/indoors/wide and the resolver's degree boxes read every box as ticked). */
function formValues(form) {
    const out = Object.fromEntries(new foundry.applications.ux.FormDataExtended(form).entries());
    for (const el of form.querySelectorAll('input[type="checkbox"][name]')) out[el.name] = el.checked;
    return out;
}
async function promptForm(title, html, { width = null, render = null } = {}) {
    return foundry.applications.api.DialogV2.prompt({
        window: { title }, ...(width ? { position: { width } } : {}), content: html, ok: { label: "OK", callback: (_e, b) => formValues(b.form) }, rejectClose: false,
        ...(render ? { render: (_e, dialog) => render(dialog.element) } : {}),
    });
}

/** (12-17 book) "choose a 20-foot or 30-foot …": ask which size when there's more than one. */
async function pickSize(title, sizes, extra = "") {
    if (sizes.length < 2 && !extra) return { size: sizes[0] };
    const r = await promptForm(title, `<div class="form-group"><label>Size</label><select name="size">${sizes.map((n) => `<option value="${n}">${n} ft</option>`).join("")}</select></div>${extra}`);
    return r ? { ...r, size: Number(r.size ?? sizes[0]) } : null;
}

/** Store dialogs (Card Storage's deck, Phase Store's blows, Paper Seal's papers). */
async function editStore(actor, key, { label, max, fields, item = null, messageId = null }) {
    const list = storeOwner(actor).getFlag(MODULE_ID, key) ?? [];
    // (12-19, Astra round 20) a paid surge blow is shown locked (keep or discard); it goes back as a reference, so it keeps its dice
    const rows = Array.from({ length: max }, (_, i) => list[i]?.surge ? `<div class="form-group"><label>${i + 1}</label><span>${esc(list[i].where)}: surge blow (${esc(list[i].dice)}, paid)</span><label><input type="checkbox" name="discard${i}"> discard</label></div>` : `<div class="form-group"><label>${i + 1}</label>${fields.map((f) => f.options ? `<select name="${f.name}${i}">${f.options.map((o) => `<option value="${o}" ${list[i]?.[f.name] == o ? "selected" : ""}>${o}</option>`).join("")}</select>` : `<input type="text" name="${f.name}${i}" placeholder="${f.placeholder ?? ""}" value="${esc(list[i]?.[f.name] ?? "")}">`).join("")}</div>`).join("");
    const r = await promptForm(label, `<p>Leave a row's name empty to free it.</p>${rows}`);
    if (!r) return;
    // (round 23) the Act may have changed while the editor was open: nothing is written (the GM checks the card again)
    { const g = actGate(actor, item); if (g) return ui.notifications.warn(`${label}: ${g} Nothing was changed.`); }
    const out = [];
    for (let i = 0; i < max; i++) {
        if (list[i]?.surge) { if (!r[`discard${i}`]) out.push({ keep: i, where: list[i].where }); continue; }
        const e = Object.fromEntries(fields.map((f) => [f.name, r[`${f.name}${i}`]])); if (e[fields[0].name]) out.push(e);
    }
    run("store", { actorUuid: actor.uuid, messageId, key, entries: out });
}
async function pickStored(actor, key, label, show) {
    const list = storeOwner(actor).getFlag(MODULE_ID, key) ?? [];
    if (!list.length) { ui.notifications.warn(`${label}: nothing stored.`); return null; }
    const r = await promptForm(label, `<div class="form-group"><select name="i">${list.map((e, i) => `<option value="${i}">${esc(show(e))}</option>`).join("")}</select></div>`);
    if (!r) return null;
    const i = Number(r.i);
    return { index: i, entry: list[i] };
}

/** Buttons for a Stand Ability's chat card. */
export function abilityButtons(item, actor, button, message = null) {
    const lv = lvOf(actor), slug = item.system.slug, out = [];
    // (12-19, Astra S4) the card's id: its buttons and its Spend button share one payment
    const A = { actorUuid: actor.uuid, messageId: message?.id ?? null };
    const T = () => targetsNow().map((t) => t.id);
    const add = (label, fn, at = 1) => { if (lv >= at) out.push(button(label, fn)); };
    // (12-19, round 21) an evolving stand's card from an Act that isn't current: one note button instead of its actions
    const gate = actGate(actor, item);
    if (gate) return [button("Not the current Act (Switch Acts first)", () => ui.notifications.warn(gate))];
    // (round 26) shared by the parent card and its action card on either sheet
    const hangButton = () => {
        add("Hang shots (click up to 2 squares)", async () => {
            const points = [];
            const hg = M.hangingGuard(lv), hr = hg ? abilityFt(actor, hg.range) : 5;
            for (let i = 0; i < 2; i++) { const p = await pickPoint(`Click hanging shot ${i + 1} of 2's square, ${hr === 5 ? "adjacent to you or your stand" : `within ${hr} ft of you or your stand`}${i ? " (right-click to stop at one)" : ""}`, { square: true }); if (!p) break; points.push(p); }
            if (points.length) run("hangShots", { ...A, points });
        }, 9);
    };
    /** (round 33) a button that posts one of this ability's action cards from the same sheet */
    const actionCard = (actionSlug, label, at = 1) => {
        const it = actor?.items?.find?.((i) => i.system?.slug === actionSlug);
        if (it) add(`Use ${label}… (posts its card)`, async () => { await it.toMessage(); }, at);
    };
    const volleyButtons = () => {
        add(`Slow volley at target (surge; lands next turn, ${M.volleyDice(lv)}d6)`, () => run("slowVolley", { ...A, targetIds: T(), pay: true }), 5);
        add(`Split volley at 2 targets (surge; lands next turn, ${M.volleyDice(lv, true)}d6 each, no slowing)`, () => run("slowVolley", { ...A, targetIds: T(), split: true, pay: true }), 17);
    };
    // (round 32) Teleport Object's uses, on its own card and on Grid Teleport's
    const teleportButtons = () => {
        add(`Drop a loose object on target (basic Reflex, ${M.fallingObjectDice(lv)}d6)`, () => run("teleportObject", { ...A, targetIds: T(), mode: "drop" }));
        add("Wrench away target's held object (Reflex)", () => run("teleportObject", { ...A, targetIds: T(), mode: "wrench" }), 5);
        add("Teleport yourself within the grid", () => run("teleportObject", { ...A, targetIds: [], mode: "self" }), 13);
        add("Teleport target creature within the grid (Will)", () => run("teleportObject", { ...A, targetIds: T(), mode: "creature" }), 17);
    };
    const pullButtons = () => {
        add("Pull target toward the stand", () => run("pull", { ...A, targetIds: T(), mode: "foe" }));
        add("Pull yourself to the stand", () => run("pull", { ...A, mode: "self" }));
        add("Pull a willing ally (no save)", () => run("pull", { ...A, targetIds: T(), mode: "ally" }), 9);
    };
    switch (slug) {
        // group 2
        case "slow-shot":
            add("Hold my last shot (lands next turn)", () => run("slowShot", { ...A, targetIds: T() }));
            volleyButtons();
            hangButton();
            // (round 33) the parent's other moves open their own cards (their own Resolve), instead of a mixed Resolve here
            actionCard("slow-shot-slowed-shot", "Slowed Shot"); actionCard("slow-shot-covering-shot", "Covering Shot");
            break;
        // (round 32) the standalone Volley card: the same delayed volley (lands at the start of your next turn), paid once per card
        case "slow-shot-volley":
            volleyButtons();
            break;
        case "meteor-call":
            add("Call a meteor", async () => {
                const sizes = lv >= 5 ? `<select name="size"><option value="5">5-ft square</option><option value="10">10-ft burst</option><option value="20">20-ft burst</option></select>` : `<input type="hidden" name="size" value="5">5-ft square`;
                const r = await promptForm("Meteor Call", `<div class="form-group"><label>Size</label>${sizes}</div><div class="form-group"><label>Open sky</label><input type="checkbox" name="openSky"></div><div class="form-group"><label>Indoors (lands a turn later)</label><input type="checkbox" name="indoors"></div>${lv >= 9 ? `<div class="form-group"><label>Follow the targeted (marked) creature</label><input type="checkbox" name="follow"></div>` : ""}`);
                if (!r) return;
                const size = Number(r.size);
                const point = size === 5 ? await (async () => { const t = targetsNow()[0]; return t ? { x: sq(t).x, y: sq(t).y } : pickPoint("Click the square", { square: true }); })() : await burstCentre("Click the burst's centre");
                if (!point) return;
                run("meteor", { ...A, point, size, openSky: !!r.openSky, indoors: !!r.indoors, follow: r.follow ? targetsNow()[0]?.id : null });
            });
            add("Meteor surge (lands now)", async () => {
                const wide = lv >= 13 ? `<div class="form-group"><label>Wider burst (15 ft, 20 ft open sky)</label><input type="checkbox" name="wide" checked></div>` : "";
                const r = await promptForm("Meteor surge", `<div class="form-group"><label>Open sky</label><input type="checkbox" name="openSky"></div>${wide}`);
                if (!r || !(await spendPoint(actor, 1, A.messageId))) return;
                const point = await burstCentre("Click the burst's centre");
                if (point) run("meteor", { ...A, point, size: 10, openSky: !!r.openSky, surge: true, wide: !!r.wide });
            }, 5);
            break;
        case "time-stop": {
            const r = actor.getResource?.("time-stop");
            if (actor.getFlag(MODULE_ID, "timeStop")) add("Time resumes", () => run("timeStop", { ...A, mode: "resume" }));
            else {
                add(`Stop time (${r?.value ?? 0}/${r?.max ?? 0} charges)`, () => run("timeStop", { ...A, mode: "stop" }));
                add("Stop time (surge)", () => run("timeStop", { ...A, mode: "surge" }), 5);
            }
            add("Charges back (10 min rest)", () => run("timeStop", { ...A, mode: "refill" }));
            break;
        }
        // (12-19, Astra round 14) the separate Bomb Touch actions carry the same buttons as the parent, and no generic resolver
        case "bomb-touch":
        case "bomb-touch-detonate":
        case "bomb-touch-killer-queens-touch":
        case "bomb-touch-surge-creature-bomb":
        case "bomb-touch-detonate-creature":
        case "bomb-touch-surge-seeking-bomb": {
            const all = slug === "bomb-touch", is = (s) => all || slug === s;
            const detonate = async (allAtOnce) => { const spare = await pickDetonateSpares(actor, lv, allAtOnce); if (spare) run("bombDetonate", { ...A, which: "object", all: allAtOnce, spareIds: spare.spareIds, seen: spare.seen, seenCounts: spare.seenCounts }); };
            if (all) add("Arm a bomb (click its square)", async () => { const r = await pickSize("Bomb burst", M.bomb(lv).bursts); if (!r) return; const p = await pickPoint("Click the armed object's square", { square: true }); if (p) run("bombArm", { ...A, point: p, burst: r.size }); });
            if (is("bomb-touch-detonate")) { add("Detonate", () => detonate(false)); add("Detonate every bomb at once", () => detonate(true), 17); }
            if (is("bomb-touch-killer-queens-touch")) add("Touch: detonate target (after a hit)", () => run("bombDetonate", { ...A, which: "touch", touchIds: T() }));
            if (is("bomb-touch-surge-creature-bomb")) add("Arm targeted creature (surge)", () => run("bombArm", { ...A, creature: true, targetIds: T() }), 5);
            if (is("bomb-touch-detonate-creature")) add("Detonate armed creature", async () => { const ids = await pickArmedCreature(actor); if (ids) run("bombDetonate", { ...A, which: "creature", creatureIds: ids }); }, 5);
            if (is("bomb-touch-surge-seeking-bomb")) add("Seeking bomb (surge)", async () => { const r = await pickSize("Seeking bomb burst", M.bomb(lv).bursts); if (r) run("seekingRelease", { ...A, burst: r.size }); }, 13);
            break;
        }
        case "loop":
            add("Plant the bomb in targeted ally", () => run("loopPlant", { ...A, targetIds: T() }));
            break;
        // group 3
        // (12-19, round-20 button pass) each action's own card gets the same dedicated handler as the parent, on both sheets
        // (12-19, round 21) type actions
        case "vessel":
        case "living-vessel":
        case "living-vessel-feature": {
            const pick = async (move) => {
                const u = typeUser(actor), held = (u.items ?? []).filter((i) => ["weapon", "shield", "equipment", "backpack", "consumable", "treasure"].includes(i.type) && (i.isHeld || i.isEquipped));
                const vt = move ? targetsNow().find((t) => t.actor?.type === "vehicle") : null;
                const r = await promptForm(move ? "Living Vessel: the new vessel" : "Vessel: bind the stand (today)", `${vt ? `<p>Targeted vehicle: ${esc(vt.name)}</p><div class="form-group"><label><input type="checkbox" name="vehicle" checked> bind to the vehicle</label></div>` : ""}<div class="form-group"><label>Held item</label><select name="itemId"><option value="">(an object, named below)</option>${held.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join("")}</select></div><div class="form-group"><label>Object</label><input name="name" placeholder="object you hold or touch"></div>`);
                if (r) run("vesselBind", { ...A, itemId: r.itemId || null, name: r.name, tokenId: vt && r.vehicle ? vt.id : null, move });
            };
            if (slug === "vessel") add("Bind the vessel (today)", () => pick(false));
            if (slug !== "vessel" || lv >= 13) add("Move into a new object or vehicle (Living Vessel)", () => pick(true), 13);
            break;
        }
        case "vessel-guard":
            add("Vessel Guard: the vessel takes the hit (reaction)", () => run("vesselGuard", { ...A }));
            break;
        case "worn-stand":
        case "worn-stand-feature":
            add(typeUser(actor)?.itemTypes?.effect?.some((e) => e.name === "Effect: Worn Stand") ? "Separate the stand (Worn Stand)" : "Merge with the stand (Worn Stand)", () => run("wornToggle", { ...A }));
            // (round 22) merged: your unarmed Strike rolls with the stand's prepared Strike (its attack modifier and damage)
            if (wornMerged(typeUser(actor))) {
                const ps = standPreparedStrike(actor);
                if (!ps) out.push(button("Unarmed Strike (merged): build the stand first", () => ui.notifications.warn("Worn Stand: your stand has no Strike yet (build it).")));
                else {
                    (ps.variants ?? []).slice(0, 3).forEach((v, i) => add(`Unarmed Strike (merged) ${v.label ?? ""}`.trim(), (ev) => mergedStrike(actor, (x) => x.variants[i].roll({ event: ev }))));
                    add("Merged Strike: damage", (ev) => mergedStrike(actor, (x) => x.damage({ event: ev })));
                    add("Merged Strike: critical", (ev) => mergedStrike(actor, (x) => x.critical({ event: ev })));
                }
            }
            break;
        case "switch-acts":
        case "evolving-stand": {
            const u = typeUser(actor), acts = actsOf(u);
            if (acts.length >= 2) add(`Switch Acts (now ${ACT_NAME[currentAct(u)]})`, async () => {
                const r = await promptForm("Switch Acts", `<div class="form-group"><select name="act">${acts.filter((a) => a.act !== currentAct(u)).map((a) => `<option value="${a.act}">${ACT_NAME[a.act]}: ${esc(a.item.name)}</option>`).join("")}</select></div>`);
                if (r) run("switchAct", { ...A, act: Number(r.act) });
            });
            break;
        }
        case "possession":
        case "possession-feature":
        case "leave-host": {
            const inside = !!riderEffect(typeUser(actor));
            if (slug !== "leave-host" && !inside) add("Possess the targeted adjacent creature", async () => {
                const t = targetsNow()[0];
                const r = await promptForm("Possession", t ? `<p>${esc(t.name)}</p><div class="form-group"><label><input type="checkbox" name="willing"> it's willing (the GM confirms unless it's on your side)</label></div>` : `<p>No creature targeted: enter a held object.</p><div class="form-group"><input name="objectName" placeholder="held object"></div>`);
                if (r) run("possess", { ...A, targetIds: T(), willing: !!r.willing, objectName: r.objectName ?? "" });
            }, 7);
            if (slug === "leave-host" || inside) add("Leave the host (1 action)", () => run("leaveHost", { ...A }), 7);
            break;
        }
        case "pain-link":
        case "pain-link-link":
        case "pain-link-surge":
        case "pain-link-surge-pain-flare":
            if (["pain-link", "pain-link-link"].includes(slug)) add("Link targeted creature", () => run("painLink", { ...A, targetIds: T() }));
            // (12-19, Astra round 20) the conditions passed on are the user's, from either sheet
            if (["pain-link", "pain-link-surge"].includes(slug)) add("Pass a condition to the host (surge)", async () => { const c = await pickConditions(linkUser(actor)); if (c) run("painTransfer", { ...A, targetIds: T(), conditions: c }); }, 5);
            if (["pain-link", "pain-link-surge-pain-flare"].includes(slug)) add("Pain Flare on the host (reaction)", () => run("painFlare", { ...A, targetIds: T() }), 5);
            break;
        case "shared-fate":
            add(`Share your wounds with target${lv >= 13 ? "(s)" : ""}`, () => run("woundShare", { ...A, targetIds: T() }));
            add("Share Conditions (surge)", async () => { const c = await pickConditions(actor, { multi: true }); if (c) run("woundShare", { ...A, targetIds: T(), surge: true, conditions: c }); }, 5);
            add("Deep Share", () => run("woundShare", { ...A, targetIds: T(), deep: true }), 17);
            break;
        // group 4
        case "iron-blood":
            add("Iron Blood at target", () => run("ironBlood", { ...A, targetIds: T() }));
            add("Iron Blood surge", () => run("ironBlood", { ...A, targetIds: T(), surge: true }), 5);
            break;
        case "lucky-break":
            add("Bad luck +1 on target (hit)", () => run("luck", { ...A, targetIds: T(), kind: "bad", points: 1 }));
            add("Bad luck +2 (critical hit)", () => run("luck", { ...A, targetIds: T(), kind: "bad", points: 2 }));
            add("Luck +1 on targeted ally", () => run("luck", { ...A, targetIds: T(), kind: "good", points: 1 }));
            break;
        case "puppet-marks":
            add(`Mark ${lv >= 9 ? "two limbs" : "a limb"} (after a hit)`, () => run("puppetMark", { ...A, targetIds: T(), limbs: lv >= 9 ? 2 : 1 }));
            add("Wrench target", () => run("wrench", { ...A, targetIds: T() }));
            break;
        case "duplicate":
            add("Sticker on target", async () => {
                const r = await promptForm("Duplicate: sticker", `<div class="form-group"><label>Part</label><select name="part"><option value="none">no limb (just the sticker)</option><option value="hands">hands (enemy: clumsy)</option><option value="arms">arms (enemy: enfeebled)</option><option value="legs">legs (enemy: –Speed)</option><option value="limb">limb on you or an ally (quickened)</option><option value="other">head, eyes, ears… (±1 by hand)</option></select></div>`);
                if (r) run("sticker", { ...A, targetIds: T(), part: r.part });
            });
            add("Duplicate-body sticker (surge)", () => run("sticker", { ...A, targetIds: T(), part: "body", surge: true }), 5);
            add("Reunion now (targeted)", () => run("reunion", { ...A, targetIds: T() }));
            break;
        // (12-19, button pass; Astra round 18) the parent card and each action's own card share these handlers, on both sheets
        case "card-storage":
        case "card-storage-store-or-draw":
        case "card-storage-flick-a-card":
        case "card-storage-card-burst": {
            const cap = M.cardCap(lv), bulks = ["L", "1", "2", "3", "4", "6", "12"].filter((b) => bulkFits(b, lv));
            if (["card-storage", "card-storage-store-or-draw"].includes(slug)) add("Deck (store / pull out)", () => editStore(actor, "deck", { label: `Card Storage (cap ${cap} Bulk)`, max: 4, item, messageId: A.messageId, fields: [{ name: "name", placeholder: "object" }, { name: "bulk", options: bulks }] }));
            if (["card-storage", "card-storage-flick-a-card"].includes(slug)) add("Flick a card at target", async () => { const p = await pickStored(actor, "deck", "Which card?", (e) => `${e.name} (Bulk ${e.bulk}: ${M.cardDamage(e.bulk)})`); if (p) run("cardFlick", { ...A, targetIds: T(), ...p }); });
            if (["card-storage", "card-storage-card-burst"].includes(slug)) add("Card Burst at target (surge)", async () => { const p = await pickStored(actor, "deck", "Which card?", (e) => e.name); if (p) run("cardFlick", { ...A, targetIds: T(), ...p, surge: true }); }, 9);
            break;
        }
        case "phase-store":
        case "phase-store-store-a-blow":
        case "phase-store-surge-blow": {
            const showBlow = (e) => (e.surge ? `${e.where}: surge blow` : `${e.where}: ${e.dice} ${e.type}`);
            if (slug !== "phase-store-surge-blow") add("Stored blows", () => editStore(actor, "phase", { label: "Phase Store", max: lv >= 17 ? 2 : 1, item, messageId: A.messageId, fields: [{ name: "where", placeholder: "object or surface" }, { name: "dice", placeholder: "weapon dice, e.g. 2d8" }, { name: "type", options: ["bludgeoning", "piercing", "slashing", "force"] }] }));
            if (slug === "phase-store-surge-blow") add("Store a surge blow (surge)", async () => { const r = await promptForm("Surge Blow: where?", `<div class="form-group"><input name="where" placeholder="object or surface"></div>`); if (r) run("phaseStoreSurge", { ...A, where: r.where || "an object" }); }, 5);
            add("Release on target", async () => { const p = await pickStored(actor, "phase", "Which blow?", showBlow); if (p) run("phaseRelease", { ...A, targetIds: T(), ...p }); });
            break;
        }
        // (round 28) their own controls (the generic Resolve read them wrong and never charged)
        // (round 31) Teleport Object: one button per use it has reached, each with its own save and damage (never one mixed Resolve)
        case "grid-teleport-teleport-object":
        case "grid-teleport":
            teleportButtons();
            break;
        // (round 32) the standalone Erased Moment card pays through the shared per-combat count (free first use from 9th)
        case "time-skip-skip":
            add(`Skip (${game.combat?.started ? "1 Stand Point, once per combat" : "free outside combat"}${lv >= 9 && game.combat?.started ? "; target the creature you skipped" : ""})`, () => run("skip", { ...A, targetIds: T() }));
            break;
        case "time-skip-erased-moment":
            add(`Erased Moment: pay${!game.combat?.started ? " (free outside combat)" : lv >= 9 ? " (first each combat free)" : " (1 Stand Point)"}`, () => run("freeUse", { ...A, key: "erased-moment", label: "Erased Moment" }));
            break;
        case "flesh-spray-surge-manipulate-body":
            add("Manipulate Body on target (1 Stand Point)", () => run("manipulateBody", { ...A, targetIds: T() }));
            break;
        case "flesh-spray-surge-seal":
            add("Seal target's eyes or mouth (1 Stand Point)", async () => {
                const r = await promptForm("Seal", `<div class="form-group"><label>Seal its</label><select name="part"><option value="eyes">Eyes (blinded)</option><option value="mouth">Mouth (it can't speak)</option></select></div><p style="font-size:var(--font-size-12)">Reflex: 1 round on a failure, 2 rounds on a critical failure.</p>`);
                if (r) run("fleshSeal", { ...A, targetIds: T(), part: r.part });
            });
            break;
        case "paper-seal-fold-away":
            add(`Fold Away up to ${lvOf(linkUser(actor) ?? actor) >= 17 ? 3 : 2} frightened targets (1 Stand Point)`, async () => {
                // (round 29) no token to measure from: a player asks the GM; the GM rules on the range
                let gmRuling = false;
                if (!sourceToken(linkUser(actor) ?? actor)) {
                    if (!game.user.isGM) return ui.notifications.warn(`Fold Away needs your stand's token (or yours) on the scene to measure ${abilityFt(actor, 30)} ft. Ask the GM.`);
                    gmRuling = await foundry.applications.api.DialogV2.confirm({ window: { title: "Fold Away" }, content: `<p>Neither the stand nor its user has a token on this scene, so the ${abilityFt(actor, 30)}-foot range can't be measured. Resolve it anyway (your ruling on range)?</p>` });
                    if (!gmRuling) return;
                }
                run("foldAway", { ...A, targetIds: T(), gmRuling });
            });
            break;
        case "paper-seal":
        case "paper-seal-seal":
        case "paper-seal-unfold":
            if (slug !== "paper-seal-unfold") add("Sealed papers", () => editStore(actor, "seals", { label: "Paper Seal", max: 6, item, messageId: A.messageId, fields: [{ name: "name", placeholder: "what's sealed" }, { name: "type", options: ["fire", "cold", "bludgeoning", "piercing", "slashing", "acid", "electricity", "sonic", "poison"] }] }));
            if (slug !== "paper-seal-seal") {
                add("Unfold at target(s)", async () => { const p = await pickStored(actor, "seals", "Which paper?", (e) => `${e.name} (${e.type})`); if (p) run("unfold", { ...A, targetIds: T(), ...p }); });
                add("Focused Unfold at one target", async () => { const p = await pickStored(actor, "seals", "Which paper?", (e) => `${e.name} (${e.type})`); if (p) run("unfold", { ...A, targetIds: T(), ...p, focused: true }); }, 9);
            }
            break;
        // (round 34) Time Skip's actions each have their own control and no mixed Resolve: Skip (shared once per combat, 1 point; from 9th
        // the creature you skipped, if targeted, is off-guard to your stand's Strikes), Erased Moment's payment, and links to the cards
        // with their own Resolve (Erased Moment's Strike, Foreseen Failure)
        case "time-skip":
            add(`Skip (${game.combat?.started ? "1 Stand Point, once per combat" : "free outside combat"}${lv >= 9 && game.combat?.started ? "; target the creature you skipped" : ""})`, () => run("skip", { ...A, targetIds: T() }));
            actionCard("time-skip-erased-moment", "Erased Moment", 5); actionCard("time-skip-foreseen-failure", "Foreseen Failure", 13);
            // (round 33) the parent card's own payment is Skip's: Erased Moment pays from the pool, never with (or as) this card's receipt
            add(`Erased-moment Strike${!game.combat?.started ? " (free outside combat)" : lv >= 9 ? " (first each combat free)" : ""}`, () => run("freeUse", { ...A, messageId: null, key: "erased-moment", label: "Erased-moment Strike" }), 5);
            break;
        case "accelerate":
            add("Quicken the stand (once per combat)", () => run("freeUse", { ...A, key: "accelerate-quicken", label: "Accelerate" }));
            add("Surge: quicken you and the stand", async () => { const r = await pickSize("Haste Surge", lv >= 9 ? [10, 20] : [10]); if (r) run("accelerateSurge", { ...A, size: r.size }); }, 5);
            break;
        // group 5
        // (round 32) the standalone Aging Gas card is the same aura (its zone math reads the level: drained +2 on a failure from 5th)
        case "aging-aging-gas":
        // (round 33) you or your stand releases the gas: the emanation follows whichever you choose (the card's sheet by default)
        case "aging": add("Gas aura (zone)", async () => { const fromStand = actor?.type !== "character"; const origin = isOneBody(actor) ? "" : `<div class="form-group"><label>Released by</label><select name="origin"><option value="user"${fromStand ? "" : " selected"}>you</option><option value="stand"${fromStand ? " selected" : ""}>your stand</option></select></div>`; const r = await pickSize("Aging Gas", M.zoneSpec("aging", lv).sizes, origin + (lv >= 17 ? `<div class="form-group"><label>Intensify</label><input type="checkbox" name="intense"></div>` : "")); if (r) run("zone", { ...A, slug: "aging", size: r.size, intense: !!r.intense, origin: r.origin ?? (fromStand ? "stand" : "user") }); }); add("End the aura", () => run("endZone", { ...A, slug: "aging" }));
            // (round 33) the parent card's other moves open their own cards (their own Resolve), instead of a mixed Resolve here
            if (slug === "aging") { actionCard("aging-withering-grip", "Withering Grip"); actionCard("aging-surge", "Surge", 5); }
            break;
        case "mold": add("Release mold (zone)", () => run("zone", { ...A, slug: "mold" })); add("End the mold", () => run("endZone", { ...A, slug: "mold" })); break;
        case "false-sun": add("Rise as a sun (zone)", () => run("zone", { ...A, slug: "false-sun" })); add("Set the sun", () => run("endZone", { ...A, slug: "false-sun" })); break;
        case "rage-field":
            add("Spread the field (zone)", async () => { const p = await burstCentre("Click the field's centre"); if (!p) return; const r = await pickSize("Rage Field", M.zoneSpec("rage-field", lv).sizes); if (r) run("zone", { ...A, slug: "rage-field", point: p, size: r.size }); });
            add("End the field", () => run("endZone", { ...A, slug: "rage-field" }));
            add("Surge (first each combat free)", () => run("freeUse", { ...A, key: "rage-field-surge", label: "Rage Field surge" }), 17);
            break;
        case "liquid-ground":
            add("Liquefy (zone)", async () => { const p = await burstCentre("Click the burst's centre (touching you or your stand)"); if (p) run("zone", { ...A, slug: "liquid-ground", point: p }); });
            add("Contact breaks (end)", () => run("endZone", { ...A, slug: "liquid-ground" }));
            break;
        case "virus":
            add("Lingering virus (zone)", async () => { const p = await burstCentre("Click the burst's centre"); if (!p) return; const r = await pickSize("Lingering virus", M.zoneSpec("virus", lv).sizes); if (r) run("zone", { ...A, slug: "virus", point: p, size: r.size }); });
            add("Kill the virus (all)", () => run("endZone", { ...A, slug: "virus" }), 13);
            break;
        case "fog-puppets":
            add("Fog (zone)", async () => { const p = await burstCentre("Click the fog's centre"); if (!p) return; const r = await pickSize("Fog", M.zoneSpec("fog-puppets", lv).sizes); if (r) run("zone", { ...A, slug: "fog-puppets", point: p, size: r.size }); });
            add("Clear the fog", () => run("endZone", { ...A, slug: "fog-puppets" }));
            break;
        // group 6
        case "wish-golems": add("Shape a golem", () => run("spawn", { ...A, kind: "wish-golem" })); add("Dismiss golems", () => run("dismiss", { ...A, kind: "wish-golem" })); break;
        case "invisible-dead": add("Raise a zombie", () => run("spawn", { ...A, kind: "invisible-dead" })); add("Dismiss zombies", () => run("dismiss", { ...A, kind: "invisible-dead" })); break;
        case "storybook": add("Pull out a character", () => run("spawn", { ...A, kind: "storybook" })); add("Close the book", () => run("dismiss", { ...A, kind: "storybook" })); break;
        case "life-giving": add("Make an animal", () => run("spawn", { ...A, kind: "life-giving" })); add("Dismiss animals", () => run("dismiss", { ...A, kind: "life-giving" })); break;
        // group 7
        case "erasure":
            pullButtons();
            break;
        // (round 26) the action cards carry their own controls (the user's and the stand's sheets): no generic Resolve there
        case "erasure-swipe":
            pullButtons();
            break;
        case "slow-shot-hanging-guard":
            hangButton();
            break;
        case "gravity-flip":
            add("Push everyone near you", () => run("push", A));
            break;
        // (12-19) Colony Overwhelm: 2 actions, a 10-ft burst (15 ft from 13th) within 30 ft of the stand, allies included, the stand's
        // Strike damage with a basic Reflex save; one attack toward the shared multiple attack penalty, which the save ignores
        case "overwhelm-burst":
            add(`Overwhelm (${lv >= 13 ? 15 : 10}-ft burst, allies included)`, async () => {
                // (12-19, Astra P5) the range is measured from the stand's own token; without one only the GM can rule on it
                // (12-19, Astra round 2 P5) a real stand first: a missing or unresolved link never falls back to the character
                const stand = resolvedStand(actor);
                if (!stand) return ui.notifications.warn("Overwhelm needs a linked stand: this character's stand link is missing or doesn't resolve. Relink the stand first.");
                let gmRuling = false;
                // (round 22) merged (Worn Stand): measured from the user's space
                if (!standSource(actor)) {
                    if (!game.user.isGM) return ui.notifications.warn(`Overwhelm needs your stand's token on the scene (its burst is centred within ${abilityFt(actor, 30)} feet of the stand). Ask the GM.`);
                    gmRuling = await foundry.applications.api.DialogV2.confirm({ window: { title: "Overwhelm" }, content: `<p>The stand has no token on this scene, so the ${abilityFt(actor, 30)}-foot range can't be measured. Resolve it anyway (your ruling on range)?</p>` });
                    if (!gmRuling) return;
                }
                const point = await burstCentre(`Click the burst's centre (within ${abilityFt(actor, 30)} ft of ${wornMerged(typeUser(actor)) ? "you: your stand is merged" : "your stand"})`);
                if (point) run("overwhelm", { ...A, point, gmRuling });
            }, 7);
            break;
        case "ice-armor":
            add("Freeze the air (surge)", () => run("freezeAir", A), 5);
            break;
        // (12-19, Astra/crew review) Restore's Surge: two exclusive rolls for the same 2 actions and 1 Stand Point. The card's own
        // "Spend 1 Stand Point" button pays (once per card); these only roll, so paying never happens twice.
        case "restore-surge": {
            const heal = async (formula, label, max) => {
                const T = targetsNow();
                const user = actor.type === "character" ? actor : userActor(actor), stand = user ? standActor(user) : actor;
                if (T.some((t) => t.actor && [user?.id, stand?.id, actor.id].includes(t.actor.id))) return ui.notifications.warn("Restore can't heal you or your stand.");
                if (T.length > max) return ui.notifications.warn(`${label}: at most ${max} target${max > 1 ? "s" : ""}.`);
                const roll = await rollDamage(formula);
                await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Restore: ${label}${T.length ? ` on ${esc(names(T))}` : ""} (choose one roll per Surge)` });
            };
            add(`Ranged heal, 30 ft (${M.restoreSurgeDice(lv)}d4)${lv >= 13 ? ", up to 2 creatures" : ""}`, () => heal(`{(${M.restoreSurgeDice(lv)}d4)[healing]}`, "Surge", lv >= 13 ? 2 : 1));
            add(`Close Repair, touch (${M.mendDice(lv)}d6+1d4; keeps Mend Wound)`, () => heal(M.closeRepairFormula(lv), "Close Repair", 1));
            break;
        }
        case "restore-reassembling-strike":
            add("Hit: resolve Reassemble (Reflex, no extra actions)", () => resolveDialog(item, actor, { checks: [], damage: [] }));
            break;
    }
    // (0.5.3) every ability with a save or damage in the lines it has reached: resolve it on the targets
    const parsed = M.parseAbility(item.system.description?.value, lv);
    const ownResolver = ["time-skip", "time-skip-skip", "aging", "slow-shot", "aging-aging-gas", "grid-teleport", "slow-shot-volley", "grid-teleport-teleport-object", "flesh-spray-surge-manipulate-body", "flesh-spray-surge-seal", "paper-seal-fold-away", "slow-shot-hanging-guard", "erasure-swipe", "overwhelm-burst", "restore-surge", "bomb-touch", "bomb-touch-detonate", "bomb-touch-killer-queens-touch", "bomb-touch-surge-creature-bomb", "bomb-touch-detonate-creature", "bomb-touch-surge-seeking-bomb", "card-storage", "card-storage-flick-a-card", "card-storage-card-burst", "pain-link", "pain-link-link", "pain-link-surge", "pain-link-surge-pain-flare", "paper-seal", "paper-seal-seal", "paper-seal-unfold", "phase-store", "phase-store-store-a-blow", "phase-store-surge-blow", "possession", "possession-feature"];  // (12-19) its own button already rolls the save and damage
    if ((parsed.checks.length || parsed.damage.length) && !ownResolver.includes(item.system.slug)) out.push(button(item.system.slug === "bizarre-trick" ? "Resolve Brute Force…" : "Resolve on targets…", () => resolveDialog(item, actor, parsed, message)));
    return out;
}

/* ==================================================================== */
/* Resolve on targets (0.5.3): any ability's save, damage and conditions  */
/* ==================================================================== */

/** A damage formula from an ability's text, with the actor's numbers in: "{(6)d6[piercing],…}" → a DamageRoll formula. */
function damageFormula(body, actor) {
    const data = actor.getRollData();
    const parts = M.damageParts(body).map(({ formula, type }) => {
        let f = Roll.replaceFormulaData(formula, data, { missing: "0" });
        // work the arithmetic out (dice counts like (2*ceil(13/2))d6, flat sums): innermost plain groups first
        for (let i = 0, prev = null; i < 20 && prev !== f; i++) {
            prev = f;
            f = f.replace(/(floor|ceil|max|min|round|abs)?\(([0-9+\-*/., ]*)\)/g, (m) => String(Math.floor(Roll.safeEval(m) * 1000) / 1000));
        }
        return `(${f})[${type}]`;
    });
    return parts.length > 1 ? `{${parts.join(",")}}` : parts[0];
}
const TIMER_CHOICES = [["", "no timer (by hand)"], ["end-turn", "until the end of this turn"], ["end-own", "until the end of its turn"], ["start-user", "for 1 round / until the start of your next turn"], ["rounds2", "for 2 rounds"], ["end-user", "until the end of your next turn"], ["minute", "for 1 minute"]];
const DEGREE_LABEL = { 3: "Crit. success", 2: "Success", 1: "Failure", 0: "Crit. failure", hit: "Hit", crit: "Critical hit" };
const VALUED = new Set(["clumsy", "doomed", "drained", "dying", "enfeebled", "frightened", "sickened", "slowed", "stunned", "stupefied", "wounded"]);
/** "(9d6)[slashing]" / "{(2d6+3)[bludgeoning],(1d6)[fire]}" as a reader sees it: "9d6 slashing", "2d6+3 bludgeoning + 1d6 fire" */
const readable = (f) => { const parts = [...String(f).matchAll(/\(?([^()[\],{}]+)\)?\[([^\]]+)\]/g)].map(([, d, t]) => `${d} ${t.replace("persistent,", "persistent ")}`); return parts.length && !parts.some((p) => /^d/.test(p)) ? parts.join(" + ") : String(f); };
/** (12-19, Astra review) The resolver: a save and damage from the reached lines, and every condition the text applies with the degrees
 *  it applies on (ticked from the text, editable), its value and its duration. Conditions the text only removes, prevents or
 *  mentions are listed as links and never applied. Allies can be skipped; immune creatures are never given a condition. */
/** (12-19, Astra round 5) whose first use it is: the user, for the user's own card and the stand's mirror alike */
const firstUseOwner = (actor) => (actor?.type === "character" ? actor : userActor(actor) ?? actor);
/** The first-use state of an ability card for its actor (Pull Across): { key, available, free } or null */
export function firstUseOf(item, actor, messageId = null) {
    const key = M.firstUseKey(item?.system?.description?.value);
    if (!key) return null;
    const owner = firstUseOwner(actor);
    return { key, owner, ...M.firstUseState(owner?.getFlag(MODULE_ID, `firstUse.${key}`), game.combat?.id ?? null, messageId) };
}
/** (12-19, Astra round 13) Distance in feet from the user's stand token to a creature, counting elevation (null without a stand token),
 *  and the stand's reach (its Strikes' reach traits, 5 ft by default). */
function standReachTo(user, target) {
    // (round 22) merged (Worn Stand): the stand reaches from its user's space
    const stand = resolvedStand(user), st = stand ? (wornMerged(typeUser(user)) ? tokenOf(typeUser(user)) : tokenOf(stand)) : null, t = target?.document ?? target;
    const reach = Math.max(5, ...standStrikeTraits(stand).map((tr) => Number(tr.match(/^reach-(\d+)$/)?.[1] ?? 0)));
    if (!st || !t) return { stand, d: null, reach };
    const h = M.tokenDistance(sq(st), sq(t)), v = Math.abs((st.elevation ?? 0) - (t.elevation ?? 0));
    return { stand, d: v ? M.feetFor(Math.round(h / 5), Math.round(v / 5)) : h, reach };
}
async function resolveDialog(item, actor, parsed, message = null) {
    const T = targetsNow();
    if (!T.length) return ui.notifications.warn("Target the creatures first.");
    // (12-19, Astra rounds 12-13) Brute Force: one creature in the stand's reach, measured in 3D; the GM checks again before rolling
    let reachNote = "", reachCheck = null;
    if (item.system.slug === "bizarre-trick") {
        if (T.length !== 1) return ui.notifications.warn("Brute Force: target exactly one creature in your stand's reach.");
        const { stand, d, reach } = standReachTo(actor, T[0]);
        if (d !== null && d > reach) return ui.notifications.warn(`Brute Force: ${T[0].name} is ${d} feet from your stand (reach ${reach} feet).`);
        if (d === null) reachNote = `<p style="font-size:var(--font-size-12)">Your stand's token isn't on the scene, so its reach can't be measured: the GM is asked whether ${esc(T[0].name)} is within it before anything is rolled.</p>`;
        reachCheck = { standUuid: stand?.uuid ?? null, userUuid: actor.uuid };
    }
    const lv = lvOf(actor);
    // (12-19, Astra round 4) incapacitation comes with the chosen save (its traits:incapacitation), the same data as the card's inline check.
    // (12-19, Astra round 5) a first use (Pull Across) is one decision for the save, the stun and the price: available until a resolution
    // of the ability completes in this combat, for the user (parent card, action card and the stand's mirror share it)
    const fu = firstUseOf(item, actor, message?.id);
    const openCombat = game.combat?.id ?? null;
    const firstUse = !!fu, usedThisCombat = !!fu && !fu.available;
    // (12-19, Astra/crew review) Restore's Reassemble and Reassembling Strike: Reassemble's own outcomes plus its passives
    // (off-guard on a failure from 5th, clumsy 1 from 9th). The Strike resolves Reassemble on a hit with no extra actions.
    let outs, cubeNote = "", written = null;
    if (["restore-reassemble", "restore-reassembling-strike"].includes(item.system.slug)) {
        const src = item.system.slug === "restore-reassemble" ? item : (actor.items.find((i) => i.system.slug === "restore-reassemble") ?? userActor(actor)?.items.find((i) => i.system.slug === "restore-reassemble"));
        const html = src?.system.description?.value ?? item.system.description?.value;
        if (src !== item) parsed = M.parseAbility(html, lv);
        outs = M.mergeOutcomes(M.conditionOutcomes(html, lv), M.reassembleExtras(lv));
    } else if (item.system.slug === "disassemble-cube-a-part") {
        // (12-19, Astra P4) one part per use, then its Fortitude degrees; arms from 9th; the Price comes first
        const parts = M.cubeParts(lv);
        const pick = await promptForm("Cube a Part", `<p><strong>Price:</strong> the target must have touched you or your stand.</p><div class="form-group"><label>Part</label><select name="part">${parts.map((k) => `<option value="${k}">${esc(M.CUBE_PARTS[k].label)}</option>`).join("")}</select></div><ul style="font-size:var(--font-size-12);margin:4px 0">${parts.map((k) => `<li>${esc(M.CUBE_PARTS[k].detail)}</li>`).join("")}</ul>`);
        if (!pick) return;
        outs = M.cubeOutcomes(pick.part);
        written = M.cubeSentences(pick.part);
        cubeNote = pick.part === "legs" ? "Apply the Speed penalty by hand (–10 feet, or –20 on a critical failure)." : "";
    } else if (item.system.slug === "disassemble-surge") {
        // (12-19, Astra round 2 P4) the whole part lost: eyes, ears or throat; two parts from 17th; failure and critical failure
        const n = M.surgePartCount(lv);
        const sel = (name, first) => `<select name="${name}">${Object.entries(M.SURGE_PARTS).map(([k, p]) => `<option value="${k}" ${k === first ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select>`;
        const pick = await promptForm("Surge: lose a part", `<p><strong>Price:</strong> the target must have touched you or your stand. The Strike must hit first.</p>
            <div class="form-group"><label>Part</label>${sel("p1", "eyes")}</div>${n > 1 ? `<div class="form-group"><label>Second part</label>${sel("p2", "ears")}</div>` : ""}
            ${lv < 9 ? `<p style="font-size:var(--font-size-12)">Removing the throat makes this surge cost 2 actions before 9th level.</p>` : ""}`, { render: (el) => {
            // (12-19, Astra round 3 P4) a change that lands on the other picker's part moves that one to the first free part
            const a = el.querySelector('select[name="p1"]'), b = el.querySelector('select[name="p2"]');
            if (!a || !b) return;
            for (const [me, other] of [[a, b], [b, a]]) me.addEventListener("change", () => { if (other.value === me.value) other.value = M.otherPart(me.value); });
        } });
        if (!pick) return;
        const parts = [pick.p1, n > 1 ? pick.p2 : null].filter(Boolean);
        // (12-19, Astra round 3 P4) two whole parts from 17th: the same part twice isn't a choice
        if (!M.surgePartsOk(parts, lv)) return ui.notifications.warn("Pick two different parts.");
        outs = M.surgeOutcomes(parts);
        cubeNote = M.surgeNotes(parts, lv).join(" ");
    } else outs = M.conditionOutcomes(item.system.description?.value, lv);
    if (fu) outs = M.markFirstUse(outs, item.system.description?.value);
    const apply = outs.filter((o) => o.kind === "apply"), mention = outs.filter((o) => o.kind === "mention");
    const opt = (v, l, sel) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(l)}</option>`;
    const pickSave = firstUse ? parsed.checks.findIndex((c) => c.incap === !usedThisCombat) : -1;
    const firstPicked = firstUse && !usedThisCombat;
    const saves = parsed.checks.map((c, i) => opt(String(i), `${c.basic ? "basic " : ""}${c.save[0].toUpperCase()}${c.save.slice(1)}${c.incap ? (firstUse ? `, incapacitation (first use this combat${usedThisCombat ? (game.combat ? ": already used" : ": in a combat only") : ""})` : ", incapacitation") : ""}${c.level ? ` (${M.ordinal(c.level)}-level line)` : ""}`, pickSave >= 0 ? i === pickSave : i === parsed.checks.length - 1));
    const dmg = parsed.damage.map((d, i) => { let f; try { f = readable(damageFormula(d.formula, actor)); } catch { f = d.formula; } return opt(String(i), `${f}${d.level ? ` (${M.ordinal(d.level)}-level line)` : ""}`, i === parsed.damage.length - 1); });
    const saveDegrees = [0, 1, 2, 3];
    // (12-19, Astra P4) a card with a save resolves by save degrees; "when your Strike hits" is its prerequisite, not its degrees
    const strikeLike = !parsed.checks.length && apply.some((o) => o.degrees.some((d) => d === "hit" || d === "crit"));
    const cols = strikeLike ? ["hit", "crit"] : saveDegrees;
    const rows = apply.map((o, i) => {
        const deg = o.firstUse ? M.degreesFor(o, firstPicked) : o.degrees.length ? o.degrees : strikeLike ? ["hit", "crit"] : [1, 0];
        const val = VALUED.has(o.slug) ? `<input type="number" name="v${i}" value="${o.value}" min="1" max="4" style="width:3em">` : `<input type="hidden" name="v${i}" value="1">`;
        return `<tr><td style="font-weight:bold">${esc(o.slug)} ${val}</td>` +
            cols.map((d) => `<td style="text-align:center"><input type="checkbox" name="d${i}_${d}" ${deg.includes(d) ? "checked" : ""}></td>`).join("") + `</tr>` +
            `<tr><td colspan="${cols.length + 1}" style="padding-bottom:6px">Lasts: <select name="t${i}">${TIMER_CHOICES.map(([v, l]) => opt(v, l, v === (o.timer ?? ""))).join("")}</select></td></tr>`;
    }).join("");
    const mentionLinks = mention.length ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(mention.map((o) => `@UUID[Compendium.pf2e.conditionitems.Item.${o.id}]{${o.slug}${o.value > 1 ? ` ${o.value}` : ""}}`).join(", ")) : "";
    const choose = /\b(creatures you choose|foes|enemies|enemy)\b/i.test(item.system.description?.value ?? "") && !/allies included|including allies/i.test(item.system.description?.value ?? "");
    const html = `<p>${esc(item.name)} on: ${esc(names(T))}. DC ${standDC(actor)}.</p>${reachNote}
        <div class="form-group"><label>Save</label><select name="save">${opt("none", "no save")}${saves.join("")}</select></div>
        <div class="form-group"><label>Basic save (damage by degree)</label><input type="checkbox" name="basic" ${parsed.checks.at(-1)?.basic ? "checked" : ""}></div>
        <div class="form-group"><label>Damage</label><select name="damage">${opt("none", "no damage")}${dmg.join("")}</select></div>
        <div class="form-group"><label>Area damage (burst, cone, emanation, line)</label><input type="checkbox" name="area" ${M.isAreaText(item.system.description?.value) ? "checked" : ""}></div>
        <div class="form-group"><label>Or type the damage</label><input type="text" name="customDamage" placeholder="e.g. 2d6+4 bludgeoning" value=""></div>
        ${item.system.slug === "bizarre-trick" ? `<p style="font-size:var(--font-size-12)"><strong>Brute Force:</strong> type your Stand Ability's at-will damage above (from its card), basic Fortitude. Off-guard on a failure lasts until the end of this turn. On a critical failure, also push the creature 10 feet away from your stand by hand. Long Reach, Steady Hands and Snatch are done by hand; the same trick can't be used twice in one encounter.</p>` : ""}
        ${apply.length ? `<table style="width:100%;font-size:var(--font-size-12)"><tr><th style="text-align:left">Applies on</th>${cols.map((d) => `<th>${DEGREE_LABEL[d]}</th>`).join("")}</tr>${rows}</table>` : ""}
        ${(() => { const said = written ?? (fu ? M.firstUseRules(fu.key, lv, firstPicked) : null) ?? M.degreeSentences(item.system.description?.value); return said.length ? `<p class="stand-written" style="font-size:var(--font-size-12);margin:4px 0">As written (anything that isn't a condition is applied by hand):<br>${said.map(esc).join("<br>")}</p>` : ""; })()}
        ${mention.length ? `<p style="font-size:var(--font-size-12)">Mentioned, not applied (removed, prevented or a requirement): ${mentionLinks}</p>` : ""}
        ${strikeLike ? `<p style="margin-bottom:0">Each target's result:</p>${T.map((t) => `<div class="form-group"><label>${esc(t.name)}</label><select name="res_${t.id}">${opt("hit", "Hit", true)}${opt("crit", "Critical hit")}${opt("miss", "Miss")}</select></div>`).join("")}` : ""}
        ${cubeNote ? `<p style="font-size:var(--font-size-12)">${esc(cubeNote)}</p>` : ""}
        <div class="form-group"><label>Skip allies among the targets</label><input type="checkbox" name="skipAllies" ${choose ? "checked" : ""}></div>
        <p style="font-size:var(--font-size-11)">Cover and "the GM decides": target only who it really hits. Immune creatures don't get a condition.</p>`;
    const r = await promptForm(`Resolve: ${item.name}`, html + (parsed.checks.some((c) => c.incap) ? `<p style="font-size:var(--font-size-11)"><strong>Incapacitation</strong> (saves marked so): a creature of higher level than ${esc((userActor(actor) ?? actor)?.name ?? "the user")} (level ${lvOf(userActor(actor) ?? actor)}) treats its save as one degree better; PF2e applies this on the roll.${firstUse ? ` Only the first use each combat has it${usedThisCombat ? (game.combat ? " (already used in this combat)" : " (outside a combat there is no first use)") : ""}.` : ""}</p>` : ""), { width: 520, render: fu ? (el) => {
        // (12-19, Astra round 5) the first-use condition and the written rules follow the chosen save
        const sel = el.querySelector('select[name="save"]');
        sel?.addEventListener("change", () => {
            const first = !!parsed.checks[Number(sel.value)]?.incap;
            apply.forEach((o, i) => { if (o.firstUse) for (const d of cols) { const box = el.querySelector(`input[name="d${i}_${d}"]`); if (box) box.checked = M.degreesFor(o, first).includes(d); } });
            const p = el.querySelector(".stand-written"), rules = M.firstUseRules(fu.key, lv, first);
            if (p && rules) p.innerHTML = `As written (anything that isn't a condition is applied by hand):<br>${rules.map(esc).join("<br>")}`;
        });
    } : undefined });
    if (!r) return;
    // (round 22) the Act may have changed while the dialog was open
    { const g = actGate(actor, item); if (g) return ui.notifications.warn(g); }
    const chosen = r.save === "none" ? null : parsed.checks[Number(r.save)];
    const traits = chosen?.incap ? ["incapacitation"] : [];
    // (12-19, Astra round 5) the first use is marked by the GM once the resolution completes (never on a cancel or an empty target list)
    // (12-19, Astra round 6) and the GM rechecks it before rolling: the combat the dialog was opened in, and whether it was the first use
    const firstUseMark = fu ? { ownerUuid: fu.owner.uuid, key: fu.key, combat: openCombat, first: !!fu.available, messageId: message?.id ?? null } : null;
    try { await resolveChosen(item, actor, parsed, T, apply, cols, strikeLike, r, traits, firstUseMark, reachCheck, message); }
    catch (e) { console.error(MODULE_ID, e); ui.notifications.error(`Resolve failed: ${e.message}`); }
}
// (12-19, button pass) reachCheck is passed in: it was read from resolveDialog's scope and threw for every generic Resolve
async function resolveChosen(item, actor, parsed, T, apply, cols, strikeLike, r, traits = [], firstUseMark = null, reachCheck = null, message = null) {
    console.debug(MODULE_ID, "resolve", r);
    const check = r.save === "none" ? null : parsed.checks[Number(r.save)];
    let damage = null;
    // (12-19, Astra round 11) a typed formula (Brute Force's at-will damage, or any card whose damage wasn't read) wins over the list
    const typed = String(r.customDamage ?? "").trim();
    if (typed) { try { damage = damageFormula(/\[|\b(?:acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|untyped)\b/i.test(typed) ? typed.replace(/^(.*?)\s+(\w+)$/, (m0, f, t) => (/^[a-z]+$/i.test(t) ? `${f}[${t}]` : m0)) : typed, actor); } catch (e) { return ui.notifications.error(`Couldn't read the typed damage: ${e.message}`); } }
    else if (r.damage !== "none") { try { damage = damageFormula(parsed.damage[Number(r.damage)].formula, actor); } catch (e) { return ui.notifications.error(`Couldn't read the damage: ${e.message}`); } }
    const byDegree = {};
    const on = (v) => v === true || v === "true" || v === "on";  // FormDataExtended gives checkboxes as true/false or "true"/"false"
    apply.forEach((o, i) => { for (const d of cols) if (on(r[`d${i}_${d}`])) (byDegree[d] ??= []).push([o.slug, Math.max(1, Number(r[`v${i}`]) || o.value), r[`t${i}`] || null]); });
    const user = userActor(actor) ?? actor;
    // (12-19, Astra P4) a Strike-like card: each target's own result (a miss is left out)
    const results = strikeLike ? Object.fromEntries(T.map((t) => [t.id, r[`res_${t.id}`] || "hit"])) : null;
    const targets = (on(r.skipAllies) ? T.filter((t) => !isAlly(t, user)) : T).filter((t) => !results || results[t.id] !== "miss");
    if (!targets.length) return ui.notifications.warn("No target left to resolve (allies skipped, misses left out).");
    // (round 34) what a degree does beyond its conditions ("can't speak") goes on the result line
    const degreeNotes = check ? M.degreeNotes(item.system.description?.value, lvOf(actor)) : null;
    await run("resolveGeneric", { actorUuid: actor.uuid, messageId: message?.id ?? null, title: item.name, targetIds: targets.map((t) => t.id), save: check?.save ?? null, basic: on(r.basic), damage, byDegree, degreeNotes, strike: strikeLike, results, traits, firstUseMark, area: on(r.area), reachCheck });
}
OPS.overwhelm = async ({ actorUuid, point, gmRuling = false }) => {
    const actor = actorFrom(actorUuid);
    const stand = resolvedStand(actor);
    if (!stand) return refuse("Overwhelm needs a linked stand (the link is missing or doesn't resolve).");
    const user = actor?.type === "character" ? actor : userActor(actor) ?? actor;
    const lv = lvOf(user), radius = M.overwhelmRadius(lv);
    const scene = canvas.scene;
    // (12-19, Astra P5) measured from the stand's own token, never the user's; no token only with the GM's ruling
    // (round 22) merged (Worn Stand): the stand acts from the user's space
    const merged = wornMerged(user), src = merged ? tokenOf(user) : tokenOf(stand);
    if (!src && !gmRuling) return refuse(merged ? "Overwhelm: your token isn't on the scene (your stand is merged with you)." : "Overwhelm needs the stand's token on the scene.");
    if (src && M.tokenDistance(point, sq(src)) > abilityFt(actor, 30)) return refuse(`Overwhelm's burst must be centred within ${abilityFt(actor, 30)} feet of ${merged ? "you (your stand is merged)" : "your stand"}.`);
    // the stand's own primary Strike, with everything on it (runes, Power, item bonuses): PF2e's prepared strike formula
    const strike = stand.system?.actions?.find((a) => a.type === "strike") ?? null;
    let damage = null;
    try { damage = strike ? M.strikeFormula(String(await strike.damage({ getFormula: true }))) : null; } catch { damage = null; }
    if (!damage) { const s2 = standStrike(user); damage = s2 ? `(${s2.damage})[${s2.damageType ?? "bludgeoning"}]` : null; }
    if (!damage) return refuse("Your stand has no Strike to overwhelm with.");
    await drawArea({ label: `Overwhelm (${radius}-ft burst)`, point, radius, user });
    const tokens = scene.tokens.filter((t) => onMap(t) && M.inBurst(point.x, point.y, sq(t), radius) && t.actor.id !== stand.id);  // "everyone there, allies included": the user too, not the stand itself
    const n = await countAttack(stand);
    const { lines } = await resolve({ actor: user, tokens, title: "Overwhelm", damage, save: "reflex", basic: true, area: true });
    return card(user, `Overwhelm (${radius}-ft burst)`, [...(lines.length ? lines : ["No creature in the burst."]),
        `Counts as one attack toward the multiple attack penalty you and your stand share (the save ignores it). ${M.mapGuide(n)}`,
        ...(gmRuling ? ["Range: GM's ruling (no stand token on the scene)."] : [])]);
};
/* (round 28, Astra resolve-watch) Manipulate Body, Seal and Fold Away: their own ops. The generic Resolve read their outcomes wrong
 * and never charged. Each one pays from the card (a manual Spend on that card counts), and a save with no result gives the point back. */
async function paidResolve(actor, messageId, label, fn) {
    const pay = await payOrRefuse(actor, 1, messageId, label);
    if (pay instanceof Refusal) return pay;
    try { return await fn(); }
    catch (e) {
        if (!(e instanceof SaveIncomplete)) throw e;
        const back = await refundAttempt(pay, { label, from: msgFrom(messageId) });
        return refuse(`${e.message}${giveBackText(back)}`);
    }
}
/** (round 31) Grid Teleport's Teleport Object, by use: a falling object (basic Reflex, prone on a critical failure), an attended
 *  object from 5th (Reflex for the holder, no damage), yourself from 13th (no save), a creature from 17th (Will: failure 5d6 and
 *  prone, critical failure 10d6 and prone). No Stand Point. */
OPS.teleportObject = async ({ actorUuid, targetIds, mode }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor) ?? actor, lv = lvOf(user);
    const need = { drop: 1, wrench: 5, self: 13, creature: 17 }[mode];
    if (!need) return refuse("Teleport Object: choose what it teleports.");
    if (lv < need) return refuse(`Teleport Object can do that from ${M.ordinal(need)} level.`);
    // (round 32) a hidden user teleporting itself: the whole card (speaker included) is the GM's
    // (round 33) the user is the one teleporting: its own token decides, whatever the stand's visibility
    if (mode === "self") { const own = [tokenOf(user), tokenOf(standActor(user))].filter(Boolean); return card(user, "Grid Teleport: Teleport Object", [`${user.name} teleports to another square of the grid: move the token there.`], { gmOnly: tokenOf(user) ? !!tokenOf(user).hidden : own.length > 0 && own.every((t) => t.hidden) }); }
    const T = toks(targetIds);
    if (T.length !== 1) return refuse("Teleport Object: target exactly one creature in the grid.");
    const t = T[0], save = mode === "creature" ? "will" : "reflex";
    if (!hasSave(t.actor, save)) return refuse(noSave(shownName(t), save === "will" ? "Will" : "Reflex", "Teleport Object"));
    let r;
    if (mode === "drop") r = await resolve({ actor: user, tokens: [t], title: "Teleport Object: falling object", save, basic: true, damage: `(${M.fallingObjectDice(lv)}d6)[bludgeoning]`,
        outcome: (d) => (d === 0 ? { conditions: [["prone", 1]], notes: ["knocked prone"] } : {}) });
    else if (mode === "wrench") r = await resolve({ actor: user, tokens: [t], title: "Teleport Object: attended object", save,
        outcome: (d) => d >= 3 ? {} : d === 2 ? { conditions: [["off-guard", 1]], timers: [["off-guard", "start-user"]], notes: ["keeps the object, off-guard until the start of your next turn"] }
            : { conditions: [["off-guard", 1], ["prone", 1]], timers: [["off-guard", "start-user"]], notes: ["the object is wrenched away; off-guard until the start of your next turn and knocked prone"] } });
    else {
        // (round 32) the save first, then the fall rolled for its own dice: 5d6 on a failure, ten dice (10d6) on a critical failure
        r = await resolve({ actor: user, tokens: [t], title: "Teleport Object: creature", save, basic: false,
            outcome: (d) => d <= 1 ? { conditions: [["prone", 1]], notes: ["appears in the air above another square, falls and lands prone: move the token"] } : {} });
        const d = r.degrees.get(t);
        if (d !== undefined && d <= 1) {
            const fall = await resolve({ actor: user, tokens: [t], title: `Teleport Object: the fall (${d === 0 ? 10 : 5}d6)`, damage: `(${d === 0 ? 10 : 5}d6)[bludgeoning]` });
            r.lines = [...r.lines, ...fall.lines.map((l) => `${l} (the fall, ${d === 0 ? 10 : 5}d6)`)];
        }
    }
    return card(user, "Grid Teleport: Teleport Object", r.lines.length ? r.lines : ["No visible targets were affected."]);
};
OPS.manipulateBody = async ({ actorUuid, targetIds, messageId }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor) ?? actor;
    const T = toks(targetIds);
    if (T.length !== 1) return refuse("Manipulate Body: target exactly one creature.");
    const t = T[0];
    if (!hasSave(t.actor, "fortitude")) return refuse(noSave(shownName(t), "Fortitude", "Manipulate Body"));
    return paidResolve(actor, messageId, "Manipulate Body", async () => {
        const first = { title: `Manipulate Body: you choose ${t.name}'s first action this turn`, lines: [`${user.name} chooses the first action ${t.name} takes on this turn (critical failure on Manipulate Body).`] };
        const { lines } = await resolve({ actor: user, tokens: [t], title: "Manipulate Body", save: "fortitude", traits: ["incapacitation"], outcome: (d) => {
            if (d === 1) return { conditions: [["clumsy", 2]], timers: [["clumsy", "start-user"]], notes: ["clumsy 2 for 1 round"] };
            if (d === 0) return { conditions: [["clumsy", 2]], timers: [["clumsy", "minute"], [null, "start-own", { note: first, owner: user.uuid }]], notes: ["clumsy 2 for 1 minute", "you choose its first action on its next turn (a reminder comes at the start of that turn)"] };
            return {};
        } });
        return card(user, "Flesh Spray: Manipulate Body", lines.length ? lines : ["No visible targets were affected."]);
    });
};
OPS.fleshSeal = async ({ actorUuid, targetIds, part, messageId }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor) ?? actor;
    const T = toks(targetIds);
    if (T.length !== 1) return refuse("Seal: target exactly one creature.");
    if (!["eyes", "mouth"].includes(part)) return refuse("Seal: choose its eyes or its mouth.");
    const t = T[0];
    if (!hasSave(t.actor, "reflex")) return refuse(noSave(shownName(t), "Reflex", "Seal"));
    return paidResolve(actor, messageId, "Seal", async () => {
        const { lines } = await resolve({ actor: user, tokens: [t], title: `Seal (${part})`, save: "reflex", outcome: (d) => {
            if (d > 1) return {};
            const rounds = d === 0 ? 2 : 1, span = `for ${rounds} round${rounds > 1 ? "s" : ""}`, skip = rounds - 1;
            if (part === "eyes") return { conditions: [["blinded", 1]], timers: [["blinded", "start-user", { skip }]], notes: [`eyes sealed: blinded ${span}`] };
            const ends = { title: `Seal: ${t.name}'s mouth opens again`, lines: [`${t.name} can speak again.`] };
            return { timers: [[null, "start-user", { skip, note: ends, owner: user.uuid }]], notes: [`mouth sealed: it can't speak ${span} (a reminder comes when it ends)`] };
        } });
        return card(user, `Flesh Spray: Seal (${part})`, lines.length ? lines : ["No visible targets were affected."]);
    });
};
OPS.foldAway = async ({ actorUuid, targetIds, messageId, gmRuling = false, from = null }) => {
    const actor = actorFrom(actorUuid), user = linkUser(actor) ?? actor;
    const T = toks(targetIds);
    // (round 29) up to three creatures from 17th (the ability's 17th-level line)
    const cap = lvOf(user) >= 17 ? 3 : 2, capWord = cap === 3 ? "three" : "two";
    if (!T.length) return refuse(`Fold Away: target up to ${capWord} frightened creatures within range.`);
    if (T.length > cap) return refuse(`Fold Away: at most ${capWord} creatures${cap === 2 ? " (three from 17th level)" : ""}.`);
    const src = sourceToken(user), range = abilityFt(actor, 30);
    // (round 29) no stand or user token to measure from: only the GM can rule on the range
    const fromGM = !from || !!game.users?.get?.(from)?.isGM;
    if (!src && !(gmRuling && fromGM)) return refuse(`Fold Away needs your stand's token (or yours) on the scene to measure ${range} ft. Ask the GM.`);
    const notScared = T.filter((t) => !t.actor?.itemTypes?.condition?.some((c) => c.slug === "frightened"));
    if (notScared.length) return refuse(`Fold Away works only on frightened creatures: ${notScared.map((t) => shownName(t)).join(", ")} ${notScared.length > 1 ? "aren't" : "isn't"}.`);
    // (round 29) measured in 3D (elevation counts, PF2e's alternating diagonals), before anything is paid
    if (src) { const far = T.filter((t) => dist3(src, t) > range); if (far.length) return refuse(`Fold Away: ${far.map((t) => shownName(t)).join(", ")} ${far.length > 1 ? "are" : "is"} farther than ${range} ft.`); }
    const noWill = T.filter((t) => !hasSave(t.actor, "will"));
    if (noWill.length) return refuse(noSave(noWill.map((t) => shownName(t)).join(", "), "Will", "Fold Away"));
    return paidResolve(actor, messageId, "Fold Away", async () => {
        const folded = [];
        // (round 30) one duration rule for the result line and the card's tail: in combat 1 round; out of combat from 17th until
        // someone unfolds the paper; out of combat before 17th 1 round, unfolded by hand
        const untilUnfolded = !game.combat?.started && lvOf(user) >= 17;
        const sealedFor = untilUnfolded ? "sealed in the paper until someone unfolds it" : "sealed in the paper for 1 round";
        const { lines } = await resolve({ actor: user, tokens: T, title: "Fold Away", save: "will", traits: ["incapacitation"], outcome: (d, t) => {
            if (d === 1) return { conditions: [["stunned", 2]], notes: ["the paper half-closes on it"] };
            if (d === 0) { folded.push(t); return { notes: [`${sealedFor}: it can't act or perceive, can't be targeted or harmed`] }; }
            return {};
        } });
        for (const t of folded) {
            await t.actor.setFlag(MODULE_ID, "folded", { tokenId: t.id, wasHidden: !!t.hidden });
            if (!t.hidden) await t.update({ hidden: true }, quietOpts());
            if (game.combat?.started) await addTimer(t, null, 1, "start-user", user, { unfold: true, owner: user.uuid });
        }
        const actions = folded.map((t) => ({ label: `Unfold ${shownName(t)} now`, op: "unfoldSealed", args: { tokenId: t.id }, who: "gm" }));
        const tail = folded.length ? [game.combat?.started ? "Folded creatures reappear at the start of your next turn, where the paper is (move the token if the paper moved)." : untilUnfolded ? "Out of combat: it stays sealed until someone unfolds the paper (the button)." : "Out of combat: unfold it by hand after 1 round (the button), where the paper is."] : [];
        return card(user, "Paper Seal: Fold Away", [...(lines.length ? lines : ["No visible targets were affected."]), ...tail, ...(!src ? ["Range: GM's ruling (no stand or user token on the scene)."] : [])], { actions });
    });
};
/** (round 29) token-to-token distance in feet counting elevation */
function dist3(a, b) {
    const h = M.tokenDistance(sq(a), sq(b)), v = Math.abs((a.elevation ?? 0) - (b.elevation ?? 0));
    return v ? M.feetFor(Math.round(h / 5), Math.round(v / 5)) : h;
}
/** (round 33) a creature marked by a pending Volley adds each move's distance to its travel */
async function volleyTravel(token, from, to) {
    const combat = game.combat, list = combat?.getFlag(MODULE_ID, "pending") ?? [];
    if (!list.some((p) => p.kind === "slow-volley" && p.marks?.some((m) => m.id === token.id))) return;
    // (round 34) the move of one fixed point of the token (its corner) in 3D: a Large token's squares overlap during a 5-ft step
    const d = M.pointFeet(from, to);
    if (!d) return;
    const next = list.map((p) => (p.kind === "slow-volley" ? { ...p, marks: p.marks.map((m) => (m.id === token.id ? { ...m, travel: (m.travel ?? 0) + d } : m)) } : p));
    await combat.update({ [flagKey("pending")]: next }, quietOpts());
}
async function unfoldToken(scene, tokenId) {
    const t = scene?.tokens.get(tokenId), a = t?.actor, f = a?.getFlag(MODULE_ID, "folded");
    if (!f) return null;
    await a.unsetFlag(MODULE_ID, "folded");
    if (!f.wasHidden) await t.update({ hidden: false }, quietOpts());
    return card(a, `${shownName(t)} unfolds from the paper`, ["It reappears where the paper is (move its token if the paper moved)."], f.wasHidden ? { gmOnly: true } : {});
}
OPS.unfoldSealed = async ({ tokenId }) => {
    const r = await unfoldToken(canvas.scene, tokenId);
    if (r === null) return refuse("That creature isn't folded any more.");
    const combat = game.combat, list = combat?.getFlag(MODULE_ID, "timers") ?? [];
    if (list.some((x) => x.unfold && x.tokenId === tokenId)) await combat.update({ [flagKey("timers")]: list.filter((x) => !(x.unfold && x.tokenId === tokenId)) }, quietOpts());
    return r;
};
/** (12-19, Astra round 6) a GM-side refusal: told to the GM, and to the player who sent the request */
function notice(from, text, { gm = true } = {}) {
    if (gm) ui.notifications?.warn?.(text);
    if (from && from !== game.user?.id) game.socket?.emit?.(SOCKET, { type: "notice", to: from, text });
}
/* (12-19, Astra round 6) First uses resolve one at a time per user and ability on the GM's client. Before anything is rolled the GM
 * rechecks the dialog against the record: same combat as when it was opened, and still the first use if it was opened as one (or no
 * longer, if it wasn't). The first use is claimed before the roll and given back if the resolution doesn't complete. */
const FIRST_USE_CHAIN = new Map();
function firstUseQueue(id, fn) {
    const run = (FIRST_USE_CHAIN.get(id) ?? Promise.resolve()).then(fn);
    FIRST_USE_CHAIN.set(id, run.catch(() => {}));
    return run;
}
export function firstUseStale(mark, record, combatId) {
    const first = mark.first !== false;
    if ((mark.combat ?? null) !== (combatId ?? null)) return "the combat changed since its Resolve dialog was opened";
    const available = !!combatId && record?.combat !== combatId;
    if (first && !available) return "this combat's free first use was already resolved";
    if (!first && available) return "this is now the free first use";
    return null;
}
/** (12-19, Astra round 7) the cards a user's first use made free: the message's own flag, and a copy on the user in case that write fails */
/** (12-19, Astra round 15) a card whose Stand Point cost the book waives at the actor's level: the note to show, else null. */
const OUT_OF_COMBAT_FREE = new Set(["time-skip", "time-skip-skip", "time-skip-erased-moment"]);
const OUT_OF_COMBAT_FREE_KEYS = new Set(["time-skip", "erased-moment"]);
export function waivedCost(item, actor) {
    const lv = lvOf(bombOwner(actor));
    if (item?.system?.slug === "bomb-touch-surge-creature-bomb" && lv >= 13) return "Free from 13th: arming a creature bomb costs no Stand Point (still 1 action)";
    // (Cole 12-19 "Keep Erased Moment and Time Skip free outside combat") with no running encounter, Skip and Erased Moment cost nothing
    if (OUT_OF_COMBAT_FREE.has(item?.system?.slug) && !game.combat?.started) return "Free outside combat: Time Skip's Skip and Erased Moment cost no Stand Point";
    return null;
}
export function freeReceipt(message, actor) {
    if (!message) return false;
    if (message.getFlag?.(MODULE_ID, "free")) return true;
    const owner = firstUseOwner(actor ?? message.actor);
    return !!owner?.getFlag?.(MODULE_ID, "freeCards")?.includes?.(message.id);
}
async function keepFreeReceipt(owner, messageId, from) {
    const results = await Promise.allSettled([
        game.messages.get(messageId)?.setFlag(MODULE_ID, "free", true) ?? Promise.reject(new Error("card not found")),
        owner.setFlag(MODULE_ID, "freeCards", [...(owner.getFlag(MODULE_ID, "freeCards") ?? []).filter((id) => id !== messageId), messageId].slice(-50)),
    ]);
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length === 2) notice(from, `The free first use was resolved, but its card's free receipt couldn't be saved (${failed[0].reason?.message}). Don't charge that card.`);
    else if (failed.length) console.warn(MODULE_ID, "free receipt: one copy couldn't be saved", failed[0].reason);
}
/* (12-19, Astra rounds 7-8) Result cards are posted by one consumer at a time, in order. A card that fails to post never undoes its
 * resolution: its requester (and the GM) get its lines once, and it is retried, once each time, whenever another card is posted
 * (or retryResultCards() is called); it never holds back the cards after it. */
const PENDING_CARDS = [];
let CARD_CHAIN = Promise.resolve();
function drainCards(entry = null) {
    if (entry) PENDING_CARDS.push(entry);
    const run = CARD_CHAIN.then(async () => {
        for (const c of [...PENDING_CARDS]) {
            try {
                await card(c.actor, c.title, c.lines);
                c.posted = true;
                PENDING_CARDS.splice(PENDING_CARDS.indexOf(c), 1);
            } catch (e) {
                console.error(MODULE_ID, "result card", e);
                if (!c.warned) { c.warned = true; notice(c.from, `${c.title} was applied, but its result card couldn't be posted (it will be tried again with the next result): ${c.lines.map((l) => String(l).replace(/<[^>]+>/g, "")).join("; ")}`); }
            }
        }
        return entry ? entry.posted === true : PENDING_CARDS.length === 0;
    });
    CARD_CHAIN = run.catch(() => {});
    return run;
}
const postResult = (actor, title, lines, from) => drainCards({ actor, title, lines, from, posted: false, warned: false });
export const retryResultCards = () => drainCards();
export const pendingResultCards = () => PENDING_CARDS.map((c) => c.title);
const liveTargets = (ids) => toks(ids).filter((t) => t.actor);
/* (12-19, Astra round 9) a first use that couldn't be given back: the GM gets a GM-only card with a button that clears exactly that
 * claim (and nothing newer), plus a console command with the actor's UUID in case the card can't be posted; the player is told to ask
 * the GM. */
async function firstUseCorrection(owner, mark, title, from) {
    const claim = { combat: mark.combat, messageId: mark.messageId ?? null, attempt: mark.attempt ?? null };
    ui.notifications?.warn?.(`${title}: ${owner.name}'s free first use couldn't be given back. Use "Restore the free first use" on the GM card (whispered to GMs).`);
    if (from && from !== game.user?.id) game.socket?.emit?.(SOCKET, { type: "notice", to: from, text: `${title}: nothing was rolled, but the free first use couldn't be given back. Ask the GM to restore it.` });
    try {
        await card(null, `${owner.name}: free first use still marked used`, [`${title} rolled nothing, but the record couldn't be restored. The next Pull Across from ${owner.name} should be the free one (incapacitation, no Stand Point).`],
            { whisperGM: true, actions: [{ label: "Restore the free first use", op: "clearFirstUse", who: "gm", args: { ownerUuid: owner.uuid, key: mark.key, ...claim } }] });
    } catch (e) { console.error(MODULE_ID, "first use correction card", e); }
}
OPS.clearFirstUse = (args) => firstUseQueue(`${args.ownerUuid}:${args.key}`, () => clearFirstUseNow(args));
async function clearFirstUseNow({ ownerUuid, key, combat, messageId = null, attempt = null }) {
    const owner = actorFrom(ownerUuid), path = `firstUse.${key}`;
    const rec = owner?.getFlag(MODULE_ID, path);
    if (!owner || !rec) return ui.notifications.info("That free first use is already available.");
    if (rec.combat !== combat || (rec.messageId ?? null) !== messageId || (rec.attempt ?? null) !== attempt) return ui.notifications.warn(`${owner.name}'s free first use has been used since; nothing was cleared.`);
    await owner.unsetFlag(MODULE_ID, path);
    if (JSON.stringify(owner.getFlag(MODULE_ID, path) ?? null) !== "null") return ui.notifications.error(`Couldn't clear ${owner.name}'s free first use. Try again or check F12.`);
    ui.notifications.info(`${owner.name}'s free first use is available again.`);
    return true;
}
OPS.resolveGeneric = async (args) => {
    const { targetIds, title, firstUseMark: mark = null, from = null } = args;
    // (12-19, Astra round 6) only targets still on the scene, with an actor; none left: nothing is rolled, posted or used up
    const gone = (extra = "") => notice(from, `${title}: none of its targets is on the scene any more. Nothing was rolled${extra}.`);
    if (!liveTargets(targetIds).length) { gone(mark && mark.first !== false ? "; the free first use is still available" : ""); return null; }
    // (12-19, Astra round 13) a one-creature-in-reach ability (Brute Force) is checked again here, where the roll happens
    if (args.reachCheck) {
        const live = liveTargets(targetIds);
        if (live.length !== 1) { notice(from, `${title}: it takes exactly one creature in your stand's reach. Nothing was rolled.`); return null; }
        const { d, reach } = standReachTo(actorFrom(args.reachCheck.userUuid), live[0]);
        if (d !== null && d > reach) { notice(from, `${title}: ${live[0].name} is ${d} feet from the stand now (reach ${reach} feet). Nothing was rolled.`); return null; }
        if (d === null) {
            const ok = await foundry.applications.api.DialogV2.confirm({ window: { title }, content: `<p>The stand's token isn't on the scene. Is ${esc(live[0].name)} within the stand's reach (${reach} feet)?</p>`, rejectClose: false });
            if (!ok) { notice(from, `${title}: the GM ruled ${live[0].name} out of the stand's reach. Nothing was rolled.`); return null; }
        }
    }
    const finish = async (done) => (done ? postResult(done.actor, done.title, done.lines, from) : null);
    try {
        if (!mark) return await finish(await resolveGenericNow(args));
        const done = await firstUseQueue(`${mark.ownerUuid}:${mark.key}`, async () => {
            const owner = actorFrom(mark.ownerUuid), path = `firstUse.${mark.key}`;
            const before = owner?.getFlag(MODULE_ID, path) ?? null;
            const stale = firstUseStale(mark, before, game.combat?.id ?? null);
            if (stale) { notice(from, `${title}: ${stale}. Nothing was rolled. Open Resolve again for the right save, outcomes and cost.`); return null; }
            const first = mark.first !== false && !!mark.combat;
            // (12-19, Astra round 10) each claim carries its own attempt id, so a correction can only ever clear the claim it was made for
            if (first) { mark.attempt = `fu${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; await owner.setFlag(MODULE_ID, path, { combat: mark.combat, messageId: mark.messageId ?? null, attempt: mark.attempt }); }
            // (12-19, Astra round 8) a give-back is confirmed by reading the record again; a failed one is reported, never announced as done
            const giveBack = async () => {
                if (!first) return true;
                const same = () => JSON.stringify(owner.getFlag(MODULE_ID, path) ?? null) === JSON.stringify(before);
                for (let i = 0; i < 2; i++) { try { await owner.setFlag(MODULE_ID, path, before); if (same()) return true; } catch (e) { console.error(MODULE_ID, "first use give-back", e); } }
                await firstUseCorrection(owner, mark, title, from);
                return false;
            };
            // (12-19, Astra round 7) recheck right before resolving: the claim's write takes time, and the combat or targets can change in it
            const again = firstUseStale(mark, first ? before : owner?.getFlag(MODULE_ID, path) ?? null, game.combat?.id ?? null);
            const live = liveTargets(targetIds);
            if (again || !live.length) {
                const back = await giveBack();
                if (again) notice(from, `${title}: ${again}. Nothing was rolled. Open Resolve again for the right save, outcomes and cost.`);
                else gone(first && back ? "; the free first use is still available" : "");
                return null;
            }
            let res;
            try { res = await resolveGenericNow({ ...args, targetIds: live.map((t) => t.id) }); }
            catch (e) { const back = await giveBack(); if (e instanceof SaveIncomplete) e.restored = back; throw e; }
            // the rolls are made: the use stays spent whatever happens to the receipts and the result card
            if (first && mark.messageId) await keepFreeReceipt(owner, mark.messageId, from);
            return res;
        });
        return await finish(done);
    } catch (e) {
        // the GM was already warned by resolve(); the player who asked hears it too
        if (e instanceof SaveIncomplete) { notice(from, `${e.message}${mark && mark.first !== false && e.restored !== false ? " The free first use is still available." : ""}`, { gm: false }); return null; }
        throw e;
    }
};
async function resolveGenericNow({ actorUuid, title, targetIds, save, basic, damage, byDegree = null, degreeNotes = null, strike = false, results = null, traits = [], fail, crit, timer, area = false }) {
    const actor = actorFrom(actorUuid);
    // (older clients send fail/crit/timer: failure list, critical-failure list, one timer)
    if (!byDegree) byDegree = { 1: (fail ?? []).map(([s, v]) => [s, v, timer]), 0: (crit?.length ? crit : fail ?? []).map(([s, v]) => [s, v, timer]) };
    const { lines } = await resolve({
        actor, tokens: toks(targetIds), title, damage, save, basic, traits, area: !!area && !strike,
        outcome: (d, t) => { const o = M.genericOutcome({ save, strike, results, byDegree }, d, t?.id); const n = save ? degreeNotes?.[d] : null; if (n?.length) o.notes = [...(o.notes ?? []), ...n]; return o; },
    });
    const lasting = Object.values(byDegree).flat().filter(([, , t]) => t);
    // (12-19, Astra round 7) the result card is posted by the caller, after the resolution counts as done
    return { actor, title: `${title}: resolved on the targets`, lines: [...lines, ...(lasting.length ? ["Timed conditions come off by themselves."] : [])] };
}

// (2026-12-12 Cole 14:17Z "in the module can you make boost eidolon apply the damage bonus") Boost Eidolon cast from Link Spells: PF2e's
// own effect needs an eidolon's unarmed weapon, which a stand's Strikes (NPC attacks) never are, so the bonus never landed. On the cast the
// module puts "Effect: Boost Eidolon (Stand)" on the stand (2 per weapon damage die), removing Reinforce Eidolon (they don't combine), and,
// for a Bound user (Cole 13:28Z: vessel Strikes count as the stand's unarmed attacks), "Effect: Boost Eidolon (Vessel)" on the user.
const diceOf = (formula) => Number(/^(\d+)d/.exec(String(formula ?? "").trim())?.[1] ?? 1);
Hooks.on("createChatMessage", (message) => {
    if (!isGM() || message.item?.system?.slug !== "boost-eidolon" || message.rolls?.length) return;
    const user = message.actor;
    if (user?.type !== "character") return;
    boostStand(user).catch((e) => console.error(MODULE_ID, e));
});
async function boostStand(user) {
    const stand = standActor(user);
    const origin = user.uuid;
    // (Cole 12-23) you are the stand: the bonus is on your own sheet, on the stand's Strikes only
    if (isOneBody(user)) {
        const old = user.itemTypes.effect.filter((e) => /^Spell Effect: (Reinforce|Boost) Eidolon$/.test(e.name)).map((e) => e.id);
        if (old.length) await user.deleteEmbeddedDocuments("Item", old);
        await putEffect(user, "Effect: Boost Eidolon (Stand)", { flags: { origin }, data: { system: { rules: boostRules() } } });
        return;
    }
    if (stand) {
        const old = stand.itemTypes.effect.filter((e) => /^Spell Effect: (Reinforce|Boost) Eidolon$/.test(e.name)).map((e) => e.id);
        if (old.length) await stand.deleteEmbeddedDocuments("Item", old);
        // its dice: the Strikes' own (premade stands bake their user's striking in), or the Stand Runes' striking (its RollOption)
        const baked = Math.max(1, ...stand.itemTypes.melee.flatMap((m) => Object.values(m.system.damageRolls ?? {}).map((r) => diceOf(r.damage))));
        const extraRules = baked > 1 ? [{ key: "RollOption", domain: "all", option: `stand-dice:${Math.min(4, baked)}` }] : [];
        await putEffect(stand, "Effect: Boost Eidolon (Stand)", { extraRules, flags: { origin } });
    }
    if (user.rollOptions?.all?.["stand-type:bound"]) {
        // the vessel: the held weapon (the one with the most damage dice when two are held); the effect's ChoiceSet is for applying it by
        // hand, so here it is resolved in place — a ChoiceSet with two or more weapons would wait on a dialog for the GM.
        const bound = vesselOf(user)?.itemId ? user.items.get(vesselOf(user).itemId) : null;
        const vessel = (bound?.type === "weapon" && bound.isHeld ? bound : null) ?? user.itemTypes.weapon.filter((w) => w.isHeld).sort((a, b) => (b.system.damage?.dice ?? 1) - (a.system.damage?.dice ?? 1))[0];
        if (!vessel) return;
        const src = await effectSource("Effect: Boost Eidolon (Vessel)");
        if (!src) return;
        const old = user.itemTypes.effect.filter((e) => e.name.startsWith("Effect: Boost Eidolon (Vessel)")).map((e) => e.id);
        if (old.length) await user.deleteEmbeddedDocuments("Item", old).catch(() => {});
        src.name = `Effect: Boost Eidolon (Vessel) (${vessel.name})`;
        src.system.rules = src.system.rules.filter((r) => r.key !== "ChoiceSet").map((r) => (r.predicate ? { ...r, predicate: [`item:id:${vessel.id}`] } : r));
        src.system.start = { value: game.time.worldTime, initiative: game.combat?.combatant?.initiative ?? null };
        src.flags[MODULE_ID] = { ...(src.flags[MODULE_ID] ?? {}), origin };
        await user.createEmbeddedDocuments("Item", [src]);
    }
}

/* ---------- (round 24) Long Arm (Long-Range Stand, 13th): manifest anywhere within the tether ---------- */
const TETHER_FT = { A: 5280, B: 500, C: 100, D: 30, E: 10 };
export const hasLongArm = (user) => user?.type === "character" && lvOf(user) >= 13 && hasFeat(user, "long-arm");
/** (round 25) Long Arm: "your Stand Ability's range doubles". A range in feet for an ability used from either sheet; areas, pulls and
 *  other distances moved stay as they are. */
export const abilityFt = (actor, ft) => (hasLongArm(linkUser(actor)) ? ft * 2 : ft);
/** (round 25) Far Eyes (Long-Range Stand, 7th): "Stand range doubles". */
export const hasFarEyes = (user) => user?.type === "character" && lvOf(user) >= 7 && hasFeat(user, "far-eyes");
/** The tether in feet from the stand's Range grade (the stand's build, else the user's). */
export function tetherOf(user) {
    const st = standActor(user), b = st?.getFlag?.(MODULE_ID, "build") ?? user?.getFlag?.(MODULE_ID, "build");
    // Stand Apex, Range A+: the tether is unlimited (same plane)
    if (st?.getFlag?.(MODULE_ID, "apex") === "range") return Infinity;
    const ft = TETHER_FT[b?.grades?.range] ?? null;
    return ft && hasFarEyes(user) ? ft * 2 : ft;
}
/** Can the stand manifest at this square (grid units)? A refusal text, or null. */
export function longArmCheck(user, point) {
    if (!hasLongArm(user)) return "Long Arm: a long-range stand's 13th-level feature.";
    const ut = tokenOf(user), feet = tetherOf(user);
    if (!ut) return `Long Arm: ${user.name} has no token on this scene.`;
    if (!feet) return "Long Arm: your stand has no Range grade recorded (rebuild it).";
    // (round 35) the stand's whole footprint
    const fp = standFootprint(user), d = M.tokenDistance(srcSq(ut), { x: point.x, y: point.y, w: point.w ?? fp.w, h: point.h ?? fp.h });
    if (d > feet) return `Long Arm: that square is ${d} feet from you; your stand's range is ${feet} feet.`;
    return null;
}

/* ---------- (round 24) Undying Remnant (Suicidal, 13th) ---------- */
// Once per day, when you would drop to 0 Hit Points, you scatter instead: you leave the map and reform at the start of your next
// turn in a space within 30 feet, with half your Hit Points (three quarters from 17th).
export const hasUndying = (a) => a?.type === "character" && lvOf(a) >= 13 && hasFeat(a, "undying-remnant");
export const undyingHp = (a) => Math.max(1, Math.floor((a.system.attributes.hp.max ?? 0) * (lvOf(a) >= 17 ? 3 / 4 : 1 / 2)));
const SCATTERING = new Set();
Hooks.on("preUpdateActor", (actor, changes, options) => {
    const nv = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (nv === undefined || nv > 0 || !hasUndying(actor)) return;
    if ((actor.system.attributes.hp.value ?? 0) <= 0 || SCATTERING.has(actor.uuid)) return;
    const f = actor.getFlag(MODULE_ID, "undyingRemnant");
    if (f?.scattered || (f?.until ?? 0) > game.time.worldTime) return;
    // the drop to 0 doesn't happen: 1 Hit Point until it reforms (the GM's hook takes it off the map)
    foundry.utils.setProperty(changes, "system.attributes.hp.value", 1);
    options[`${MODULE_ID}-scatter`] = true;
    SCATTERING.add(actor.uuid);
    setTimeout(() => SCATTERING.delete(actor.uuid), 3000);
});
Hooks.on("updateActor", (actor, changes, options) => {
    if (!isGM() || !options?.[`${MODULE_ID}-scatter`]) return;
    scatter(actor).catch((e) => console.error(MODULE_ID, "Undying Remnant", e));
});
const REFORM = (actor) => ({ label: "Reform (click a square within 30 ft)", op: "reform", args: { actorUuid: actor.uuid }, who: `owner:${actor.uuid}`, pick: "square" });
const tokensAnywhere = (actor) => [...new Set([canvas.scene, ...(game.scenes ?? [])])].flatMap((s) => [...(s?.tokens ?? [])].filter((t) => t.actor?.uuid === actor.uuid));
/** The token a scattering remnant leaves the map from: its combatant's, else its only one on the viewed scene, else its only one anywhere.
 *  Null when that isn't clear: nothing is hidden, and the GM picks the token when it reforms. */
function scatterToken(actor) {
    const fighting = (game.combat?.started ? [...(game.combat.combatants ?? [])] : []).filter((c) => c.actor?.uuid === actor.uuid && c.token).map((c) => c.token);
    if (fighting.length) return fighting.length === 1 ? fighting[0] : null;
    const all = tokensAnywhere(actor), here = all.filter((t) => t.parent === canvas.scene);
    if (here.length) return here.length === 1 ? here[0] : null;
    return all.length === 1 ? all[0] : null;
}
export async function scatter(actor) {
    // (12-23, Astra) the token it scattered from is the one that reforms, whichever scene is being viewed then
    const t = scatterToken(actor);
    const snap = (x) => ({ token: x.uuid, at: { x: sq(x).x, y: sq(x).y }, z: x.elevation ?? 0, level: x.level ?? null, hidden: !!x.hidden });
    // which one isn't clear: every candidate's place is kept for the GM's pick
    const candidates = t ? null : tokensAnywhere(actor).map(snap);
    await actor.setFlag(MODULE_ID, "undyingRemnant", { until: game.time.worldTime + DAY, scattered: { ready: !game.combat?.started, ...(t ? snap(t) : { token: null, at: null, candidates }) } });
    // it leaves the map, so it leaves its host too: no more shared damage, saves or moving along
    const inside = !!riderEffect(actor);
    if (inside) await eject(actor, { place: false }).catch((e) => console.error(MODULE_ID, "Undying Remnant: leaving the host", e));
    await makeEffect(actor, "Effect: Scattered (Undying Remnant)", {}, "<p>Off the map. You reform at the start of your next turn within 30 feet of where you scattered.</p>");
    if (t) await t.update({ hidden: true }, quietOpts());
    else await card(actor, `${actor.name} scattered: which token? (GM only)`, ["It has no token, or more than one, so none was hidden. Hide it by hand. When it reforms, select the token to bring back, then press Reform."], { gmOnly: true });
    const lines = [`${esc(actor.name)} would drop to 0 Hit Points and scatters instead (once per day).`, `At the start of its next turn it reforms within 30 feet with ${undyingHp(actor)} Hit Points.`, ...(inside ? ["It leaves its host."] : [])];
    return card(actor, `${actor.name} scatters (Undying Remnant)`, lines, { actions: [REFORM(actor)] });
}
export async function undyingReady(actor, why = "Start of its turn: click a square within 30 feet of where it scattered.") {
    const f = actor?.getFlag?.(MODULE_ID, "undyingRemnant");
    if (!f?.scattered || f.scattered.ready) return;
    await actor.setFlag(MODULE_ID, "undyingRemnant", { ...f, scattered: { ...f.scattered, ready: true } });
    return card(actor, `${actor.name} reforms (Undying Remnant)`, [why], { actions: [REFORM(actor)] });
}
OPS.reform = async ({ actorUuid, point, sceneId = null, levelId = null, tokenUuid = null, placed = false, from = null }) => {
    const actor = actorFrom(actorUuid), f = actor?.getFlag(MODULE_ID, "undyingRemnant");
    if (!f?.scattered) return refuse("Undying Remnant: you aren't scattered.");
    // (round 25) outside any running encounter there is no next turn to wait for: the reform is open (a missed encounter end too)
    if (!f.scattered.ready && inRunningCombat(actor)) return refuse("Undying Remnant: you reform at the start of your next turn.");
    // no token on record: only the GM's own pick counts, never a guess
    const byGM = !from || !!game.users?.get?.(from)?.isGM, known = f.scattered.token ?? (byGM ? tokenUuid : null);
    if (!known) return refuse("Undying Remnant: it isn't clear which token scattered. The GM selects the token to bring back, then presses Reform.");
    const t = fromUuidSync(known), s0 = t ? sq(t) : null;
    // the place, level, elevation and visibility it had when it scattered; with no record, only what the GM confirmed the token shows now
    const snap = f.scattered.token ? f.scattered : (f.scattered.candidates ?? []).find((c) => c.token === known) ?? (byGM && placed && t ? { at: { x: s0.x, y: s0.y }, z: t.elevation ?? 0, level: t.level ?? null, hidden: false } : null);
    if (!snap) return refuse("Undying Remnant: there's no record of where that token was when it scattered. The GM moves it to that square, selects it and presses Reform.");
    const at = snap.at, level = snap.level ?? null;
    if ( t?.actor?.uuid !== actor.uuid) return refuse("Undying Remnant: the token that scattered is gone. The GM puts it back by hand.");
    if (t && sceneId && t.parent?.id !== sceneId) return refuse(`Undying Remnant: it scattered on ${t.parent?.name ?? "another scene"}. Open that scene and click a square there.`);
    if (level && t && ((levelId && levelId !== level) || (t.level && t.level !== level))) return refuse("Undying Remnant: it scattered on another level of this scene. Reform on that level (the GM moves its token back if it was moved).");
    if (!point || !t) return refuse("Undying Remnant: click a square on the scene (your token must be on it).");
    const s = sq(t);
    if (at && M.tokenDistance({ x: at.x, y: at.y, w: s.w, h: s.h }, { x: point.x, y: point.y, w: s.w, h: s.h }) > 30) return refuse("Undying Remnant: that square is more than 30 feet from where you scattered.");
    // (round 35) an open space on the map, like any placement (no stacking; the text never says who is there)
    const scene = t.parent ?? canvas.scene, z = snap.z ?? t.elevation ?? 0;
    { const no = placementProblem({ scene, spot: { x: point.x, y: point.y, w: s.w, h: s.h, z }, level: level ?? t.level ?? null, ignore: [t.id], sight: false, effect: false }); if (no) return refuse(`Undying Remnant: ${no}`); }
    const g = scene.grid.size;
    await placeAt(t, point.x * g, point.y * g, z);
    await t.update({ hidden: snap.hidden ?? false }, quietOpts());   // one the GM had hidden stays hidden
    const hp = undyingHp(actor);
    await actor.update({ "system.attributes.hp.value": hp });
    await effectOn(actor, "Effect: Scattered (Undying Remnant)")?.delete();
    await actor.setFlag(MODULE_ID, "undyingRemnant", { until: f.until, scattered: null });
    return card(actor, `${actor.name} reforms (Undying Remnant)`, [`Back with ${hp} Hit Points.`]);
};

/** (round 27) for the unit tests: the delayed-impact and hanging-shot paths. */
export const _delayed = { landPending, shotHits, runTimers, volleyTravel, deleteCombat: onDeleteCombat, side, isAlly };
