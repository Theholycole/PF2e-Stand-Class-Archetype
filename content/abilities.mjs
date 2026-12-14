// Stand Abilities: one class feature per ability, parsed from content/stand-abilities.md. Inline rolls come from
// tools/lib/enrich.mjs; extra rule elements and effect links for some abilities are listed here.
import fs from "node:fs";
import { action, feat, grantAtLevel, slugify, uuidFor } from "../tools/lib/items.mjs";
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
    Weather: ["Effect: Squall"],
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
    "Devouring Flesh": [{ key: "TempHP", value: "max(2,ceil(@actor.level/2))", events: { onCreate: true, onTurnStart: true } }],  // (2026-12-09: half your level rounded up, minimum 2; was 8)
    "Soul Wager": [{ key: "TempHP", value: "@actor.level+3", events: { onCreate: true, onTurnStart: true } }],  // (2026-12-09)
    "Sand Skin": [{ key: "TempHP", value: "@actor.level+1", events: { onCreate: true, onTurnStart: true } }],  // (2026-12-09: while the skin is hard)
    "Ice Armor": [{ key: "TempHP", value: "3+floor(@actor.level/4)*min(1,max(0,@actor.level - 4))", events: { onCreate: true, onTurnStart: true } }],
    "Iron Blood": [{ key: "TempHP", value: 3, events: { onCreate: true, onTurnStart: true } }],
    "Rage Field": [{ key: "TempHP", value: "ternary(gte(@actor.level,9),2,1)", events: { onCreate: true, onTurnStart: true }, predicate: [{ gte: ["self:level", 5] }] }],
    "Gravel Body": [{ key: "TempHP", value: "4+floor(@actor.level/4)", events: { onCreate: true, onTurnStart: true } }],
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

// (0.5.9, Cole 12-08 "Any feature or feat that adds actions should add them to the action tab": every action a Stand Ability
// gives becomes its own action item, granted by the ability at the step's level. Names, costs and text come from the book's
// player-facing rewrites (content/publish/out-*.md, copied from book-review/publish), where each action is written
// "**Name** [one-action] (details): effect". Dice that grow with level become level-scaled inline rolls.)
const TOKEN = { "one-action": ["action", 1], "two-actions": ["action", 2], "three-actions": ["action", 3], reaction: ["reaction", null], "free-action": ["free", null], passive: ["passive", null] };
// (0.5.28, Cole 12-12 "The passives on a stand ability should show in the action tab of the character sheet") "**Name** (passive)" pieces get
// a card too: a passive action item, granted at its step's level like the actions (stand-passives.js lists them on the Actions tab).
const ACTION_RE = /\*\*([^*]+?)\*\* (?:\[(one-action|two-actions|three-actions|reaction|free-action)\]|\((passive)\))/g;
const ord = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const atLv = (l) => `min(1,max(0,@actor.level - ${l - 1}))`;
const DTYPES = "force|fire|cold|electricity|sonic|acid|poison|mental|piercing|slashing|bludgeoning|spirit|vitality|void|healing";
/** "3d6 fire damage (+1d6 at 7th level and every 2 levels after, to 10d6 at 19th)" and "(4d6 at 5th level, 6d6 at 9th and 8d6 at 13th)":
 * the dice count as a formula of the actor's level, so the inline roll is right at every level. */
