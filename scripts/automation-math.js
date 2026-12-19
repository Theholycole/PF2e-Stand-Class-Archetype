// Ability automation (0.5.2): the pure part (numbers from the ability texts, grid geometry), so it can be unit-tested.
// Grid positions are in squares: a token is { x, y, w, h } (top-left square and size in squares).
import { low, moderate } from "./creature-tables.js";

/* ---------- damage and dice from the ability texts ---------- */

/** The shared damage letters (tools/lib/enrich.mjs): D 1d6 +1 die at 5/9/13/17; S 2d6 per 2 levels; C 2d6 +1d6 per odd level after 1st. */
export const dice = {
    D: (lv) => 1 + Math.floor((lv - 1) / 4),
    S: (lv) => 2 * Math.ceil(lv / 2),
    halfS: (lv) => Math.ceil(lv / 2),
    C: (lv) => 1 + Math.ceil(lv / 2),
    halfC: (lv) => Math.ceil((1 + Math.ceil(lv / 2)) / 2),
};

/** A level table [[level, value], …] read at a level: the last row at or below it (12-17 book). */
export const stepAt = (table, lv) => [...table].reverse().find(([at]) => lv >= at)?.[1] ?? table[0][1];

/** Bomb Touch (12-17 book): 2d6, 3d6 at 4th, 6d6 at 5th, 8d6 at 9th, 9d6 at 19th; burst sizes you choose from (5; 10 from 9th; 15 from 17th);
 * 1 bomb, 2 from 9th. `burst` is the largest. */
export function bomb(lv) {
    const bursts = lv >= 17 ? [5, 10, 15] : lv >= 9 ? [5, 10] : [5];
    return { dice: stepAt([[1, 2], [4, 3], [5, 6], [9, 8], [19, 9]], lv), bursts, burst: bursts.at(-1), max: lv >= 9 ? 2 : 1 };
}
/** Bomb Touch's Detonate Creature (12-17 book): 18d6, 24d6 at 9th, 27d6 at 19th; ½ / full / double by the arming save. */
export const creatureBombDice = (lv) => stepAt([[1, 18], [9, 24], [19, 27]], lv);

/** Meteor Call's table: dice for a size ("5", "10", "20") under open sky or not. Below 5th only the 5-ft square. */
const METEOR = [
    [1, { 5: [2, 3] }],
    [3, { 5: [2, 4] }],
    // (12-17 book table)
    [5, { 5: [18, 26], 10: [8, 12], 20: [6, 8] }],
    [7, { 5: [18, 26], 10: [8, 14], 20: [6, 9] }],
    [9, { 5: [18, 28], 10: [12, 16], 20: [8, 11] }],
    [11, { 5: [22, 36], 10: [12, 18], 20: [8, 12] }],
    [13, { 5: [24, 36], 10: [12, 18], 20: [8, 12] }],
    [15, { 5: [24, 39], 10: [12, 20], 20: [8, 13] }],
    [17, { 5: [30, 45], 10: [16, 23], 20: [10, 15] }],
    [19, { 5: [30, 48], 10: [16, 24], 20: [10, 16] }],
];
export function meteorDice(lv, size = 5, openSky = false) {
    const row = [...METEOR].reverse().find(([at]) => lv >= at)?.[1] ?? METEOR[0][1];
    const cell = row[size] ?? row[5];
    return cell[openSky ? 1 : 0];
}
const surgeStep = (lv) => Math.max(0, Math.floor((lv - 5) / 2)); // surges grow at 7th, 9th … 19th
/** Meteor Call's splash on creatures within 5 ft of where it lands: 1, 2 at 5th, 3 at 11th, 4 at 17th. */
export const meteorSplash = (lv) => (lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1);
const METEOR_SURGE_SKY = [11, 16, 18, 20, 22, 26, 27, 31]; // at 5th, 7th … 19th (12-17 book)
/** Meteor Call's surge (12-17 book): 9d6 at 5th, 12d6 at 7th, +2d6 per 2 levels to 24d6; a 10-ft burst (15 ft under open sky). From 13th you
 * may widen it to 15 ft indoors or 20 ft under open sky (`wide`). */
export function meteorSurge(lv, openSky = false, wide = true) {
    const dice = openSky ? METEOR_SURGE_SKY[Math.min(7, surgeStep(lv))] : lv >= 7 ? 12 + 2 * Math.floor((lv - 7) / 2) : 9;
    const base = openSky ? 15 : 10;
    return { dice, burst: lv >= 13 && wide ? (openSky ? 20 : 15) : base };
}

/** Card Storage: the burst-out damage dice by the stored object's Bulk ("L" = light), and the storage cap by level. */
export function cardDamage(bulk) {
    const table = { L: "2d4", 1: "2d6", 2: "3d6", 3: "5d6", 4: "6d6", 6: "8d6", 12: "9d6" };
    if (table[bulk]) return table[bulk];
    const b = Number(bulk);
    if (!(b > 0)) return table.L;
    const steps = [1, 2, 3, 4, 6, 12];
    const at = steps.filter((s) => s <= b).at(-1) ?? 1;
    return table[at];
}
export const cardCap = (lv) => (lv >= 17 ? 12 : lv >= 13 ? 6 : lv >= 9 ? 4 : lv >= 5 ? 3 : 1);

/** Virus's damage that equals D: 1d6, 1d6+2 at 5th, 2d6+2 at 9th, 2d6+4 at 13th, 3d6+4 at 17th. */
export const virusD = (lv) => (lv >= 17 ? "3d6+4" : lv >= 13 ? "2d6+4" : lv >= 9 ? "2d6+2" : lv >= 5 ? "1d6+2" : "1d6");

/** False Sun: 1d4 fire per 2 levels, minimum 1d4. */
export const falseSunDice = (lv) => Math.max(1, Math.floor(lv / 2));

/** Iron Blood's iron loss: what each step does. */
export function ironLoss(n) {
    const out = [];
    if (n >= 1) out.push(["sickened", 1]);
    if (n >= 2) out.push(["slowed", 1]);
    return { conditions: out, suffocating: n >= 3 };
}

/** Lucky Break (12-17 book): bad luck up to 2, 3 from 9th, 4 from 17th; luck up to 2, 4 from 17th. */
export const luckCap = (lv, kind = "bad") => (lv >= 17 ? 4 : lv >= 9 && kind === "bad" ? 3 : 2);
/** Bad luck's penalties (12-17 book): half the points, rounded up to attacks and down to AC; never saves. */
export const badLuckPenalty = (n) => ({ attack: Math.ceil(n / 2), ac: Math.floor(n / 2) });

/** Duplicate: creature stickers you can keep (2, 3 from 9th, 4 from 17th) and the reunion's dice (1d6, 2d6 at 9th, 3d6 at 17th). */
export const stickerCap = (lv) => (lv >= 17 ? 4 : lv >= 9 ? 3 : 2);
export const reunionDice = (lv) => (lv >= 17 ? 3 : lv >= 9 ? 2 : 1);
/** The duplicate-body sticker's reunion (12-17 book): 4d6, +1d6 at 7th and every 2 levels, to 11d6 at 19th. */
export const bodyReunionDice = (lv) => 4 + Math.max(0, Math.floor((lv - 5) / 2));
/** An enemy limb sticker's effect by limb; 13th doubles it. */
export function limbSticker(part, lv) {
    const big = lv >= 13;
    if (part === "hands") return { condition: ["clumsy", big ? 2 : 1] };
    if (part === "arms") return { condition: ["enfeebled", big ? 2 : 1] };
    if (part === "legs") return { speed: big ? -20 : -10 };
    return {};
}

