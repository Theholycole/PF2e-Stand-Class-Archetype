// Stand numbers, with no Foundry dependency so tests can run them in Node.
// Eidolon rules from Archives of Nethys: Eidolons (Rules ID 3682), Attribute Modifiers and Defenses (Rules ID 3684),
// Summoner (Classes ID 77). Grade rules from the Stand User class feature (content/features.mjs) and the book.

export const STATS = ["power", "speed", "range", "durability", "precision", "potential"];
export const STAT_LABELS = { power: "Power", speed: "Speed", range: "Range", durability: "Durability", precision: "Precision", potential: "Potential" };
export const GRADES = ["A", "B", "C", "D", "E"];
export const SPREAD = ["A", "B", "C", "C", "D", "E"];
export const ATTRS = ["str", "dex", "con", "int", "wis", "cha"];

/** The 7 stand types and the 2 variant types: base attributes besides Str/Dex, skills, senses, sizes, suggested attacks and grade limits. */
export const TYPES = {
    "close-range-power-stand": {
        label: "Close-range power", attrs: { con: 2, int: -1, wis: 1, cha: 1 }, skills: ["athletics", "intimidation"], senses: ["low-light-vision"],
        sizes: ["med", "sm"], attacks: [["Fist", "bludgeoning"], ["Kick", "bludgeoning"]],
        rule: "Power or Speed must take the A. Range can't be A or B. (Beyond 10 ft of you, Power counts one step lower.)",
        check: (g) => (g.power === "A" || g.speed === "A") && !["A", "B"].includes(g.range),
    },
    "long-range-stand": {
        label: "Long-range", attrs: { con: 0, int: 1, wis: 2, cha: 0 }, skills: ["stealth", "survival"], senses: ["darkvision"],
        sizes: ["med", "sm"], attacks: [["Tendril", "bludgeoning"], ["Whip", "slashing"]],
        // (2026-11-27: two As — Range and Precision, "commanded with good precision" (jojowiki Stand Types, Long-Range Stands).)
        // (2026-12-07 book: spread A, A, C, C, C, E; Durability rises to B at 17th)
        spread: ["A", "A", "C", "C", "C", "E"],
        rule: "Range and Precision are both A. Power can't be above C.",
        check: (g) => g.range === "A" && g.precision === "A" && ["C", "D", "E"].includes(g.power),
    },
    "automatic-stand": {
        label: "Automatic", attrs: { con: 3, int: -2, wis: 1, cha: 1 }, skills: ["athletics", "stealth"], senses: [],
        sizes: ["sm", "tiny"], attacks: [["Ram", "bludgeoning"], ["Bite", "piercing"]],
        // (2026-12-07 book: Durability B, Precision E (D from 13th); no Single-Minded)
        rule: "Durability must be B. Precision must be E (it rises to D at 13th).",
        check: (g) => g.durability === "B" && g.precision === "E",
    },
    "colony-stand": {
        label: "Colony", attrs: { con: 1, int: 0, wis: 1, cha: 1 }, skills: ["acrobatics", "thievery"], senses: ["low-light-vision"],
        sizes: ["med"], attacks: [["Many Hands", "bludgeoning"], ["Tiny Weapons", "piercing"]],
        // (2026-12-07 book: Speed takes the A; Power D or lower, C from 11th)
        rule: "Speed must take the A. Power can't be above D (C from 11th level).",
        // (12-19, Astra review: Manifest Will p. 6 allows Power C from 11th; the check had no level)
        check: (g, level = 1) => g.speed === "A" && (level >= 11 ? ["C", "D", "E"] : ["D", "E"]).includes(g.power),
    },
    "bound-stand": {
        label: "Bound", attrs: { con: 2, int: 0, wis: 1, cha: 0 }, skills: ["crafting", "thievery"], senses: ["low-light-vision"],
        sizes: ["tiny", "sm", "med", "lg"], attacks: [["Blade", "slashing"], ["Hilt", "bludgeoning"]],
        rule: "Durability must be A or B. Speed can't be A.",
        check: (g) => ["A", "B"].includes(g.durability) && g.speed !== "A",
    },
    "integrated-stand": {
        label: "Integrated", attrs: { con: 2, int: 0, wis: 0, cha: 1 }, skills: ["acrobatics", "athletics"], senses: [],
        sizes: ["user"], attacks: [["Fist", "bludgeoning"], ["Body Weapon", "piercing"]],
        rule: "Range must be E. Durability can't be E.",
        check: (g) => g.range === "E" && g.durability !== "E",
    },
    "evolving-stand": {
        label: "Evolving", attrs: { con: 1, int: 1, wis: 1, cha: 0 }, skills: ["occultism"], senses: ["low-light-vision"],
        sizes: ["med", "sm"], attacks: [["Fist", "bludgeoning"], ["Tail", "bludgeoning"]],
        // (2026-12-07 book: a fixed start; each Act can use its own spread with the same letters)
        fixed: { precision: "B", power: "D", durability: "D", speed: "C", range: "E", potential: "A" },
        spread: ["A", "B", "C", "D", "D", "E"],
        rule: "Fixed start: Precision B, Power D, Durability D, Speed C, Range E, Potential A (each Act can use its own spread with the same letters).",
        check: () => true,
    },
    // (2026-12-08 Cole: the variant types)
    "suicidal-stand": {
        label: "Suicidal (variant)", attrs: { con: 2, int: -1, wis: 1, cha: 1 }, skills: ["intimidation", "stealth"], senses: ["darkvision"],
        sizes: ["med", "sm"], attacks: [["Claw", "slashing"], ["Grasp", "bludgeoning"]],
        rule: "Durability must be A or B. Potential must be E. (You play the stand: its Strikes and stand DC are yours; Range does nothing.)",
        check: (g) => ["A", "B"].includes(g.durability) && g.potential === "E",
    },
    "useless-stand": {
        label: "Useless (variant)", attrs: { con: 0, int: 1, wis: 1, cha: 2 }, skills: ["diplomacy"], senses: ["low-light-vision"],
        sizes: ["sm", "tiny"], attacks: [["No attack", "bludgeoning"], ["No attack", "bludgeoning"]], noStrikes: true,
        spread: ["A", "B", "C", "C", "E", "E"],
        rule: "Spread A, B, C, C, E, E: Power and Durability are both E, and Precision must be A or B. (The stand can't Strike.)",
        check: (g) => g.power === "E" && g.durability === "E" && ["A", "B"].includes(g.precision),
    },
};

