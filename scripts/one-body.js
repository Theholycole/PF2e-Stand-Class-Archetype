// (Cole 12-23) A Suicidal stand has no user: the character is the stand. There is no second actor to place, drag into the initiative
// order or share Hit Points with. The builder puts the stand's numbers on the character as "Effect: You Are the Stand" (rules in
// one-body-math.js) with the Ghostly Stand Body, and takes away what a stand without a user doesn't have (Manifest Stand, Act Together,
// Share Senses). A character built before this, with a separate stand actor, is converted when the world loads; the old actor is only
// unlinked, never deleted.
import { standStats } from "./stand-math.js";
import { kept as holds, NOT_ONE_BODY, STRIKE_SLUGS, isOneBodyType, oneBodyRules, pairState } from "./one-body-math.js";
import { strikeTraits } from "./stand-elements.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "oneBody", KEPT = "oneBodyRemoved", WAITING = "oneBodyWaiting";
const OPTS = { [MODULE_ID]: { builder: true } };
const slugOf = (i) => i?.system?.slug ?? i?.slug ?? null;

/** Is this character its own stand (Suicidal)? */
export function isOneBody(actor) {
    if (actor?.type !== "character") return false;
    const feats = [...(actor.itemTypes?.feat ?? [])];
    if (feats.some((i) => slugOf(i) === "suicidal-stand")) return true;
    const type = feats.find((i) => i.system?.traits?.otherTags?.includes("stand-type"));
    return isOneBodyType(type ? slugOf(type) : null, actor.getFlag?.(MODULE_ID, "build"));
}

const apexOf = (user) => user.items.find((i) => i.type === "feat" && slugOf(i) === "stand-apex")?.flags?.pf2e?.rulesSelections?.standApex ?? null;
const effectOf = (user) => user.items.filter((i) => i.type === "effect" && i.getFlag(MODULE_ID, "grades"));

/** The stand's prepared Strikes on a one-body character (PF2e strike actions). */
export const oneBodyStrikes = (user) => (user?.system?.actions ?? []).filter((a) => a.type === "strike" && STRIKE_SLUGS.includes(a.item?.slug));

/** Bring a one-body character's sheet up to date with its build, level, feats and Stand Ability. Only writes what changed. */
const QUEUE = new Map();
export function syncOneBody(user, b = null) {
    if (!user) return Promise.resolve(null);
    // one at a time per character: a level-up, a feat and the login check can all ask at once
    const run = (QUEUE.get(user.uuid) ?? Promise.resolve()).then(() => syncNow(user, b ?? user.getFlag(MODULE_ID, "build")));
    QUEUE.set(user.uuid, run.catch(() => {}));
    return run;
}
/** Nothing is taken away or retired until the document that replaces it is read back from the sheet. */
const need = (ok, what, user) => { if (!ok) throw new Error(`${user.name}: ${what} wasn't saved. Try again.`); };
/** Delete items and make sure they're gone (a refused delete returns [] without an error). */
async function remove(user, ids, what, options = {}) {
    if (!ids.length) return;
    await user.deleteEmbeddedDocuments("Item", ids, options);
    need(!user.items.some((i) => ids.includes(i.id)), `Removing ${what}`, user);
}
async function syncNow(user, b) {
    if (!b || !isOneBodyType(null, b)) return null;
    const stats = standStats({ ...b, level: user.level, apex: apexOf(user) });
    const rules = oneBodyRules(b, stats, { traits: strikeTraits(user), size: user._source.system.traits?.size?.value ?? user.ancestry?.size ?? null });
    const key = JSON.stringify(rules), current = () => effectOf(user).find((e) => e.getFlag(MODULE_ID, FLAG) === key);
    if (!current()) {
        const system = { rules, description: { value: "<p>You are the stand: its Strikes, senses, ghostly resistance and guard are yours. Your Hit Points are your own. Kept by the Stand module; press Stand builder at the top of the sheet to change it.</p>" } };
        const mine = effectOf(user).find((e) => e.getFlag(MODULE_ID, FLAG));
        if (mine) await mine.update({ "system.rules": rules, "system.description": system.description, [`flags.${MODULE_ID}.${FLAG}`]: key });
        else await user.createEmbeddedDocuments("Item", [{ name: "Effect: You Are the Stand", type: "effect", img: "icons/magic/control/silhouette-aura-energy.webp",
            system: { ...system, duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: false } },
            flags: { [MODULE_ID]: { grades: true, [FLAG]: key } } }]);
        need(current(), "Effect: You Are the Stand", user);
    }
    // the grades effect of a separate stand (or a second copy) goes once this one is there
    const extra = effectOf(user).filter((e) => e !== current()).map((e) => e.id);
    await remove(user, extra, "the old grades effect", OPTS);
    // the Ghostly Stand Body is yours
    const body = () => user.items.some((i) => slugOf(i) === "ghostly-stand-body");
    if (!body()) {
        const pack = game.packs.get(`${MODULE_ID}.stand-features`), index = await pack.getIndex({ fields: ["system.slug"] });
        const doc = await pack.getDocument(index.find((e) => e.system?.slug === "ghostly-stand-body")?._id);
        if (doc) { const src = doc.toObject(); src.flags = foundry.utils.mergeObject(src.flags ?? {}, { [MODULE_ID]: { [FLAG]: true } }); await user.createEmbeddedDocuments("Item", [src]); }
        need(body(), "Ghostly Stand Body", user);
    }
    // no user to command it: these go, and come back if the character changes to another stand type
    const gone = user.items.filter((i) => i.type === "action" && NOT_ONE_BODY.includes(slugOf(i)));
    if (gone.length) {
        const kept = user.getFlag(MODULE_ID, KEPT) ?? [], keep = gone.filter((g) => slugOf(g) !== "manifest-eidolon");
        await user.setFlag(MODULE_ID, KEPT, [...kept.filter((k) => !gone.some((g) => slugOf(g) === k.system.slug)), ...keep.map((g) => g.toObject())]);
        const saved = (user.getFlag(MODULE_ID, KEPT) ?? []).map((k) => k.system?.slug);
        need(keep.every((g) => saved.includes(slugOf(g))), "The copy of its stand actions", user);
        await remove(user, gone.map((i) => i.id), "Manifest Stand, Act Together and Share Senses");
    }
    return stats;
}