function scaleDice(text) {
    /** A growth that mixes "+1d6 at 7th level and every 2 levels after" with other steps ("2d4 at 3rd level, +1d4 at 5th level and
     * every 2 levels after", "4d6 at 7th level; from 9th, 10d6, +2d6 at 11th …"): worked out level by level, or null if it doesn't. */
    const mixedSteps = (n, paren) => {
        const STEP = /\+(\d+)d\d+ at (\d+)(?:st|nd|rd|th)(?: level)? and every (\d+) levels? after(?:, to (\d+)d\d+(?: at \d+(?:st|nd|rd|th))?)?|from (\d+)(?:st|nd|rd|th)(?: level)?,?(?: it deals)? (\d+)d\d+|(\d+)d\d+ at (\d+)(?:st|nd|rd|th)/g;
        const steps = [...paren.matchAll(STEP)];
        if (steps.length < 2 || !steps.some((s) => s[1])) return null;
        const at = Array(21).fill(n);
        for (const s of steps) {
            if (s[1]) {
                const [a, l, k] = [s[1], s[2], s[3]].map(Number), cap = s[4] ? Number(s[4]) : Infinity, base = at[l - 1];
                for (let lv = l; lv <= 20; lv++) at[lv] = Math.min(cap, base + a * (Math.floor((lv - l) / k) + 1));
            } else at.fill(Number(s[6] ?? s[7]), Number(s[5] ?? s[8]));
        }
        let count = `${at[1]}`;
        for (let lv = 2; lv <= 20; lv++) if (at[lv] !== at[lv - 1]) count += `${at[lv] > at[lv - 1] ? "+" : "-"}${Math.abs(at[lv] - at[lv - 1])}*${atLv(lv)}`;
        return count;
    };
    return text.replace(/\b(\d+)d(\d+)([^().;:\d]{0,60}?) \(([^()]*\d+d\d+ at \d+(?:st|nd|rd|th)[^()]*)\)/g, (m, n, die, what, paren) => {
        let count = null;
        const mixed = mixedSteps(Number(n), paren);
        const every = !mixed && paren.match(/\+(\d+)d\d+ at (\d+)(?:st|nd|rd|th) level and every (\d+) levels? after(?:, to (\d+)d\d+)?/);
        if (mixed) count = mixed;
        else if (every) {
            const [, a, l, k, cap] = every.map(Number);
            count = `${n}+${a}*max(0,floor((@actor.level - ${l})/${k})+1)`;
            if (cap) count = `min(${cap},${count})`;
        } else {
            const pairs = [...paren.matchAll(/(\d+)d\d+ at (\d+)(?:st|nd|rd|th)/g)].map((p) => [Number(p[1]), Number(p[2])]);
            if (!pairs.length) return m;
            let prev = Number(n);
            count = `${n}`;
            for (const [c, l] of pairs) { if (c !== prev) count += `+${c - prev}*${atLv(l)}`; prev = c; }
        }
        const lasting = what.match(new RegExp(`^ persistent (${DTYPES}|bleed)\\b`));
        const type = (lasting ? `persistent,${lasting[1]}` : null) ?? (what.match(new RegExp(`\\b(${DTYPES})\\b`)) ?? [])[1] ?? (/Hit Points/.test(what) ? "healing" : null);
        const rest = type && type !== "healing" ? what.replace(lasting ? lasting[0] : new RegExp(`^ ${type}`), "") : what;
        // (no label: PF2e shows the dice at the owner's current level)
        const roll = `@Damage[(${count})d${die}${type ? `[${type}]` : ""}]`;
        return `\u0001${roll}\u0001${rest} (${paren})`;
    });
}
function enrichAction(md) {
    const keep = [];
    const held = scaleDice(md).replace(/\u0001([^\u0001]+)\u0001/g, (_m, r) => `ROLLKEEP${keep.push(r) - 1}X`);
    const GLYPH = { "one-action": "1", "two-actions": "2", "three-actions": "3", reaction: "R", "free-action": "F" };
    return enrichBlock(held)
        .replace(/ROLLKEEP(\d+)X/g, (_m, i) => keep[Number(i)])
        .replace(/\[(one-action|two-actions|three-actions|reaction|free-action)\]/g, (_m, t) => `<span class="action-glyph">${GLYPH[t]}</span>`);
}
/** (Cole 12-08 "Delay the Corpse Part passives too") A level-based rule is split in two: the normal one for everyone but a
 * Saint's Corpse Part bearer, and the bearer's copy, read 4 levels lower (max(1, level - 4)): a step's threshold N becomes N + 4,
 * so the 17th-level step's is never reached. */
function corpseSplit(rule) {
    const json = JSON.stringify(rule);
    if (!/@actor\.level|self:level/.test(json)) return [rule];
    const own = { ...rule, predicate: [...(rule.predicate ?? []), { not: "corpse-bearer" }] };
    const late = JSON.parse(json.replace(/@actor\.level/g, "max(1,@actor.level - 4)"));
    late.predicate = [...(late.predicate ?? []).map((p) => JSON.parse(JSON.stringify(p).replace(/\["self:level",(\d+)\]/g, (_m, n) => `["self:level",${Number(n) + 4}]`))), "corpse-bearer"];
    return [own, late];
}
/** The step's action, granted at its level; a Saint's Corpse Part bearer (roll option corpse-bearer) gets it 4 levels late
 * (5th → 9th, 9th → 13th, 13th → 17th) and never the 17th-level step's (Cole 12-08). */