/** Uses that don't cost a Stand Point each combat. */
export const FREE_USES = {
    // (12-17 book) Skip always costs 1 Stand Point; the first Erased Moment each combat is free from 9th
    "time-skip": () => 0,
    "erased-moment": (lv) => (lv >= 9 ? 1 : 0),
    "redirect-misfortune": () => 4,
    "accelerate-quicken": () => 1,
    "rage-field-surge": (lv) => (lv >= 17 ? 1 : 0),
};
/** Uses allowed each combat at all, free or paid (12-17 book: you and your stand share one Skip per encounter). */
export const COMBAT_LIMIT = { "time-skip": () => 1 };

/* ---------- zones ---------- */

/**
 * The zones the module tracks. shape: "emanation" (follows the stand's token) or "burst" (a fixed point).
 * when: "start" or "end" of a creature's turn. who: "enemies", "non-allies" (allies only on a critical failure) or "all".
 */
export function zoneSpec(slug, lv, size = null) {
    // (12-17 book) `sizes`: the radii you may choose from at this level; `size` picks one (else the smallest)
    const spec = (() => {
        switch (slug) {
            case "aging": return { label: "Aging (gas aura)", shape: "emanation", sizes: lv >= 9 ? [20, 30] : [20], when: "start", who: "non-allies", save: "fortitude", rounds: 10 };
            case "mold": return { label: "Mold", shape: "emanation", sizes: [30], when: "start", who: "enemies", save: "reflex", rounds: 10, saveMod: lv >= 9 ? -1 : 0 };
            case "rage-field": return { label: "Rage Field", shape: "burst", sizes: lv >= 5 ? [20, 30] : [20], when: "start", who: "enemies", save: "will", rounds: 10 };
            case "liquid-ground": return { label: "Liquid Ground", shape: "burst", sizes: [10], when: "start", who: "enemies", save: "reflex", rounds: 10 };
            case "virus": return { label: "Lingering virus", shape: "burst", sizes: lv >= 17 ? [20, 25, 30] : lv >= 9 ? [20, 25] : [20], when: "move", who: "all", save: "fortitude", rounds: 10 };
            case "false-sun": return { label: "False Sun", shape: "emanation", sizes: [20], when: "end", who: "enemies", save: "fortitude", rounds: 10, sustain: true };
            case "fog-puppets": return { label: "Fog Puppets", shape: "burst", sizes: lv >= 9 ? [20, 30] : [20], when: "aura", who: "wounded", rounds: 10 };
            default: return null;
        }
    })();
    if (!spec) return null;
    spec.radius = spec.sizes.includes(Number(size)) ? Number(size) : spec.sizes[0];
    return spec;
}
/** Mold's persistent poison dice (12-17 book): 1d6, 4d6 at 5th, 6d6 at 9th; an ally that falls prone takes 1d6. */
export const moldDice = (lv, ally = false) => (ally ? 1 : lv >= 9 ? 6 : lv >= 5 ? 4 : 1);

/** What a zone does to one creature on each degree of success (0 critical failure … 3 critical success). */
export function zoneOutcome(slug, lv, degree, { ally = false, ironClad = false, intense = false } = {}) {
    const out = { conditions: [], increase: [], damage: null, notes: [], untilEnd: [], timers: [] };
    if (ally && degree > 0 && ["aging"].includes(slug)) return out; // allies only on a critical failure
    switch (slug) {
        case "aging":
            if (degree <= 1) {
                // (12-17 book) non-allies: enfeebled 2 and drained +2 from 5th, enfeebled 3 from 13th; an ally never gets more than enfeebled 1
                const enf = ally ? 1 : lv >= 13 ? 3 : lv >= 5 ? 2 : 1;
                out.conditions.push(["fatigued", 1], ["enfeebled", enf]);
                out.notes.push(`fatigued and enfeebled ${enf} until the end of its turn`);
                out.untilEnd.push(["fatigued", 1], ["enfeebled", enf]);
                out.increase.push(["drained", degree === 0 || (!ally && lv >= 5) ? 2 : 1, 3]);
                // (12-17 book) 17th: only intensified gas slows, allies included
                if (degree === 0 && lv >= 17 && intense) { out.conditions.push(["slowed", 1]); out.timers.push(["slowed", "start-own"]); }
            }
            break;
        case "mold":
            if (degree <= 1) {
                out.damage = { dice: moldDice(lv), die: 6, type: "poison", persistent: true };
                if (degree === 0 || lv >= 5) out.conditions.push(["prone", 1]);
                out.notes.push("it slips downward into the mold");
            }
            break;
        case "rage-field":
            if (degree <= 1) out.conditions.push(["frightened", (degree === 0 ? 2 : 1) + (lv >= 5 ? 1 : 0)]);
            break;
        case "liquid-ground":
            if (degree <= 1) out.conditions.push(["immobilized", 1]);
            if (degree === 0) out.conditions.push(["off-guard", 1]);
            if (degree <= 1) out.notes.push("sunk to the knees: immobilized until it Escapes (your stand DC) or the ground hardens");
            break;
        case "virus":
            out.damage = { dice: 0, formula: virusD(lv), type: "poison", basic: true };
            if (degree === 0) out.conditions.push(["sickened", lv >= 13 ? 3 : 2]);
            break;
        case "false-sun":
            out.damage = { dice: falseSunDice(lv), die: 4, type: "fire", basic: true };
            if (degree <= 1 && lv >= 5) out.conditions.push(["dazzled", 1]);
            break;
    }
    return out;
}

/* ---------- grid geometry ---------- */

/** PF2e distance for a square offset (5-10-5 diagonals). */
export function feetFor(dx, dy) {
    dx = Math.abs(dx); dy = Math.abs(dy);
    const diag = Math.min(dx, dy);
    return (Math.max(dx, dy) - diag + diag + Math.floor(diag / 2)) * 5;
}

/** Feet between two tokens (nearest squares; adjacent = 5 ft). */
export function tokenDistance(a, b) {
    const gap = (a0, aw, b0, bw) => (b0 >= a0 + aw ? b0 - (a0 + aw) + 1 : a0 >= b0 + bw ? a0 - (b0 + bw) + 1 : 0);
    return feetFor(gap(a.x, a.w ?? 1, b.x, b.w ?? 1), gap(a.y, a.h ?? 1, b.y, b.h ?? 1));
}

