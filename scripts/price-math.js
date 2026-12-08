// Stand Ability point calculator: the price table from "Making Your Own Stand" (step 6), the tier budgets (step 4)
// and the rules of thumb, as plain data and math (no Foundry calls), so tests can run it in Node.
// Points: a fighter of the same level is 100; a stand type with no ability is 69-72; an ability's budget is 16-28.

/** Tier budgets (step 4). */
export const TIERS = {
    S: { label: "S: changes how you solve problems (hidden rooms, invisibility, frozen time)", lo: 16, hi: 21 },
    A: { label: "A: strong tricks a few times a session (travel, sealing, second chances)", lo: 18, hi: 23 },
    B: { label: "B: handy tricks, but mostly for fights", lo: 21, hi: 25 },
    C: { label: "C: almost only for fighting", lo: 23, hi: 28 },
};
/** Budget shifts for the Price (step 4). They add; the top never goes past 28. */
export const SHIFTS = {
    mild: { label: "Mild condition (a 1-action workaround covers most fights)", value: 1 },
    friendly: { label: "Friendly fire (the Price can hurt your allies)", value: 1.5 },
    strict: { label: "Strict condition (off for whole fights, no workaround)", value: 2.5 },
};
export const BUDGET_TOP = 28;
export const FIGHTER = 100;
export const LEVELS = [1, 5, 9, 13, 17, 20];
export const STEPS = [1, 5, 9, 13, 17];

/** Piece catalog. p: [1st-8th, 9th-16th, 17th-20th] (null: typical at every level); t: typical; crit: critical-only price
 * (a number, or [value 1, value 2] for per-step conditions); unit: what the quantity counts; incap: the price with the
 * incapacitation trait (as a share of the full price); rough: a "~" price; at: per-level override function. */
