// A stand and its user share Hit Points, temporary ones too. One effect that catches both (a fireball, a burst of healing) changes them once,
// by the greater amount: the second body only takes what its own result adds. An effect is known by its id: the damage roll's own (stamped
// when it's rolled, kept through halving, doubling and the chat log), or `effectUse` in applyDamage's arguments, which a card that rolls
// again for each creature passes: actor.applyDamage({ damage, token, effectUse: "<the same text for every creature this use hits>" }).
import { hitIdOf, isNewUse, raceResult, remaining, takeFrom, undoShortfall } from "./shared-math.js";
import { isOneBody } from "./one-body.js";
import { reciprocal } from "./stand-pairs-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
export const HIT = "standHit";
const OPTION = `${MODULE_ID}-hit`, MARK = "stand-hit:";
const RECORDS = new Map();   // "<user uuid>|<effect id>" → { <actor uuid>: { raw, applied, credit, before } }, on every client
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
const recordOf = (pair, id) => RECORDS.get(`${pair.user.uuid}|${id}`) ?? {};

const markIn = (options) => [...(options ?? [])].find((o) => typeof o === "string" && o.startsWith(MARK))?.slice(MARK.length) ?? null;
/** The effect a hit comes from: what the caller says, the roll's id, or the id its chat message carries (PF2e turns healing into a number). */
const effectOf = (args) => (args.effectUse ? String(args.effectUse).replace(/\s+/g, "_") : null) ?? hitIdOf(args.damage, HIT) ?? markIn(args.rollOptions);