/** (round 34) What a degree's text says beyond its conditions, for the result line ("can't speak"): { degree: [note] }. */
export function degreeNotes(html, level = 20) {
    let src = reachedLines(html, level).map((l) => l.text).join("\n").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/<[^>]+>/g, " ");
    // (round 35) "(sickened 2 on a critical failure)" inside a failure sentence: the failure's effects carry over to a critical failure,
    // and the parenthesis isn't a degree of its own
    let carry = false;
    src = src.replace(/\(([^)]*\bon a critical failure\b[^)]*)\)/gi, () => { carry = true; return ""; });
    const out = {}, NOTE = /\bcan't (speak(?: or use (?:actions with the linguistic trait|linguistic actions))?|see|hear|move|act|cast spells|use reactions)(?:\s*\([^)]*\))?( for (?:1 round|1 minute|2 rounds))?/gi;
    const label = (v) => (/linguistic/.test(v) ? "speak or use linguistic actions" : v);
    let critLasts = null;
    for (const seg of src.split(/(?=\b(?:on a critical failure|on a failure|Critical failure:|Failure:))/i)) {
        const d = /^(?:on a critical failure|Critical failure:)/i.test(seg) ? 0 : /^(?:on a failure|Failure:)/i.test(seg) ? 1 : null;
        if (d === null) continue;
        const body = seg.split(/\.(\s|$)/)[0];
        for (const c of body.matchAll(NOTE)) (out[d] ??= []).push(`can't ${label(c[1])}${c[2] ?? ""} (by hand)`);
        // (round 35) "On a critical failure, this lasts 1 minute": the failure's restriction, for that long
        if (d === 0) critLasts = body.match(/\b(?:this|that|it) lasts (1 minute|2 rounds|1 round)\b/i)?.[1] ?? critLasts;
    }
    if (out[1] && !out[0] && (critLasts || carry)) out[0] = out[1].map((n) => (critLasts ? n.replace(/( for (?:1 round|1 minute|2 rounds))? \(by hand\)$/, ` for ${critLasts} (by hand)`) : n));
    return out;
}
/** (round 34) Feet between two token boxes in 3D (z: elevation in feet; nearest squares, as dist3). */
export function boxFeet3(a, b) {
    const h = tokenDistance(a, b), v = Math.abs((a.z ?? 0) - (b.z ?? 0));
    return v ? feetFor(Math.round(h / 5), Math.round(v / 5)) : h;
}
/** (round 34) How far one fixed point of a token (its corner square) moved, in 3D: a Large token's squares overlap during a step. */
export function pointFeet(a, b) {
    const h = feetFor((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0)), v = Math.abs((b.z ?? 0) - (a.z ?? 0));
    return v ? feetFor(Math.round(h / 5), Math.round(v / 5)) : h;
}

/** Is a token in an emanation of `feet` around a source token? */
export const inEmanation = (source, t, feet) => tokenDistance(source, t) <= feet;

/** Is any square of a token in a burst of `feet` centred on grid point (px, py)? */
export function inBurst(px, py, t, feet) {
    for (let sx = t.x; sx < t.x + (t.w ?? 1); sx++)
        for (let sy = t.y; sy < t.y + (t.h ?? 1); sy++) {
            const dx = sx >= px ? sx - px + 1 : px - sx;
            const dy = sy >= py ? sy - py + 1 : py - sy;
            if (feetFor(dx, dy) <= feet) return true;
        }
    return false;
}

/** Squares a token moves along the straight line between two points, `feet` at most, stopping as `stop(pos)` says. */
function walk(from, dir, feet, stop) {
    const steps = Math.floor(feet / 5);
    let pos = { x: from.x, y: from.y }, moved = 0, diagonals = 0;
    for (let i = 0; i < steps * 2 && moved < feet; i++) {
        const next = { x: pos.x + dir.x, y: pos.y + dir.y };
        const diag = dir.x !== 0 && dir.y !== 0;
        const cost = diag ? (diagonals % 2 === 1 ? 10 : 5) : 5;
        if (moved + cost > feet || stop(next)) break;
        if (diag) diagonals++;
        moved += cost;
        pos = next;
    }
    return pos;
}
const sign = (n) => (n > 0 ? 1 : n < 0 ? -1 : 0);

/** Push a token straight away from a source token, up to `feet`. */
export function pushDestination(source, t, feet) {
    const dir = { x: sign(t.x - source.x), y: sign(t.y - source.y) };
    if (!dir.x && !dir.y) return { x: t.x, y: t.y };
    return walk(t, dir, feet, () => false);
}

/** Pull a token straight toward another token, up to `feet`, stopping adjacent to it. */
export function pullDestination(toward, t, feet) {
    let pos = { x: t.x, y: t.y }, left = feet, diagonals = 0;
    while (left >= 5) {
        if (tokenDistance({ ...t, ...pos }, toward) <= 5) break;
        const cx = toward.x + ((toward.w ?? 1) - 1) / 2, cy = toward.y + ((toward.h ?? 1) - 1) / 2;
        const dir = { x: sign(Math.round(cx - pos.x)), y: sign(Math.round(cy - pos.y)) };
        if (!dir.x && !dir.y) break;
        const diag = dir.x !== 0 && dir.y !== 0;
        const cost = diag ? (diagonals % 2 === 1 ? 10 : 5) : 5;
        if (cost > left) break;
        if (diag) diagonals++;
        left -= cost;
        pos = { x: pos.x + dir.x, y: pos.y + dir.y };
    }
    return pos;
}

/** Is a point (squares) within half a square of the straight line from `a` through `b` (Slow Shot's line)? */
export function onLine(a, b, p) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const len = Math.hypot(vx, vy);
    if (!len) return p.x === a.x && p.y === a.y;
    const t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / (len * len);
    if (t < 0) return false;
    const d = Math.abs((p.x - a.x) * vy - (p.y - a.y) * vx) / len;
    return d <= 0.5;
}

/* ---------- minions ---------- */

/** Damage dice for an average (the way the sim builds a moderate creature's Strike). */
export function damageFor(avg, level) {
    const die = level >= 10 ? 10 : level >= 4 ? 8 : 6;
    const n = Math.max(1, Math.round((avg * 0.55) / ((die + 1) / 2)));
    const bonus = Math.max(0, Math.round(avg - (n * (die + 1)) / 2));
    return `${n}d${die}${bonus ? `+${bonus}` : ""}`;
}

/* (12-17 book) minion Strike tables, by user level 1–20: [attack, damage] */
const GOLEM_STRIKE = [[4, "1d6"], [4, "1d6"], [5, "1d6+1"], [7, "1d6+3"], [12, "2d8+8"], [13, "2d8+8"], [15, "2d8+8"], [16, "2d8+8"], [16, "2d8+8"], [19, "2d8+8"],
    [22, "2d8+8"], [23, "2d8+8"], [24, "3d8+12"], [25, "3d8+12"], [28, "3d8+12"], [30, "3d8+12"], [32, "3d10+15"], [33, "3d10+15"], [34, "3d10+15"], [36, "3d10+15"]];
const ZOMBIE_FIST = [[6, "1d6"], [6, "1d6+1"], [7, "1d6+2"], [9, "1d6+5"], [10, "2d6+7"], [12, "2d8+7"], [13, "2d8+7"], [15, "2d8+8"], [16, "2d8+12"], [18, "2d8+13"],
    [19, "2d8+15"], [21, "3d8+15"], [22, "3d8+17"], [24, "3d8+18"], [25, "3d8+20"], [27, "3d8+21"], [28, "4d8+23"], [30, "4d8+23"], [31, "4d8+23"], [33, "4d8+23"]];
const ANIMAL_BITE = [[4, "1d6"], [4, "1d6"], [5, "1d6+1"], [7, "1d6+3"], [12, "1d6+10"], [13, "1d8+10"], [15, "1d8+12"], [15, "1d8+13"], [15, "2d8+13"], [17, "2d8+14"],
    [19, "2d8+15"], [20, "2d8+16"], [23, "2d8+18"], [24, "2d8+18"], [25, "3d8+18"], [27, "3d8+18"], [27, "3d8+18"], [27, "3d8+18"], [27, "3d8+18"], [27, "3d8+18"]];
const ANIMAL_STAND_STRIKE = { 17: [30, "3d10+18"], 18: [31, "3d10+18"], 19: [32, "4d10+18"], 20: [34, "4d10+19"] };
const row = (table, lv) => table[Math.min(20, Math.max(1, lv)) - 1];

/**
 * A minion's statistics. kind: "wish-golem", "invisible-dead", "storybook", "life-giving". stand: { attack, damage } from the
 * stand's own Strike, when the ability says the minion uses it. Defaults: level − 2, GM Core's Low numbers.
 */
