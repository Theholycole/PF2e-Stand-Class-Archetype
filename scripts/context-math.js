// (12-19, Astra/crew review "Stand actions in isolation") The context box shown above a Stand Ability child's text: one short reminder
// first, then the parent's Price (collapsed) and links to related actions. Display only: built from the flag the build stores, never
// from or into the description that the cost, roll, condition and trigger parsers read.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const BOX = "border-left:3px solid #7a1f24;background:rgba(122,31,36,0.07);padding:2px 8px;margin:0 0 6px;font-size:0.95em";

/** HTML for an item's context box, or "" when it has none. Links are @UUID references (enriched by the caller's enricher). */
export function contextBox(reminder, { open = false } = {}) {
    if (!reminder) return "";
    const parts = [];
    if (reminder.text) parts.push(`<p><strong>Remember:</strong> ${esc(reminder.text)}</p>`);
    // (12-19, Astra round 2) what changes at higher levels stays out of the way until asked for
    if (reminder.later) parts.push(`<details><summary>At higher levels</summary><p>${esc(reminder.later)}</p></details>`);
    if (reminder.price) {
        const parent = reminder.abilityUuid ? `@UUID[${reminder.abilityUuid}]{${esc(reminder.ability)}}` : esc(reminder.ability);
        parts.push(`<details${open ? " open" : ""}><summary>Price of ${parent}</summary><p>${esc(reminder.price)}</p></details>`);
    }
    if (reminder.related?.length) parts.push(`<p>See also: ${reminder.related.map((r) => `@UUID[${r.uuid}]{${esc(r.name)}}`).join(", ")}</p>`);
    return parts.length ? `<aside class="stand-context" style="${BOX}">${parts.join("")}</aside>` : "";
}

/** The same context as plain lines (trigger prompts are short cards). */
export function contextLines(reminder) {
    if (!reminder) return [];
    return [reminder.text ? `Remember: ${reminder.text}` : null, reminder.price ? `Price (${reminder.ability}): ${reminder.price}` : null].filter(Boolean);
}
