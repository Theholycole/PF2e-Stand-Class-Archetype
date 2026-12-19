// Markdown-ish rules text -> PF2e item HTML with inline rolls.
// D = shared at-will damage (1d6, +1 die at 5/9/13/17), S = surge damage (2d6, +2d6 per odd level after 1st).
// Saves roll against the "stand" statistic that the Stand User feature creates (stand DC).
import fs from "node:fs";

const CONDITIONS = JSON.parse(fs.readFileSync(new URL("../../content/conditions.json", import.meta.url), "utf8"));
// (12-19, Astra QA: 308 basic-action references added by hand) basic actions named in rules text link to PF2e's own action, once per line
const ACTIONS = JSON.parse(fs.readFileSync(new URL("../../content/actions.json", import.meta.url), "utf8"));
const ACTION_NAMES = Object.keys(ACTIONS).sort((a, b) => b.length - a.length);
const COND_NAMES = Object.keys(CONDITIONS)
    .filter((n) => !["Persistent Damage", "Hidden", "Broken", "Helpful", "Friendly", "Indifferent", "Unfriendly", "Hostile", "Observed", "Unnoticed", "Cursebound", "Encumbered", "Dying", "Wounded", "Doomed"].includes(n))
    .sort((a, b) => b.length - a.length);

export const FORMULA = {
    D: "(1+floor((@actor.level - 1)/4))d6",
    S: "(2*ceil(@actor.level/2))d6",
    halfS: "(ceil(@actor.level/2))d6",
    // (2026-12-07) C: 2d6, +1d6 per odd level after 1st (5d6 at 7th); half C rounds the dice up
    C: "(1+ceil(@actor.level/2))d6",
    halfC: "(ceil((1+ceil(@actor.level/2))/2))d6",
    threeC: "(3*(1+ceil(@actor.level/2)))d6",
    oneHalfC: "(ceil(1.5*(1+ceil(@actor.level/2))))d6",
};
const nD = (n) => `(${n}*(1+floor((@actor.level - 1)/4)))d6`;
const DAMAGE_TYPES = "force|fire|cold|electricity|sonic|acid|poison|mental|piercing|slashing|bludgeoning|spirit|vitality|void";

export function conditionLink(name, label) {
    const id = CONDITIONS[name];
    return id ? `@UUID[Compendium.pf2e.conditionitems.Item.${id}]{${label}}` : label;
}

