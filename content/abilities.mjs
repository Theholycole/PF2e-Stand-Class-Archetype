// Stand Abilities: one class feature per ability, parsed from content/stand-abilities.md. Inline rolls come from
// tools/lib/enrich.mjs; extra rule elements and effect links for some abilities are listed here.
import fs from "node:fs";
import { action, feat, grantAtLevel, slugify, uuidFor } from "../tools/lib/items.mjs";
import { enrichBlock, enrichLine } from "../tools/lib/enrich.mjs";
import { atLv, scaleDice } from "../tools/lib/scale-dice.mjs";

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

/** (12-17 book) A level step table [[level, value], …] as a formula of the actor's level. */
const steps = (rows) => rows.slice(1).reduce((f, [l, v], i) => `${f}${v >= rows[i][1] ? "+" : "-"}${Math.abs(v - rows[i][1])}*${atLv(l)}`, `${rows[0][1]}`);

/** Always-on rule elements on the ability itself. */
const RULES = {
    Accelerate: [{ key: "FlatModifier", selector: "all-speeds", type: "status", value: 10, label: "Accelerate" }],
    "Time Stop": [
        {
            key: "SpecialResource",
            slug: "time-stop",
            label: "Time Stop charges",
            // (12-17 book: 1 charge, 2 from 13th; charges don't cost Stand Points)
            max: "ternary(gte(@actor.level,13),2,1)",
        },
        { key: "FlatModifier", selector: "initiative", type: "status", value: 1, predicate: [{ gte: ["self:level", 5] }], label: "Time Stop" },
    ],
    "Time Skip": [{ key: "RollTwice", selector: "initiative", keep: "higher", predicate: [{ gte: ["self:level", 5] }] }],
    // (0.5.2) start-of-turn upkeep, as the book has it: temporary Hit Points that refill rather than stack
    "Air Shots": [
        { key: "Resistance", type: "physical", value: "ternary(gte(@actor.level,13),3,ternary(gte(@actor.level,5),2,1))" },
    ],
    // (12-17 book) temporary HP step tables
    "Still Rain": [{ key: "TempHP", value: steps([[1, 1], [5, 3], [9, 4], [14, 5], [15, 6], [16, 7], [18, 8], [20, 9]]), events: { onCreate: true, onTurnStart: true } }],
    "Devouring Flesh": [{ key: "TempHP", value: steps([[1, 2], [13, 5]]), events: { onCreate: true, onTurnStart: true } }],
    "Soul Wager": [{ key: "TempHP", value: `${steps([[1, 4], [2, 5], [4, 6], [8, 7], [14, 9], [15, 12], [16, 15]])}+max(0,@actor.level - 15)*${atLv(17)}`, events: { onCreate: true, onTurnStart: true } }],  // level from 17th
    "Sand Skin": [{ key: "TempHP", value: `${steps([[1, 2], [6, 3], [10, 4], [11, 5], [13, 6], [14, 7], [16, 8]])}+max(0,@actor.level - 16)`, events: { onCreate: true, onTurnStart: true } }],  // then level − 8
    "Ice Armor": [{ key: "TempHP", value: steps([[1, 1], [13, 2], [17, 5], [20, 6]]), events: { onCreate: true, onTurnStart: true } }],
    "Iron Blood": [{ key: "TempHP", value: steps([[1, 1], [10, 2], [12, 3], [13, 4], [15, 5], [17, 6]]), events: { onCreate: true, onTurnStart: true } }],
    "Rage Field": [{ key: "TempHP", value: "ternary(gte(@actor.level,9),2,1)", events: { onCreate: true, onTurnStart: true }, predicate: [{ gte: ["self:level", 5] }] }],
    "Gravel Body": [{ key: "TempHP", value: `2+${atLv(5)}+${atLv(10)}+${atLv(15)}+${atLv(20)}`, events: { onCreate: true, onTurnStart: true } }],  // (12-17 book)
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
const CONTINUES = new Set(["Close Repair"]);
const ord = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
function enrichAction(md, ability = null) {
    const keep = [];
    // (12-17 book) the dice scaling lives in tools/lib/scale-dice.mjs, with per-ability tables
    const held = scaleDice(md, ability).replace(/\u0001([^\u0001]+)\u0001/g, (_m, r) => `ROLLKEEP${keep.push(r) - 1}X`);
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
/** (round 30) passives that change an earlier action's rules, keyed by ability: they print on that action's card at their level too. */
const UPGRADE_PASSIVES = { "Paper Seal": { "Out of Combat": "Fold Away" }, "Shadow Pull": { "Longer Unconsciousness": "Tear Out the Soul" } };
function parsePublished() {
    const dir = new URL("./publish/", import.meta.url);
    const out = new Map();
    for (const f of fs.readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f)).sort()) {
        let ability = null, level0 = null, stepLast = null, stepUp = null;
        for (const line of fs.readFileSync(new URL(f, dir), "utf8").split("\n")) {
            if (line.startsWith("### ")) { ability = line.slice(4).trim(); out.set(ability, []); level0 = null; continue; }
            const step = line.match(/^- \*\*(\d+):\*\* (.*)$/);
            // (2026-12-09 Cole 19:52Z: an indented line under a step ("  - **Gift** [one-action] …") belongs to that step's level —
            // its actions get cards too; an unindented line or a new heading ends the step)
            const sub = !step && level0 && line.match(/^\s+(?:- )?(.*)$/);
            if (!step && line.trim() && !/^\s/.test(line)) level0 = null;  // (a blank line inside a step keeps it; an unindented line ends it)
            if (!ability || (!step && !sub)) continue;
            const text = step ? step[2] : sub[1], level = step ? Number(step[1]) : level0;
            if (step) { level0 = level; stepLast = null; stepUp = null; }
            const hits = [...text.matchAll(ACTION_RE)];
            // (2026-12-09 Cole 21:55Z: an indented line with no action of its own — "Choose one:" options, Scatter's rules — is part of the
            // last action in the same step, so its card carries it, right under the action's own text)
            // (2026-12-09 Cole 22:08Z: only an option block — lines after a text ending in ":" such as "Choose one:" or "While scattered:" —
            // joins the card; an indented line that is a feature of its own, "**Damage Runs Down the Line:** …", stays off it)
            if (!step && !hits.length) { if (stepLast && stepLast.open) stepLast.text += "\n" + text.trim(); continue; }
            // (round 30, Astra round 29) a later step that upgrades an earlier action of this ability ("**17:** Fold Away can seal up to
            // three creatures.") goes on that action's card too, with the passives in the same step (its out-of-combat duration)
            if (step && !hits.length) {
                // (round 31, Astra round 30) the action may be named anywhere in the line ("A creature that critically fails against
                // Tighten the Lock is also slowed 1"); a line that changes the ability's range ("Your range becomes 60 feet") changes every
                // earlier action's
                const earlier = [...new Map(out.get(ability).filter((e) => e.token !== "passive").map((e) => [e.name, e])).values()];
                // (round 32) a "Surge: Absolute Fix" action is printed as "Absolute Fix" in later lines: match the name without the prefix too
                const names = earlier.flatMap((e) => [...new Set([e.name, e.name.replace(/^Surge:\s*/, "")])].map((n) => ({ e, n }))).sort((x, y) => y.n.length - x.n.length);
                // the upgrade text only: a bold label after it starts a feature of its own (Age an Object, a passive)
                const cut = text.search(/(?<=[.:;)])\s+\*\*/);
                const body = (cut < 0 ? text : text.slice(0, cut)).trim();
                // the actions a sentence names, longest names first, each occurrence masked ("Lock" isn't found inside "Tighten the Lock").
                // A name inside a bold label is a feature of its own (Seal a Willing Creature); "as with Take a Scrap" and "any normal Fix
                // save" only compare.
                const namedIn = (sentence) => {
                    let rest = sentence.replace(/\*\*[^*]+\*\*/g, (m) => "\u0000".repeat(m.length)).replace(/\b(?:as with|(?:any )?normal) [^,.;]+/g, (m) => "\u0000".repeat(m.length));
                    const found = [];
                    for (const { e, n } of names) {
                        const re = new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, "g");
                        if (re.test(rest)) { if (!found.includes(e)) found.push(e); rest = rest.replace(re, (m, pre) => pre + "\u0000".repeat(m.length - pre.length)); }
                    }
                    return found;
                };
                // (round 32, Astra round 31) each sentence goes to the actions it names; a sentence naming none belongs with the one before
                // it. Aging's "…against Withering Grip is enfeebled 1… Against non-allies, Aging Gas now inflicts…" splits between the two.
                // Sentences before the first name are the setting of what follows (Vine Divination's "A Spirit Picture can be a live
                // window…"); a sentence opening "This/That/It…" keeps the sentence it refers to (Cursed Wealth's "This does not remove the
                // save against Crushing Wealth").
                const parts = new Map();
                let cur = [], prev = null;
                const lead = [];
                for (const sentence of body.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
                    const found = namedIn(sentence);
                    if (found.length) {
                        for (const e of found) if (!parts.has(e)) parts.set(e, [...lead, ...(prev && !lead.includes(prev) && /^(?:This|That|These|It)\b/.test(sentence) ? [prev] : [])]);
                        cur = found;
                    }
                    if (!cur.length) lead.push(sentence);
                    // "Each use leaves you prone…" after a sentence about one of them: every action the line has named
                    const to = !found.length && /^(?:Each use|Either|Both)\b/.test(sentence) ? [...parts.keys()] : cur;
                    for (const e of to) parts.set(e, [...parts.get(e), sentence]);
                    prev = sentence;
                }
                // a line that opens with a bold label is a feature of its own (Flame Vigil), not an upgrade; "Your range becomes …" is every
                // earlier action's
                if (!parts.size && /^Your range becomes\b/.test(body)) for (const e of earlier) parts.set(e, [body]);
                const ups = /^\*\*/.test(text) ? [] : [...parts.keys()];
                if (ups.length) { for (const up of ups) { const entry = { name: up.name, token: up.token, level, text: parts.get(up).join(" "), upgrade: true }; out.get(ability).push(entry); stepUp ??= entry; } continue; }
            }
            // a passive in that step that changes the same action (UPGRADE_PASSIVES) joins it; other passives keep only their own card
            for (const h of hits) if (h[3] === "passive" && stepUp && stepUp.level === level && UPGRADE_PASSIVES[ability]?.[h[1].trim()] === stepUp.name) stepUp.text += " " + text.slice(h.index).trim();
            // (round 34) such a passive in a step with no other line for that action (Longer Unconsciousness at 17th) is that action's
            // upgrade at that level by itself
            for (const h of hits) {
                const target = h[3] === "passive" ? UPGRADE_PASSIVES[ability]?.[h[1].trim()] : null;
                if (!target || (stepUp && stepUp.level === level && stepUp.name === target)) continue;
                const act = out.get(ability)?.find((e) => e.name === target && !e.upgrade);
                if (act) out.get(ability).push({ name: act.name, token: act.token, level, text: text.slice(h.index).trim(), upgrade: true });
            }
            let tail = null;
            hits.forEach((h, i) => {
                // (2026-12-09: the action's text runs to the next bold label that starts a new sentence — not to a bold word inside its own
                // sentence, as in Scatter's "until you **Re-form**")
                const rest = text.slice(h.index + h[0].length);
                let end = -1;
                // (12-19, Astra/crew review) a bold label that is part of the action's own options stays on its card (Surge's Close Repair)
                for (const b of rest.matchAll(/\*\*([^*]+?)\*\*/g)) if (/[.:;)]\s*$/.test(rest.slice(0, b.index)) && !CONTINUES.has(b[1].replace(/[.:]\s*$/, ""))) { end = b.index; break; }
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
const MANUAL_ACTIONS = {};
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
        const body = a.parts.map((p) => `<p><strong>${ord(p.level)} level.</strong></p>\n${MANUAL_ACTIONS[abilityName] ? enrichBlock(p.text, { type: DAMAGE_TYPE[abilityName] }).replace(/\[(one-action|two-actions)\]/g, (_m, t) => `<span class="action-glyph">${t === "one-action" ? 1 : 2}</span>`) : enrichAction(p.text, abilityName)}`).join("\n");
        // (12-19, Astra round 4) the action has the trait when every save it rolls has it (markIncap gives each save its own)
        const saves = body.match(/@Check\[(?:fortitude|reflex|will)\|[^\]]*\]/g) ?? [];
        // …or its own cost line says so (an action with no save, like Rewrite Pages, keeps the trait too)
        const costIncap = a.parts.some((p) => /\bincapacitation\b/i.test((p.text.match(/^(?:\*\*[^*]+\*\*\s*)?(?:\[[^\]]+\]\s*)?\(([^()]*)\)/) ?? [])[1] ?? ""));
        const incap = costIncap || (saves.length > 0 && saves.every((c) => /traits:[^|\]]*\bincapacitation\b/.test(c)));
        return {
            level: a.level,
            item: action(P, {
                name: label,
                slug: slugify(`${abilityName} ${a.name}`),
                actionType,
                actions,
                traits: [...(a.token === "passive" ? ["occult", "stand"] : ["concentrate", "occult", "stand"]), ...(incap ? ["incapacitation"] : [])],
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
            a.printed ? enrichAction(a.steps, a.name) : enrichBlock(a.steps, { type: DAMAGE_TYPE[a.name] }),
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
