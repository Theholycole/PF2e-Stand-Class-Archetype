// Stand Abilities: one class feature per ability, parsed from content/stand-abilities.md. Inline rolls come from
// tools/lib/enrich.mjs; extra rule elements and effect links for some abilities are listed here.
import fs from "node:fs";
import { action, feat, slugify, uuidFor } from "../tools/lib/items.mjs";
import { enrichBlock, enrichLine } from "../tools/lib/enrich.mjs";

const P = "stand-abilities";
const E = "stand-effects";
const effectLink = (name) => `@UUID[${uuidFor(E, slugify(name))}]{${name}}`;

/** Effects an ability's text points to. */
const EFFECTS = {
    Accelerate: ["Effect: Accelerated World"],
    Disguise: ["Effect: Disguise"],
    Shapeshift: ["Effect: Object Form"],
    Soften: ["Effect: Softened Armor"],
    "Ice Armor": ["Effect: Ice Armor"],
    "Devouring Flesh": ["Effect: Slime Armor"],
    Parasite: ["Effect: Talking Parasite"],
    "Guilt Lock": ["Effect: Guilt Lock"],
    "Doom Mark": ["Effect: Doom Mark"],
    "Fortune Directions": ["Effect: Lucky Direction", "Effect: Unlucky Square"],
    "Cursed Wealth": ["Effect: Cursed Wealth"],
    "Back Rider": ["Effect: Back Rider"],
    "Air Shots": ["Effect: Air Bubble Wall"],
    Replay: ["Effect: Replayed Action"],
    Weather: ["Effect: Storm Weather"],
    Lightning: ["Effect: Drained Power"],
    "Iron Blood": ["Effect: Iron Camouflage"],
    "Rage Field": ["Effect: Rage Field"],
};

/** Always-on rule elements on the ability itself. */
const RULES = {
    Accelerate: [{ key: "FlatModifier", selector: "all-speeds", type: "status", value: 10, label: "Accelerate" }],
    "Time Stop": [
        {
            key: "SpecialResource",
            slug: "time-stop",
            label: "Time Stop charges",
            // (2026-12-07 book: 1 charge, 3 from 5th; charges don't cost Stand Points)
            max: "ternary(gte(@actor.level,5),3,1)",
        },
        { key: "FlatModifier", selector: "initiative", type: "status", value: 1, predicate: [{ gte: ["self:level", 5] }], label: "Time Stop" },
    ],
    "Time Skip": [{ key: "RollTwice", selector: "initiative", keep: "higher", predicate: [{ gte: ["self:level", 5] }] }],
    // (0.5.2) start-of-turn upkeep, as the book has it: temporary Hit Points that refill rather than stack (Air Shots' 4 HP of
    // healing is applied by scripts/automation.js at the start of the user's turn, since PF2e's FastHealing only posts the roll)
    "Air Shots": [
        { key: "Resistance", type: "physical", value: "ternary(gte(@actor.level,13),3,ternary(gte(@actor.level,5),2,1))" },
    ],
    "Still Rain": [{ key: "TempHP", value: "@actor.level", events: { onCreate: true, onTurnStart: true } }],
    "Devouring Flesh": [{ key: "TempHP", value: 8, events: { onCreate: true, onTurnStart: true } }],
    "Ice Armor": [{ key: "TempHP", value: "ternary(lt(@actor.level,5),3,7+floor(@actor.level/4))", events: { onCreate: true, onTurnStart: true } }],
    "Iron Blood": [{ key: "TempHP", value: 3, events: { onCreate: true, onTurnStart: true } }],
    "Rage Field": [{ key: "TempHP", value: "ternary(gte(@actor.level,9),2,1)", events: { onCreate: true, onTurnStart: true }, predicate: [{ gte: ["self:level", 5] }] }],
    "Scent Tracking": [{ key: "FlatModifier", selector: "survival", type: "circumstance", value: 2, predicate: ["action:track"], label: "Scent Tracking" }],
};

/** Reactions an ability grants as their own action items (2026-11-27: Invisible Dead's Rise). */
const REACTIONS = {
    // (2026-12-07: Life-Giving's Leap In and Invisible Dead's Rise are no longer in the final texts.)
};

/** Damage type for D and S when the step doesn't name one. */
const DAMAGE_TYPE = { Flame: "fire", Ice: "cold", "Air Shots": "bludgeoning", "Melting Dart": "acid", Spin: "piercing", Lightning: "electricity", "Iron Blood": "slashing", Virus: "poison", };

/** Abilities only one stand type can take (Cole's pick). */
const LOCKED = {
    // (2026-11-27: the four type-locked abilities opened to every stand type; each says how an automatic or integrated stand plays it.)
    // (2026-12-08 Cole: the variant types' exclusives)
    "Speed Eater": "Suicidal",
    "House Rules": "Useless",
};

function parse() {
    const md = fs.readFileSync(new URL("./stand-abilities.md", import.meta.url), "utf8");
    const out = [];
    let theme = null;
    for (const block of md.split(/^(?=##+ )/m)) {
        const head = block.match(/^(##+) (.+)$/m);
        if (!head) continue;
        if (head[1] === "##") {
            theme = head[2].trim();
            continue;
        }
        const name = head[2].trim();
        const body = block.slice(head[0].length).trim();
        const [first, ...rest] = body.split("\n");
        out.push({ name, theme, intro: first.trim(), steps: rest.join("\n").trim() });
    }
    return out;
}

export function standAbilities() {
    const granted = [];
    const items = parse().map((a) => {
        const lock = LOCKED[a.name];
        const themeSlug = slugify(a.theme);
        const effects = EFFECTS[a.name] ?? [];
        const description = [
            `<p><em>${enrichLine(a.intro)}</em></p>`,
            `<p><strong>Theme</strong> ${a.theme}${lock ? ` · <strong>Stand type</strong> ${lock} only` : ""}</p><hr />`,
            enrichBlock(a.steps, { type: DAMAGE_TYPE[a.name] }),
            effects.length ? `<hr /><p><strong>Effects</strong> ${effects.map(effectLink).join(", ")}</p>` : "",
            `<p><em>Defaults: Stand, Occult and Concentrate traits; a surge costs 1 Stand Point and 2 actions unless listed; ranges are measured from your stand; untyped damage is force; saves use your stand DC. A minion an ability makes, unless it says otherwise, is a creature of your level – 2 built with GM Core's Low numbers (Building Creatures), with the minion trait.</em></p>`,
        ].join("\n");
        return feat(P, {
            name: a.name,
            traits: ["stand"],
            tags: ["stand-ability", `stand-theme-${themeSlug}`, ...(lock ? [`stand-only-${lock}`] : [])],
            prerequisites: lock ? [`${lock} stand`] : [],
            img: "icons/magic/symbols/runes-star-pentagon-blue.webp",
            description,
            rules: [...(RULES[a.name] ?? []), ...(REACTIONS[a.name] ?? []).map((r) => ({ key: "GrantItem", uuid: uuidFor(P, slugify(r.name)) }))],
            flags: { theme: a.theme },
        });
    });
    for (const [owner, list] of Object.entries(REACTIONS))
        for (const r of list)
            granted.push(action(P, { ...r, actionType: "reaction", actions: null, img: "icons/magic/death/hand-undead-skeleton-fire-green.webp", tags: ["stand-ability-action"], flags: { grantedBy: owner } }));
    return [...items, ...granted];
}

export { P as ABILITIES_PACK };