function grantStep(uuid, level) {
    if (level <= 1) return grantAtLevel(uuid, 1);
    const own = { and: [{ not: "corpse-bearer" }, { gte: ["self:level", level] }] };
    const late = level < 17 ? [{ and: ["corpse-bearer", { gte: ["self:level", level + 4] }] }] : [];
    return { key: "GrantItem", uuid, predicate: [{ or: [own, ...late] }], reevaluateOnUpdate: true };
}
function parsePublished() {
    const dir = new URL("./publish/", import.meta.url);
    const out = new Map();
    for (const f of fs.readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f)).sort()) {
        let ability = null, level0 = null, stepLast = null;
        for (const line of fs.readFileSync(new URL(f, dir), "utf8").split("\n")) {
            if (line.startsWith("### ")) { ability = line.slice(4).trim(); out.set(ability, []); level0 = null; continue; }
            const step = line.match(/^- \*\*(\d+):\*\* (.*)$/);
            // (2026-12-09 Cole 19:52Z: an indented line under a step ("  - **Gift** [one-action] …") belongs to that step's level —
            // its actions get cards too; an unindented line or a new heading ends the step)
            const sub = !step && level0 && line.match(/^\s+(?:- )?(.*)$/);
            if (!step && line.trim() && !/^\s/.test(line)) level0 = null;  // (a blank line inside a step keeps it; an unindented line ends it)
            if (!ability || (!step && !sub)) continue;
            const text = step ? step[2] : sub[1], level = step ? Number(step[1]) : level0;
            if (step) { level0 = level; stepLast = null; }
            const hits = [...text.matchAll(ACTION_RE)];
            // (2026-12-09 Cole 21:55Z: an indented line with no action of its own — "Choose one:" options, Scatter's rules — is part of the
            // last action in the same step, so its card carries it, right under the action's own text)
            // (2026-12-09 Cole 22:08Z: only an option block — lines after a text ending in ":" such as "Choose one:" or "While scattered:" —
            // joins the card; an indented line that is a feature of its own, "**Damage Runs Down the Line:** …", stays off it)
            if (!step && !hits.length) { if (stepLast && stepLast.open) stepLast.text += "\n" + text.trim(); continue; }
            let tail = null;
            hits.forEach((h, i) => {
                // (2026-12-09: the action's text runs to the next bold label that starts a new sentence — not to a bold word inside its own
                // sentence, as in Scatter's "until you **Re-form**")
                const rest = text.slice(h.index + h[0].length);
                let end = -1;
                for (const b of rest.matchAll(/\*\*[^*]+?\*\*/g)) if (/[.:;)]\s*$/.test(rest.slice(0, b.index))) { end = b.index; break; }
                const seg = end < 0 ? text.slice(h.index) : text.slice(h.index, h.index + h[0].length + end);
                const entry = { name: h[1].trim(), token: h[2] ?? h[3], level, text: seg.trim() };
                if (end < 0 && !tail) tail = entry;  // the first action that runs to the end of the line takes the indented lines after it
                out.get(ability).push(entry);
            });
            if (step || hits.length) stepLast = tail ?? (step ? null : stepLast);
            if (stepLast) stepLast.open = /:\s*$/.test(stepLast.text);
        }
    }
    return out;
}
/** Abilities with no player-facing rewrite: their actions by hand, in the module's own text. */
const MANUAL_ACTIONS = {
    "Living Graffiti": [
        { name: "Paint Goop", token: "one-action", level: 1, text: "**Paint Goop** [one-action] (1 action): your stand paints a patch of goop, a 10-ft burst within 30 ft of it, for 1 minute (one patch at a time; a new one ends the old one). The patch is difficult terrain. A creature you choose that's in it when you paint it, or that enters it or ends its turn there, takes D acid damage (basic Reflex, once per turn); on a failure it takes a –10-ft status penalty to its Speeds for 1 round, and on a critical failure it's immobilized for 1 round instead." },
        { name: "Electric Goop", token: "two-actions", level: 5, text: "**Electric Goop** [two-actions] (2 actions, 1 Stand Point): electric goop splashes a 10-ft burst within 60 ft: S electricity damage (basic Reflex); on a failure a creature is stunned 1, and on a critical failure stunned 2. Your patch moves there." },
        { name: "Painted Doorway", token: "one-action", level: 17, text: "**Painted Doorway** [one-action] (1 action): paint a doorway within 120 ft of your stand; until the end of your next turn, you and allies adjacent to your stand can Stride into a doorway beside your stand and out of the painted one." },
    ],
};
const PUBLISHED = parsePublished();
function abilityActions(abilityName) {
    const found = MANUAL_ACTIONS[abilityName] ?? PUBLISHED.get(abilityName) ?? [];
    const byName = new Map();
    for (const a of found) {
        if (!byName.has(a.name)) byName.set(a.name, { name: a.name, token: a.token, level: a.level, parts: [] });
        byName.get(a.name).parts.push(a);
    }
    return [...byName.values()].map((a) => {
        const label = a.name === abilityName ? a.name : `${abilityName}: ${a.name}`;
        const [actionType, actions] = TOKEN[a.token];
        const link = `@UUID[${uuidFor(P, slugify(abilityName))}]{${abilityName}}`;
        const body = a.parts.map((p) => `<p><strong>${ord(p.level)} level.</strong></p>\n${MANUAL_ACTIONS[abilityName] ? enrichBlock(p.text, { type: DAMAGE_TYPE[abilityName] }).replace(/\[(one-action|two-actions)\]/g, (_m, t) => `<span class="action-glyph">${t === "one-action" ? 1 : 2}</span>`) : enrichAction(p.text)}`).join("\n");
        return {
            level: a.level,
            item: action(P, {
                name: label,
                slug: slugify(`${abilityName} ${a.name}`),
                actionType,
                actions,
                traits: a.token === "passive" ? ["occult", "stand"] : ["concentrate", "occult", "stand"],
                tags: a.token === "passive" ? ["stand-ability-action", "stand-ability-passive"] : ["stand-ability-action"],
                img: "icons/magic/symbols/runes-star-pentagon-blue.webp",
                description: `<p><em>${a.token === "passive" ? "A passive" : "An action"} from the Stand Ability ${link}, gained at ${ord(a.level)} level.</em></p><hr />\n${body}`,
                flags: { grantedBy: abilityName },
            }),
        };
    });
}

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

