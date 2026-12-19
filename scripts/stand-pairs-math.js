// (12-19, Astra review "a player can own the hero without controlling the Stand") Pure checks for a user–stand pair: who owns the
// character but not the stand, and whether the two link to each other. No Foundry.
export const OWNER = 3;

/** Player ids that own the character (explicitly) but don't own its stand. `default` levels count for both sides. */
export function missingOwners(userOwnership = {}, standOwnership = {}) {
    const lvl = (o, id) => o[id] ?? o.default ?? 0;
    return Object.entries(userOwnership)
        .filter(([id, v]) => id !== "default" && v >= OWNER && lvl(standOwnership, id) < OWNER)
        .map(([id]) => id);
}

/** The stand's ownership after giving each id Owner (other entries kept). */
export function withOwners(standOwnership = {}, ids = []) {
    const out = { ...standOwnership };
    for (const id of ids) out[id] = OWNER;
    return out;
}

/** A link is whole when the character's stand points back at the character. */
export function reciprocal(userUuid, standFlagUser, userFlagStand, standUuid) {
    return !!userUuid && !!standUuid && standFlagUser === userUuid && userFlagStand === standUuid;
}

/** (12-19, Astra S3) Every pair named by either side: [{ userUuid, standUuid }] from characters' stand flags and stands' user flags,
 * deduplicated, so a link missing either direction is still found. links: [{ uuid, kind: "user"|"stand", partner }] */
export function pairsBothWays(links) {
    const seen = new Map();
    for (const l of links) {
        if (!l.partner) continue;
        const key = l.kind === "user" ? `${l.uuid}|${l.partner}` : `${l.partner}|${l.uuid}`;
        if (!seen.has(key)) seen.set(key, l.kind === "user" ? { userUuid: l.uuid, standUuid: l.partner } : { userUuid: l.partner, standUuid: l.uuid });
    }
    return [...seen.values()];
}
