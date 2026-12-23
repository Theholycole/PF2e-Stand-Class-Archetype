// (0.5.28, Cole 12-11) Repairs lost GrantItem links on this module's items (see grant-repair-math.js for why they got lost): each
// time the world loads, after the item refresh, the active GM's client relinks every module item's grants to the items they
// granted, and gives back an unconditional grant whose item is gone (Fix in Place's Release Fix on older characters). Healthy
// actors are left untouched. Also game.modules.get("pf2e-stand-class-archetype").api.repairGrants() at any time, no reload.
import { isOneBody } from "./one-body.js";
import { NOT_ONE_BODY } from "./one-body-math.js";
import { PHYSICAL, repairGrants, repairable } from "./grant-repair-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";

const fromModule = (item) => (item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "").startsWith(`Compendium.${MODULE_ID}.`);

/** Relink one actor's module grants. Returns the names of the granters repaired. */
export async function repairActor(actor) {
    const fixed = [];
    const granters = actor.items.filter((item) => fromModule(item) && (item._source.system?.rules ?? []).some(repairable));
    for (const granter of granters) {
        const items = actor.items.map((item) => ({ _id: item.id, type: item.type, name: item.name, slug: item.slug ?? null,
            sourceId: item.sourceId ?? item._stats?.compendiumSource ?? null, grantedBy: item.flags.pf2e?.grantedBy?.id ?? null }));
        const nameOf = (uuid) => { try { const doc = fromUuidSync(uuid); return doc?.system?.slug ?? doc?.slug ?? doc?.name ?? null; } catch { return null; } };
        // (Cole 12-23) a Suicidal stand has no user: Manifest Stand, Act Together and Share Senses stay off its sheet
        const unwanted = (rule) => isOneBody(actor) && NOT_ONE_BODY.includes(String(nameOf(rule.uuid) ?? "").toLowerCase().replace(/\s+/g, "-"));
        const fix = repairGrants(granter.toObject(), items, nameOf, unwanted);
        if (!fix) continue;
        // Give back the unconditional grants whose item is gone, as PF2e grants them (marked as granted, linked by flag).
        if (fix.create.length) {
            const sources = [];
            for (const { uuid, flag } of fix.create) {
                const doc = await fromUuid(uuid).catch(() => null);
                if (!doc) continue;
                const source = doc.toObject();
                source._id = foundry.utils.randomID();
                source._stats = { ...(source._stats ?? {}), compendiumSource: uuid };
                source.flags = foundry.utils.mergeObject(source.flags ?? {}, { pf2e: { grantedBy: { id: granter.id, onDelete: PHYSICAL.has(source.type) ? "detach" : "cascade" } } });
                fix.itemGrants[flag] = { id: source._id, onDelete: "detach" };
                sources.push(source);
            }
            if (sources.length) await actor.createEmbeddedDocuments("Item", sources, { keepId: true, render: false, [MODULE_ID]: { grantRepair: true } });
        }
        const updates = [{ _id: granter.id, "system.rules": fix.rules, "flags.pf2e.==itemGrants": fix.itemGrants }];
        for (const g of fix.grantedBy) updates.push({ _id: g._id, "flags.pf2e.grantedBy": { id: g.id, onDelete: g.onDelete } });
        await actor.updateEmbeddedDocuments("Item", updates, { render: false, [MODULE_ID]: { grantRepair: true } });
        fixed.push(granter.name);
    }
    return fixed;
}

/** Relink every actor's module grants (GM). Returns [{ actor, items }] for the actors changed. */
export async function repairAll({ actors = game.actors, report = true } = {}) {
    const done = [];
    for (const actor of actors) {
        try {
            const items = await repairActor(actor);
            if (items.length) done.push({ actor: actor.name, items });
        } catch (e) { console.error(MODULE_ID, "grant repair", actor.name, e); }
    }
    if (report && done.length) {
        const list = done.map((d) => `<li><strong>${foundry.utils.escapeHTML?.(d.actor) ?? d.actor}</strong>: ${d.items.join(", ")}</li>`).join("");
        await ChatMessage.create({ content: `<p>Stand module: repaired the grant links of these items (no more "already has" messages).</p><ul>${list}</ul>`,
            whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id) });
    }
    console.log(MODULE_ID, "grant repair", done);
    return done;
}