/** The other body's change is copied over by one client: wait for it, so the second change starts from the shared total. */
async function settled({ user, stand }) {
    const same = () => { const a = poolOf(user), b = poolOf(stand); return a.temp === b.temp && (a.value === b.value || Math.min(a.value, b.max) === b.value || Math.min(b.value, a.max) === a.value); };
    for (let i = 0; i < 40 && !same(); i++) await new Promise((r) => setTimeout(r, 50));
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
    const record = recordOf(pair, id), credit = isNewUse(record, uuid) ? 0 : record[other.uuid]?.raw ?? 0;
    const pool = { ...poolOf(live), temp: Math.max(poolOf(live).temp, poolOf(other).temp) };
    const copy = actor === live && live.getContextualClone ? live.getContextualClone([], []) : actor;
    if (copy !== live) for (const hp of [copy._source?.system?.attributes?.hp, copy.system.attributes.hp]) if (hp) Object.assign(hp, { value: pool.value, temp: pool.temp });
    const breakdown = [...(args.breakdown ?? [])], hit = { id, raw: 0, applied: 0, credit, before: pool };
    const own = { calculateHealthDelta: copy.calculateHealthDelta, update: copy.update, createEmbeddedDocuments: copy.createEmbeddedDocuments };
    let written = false;
    // (PF2e works out resistances, shields and hardness first; this is its last step before the Hit Points change.)
    copy.calculateHealthDelta = (given) => {
        hit.raw = given.delta;
        hit.applied = remaining(given.delta, credit);
        if (hit.applied !== given.delta) breakdown.push(`Shared Hit Points: ${Math.abs(given.delta - hit.applied)} already ${given.delta > 0 ? "taken" : "healed"} from this effect`);
        return own.calculateHealthDelta.call(copy, { ...given, hp: { ...given.hp, value: pool.value, temp: pool.temp }, delta: hit.applied });
    };
    copy.update = (changes, context = {}) => {
        if (!Number.isFinite(context?.damageTaken)) return own.update.call(copy, changes, context);
        written = true;
        return own.update.call(copy, changes, { ...context, [OPTION]: hit });
    };
    copy.createEmbeddedDocuments = (type, data, operation = {}) => own.createEmbeddedDocuments.call(copy, type, data, { ...operation, [OPTION]: { id } });
    try {
        await orig.call(copy, { ...args, breakdown, rollOptions: new Set([...(args.rollOptions ?? [])].filter((o) => !String(o).startsWith(MARK)).concat(`${MARK}${id}`)) });
    } finally {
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

/** PF2e's undo, for the effect its damage message names. What the other body's own result adds by itself is taken now. */
function wrapUndo() {
    const proto = actorProto("undoDamage");
    if (!proto || proto.undoDamage.__standHit) return;
    const orig = proto.undoDamage;
    const wrapped = function (applied) {
        const pair = sharedPair(this), message = pair && game.messages.contents.findLast((m) => m.flags.pf2e?.appliedDamage === applied);
        const id = markIn(message?.flags.pf2e?.context?.options);
        if (!id) return orig.call(this, applied);
        return inTurn(pair, async () => {
            await settled(pair);
            const record = recordOf(pair, id), more = undoShortfall(record[this.uuid], record[otherBody(pair, this.uuid).uuid]);
            let writing = null;
            const facade = Object.create(this, {
                deleteEmbeddedDocuments: { value: (...args) => this.deleteEmbeddedDocuments(...args) },
                update: { value: (changes, context = {}) => {
                    const now = poolOf(this), key = "system.attributes.hp";
                    const next = takeFrom({ value: changes[`${key}.value`] ?? now.value, temp: changes[`${key}.temp`] ?? now.temp, max: now.max }, more);
                    writing = this.update({ ...changes, [`${key}.value`]: next.value, [`${key}.temp`]: next.temp, [`flags.${MODULE_ID}.hit`]: foundry.utils.randomID() }, { ...context, [OPTION]: { id, undo: true } });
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

/** Two clients applied the same effect to the two bodies at once, neither having seen the other: the active GM's client sets the shared total. */
async function reconcile(pair, first, second) {
    const pool = raceResult(first, second);
    if (!pool) return;
    await new Promise((r) => setTimeout(r, 250));
    for (const body of [pair.user, pair.stand]) {
        const now = poolOf(body), value = Math.min(pool.value, now.max);
        if (now.value !== value || now.temp !== pool.temp) await body.update({ "system.attributes.hp.value": value, "system.attributes.hp.temp": pool.temp }, { [MODULE_ID]: { quiet: true } });
    }
}

function recordHit(actor, hit) {
    const pair = sharedPair(actor);
    if (!pair) return;
    const key = `${pair.user.uuid}|${hit.id}`, other = otherBody(pair, actor.uuid).uuid;
    let record = RECORDS.get(key) ?? {};
    if (hit.undo) {
        delete record[actor.uuid];
        if (record[other]) record[other].applied = record[other].raw;
    } else {
        if (isNewUse(record, actor.uuid)) record = {};
        const first = record[other];
        record[actor.uuid] = { raw: hit.raw, applied: hit.applied, credit: hit.credit, before: hit.before };
        if (first && game.user === game.users.activeGM) reconcile(pair, first, record[actor.uuid]).catch((e) => console.error(MODULE_ID, e));
    }
    RECORDS.delete(key);
    RECORDS.set(key, record);
    if (RECORDS.size > 2000) RECORDS.delete(RECORDS.keys().next().value);
}

export function registerSharedHits() {
    Hooks.once("ready", () => { wrapEvaluate(); wrapDamage(); wrapUndo(); });
    Hooks.on("preCreateItem", onePersistent);
    // PF2e's healing buttons pass on their message's roll options, not its roll: the roll's id goes among them.
    Hooks.on("preCreateChatMessage", (message) => {
        const context = message.flags?.pf2e?.context, id = context?.type === "damage-taken" ? null : message.rolls?.map((r) => hitIdOf(r, HIT)).find(Boolean);
        if (id && !markIn(context?.options)) message.updateSource({ "flags.pf2e.context.options": [...(context?.options ?? []), `${MARK}${id}`] });
    });
    // The effect and both amounts travel with the update, so every client knows what this body took.
    Hooks.on("updateActor", (actor, _changes, options) => { if (options?.[OPTION]) recordHit(actor, options[OPTION]); });
}
