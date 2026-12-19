// (round 36) Actions whose cost drops with level ("(2 actions, 1 Stand Point; 1 action from 9th)"): the sheet's action badge follows
// the holder's level (a stand's: its user's), on creation, on level-up or level-down, and when the world loads. The GM writes it.
import { actionsAt } from "./cost-math.js";
const MODULE_ID = "pf2e-stand-class-archetype";

/** The level that sets a held card's cost: the holder's, or its user's for a stand. */
export function holderLevel(actor) {
    const u = actor?.flags?.[MODULE_ID]?.user ? fromUuidSync(actor.flags[MODULE_ID].user) : null;
    return (u ?? actor)?.level ?? 1;
}
/** The update a card needs at this holder's level, or null. */
export function actionUpdate(item, level) {
    const want = actionsAt(item?.flags?.[MODULE_ID], level);
    if (want === null || want === undefined) return null;
    // (round 37, found live) the character sheet shows the item's image, PF2e's action icon for its count: it changes with the count
    const img = actionImg(item?.img, want);
    if (item?.system?.actions?.value === want && img === item?.img) return null;
    return { _id: item.id ?? item._id, "system.actions.value": want, ...(img !== item?.img ? { img } : {}) };
}
const ICONS = { 1: "OneAction", 2: "TwoActions", 3: "ThreeActions" };
/** PF2e's default action icon for a count, when the item still uses a default action icon (a custom image is kept). */
export function actionImg(img, count) {
    const m = String(img ?? "").match(/^(.*systems\/pf2e\/icons\/actions\/)(OneAction|TwoActions|ThreeActions)\.webp$/);
    return m && ICONS[count] ? `${m[1]}${ICONS[count]}.webp` : img;
}
export async function syncActionCosts(actor) {
    if (!actor?.items) return 0;
    const lv = holderLevel(actor);
    const ups = [...actor.items].map((i) => actionUpdate(i, lv)).filter(Boolean);
    if (ups.length) await actor.updateEmbeddedDocuments("Item", ups);
    return ups.length;
}
/** A user's stand (its level follows the user's). */
const standsOf = (user) => (game.actors?.contents ?? []).filter((a) => a.flags?.[MODULE_ID]?.user === user.uuid);

export function registerActionCosts() {
    const gm = () => game.user?.isGM && game.users?.activeGM?.id === game.user.id;
    Hooks.once("ready", async () => { if (gm()) for (const a of game.actors) await syncActionCosts(a); });
    Hooks.on("createItem", async (item) => { if (gm() && item.parent && item.flags?.[MODULE_ID]?.actionSteps) await syncActionCosts(item.parent); });
    Hooks.on("updateActor", async (actor, changes) => {
        if (!gm() || foundry.utils.getProperty(changes, "system.details.level.value") === undefined) return;
        await syncActionCosts(actor);
        for (const s of standsOf(actor)) await syncActionCosts(s);
    });
}
