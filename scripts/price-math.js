// (12-17 book) The design worksheet's numbers, from "Making Your Own Stand" (Chapter 5): step 4's utility grades and design
// ranges, step 5's Price allowance, and step 7's count of the twenty d20 faces. Pure functions, no Foundry.

export const LEVELS = [1, 5, 9, 13, 17];
export const GRADES = ["S", "A", "B", "C"];

/** Step 4: what the stand can accomplish alone, and the grade's design range. */
export const GRADE = {
    S: { label: "Bypass a major obstacle or change a whole scene repeatedly", range: [20, 26] },
    A: { label: "Solve a common problem reliably", range: [23, 29] },
    B: { label: "Help with a particular obstacle or setup", range: [26, 32] },
    C: { label: "Offer little dependable help outside combat", range: [29, 35] },
};

/** Step 5: choose at most one obstacle rating; friendly fire adds separately. */
export const OBSTACLE = [
    [0, "None, or touch, a charge, a spent action or personal damage alone (+0)"],
    [1, "A real obstacle with a practical workaround in most fights (+1)"],
    [3, "An outside condition that can shut down the main trick for whole fights (+3)"],
];
export const FRIENDLY_FIRE = 2;
export const PRICE_CAP = 5;
export const UPPER_CAP = 35;

/** Step 4: sort the five grades strongest to weakest and start with the middle one. */
export function middleGrade(grades) {
    const g = (grades ?? []).filter((x) => GRADES.includes(x));
    if (!g.length) return null;
    const sorted = [...g].sort((a, b) => GRADES.indexOf(a) - GRADES.indexOf(b));
    return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Steps 4 and 5: the final design range. `grade` overrides the middle grade (a more conservative pick, or an existing ability). */
export function designRange({ grades = [], grade = null, obstacle = 0, friendlyFire = false } = {}) {
    const g = grade && GRADES.includes(grade) ? grade : middleGrade(grades);
    if (!g) return null;
    const [lo, hi] = GRADE[g].range;
    const add = Math.min(PRICE_CAP, (Number(obstacle) || 0) + (friendlyFire ? FRIENDLY_FIRE : 0));
    return { grade: g, base: [lo, hi], add, range: [lo + add, Math.min(UPPER_CAP, hi + add)] };
}

/** Step 7: the degree of success for one d20 face. 0 critical failure, 1 failure, 2 success, 3 critical success. */
export function degree(face, modifier, dc) {
    const total = face + modifier;
    let d = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
    if (face === 20) d = Math.min(3, d + 1);
    if (face === 1) d = Math.max(0, d - 1);
    return d;
}

/** Step 7: how many of the twenty faces land on each degree, [critical failure, failure, success, critical success]. */
export function faces(modifier, dc) {
    const n = [0, 0, 0, 0];
    for (let f = 1; f <= 20; f++) n[degree(f, modifier, dc)]++;
    return n;
}

export const diceMean = (n, s) => (n * (s + 1)) / 2;
/** The exact mean of half of NdS + flat, rounded down. */
export function halfDiceMean(n, s, flat = 0) {
    let dist = new Map([[flat, 1]]);
    for (let i = 0; i < n; i++) {
        const next = new Map();
        for (const [t, w] of dist) for (let f = 1; f <= s; f++) next.set(t + f, (next.get(t + f) ?? 0) + w);
        dist = next;
    }
    let sum = 0, all = 0;
    for (const [t, w] of dist) { sum += Math.floor(t / 2) * w; all += w; }
    return sum / all;
}

/** Step 7: a basic save's mean damage. The target rolls `save` against `dc`: zero, half, full, double from critical success down. */
export function basicSaveMean({ save, dc, dice = 0, size = 6, flat = 0 }) {
    const [cf, f, s] = faces(save, dc);
    const full = diceMean(dice, size) + flat;
    return (cf * 2 * full + f * full + s * halfDiceMean(dice, size, flat)) / 20;
}

/** Step 7: an ordinary Strike's mean damage, full on a hit and double on a critical hit. */
export function strikeMean({ attack, ac, dice = 0, size = 6, flat = 0 }) {
    const [, , hit, crit] = faces(attack, ac);
    const full = diceMean(dice, size) + flat;
    return (hit * full + crit * 2 * full) / 20;
}

export function blankCalc() {
    return { grades: ["", "", "", "", ""], grade: "", obstacle: 0, friendlyFire: false, roll: { kind: "save", mod: 9, dc: 19, dice: 6, size: 6, flat: 0 } };
}
