// content/*.mjs -> packs/_source/<pack>/<slug>.json. `node tools/build-items.mjs`
import fs from "node:fs";
import { standFeatures } from "../content/features.mjs";
import { standAbilities } from "../content/abilities.mjs";
import { standFeats } from "../content/feats.mjs";
import { standEffects } from "../content/effects.mjs";
import { standUserClass } from "../content/class.mjs";
import { standItems } from "../content/items.mjs";
import { pointCost } from "../scripts/cost-math.js";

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
