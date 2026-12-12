// Stand module: repair lost grant links ("<actor> already has <item>" on every HP change). GM only. Paste into a Script macro and
// run it once; safe to run again (healthy actors are left alone). Generated from scripts/grant-repair*.js by tools/make-repair-macro.mjs.
if (!game.user.isGM) return ui.notifications.warn("Run this as the GM.");
// (0.5.28, Cole 12-11 "Fix in Place's Surge and Catch: changing a player's HP gives 'already has' warnings") The pure part of the
// grant repair (grant-repair.js). PF2e finds the item a GrantItem rule granted through the rule's `flag` and the granter's
// flags.pf2e.itemGrants[flag]. A rule with `reevaluateOnUpdate` whose link is gone runs again on EVERY actor update (an HP change
// too), finds the item already there, and posts "<actor> already has <item>" — and never saves the link, so it repeats forever.
// Links got lost when 0.5.27's item refresh kept the rules' flags by position and an ability had gained a grant in the middle
// (Fix in Place's Release Fix): every later rule took its neighbour's flag. This rebuilds the links from what the actor has: each
// GrantItem rule is matched to the actor's item copied from the rule's uuid. No Foundry calls here, so it can be tested in node.

const PHYSICAL = new Set(["armor", "backpack", "book", "consumable", "equipment", "shield", "treasure", "weapon", "ammo"]);

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** PF2e's own sluggify(…, { camel: "dromedary" }) for plain names: "Fix in Place: Catch" / "fix-in-place-catch" → "fixInPlaceCatch". */
function dromedary(text) {
    const words = String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "")
        .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
}

/** A GrantItem rule this repair handles: a fixed item uuid (no injected "{…}" parts), not PF2e's in-memory condition grants. */
const repairable = (rule) => rule?.key === "GrantItem" && typeof rule.uuid === "string" && !rule.uuid.includes("{") && !rule.inMemoryOnly;

/**
 * What one granter item needs so that every GrantItem rule is linked to the item it granted.
 * @param {object} granter  the granter, as toObject(): { _id, system: { rules }, flags: { pf2e: { itemGrants } } }
 * @param {object[]} items  the actor's items: { _id, type, name, slug, sourceId, grantedBy } (grantedBy = flags.pf2e.grantedBy.id)
 * @param {(uuid: string) => string|null} nameOf  the slug or name of the item a uuid points to (for naming a link)
 * @returns {null | { rules, itemGrants, grantedBy: {_id, id, onDelete}[], create: {uuid, flag}[] }}  null when nothing is wrong
 */
function repairGrants(granter, items, nameOf = () => null) {
    const rules = clone(granter?.system?.rules ?? []);
    const grants = clone(granter?.flags?.pf2e?.itemGrants ?? {});
    const byId = new Map(items.map((item) => [item._id, item]));
    const indexes = rules.map((rule, i) => (repairable(rule) ? i : -1)).filter((i) => i >= 0);
    if (!indexes.length) return null;

    // The item each rule granted: the actor's copy of the rule's uuid, the one this granter is marked on first, never one claimed twice.
    const claimed = new Set();
    const target = new Map();
    for (const i of indexes) {
        const copies = items.filter((item) => item.sourceId === rules[i].uuid && !claimed.has(item._id));
        const linked = rules[i].flag && grants[rules[i].flag] ? copies.find((item) => item._id === grants[rules[i].flag].id) : null;
        const pick = linked ?? copies.find((item) => item.grantedBy === granter._id) ?? copies.find((item) => !item.grantedBy || !byId.has(item.grantedBy)) ?? null;
        if (pick) { claimed.add(pick._id); target.set(i, pick); }
    }

    // Is anything wrong? A rule with no flag; two rules on one flag; a link to an item that isn't the rule's (or isn't there); an
    // item there with no link; an unconditional grant whose item is gone.
    const flags = indexes.map((i) => rules[i].flag);
    const broken = indexes.some((i) => {
        const rule = rules[i], link = rule.flag ? grants[rule.flag] : null, item = target.get(i);
        if (!rule.flag || flags.filter((f) => f === rule.flag).length > 1) return true;
        if (link && !byId.has(link.id)) return true;
        if (link && byId.get(link.id).sourceId !== rule.uuid) return true;
        if (item && (!link || link.id !== item._id)) return true;
        if (!item && !rule.predicate?.length) return true;
        return false;
    });
    if (!broken) return null;

    // Rebuild every rule's link, named as PF2e names it (the granted item's slug or name, numbered when two share it).
    const ruleFlags = new Set();
    const out = { rules, itemGrants: {}, grantedBy: [], create: [] };
    for (const i of indexes) {
        const item = target.get(i);
        const base = dromedary(item?.slug ?? item?.name ?? nameOf(rules[i].uuid) ?? rules[i].flag ?? "grant") || "grant";
        let flag = base;
        for (let n = 2; ruleFlags.has(flag); n++) flag = `${base}${n}`;
        ruleFlags.add(flag);
        rules[i].flag = flag;
        if (item) {
            out.itemGrants[flag] = { id: item._id, onDelete: "detach" };
            if (item.grantedBy !== granter._id) out.grantedBy.push({ _id: item._id, id: granter._id, onDelete: PHYSICAL.has(item.type) ? "detach" : "cascade" });
        } else if (!rules[i].predicate?.length) {
            out.create.push({ uuid: rules[i].uuid, flag });
        }
    }
    // Links of the granter's other grants (not from these rules) stay while their item is there and no rule took it.
    const taken = new Set(Object.values(out.itemGrants).map((g) => g.id));
    for (const [key, link] of Object.entries(grants)) {
        if (ruleFlags.has(key) || !link?.id || !byId.has(link.id) || taken.has(link.id)) continue;
        out.itemGrants[key] = link;
    }
    return out;
}

// (0.5.28, Cole 12-11) Repairs lost GrantItem links on this module's items (see grant-repair-math.js for why they got lost): each
// time the world loads, after the item refresh, the active GM's client relinks every module item's grants to the items they
// granted, and gives back an unconditional grant whose item is gone (Fix in Place's Release Fix on older characters). Healthy
// actors are left untouched. Also game.modules.get("pf2e-stand-class-archetype").api.repairGrants() at any time, no reload.

const MODULE_ID = "pf2e-stand-class-archetype";

const fromModule = (item) => (item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "").startsWith(`Compendium.${MODULE_ID}.`);

/** Relink one actor's module grants. Returns the names of the granters repaired. */
async function repairActor(actor) {
    const fixed = [];
    const granters = actor.items.filter((item) => fromModule(item) && (item._source.system?.rules ?? []).some(repairable));
    for (const granter of granters) {
        const items = actor.items.map((item) => ({ _id: item.id, type: item.type, name: item.name, slug: item.slug ?? null,
            sourceId: item.sourceId ?? item._stats?.compendiumSource ?? null, grantedBy: item.flags.pf2e?.grantedBy?.id ?? null }));
        const nameOf = (uuid) => { try { const doc = fromUuidSync(uuid); return doc?.system?.slug ?? doc?.slug ?? doc?.name ?? null; } catch { return null; } };
        const fix = repairGrants(granter.toObject(), items, nameOf);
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
async function repairAll({ actors = game.actors, report = true } = {}) {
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

const done = await repairAll();
ui.notifications.info(done.length ? `Stand grant links repaired on ${done.length} actor(s): see the GM whisper.` : "Stand grant links: nothing needed repair.");