const P = (id, group, label, p, t, more = {}) => ({ id, group, label, p, t, unit: "flat", ...more });
export const GROUPS = ["Damage and attacks", "Conditions", "Targets and areas", "Your party and yourself", "Actions, limits and Prices", "Your own"];
const G = Object.fromEntries(GROUPS.map((g, i) => [i, g]));
export const PIECES = [
    P("strike-die", G[0], "+1 damage die on a Strike", [3, 2, 3], 3, { unit: "die", dice: true }),
    P("strike-die-minus", G[0], "–1 damage die on a Strike", [-3, -2, -3], -3, { unit: "die" }),
    P("die-size-up", G[0], "One die size larger (d6 → d8)", [4, 3, 5], 4, { unit: "size" }),
    P("die-size-down", G[0], "One die size smaller (d8 → d6)", [-4, -4, -5], -4, { unit: "size" }),
    P("hit-plus", G[0], "+1 to hit", [3, 3, 5], 4, { unit: "+1" }),
    P("hit-minus", G[0], "–1 to hit", [-3, -3, -5], -4, { unit: "–1" }),
    P("agile", G[0], "The agile trait", [3, 2, 3], 3),
    P("forceful", G[0], "The forceful trait", [5, 2, 5], 4),
    P("splash", G[0], "Splash damage", [3, 2, 1], 2, { unit: "point" }),
    P("persistent", G[0], "Persistent damage", [1, 2, 1], 1, { unit: "d6", dice: true }),
    P("ac-penalty", G[0], "Target takes a –1 penalty to AC", [2, 2, 4], 3, { unit: "–1" }),
    P("save-penalty", G[0], "Target takes a –1 penalty to saves", [0, 3, 2], 2, { unit: "–1" }),
    P("weakness", G[0], "Weakness to all damage, 1 round", [0.4, 0.4, 0.4], 0.4, { unit: "point" }),
    P("damage-d6", G[0], "Damage on a save or a spell attack, per d6", [3, 2, 3], 3, { unit: "d6", rough: true, dice: true, note: "Priced like +1 damage die on a Strike. Pick D, C or S to follow the defaults' dice by level." }),
    P("no-damage", G[0], "A Strike that deals no damage (its riders still land)", [-37, -33, -42], -37),

    P("off-guard", G[1], "Off-guard", [4, 8, 8], 6, { crit: 1.5, cond: true }),
    P("clumsy", G[1], "Clumsy", [3, 4, 6], 4, { unit: "step", crit: [1, 3], cond: true }),
    P("enfeebled", G[1], "Enfeebled", [4, 4, 4], 4, { unit: "step", crit: [0.5, 1.5], cond: true, minute: 2 }),
    P("sickened", G[1], "Sickened", [5, 7, 8], 6, { unit: "step", crit: [1.5, 4], cond: true }),
    P("stunned", G[1], "Stunned 1", [3, 3, 9], 5, { crit: 0.5, cond: true }),
    P("slowed", G[1], "Slowed", [4, 7, 11], 7, { unit: "step", crit: [0.5, 4.5], cond: true }),
    P("grabbed", G[1], "Grabbed", [4, 8, 9], 7, { crit: 1, cond: true }),
    P("frightened", G[1], "Frightened", [5, 8, 10], 8, { unit: "step", crit: [1, 3.5], cond: true }),
    P("dazzled", G[1], "Dazzled", [1, 3, 4], 3, { crit: 0.3, cond: true, minute: 2 }),
    P("prone", G[1], "Prone", [11, 19, 25], 18, { crit: 4, cond: true }),
    P("blinded", G[1], "Blinded", [12, 20, 23], 18, { crit: 3.5, cond: true }),
    P("immobilized", G[1], "Immobilized", [0, 0, 0], 0.5, { crit: 0, cond: true, note: "Worth almost nothing alone: pair it with range or another condition." }),
    P("stupefied", G[1], "Stupefied", [0, 0, 0], 0, { unit: "step", crit: 0, cond: true, note: "About 3 against spellcasters." }),
    P("confused", G[1], "Confused", null, 2, { crit: 0, cond: true }),
    P("deafened", G[1], "Deafened", [0, 0, 0], 0, { crit: 0, cond: true }),
    P("fascinated", G[1], "Fascinated", [0, 0, 0], 0, { crit: 0, cond: true }),
    P("fatigued", G[1], "Fatigued", [3, 3, 2], 3, { crit: 0.5, cond: true }),
    P("drained", G[1], "Drained (a second step adds almost nothing)", [0, 2, 3], 2, { crit: 0.5, cond: true }),
    P("restrained", G[1], "Restrained", [12, 20, 19], 17, { crit: 1, cond: true, incap: 8 / 17 }),
    P("paralyzed", G[1], "Paralyzed", [12, 21, 22], 18, { crit: 1, cond: true, incap: 9 / 18 }),
    P("unconscious", G[1], "Unconscious (damage wakes it)", [6, 10, 12], 9, { crit: 0.5, cond: true, incap: 4 / 9 }),
    P("fleeing", G[1], "Fleeing", [10, 11, 9], 10, { crit: 2, cond: true }),
    P("controlled", G[1], "Controlled", null, 35, { crit: 5, cond: true, incap: 0.5, rough: true }),

    P("area", G[2], "Full-damage area, per +5 ft of radius (up to 20 ft)", [4, 4, 3], 3.5, { unit: "+5 ft", max: 4 }),
    P("area-all", G[2], "An area that covers every foe (30 ft or more)", [20, 23, 17], 20),
    P("reach", G[2], "Reach 10 ft on the stand's Strike", [0, -10, -8], 0, { at: (lv) => (lv < 5 ? 18 : null) }),
    P("push", G[2], "Push 5 or 10 ft on a melee Strike", [-6, -6, -9], -7),
    P("ranged", G[2], "A ranged Strike instead of a melee one, same numbers", null, -29),
    P("range-60", G[2], "Range beyond 60 ft", [0, 0, 0], 0),

    P("party-ac", G[3], "Your party +1 AC, every round", [1, 1, 3], 2, { unit: "+1" }),
    P("party-attack", G[3], "Your party +1 to attack rolls, every round", [1, 1, 4], 2, { unit: "+1" }),
    P("party-temp", G[3], "Your party: temporary Hit Points, every round", [0.5, 0.5, 0.5], 0.5, { unit: "HP" }),
    P("party-resist", G[3], "Your party: resistance, every round", [1, 1, 1], 1, { unit: "point" }),
    P("party-heal", G[3], "Your party: healing, every round", [1.5, 1, 1], 1.3, { unit: "HP" }),
    P("quickened", G[3], "Quickened allies", [5, 13, 27], 15),
    P("party-saves", G[3], "Your party +1 to saves", [0, 0, 0], 0, { note: "About 17 against spellcasters." }),
    P("party-speed", G[3], "Your party +10 ft Speed", [0, 0, 0], 0),
    P("you-temp", G[3], "You: temporary Hit Points, every turn", [2.4, 1.5, 1.2], 1.7, { unit: "HP" }),
    P("you-heal", G[3], "You: healing, every turn", [2.6, 1.6, 1.5], 1.9, { unit: "HP" }),
    P("you-ac", G[3], "You alone +1 AC (+2 is 9)", [5, 6, 5], 5, { unit: "+1", max: 2, curve: [1, 1.8] }),
    P("you-concealed", G[3], "You concealed", [2, 2, 3], 2),
    P("reroll-once", G[3], "Reroll one attack roll, once per combat", [4, 6, 6], 5),
    P("reroll-all", G[3], "Reroll attack rolls, no limit", null, 12),
    P("foe-reroll-once", G[3], "A foe rerolls a successful save, once per combat", null, 3),
    P("foe-reroll-all", G[3], "A foe rerolls successful saves, no limit", null, 10),
    P("reaction-strike", G[3], "A second reaction Strike each round", null, 0),

    P("strike-2a", G[4], "A 2-action Strike instead of a 1-action one", [-14, -18, -20], -17),
    P("strike-3a", G[4], "A 3-action Strike instead of a 1-action one", [-27, -25, -27], -26),
    P("delay", G[4], "Every turn of delay (it lands at the start of your next turn)", [-21, -20, -18], -17.5, { unit: "turn" }),
    P("self-hp", G[4], "You lose Hit Points each use", [-11, -3, -1], -5, { unit: "HP", note: "For a few HP; use the 5 and 10 HP rows for bigger costs." }),
    P("self-5", G[4], "You lose 5 Hit Points each use", [-32, -12, -1], -15),
    P("self-10", G[4], "You lose 10 Hit Points each use", [-110, -29, -11], -50),
    P("ff-hp", G[4], "Friendly fire, per Hit Point an ally takes each use", [-11, -3, -1], -5, { unit: "HP", rough: true }),
    P("ff-10-reflex", G[4], "Friendly fire: 10-ft burst of full Strike damage (basic Reflex)", [-107, -105, -116], -110),
    P("ff-10-ac", G[4], "Friendly fire: 10-ft burst of full Strike damage (against AC)", [-82, -115, -231], -143),
    P("ff-20-ac", G[4], "Friendly fire: 20-ft burst of full Strike damage (against AC)", [-148, -184, -367], -233),
    P("surge-1a", G[4], "A surge costs 1 action instead of 2", null, 6),
    P("once-turn", G[4], "Once per turn (a piece rarely used twice)", null, -2),
    P("once-turn-cheap", G[4], "Once per turn (a cheap 1-action attack people repeat)", null, -10),

    P("custom", G[5], "Your own piece (type its points)", [0, 0, 0], 0, { custom: true }),
];
export const PIECE = Object.fromEntries(PIECES.map((p) => [p.id, p]));

