// A stand and its user share Hit Points. One effect that catches both (a fireball, a burst of healing) changes them once, by the greater
// amount: the second body only takes what its own result adds. Each damage roll gets an id when it's rolled; the id stays on its parts
// through halving, doubling and the chat log, so it works from PF2e's own damage buttons and from other modules' cards.
import { hitIdOf, remaining, sameUse } from "./shared-math.js";
import { isOneBody } from "./one-body.js";
import { reciprocal } from "./stand-pairs-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
export const HIT = "standHit";
const OPTION = `${MODULE_ID}-hit`;
const RECORDS = new Map();    // "<user uuid>|<effect id>" → { <actor uuid>: { delta, at, turn } }, on every client
const APPLYING = new Map();   // actor uuid → { id, raw }, on the client applying the damage

const turnOf = () => (game.combat?.started ? `${game.combat.id}.${game.combat.round}.${game.combat.turn}` : null);
const from = (uuid) => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };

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

const plainId = (args) => (typeof args.damage === "number" && args.damage < 0 ? `heal:${args.item?.uuid ?? ""}:${args.damage}` : null);
const otherBody = (pair, uuid) => (pair.user.uuid === uuid ? pair.stand : pair.user);

/** What the same effect already did to the other body, if it's still the same use. */
function creditOf(pair, id, uuid) {
    const record = RECORDS.get(`${pair.user.uuid}|${id}`)?.[otherBody(pair, uuid).uuid];
    return sameUse(record, { turn: turnOf(), now: Date.now(), plain: id.startsWith("heal:") }) ? record.delta : 0;
}

/** The other body's change is copied over by the GM's client: wait for it, so the second change starts from the shared total. */
async function settled({ user, stand }) {
    const same = () => { const a = user.system.attributes.hp, b = stand.system.attributes.hp; return a.value === b.value || Math.min(a.value, b.max) === b.value || Math.min(b.value, a.max) === a.value; };
    for (let i = 0; i < 40 && !same(); i++) await new Promise((r) => setTimeout(r, 50));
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

function wrapDamage() {
    let proto = CONFIG.PF2E?.Actor?.documentClasses?.character?.prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, "applyDamage")) proto = Object.getPrototypeOf(proto);
    if (!proto || proto.applyDamage.__standHit) return;
    const orig = proto.applyDamage;
    const wrapped = async function (args = {}) {
        const pair = sharedPair(this), id = pair && !args.final ? hitIdOf(args.damage, HIT) ?? plainId(args) : null;
        if (!id) return orig.call(this, args);
        const uuid = this.uuid, live = pair.user.uuid === uuid ? pair.user : pair.stand, credit = creditOf(pair, id, uuid);
        if (credit) await settled(pair);
        const breakdown = [...(args.breakdown ?? [])], entry = { id, raw: 0 };
        // (PF2e works out resistances, shields and hardness first; this is its last step before the Hit Points change.)
        const own = Object.prototype.hasOwnProperty.call(this, "calculateHealthDelta") ? this.calculateHealthDelta : null;
        const calculate = this.calculateHealthDelta;
        this.calculateHealthDelta = (given) => {
            entry.raw = given.delta;
            if (!credit) return calculate.call(this, given);
            const delta = remaining(given.delta, credit), hp = live.system.attributes.hp;
            if (delta !== given.delta) breakdown.push(`Shared Hit Points: ${Math.abs(given.delta - delta)} already ${given.delta > 0 ? "taken" : "healed"} from this effect`);
            return calculate.call(this, { ...given, hp: { ...given.hp, value: hp.value, temp: hp.temp }, delta });
        };
        APPLYING.set(uuid, entry);
        try { return await orig.call(this, { ...args, breakdown }); }
        finally {
            if (APPLYING.get(uuid) === entry) APPLYING.delete(uuid);
            if (own) this.calculateHealthDelta = own; else delete this.calculateHealthDelta;
        }
    };
    wrapped.__standHit = true;
    // (automation.js marks its own wrapper: it stays recognisable under this one)
    wrapped.__stand = orig.__stand;
    proto.applyDamage = wrapped;
}

/** Persistent damage from one effect stays on one body, the greater of the two. */
function onePersistent(item) {
    const entry = item.type === "condition" && item.slug === "persistent-damage" && item.actor ? APPLYING.get(item.actor.uuid) : null;
    const pair = entry ? sharedPair(item.actor) : null;
    if (!pair) return;
    const average = (c) => { try { return new Roll(c._source.system.persistent.formula).evaluateSync({ minimize: true }).total + new Roll(c._source.system.persistent.formula).evaluateSync({ maximize: true }).total; } catch { return 0; } };
    const type = item._source.system.persistent?.damageType;
    const twin = otherBody(pair, item.actor.uuid).itemTypes.condition.find((c) => c.slug === "persistent-damage"
        && c.getFlag(MODULE_ID, "hit") === entry.id && c._source.system.persistent?.damageType === type);
    if (twin && average(twin) >= average(item)) return false;
    if (twin) twin.delete().catch((e) => console.error(MODULE_ID, e));
    item.updateSource({ [`flags.${MODULE_ID}.hit`]: entry.id });
}

export function registerSharedHits() {
    Hooks.once("ready", () => { wrapEvaluate(); wrapDamage(); });
    Hooks.on("preCreateItem", onePersistent);
    // the effect and its full amount travel with the update, so every client knows what this body took
    Hooks.on("preUpdateActor", (actor, _changes, options) => { const entry = APPLYING.get(actor.uuid); if (entry?.raw) options[OPTION] = { id: entry.id, delta: entry.raw }; });
    Hooks.on("updateActor", (actor, _changes, options) => {
        const hit = options?.[OPTION], pair = hit || options?.damageUndo ? sharedPair(actor) : null;
        if (!pair) return;
        if (options.damageUndo) {   // PF2e's undo: this body's latest hit no longer counts
            const last = [...RECORDS].filter(([key, r]) => key.startsWith(`${pair.user.uuid}|`) && r[actor.uuid]).pop();
            if (last) delete last[1][actor.uuid];
            return;
        }
        const key = `${pair.user.uuid}|${hit.id}`, record = RECORDS.get(key) ?? {};
        record[actor.uuid] = { delta: hit.delta, at: Date.now(), turn: turnOf() };
        RECORDS.delete(key);
        RECORDS.set(key, record);
        if (RECORDS.size > 200) RECORDS.delete(RECORDS.keys().next().value);
    });
}
