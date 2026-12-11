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

/** Bomb Touch: 2d6, +1d6 per 3 levels after 1st, 1d6 fewer from 10th; bursts 5 ft, 10 ft from 9th, 15 ft from 17th; 1 bomb, 2 from 9th. */
export function bomb(lv) {
    return { dice: 2 + Math.floor((lv - 1) / 3) - (lv >= 10 ? 1 : 0), burst: lv >= 17 ? 15 : lv >= 9 ? 10 : 5, max: lv >= 9 ? 2 : 1 };
}

/** Meteor Call's table: dice for a size ("5", "10", "20") under open sky or not. Below 5th only the 5-ft square. */
const METEOR = [
    [1, { 5: [2, 3] }],
    [3, { 5: [2, 4] }],
    [5, { 5: [16, 24], 10: [8, 12], 20: [6, 8] }],
    [7, { 5: [16, 28], 10: [8, 14], 20: [6, 9] }],
    [9, { 5: [22, 32], 10: [12, 16], 20: [8, 11] }],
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
const METEOR_SURGE_SKY = [12, 16, 18, 20, 22, 26, 27, 31]; // at 5th, 7th … 19th
/** Meteor Call's surge: 10d6 at 5th, +2d6 per 2 levels, in a 10-ft burst (more dice and 15 ft under open sky); 13th: 15 ft (20 ft open sky). */
export function meteorSurge(lv, openSky = false) {
    return { dice: openSky ? METEOR_SURGE_SKY[Math.min(7, surgeStep(lv))] : 10 + 2 * surgeStep(lv), burst: (lv >= 13 ? 15 : 10) + (openSky ? 5 : 0) };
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

/** Lucky Break: the most luck or bad luck a creature can hold (2, 3 from 9th, 4 from 17th). */
export const luckCap = (lv) => (lv >= 17 ? 4 : lv >= 9 ? 3 : 2);

/** Duplicate: creature stickers you can keep (2, 3 from 9th, 4 from 17th) and the reunion's dice (1d6, 2d6 at 9th, 3d6 at 17th). */
export const stickerCap = (lv) => (lv >= 17 ? 4 : lv >= 9 ? 3 : 2);
export const reunionDice = (lv) => (lv >= 17 ? 3 : lv >= 9 ? 2 : 1);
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
    "time-skip": () => 1,
    "erased-moment": () => 1,
    "redirect-misfortune": () => 4,
    "accelerate-quicken": () => 1,
    "rage-field-surge": (lv) => (lv >= 17 ? 1 : 0),
};

/* ---------- zones ---------- */

/**
 * The zones the module tracks. shape: "emanation" (follows the stand's token) or "burst" (a fixed point).
 * when: "start" or "end" of a creature's turn. who: "enemies", "non-allies" (allies only on a critical failure) or "all".
 */
export function zoneSpec(slug, lv) {
    switch (slug) {
        case "aging": return { label: "Aging (gas aura)", shape: "emanation", radius: lv >= 9 ? 30 : 20, when: "start", who: "non-allies", save: "fortitude", rounds: 10, sustain: true };
        case "mold": return { label: "Mold", shape: "emanation", radius: 30, when: "start", who: "enemies", save: "reflex", rounds: 10, saveMod: lv >= 9 ? -1 : 0 };
        case "rage-field": return { label: "Rage Field", shape: "burst", radius: lv >= 5 ? 30 : 20, when: "start", who: "enemies", save: "will", rounds: 10 };
        case "liquid-ground": return { label: "Liquid Ground", shape: "burst", radius: 10, when: "start", who: "enemies", save: "reflex", rounds: 10 };
        case "virus": return { label: "Lingering virus", shape: "burst", radius: lv >= 17 ? 30 : lv >= 9 ? 25 : 20, when: "move", who: "all", save: "fortitude", rounds: 10 };
        case "false-sun": return { label: "False Sun", shape: "emanation", radius: 20, when: "end", who: "enemies", save: "fortitude", rounds: 10, sustain: true };
        case "fog-puppets": return { label: "Fog Puppets", shape: "burst", radius: lv >= 9 ? 30 : 20, when: "aura", who: "wounded", rounds: 10 };
        default: return null;
    }
}

/** What a zone does to one creature on each degree of success (0 critical failure … 3 critical success). */
export function zoneOutcome(slug, lv, degree, { ally = false, ironClad = false } = {}) {
    const out = { conditions: [], increase: [], damage: null, notes: [], untilEnd: [] };
    if (ally && degree > 0 && ["aging"].includes(slug)) return out; // allies only on a critical failure
    switch (slug) {
        case "aging":
            if (degree <= 1) {
                out.conditions.push(["fatigued", 1], ["enfeebled", 1]);
                out.notes.push("fatigued and enfeebled 1 until the end of its turn");
                out.untilEnd.push("fatigued", "enfeebled");
                out.increase.push(["drained", degree === 0 ? 2 : 1, 3]);
                if (degree === 0 && lv >= 17) out.conditions.push(["slowed", 1]);
            }
            break;
        case "mold":
            if (degree <= 1) {
                out.damage = { dice: dice.D(lv), die: 6, type: "poison", persistent: true };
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
            const s = { ...base, name: "Wish Golem", traits: ["minion", "construct", "earth"], max: lv >= 9 ? 2 : 1, size: lv >= 9 ? "med" : "sm" };
            if (lv >= 9 && stand) { s.attack = stand.attack; s.damage = stand.damageMinus4; s.damageType = stand.damageType ?? s.damageType; }
            return s;
        }
        case "invisible-dead":
            return { ...base, name: "Invisible Zombie", traits: ["minion", "undead", "zombie", "mindless"], size: "med", speed: 20, max: lv >= 13 ? 5 : lv >= 9 ? 4 : lv >= 5 ? 3 : 2, attack: moderate("attack", level), damage: damageFor(moderate("damage", level), level), invisible: true };
        case "storybook": {
            const s = { ...base, name: "Story Character", traits: ["minion"], max: lv >= 13 ? 3 : lv >= 5 ? 2 : 1, resistPhysical: lv >= 13 ? Math.floor(lv / 2) : 0 };
            // below 5th: low attack, 2d6 damage; from 5th your stand's Strike with two damage dice (three from 13th)
            s.damage = `2d6${lv === 4 ? "+3" : lv === 3 ? "+1" : ""}`;
            if (lv >= 5 && stand) { s.attack = stand.attack; s.damage = `${lv >= 13 ? 3 : 2}d${String(stand.damage ?? "").match(/d(\d+)/)?.[1] ?? 6}${stand.flat ? `+${stand.flat}` : ""}`; s.damageType = stand.damageType ?? s.damageType; }
            return s;
        }
        case "life-giving": {
            const s = { ...base, name: "Living Object", traits: ["minion", "animal"], size: lv >= 13 ? "med" : "tiny", max: lv >= 9 ? 2 : 1, strike: "Bite", damageType: "piercing" };
            if (lv >= 17 && stand) { s.attack = stand.attack; s.damage = stand.damage; s.damageType = stand.damageType ?? s.damageType; }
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

/** Bomb Touch's seeking bomb (13th surge): 14d6, 16d6 at 15th, 18d6 at 17th, 20d6 at 19th. */
export const seekingBombDice = (lv) => (lv >= 19 ? 20 : lv >= 17 ? 18 : lv >= 15 ? 16 : 14);
/** Puppet Marks' Wrench: 2d6, 3d6 at 5th, 5d6 at 9th, 7d6 at 13th, 9d6 at 17th. */
export const wrenchDice = (lv) => Math.max(2, 2 * dice.D(lv) - 1);

/** Shared Fate: "take only half" uses per day (twice from 9th, four times from 17th). */
export const sharedFateHalves = (lv) => (lv >= 17 ? 4 : lv >= 9 ? 2 : 0);

/** Meteor aura: allies' resistance against each of your meteors. */
export const meteorAura = (lv) => Math.floor(1.5 * lv);

/** Ice Armor's freeze the air (5th surge): half S cold, basic Fortitude; slowed 1 on a critical failure (1 round; 1 minute from 13th). */
export const freezeAir = (lv) => (lv >= 5 ? { dice: dice.halfS(lv), radius: 10, slowedFor: lv >= 13 ? "minute" : "round" } : null);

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
export function parseAbility(html, level) {
    html = String(html ?? "");
    const items = [...html.matchAll(/<li><strong>(\d+):<\/strong>([\s\S]*?)<\/li>/g)];
    const lines = items.length ? items.filter((m) => Number(m[1]) <= level).map((m) => ({ level: Number(m[1]), text: m[2] })) : [{ level: 0, text: html }];
    const checks = [], damage = [], conditions = [];
    for (const { level: at, text } of lines) {
        for (let i = text.indexOf("@Check["); i >= 0; i = text.indexOf("@Check[", i + 1)) {
            const b = bracketed(text, i + 6);
            if (!b) continue;
            const [save, ...opts] = b.body.split("|");
            if (!["fortitude", "reflex", "will"].includes(save)) continue;
            const c = { save, basic: opts.includes("basic"), level: at };
            if (!checks.some((x) => x.save === c.save && x.basic === c.basic)) checks.push(c);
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
            const slug = label.replace(/\s*\d+$/, "").toLowerCase().replace(/\s+/g, "-");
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
