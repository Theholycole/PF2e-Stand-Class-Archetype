// A stand and its user share Hit Points, temporary ones too. One effect that catches both (a fireball, a burst of healing) changes them once,
// by the greater amount: the second body only takes what its own result adds. An effect is known by its id: the damage roll's own (stamped
// when it's rolled, kept through halving, doubling and the chat log), or `effectUse` in applyDamage's arguments, which a card that rolls
// again for each creature passes: actor.applyDamage({ damage, token, effectUse: "<the same text for every creature this use hits>" }).
import { addLost, hitIdOf, isNewUse, lostBetween, raceResult, remaining, undoHit, within } from "./shared-math.js";
import { isOneBody } from "./one-body.js";
import { reciprocal } from "./stand-pairs-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
export const HIT = "standHit";
export const MIRROR = `${MODULE_ID}-mirror`;
export const OPTION = `${MODULE_ID}-hit`;
const MARK = "stand-hit:";
const LOST = `${MODULE_ID}-lost`;
// Each use of an effect on a pair, on every client: { before: the pool it found, bodies: { <actor uuid>: { raw, credit, before, entry } },
// lost: what the pool really lost to it }. LATEST by "<user uuid>|<effect id>", USES by the use's own id, which each damage message keeps.
const LATEST = new Map(), USES = new Map();
const COVERED = new Set();    // the hits being applied on this client
const RACES = new Set();      // user uuids whose crossed hits are being set right (the active GM's client)
const CHANGES = new Map();    // user uuid → its pool's latest changes, in order: { seq, lost }
let SEQ = 0;
const QUEUES = new Map();    // user uuid → the pair's last application on this client

const from = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const poolOf = (actor) => { const hp = actor.system.attributes.hp; return { value: hp.value, temp: hp.temp ?? 0, max: hp.max }; };

/** The two bodies that share Hit Points with this actor, or null (no link both ways, one body, apart, or the setting is off). */
export function sharedPair(actor) {
    if (!actor || !game.settings.get(MODULE_ID, "sharedHp")) return null;
    const isUser = actor.type === "character";
    const user = isUser ? from(actor.uuid) ?? actor : from(actor.getFlag?.(MODULE_ID, "user"));
    if (!user || isOneBody(user)) return null;
    const stand = isUser ? from(user.getFlag(MODULE_ID, "stand")) : from(actor.uuid) ?? actor;
    if (!stand || !reciprocal(user.uuid, stand.getFlag(MODULE_ID, "user"), user.getFlag(MODULE_ID, "stand"), stand.uuid)) return null;
    return stand.getFlag(MODULE_ID, "outOfSight") ? null : { user, stand };
}
const otherBody = (pair, uuid) => (pair.user.uuid === uuid ? pair.stand : pair.user);
const keep = (map, key, value) => { map.delete(key); map.set(key, value); if (map.size > 2000) map.delete(map.keys().next().value); };
/** Still the same two, sharing Hit Points now. */
const still = (pair) => sharedPair(from(pair.user.uuid))?.stand.uuid === pair.stand.uuid;
/** The use a hit on this body belongs to: the other body's, or a new one; and what the other body took from it. */
function useOf(pair, id, uuid) {
    const latest = LATEST.get(`${pair.user.uuid}|${id}`), other = latest && !isNewUse(latest.bodies, uuid) ? latest.bodies[otherBody(pair, uuid).uuid] : null;
    return other ? { use: latest.use, credit: other.raw } : { use: foundry.utils.randomID(), credit: 0 };
}

const markIn = (options) => [...(options ?? [])].find((o) => typeof o === "string" && o.startsWith(MARK))?.slice(MARK.length) ?? null;
/** The effect a hit comes from: what the caller says, the roll's id, or the id its chat message carries (PF2e turns healing into a number). */
const effectOf = (args) => (args.effectUse ? String(args.effectUse).replace(/\s+/g, "_") : null) ?? hitIdOf(args.damage, HIT) ?? markIn(args.rollOptions);