/** The eidolon's primary attack choices (AoN Rules 3682). */
export const PRIMARY = {
    maneuver: { label: "1d8, with disarm, nonlethal, shove or trip", die: 8, traits: [] },
    fatal: { label: "1d6, fatal d10", die: 6, traits: ["fatal-d10"] },
    forceful: { label: "1d6, forceful and sweep", die: 6, traits: ["forceful", "sweep"] },
    deadly: { label: "1d6, deadly d8 and finesse", die: 6, traits: ["deadly-d8", "finesse"] },
};
export const MANEUVERS = ["disarm", "nonlethal", "shove", "trip"];

export const TETHER = { A: "1 mile", B: "500 feet", C: "100 feet", D: "30 feet", E: "10 feet" };
// (round 25) Far Eyes (Long-Range Stand, 7th): "Stand range doubles"
export const TETHER_DOUBLED = { A: "2 miles", B: "1,000 feet", C: "200 feet", D: "60 feet", E: "20 feet" };
const SPEED_INIT = { A: 2, B: 1, C: 0, D: -1, E: -2 };
const SPEED_FEET = { A: 10, B: 5, C: 0, D: 0, E: 0 };
// Precision: A +1, E -1. B and D round toward C (+0), as the simulator does.
const PRECISION = { A: 1, B: 0, C: 0, D: 0, E: -1 };
const GUARD = { A: 2, B: 1 };
// (2026-12-07 book, Stand Grade Rules) Durability: the stand's own AC and its ghostly resistance bonus.
const DUR_AC = { A: 2, B: 1, C: 0, D: -1, E: -2 };
const DUR_RESIST = { A: 2, B: 1 };
// Potential: bonus evolution feats [at 1st, at 11th].
const POTENTIAL = { A: [2, 0], B: [1, 1], C: [1, 0], D: [0, 1], E: [0, 0] };

/** Problems with a grade spread for a stand type (empty when legal). */
export function gradeProblems(type, grades, level = 1) {
    const out = [];
    const given = STATS.map((s) => grades[s]).filter(Boolean);
    if (given.length < STATS.length) out.push("Grade all six stats.");
    const t = TYPES[type];
    const spread = t?.spread ?? SPREAD;
    if (given.length === STATS.length && [...given].sort().join("") !== [...spread].sort().join("")) out.push(t?.spread ? `Use exactly ${spread.join(", ")}.` : "Use exactly one A, one B, two C, one D and one E.");
    if (!t) out.push("Choose a stand type.");
    else if (given.length === STATS.length && !t.check(grades, level)) out.push(`${t.label}: ${t.rule}`);
    return out;
}

const rank = (lv, steps) => steps.reduce((r, [from, value]) => (lv >= from ? value : r), 0);
const PROF = { 1: 2, 2: 4, 3: 6, 4: 8 };

