// (0.5.28, Cole 12-11, AoN Rules 3682) The stand's Strikes, AC and saves pick up its user's runes (stand-runes-math.js): an effect on
// the stand, "Stand Runes (your user's)", rewritten whenever the user's gear changes (invest, wear, hold, etch a rune).
import { runeRules, standRunes } from "./stand-runes-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "userRunes";
const standOf = (user) => { const uuid = user?.getFlag?.(MODULE_ID, "stand"); try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };

/** The user's gear as the math reads it. */
export function gearOf(user) {
    return { items: user.items.filter((i) => i.isOfType?.("physical")).map((i) => ({
        name: i.name, slug: i.slug ?? null, type: i.type,
        runes: { potency: i.system.runes?.potency ?? 0, striking: i.system.runes?.striking ?? 0, resilient: i.system.runes?.resilient ?? 0, property: [...(i.system.runes?.property ?? [])] },
        invested: !!i.isInvested, worn: !!(i.isWorn ?? i.isEquipped), held: !!i.isHeld,
        // armor counts only in its armor slot (a spare suit in a pack is "worn" for carrying but not equipped)
        equipped: i.type === "armor" ? !!(i.system.equipped?.inSlot ?? i.isEquipped) : undefined,
    })) };
}

function writesHere(stand, userId) {
    if (game.users.activeGM) return game.user === game.users.activeGM;
    return stand.isOwner && (!userId || userId === game.user.id);
}

/** (0.5.28) The Final Stand's premade stands carry their user's +1 striking handwraps and +1 armor baked in by hand (+1 to Strikes, a
 *  second die, +1 AC, "the runes of the user's …" on each Strike). With the runes now automatic that would count twice, so the baked
 *  part comes off once, and the Stand Runes effect gives it back (following the user's gear from then on). */
export const BAKED = /<p>\+1 striking: the runes of the user's \+1 striking handwraps of mighty blows\.<\/p>/;
export async function unbakePremade(stand) {
    const baked = stand.itemTypes.melee.filter((i) => BAKED.test(i.system.description?.value ?? ""));
    if (!baked.length) return false;
    const upd = baked.map((i) => {
        const rolls = foundry.utils.deepClone(i._source.system.damageRolls);
        for (const r of Object.values(rolls)) r.damage = String(r.damage).replace(/^2d/, "1d");
        return { _id: i.id, "system.bonus.value": i._source.system.bonus.value - 1, "system.damageRolls": rolls, "system.description.value": (i.system.description.value ?? "").replace(BAKED, "") };
    });
    await stand.updateEmbeddedDocuments("Item", upd);
    // (12-28) the stored AC: the prepared one already has the Stand Runes effect's potency on it when that effect came first
    const ac = stand._source.system.attributes.ac;
    if (/^\+1 item bonus: the user's/.test(ac.details ?? ""))
        await stand.update({ "system.attributes.ac.value": ac.value - 1, "system.attributes.ac.details": "" });
    return true;
}

export async function syncStandRunes(user, { userId = null } = {}) {
    const stand = standOf(user);
    if (!stand || stand === user || user.type !== "character" || !writesHere(stand, userId)) return;
    await unbakePremade(stand);
    const b = standRunes(gearOf(user));
    const power = stand.itemTypes.effect.find((e) => e.getFlag(MODULE_ID, "power"));
    const forceful = (power?._source.system.rules ?? []).filter((r) => r.key === "FlatModifier" && /^forceful-(second|third)$/.test(r.slug ?? ""));
    const rules = runeRules(b, forceful);
    const effects = stand.items.filter((i) => i.getFlag(MODULE_ID, FLAG) !== undefined);
    const [keep, ...extra] = effects;
    // (12-12: a gear hook's sync and a direct api.syncStandRunes call can overlap; delete only what is still there)
    const still = extra.filter((e) => stand.items.has(e.id));
    if (still.length) await stand.deleteEmbeddedDocuments("Item", still.map((e) => e.id)).catch(() => {});
    if (!rules.length) { if (keep && stand.items.has(keep.id)) await keep.delete().catch(() => {}); return; }
    // (12-19, Astra review) the hand-applied runes are part of the key, so a changed property rune rewrites the effect's text
    const key = JSON.stringify([rules, b.otherRunes, b.strikeSource, b.defenseSource]);
    const others = b.otherRunes.length ? ` Other runes (${b.otherRunes.join(", ")}) apply by hand where they can apply to the stand's unarmed attacks.` : "";
    const description = { value: `<p>From ${foundry.utils.escapeHTML(user.name)}'s gear (Gear and Your Eidolon): Strikes ${b.strikeSource ?? "none"}, AC and saves ${b.defenseSource ?? "none"}.${others} Kept up to date by the Stand module.</p>` };
    if (!keep) {
        return stand.createEmbeddedDocuments("Item", [{ name: "Stand Runes (your user's)", type: "effect", img: "icons/equipment/hand/gauntlet-simple-leather-brown.webp",
            system: { slug: "stand-runes-from-user", description, duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: false }, rules },
            flags: { [MODULE_ID]: { [FLAG]: key } } }]);
    }
    if (keep.getFlag(MODULE_ID, FLAG) === key) return;
    await keep.update({ "system.rules": rules, "system.description": description, [`flags.${MODULE_ID}.${FLAG}`]: key });
}

const timers = new Map();
function soon(user, userId) {
    if (user?.type !== "character" || !standOf(user)) return;
    clearTimeout(timers.get(user.id));
    timers.set(user.id, setTimeout(() => { timers.delete(user.id); syncStandRunes(user, { userId }).catch((e) => console.error(MODULE_ID, "stand runes sync", e)); }, 500));
}

export function registerStandRunes() {
    for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item, ...rest) => {
        soon(item.parent, rest.at(-1));
        // the stand's Power effect rebuilt (new forceful rules): the runes effect follows
        if (item.parent?.type === "npc" && item.getFlag?.(MODULE_ID, "power")) { const u = item.parent.getFlag(MODULE_ID, "user"); try { soon(u ? fromUuidSync(u) : null, rest.at(-1)); } catch { /* */ } }
    });
    Hooks.on("updateActor", (actor, changes, _o, userId) => { if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.stand`)) soon(actor, userId); });
    Hooks.on("createActor", (actor, _o, userId) => soon(actor, userId));  // (an imported user, The Final Stand's premades)
    Hooks.once("ready", () => { for (const user of game.actors.filter((a) => a.type === "character" && standOf(a))) soon(user, game.user.id); });
}