export function minionStats(kind, lv, stand = null) {
    const level = Math.max(-1, lv - 2);
    const base = {
        level, hp: low("hp", level), ac: low("ac", level), save: low("save", level), perception: low("save", level),
        attack: low("attack", level), damage: damageFor(low("damage", level), level), size: "sm", speed: 25, traits: ["minion"], strike: "Slam", damageType: "bludgeoning",
    };
    switch (kind) {
        case "wish-golem": {
            // (12-17 book) its Strike from the golem table; Small, Medium allowed from 9th (Large from 13th)
            const [attack, damage] = row(GOLEM_STRIKE, lv);
            return { ...base, name: "Wish Golem", traits: ["minion", "construct", "earth"], max: lv >= 9 ? 2 : 1, size: lv >= 9 ? "med" : "sm", attack, damage };
        }
        case "invisible-dead": {
            // (12-17 book) Speed 25 and the zombie Fist table
            const [attack, damage] = row(ZOMBIE_FIST, lv);
            return { ...base, name: "Invisible Zombie", traits: ["minion", "undead", "zombie", "mindless"], size: "med", speed: 25, max: lv >= 13 ? 5 : lv >= 9 ? 4 : lv >= 5 ? 3 : 2, attack, damage, strike: "Fist", invisible: true };
        }
        case "storybook": {
            const s = { ...base, name: "Story Character", traits: ["minion"], max: lv >= 13 ? 3 : lv >= 5 ? 2 : 1, resistPhysical: lv >= 13 ? Math.floor(lv / 2) : 0 };
            // below 5th: low attack, 2d6 damage; from 5th your stand's Strike with two damage dice (three from 13th)
            s.damage = `2d6${lv === 4 ? "+3" : lv === 3 ? "+1" : ""}`;
            if (lv >= 5 && stand) { s.attack = stand.attack; s.damage = `${lv >= 13 ? 3 : 2}d${String(stand.damage ?? "").match(/d(\d+)/)?.[1] ?? 6}${stand.flat ? `+${stand.flat}` : ""}`; s.damageType = stand.damageType ?? s.damageType; }
            return s;
        }
        case "life-giving": {
            // (12-17 book) the Bite table; from 17th a bludgeoning Stand Strike too (the Bite stays)
            const [attack, damage] = row(ANIMAL_BITE, lv);
            const s = { ...base, name: "Living Object", traits: ["minion", "animal"], size: lv >= 13 ? "med" : "tiny", max: lv >= 9 ? 2 : 1, strike: "Bite", damageType: "piercing", attack, damage };
            const extra = ANIMAL_STAND_STRIKE[Math.min(20, lv)];
            if (extra) s.extraStrikes = [{ strike: "Stand Strike", attack: extra[0], damage: extra[1], damageType: "bludgeoning" }];
            return s;
        }
        default:
            return null;
    }
}

/* ---------- 0.5.3 ---------- */

/** The squares a token's top-left corner passes through going from a to b (a straight line, both ends included). */
export function pathSquares(a, b) {
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    const out = [];
    for (let i = 0; i <= n; i++) {
        const p = { x: Math.round(a.x + ((b.x - a.x) * i) / (n || 1)), y: Math.round(a.y + ((b.y - a.y) * i) / (n || 1)) };
        if (!out.some((q) => q.x === p.x && q.y === p.y)) out.push(p);
    }
    return out;
}
/** Does a token (squares x, y, w, h) cover square p? */
export const covers = (t, p) => p.x >= t.x && p.x < t.x + (t.w ?? 1) && p.y >= t.y && p.y < t.y + (t.h ?? 1);
/** Did a token moving from a to b (top-left squares, size w×h) enter square p? Starting in it doesn't count. */
export function entered(a, b, p, w = 1, h = 1) {
    if (covers({ ...a, w, h }, p)) return false;
    return pathSquares(a, b).some((c) => covers({ ...c, w, h }, p));
}

/** Slow Shot's hanging guard: how many shots, how long, where. */
export const hangingGuard = (lv) => (lv >= 13 ? { max: 2, seconds: 600, range: 30, offGuard: true } : lv >= 9 ? { max: 2, seconds: 60, range: 5, offGuard: false } : null);

/** Bomb Touch's seeking bomb (13th surge; 12-17 book): 17d6. */
export const seekingBombDice = () => 17;
/** Puppet Marks' Wrench: 2d6, 3d6 at 5th, 5d6 at 9th, 7d6 at 13th, 9d6 at 17th. */
export const wrenchDice = (lv) => Math.max(2, 2 * dice.D(lv) - 1);

/* (12-17 book) dice the ability texts now give as level tables */
/** Loop's bomb: 1d6, 2d6 at 3rd, 8d6 at 5th, 10d6 at 7th, 11d6 at 9th, 17d6 at 11th, 19d6 at 13th, 27d6 at 15th, 31d6 at 17th, 34d6 at 19th. */
export const loopBombDice = (lv) => stepAt([[1, 1], [3, 2], [5, 8], [7, 10], [9, 11], [11, 17], [13, 19], [15, 27], [17, 31], [19, 34]], lv);
/** Slow Shot's Volley: 12d6 at 5th, 14d6 at 7th, 16d6 at 9th, 20d6 at 11th, then +4d6 every 2 levels to 36d6; a split Volley (17th) 16d6, 18d6 at 19th. */
export const volleyDice = (lv, split = false) => (split ? (lv >= 19 ? 18 : 16) : lv >= 11 ? 20 + 4 * Math.floor((lv - 11) / 2) : stepAt([[1, 12], [7, 14], [9, 16]], lv));
/** Pain Link's Link: 1d6, 2d6 at 3rd, 7d6 at 5th, 10d6 at 13th. */
export const painLinkDice = (lv) => stepAt([[1, 1], [3, 2], [5, 7], [13, 10]], lv);
/** Pain Link's Pain Flare (5th): 6d6, +2d6 at 7th and every 2 levels after, to 20d6 at 19th. */
export const painFlareDice = (lv) => (lv < 7 ? 6 : 6 + 2 * Math.floor((lv - 5) / 2));
/** Shared Fate's Share Wounds cap: 1d6, 4d6 from 5th; Deep Share (17th) 9d6, 11d6 at 19th. Temporary HP 5, 8 from 5th. */
export const woundCapDice = (lv, deep = false) => (deep ? (lv >= 19 ? 11 : 9) : lv >= 5 ? 4 : 1);
export const woundTempHP = (lv) => (lv >= 5 ? 8 : 5);
/** Iron Blood's surge: 3d6+2, 4d6+2 at 9th, 6d6+2 at 15th, 7d6+2 at 17th, 8d6+2 at 19th. */
export const ironSurge = (lv) => `${stepAt([[1, 3], [9, 4], [15, 6], [17, 7], [19, 8]], lv)}d6+2`;
/** Phase Store: a stored Strike's flat bonus (6 at 5th, 10 at 13th, 12 at 17th) and the surge blow (5d6+8 … 12d6+18). */
export const phaseFlat = (lv) => stepAt([[1, 0], [5, 6], [13, 10], [17, 12]], lv);
export const phaseSurge = (lv) => `${dice.halfS(lv) + 2}d6+${stepAt([[1, 8], [13, 16], [17, 18]], lv)}`;
/** Paper Seal's Unfold: 1d6, 2d6 at 9th; a Focused Unfold (9th) 4d6, 5d6 at 13th, 6d6 at 17th. */
export const unfoldDice = (lv, focused = false) => (focused ? stepAt([[1, 4], [13, 5], [17, 6]], lv) : lv >= 9 ? 2 : 1);
/** Time Stop's Blows Land at Once: frightened by hit (from 13th) and critical hit (2; 3 from 17th). */
export const blowsFrightened = (lv, crit) => (lv < 5 ? 0 : crit ? (lv >= 17 ? 3 : 2) : lv >= 13 ? 1 : 0);
/** Retaliation: Ice Armor's cold (1, 2 at 13th, 3 at 17th, 4 at 20th; first creature each round) and Devouring Flesh's acid. */
export const iceRetaliation = (lv) => stepAt([[1, 1], [13, 2], [17, 3], [20, 4]], lv);
export const slimeRetaliation = (lv) => (lv >= 13 ? 8 : lv >= 5 ? 2 : Math.floor(lv / 2));

