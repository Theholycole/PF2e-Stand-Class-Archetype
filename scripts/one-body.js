// (Cole 12-23) A Suicidal stand has no user: the character is the stand. There is no second actor to place, drag into the initiative
// order or share Hit Points with. The builder puts the stand's numbers on the character as "Effect: You Are the Stand" (rules in
// one-body-math.js) with the Ghostly Stand Body, and takes away what a stand without a user doesn't have (Manifest Stand, Act Together,
// Share Senses). A character built before this, with a separate stand actor, is converted when the world loads; the old actor is only
// unlinked, never deleted.
import { standStats } from "./stand-math.js";
import { NOT_ONE_BODY, STRIKE_SLUGS, isOneBodyType, oneBodyRules } from "./one-body-math.js";
import { strikeTraits } from "./stand-elements.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "oneBody", KEPT = "oneBodyRemoved";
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
async function syncNow(user, b) {
    if (!b || !isOneBodyType(null, b)) return null;
    const stats = standStats({ ...b, level: user.level, apex: apexOf(user) });
    const rules = oneBodyRules(b, stats, { traits: strikeTraits(user), size: user._source.system.traits?.size?.value ?? user.ancestry?.size ?? null });
    const key = JSON.stringify(rules), have = effectOf(user);
    if (!(have.length === 1 && have[0].getFlag(MODULE_ID, FLAG) === key)) {
        const system = { rules, description: { value: "<p>You are the stand: its Strikes, senses, ghostly resistance and guard are yours. Your Hit Points are your own. Kept by the Stand module; press Stand builder at the top of the sheet to change it.</p>" } };
        const mine = have.find((e) => e.getFlag(MODULE_ID, FLAG));
        const extra = have.filter((e) => e !== mine).map((e) => e.id);
        if (extra.length) await user.deleteEmbeddedDocuments("Item", extra, OPTS);
        if (mine) await mine.update({ "system.rules": rules, "system.description": system.description, [`flags.${MODULE_ID}.${FLAG}`]: key });
        else await user.createEmbeddedDocuments("Item", [{ name: "Effect: You Are the Stand", type: "effect", img: "icons/magic/control/silhouette-aura-energy.webp",
            system: { ...system, duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: false } },
            flags: { [MODULE_ID]: { grades: true, [FLAG]: key } } }]);
    }
    // the Ghostly Stand Body is yours
    if (!user.items.some((i) => slugOf(i) === "ghostly-stand-body")) {
        const pack = game.packs.get(`${MODULE_ID}.stand-features`), index = await pack.getIndex({ fields: ["system.slug"] });
        const doc = await pack.getDocument(index.find((e) => e.system?.slug === "ghostly-stand-body")?._id);
        if (doc) { const src = doc.toObject(); src.flags = foundry.utils.mergeObject(src.flags ?? {}, { [MODULE_ID]: { [FLAG]: true } }); await user.createEmbeddedDocuments("Item", [src]); }
    }
    // no user to command it: these go, and come back if the character changes to another stand type
    const gone = user.items.filter((i) => i.type === "action" && NOT_ONE_BODY.includes(slugOf(i)));
    if (gone.length) {
        const kept = user.getFlag(MODULE_ID, KEPT) ?? [];
        await user.setFlag(MODULE_ID, KEPT, [...kept.filter((k) => !gone.some((g) => slugOf(g) === k.system.slug)), ...gone.map((g) => g.toObject()).filter((g) => g.system.slug !== "manifest-eidolon")]);
        await user.deleteEmbeddedDocuments("Item", gone.map((i) => i.id));
    }
    return stats;
}

/** A character that was its own stand takes a type with a separate stand: its own sheet goes back to a user's. */
export async function leaveOneBody(user) {
    const ids = user.items.filter((i) => i.getFlag(MODULE_ID, FLAG)).map((i) => i.id);
    if (ids.length) await user.deleteEmbeddedDocuments("Item", ids, OPTS);
    const kept = (user.getFlag(MODULE_ID, KEPT) ?? []).filter((k) => !user.items.some((i) => slugOf(i) === k.system.slug));
    if (kept.length) await user.createEmbeddedDocuments("Item", kept, { keepId: true });
    if (user.getFlag(MODULE_ID, KEPT)) await user.unsetFlag(MODULE_ID, KEPT);
}

/** A separate stand actor from before: unlinked both ways and left for the GM to keep or delete. Returns it, or null. */
export async function retireStand(user, stand) {
    if (user.getFlag(MODULE_ID, "stand")) await user.unsetFlag(MODULE_ID, "stand");
    if (!stand || stand === user) return null;
    if (stand.isOwner && stand.getFlag(MODULE_ID, "user") === user.uuid) await stand.unsetFlag(MODULE_ID, "user");
    // effects that copied the user's numbers onto it are left as they were
    const esc = foundry.utils.escapeHTML, onScenes = game.scenes.filter((s) => s.tokens.some((t) => t.actorId === stand.id)).map((s) => s.name);
    await ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id),
        content: `<p><strong>${esc(user.name)}</strong> is the stand now: use its own token for initiative, movement and Strikes. The separate stand actor <strong>${esc(stand.name)}</strong> isn't used any more. It was unlinked, not deleted: delete it when you like${onScenes.length ? `, and its token on ${onScenes.map(esc).join(", ")}` : ""}.</p>` });
    return stand;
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
    Hooks.once("ready", async () => {
        for (const user of game.actors.filter((a) => isOneBody(a))) {
            const stand = standOf(user);
            if (!runsHere(game.user.id, user, ...(stand ? [stand] : []))) continue;
            try {
                const build = stand?.getFlag(MODULE_ID, "build") ?? user.getFlag(MODULE_ID, "build");
                // a stand built as another type before the sheet's type changed can't be converted: the builder asks again
                if (!isOneBodyType(null, build)) continue;
                if (stand) {
                    await user.setFlag(MODULE_ID, "build", build);
                    await syncOneBody(user, build);
                    await retireStand(user, stand);
                } else await syncOneBody(user, build);
            } catch (e) { console.error(MODULE_ID, "one body", user.name, e); }
        }
    });
}