/** Does the sheet still hold anything of a one-body stand (an unfinished change of type included)? */
export const hasOneBody = (user) => user.items.some((i) => i.getFlag(MODULE_ID, FLAG)) || !!user.getFlag(MODULE_ID, KEPT)?.length || !!user.getFlag(MODULE_ID, WAITING);

/** A character that was its own stand takes a type with a separate stand: its own sheet goes back to a user's. */
export async function leaveOneBody(user) {
    // the actions first: their copies are only cleared once they're back on the sheet
    const missing = () => (user.getFlag(MODULE_ID, KEPT) ?? []).filter((k) => !user.items.some((i) => slugOf(i) === k.system.slug));
    const kept = missing();
    if (kept.length) await user.createEmbeddedDocuments("Item", kept, { keepId: true });
    const left = missing();
    if (left.length) { await user.setFlag(MODULE_ID, KEPT, left); need(false, left.map((k) => k.name).join(", "), user); }
    await remove(user, user.items.filter((i) => i.getFlag(MODULE_ID, FLAG)).map((i) => i.id), "Effect: You Are the Stand", OPTS);
    if (user.getFlag(MODULE_ID, KEPT)) await user.unsetFlag(MODULE_ID, KEPT);
    await clearWaiting(user);
    need(!hasOneBody(user), "The change back to a separate stand", user);
}

/** The old actor this character is letting go of: { stand: its uuid, ready: the sheet is done }. Its build is then older than the sheet's. */
const waitingFor = (user, stand) => { const w = user.getFlag(MODULE_ID, WAITING); return !!stand && w?.stand === stand.uuid ? w : null; };
const stateOf = (user, stand) => {
    const state = pairState(user.uuid, stand ? { type: stand.documentName === "Actor" ? stand.type : null, user: stand.getFlag?.(MODULE_ID, "user") } : null);
    // its side was cleared and this side wasn't: finish that one
    return state === "loose" && waitingFor(user, stand)?.ready ? "match" : state;
};
const tellGM = (content) => ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id), content });

/** Both links are gone: the note goes too. If that write fails, the next login (or a change of type) clears it: it's done, so nobody is told again. */
async function clearWaiting(user) {
    if (!user.getFlag(MODULE_ID, WAITING)) return true;
    try { await user.unsetFlag(MODULE_ID, WAITING); } catch (e) { console.error(MODULE_ID, "one body", e); }
    if (user.getFlag(MODULE_ID, WAITING)) console.warn(MODULE_ID, `${user.name}: the note about its old stand wasn't cleared; the next login clears it.`);
    return !user.getFlag(MODULE_ID, WAITING);
}

/** Save the build (and which old actor it replaces) in one write, read back before anything is built from it. */
export async function saveBuild(user, build, stand = null) {
    const wait = stateOf(user, stand) === "match" ? { stand: stand.uuid, ready: false } : null;
    await user.update({ [`flags.${MODULE_ID}.build`]: build, ...(wait ? { [`flags.${MODULE_ID}.${WAITING}`]: wait } : {}) });
    need(holds(user.getFlag(MODULE_ID, "build"), build) && (!wait || holds(user.getFlag(MODULE_ID, WAITING), wait)), "The build", user);
}

/**
 * A separate stand actor from before: unlinked both ways and left for the GM to keep or delete. Only one whose link names this character
 * back is called unused, and only once both links are gone. A player who can't edit it leaves both links for the GM's client.
 * @returns "retired" | "waiting" | "foreign" | "loose" | "none"
 */
