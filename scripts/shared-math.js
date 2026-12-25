// The rules a stand and its user share (Summoner, "Your eidolon"): one effect that changes both bodies' Hit Points counts once, the greater
// one; one multiple attack penalty; Act Together's split. Pure logic; Foundry's side is shared-hits.js, shared-attacks.js, act-together.js.

/** What's left of a Hit Point change once the same effect already changed the other body by `other` (damage above 0, healing below). */
export function remaining(delta, other) {
    if (!other || Math.sign(delta) !== Math.sign(other)) return delta;
    return delta > 0 ? Math.max(0, delta - other) : Math.min(0, delta - other);
}

/** The effect a damage roll belongs to: the id stamped on the roll's parts, which PF2e keeps when it halves, doubles or reposts it. */
export function hitIdOf(damage, key) {
    if (!damage || typeof damage !== "object") return null;
    return damage.instances?.map((i) => i.options?.[key]).find(Boolean) ?? damage.options?.[key] ?? null;
}

/** This body already took this effect: hitting it again is a new use, and what the other body took from the last one no longer counts. */
export const isNewUse = (record, uuid) => !!record?.[uuid];

/** Hit Points after `delta` damage (temporary ones first) or healing (negative). */
export function takeFrom({ value, temp = 0, max }, delta) {
    const soaked = delta > 0 ? Math.min(temp, delta) : 0;
    return { value: Math.max(0, Math.min(max, value - (delta - soaked))), temp: temp - soaked, max };
}

const plus = (a, b, by = 1) => ({ value: (a?.value ?? 0) + by * (b?.value ?? 0), temp: (a?.temp ?? 0) + by * (b?.temp ?? 0) });
export const lostBetween = (before, after) => plus(before, after, -1);
export const addLost = plus;

/** What the pool gets back when one body's hit is undone (`raw`, its own result), and what the effect still accounts for: from the pool
 *  before the effect, only what the other body's own result takes by itself. Undoing damage never takes Hit Points, nor undoing healing gives them. */
export function undoHit({ before, lost }, raw, other = null) {
    const still = other ? lostBetween(before, takeFrom(before, other.raw)) : { value: 0, temp: 0 }, all = lostBetween(lost, still);
    const bound = (n) => (raw < 0 ? Math.min(0, n) : Math.max(0, n)), back = { value: bound(all.value), temp: bound(all.temp) };
    return { back, lost: lostBetween(lost, back) };
}

/** The pool after some change, within its bounds. */
export const within = (pool, change) => ({ max: pool.max, value: Math.max(0, Math.min(pool.max, pool.value + change.value)), temp: Math.max(0, pool.temp + change.temp) });

/** Attack number for a use of the shared penalty: counts start again with each new turn. */
export function countUp(prev, key, apart = false) {
    const was = prev?.key === key ? prev : { n: 0, away: 0 };
    return { key, n: was.n + (apart ? 0 : 1), away: (was.away ?? 0) + (apart ? 1 : 0) };
}

/** The shared total when both bodies were hit at once and neither hit knew of the other, else null. */
export function raceResult(first, second) {
    if (second.credit === first.raw || Math.sign(first.raw) !== Math.sign(second.raw)) return null;
    return takeFrom(first.before, Math.abs(first.raw) >= Math.abs(second.raw) ? first.raw : second.raw);
}

/** The penalty step (0, 1 or 2) an attack should have after `made` attacks this turn, when the one picked is lower; else null. */
export function penaltyStep(made, picked) {
    const due = Math.min(2, Math.max(0, made || 0));
    return Number.isInteger(picked) && picked < due ? due : null;
}

/** Act Together: one of you takes an activity of 1 to 3 actions, the other a single action. Full Merge (13th) splits them any way. */
export function togetherSplits(fullMerge = false) {
    return [[1, 1], [2, 1], [1, 2], ...(fullMerge ? [[2, 2]] : []), [3, 1], [1, 3]].map(([you, stand]) => ({ you, stand, cost: you + stand - 1 }));
}
export const validSplit = (you, stand, fullMerge) => togetherSplits(fullMerge).find((s) => s.you === you && s.stand === stand) ?? null;

/** Actions spent so far, after `who` spends `n` more (never above what that body was given, nor below 0). */
export function spend(state, who, n) {
    const done = { you: 0, stand: 0, ...state.done };
    done[who] = Math.min(state[who], Math.max(0, done[who] + n));
    return done;
}

/** How many actions a chat message spends, and whether it's an activity whose own Strikes are part of it. */
export function messageCost({ type, reroll = false, itemType, actions = null, text = "", inActivity = false }) {
    if (reroll) return null;
    if (type === "attack-roll" && itemType !== "spell") return inActivity ? null : { n: 1, activity: false };
    if (!type && ["action", "feat"].includes(itemType) && actions >= 1) return { n: actions, activity: /\bStrikes?\b/.test(text) };
    if (type === "spell-cast" && actions >= 1) return { n: actions, activity: true };
    return null;
}