/** Apply one attribute boost: +1, or half a step once the modifier is +4 or more. */
function boost(mods, partial, attr) {
    if (mods[attr] >= 4) {
        if (partial[attr]) { mods[attr] += 1; partial[attr] = false; }
        else partial[attr] = true;
    } else mods[attr] += 1;
}

/** Attribute modifiers at a level: key +4, the other of Str/Dex +2, the type's line, 4 boosts at 5/10/15/20, +1 at 17. */
export function attributes({ type, key, level, boosts = {}, transcend }) {
    const mods = { str: 0, dex: 0, ...TYPES[type].attrs };
    mods[key] = 4;
    mods[key === "str" ? "dex" : "str"] = 2;
    const partial = {};
    for (const at of [5, 10, 15, 17, 20]) {
        if (level < at) continue;
        if (at === 17) {
            if (transcend) mods[transcend] += 1;
            continue;
        }
        const picks = boosts[at]?.length === 4 ? boosts[at] : defaultBoosts(key);
        for (const a of picks) boost(mods, partial, a);
    }
    return mods;
}
export const defaultBoosts = (key) => [key, key === "str" ? "dex" : "str", "con", "wis"];

/** The primary attack's die for a Power grade: A one size up, D and E one size down. */
export function powerDie(base, power) {
    const shift = power === "A" ? 1 : ["D", "E"].includes(power) ? -1 : 0;
    const dice = [4, 6, 8, 10, 12];
    return dice[Math.max(0, Math.min(dice.length - 1, dice.indexOf(base) + shift))];
}

/** (round 24) Stand Apex: the stat that becomes A+ (from 20th, only if it's graded A), else null. */
export const apexStat = (b, lv = b?.level ?? 1, g = b?.grades ?? {}) => (b?.apex && STATS.includes(b.apex) && lv >= 20 && g[b.apex] === "A" ? b.apex : null);
const stepDie = (die, steps) => { const dice = [4, 6, 8, 10, 12]; return dice[Math.min(dice.length - 1, dice.indexOf(die) + steps)] ?? die; };

