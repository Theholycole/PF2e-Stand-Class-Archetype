// Link Spells (Cole 12-10): the summoner's Link Spells feature has no rules of its own in PF2e, so a Stand User never got its
// two spells. Every character with Stand User or Stand Eidolon gets a "Link Spells" focus spell entry holding Boost Eidolon (a
// cantrip, free) and Evolution Surge (a focus spell: casting it spends 1 Focus Point, which are the Stand Points).
const MODULE_ID = "pf2e-stand-class-archetype";
export const STAND_FEATURE_SLUGS = ["stand-user", "stand-eidolon"];
export const LINK_SPELLS = [
    { slug: "boost-eidolon", uuid: "Compendium.pf2e.spells-srd.Item.HStu2Yhw3iQER9tY" },
    { slug: "evolution-surge", uuid: "Compendium.pf2e.spells-srd.Item.lV8FkHZtzZu7Cy6j" },
];
// PF2e adds 1 to the focus pool for a focus spell, and the Stand User feature already counts the link spells' point in its 2:
// the copy this module grants takes its own point back, so the pool stays at 2 (3 with Second Wind of Will).
const POOL_RULE = { key: "ActiveEffectLike", mode: "add", path: "system.resources.focus.max", value: -1, priority: 11 };

/** The link spells still to grant, from the slugs of what the character has (a spell it already has is left alone). */
export function missingLinkSpells(slugs) {
    const has = new Set(slugs);
    return has.size && STAND_FEATURE_SLUGS.some((s) => has.has(s)) ? LINK_SPELLS.filter((s) => !has.has(s.slug)) : [];
}

const busy = new Set();
export async function grantLinkSpells(actor) {
    if (actor?.type !== "character" || actor.pack || busy.has(actor.uuid)) return;
    const missing = missingLinkSpells(actor.items.map((i) => i.system?.slug));
    if (!missing.length) return;
    busy.add(actor.uuid);
    try {
        const sources = [];
        for (const { slug, uuid } of missing) {
            const spell = await fromUuid(uuid);
            if (!spell) { console.warn(MODULE_ID, "link spell not found", uuid); continue; }
            const data = spell.toObject();
            delete data._id;
            data._stats = { ...data._stats, compendiumSource: uuid };
            data.system.slug ??= slug;
            if (slug === "evolution-surge") data.system.rules = [...(data.system.rules ?? []), POOL_RULE];
            sources.push(foundry.utils.mergeObject(data, { flags: { [MODULE_ID]: { linkSpell: true } } }));
        }
        if (!sources.length) return;
        let entry = actor.items.find((i) => i.type === "spellcastingEntry" && i.getFlag(MODULE_ID, "linkSpells"));
        if (!entry) {
            [entry] = await actor.createEmbeddedDocuments("Item", [{
                type: "spellcastingEntry", name: "Link Spells", img: "icons/magic/control/silhouette-aura-energy.webp",
                system: { ability: { value: "cha" }, prepared: { value: "focus" }, tradition: { value: "occult" }, proficiency: { value: 1 } },
                flags: { [MODULE_ID]: { linkSpells: true } },
            }]);
        }
        for (const s of sources) s.system.location = { ...(s.system.location ?? {}), value: entry.id };
        await actor.createEmbeddedDocuments("Item", sources);
    } finally { busy.delete(actor.uuid); }
}

/** When the stand feature goes, so do the spells the module granted with it. */
export async function dropLinkSpells(actor) {
    if (actor?.type !== "character" || actor.items.some((i) => STAND_FEATURE_SLUGS.includes(i.system?.slug))) return;
    const ids = actor.items.filter((i) => i.getFlag(MODULE_ID, "linkSpell") || i.getFlag(MODULE_ID, "linkSpells")).map((i) => i.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
}

const report = (e) => console.error(MODULE_ID, "link spells", e);
export function registerLinkSpells() {
    const mine = (item, userId) => userId === game.user.id && item.actor?.type === "character" && STAND_FEATURE_SLUGS.includes(item.system?.slug);
    // (after the feature's own grants have landed)
    Hooks.on("createItem", (item, options, userId) => { if (mine(item, userId)) { const a = item.actor; setTimeout(() => grantLinkSpells(a).catch(report), 400); } });
    Hooks.on("deleteItem", (item, options, userId) => { if (mine(item, userId)) dropLinkSpells(item.actor).catch(report); });
    // at login: the GM catches existing characters up; with no GM, a player catches up their own (one player per character)
    Hooks.once("ready", async () => {
        for (const a of game.actors) {
            if (a.type !== "character") continue;
            const owner = game.users.filter((u) => u.active && !u.isGM && a.testUserPermission(u, "OWNER")).sort((x, y) => x.id.localeCompare(y.id))[0];
            if (game.users.activeGM ? game.user === game.users.activeGM : owner === game.user) await grantLinkSpells(a).catch(report);
        }
    });
}
