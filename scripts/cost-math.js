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
        return { cost: word ?? Number(m[2]) };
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
