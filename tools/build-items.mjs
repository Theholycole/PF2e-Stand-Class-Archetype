// content/*.mjs -> packs/_source/<pack>/<slug>.json. `node tools/build-items.mjs`
import fs from "node:fs";
import { standFeatures } from "../content/features.mjs";
import { standAbilities } from "../content/abilities.mjs";
import { standFeats } from "../content/feats.mjs";
import { standEffects } from "../content/effects.mjs";
import { standUserClass } from "../content/class.mjs";
import { standItems } from "../content/items.mjs";
import { pointCost } from "../scripts/cost-math.js";
import { uuidFor } from "./lib/items.mjs";
// (12-19, Astra/crew review "Stand actions in isolation") the parent's Price and a short point-of-use reminder for each child card.
// Display only: stored in a flag and shown on the sheet, in chat and on trigger prompts; never written into the description,
// so cost, roll, condition and trigger parsing read exactly what they read before.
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
        // (12-19) the Stand Point cost, stored once on each action (the spend button reads it)
        if (item.type === "action") {
            const { cost } = pointCost(item.system.description?.value, { name: item.name });
            if (cost) item.flags = { ...(item.flags ?? {}), "pf2e-stand-class-archetype": { ...(item.flags?.["pf2e-stand-class-archetype"] ?? {}), pointCost: cost } };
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
            item.flags = { ...(item.flags ?? {}), [M]: { ...(item.flags?.[M] ?? {}), reminder: { ability: owner, abilityUuid: uuidFor(pack, owner.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")), price: fam.price, text: card.reminder ?? "", related } } };
        }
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