/** Shared Fate: "take only half" uses per day (twice from 9th, four times from 17th). */
export const sharedFateHalves = (lv) => (lv >= 17 ? 4 : lv >= 9 ? 2 : 0);

/** Meteor aura: allies' resistance against each of your meteors. */
export const meteorAura = (lv) => Math.floor(1.5 * lv);

/** Ice Armor's freeze the air (5th surge): half S cold, basic Fortitude; slowed 1 on a critical failure (1 round; 1 minute from 13th). */
export const freezeAir = (lv) => (lv >= 5 ? { dice: dice.halfS(lv), radius: 10, slowedFor: lv >= 13 ? "minute" : "round" } : null);

/** (round 31) Teleport Object's falling object: 1d6, 5d6 at 5th, 12d6 at 13th, 14d6 at 17th */
export const fallingObjectDice = (lv) => (lv >= 17 ? 14 : lv >= 13 ? 12 : lv >= 5 ? 5 : 1);
/** (round 31) a condition link's slug from its label; a verb form ("immobilizes", Crush's 13th-level line) names its condition */
const VERB_FORMS = { immobilizes: "immobilized", immobilize: "immobilized" };
const condSlug = (label) => { const s = label.replace(/\s*\d+$/, "").toLowerCase().replace(/\s+/g, "-"); return VERB_FORMS[s] ?? s; };
/** Text after a bracket that opens at s[i] ("["), to its matching "]". */
function bracketed(s, i) {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
        if (s[j] === "[") depth++;
        else if (s[j] === "]" && --depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
    }
    return null;
}

/**
 * Read an ability's description for the generic "Resolve on targets" dialog: the level lines (<li><strong>N:</strong>) at or
 * below the actor's level (the whole text when there are none), and in them the saves (@Check), damage (@Damage) and conditions.
 */
/** (round 31) The parts of a description the actor has reached: an ability's level lines (<li><strong>N:</strong>), or a standalone
 *  action card's paragraph sections (<p><strong>Nth level.</strong></p> … up to the next heading), or the whole text when it has
 *  neither. Later lines stay in the text for reference but give no controls, saves, damage or conditions. */