/** How often it applies (setting rules of thumb). */
export const SETTINGS = { always: { label: "Every fight", mult: 1 }, sunlight: { label: "Sunlight (3 fights in 10)", mult: 0.35 }, rain: { label: "Rain (1 fight in 10)", mult: 0.15 } };
/** When it lands. */
export const WHEN = { hit: "On a hit or failed save", crit: "Critical only", success: "Even on a success" };

/** The defaults' dice (step 3): D = 1d6 +1d6 at 5th, 9th, 13th, 17th; C = 2d6 +1d6 per odd level after 1st; S = 2d6 per odd level. */
export const DICE = {
    D: { label: "D", at: (lv) => 1 + [5, 9, 13, 17].filter((l) => lv >= l).length },
    halfD: { label: "half D", at: (lv) => (1 + [5, 9, 13, 17].filter((l) => lv >= l).length) / 2 },
    C: { label: "C", at: (lv) => 2 + Math.floor((lv - 1) / 2) },
    halfC: { label: "half C", at: (lv) => (2 + Math.floor((lv - 1) / 2)) / 2 },
    S: { label: "S", at: (lv) => 2 * Math.ceil(lv / 2) },
};

const col = (lv) => (lv <= 8 ? 0 : lv <= 16 ? 1 : 2);

/** The table price of one unit of a piece at a level (before quantity and modifiers). */
export function unitPrice(piece, lv, row = {}) {
    if (piece.custom) return Number(row.custom?.[col(lv)] ?? 0) || 0;
    const o = piece.at?.(lv);
    if (o != null) return o;
    return piece.p ? piece.p[col(lv)] : piece.t;
}