function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Inline rolls for one line of rules text. Placeholders keep later passes from touching what earlier ones made. */
export function enrichLine(raw, opts = {}) {
    const keep = [];
    const hold = (s) => `\u0000${keep.push(s) - 1}\u0000`;
    let t = escapeHtml(raw);

    t = t.replace(/Second Wind of Will/g, () => hold("Second Wind of Will"));
    if (opts.damage === false) t = t.replace(/\b[DS]\b(?![-\w])/g, (m) => hold(m));
    // "2d6 force ... +1d6 per 2 levels" (the drafted Bomb Touch wording)
    t = t.replace(/(\d)d6 (force)([^.]*?)\. \+1d6 per 2 levels\./, (_m, n, type, rest) =>
        `${hold(`@Damage[(${n}+floor((@actor.level - 1)/2))d6[${type}]]`)}${rest}. (The damage grows by 1d6 at every odd level.)`,
    );
    // healing "2d8 + your key attribute, +1d8 per 2 levels"
    t = t.replace(/2d8 \+ your key attribute, \+1d8 per 2 levels/g, () =>
        hold("@Damage[(2+floor((@actor.level - 1)/2))d8+@actor.system.abilities.cha.mod[healing]]{2d8 + your Charisma modifier, +1d8 at every odd level}"),
    );
    // persistent damage written out: "persistent 1d6 poison", "persistent 2d6 fire", "persistent 1d6 acid"
    t = t.replace(new RegExp(`[Pp]ersistent (\\d+d\\d+) (${DAMAGE_TYPES})`, "g"), (_m, f, type) =>
        hold(`@Damage[${f}[persistent,${type}]]`),
    );
    // "D persistent poison", "persistent damage equals D", "S/2"
    t = t.replace(new RegExp(`\\b(half )?([DS])(\\/2)? persistent (${DAMAGE_TYPES})`, "g"), (_m, half, l, slash, type) =>
        hold(`@Damage[${half || slash ? FORMULA.halfS : FORMULA[l]}[persistent,${type}]]`),
    );
    t = t.replace(/([Pp])ersistent damage equals ([DS])(\/2)?/g, (_m, p, l, slash) =>
        `${p}ersistent damage equals ${hold(`@Damage[${slash ? FORMULA.halfS : FORMULA[l]}[persistent,poison]]`)}`,
    );
    // "D + D fire", "S (half bludgeoning, half fire)"
    t = t.replace(/\bD bludgeoning \+ D fire\b/g, () =>
        hold(`@Damage[${FORMULA.D}[bludgeoning],${FORMULA.D}[fire]]`),
    );
    t = t.replace(/\bS \(half bludgeoning, half fire\)/g, () =>
        hold(`@Damage[${FORMULA.halfS}[bludgeoning],${FORMULA.halfS}[fire]]`),
    );
    // (2026-12-07) C forms and multiples of D: "half C bludgeoning", "three times C", "one and a half times C slashing", "C bludgeoning", "2D"
    const ty = (type) => (type ? type.trim() : (opts.type ?? "force"));
    t = t.replace(new RegExp(`\\b(three times |one and a half times |half )?C( (?:${DAMAGE_TYPES}))?(?= damage|[ ,.;:)]|$)(?![-\\w])`, "g"), (m, mult, type, off, str) => {
        // only damage uses: a multiplier, a damage type, or the word damage after it (grade letters like "Power C" are left alone)
        const after = str.slice(off + m.length, off + m.length + 8);
        if (!mult && !type && !/^ damage/.test(after) && !/^ (?:rounded|plus|\(basic)/.test(after)) return m;
        const f = mult === "three times " ? FORMULA.threeC : mult === "one and a half times " ? FORMULA.oneHalfC : mult === "half " ? FORMULA.halfC : FORMULA.C;
        return `${hold(`@Damage[${f}[${ty(type)}]]`)}`;
    });
    t = t.replace(/\b(heals?|regain) ([2-9])D\b(?![-\w])/g, (_m, verb, n) => `${verb} ${hold(`@Damage[${nD(n)}[healing]]`)}`);
    t = t.replace(new RegExp(`\\b([2-9])D( (?:${DAMAGE_TYPES}))?\\b(?![-\\w])`, "g"), (_m, n, type) => hold(`@Damage[${nD(n)}[${ty(type)}]]`));
    // healing: "heal D", "allies heal D each turn"
    t = t.replace(/\b(heals?) ([DS])\b(?![-\w])/g, (_m, verb, l) => `${verb} ${hold(`@Damage[${FORMULA[l]}[healing]]`)}`);
    // "D extra electricity", "D fire", "half S", "S/2", "S fire", bare "D" / "S"
    t = t.replace(new RegExp(`\\b(half )?([DS])(\\/2)?( extra)?( (?:${DAMAGE_TYPES}))?\\b(?![-\\w])`, "g"), (m, half, l, slash, extra, type) => {
        const f = half || slash ? FORMULA.halfS : FORMULA[l];
        const ty = type ? type.trim() : (opts.type ?? "force");
        return `${hold(`@Damage[${f}[${ty}]]`)}${extra ? " extra" : ""}${type ? "" : ""}`;
    });

    t = t.replace(new RegExp(`\\b(\\d+d\\d+(?: ?\\+ ?\\d+)?) (${DAMAGE_TYPES})\\b`, "g"), (_m, f, type) => hold(`@Damage[${f.replace(/ /g, "")}[${type}]]{${f} ${type}}`));

    // saves against the stand DC
    t = t.replace(/\b(basic )?(Fortitude|Reflex|Will)\b(,? incapacitation)?/g, (_m, basic, save, inc) => {
        const parts = [save.toLowerCase(), "against:stand"];
        if (basic) parts.push("basic");
        if (inc) parts.push("traits:incapacitation");
        return hold(`@Check[${parts.join("|")}]{${basic ? "basic " : ""}${save}}`) + (inc ? ", incapacitation" : "");
    });
    t = t.replace(/\b(Athletics|Acrobatics|Medicine|Recall Knowledge|Seek|Athletics or Acrobatics) check (?:against|vs) your (?:stand )?DC/g, (m, skill) => {
        if (skill === "Athletics or Acrobatics")
            return `${hold("@Check[athletics|against:stand]")} or ${hold("@Check[acrobatics|against:stand]")} check against your stand DC`;
        if (skill === "Recall Knowledge" || skill === "Seek") return m;
        return `${hold(`@Check[${skill.toLowerCase()}|against:stand]`)} check against your stand DC`;
    });

    // areas
    t = t.replace(/(\d+)-(?:ft|foot) (burst|emanation|cone|line)/g, (_m, d, type) =>
        hold(`@Template[${type}|distance:${d}]{${d}-ft ${type}}`),
    );

    // conditions: "slowed 1", "off-guard", "enfeebled 2"
    for (const name of COND_NAMES) {
        const re = new RegExp(`\\b(${name.toLowerCase().replace("-", "\\-")})( \\d)?\\b`, "g");
        t = t.replace(re, (m) => hold(conditionLink(name, m)));
    }

    // (round 31) a verb that applies a condition links to it (Crush: "immobilizes a creature that fails … for 1 round")
    t = t.replace(/\bimmobiliz(?:es|e)\b/g, (m) => hold(conditionLink("Immobilized", m)));

    // basic actions: "Stride", "Interact", "Take Cover" (capitalized, as the rules name them; not a bold heading's own name)
    for (const name of ACTION_NAMES) {
        let done = false;
        t = t.replace(new RegExp(`(\\*\\*)?\\b${name}\\b(?![-\\w])`, "g"), (m, bold) => {
            if (done || bold) return m;
            done = true;
            return hold(`@UUID[Compendium.pf2e.actionspf2e.Item.${ACTIONS[name]}]{${name}}`);
        });
    }

    t = t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>");
    return t.replace(/\u0000(\d+)\u0000/g, (_m, i) => keep[Number(i)]);
}

/** (12-19, Astra round 4) Incapacitation belongs to the save it's written with, the same data for the inline check and the resolver:
 * every save of a line whose own lead parenthetical says incapacitation ("**Surge** [one-action] (1 action, 1 Stand Point;
 * incapacitation)", "**17:** **Freeze** (2 actions; incapacitation)"), and a save written right beside it ("{Will} save
 * (incapacitation)", "({Will}; incapacitation)", "{Will}, incapacitation"). "No incapacitation trait" marks nothing. A first-use-only
 * trait ("Your first … each combat … has the incapacitation trait") gets its own first-use save link next to those words. */
const INCAP_LEAD = /^(?:\*\*\d+:\*\*\s*)?(?:\*\*[^*]+\*\*\s*)?(?:\[[a-z-]+\]\s*)?\(([^()]*)\)/;
const withIncap = (inner) => (/traits:/.test(inner)
    ? inner.replace(/traits:([^|]*)/, (m, t) => (/\bincapacitation\b/.test(t) ? m : `traits:${t},incapacitation`))
    : `${inner}|traits:incapacitation`);
export function markIncap(raw, html) {
    const all = /\bincapacitation\b/i.test(raw.match(INCAP_LEAD)?.[1] ?? "");
    html = html.replace(/@Check\[((?:fortitude|reflex|will)\|[^\]]*)\](\{[^}]*\})?(\s*save)?(\s*(?:\(|;|,)\s*incapacitation\b)?/g,
        (m, inner, label, save, beside) => (all || beside ? `@Check[${withIncap(inner)}]${label ?? ""}${save ?? ""}${beside ?? ""}` : m));
    if (/\bfirst\b[^.]*\beach combat\b[^.]*\bincapacitation trait\b/i.test(raw)) {
        const save = html.match(/@Check\[(fortitude|reflex|will)\|/)?.[1];
        if (save) html = html.replace(/\bthe incapacitation trait\b/, `the incapacitation trait (first use: @Check[${save}|against:stand|traits:incapacitation]{${save[0].toUpperCase()}${save.slice(1)}})`);
    }
    return html;
}

/** Markdown block (paragraphs and "- " bullets) -> HTML. */
export function enrichBlock(md, opts = {}) {
    // (2026-12-09 Cole 22:08Z: indented "- " lines nest under the item above them — a step's further features, and a "Choose one:"
    // option list one level deeper — so a level's separate grants read as separate)
    const out = [];
    const ind = [];  // indent of each open list, outermost first
    let depth = -1;  // open list depth; -1 = none
    const close = (to) => { while (depth > to) { out.push("</li></ul>"); ind.pop(); depth--; } };
    for (const line of md.split("\n")) {
        const l = line.trim();
        if (!l) {
            if (!/^\s/.test(line)) close(-1);
            continue;
        }
        if (l.startsWith("- ")) {
            const w = line.length - line.trimStart().length;
            if (depth < 0 || w > ind[depth]) { out.push("<ul>"); ind.push(w); depth++; }
            else {
                let d = depth; while (d > 0 && w < ind[d]) d--; close(d);
                if (w > ind[d]) { out.push("<ul>"); ind.push(w); depth++; }  // shallower than the list just closed, deeper than its parent: a new list under the same item
                else out.push("</li>");
            }
            out.push(`<li>${markIncap(l.slice(2), enrichLine(l.slice(2), opts))}`);
        } else {
            close(-1);
            out.push(`<p>${markIncap(l, enrichLine(l, opts))}</p>`);
        }
    }
    close(-1);
    return out.join("\n").replace(/\n<\/li>\n/g, "</li>\n");
}
