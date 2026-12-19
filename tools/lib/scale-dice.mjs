// Level-scaled inline damage rolls for Stand Ability text (moved out of content/abilities.mjs; 12-17 book).
// "3d6 fire damage (+1d6 at 7th level and every 2 levels after, to 10d6 at 19th)", "1d6 (2d6+3 at 5th level, 3d6+3 at 9th …)",
// "1d6 force damage. This increases to 2d6 at 3rd level, 8d6 at 5th …": the dice, die size and flat bonus become formulas of the
// actor's level, so the inline roll is right at every level. Patterns too irregular to read take a per-ability table (OVERRIDES).

const ORD = "(?:st|nd|rd|th)";
const DTYPES = "force|fire|cold|electricity|sonic|acid|poison|mental|piercing|slashing|bludgeoning|spirit|vitality|void|healing";
export const atLv = (l) => `min(1,max(0,@actor.level - ${l - 1}))`;

/** One growth step, in the order the text gives them (12-17 book wordings). */
const STEP = new RegExp(
    [
        // a: "+1d6 at 7th level and every 2 levels after(wards)/thereafter, to 10d6 at 19th" / "increase(s) by 2d6 at 7th level and every 2 levels thereafter, to 19d6"
        String.raw`(?:\+|increases? by |increasing by )(\d+)d\d+ at (\d+)${ORD}(?: level)? and every (\d+) levels? (?:after(?:wards)?|thereafter)(?:,? to (\d+)d\d+(?:\+\d+)?(?: at \d+${ORD})?)?`,
        // b: "then +2d6 every 2 levels to 24d6 at 19th", "then by 4d6 every 2 levels to 36d6", "+2d6 every 2 levels thereafter, to 22d6"
        String.raw`(?:then )?(?:\+|by )(\d+)d\d+ every (\d+) levels?(?: after(?:wards)?| thereafter)?(?:,? to (\d+)d\d+(?: at \d+${ORD})?)?`,
        // c: "8d6+16 at 7th", "3d8 at 9th level", "this becomes 8d6+16" after "At 7th level"
        String.raw`(\d+)d(\d+)(?: ?\+ ?(\d+))? (?:at|from) (\d+)${ORD}`,
        // d: "from 9th, 10d6" / "from 9th level, it deals 10d6" / "At 7th level this becomes 8d6+16"
        String.raw`(?:from|[Aa]t) (\d+)${ORD}(?: level)?,? (?:it deals |this becomes |it becomes |the damage becomes )?(\d+)d(\d+)(?: ?\+ ?(\d+))?`,
        // e: "+1d6 at 7th" (one step)
        String.raw`\+(\d+)d\d+ at (\d+)${ORD}`,
    ].join("|"),
    "g",
);

/** The dice at levels 1–20 ([{ n, die, k }], index = level), from the base dice and the growth text; null if no step is read. */
export function levelTable(base, growth) {
    const at = Array.from({ length: 21 }, () => ({ ...base }));
    let last = 1, read = 0;
    const fill = (from, f) => { for (let lv = Math.max(1, from); lv <= 20; lv++) at[lv] = f(lv); };
    for (const s of growth.matchAll(STEP)) {
        read++;
        if (s[1]) {
            const [a, l, k] = [s[1], s[2], s[3]].map(Number), cap = s[4] ? Number(s[4]) : Infinity, prev = at[l - 1];
            fill(l, (lv) => ({ ...prev, n: Math.min(cap, prev.n + a * (Math.floor((lv - l) / k) + 1)) }));
            last = l;
        } else if (s[5]) {
            const [a, k] = [s[5], s[6]].map(Number), cap = s[7] ? Number(s[7]) : Infinity, l = last + k, prev = at[l - 1];
            fill(l, (lv) => ({ ...prev, n: Math.min(cap, prev.n + a * (Math.floor((lv - l) / k) + 1)) }));
            last = l;
        } else if (s[8]) {
            const v = { n: Number(s[8]), die: Number(s[9]), k: Number(s[10] ?? 0) }, l = Number(s[11]);
            fill(l, () => ({ ...v }));
            last = l;
        } else if (s[12]) {
            const l = Number(s[12]), v = { n: Number(s[13]), die: Number(s[14]), k: Number(s[15] ?? 0) };
            fill(l, () => ({ ...v }));
            last = l;
        } else {
            const a = Number(s[16]), l = Number(s[17]), prev = at[l - 1];
            fill(l, () => ({ ...prev, n: prev.n + a }));
            last = l;
        }
    }
    return read ? at : null;
}