/** The client that applies a hit writes the shared total to the other body too, before its next hit (else main.js copies it over). */
async function copyTo(pair, other, pool) {
    if (!still(pair)) return;   // linked to another stand, or out of sight, since
    const now = poolOf(other), value = Math.min(pool.value, now.max);
    if (now.value !== value || now.temp !== pool.temp) await other.update({ "system.attributes.hp.value": value, "system.attributes.hp.temp": pool.temp }, { [MIRROR]: true });
}

/** Another client may still be copying: wait for it, so the next change starts from the shared total. */
async function settled(pair) {
    const { user, stand } = pair;
    const same = () => { const a = poolOf(user), b = poolOf(stand); return a.temp === b.temp && (a.value === b.value || Math.min(a.value, b.max) === b.value || Math.min(b.value, a.max) === a.value); };
    for (let i = 0; i < 40 && !same() && still(pair); i++) await new Promise((r) => setTimeout(r, 50));
}

/** One application at a time for a pair on this client (never waiting more than 5 seconds, for one that itself applies more). */
function inTurn(pair, run) {
    const key = pair.user.uuid, last = QUEUES.get(key) ?? Promise.resolve();
    const next = Promise.race([last, new Promise((r) => setTimeout(r, 5000))]).then(run);
    const done = next.catch(() => null);
    QUEUES.set(key, done);
    done.then(() => { if (QUEUES.get(key) === done) QUEUES.delete(key); });
    return next;
}

/** Stamp a roll's parts with an effect id (kept if there is one, unless `replace`). */
export function stampHit(roll, id = null, replace = false) {
    if (!roll || (!replace && hitIdOf(roll, HIT))) return roll;
    id ??= foundry.utils.randomID();
    const parts = roll.instances ?? [];
    if (parts.length) for (const part of parts) (part.options ??= {})[HIT] = id;
    else (roll.options ??= {})[HIT] = id;
    return roll;
}

function wrapEvaluate() {
    const Roll = (CONFIG.Dice?.rolls ?? []).find((r) => r?.name === "DamageRoll");
    if (!Roll || Roll.prototype.evaluate.__standHit) return;
    const orig = Roll.prototype.evaluate;
    const wrapped = async function (...args) { return stampHit(await orig.apply(this, args)); };
    wrapped.__standHit = true;
    Roll.prototype.evaluate = wrapped;
}

const actorProto = (method) => {
    let proto = CONFIG.PF2E?.Actor?.documentClasses?.character?.prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, method)) proto = Object.getPrototypeOf(proto);
    return proto;
};