export async function retireStand(user, stand) {
    if (stand === user) stand = null;
    const state = stateOf(user, stand), esc = foundry.utils.escapeHTML, link = () => user.getFlag(MODULE_ID, "stand");
    const expected = stand?.uuid ?? link(), changed = "Its stand link changed meanwhile, so the old stand";
    if (state === "match") {
        need(link() === stand.uuid, changed, user);
        const ready = { stand: stand.uuid, ready: true };
        await user.setFlag(MODULE_ID, WAITING, ready);
        need(holds(user.getFlag(MODULE_ID, WAITING), ready), `The note that ${stand.name} isn't used any more`, user);
        if (!stand.isOwner) return "waiting";
        // someone may have linked either side elsewhere during a save: that new link is never the one that's cleared
        const side = stand.getFlag(MODULE_ID, "user");
        need(link() === stand.uuid && (!side || side === user.uuid), changed, user);
        if (side) await stand.unsetFlag(MODULE_ID, "user");
        need(!stand.getFlag(MODULE_ID, "user"), `Unlinking ${stand.name}`, user);
    }
    if (link()) {
        need(link() === expected, changed, user);
        await user.unsetFlag(MODULE_ID, "stand");
    }
    need(!link(), "Clearing the old stand link", user);
    need(state !== "match" || !stand.getFlag(MODULE_ID, "user"), changed, user);
    await clearWaiting(user);
    if (state === "none") return state;
    if (state !== "match") {
        await tellGM(`<p><strong>${esc(user.name)}</strong> is its own stand now. Its old link pointed at <strong>${esc(stand.name)}</strong>, which ${state === "foreign" ? "isn't its stand (it belongs to someone else)" : "doesn't link back"}. Only that link was removed: ${esc(stand.name)} wasn't changed.</p>`);
        return state;
    }
    const scenes = game.scenes.filter((s) => s.tokens.some((t) => t.actorId === stand.id)).map((s) => s.name);
    const fights = game.combats.filter((c) => c.combatants.some((x) => x.actorId === stand.id)).map((c) => c.scene?.name ?? "an encounter with no scene");
    await tellGM(`<p><strong>${esc(user.name)}</strong> is the stand now: use its own token for initiative, movement and Strikes. The separate stand actor <strong>${esc(stand.name)}</strong> isn't used any more. It was unlinked, not deleted: delete it when you like${scenes.length ? `, and its token on ${esc(scenes.join(", "))}` : ""}.</p>`
        + (fights.length ? `<p>It's still in the encounter on ${esc(fights.join(", "))}: remove it there. ${esc(user.name)} keeps its own initiative.</p>` : ""));
    return "retired";
}

/** Bring one existing Suicidal character onto its own sheet. The old actor is let go only after the sheet has everything. */
export async function convertOneBody(user, stand) {
    const own = user.getFlag(MODULE_ID, "build"), note = user.getFlag(MODULE_ID, WAITING);
    // a note left over from an old actor that's no longer linked
    if (note && user.getFlag(MODULE_ID, "stand") !== note.stand) await clearWaiting(user);
    // a rebuild on the sheet is newer than the old actor's numbers; someone else's stand is never copied
    const build = stateOf(user, stand) === "match" && !waitingFor(user, stand) ? stand.getFlag(MODULE_ID, "build") ?? own : own;
    // a stand built as another type before the sheet's type changed can't be converted: the builder asks again
    if (!isOneBodyType(null, build)) return null;
    if (stateOf(user, stand) === "match" && !waitingFor(user, stand)) await saveBuild(user, build, stand);
    await syncOneBody(user, build);
    return stand || user.getFlag(MODULE_ID, "stand") ? retireStand(user, stand) : "none";
}

export function registerOneBody({ standOf, runsHere }) {
    const timers = new Map();
    const soon = (user, userId) => {
        if (!isOneBody(user) || !isOneBodyType(null, user.getFlag(MODULE_ID, "build")) || !runsHere(userId, user)) return;
        clearTimeout(timers.get(user.id));
        timers.set(user.id, setTimeout(() => { timers.delete(user.id); syncOneBody(user).catch((e) => console.error(MODULE_ID, "one body", e)); }, 300));
    };
    // a new level, Stand Ability or Stand Apex changes the numbers
    Hooks.on("updateActor", (actor, changes, _o, userId) => { if (foundry.utils.getProperty(changes, "system.details.level.value") !== undefined) soon(actor, userId); });
    for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item, ...rest) => {
        if (item.type === "feat" || (hook === "createItem" && NOT_ONE_BODY.includes(slugOf(item)))) soon(item.parent, rest.at(-1));
    });
    const convert = async (user) => {
        const stand = standOf(user);
        if (!runsHere(game.user.id, user, ...(stateOf(user, stand) === "match" ? [stand] : []))) return;
        try { await convertOneBody(user, stand); }
        catch (e) {
            console.error(MODULE_ID, "one body", user.name, e);
            ui.notifications.error(`${user.name} isn't finished becoming its own stand; its old stand wasn't let go. ${e.message}`);
        }
    };
    Hooks.on("updateActor", (actor, changes, _o, userId) => { if (changes.flags?.[MODULE_ID]?.[WAITING]?.ready && game.user === game.users.activeGM && isOneBody(actor)
        // only when the one who built it can't let go of the old actor themselves
        && !standOf(actor)?.testUserPermission?.(game.users.get(userId), "OWNER")) convert(actor); });
    Hooks.once("ready", async () => { for (const user of game.actors.filter((a) => isOneBody(a))) await convert(user); });
}
