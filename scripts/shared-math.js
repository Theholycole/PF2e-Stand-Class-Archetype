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

/** Still the same use of an effect: the same turn in an encounter, else within 10 minutes (a plain number, as healing is: 5 seconds). */
export function sameUse(record, { turn = null, now, plain = false }) {
    if (!record) return false;
    if (plain) return now - record.at <= 5000;
    return record.turn || turn ? record.turn === turn : now - record.at <= 600000;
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
