// (Cole 12-23 "the user becomes the stand instead of generating a new one") A Suicidal stand is its user: one sheet, one token, one
// place in the initiative order. The pure part of one-body.js: the rule elements that put the stand's numbers on the character.
// The book (Remnant): your Strikes and Stand Ability use the stand's attack modifier, damage and stand DC; your Hit Points and AC are
// your own, plus the stand's Durability guard at all times; you have the Ghostly Stand Body.
export const ONE_BODY_TYPE = "suicidal-stand";
/** The stand's two Strikes, whatever they're named: its numbers reach only these (never the character's own weapons or fist). */
export const STRIKE_SLUGS = ["stand-strike-primary", "stand-strike-secondary"];
/** Roll-option predicate: one of the stand's own two Strikes. */
export const ONLY_STAND = [{ or: STRIKE_SLUGS.map((s) => `item:slug:${s}`) }];
/** What a stand with no user doesn't have. */
export const NOT_ONE_BODY = ["manifest-stand", "act-together", "share-senses", "manifest-eidolon"];

/** Is this character its own stand? The type chosen on the sheet decides; without one, the saved build's. */
export function isOneBodyType(typeSlug, build = null) {
    return typeSlug ? typeSlug === ONE_BODY_TYPE : build?.type === ONE_BODY_TYPE;
}

/**
 * The rule elements of "Effect: You Are the Stand".
 * @param b      the build
 * @param stats  standStats(build at this level)
 * @param opts   { traits: element traits of the Stand Ability; size: the character's own size }
 * The Strikes are ordinary unarmed Strikes (handwraps, conditions and effects apply as usual) whose attribute, proficiency and weapon
 * specialization are swapped for the stand's.
 */
export function oneBodyRules(b, stats, { traits = [], size = null } = {}) {
    const mine = ONLY_STAND;
    const rules = [
        // never the eidolon trait: PF2e keeps eidolons and minions out of the initiative order
        { key: "ActorTraits", add: ["stand"] },
        { key: "RollOption", domain: "all", option: "stand-one-body" },
        { key: "Sense", selector: "darkvision" },
        { key: "Sense", selector: "lifesense", acuity: "imprecise", range: 30 },
        { key: "Resistance", type: "all-damage", value: stats.resistance, exceptions: ["force", "ghost-touch", "spirit"] },
        // the stand's Speed, unless your own is faster
        { key: "ActiveEffectLike", mode: "upgrade", path: "system.movement.speeds.land.value", value: stats.speed },
    ];
    if (size && b.size && b.size !== size && b.size !== "user") rules.push({ key: "CreatureSize", value: b.size });
    for (const slug of ["str", "dex", "proficiency"]) rules.push({ key: "AdjustModifier", mode: "multiply", selector: "strike-attack-roll", slug, suppress: true, predicate: mine });
    for (const slug of ["str", "dex", "weapon-specialization"]) rules.push({ key: "AdjustModifier", mode: "multiply", selector: "strike-damage", slug, suppress: true, predicate: mine });
    // (each modifier needs its own slug: PF2e keeps only one of two that share it, even when that one doesn't apply)
    stats.strikes.slice(0, STRIKE_SLUGS.length).forEach((s, i) => {
        const m = /^(\d+)d(\d+)\s*([+-]\s*\d+)?$/.exec(s.damage);
        const slug = STRIKE_SLUGS[i], flat = Number((m?.[3] ?? "0").replace(/\s/g, "")), only = [`item:slug:${slug}`];
        rules.push({ key: "Strike", slug, label: s.name, category: "unarmed", group: "brawling", img: "icons/skills/melee/unarmed-punch-fist.webp",
            traits: [...new Set([...s.traits, ...traits])],
            damage: { base: { damageType: s.damageType, dice: Number(m?.[1] ?? 1), die: `d${m?.[2] ?? 6}` } } });
        rules.push({ key: "FlatModifier", selector: "strike-attack-roll", slug: `stand-attack-${i + 1}`, label: "Stand attack", value: s.bonus, predicate: only });
        if (flat) rules.push({ key: "FlatModifier", selector: "strike-damage", slug: `stand-damage-${i + 1}`, label: "Stand damage", value: flat, predicate: only });
    });
    // Sub-Stand's Price: while it's out, Power counts one grade lower
    const P = stats.power;
    if (P.dieDown !== P.die && stats.strikes[0]) rules.push({ key: "DamageDice", selector: "strike-damage", override: { dieSize: `d${P.dieDown}` }, predicate: [`item:slug:${STRIKE_SLUGS[0]}`, "sub-stand-out"], label: "Power one grade lower" });
    if (stats.user.initiative) rules.push({ key: "FlatModifier", selector: "initiative", value: stats.user.initiative, label: `Stand Speed ${stats.apex === "speed" ? "A+" : stats.grades.speed}` });
    if (stats.user.guard) rules.push({ key: "FlatModifier", selector: "ac", type: "circumstance", value: stats.user.guard, label: `Stand Durability ${stats.apex === "durability" ? "A+" : stats.grades.durability}` });
    if (stats.user.standDC) rules.push({ key: "FlatModifier", selector: "stand", value: stats.user.standDC, label: "Stand Precision A+" });
    return rules;
}

/** Boost Eidolon on a one-body stand: 2 status damage per weapon damage die, on the stand's Strikes only. */
export const boostRules = () => [{ key: "FlatModifier", selector: "strike-damage", type: "status", slug: "boost-eidolon", label: "Boost Eidolon", value: "@weapon.system.damage.dice * 2", predicate: ONLY_STAND }];

/**
 * Is this old stand actor really the character's? "match": an NPC and the two links name each other. "foreign": it isn't a stand NPC, or
 * it's linked to someone else. "loose": it names nobody.
 */
export function pairState(userUuid, stand) {
    if (!stand) return "none";
    if (stand.type !== "npc") return "foreign";
    return !stand.user ? "loose" : stand.user === userUuid ? "match" : "foreign";
}

/** Did the server keep everything in `want`? (A flag update merges, so older extra keys may remain.) */
export function kept(saved, want) {
    if (want === null || typeof want !== "object") return saved === want || (want === undefined && saved == null);
    if (Array.isArray(want)) return Array.isArray(saved) && saved.length === want.length && want.every((v, i) => kept(saved[i], v));
    return !!saved && typeof saved === "object" && Object.entries(want).every(([k, v]) => kept(saved[k], v));
}

/** A reminder rule read for one body: "your stand" is you, and it's always beside you. */
export function oneBodyReminder(rule) {
    if (!rule) return rule;
    const out = { ...rule };
    if (out.who) out.who = [...new Set(out.who.map((w) => (w === "stand" ? "self" : w)))];
    if (out.by === "stand") out.by = "self";
    return out;
}

/**
 * Who on this healing card heals only half (Suicidal: "Healing from anyone else restores only half")?
 * @param bodies  the Suicidal characters in play: [{ id, name }]
 * @param healer  the actor id the healing comes from (your own healing is full), or null
 * @param target  the one actor id the card was rolled against, or null when it names nobody
 */
export const halfHealed = (bodies, { healer = null, target = null } = {}) => bodies.filter((b) => b.id !== healer && (!target || b.id === target));