/** Apply one hit through a copy of the actor, as PF2e's own damage buttons do: nothing of this hit is ever left on the actor itself. */
async function applyShared(orig, actor, args, pair, id) {
    const uuid = actor.uuid, other = otherBody(pair, uuid), live = otherBody(pair, other.uuid);
    await settled(pair);
    if (!still(pair)) return orig.call(actor, args);
    const { use, credit } = useOf(pair, id, uuid);
    const pool = { ...poolOf(live), temp: Math.max(poolOf(live).temp, poolOf(other).temp) };
    const copy = actor === live && live.getContextualClone ? live.getContextualClone([], []) : actor;
    if (copy !== live) for (const hp of [copy._source?.system?.attributes?.hp, copy.system.attributes.hp]) if (hp) Object.assign(hp, { value: pool.value, temp: pool.temp });
    const breakdown = [...(args.breakdown ?? [])], hit = { id, use, uuid, raw: 0, credit, before: pool, lost: { value: 0, temp: 0 }, both: !!other.isOwner };
    const own = { calculateHealthDelta: copy.calculateHealthDelta, update: copy.update, createEmbeddedDocuments: copy.createEmbeddedDocuments };
    let written = false;
    // (PF2e works out resistances, shields and hardness first; this is its last step before the Hit Points change.)
    copy.calculateHealthDelta = (given) => {
        hit.raw = given.delta;
        const delta = remaining(given.delta, credit);
        if (delta !== given.delta) breakdown.push(`Shared Hit Points: ${Math.abs(given.delta - delta)} already ${given.delta > 0 ? "taken" : "healed"} from this effect`);
        const result = own.calculateHealthDelta.call(copy, { ...given, hp: { ...given.hp, value: pool.value, temp: pool.temp }, delta });
        hit.lost = lostBetween(pool, { value: result.updates["system.attributes.hp.value"] ?? pool.value, temp: result.updates["system.attributes.hp.temp"] ?? pool.temp });
        return result;
    };
    copy.update = async (changes, context = {}) => {
        if (!Number.isFinite(context?.damageTaken)) return own.update.call(copy, changes, context);
        written = true;
        const result = await own.update.call(copy, changes, { ...context, [OPTION]: hit });
        if (result && hit.both) await copyTo(pair, other, { value: pool.value - hit.lost.value, temp: pool.temp - hit.lost.temp });
        return result;
    };
    copy.createEmbeddedDocuments = (type, data, operation = {}) => own.createEmbeddedDocuments.call(copy, type, data, { ...operation, [OPTION]: { id } });
    COVERED.add(hit);
    try {
        await orig.call(copy, { ...args, breakdown, rollOptions: new Set([...(args.rollOptions ?? [])].filter((o) => !String(o).startsWith(MARK)).concat(`${MARK}${id}`)) });
    } finally {
        COVERED.delete(hit);
        if (copy === live) for (const key of Object.keys(own)) delete copy[key];
    }
    // (All of it already counted: nothing was written, so say what this body's own result was.)
    if (hit.raw && !written) await live.update({ [`flags.${MODULE_ID}.hit`]: foundry.utils.randomID() }, { [OPTION]: hit, render: false });
    return actor;
}

function wrapDamage() {
    const proto = actorProto("applyDamage");
    if (!proto || proto.applyDamage.__standHit) return;
    const orig = proto.applyDamage;
    const wrapped = function (args = {}) {
        const pair = args.final ? null : sharedPair(this), id = pair ? effectOf(args) : null;
        return id ? inTurn(pair, () => applyShared(orig, this, args, pair, id)) : orig.call(this, args);
    };
    wrapped.__standHit = true;
    // (automation.js marks its own wrapper: it stays recognisable under this one)
    wrapped.__stand = orig.__stand;
    proto.applyDamage = wrapped;
}

/** For a module that writes Hit Points itself: what's left of its damage (or negative healing) for this body, and the options for its update.
 *  Null when this body shares with nobody. Read the actor's Hit Points after this, not before: it waits for the shared total. */
export async function shareHit(actor, raw, effectUse) {
    const pair = sharedPair(actor), id = effectOf({ effectUse });
    if (!pair || !id) return null;
    await settled(pair);
    if (!still(pair)) return null;
    const { use, credit } = useOf(pair, id, actor.uuid);
    return { delta: remaining(raw, credit), options: { [OPTION]: { id, use, raw, credit, before: poolOf(actor), lost: null } } };
}

/** PF2e's undo, for the effect its damage message names: the pool gets back all the effect took, less what the other body's own result takes. */
function wrapUndo() {
    const proto = actorProto("undoDamage");
    if (!proto || proto.undoDamage.__standHit) return;
    const orig = proto.undoDamage;
    const wrapped = function (applied) {
        const pair = sharedPair(this), message = pair && game.messages.contents.findLast((m) => m.flags.pf2e?.appliedDamage === applied);
        const use = message?.getFlag(MODULE_ID, "use");
        if (!use) return orig.call(this, applied);
        return inTurn(pair, async () => {
            await settled(pair);
            const record = USES.get(use), mine = record?.bodies[this.uuid];
            if (!mine || !still(pair)) return orig.call(this, applied);   // from before this client was opened, or no longer shared
            const other = otherBody(pair, this.uuid), both = !!other.isOwner, pool = poolOf(this);
            const { back, lost: left } = undoHit(record, mine.raw, record.bodies[other.uuid]), next = within(pool, back);
            let writing = null;
            const facade = Object.create(this, {
                deleteEmbeddedDocuments: { value: (...args) => this.deleteEmbeddedDocuments(...args) },
                update: { value: (changes, context = {}) => {
                    const key = "system.attributes.hp";
                    writing = this.update({ ...changes, [`${key}.value`]: next.value, [`${key}.temp`]: next.temp, [`flags.${MODULE_ID}.hit`]: foundry.utils.randomID() }, { ...context, [OPTION]: { use, undo: true, lost: lostBetween(pool, next), left, both } })
                        .then(async (result) => { if (result && both) await copyTo(pair, other, next); return result; });
                    return writing;
                } },
            });
            const result = await orig.call(facade, applied);
            await writing;
            return result;
        });
    };
    wrapped.__standHit = true;
    proto.undoDamage = wrapped;
}