export function reachedLines(html, level) {
    html = String(html ?? "");
    const items = [...html.matchAll(/<li><strong>(\d+):<\/strong>([\s\S]*?)<\/li>/g)];
    if (items.length) return items.filter((m) => Number(m[1]) <= level).map((m) => ({ level: Number(m[1]), text: m[2] }));
    const heads = [...html.matchAll(/<p><strong>(\d+)(?:st|nd|rd|th) level\.<\/strong><\/p>/g)];
    if (!heads.length) return [{ level: 0, text: html }];
    const out = [];
    const intro = html.slice(0, heads[0].index);
    if (intro.trim()) out.push({ level: 0, text: intro });
    heads.forEach((h, i) => {
        const at = Number(h[1]);
        if (at <= level) out.push({ level: at, text: html.slice(h.index + h[0].length, i + 1 < heads.length ? heads[i + 1].index : html.length) });
    });
    return out;
}
export function parseAbility(html, level) {
    const lines = reachedLines(html, level);
    const checks = [], damage = [], conditions = [];
    for (const { level: at, text } of lines) {
        for (let i = text.indexOf("@Check["); i >= 0; i = text.indexOf("@Check[", i + 1)) {
            const b = bracketed(text, i + 6);
            if (!b) continue;
            const [save, ...opts] = b.body.split("|");
            if (!["fortitude", "reflex", "will"].includes(save)) continue;
            // (12-19, Astra round 4) incapacitation is the save's own (traits:incapacitation), never the whole description's
            const c = { save, basic: opts.includes("basic"), level: at, incap: opts.some((o) => /^traits:.*\bincapacitation\b/.test(o)) };
            if (!checks.some((x) => x.save === c.save && x.basic === c.basic && x.incap === c.incap)) checks.push(c);
        }
        for (let i = text.indexOf("@Damage["); i >= 0; i = text.indexOf("@Damage[", i + 1)) {
            const b = bracketed(text, i + 7);
            if (!b) continue;
            const label = text.slice(b.end).match(/^\{([^}]*)\}/)?.[1] ?? null;
            if (/\[healing\]/.test(b.body)) continue;
            damage.push({ formula: b.body, label, level: at });
        }
        for (const m of text.matchAll(/@UUID\[Compendium\.pf2e\.conditionitems\.Item\.(\w+)\]\{([^}]*)\}(\s*(\d+))?/g)) {
            const label = m[2].trim();
            const value = Number(label.match(/(\d+)$/)?.[1] ?? m[4] ?? 1);
            const slug = condSlug(label);
            if (!conditions.some((x) => x.slug === slug && x.value === value)) conditions.push({ id: m[1], slug, value, level: at });
        }
    }
    return { checks, damage, conditions };
}
/** Damage parts of an @Damage body: "A[type],B[persistent,fire]" → [{ formula, type }]. */
export function damageParts(body) {
    const out = [];
    let depth = 0, cur = "";
    for (const ch of body) {
        if ("([{".includes(ch)) depth++;
        if (")]}".includes(ch)) depth--;
        if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out.map((p) => {
        const m = p.match(/^(.*)\[([^\[\]]*)\]$/);
        return m ? { formula: m[1], type: m[2] } : { formula: p, type: "untyped" };
    });
}

/* (12-19, Astra review: "the parser collects references without modeling application, prevention, removal or duration")
 * Each condition link in the reached lines, sorted into what the card does with it:
 *   kind "apply" with the degrees it applies on ([0..3]: critical failure … critical success; "hit"/"crit" for Strikes),
 *   or kind "mention" (removed, prevented, a requirement or an immunity: shown as a link, never applied),
 *   and the duration the text gives it (a TIMER_CHOICES key, or null). */
const DEGREE_WORDS = [
    // (round 33) a degree label ("Critical success: … Success: … Failure: … Critical failure: …") is that degree only
    [/\bCritical failure:/, [0]], [/(?:^|[^\w])Failure:/, [1]],
    [/\bcritical failure\b/i, [0]], [/\bcritical success\b/i, [3]], [/\bcritically fails\b/i, [0]], [/\bcritically succeeds\b/i, [3]],
    [/\bfailure\b|\bfails\b/i, [1, 0]], [/\bsuccess\b|\bsucceeds\b/i, [2]],
    [/\bcritical hit\b|\bcritically hits\b/i, ["crit"]], [/\bon a hit\b|\bhits\b/i, ["hit", "crit"]],
];
const MENTION = /\b(maximum|ends?|end the|removes?|remove|loses?|reduces?|reduced|immune|immunity|can't|cannot|isn't|aren't|without|instead of|unless|already|no longer|suppress(?:es)?|counteracts?|requirements?|while you're|while it's|if it's|if you're|is not|doesn't)\b[^.]{0,40}$/i;
const DURATIONS = [
    [/until the start of your next turn|for 1 round|until the start of the stand's next turn/i, "start-user"],
    [/until the end of your next turn/i, "end-user"],
    // (12-19, Astra round 11) "until the end of your turn" (Brute Force's off-guard): the turn going on now
    [/until the end of (?:your|this) turn/i, "end-turn"],
    [/until the end of (?:its|their) (?:next )?turn/i, "end-own"],
    [/for 1 minute|for a minute/i, "minute"],
    // (round 33) two rounds: the start-user timer that skips one start
    [/for 2 rounds/i, "rounds2"],
];
export function conditionOutcomes(html, level = 20) {
    const parsed = parseAbility(html, level);
    // (round 31) only the text the actor has reached: a later line's condition is neither applied nor mentioned
    const lines = reachedLines(html, level);
    const src = lines.map((l) => l.text).join("\n");
    // (round 34) the level of the line each position is in: a later level's line is an upgrade of what came before
    const starts = []; { let at = 0; for (const l of lines) { starts.push([at, l.level ?? 0]); at += l.text.length + 1; } }
    const single = !/<li><strong>\d+:<\/strong>/.test(String(html ?? ""));
    const levelAt = (pos) => { let lv = 0; for (const [at, l] of starts) if (at <= pos) lv = l; return lv; };
    const out = [];
    const asFailure = /Critical failure:\s*(?:<[^>]+>\s*)*(?:as|the same as) (?:a |on a )?failure\b/i.test(src);
    for (const m of src.matchAll(/@UUID\[Compendium\.pf2e\.conditionitems\.Item\.(\w+)\]\{([^}]*)\}/g)) {
        const label = m[2].trim();
        const value = Number(label.match(/(\d+)$/)?.[1] ?? 1);
        const slug = condSlug(label);
        if (!parsed.conditions.some((c) => c.slug === slug)) continue;  // a line not reached yet
        const before = src.slice(0, m.index).replace(/<[^>]+>/g, " ");
        const sentStart = Math.max(before.lastIndexOf(". "), before.lastIndexOf(": "), before.lastIndexOf("; "), 0);
        const lead = before.slice(Math.max(before.lastIndexOf(". "), 0));  // the whole sentence so far: "On a failure, … and"
        const clause = before.slice(sentStart);
        const after = src.slice(m.index + m[0].length).replace(/<[^>]+>/g, " ");
        const rest = after.slice(0, Math.max(0, after.search(/\.(\s|$)/)) || 120);
        // (12-19, Astra P4) "the target is off-guard against it": a condition of this Strike only, a prerequisite, never applied after
        // (round 34) a negation covers its own verb only: "can't speak and is slowed 1" applies slowed
        // (round 35) inside "(frightened 2 on a critical failure)": that condition is the critical failure's, and the parenthesis is its own
        // phrase (a "can't speak" before it doesn't make it a mention)
        const open = before.lastIndexOf("("), paren = open > before.lastIndexOf(")") ? before.slice(open) + rest.slice(0, Math.max(0, rest.indexOf(")"))) : null;
        const critParen = !!paren && /\bon a critical failure\b/i.test(paren);
        const neg = (critParen ? paren : clause).match(MENTION)?.[0];
        const kind = (neg && !/\band (?:is|it's|it is|are|becomes?|gets?|falls?)\b/i.test(neg)) || /^\s*against (?:it|this|that)\b/i.test(after) ? "mention" : "apply";
        const line = levelAt(m.index);
        let deg = critParen ? [0] : DEGREE_WORDS.find(([re]) => re.test(lead))?.[1] ?? null;
        // (round 33) "Critical failure: as a failure, but …": the failure label's conditions also apply on a critical failure
        if (deg?.length === 1 && deg[0] === 1 && asFailure) deg = [1, 0];
        // (round 33) the nearest printed duration after the condition, not the first pattern in the list ("paralyzed for 2 rounds and
        // immobilized for 1 minute"; "dazzled for 1 minute; on a critical failure it's blinded for 1 round")
        // (round 35) the parenthetical critical value lasts as long as the value it replaces
        const near = (txt) => DURATIONS.map(([re, k]) => [txt.search(re), k]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;
        // (a duration printed inside the parenthesis is its own: "(clumsy 2 for 1 minute on a critical failure)")
        const inParen = critParen ? rest.slice(0, Math.max(0, rest.indexOf(")"))) : "";
        const timer = critParen ? (near(inParen) ?? (/\bwhole minute\b/i.test(inParen) ? "minute" : null) ?? out.find((o) => o.slug === slug && o.kind === "apply")?.timer ?? null) : near(rest);
        // (round 34) a later level line that gives the same condition another duration replaces it on the degrees it names, even when an
        // earlier row is narrower ("9th: a creature that fails … is restrained for 1 round" after "critical failure: restrained for 2 rounds"):
        // a degree the earlier text gave its own row (that degree alone) keeps it
        const same = out.filter((o) => o.slug === slug && o.value === value && o.kind === kind);
        // only on one action's own card: an ability's card lists several actions, and a later line there may be another action's
        if (single && deg?.length && timer && same.length && same.every((o) => o.line < line) && same.some((o) => o.timer && o.timer !== timer)) {
            // a generic "fails" ([1, 0]) leaves an explicit critical-failure row alone
            const take = deg.filter((d) => !(d === 0 && deg.length > 1 && same.some((o) => o.degrees.length === 1 && o.degrees[0] === 0)));
            if (take.length) {
                const into = same.find((o) => o.timer === timer);
                for (const o of same) { if (o === into) continue; const left = o.degrees.filter((d) => !take.includes(d)); if (left.length < o.degrees.length) { o.degrees = left; o.emptied = !left.length; } }
                if (into) { for (const d of take) if (!into.degrees.includes(d)) into.degrees.push(d); }
                else out.push({ id: m[1], slug, value, kind, degrees: take, timer, instead: false, line });
            }
            continue;
        }
        const prev = out.find((o) => o.slug === slug && o.value === value && o.kind === kind);
        // (round 32) the same condition with a different printed duration on a narrower degree is its own row ("On a failure, off-guard
        // for 1 round. On a critical failure, … off-guard for 1 minute"): those degrees leave the earlier row. The same degrees again
        // merge as before.
        const own = (prev && prev.timer && timer && prev.timer !== timer && deg?.length && prev.degrees.length
            && (deg.every((d) => prev.degrees.includes(d)) ? prev.degrees.length > deg.length : !deg.some((d) => prev.degrees.includes(d))))
            // (round 35) a parenthetical critical failure with its own duration is its own row ("blinded for the whole minute on a critical failure")
            || (critParen && prev && timer && prev.timer !== timer);
        const instead = !!deg && deg.length === 1 && deg[0] === "crit" && /\binstead\b/i.test(lead);
        if (own) { prev.degrees = prev.degrees.filter((d) => !deg.includes(d)); out.push({ id: m[1], slug, value, kind, degrees: [...deg], timer, instead: false, line }); continue; }
        if (prev) { for (const d of deg ?? []) if (!prev.degrees.includes(d)) prev.degrees.push(d); prev.timer ??= timer; prev.instead ||= instead; continue; }
        out.push({ id: m[1], slug, value, kind, degrees: deg ? [...deg] : [], timer, instead, line });
    }
    // (round 34) "the unconsciousness from Tear Out the Soul lasts 1 minute" (Longer Unconsciousness): that condition's duration changes
    const plain = src.replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/<[^>]+>/g, " ");
    for (const lm of plain.matchAll(/\bthe (\w+) from [^.]*?\blasts? (for )?(1 minute|2 rounds|1 round)\b/gi)) {
        const noun = lm[1].toLowerCase().replace(/ness$/, "");
        const t = DURATIONS.find(([re]) => re.test(`for ${lm[3]}`))?.[1];
        for (const o of out) if (o.kind === "apply" && o.slug === noun && t) o.timer = t;
    }
    // (12-19, Astra P4) "On a critical hit, it's instead …" / "On a critical failure, instead …": the ordinary result's conditions
    // don't also apply on that degree
    for (const top of ["crit"]) {
        if (!out.some((o) => o.instead && o.degrees.length === 1 && o.degrees[0] === top)) continue;
        for (const o of out) if (!o.instead && o.degrees.length > 1 && o.degrees.includes(top)) o.degrees = o.degrees.filter((d) => d !== top);
    }
    for (const o of out) delete o.instead;
    // (round 34) restrained is the stronger hold: on a degree that restrains, grabbed isn't also applied
    for (const g of out.filter((o) => o.slug === "grabbed" && o.kind === "apply")) {
        const held = new Set(out.filter((o) => o.slug === "restrained" && o.kind === "apply").flatMap((o) => o.degrees));
        if (g.degrees.length && held.size) { const left = g.degrees.filter((d) => !held.has(d)); if (left.length < g.degrees.length) { g.degrees = left; g.emptied = !left.length; } }
    }
    for (let i = out.length - 1; i >= 0; i--) { if (out[i].emptied) out.splice(i, 1); else { delete out[i].emptied; delete out[i].line; } }
    // a "critical failure" entry is the worse result: a condition listed only for failure also applies on a critical failure,
    // unless the critical failure lists the same condition at another value (frightened 1 / frightened 2)
    for (const o of out) if (o.degrees.includes(1) && out.some((x) => x !== o && x.slug === o.slug && x.degrees.includes(0) && !x.degrees.includes(1))) o.degrees = o.degrees.filter((d) => d !== 0);
    return out;
}

/** (12-19) Colony Overwhelm's burst: 10 ft, 15 ft from 13th (Swarm Tide). */
/** (12-19, Astra P4) Disassemble's Cube a Part: one part, chosen per use. Fortitude failure gives value 1, critical failure value 2;
 * legs also fall prone (the Speed penalty, –10 or –20 feet, is noted for the GM). */
export const CUBE_PARTS = {
    legs: { slug: "prone", id: "j91X7x0XSomq8d60", valued: false, speed: true, label: "Legs", detail: "Legs: it falls prone and takes a –10-foot status penalty to its Speeds (–20 feet on a critical failure)." },
    hands: { slug: "clumsy", id: "i3OJZU2nk64Df3xm", valued: true, label: "Hands", detail: "Hands: clumsy 1 (clumsy 2 on a critical failure)." },
    head: { slug: "stupefied", id: "e1XGnhKNSQIm5IXg", valued: true, label: "Head", detail: "Head: stupefied 1 (stupefied 2 on a critical failure)." },
    // (12-19, Astra round 2 P4) Cube the Arms (9th): enfeebled 1, or enfeebled 2 and slowed 1 for 1 round on a critical failure
    arms: { slug: "enfeebled", id: "MIRkyAjyBeXivMa7", valued: true, level: 9, label: "Arms", detail: "Arms: enfeebled 1 (enfeebled 2 and slowed 1 for 1 round on a critical failure)." },
};
/** (12-19, Astra round 3) what the resolver prints for the chosen part: its own effect, then pushing it back. Speed text only for legs. */
export function cubeSentences(part) {
    const p = CUBE_PARTS[part];
    if (!p) return [];
    return [p.detail,
        "On a failure, the part stays cubed until the creature, adjacent to the cube, uses an Interact action to push it back in (1 minute at most).",
        `On a critical failure, it takes two Interact actions, each lowering the ${p.speed ? "Speed penalty by 10 feet" : "value by 1"}.`];
}
/** (12-19, Astra round 3 P4) two different parts from 17th (Throat included); one below */
export const surgePartsOk = (parts, level) => parts.length === surgePartCount(level) && new Set(parts).size === parts.length && parts.every((k) => k in SURGE_PARTS);
/** The parts Cube a Part offers at this level. */
export const cubeParts = (level) => Object.keys(CUBE_PARTS).filter((k) => (CUBE_PARTS[k].level ?? 1) <= level);
export function cubeOutcomes(part) {
    const p = CUBE_PARTS[part];
    if (!p) return [];
    const out = p.valued
        ? [{ id: p.id, slug: p.slug, value: 1, kind: "apply", degrees: [1], timer: "minute" }, { id: p.id, slug: p.slug, value: 2, kind: "apply", degrees: [0], timer: "minute" }]
        : [{ id: p.id, slug: p.slug, value: 1, kind: "apply", degrees: [1, 0], timer: null }];
    if (part === "arms") out.push({ id: "xYTAsEpcJE1Ccni3", slug: "slowed", value: 1, kind: "apply", degrees: [0], timer: "start-user" });
    return out;
}
/** (12-19, Astra round 2 P4) Disassemble's Surge (5th): on a hit, Fortitude; on a failure or critical failure the creature loses a whole
 *  part until it's pushed back (1 minute at most). Two parts from 17th. The throat has no PF2e condition (no auditory or linguistic
 *  actions, those spells lost) and is applied by hand; removing it makes the surge cost 2 actions before 9th. */
export const SURGE_PARTS = {
    eyes: { slug: "blinded", id: "XgEqL1kFApUbl5Z2", label: "Eyes (blinded)" },
    ears: { slug: "deafened", id: "9PR9y0bi4JPKnHPR", label: "Ears (deafened)" },
    throat: { slug: null, label: "Throat (no auditory or linguistic actions; its spells with those traits are lost)" },
};
export const surgePartCount = (level) => (level >= 17 ? 2 : 1);
export function surgeOutcomes(parts) {
    return [...new Set(parts)].map((k) => SURGE_PARTS[k]).filter((p) => p?.slug).map((p) => ({ id: p.id, slug: p.slug, value: 1, kind: "apply", degrees: [1, 0], timer: "minute" }));
}
export function surgeNotes(parts, level) {
    const notes = [];
    if (parts.includes("throat")) notes.push(`Throat: it can't use auditory or linguistic actions, and its spells with those traits are lost, until pushed back (apply by hand).${level < 9 ? " Removing the throat makes this surge cost 2 actions before 9th level." : ""}`);
    notes.push("Pushing a part back: one Interact on a failure, two on a critical failure; 1 minute at most.");
    return notes;
}

/** (12-19, Astra round 2 P4) damage multiplier for a Strike result chosen in the resolver */
export const strikeMult = (result) => (result === "crit" ? 2 : result === "miss" ? 0 : 1);

/** The resolver's per-target outcome: by save degree, or for a Strike-like card (no save) by that target's chosen result, with its damage
 *  multiplier (critical hit doubles, once); with neither, the failure list. byDegree: { degree|"hit"|"crit": [[slug, value, timer]] } */
export function genericOutcome({ save, strike, results, byDegree }, degree, targetId) {
    const key = save ? degree : strike ? (results?.[targetId] ?? "hit") : 1;
    const c = byDegree?.[key] ?? [];
    // (round 33) "rounds2": for 2 rounds, a start-user timer that skips one start
    const o = c.length ? { conditions: c.map(([s, v]) => [s, v]), timers: c.filter(([, , t]) => t).map(([s, , t]) => (t === "rounds2" ? [s, "start-user", { skip: 1 }] : [s, t])) } : {};
    if (!save && strike) o.mult = strikeMult(key);
    return o;
}

export const overwhelmRadius = (level) => (level >= 13 ? 15 : 10);

/** (12-19) PF2e's labelled strike formula ("{2d6 + 3 bludgeoning, 1d6 fire}", "2d6 + 3 bludgeoning") as a DamageRoll formula
 *  ("{(2d6+3)[bludgeoning],(1d6)[fire]}"); persistent parts keep their tag. Returns null when a part has no damage type. */
export function strikeFormula(label) {
    const body = String(label ?? "").trim().replace(/^\{|\}$/g, "");
    if (!body) return null;
    const parts = [];
    for (const raw of body.split(/,\s*/)) {
        const m = raw.trim().match(/^(.+?)\s+(persistent\s+)?([a-z-]+)$/i);
        if (!m || !/\d/.test(m[1])) return null;
        const dice = m[1].replace(/\s+/g, "");
        parts.push(`(${dice})[${m[2] ? `persistent,${m[3]}` : m[3]}]`);
    }
    return parts.length === 1 ? parts[0] : `{${parts.join(",")}}`;
}

/** (12-19, Astra/crew review: the child roll stopped at 2d6) Restore's Mend Wound dice: 1d6, 2d6 at 9th, 4d6 at 13th, 5d6 at 17th. */
export const mendDice = (level) => (level >= 17 ? 5 : level >= 13 ? 4 : level >= 9 ? 2 : 1);
/** Restore's ranged Surge: 1d4, +1d4 at 2nd and every 4 levels after (6d4 at 18th). */
export const restoreSurgeDice = (level) => 1 + [2, 6, 10, 14, 18].filter((l) => level >= l).length;
/** Close Repair: the current Mend Wound roll plus 1d4. */
export const closeRepairFormula = (level) => `{(${mendDice(level)}d6)[healing],(1d4)[healing]}`;
/** Extra outcomes Reassemble gets from Restore's passives (Reassemble Leaves Off-Guard at 5th, Crate trap at 9th). */
export function reassembleExtras(level) {
    const out = [];
    if (level >= 5) out.push({ slug: "off-guard", value: 1, kind: "apply", degrees: [1, 0], timer: "start-user", from: "Reassemble Leaves Off-Guard" });
    if (level >= 9) out.push({ slug: "clumsy", value: 1, kind: "apply", degrees: [1, 0], timer: "start-user", from: "Crate trap" });
    return out;
}
const COND_ID = { "off-guard": "AJh5ex99aV6VTggg", clumsy: "i3OJZU2nk64Df3xm" };
/** Add extra outcomes to parsed ones: a condition already applied gets the extra degrees (never a second copy); a new one is added. */
export function mergeOutcomes(outs, extras) {
    const out = outs.map((o) => ({ ...o, degrees: [...o.degrees] }));
    for (const e of extras) {
        const same = out.find((o) => o.kind === "apply" && o.slug === e.slug);
        if (same) { for (const d of e.degrees) if (!same.degrees.includes(d)) same.degrees.push(d); same.value = Math.max(same.value ?? 1, e.value); same.timer ??= e.timer; }
        else out.push({ id: COND_ID[e.slug], ...e, degrees: [...e.degrees] });
    }
    return out;
}

/** (12-19, Astra P5) What the next Strike's multiple attack penalty is after an attack counted as the n-th this turn. */
export function mapGuide(n) {
    if (!Number.isFinite(n)) return "Your next Strike this turn (yours or your stand's) uses the next multiple attack penalty tier.";
    return n >= 2 ? "Your next Strike this turn (yours or your stand's) uses the third tier: –10 (–8 agile)." : "Your next Strike this turn (yours or your stand's) uses the second tier: –5 (–4 agile).";
}

/** (12-19, Astra screenshot 04) The text's own "On a failure, …" sentences, shown in the resolver so effects that aren't conditions
 * (a Speed penalty, a follow-on penalty) stay in view for the GM. Plain text; nothing here is applied. */
export function degreeSentences(html) {
    const text = String(html ?? "").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    return [...text.matchAll(/(?<=^|[.;]\s)(On a (?:critical )?(?:failure|success|hit|miss)[^.]*\.)/gi)].map((m) => m[1].trim());
}


/** (12-19, Astra round 3 P4) the first Surge part that isn't this one (keeps the two 17th-level pickers apart) */
export const otherPart = (part) => Object.keys(SURGE_PARTS).find((k) => k !== part);


/** 1 → "1st", 2 → "2nd", 3 → "3rd", 11 → "11th" (the resolver's "(1st-level line)") */
export const ordinal = (n) => { const t = n % 100; return `${n}${t >= 11 && t <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] ?? "th"}`; };

/* (12-19, Astra round 5) "Your first <Ability> each combat … has the incapacitation trait" (Pull Across): one first-use decision for
 * the save, the condition and the price, shared by every card that resolves the ability (the parent feature, the action, the stand's
 * mirror), kept on the user per combat and marked only when a resolution completes. */
const plain = (html) => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** "pull-across" from "Your first Pull Across each combat … incapacitation trait"; null for anything else */
export function firstUseKey(html) {
    const m = plain(html).match(/\b[Yy]our first ([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*) each combat\b[^.]*\bincapacitation trait\b/);
    return m ? m[1].toLowerCase().replace(/[^a-z0-9]+/g, "-") : null;
}
/** record: the user's { combat, messageId } for this ability. Outside a combat there is no first use (no free use, no incapacitation).
 *  available: this combat's first use hasn't been resolved; free: this card is (or became) the free use */
export function firstUseState(record, combatId, messageId = null) {
    if (!combatId) return { available: false, free: false };
    const available = record?.combat !== combatId;
    return { available, free: available || (!!messageId && record?.messageId === messageId) };
}
/** Conditions written in the first-use sentence ("… it's stunned 1 instead (a critical failure works as written)") apply only on that
 *  use's ordinary failure; on any other use they don't apply at all. Marks those outcomes { firstUse: true }. */
export function markFirstUse(outs, html) {
    const src = String(html ?? "");
    const at = src.search(/\beach combat\b[^<]*\bincapacitation trait\b/);
    if (at < 0) return outs;
    const start = Math.max(src.lastIndexOf(". ", at), src.lastIndexOf("<p>", at), 0);
    const endP = src.indexOf("</p>", at);
    const sentence = src.slice(start, endP < 0 ? undefined : endP);
    return outs.map((o) => (o.kind === "apply" && sentence.includes(o.id) ? { ...o, firstUse: true, degrees: [1] } : o));
}
/** the degrees an outcome applies on, for the chosen save: a first-use condition only with the first-use save, on a failure */
export const degreesFor = (o, firstChosen) => (o.firstUse ? (firstChosen ? [1] : []) : o.degrees);
/** What each degree does, for the chosen use (Stand content, Dimension Step 5th and 9th) */
const FIRST_USE_RULES = {
    "pull-across": (lv, first) => [
        first ? "First use this combat (incapacitation, no Stand Point): on a failure, it's only half-pulled: stunned 1, not pulled across." : "On a failure, it's pulled into the parallel world and stays there until the end of your next turn.",
        lv >= 9 ? "On a critical failure, it's pulled across and lost in the parallel world for 1 minute." : "On a critical failure, it's pulled into the parallel world and stays there until the end of your next turn.",
        "Being pulled across is applied by hand.",
    ],
};
export const firstUseRules = (key, lv, first) => FIRST_USE_RULES[key]?.(lv, first) ?? null;

/** (12-19, Astra round 12) whether a card's damage is area damage: it names a burst, cone, emanation or line. */
export const isAreaText = (html) => /\b\d+-(?:foot|ft\.?) (?:burst|cone|emanation|line)\b|\b(?:burst|cone|emanation|line) (?:of|within)\b/i.test(String(html ?? "").replace(/<[^>]+>/g, " "));
