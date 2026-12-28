// (0.5.27, Cole 12-11 "replace each character's changed module items with the new versions when the world loads, keeping their
// choices") Items dragged from this module's compendiums onto an actor are copies: a module update doesn't reach them. Once per
// module version, when the world loads, the active GM's client brings every such copy on every actor (characters, stands, and any
// other actor) up to its compendium version — text, action cost, damage, rule elements — keeping what the player chose (feat slot,
// level taken, choice-set picks, key attribute, uses left, PF2e's grant links). Effects and conditions are left alone. The item keeps
// its id, so grants, stand-sheet mirrors and macros still point at it. The GM gets one whispered list of what changed.
import { refreshUpdate } from "./item-refresh-math.js";
import { holderLevel, syncActionCosts } from "./action-cost.js";
import { repairAll } from "./grant-repair.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const SETTING = "itemsRefreshedFor";

export function registerItemRefresh() {
    game.settings.register(MODULE_ID, SETTING, { scope: "world", config: false, type: String, default: "" });
    game.settings.register(MODULE_ID, "refreshItems", {
        name: "Update characters' Stand items after a module update",
        hint: "Once per module version, when the world loads, a GM's client replaces each actor's changed items from this module with the new versions, keeping the choices made on them.",
        scope: "world",
        config: true,
        type: Boolean,
        default: true,
    });
    Hooks.once("ready", () => {
        // (the GM's own client; at "ready" the user list may not show this GM active yet, so a GM counts unless another is active)
        if (!game.user.isGM || (game.users.activeGM && game.users.activeGM !== game.user)) return;
        const version = game.modules.get(MODULE_ID)?.version ?? "";
        const done = game.settings.get(MODULE_ID, SETTING);
        // (0.5.28) after the refresh (or without one), every load: lost grant links relinked (grant-repair.js)
        const repair = () => repairAll().catch((e) => console.error(MODULE_ID, "grant repair", e));
        if (!game.settings.get(MODULE_ID, "refreshItems") || done === version) return repair();
        refreshAll().then(() => game.settings.set(MODULE_ID, SETTING, version))
            .catch((e) => console.error(MODULE_ID, "item refresh", e)).then(repair).then(regrant);
    });
}

/** (0.5.28) Grants a refresh added at a level the character already has (the abilities' passives) come with the actor's next update,
 *  as PF2e re-runs level-gated GrantItem rules then: one small update per character with such a rule, so they come now. */
export async function regrant() {
    for (const actor of game.actors.filter((a) => a.type === "character")) {
        const gated = actor.items.some((i) => fromModule(i) && (i._source.system?.rules ?? []).some((r) => r.key === "GrantItem" && r.reevaluateOnUpdate));
        if (!gated) continue;
        try { await actor.update({ [`flags.${MODULE_ID}.grantCheck`]: Date.now() }); } catch (e) { console.error(MODULE_ID, "regrant", actor.name, e); }
    }
}

const fromModule = (item) => {
    const src = item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "";
    return src.startsWith(`Compendium.${MODULE_ID}.`) ? src : null;
};

export async function refreshAll({ actors = game.actors, report = true } = {}) {
    const cache = new Map();
    const done = [];
    for (const actor of actors) {
        const updates = [];
        for (const item of actor.items) {
            const uuid = fromModule(item);
            if (!uuid) continue;
            if (!cache.has(uuid)) cache.set(uuid, await fromUuid(uuid).catch(() => null));
            const source = cache.get(uuid);
            if (!source) continue;
            const update = refreshUpdate(item.toObject(), source.toObject(), MODULE_ID, { level: holderLevel(actor) });
            if (update) updates.push(update);
        }
        // (12-28) an import running at the same time can replace the actor's items meanwhile: only the ones still there
        const live = updates.filter((u) => actor.items.has(u._id));
        if (!live.length) continue;
        await actor.updateEmbeddedDocuments("Item", live, { recursive: false, render: false, [MODULE_ID]: { refresh: true } });
        done.push({ actor: actor.name, items: live.map((u) => u.name) });
    }
    // (round 37) every level-based action cost set for its holder's level once the copies are current (the ready pass may have run first)
    for (const actor of actors) { try { await syncActionCosts(actor); } catch (e) { console.error(MODULE_ID, "action cost", actor.name, e); } }
    if (report && done.length) {
        const count = done.reduce((n, d) => n + d.items.length, 0);
        ui.notifications.info(`Stand module: updated ${count} item${count === 1 ? "" : "s"} on ${done.length} actor${done.length === 1 ? "" : "s"} to the new version.`);
        const list = done.map((d) => `<li><strong>${foundry.utils.escapeHTML?.(d.actor) ?? d.actor}</strong>: ${d.items.join(", ")}</li>`).join("");
        await ChatMessage.create({ content: `<p>Stand module ${game.modules.get(MODULE_ID)?.version ?? ""}: items brought up to date (choices kept).</p><ul>${list}</ul>`, whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id) });
    }
    console.log(MODULE_ID, "item refresh", done);
    return done;
}
