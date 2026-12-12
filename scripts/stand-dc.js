// (0.5.28, Cole 12-11 "The DCs on save buttons on the Stand character is 0. the User Dc looks like it works. can that be fixed so it
// works from either sheet") A save button reads `against:stand` from the actor whose item made the card. The user has the Stand DC
// (Stand User's SpecialStatistic); the stand actor had none, so its cards showed DC 0. The stand now carries an effect, "Stand DC
// (your user's)", with a `stand` statistic at its user's stand DC, rewritten whenever the user's DC changes (level, proficiency,
// attribute, items, conditions), so cards from either sheet show the same DC.
const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "userStandDC";

const standOf = (user) => { const uuid = user?.getFlag?.(MODULE_ID, "stand"); try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const userOf = (stand) => { const uuid = stand?.getFlag?.(MODULE_ID, "user"); try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };

/** The user's stand DC now, or null when the user has no Stand DC statistic. */
export function userStandDC(user) {
    const dc = user?.getStatistic?.("stand")?.dc?.value;
    return Number.isFinite(dc) ? dc : null;
}

/** The effect's source: a `stand` statistic at `dc` (checks at dc − 10). */
export function standDCEffect(dc, userName = "your user") {
    return {
        name: "Stand DC (your user's)",
        type: "effect",
        img: "icons/magic/perception/eye-ringed-glow-angry-small-teal.webp",
        system: {
            slug: "stand-dc-from-user",
            description: { value: `<p>Your stand's abilities use ${foundry.utils.escapeHTML?.(userName) ?? userName}'s stand DC (${dc}). Kept up to date by the Stand module; don't delete it.</p>` },
            duration: { value: -1, unit: "unlimited", expiry: null, sustained: false },
            tokenIcon: { show: false },
            rules: [{ key: "SpecialStatistic", slug: "stand", label: "Stand DC", type: "check", baseModifier: { check: dc - 10, dc } }],
        },
        flags: { [MODULE_ID]: { [FLAG]: dc } },
    };
}

/** Who writes: the active GM; with no GM online, an owner of the stand (the player whose change it was). */
function writesHere(stand, userId) {
    if (game.users.activeGM) return game.user === game.users.activeGM;
    return stand.isOwner && (!userId || userId === game.user.id);
}

/** Bring the stand's copy of its user's stand DC up to date (creates the effect on first use). */
export async function syncStandDC(user, { userId = null } = {}) {
    const stand = standOf(user);
    if (!stand || stand === user || !writesHere(stand, userId)) return;
    const dc = userStandDC(user);
    const effects = stand.items.filter((i) => i.getFlag(MODULE_ID, FLAG) !== undefined);
    if (dc === null) { if (effects.length) await stand.deleteEmbeddedDocuments("Item", effects.map((e) => e.id)); return; }
    const [keep, ...extra] = effects;
    if (extra.length) await stand.deleteEmbeddedDocuments("Item", extra.map((e) => e.id));
    if (!keep) return stand.createEmbeddedDocuments("Item", [standDCEffect(dc, user.name)]);
    if (keep.getFlag(MODULE_ID, FLAG) === dc && stand.getStatistic("stand")?.dc?.value === dc) return;
    const src = standDCEffect(dc, user.name);
    await keep.update({ "system.rules": src.system.rules, "system.description": src.system.description, [`flags.${MODULE_ID}.${FLAG}`]: dc });
}

const timers = new Map();
function soon(user, userId) {
    if (!user || !standOf(user)) return;
    clearTimeout(timers.get(user.id));
    timers.set(user.id, setTimeout(() => { timers.delete(user.id); syncStandDC(user, { userId }).catch((e) => console.error(MODULE_ID, "stand DC sync", e)); }, 400));
}

export function registerStandDC() {
    // the user's DC can change with any change to the user or its items
    Hooks.on("updateActor", (actor, _c, _o, userId) => soon(actor, userId));
    for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item, ...rest) => soon(item.parent, rest.at(-1)));
    // a stand linked (or relinked) to its user: the user's flag points at the stand
    Hooks.on("updateActor", (actor, changes, _o, userId) => { if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.user`)) soon(userOf(actor), userId); });
    Hooks.once("ready", () => {
        for (const user of game.actors.filter((a) => standOf(a))) soon(user, game.user.id);
    });
}