/** A level table as a formula: the 1st-level value plus each level's change times "reached that level". */
function stepFormula(at, key) {
    let f = `${at[1][key]}`;
    for (let lv = 2; lv <= 20; lv++) {
        const d = at[lv][key] - at[lv - 1][key];
        if (d) f += `${d > 0 ? "+" : "-"}${Math.abs(d)}*${atLv(lv)}`;
    }
    return f;
}
/** The inline roll for a level table. */
export function rollFor(at, type) {
    const same = (key) => at.slice(1).every((x) => x[key] === at[1][key]);
    const n = stepFormula(at, "n");
    const die = same("die") ? `${at[1].die}` : `(${stepFormula(at, "die")})`;
    const k = same("k") ? (at[1].k ? `${at[1].k}` : null) : `(${stepFormula(at, "k")})`;
    const dice = `(${n})d${die}`;
    if (!k) return `@Damage[${dice}${type ? `[${type}]` : ""}]`;
    return `@Damage[(${dice}+${k})${type ? `[${type}]` : ""}]`;
}
/** The value of a scaled roll's formula at a level (for tests): "(count)d(die)+k" with the numbers worked out. */
export function evalRoll(roll, level) {
    const body = roll.replace(/^@Damage\[/, "").replace(/\]$/, "").replace(/\[[^\]]*\]/g, "").replace(/@actor\.level/g, String(level));
    const num = (s) => Function("min", "max", "floor", `return (${s});`)(Math.min, Math.max, Math.floor);
    // split "(n)d(die)+(k)" at the d and the last top-level +
    const inner = body.replace(/^\((\(.*)\)$/, "$1");
    let depth = 0, d = -1, plus = -1;
    for (let i = 0; i < inner.length; i++) {
        const c = inner[i];
        if (c === "(") depth++;
        else if (c === ")") depth--;
        else if (depth === 0 && c === "d" && d < 0) d = i;
        else if (depth === 0 && c === "+" && d >= 0) plus = i;
    }
    const n = num(inner.slice(0, d)), die = num(plus < 0 ? inner.slice(d + 1) : inner.slice(d + 1, plus)), k = plus < 0 ? 0 : num(inner.slice(plus + 1));
    return `${n}d${die}${k ? `+${k}` : ""}`;
}

/** (12-17 book) Tables for pieces whose growth sits apart from the dice (Virus's "Damage by Level"). `re`: the dice and the words
 * up to the damage type; `steps`: [level, dice] rows. */
const VIRUS = [[1, "1d6"], [5, "1d6+2"], [9, "2d6+2"], [13, "2d6+4"], [17, "3d6+4"]];
const OVERRIDES = {
    // (12-19, Astra/crew review) Mend Wound: 2d6 at 9th, then Bigger Mends 4d6 at 13th and 5d6 at 17th (the 13th step's own line)
    Restore: [{ re: /\b1d6( Hit Points)(?= \(2d6 at 9th level; see 13th\))/g, steps: [[1, "1d6"], [9, "2d6"], [13, "4d6"], [17, "5d6"]] }],
    Virus: [
        { re: /\b1d6( persistent poison| poison)(?= damage)/g, steps: VIRUS },
        { re: /\b1d6( immediate poison)(?= damage)/g, steps: [[1, "1d6"], [5, "12d6+2"], [9, "14d6+2"], [13, "16d6+4"], [17, "18d6+4"]] },
    ],
};
function tableFromSteps(steps) {
    const at = Array(21).fill(null);
    for (const [l, d] of steps) {
        const m = d.match(/^(\d+)d(\d+)(?:\+(\d+))?$/);
        for (let lv = l; lv <= 20; lv++) at[lv] = { n: Number(m[1]), die: Number(m[2]), k: Number(m[3] ?? 0) };
    }
    at[0] = at[1];
    return at;
}

