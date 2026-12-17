// Rewind snapshots: the pure part (no Foundry), so it can be unit-tested. A snapshot is
// { round, turn, takenAt, tokens: { [tokenId]: { name, actorUuid, x, y, elevation, hp, temp, dying, unconscious, wounded, disposition } } }.

/** Distance in feet between two token records (top-left corners, same size) on a square grid, by PF2e's 5-10-5 diagonal rule. */
export function feetBetween(a, b, gridSize, gridDistance = 5) {
    const dx = Math.abs(Math.round((a.x - b.x) / gridSize));
    const dy = Math.abs(Math.round((a.y - b.y) / gridSize));
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    return (straight + diag + Math.floor(diag / 2)) * gridDistance;
}

/**
 * Which tokens a rewind moves.
 *  - "round" (Loop, 5th): every creature in the snapshot ("every creature returns to the space and Hit Points it had at the
 *    start of the round").
 *  - "turn" (Rewind, 17th): you, your stand, and each ally within 30 ft of you ("you and each ally within 30 ft return to the
 *    space and Hit Points you each had at the start of your last turn"). Allies are creatures with the user's disposition.
 * `current` holds the tokens as they are now (same record shape); creatures made after the snapshot aren't in it and are left alone.
 */
export function selectTokens(kind, snapshot, current, { userTokenIds = [], gridSize = 100, radius = 30 } = {}) {
    const ids = Object.keys(snapshot.tokens);
    if (kind === "round") return ids.filter((id) => current[id]);
    const mine = userTokenIds.filter((id) => current[id]);
    const me = mine.map((id) => current[id])[0];
    if (!me) return [];
    return ids.filter((id) => {
        const now = current[id];
        if (!now) return false;
        if (mine.includes(id)) return true;
        return now.disposition === me.disposition && feetBetween(now, me, gridSize) <= radius;
    });
}

/**
 * What a rewind changes for one token: position, HP and temp HP from the snapshot. Conditions stay as they are, except that a
 * creature brought back from 0 HP loses the dying and unconscious it gained since the snapshot, and its wounded goes back to the
 * snapshot's value (the drop never happened).
 */
export function restorePlan(then, now) {
    const plan = { position: null, hp: null, temp: null, conditions: {} };
    if (now.x !== then.x || now.y !== then.y || (now.elevation ?? 0) !== (then.elevation ?? 0)) plan.position = { x: then.x, y: then.y, elevation: then.elevation ?? 0 };
    if (now.hp !== then.hp) plan.hp = then.hp;
    if ((now.temp ?? 0) !== (then.temp ?? 0)) plan.temp = then.temp ?? 0;
    if (then.hp > 0) {
        for (const slug of ["dying", "unconscious", "wounded"]) {
            const before = then[slug] ?? 0, after = now[slug] ?? 0;
            if (after > before) plan.conditions[slug] = before;
        }
    }
    return plan;
}

/** Uses per combat: Rewind's two Heartbeat uses (ally; you or your stand) are once per combat each.
 * (12-17 book) Loop's Rewind the Round is once per day instead (see DAILY). */
export function usesPerCombat(key, level) {
    if (key === "rewind-ally" || key === "rewind-self") return 1;
    return Infinity;
}
/** (12-17 book) once-per-day watch and loop reactions, and their Stand Point costs. */
export const DAILY = new Set(["loop-rewind", "rewind-undo", "rewind-six"]);
export function rewindCost(key, level) {
    if (key === "loop-rewind") return level >= 13 ? 1 : 2;
    if (key === "rewind-six") return 2;
    return 1; // Heartbeat, Undo Action
}
/** (12-17 book) Rewind's watch: after any watch reaction in round r, the next one waits until round r + 3. */
export const watchReady = (lastRound, round) => !Number.isFinite(lastRound) || round >= lastRound + 3;
