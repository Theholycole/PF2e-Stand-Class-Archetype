// (12-19, Astra review: 49 child cards carry "(… N Stand Point …)" but lacked the word "surge" the spend button looked for)
// The Stand Point cost of an action, read once from its cost bracket: the first "(…)" after its own name that names Stand Points,
// e.g. "Snap Shut ◆◆ (2 actions, 1 Stand Point)". A card that only says "surge" costs 1. Anything else costs none.
const strip = (html) => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

export function pointCost(html, { name = null } = {}) {
    let text = strip(html);
    if (name) {
        const short = String(name).split(": ").at(-1);
        const at = text.indexOf(short);
        if (at >= 0) text = text.slice(at);
    }
    const m = text.match(/\(([^()]*?)\b(\d+|one|two|three) Stand Points?\b([^()]*)\)/i);
    if (m) {
        const word = { one: 1, two: 2, three: 3 }[m[2].toLowerCase()];
        // (round 33) "2 Stand Points, reduced to 1 Stand Point at 13th level": the later cost from that level
        const steps = [...m[3].matchAll(/reduced to (\d+|one|two|three|no) Stand Points? at (\d+)(?:st|nd|rd|th) level/gi)].map((x) => [Number(x[2]), { one: 1, two: 2, three: 3, no: 0 }[x[1].toLowerCase()] ?? Number(x[1])]);
        return { cost: word ?? Number(m[2]), ...(steps.length ? { steps } : {}) };
    }
    // (12-19, Astra S4) a cost stated in prose: "It costs 1 Stand Point." (Time Skip: Skip)
    const prose = text.match(/\b(?:It|This|Each use|A use|Each Skip|The Skip) costs (\d+|one|two|three) Stand Points?\b/);
    if (prose) return { cost: { one: 1, two: 2, three: 3 }[prose[1].toLowerCase()] ?? Number(prose[1]) };
    // a surge by name ("Surge: Haste"), not a card that only mentions a surge ("your Surge turned into a dinosaur")
    if (/\bsurge\b/i.test(String(name ?? "")) || /(^|\s)Surge(:|\s+\()/.test(text)) return { cost: 1 };
    return { cost: 0 };
}

/** (12-19, Astra S4) What one press does to a card's payment. spent: points the card already took; used: its paid use is done;
 * use: an automation button (a use) rather than the plain Spend button; paying: another press is being handled; focus: the pool. */
export function payDecision({ spent = 0, used = false, cost, use = false, paying = false, focus = null }) {
    if (use && used) return { act: "refuse", text: "This card's paid use is done. Post the action again to use it again." };
    if ((spent ?? 0) >= cost) return { act: "already", markUsed: use };
    if (paying) return { act: "refuse", text: "That card is already being paid." };
    if (!focus || focus < cost) return { act: "refuse", text: focus ? `This costs ${cost} Stand Points.` : "No Stand Points left." };
    return { act: "charge", markUsed: use };
}

/** (round 33) The cost of a built card at a level: its stored cost, or a later step's ("reduced to 1 Stand Point at 13th level"). */
export function costAt(flags, level) {
    let cost = flags?.pointCost ?? 0;
    for (const [at, c] of flags?.pointCostSteps ?? []) if (level >= at) cost = c;
    return cost;
}

/** (round 36) A level-based action cost in an action's cost bracket: "(2 actions, 1 Stand Point; 1 action from 9th)" gives
 *  { base: 2, steps: [[9, 1]] }; null when the bracket names no later count. */
export function actionSteps(html, { name = null } = {}) {
    let text = strip(html);
    if (name) { const short = String(name).split(": ").at(-1); const at = text.indexOf(short); if (at >= 0) text = text.slice(at); }
    const W = { one: 1, two: 2, three: 3 };
    const n = (v) => W[String(v).toLowerCase()] ?? Number(v);
    for (const m of text.matchAll(/\(([^()]*)\)/g)) {
        const base = m[1].match(/^\s*(\d+|one|two|three) actions?\b/i);
        if (!base) continue;
        const steps = [...m[1].matchAll(/(\d+|one|two|three) actions? (?:from|at) (\d+)(?:st|nd|rd|th)\b/gi)].map((x) => [Number(x[2]), n(x[1])]);
        // (round 37) a later level section of the card that changes this action's cost in a sentence of its own: "17th level. The String
        // Net surge costs 1 action instead of 2."
        const after = text.slice(m.index + m[0].length);
        for (const sec of after.matchAll(/\b(\d+)(?:st|nd|rd|th) level\.\s*([^]*?)(?=\b\d+(?:st|nd|rd|th) level\.|$)/gi)) {
            const c = sec[2].match(/\bcosts? (\d+|one|two|three) actions?\b(?![^.]*Stand Point)/i);
            if (c) steps.push([Number(sec[1]), n(c[1])]);
        }
        steps.sort((x, y) => x[0] - y[0]);
        return steps.length ? { base: n(base[1]), steps } : null;
    }
    return null;
}
/** (round 36) The action count of a built card at a level (its stored steps), or null when it has none. */
export function actionsAt(flags, level) {
    if (!flags?.actionSteps) return null;
    let v = flags.actionBase ?? null;
    for (const [at, c] of flags.actionSteps) if (level >= at) v = c;
    return v;
}

// (round 38) The one place for a held card's action icon and the cost at the top of its text, shared by the level sync (action-cost.js)
// and the module-update refresh (item-refresh-math.js).
const ICONS = { 1: "OneAction", 2: "TwoActions", 3: "ThreeActions" };
const DEFAULT_ICON = /^(.*systems\/pf2e\/icons\/actions\/)(OneAction|TwoActions|ThreeActions)\.webp$/;
/** The icon a held card shows for a count: PF2e's default action icon follows the count; a custom image is kept as it is; a missing
 *  one comes from the fallback (the compendium's), following the count when that is a default icon. */
export function actionImg(held, count, fallback = null) {
    const img = held || fallback;
    const m = String(img ?? "").match(DEFAULT_ICON);
    return m && ICONS[count] ? `${m[1]}${ICONS[count]}.webp` : img;
}
const GLYPH_COST = /<span class="action-glyph">(\d)<\/span>(\s*)\((?:(\d) actions? at your level; base cost )?(\d+) actions?\b/;
/** The card's text with the current cost at the top: the first glyph shows the count at this level and its cost bracket opens with it
 *  ("1 action at your level; base cost 2 actions, 1 Stand Point; 1 action from 9th"). At the base count, the compendium's own text. */
export function costBody(html, count) {
    const text = String(html ?? "");
    const m = text.match(GLYPH_COST);
    if (!m || !ICONS[count]) return text;
    const base = Number(m[4]);
    const head = count === base
        ? `<span class="action-glyph">${base}</span>${m[2]}(${base} action${base === 1 ? "" : "s"}`
        : `<span class="action-glyph">${count}</span>${m[2]}(${count} action${count === 1 ? "" : "s"} at your level; base cost ${base} action${base === 1 ? "" : "s"}`;
    return text.slice(0, m.index) + head + text.slice(m.index + m[0].length);
}
