import { abilityTraits } from "../scripts/stand-elements.js";
// content/*.mjs -> packs/_source/<pack>/<slug>.json. `node tools/build-items.mjs`
import fs from "node:fs";
import { standFeatures } from "../content/features.mjs";
import { standAbilities } from "../content/abilities.mjs";
import { standFeats } from "../content/feats.mjs";
import { standEffects } from "../content/effects.mjs";
import { standUserClass } from "../content/class.mjs";
import { standItems } from "../content/items.mjs";
import { pointCost, actionSteps } from "../scripts/cost-math.js";
import { uuidFor } from "./lib/items.mjs";
// (12-19, Astra/crew review "Stand actions in isolation") the parent's Price and a short point-of-use reminder for each child card.
// Display only: stored in a flag and shown on the sheet, in chat and on trigger prompts; never written into the description,
// so cost, roll, condition and trigger parsing read exactly what they read before.
/** Replace the first @Damage[...]{...}? inline roll (brackets nest) with plain text. */
export function plainFirstDamage(html, text) {
    const i = html.indexOf("@Damage[");
    if (i < 0) return html;
    let depth = 0, j = i + "@Damage".length;
    for (; j < html.length; j++) { if (html[j] === "[") depth++; else if (html[j] === "]" && --depth === 0) break; }
    let end = j + 1;
    if (html[end] === "{") end = html.indexOf("}", end) + 1;
    return html.slice(0, i) + text + html.slice(end);
}
const OWN_PAY = new Set(["loop-rewind-the-round", "time-skip-erased-moment", "time-skip-skip"]);
const REMINDERS = JSON.parse(fs.readFileSync(new URL("../content/reminders.json", import.meta.url), "utf8"));

const root = new URL("../packs/_source/", import.meta.url).pathname;
const packs = {
    "stand-features": [...standFeatures(), standUserClass()],
    "stand-abilities": standAbilities(),
    "stand-feats": standFeats(),
    "stand-effects": standEffects(),
    "stand-items": standItems(),
};
for (const [pack, items] of Object.entries(packs)) {
    fs.rmSync(`${root}${pack}`, { recursive: true, force: true });
    fs.mkdirSync(`${root}${pack}`, { recursive: true });
    const seen = new Set();
    for (const item of items) {
        if (seen.has(item._id)) throw new Error(`${pack}: duplicate id for ${item.name}`);
        seen.add(item._id);
        if (pack === "stand-abilities" && abilityTraits(item).length) item.system.traits.value = [...new Set([...item.system.traits.value, ...abilityTraits(item)])].sort();
        // (12-19) the Stand Point cost, stored once on each action (the spend button reads it)
        if (item.type === "action") {
            // (round 31) the action's own cost: the text before any later-level section printed on its card
            const own = String(item.system.description?.value ?? "").split(/(?=<p><strong>\d+(?:st|nd|rd|th) level\.<\/strong><\/p>)/).slice(0, 2).join("");
            const { cost, steps } = pointCost(own, { name: item.name });
            // (round 31) an action whose own control pays (Rewind the Round: the daily rewind, 2 points, 1 from 13th) gets no stored
            // cost, so its card has no second Spend path
            // (round 36) "(2 actions, 1 Stand Point; 1 action from 9th)": the card's action count at each level (the sheet follows it)
            const acts = actionSteps(String(item.system.description?.value ?? ""), { name: item.name });
            if (acts) item.flags = { ...(item.flags ?? {}), "pf2e-stand-class-archetype": { ...(item.flags?.["pf2e-stand-class-archetype"] ?? {}), actionBase: acts.base, actionSteps: acts.steps } };
            if (cost && !OWN_PAY.has(item.system.slug)) item.flags = { ...(item.flags ?? {}), "pf2e-stand-class-archetype": { ...(item.flags?.["pf2e-stand-class-archetype"] ?? {}), pointCost: cost, ...(steps ? { pointCostSteps: steps } : {}) } };
        }
        const owner = item.flags?.["pf2e-stand-class-archetype"]?.grantedBy ?? item.flags?.grantedBy;
        const fam = pack === "stand-abilities" && owner ? REMINDERS[owner] : null;
        if (fam) {
            const card = fam.cards[item.system.slug];
            if (!card) throw new Error(`reminders.json has no card ${item.system.slug} under ${owner}`);
            const related = (card.related ?? []).map((slug) => {
                if (!fam.cards[slug]) throw new Error(`reminders.json: ${item.system.slug} relates to unknown ${slug}`);
                return { uuid: uuidFor(pack, slug), name: items.find((i) => i.system.slug === slug)?.name ?? slug };
            });
            const M = "pf2e-stand-class-archetype";
            item.flags = { ...(item.flags ?? {}), [M]: { ...(item.flags?.[M] ?? {}), reminder: { ability: owner, abilityUuid: uuidFor(pack, owner.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")), price: fam.price, text: card.reminder ?? "", ...(card.later ? { later: card.later } : {}), related } } };
        }
        // (12-19, Astra round 2) one route per healing option: Restore's Surge rolls from its two buttons, so its text keeps the dice as
        // plain words instead of a second, inline roll
        if (item.system.slug === "restore-surge") item.system.description.value = plainFirstDamage(item.system.description.value, "1d4");
        fs.writeFileSync(`${root}${pack}/${item.system.slug}.json`, JSON.stringify(item, null, 2) + "\n");
    }
    console.log(`${pack}: ${items.length}`);
}

// (0.5.12) the lookup journal, read from the item sources just written
const { standJournal } = await import("../content/journal.mjs");
fs.rmSync(`${root}stand-journal`, { recursive: true, force: true });
fs.mkdirSync(`${root}stand-journal`, { recursive: true });
const docs = standJournal();
for (const d of docs) fs.writeFileSync(`${root}stand-journal/${d._key.startsWith("!journal!") ? "entry" : "page"}-${d._id}.json`, JSON.stringify(d, null, 2) + "\n");
console.log(`stand-journal: ${docs.filter((d) => d._key.startsWith("!journal!")).length} journals, ${docs.filter((d) => !d._key.startsWith("!journal!")).length} pages`);
