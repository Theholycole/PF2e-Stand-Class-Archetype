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
    // a surge by name ("Surge: Haste"), not a card that only mentions a surge ("your Surge turned into a dinosaur")
    if (/\bsurge\b/i.test(String(name ?? "")) || /(^|\s)Surge(:|\s+\()/.test(text)) return { cost: 1 };
    return { cost: 0 };
}