/** Persistent damage from one effect stays on one body, the greater of the two. */
function onePersistent(item, _data, options) {
    const id = item.type === "condition" && item.slug === "persistent-damage" && item.actor ? options?.[OPTION]?.id : null;
    const pair = id ? sharedPair(item.actor) : null;
    if (!pair) return;
    const average = (c) => { try { return new Roll(c._source.system.persistent.formula).evaluateSync({ minimize: true }).total + new Roll(c._source.system.persistent.formula).evaluateSync({ maximize: true }).total; } catch { return 0; } };
    const type = item._source.system.persistent?.damageType;
    const twin = otherBody(pair, item.actor.uuid).itemTypes.condition.find((c) => c.slug === "persistent-damage"
        && c.getFlag(MODULE_ID, "hit") === id && c._source.system.persistent?.damageType === type);
    if (twin && average(twin) >= average(item)) return false;
    if (twin) twin.delete().catch((e) => console.error(MODULE_ID, e));
    item.updateSource({ [`flags.${MODULE_ID}.hit`]: id });
}

/** Two clients applied the same effect to the two bodies at once, neither having seen the other. The active GM's client works out the shared
 *  total: the pool the first of them found, less every change since. */
async function reconcile(pair, { before, entry }) {
    const key = pair.user.uuid;
    if (RACES.has(key)) return;   // (one under way counts every later change too)
    RACES.add(key);
    try {
        await inTurn(pair, async () => {
            // (Worked out from what happened, not from what either body shows now: both clients' copies may still be landing.)
            for (let tries = 0; tries < 8; tries++) {
                await new Promise((r) => setTimeout(r, 200));
                if (!still(pair)) return;
                const since = (CHANGES.get(key) ?? []).filter((c) => c.seq >= entry.seq).reduce((sum, c) => addLost(sum, c.lost), { value: 0, temp: 0 });
                const total = within(before, lostBetween({ value: 0, temp: 0 }, since));
                if ([pair.user, pair.stand].map((body) => poolOf(from(body.uuid) ?? body)).every((hp) => hp.value === Math.min(total.value, hp.max) && hp.temp === total.temp)) return;
                await copyTo(pair, pair.user, total);
                await copyTo(pair, pair.stand, total);
            }
        });
    } finally { RACES.delete(key); }
}

/** What an update takes from the pool travels with it, less the copies from one body to the other. */
function measure(actor, changes, options) {
    const hp = changes?.system?.attributes?.hp;
    if (!hp || (hp.value === undefined && hp.temp === undefined) || options[MIRROR] || !sharedPair(actor)) return;
    const now = poolOf(actor);
    options[LOST] = lostBetween(now, { value: hp.value ?? now.value, temp: hp.temp ?? now.temp });
}