/** (2026-12-09, Cole 19:26Z "fix … description mismatches") The player-facing ability text, as the book prints it (content/publish/):
 * the ability item shows this, so its description and its action cards come from one text. */
function publishedBlocks() {
    const dir = new URL("./publish/", import.meta.url);
    const out = new Map();
    for (const f of fs.readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f)).sort()) {
        const md = fs.readFileSync(new URL(f, dir), "utf8");
        for (const m of md.matchAll(/^### (.+)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm)) {
            const body = m[2].trim();
            const [first, ...rest] = body.split("\n");
            out.set(m[1].trim(), { intro: first.trim(), steps: rest.join("\n").trim() });
        }
    }
    return out;
}
const PRINTED = publishedBlocks();

export function standAbilities() {
    const granted = [];
    const items = parse().map((w) => {
        const p = PRINTED.get(w.name);
        const a = p ? { ...w, intro: p.intro, steps: p.steps, printed: true } : w;
        const lock = LOCKED[a.name];
        const acts = abilityActions(a.name);
        granted.push(...acts.map((x) => x.item));
        const themeSlug = slugify(a.theme);
        const effects = EFFECTS[a.name] ?? [];
        const description = [
            `<p><em>${enrichLine(a.intro)}</em></p>`,
            `<p><strong>Theme</strong> ${a.theme}${lock ? ` · <strong>Stand type</strong> ${lock} only` : ""}</p><hr />`,
            a.printed ? enrichAction(a.steps) : enrichBlock(a.steps, { type: DAMAGE_TYPE[a.name] }),
            effects.length ? `<hr /><p><strong>Effects</strong> ${effects.map(effectLink).join(", ")}</p>` : "",
            ...(/see Defaults/.test(a.steps) ? [`<p><em>Control: when an ability lets you control a creature's action, you choose the action, but it can't be obviously self-destructive (the same limit the command spell uses). If the creature has no ally it can Strike, you can have it Strike itself, rolling against its own AC. These effects have the incapacitation trait.</em></p>`] : []),  // (2026-12-14 Cole: lone controlled creature Strikes itself)
            `<p><em>Defaults: Stand, Occult and Concentrate traits; a surge costs 1 Stand Point and 2 actions unless listed; ranges are measured from your stand; untyped damage is force; saves use your stand DC. A minion an ability makes, unless it says otherwise, is a creature of your level – 2 built with GM Core's Low numbers (Building Creatures), with the minion trait.</em></p>`,
        ].join("\n");
        return feat(P, {
            name: a.name,
            traits: ["stand"],
            tags: ["stand-ability", `stand-theme-${themeSlug}`, ...(lock ? [`stand-only-${lock}`] : [])],
            prerequisites: lock ? [`${lock} stand`] : [],
            img: "icons/magic/symbols/runes-star-pentagon-blue.webp",
            description,
            rules: [
                ...(RULES[a.name] ?? []).flatMap(corpseSplit),
                ...(REACTIONS[a.name] ?? []).map((r) => ({ key: "GrantItem", uuid: uuidFor(P, slugify(r.name)) })),
                ...acts.map((x) => grantStep(uuidFor(P, x.item.system.slug), x.level)),
            ],
            flags: { theme: a.theme },
        });
    });
    for (const [owner, list] of Object.entries(REACTIONS))
        for (const r of list)
            granted.push(action(P, { ...r, actionType: "reaction", actions: null, img: "icons/magic/death/hand-undead-skeleton-fire-green.webp", tags: ["stand-ability-action"], flags: { grantedBy: owner } }));
    return [...items, ...granted];
}

export { P as ABILITIES_PACK };