/** The price of one row (a piece with its quantity and options) at a level; 0 before its level or once replaced. */
export function rowPrice(row, lv) {
    const piece = PIECE[row.piece];
    if (!piece) return 0;
    const from = Number(row.from ?? 1), until = row.until ? Number(row.until) : 99;
    if (lv < from || lv >= until) return 0;
    let qty = piece.dice && DICE[row.dice] ? DICE[row.dice].at(lv) : Math.max(0, Number(row.qty ?? 1) || 0);
    if (piece.unit === "flat") qty = 1;
    if (piece.max) qty = Math.min(qty, piece.max);
    let v;
    if (row.when === "crit" && piece.crit != null) {
        // critical only: the table's own column (per-step ones as value 1 / value 2; each step past 2 adds the 1→2 rise)
        const c = piece.crit;
        v = Array.isArray(c) ? (qty <= 1 ? c[0] * qty : c[1] + (qty - 2) * (c[1] - c[0])) : c;
        if (piece.incap && row.incap) v = Math.min(v, 1);
    } else {
        const u = unitPrice(piece, lv, row);
        v = piece.curve ? u * (piece.curve[Math.round(qty) - 1] ?? qty) : u * qty;
        if (piece.incap && row.incap) v *= piece.incap;
        if (row.when === "crit") v *= 0.2;  // (a rider on a critical only: a tenth to a third of the table price)
        if (row.when === "success") v *= 1.75;  // (it lands even on a success: about three quarters more)
    }
    if (row.minute) v *= piece.minute ?? 1.4;  // (1 minute instead of 1 round: x1.2 to 1.6; dazzled and enfeebled about x2)
    const targets = Number(row.targets ?? 1);
    if (targets >= 2) v *= targets >= 3 ? 1 + 1 / 2 + 1 / 3 : 1.5;  // (a second target +1/2, a third +1/3)
    if (row.surge) v /= 3;  // (a surge is used about a third as often as an at-will piece)
    const s = SETTINGS[row.setting]?.mult ?? (row.setting === "custom" ? Math.min(1, Number(row.share ?? 1) + 0.05) : 1);
    v *= s;
    v *= Number(row.mult ?? 1) || 1;
    return v;
}

/** The budget after the shifts (top capped at 28). */
export function budget(tier, shifts = {}) {
    const t = TIERS[tier] ?? TIERS.B;
    const add = Object.entries(SHIFTS).reduce((a, [k, s]) => a + (shifts[k] ? s.value : 0), 0);
    return { lo: Math.min(t.lo + add, BUDGET_TOP), hi: Math.min(t.hi + add, BUDGET_TOP) };
}

/** Totals per level, with the budget verdict (judged from 5th), the stand user total and the no-drop check. */
export function evaluate(calc, levels = LEVELS) {
    const b = budget(calc.tier, calc.shifts);
    const type = Number(calc.type ?? 70) || 70;
    const out = [];
    let prev = null;
    for (const lv of levels) {
        const total = (calc.rows ?? []).reduce((a, r) => a + rowPrice(r, lv), 0);
        const verdict = lv < 5 ? "core" : total < b.lo ? "under" : total > b.hi ? "over" : "in";
        const drop = prev != null && lv >= 5 && total < prev - 0.05;
        out.push({ level: lv, total, verdict, drop, user: type + total, overFighter: type + total > FIGHTER });
        prev = total;
    }
    return { budget: b, type, levels: out };
}

/** A fresh, empty calculation. */
export function blankCalc() {
    return { name: "", tier: "B", shifts: {}, type: 70, rows: [] };
}