/** Every change to a pair's pool, in order; and for a hit, what each body took. */
function noteChange(actor, options) {
    const hit = options?.[OPTION], lost = hit?.lost ?? options?.[LOST];
    if ((!hit && !lost) || options[MIRROR]) return;
    const pair = sharedPair(actor);
    if (!pair) return;
    const entry = { seq: ++SEQ, lost: lost ?? { value: 0, temp: 0 } };
    CHANGES.set(pair.user.uuid, [...(CHANGES.get(pair.user.uuid) ?? []), entry].slice(-60));
    if (hit?.undo) {
        const record = USES.get(hit.use);
        if (record) { delete record.bodies[actor.uuid]; record.lost = hit.left; }
    } else if (hit?.use) recordHit(actor, pair, hit, entry);
}

function recordHit(actor, pair, hit, entry) {
    const key = `${pair.user.uuid}|${hit.id}`, other = otherBody(pair, actor.uuid).uuid, mine = { raw: hit.raw, credit: hit.credit, before: hit.before, entry };
    let record = USES.get(hit.use) ?? LATEST.get(key);
    const first = record?.bodies[other];
    if (!first || isNewUse(record.bodies, actor.uuid)) record = { use: hit.use, before: hit.before, bodies: { [actor.uuid]: mine }, lost: entry.lost };
    else {
        record.bodies[actor.uuid] = mine;
        const crossed = raceResult(first, mine);
        // (Neither saw the other: together they took the greater of the two, so the second adds only what the first didn't take.)
        if (crossed) entry.lost = lostBetween(lostBetween(first.before, crossed), first.entry.lost);
        record.lost = addLost(record.lost, entry.lost);
        if (crossed && game.user === game.users.activeGM) reconcile(pair, first).catch((e) => console.error(MODULE_ID, e));
    }
    keep(LATEST, key, record);
    keep(USES, hit.use, record);
}

/** A damage message keeps which use of the effect it was. A hit that was all counted already has nothing for PF2e to undo, so its message gets the undo here: the other body's may be undone later. */
function undoable(message) {
    const data = message.flags?.pf2e, id = markIn(data?.context?.options), hits = id ? [...COVERED].filter((h) => h.id === id && h.raw) : [];
    const uuid = (message.speakerActor ?? message.actor)?.uuid, hit = hits.find((h) => h.uuid === uuid) ?? (hits.length === 1 ? hits[0] : null);
    if (!hit) return;
    message.updateSource({ [`flags.${MODULE_ID}.use`]: hit.use });
    if (data.appliedDamage || !hit.credit) return;
    const box = document.createElement("div");
    box.innerHTML = message.content;
    const statements = box.querySelector(".damage-taken .statements");
    if (!statements) return;
    (statements.parentElement.querySelector(".iwr") ?? statements).insertAdjacentHTML("afterend", '<button type="button" class="revert-damage" data-action="revertDamage" data-tooltip="PF2E.RevertDamage.ButtonTooltip" data-tooltip-direction="UP"><i class="fa-solid fa-rotate-left"></i></button>');
    message.updateSource({ content: box.innerHTML, "flags.pf2e.appliedDamage": { uuid: hit.uuid, isHealing: hit.raw < 0, shield: null, persistent: [], updates: [{ path: "system.attributes.hp.value", value: 0 }] } });
}

export function registerSharedHits() {
    Hooks.once("ready", () => { wrapEvaluate(); wrapDamage(); wrapUndo(); });
    Hooks.on("preCreateItem", onePersistent);
    // PF2e's healing buttons pass on their message's roll options, not which roll: a message with one damage roll puts its id among them.
    Hooks.on("preCreateChatMessage", (message) => {
        const context = message.flags?.pf2e?.context;
        if (context?.type === "damage-taken") return undoable(message);
        const ids = (message.rolls ?? []).map((r) => hitIdOf(r, HIT)).filter(Boolean);
        if (ids.length === 1 && !markIn(context?.options)) message.updateSource({ "flags.pf2e.context.options": [...(context?.options ?? []), `${MARK}${ids[0]}`] });
    });
    // The effect and both amounts travel with the update, so every client knows what this body took.
    Hooks.on("preUpdateActor", measure);
    Hooks.on("updateActor", (actor, _changes, options) => noteChange(actor, options));
}