/** Every number the stand actor needs. */
export function standStats(b) {
    const lv = b.level;
    // (2026-12-07 book) grade changes by level: evolving Act Two (7th) Power A, Act Three (15th) Durability one step and +1 to Strikes;
    // automatic Precision D from 13th; long-range Durability B from 17th.
    const g = { ...b.grades };
    const up = (grade, steps) => GRADES[Math.max(0, GRADES.indexOf(grade) - steps)] ?? grade;
    let actBonus = 0;
    if (b.type === "evolving-stand") {
        if (lv >= 7) g.power = "A";
        if (lv >= 15) { g.durability = up(g.durability, 1); actBonus = 1; }
    }
    if (b.type === "automatic-stand" && lv >= 13 && g.precision === "E") g.precision = "D";
    if (b.type === "long-range-stand" && lv >= 17 && GRADES.indexOf(g.durability) > 1) g.durability = "B";
    const a = attributes(b);
    // (round 24) Stand Apex (20th feat): one stat graded A becomes A+
    const apex = apexStat(b, lv, g);
    // (12-17 book) stand unarmed attacks: expert at 7th (11th for Close-Range Power, Automatic and Colony Stands), master at 15th;
    // eidolon weapon specialization comes with expert
    const lateExpert = ["close-range-power-stand", "automatic-stand", "colony-stand"].includes(b.type);
    const expertAt = lateExpert ? 11 : 7;
    const unarmed = PROF[rank(lv, [[1, 1], [expertAt, 2], [15, 3]])];
    const defense = PROF[rank(lv, [[1, 1], [11, 2], [19, 3]])];
    const prec = apex === "precision" ? 2 : PRECISION[g.precision] ?? 0;
    const spec = lv >= 15 ? 6 : lv >= expertAt ? 2 : 0;
    const cap = b.key === "str" ? 3 : 4;
    const itemAC = b.key === "str" ? 2 : 1;
    const p = PRIMARY[b.primary.form] ?? PRIMARY.maneuver;
    const die = apex === "power" ? stepDie(powerDie(p.die, g.power), 1) : powerDie(p.die, g.power);
    // Power one grade lower (Point-Blank Power beyond 10 feet, Sub-Stand's Price): the primary's die with the next grade down.
    // (12-23, Astra) A+ goes down to A, not two grades to B
    const dieDown = apex === "power" ? powerDie(p.die, g.power) : powerDie(p.die, GRADES[Math.min(GRADES.length - 1, GRADES.indexOf(g.power) + 1)] ?? g.power);
    const strike = (name, die, traits, damageType) => {
        const finesse = traits.includes("finesse");
        const attr = finesse ? Math.max(a.str, a.dex) : a.str;
        const bonus = a.str + spec;
        return { name, bonus: lv + unarmed + attr + prec + actBonus, damage: `1d${die}${bonus ? (bonus > 0 ? "+" : "") + bonus : ""}`, damageType, traits: ["unarmed", ...traits] };
    };
    const primaryTraits = [...p.traits, ...(b.primary.form === "maneuver" ? [b.primary.maneuver ?? "shove"] : [])];
    return {
        level: lv,
        attributes: a,
        // (2026-12-07 core cut C: 1 lower than an eidolon's at every level; Durability A +2 … E −2)
        // (12-17 book: a Close-Range Power Stand's AC is 1 lower still from 5th through 10th level)
        ac: 10 + lv + defense + Math.min(a.dex, cap) + itemAC - 1 + (DUR_AC[g.durability] ?? 0) - (b.type === "close-range-power-stand" && lv >= 5 && lv <= 10 ? 1 : 0),
        resistance: Math.max(1, Math.floor(lv / 2)) + (DUR_RESIST[g.durability] ?? 0),
        grades: g,
        saves: {
            fortitude: lv + PROF[rank(lv, [[1, 2], [11, 3]])] + a.con,
            reflex: lv + PROF[rank(lv, [[1, 1], [9, 2]])] + a.dex,
            will: lv + PROF[rank(lv, [[1, 2], [15, 3]])] + a.wis,
        },
        perception: lv + PROF[rank(lv, [[1, 1], [3, 2]])] + a.wis,
        speed: 25 + (apex === "speed" ? 15 : SPEED_FEET[g.speed] ?? 0),
        strikes: [
            strike(b.primary.name || "Primary", die, primaryTraits, b.primary.damageType),
            strike(b.secondary.name || "Secondary", 6, ["agile", "finesse"], b.secondary.damageType),
            // (12-19, Astra round 11) Remote Strike (free for a long-range stand at 8th): the primary as a ranged Strike up to 120 feet;
            // its die drops to d4 beyond 60 feet (the Stand Power effect's rule)
            ...(remoteStrike(b, lv) ? [{ ...strike(`${b.primary.name || "Primary"} (Remote Strike)`, die, primaryTraits.filter((t) => !/^(reach|shove|trip|grapple|disarm|reposition)/.test(t)), b.primary.damageType), range: 120, remote: true }] : []),
        ],
        user: { initiative: apex === "speed" ? 3 : SPEED_INIT[g.speed] ?? 0, guard: apex === "durability" ? 3 : GUARD[g.durability] ?? 0, standDC: apex === "precision" ? 2 : 0,
            // a stand that can't Strike gives Precision A+'s extra +1 to your own Strikes
            ...(apex === "precision" && TYPES[b.type]?.noStrikes ? { strike: 1 } : {}) },  // (12-17 book: Precision changes Strike attack rolls only, never the stand DC)
        power: { die, dieDown, forceful: p.traits.includes("forceful"), pointBlank: b.type === "close-range-power-stand" },
        tether: apex === "range" ? "unlimited (same plane)" : (b.type === "long-range-stand" && lv >= 7 ? TETHER_DOUBLED : TETHER)[g.range],
        potential: POTENTIAL[g.potential] ?? [0, 0],
        apex, apexFeat: apex === "potential" ? 1 : 0,
    };
}

/** (12-19, Astra rounds 11-12) Colony's weakness to area damage: half your level (minimum 1), halved again by Endless Colony. */
export const colonyAreaWeakness = (lv, endless = false) => { const w = Math.max(1, Math.floor(lv / 2)); return endless ? Math.max(1, Math.floor(w / 2)) : w; };

/** (12-19, Astra round 11) Remote Strike: a long-range stand gains it for free at 8th level. */
export const remoteStrike = (b, lv) => b?.type === "long-range-stand" && lv >= 8;

/** (12-19, Astra S5) Relentless Program's own Hit Points through "Update stand": an automatic stand of 7th level or higher stays out of
 * sight with max 5 × level and its damage kept (never above the new max); otherwise it returns to the user's shared Hit Points. */
export function outOfSightHp({ type, level, value, userHp }) {
    if (type !== "automatic-stand" || level < 7) return { away: false, hp: { value: userHp.value, max: userHp.max } };
    const max = 5 * level;
    return { away: true, hp: { value: Math.min(value, max), max } };
}

/** (12-19, Astra P6) A build as one stable string (keys sorted; name and image left out), to tell whether recorded Strike
 * adjustments still fit. */
export function buildKey(b) {
    const { name, img, ...rest } = b ?? {};
    const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v ?? null);
    return stable(rest);
}
/** Recorded overrides ({ level, key, strikes }) apply to this build at this level. */
export const strikeOverridesApply = (ov, b, level) => !!ov && ov.level === level && ov.key === buildKey(b);