const TYPE_RE = new RegExp(`\\b(${DTYPES})\\b`);
const LASTING_RE = new RegExp(`^ persistent (${DTYPES}|bleed)\\b`);
/** The damage type a dice expression's following words give, and those words with the type taken out. */
function typeOf(what, after = "") {
    const lasting = what.match(LASTING_RE);
    if (lasting) return { type: `persistent,${lasting[1]}`, rest: what.replace(lasting[0], ""), after };
    const t = (what.match(TYPE_RE) ?? [])[1];
    if (t) return { type: t, rest: t === "healing" ? what : what.replace(new RegExp(`^ ${t}`), ""), after };
    if (/Hit Points/.test(what)) return { type: "healing", rest: what, after };
    // "3d6+2 (4d6+2 at 9th …) slashing damage": the type after the parenthesis
    const a = after.match(new RegExp(`^ (${DTYPES})$`));
    if (a) return { type: a[1], rest: what, after: "" };
    return { type: null, rest: what, after };
}

const MARK = "\u0001";
/** The text with every level-scaled dice expression made a roll, wrapped in \u0001 marks (the caller keeps them out of enrichBlock). */
export function scaleDice(text, ability = null) {
    let out = text;
    // per-ability tables first
    for (const o of OVERRIDES[ability] ?? []) {
        out = out.replace(o.re, (m, what) => {
            const t = typeOf(what.replace(/^ immediate/, ""));
            return `${MARK}${rollFor(tableFromSteps(o.steps), t.type)}${MARK}${what.startsWith(" immediate") ? " immediate" : ""}${t.rest}`;
        });
    }
    // "NdM(+K) [at Lth level] <words> (<growth>)[ <type> damage]"
    const DICE = String.raw`\b(\d+)d(\d+)(?: ?\+ ?(\d+))?`;
    const PAREN = new RegExp(String.raw`${DICE}((?: at \d+${ORD} level)?[^().;:\d${MARK}]{0,60}?) \(([^()]*\d+d\d+(?: ?\+ ?\d+)? (?:at|from) \d+${ORD}[^()]*|[^()]*\+\d+d\d+ at \d+${ORD}[^()]*)\)( (?:${DTYPES})(?= damage))?`, "g");
    out = out.replace(PAREN, (m, n, die, k, what, paren, after, offset, all) => {
        if (all.slice(Math.max(0, offset - 12), offset).includes("@Damage[")) return m;
        const at = levelTable({ n: Number(n), die: Number(die), k: Number(k ?? 0) }, paren);
        if (!at) return m;
        const t = typeOf(what, after ?? "");
        return `${MARK}${rollFor(at, t.type)}${MARK}${t.rest} (${paren})${t.after}`;
    });
    // unparenthesized: "NdM(+K) <words>. This increases to … at Lth …" / ", increasing to …" / "At 7th level this becomes …"
    const UNPAREN = new RegExp(
        String.raw`${DICE}((?:(?!\d+d\d)[^()${MARK}\n.]|\.(?= [A-Z])|\((?![^()]*\d+d\d)[^()]*\)){0,160}?)((?:,? (?:increasing|increases|increase) (?:to|by) |\. (?:This|This damage|The damage|Damage|It|Its damage) (?:increases|increase) (?:to|by) |\. [Aa]t \d+${ORD}(?: level)?,? (?:this|it|the damage) becomes )[^.\n]*\d+d\d+[^.\n]*? (?:at|every) \d+[^.\n]*)`,
        "g",
    );
    out = out.replace(UNPAREN, (m, n, die, k, what, growth, offset, all) => {
        if (all.slice(Math.max(0, offset - 12), offset).includes("@Damage[") || all.slice(Math.max(0, offset - 1), offset) === MARK) return m;
        // the growth's own wording must not start mid-way through a sentence about other dice
        const g = growth.replace(/^\. [Aa]t (\d+)(st|nd|rd|th)( level)?,? (this|it|the damage) becomes /, ". from $1$2, ");
        const at = levelTable({ n: Number(n), die: Number(die), k: Number(k ?? 0) }, g);
        if (!at) return m;
        const t = typeOf(what);
        return `${MARK}${rollFor(at, t.type)}${MARK}${t.type === "healing" ? what : t.rest}${growth}`;
    });
    return out;
}
