// (0.5.12, Cole 12-08 "Add a journal to the stand module for looking up stand abilities and types") A compendium journal
// for players and GMs: "Stand Abilities" (an index by theme, then one page per ability, A to Z) and "Stand Types" (an index,
// then one page per type). Ability pages print the book's player-facing text (content/publish/out-*.md), so dice are written
// out per level and need no actor; each page links the item to drag onto a character.
import fs from "node:fs";
import { MODULE_ID, idFor, uuidFor, slugify } from "../tools/lib/items.mjs";
import { enrichBlock } from "../tools/lib/enrich.mjs";

const PACK = "stand-journal";
const GLYPH = { "one-action": "1", "two-actions": "2", "three-actions": "3", reaction: "R", "free-action": "F" };
const glyphs = (html) => html.replace(/\[(one-action|two-actions|three-actions|reaction|free-action)\]/g, (_m, t) => `<span class="action-glyph">${GLYPH[t]}</span>`);
const pageUuid = (entry, page) => `Compendium.${MODULE_ID}.${PACK}.JournalEntry.${idFor(PACK, entry)}.JournalEntryPage.${idFor(PACK, `${entry}/${page}`)}`;

// Item text written for an actor (level formulas) read as plain words in a journal.
const LEVEL_DICE = [
    [/@Damage\[\(1\+floor\(\(@actor\.level - 1\)\/4\)\)d6\[(\w+)\]\]/g, "1d6 $1 (+1d6 at 5th level and every 4 levels after)"],
    [/@Damage\[\(2\*ceil\(@actor\.level\/2\)\)d6\[(\w+)\]\]/g, "2d6 $1 (+2d6 at 3rd level and every 2 levels after)"],
    [/@Damage\[\(ceil\(@actor\.level\/2\)\)d6\[(\w+)\]\]/g, "1d6 $1 (+1d6 at 3rd level and every 2 levels after)"],
];
function plainLevels(html) {
    for (const [re, text] of LEVEL_DICE) html = html.replace(re, text);
    return html;
}

function readPublished() {
    const dir = new URL("./publish/", import.meta.url);
    const out = new Map();
    for (const f of fs.readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f)).sort()) {
        const md = fs.readFileSync(new URL(f, dir), "utf8");
        const theme = (md.match(/^## (.+)$/m) ?? [])[1]?.trim();
        for (const block of md.split(/^(?=### )/m).slice(1)) {
            const name = block.match(/^### (.+)$/m)[1].trim();
            out.set(name, { theme, body: block.replace(/^### .+\n/, "").trim() });
        }
    }
    return out;
}

function readSources(pack) {
    const dir = new URL(`../packs/_source/${pack}/`, import.meta.url);
    return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir), "utf8")));
}

// In a journal there's no stand DC to read (it would show "DC 0"), so saves roll with no DC: the GM sets it.
const noStandDc = (html) => html.replace(/(@Check\[[^\]]*?)\|against:stand/g, "$1");

function page(entry, name, content, sort) {
    content = noStandDc(content);
    const _id = idFor(PACK, `${entry}/${slugify(name)}`);
    const eid = idFor(PACK, entry);
    return {
        _id,
        _key: `!journal.pages!${eid}.${_id}`,
        name,
        type: "text",
        title: { show: true, level: 1 },
        text: { content, format: 1 },
        sort,
        ownership: { default: -1 },
        flags: {},
        system: {},
    };
}

function journal(slug, name, pages, sort) {
    const _id = idFor(PACK, slug);
    return [{ _id, _key: `!journal!${_id}`, name, pages: pages.map((p) => p._id), folder: null, sort, ownership: { default: 0 }, flags: {} }, ...pages];
}

function abilitiesJournal() {
    const E = "stand-abilities";
    const pub = readPublished();
    const items = readSources("stand-abilities").filter((d) => d.type === "feat" && d.system.traits.otherTags?.includes("stand-ability"));
    const THEME_TAG = (d) => (d.system.traits.otherTags.find((t) => t.startsWith("stand-theme-")) ?? "").replace("stand-theme-", "");
    const rows = items.map((d) => {
        const p = pub.get(d.name);
        const theme = p?.theme ?? (d.system.description.value.match(/<strong>Theme<\/strong> ([^<]+)/) ?? [])[1]?.trim() ?? THEME_TAG(d);
        const tagline = (p?.body.split("\n")[0] ?? (d.system.description.value.match(/<p><em>(.*?)<\/em><\/p>/) ?? [])[1] ?? "").replace(/<[^>]+>/g, "");
        const link = `<p><em>Stand Ability · Theme: ${theme}</em> · Item: @UUID[${uuidFor("stand-abilities", d.system.slug)}]{${d.name}} (drag it onto a character)</p><hr />`;
        const body = p ? glyphs(enrichBlock(p.body, { damage: false })) : plainLevels(d.system.description.value);
        return { name: d.name, theme, tagline, content: `${link}\n${body}` };
    });
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const themes = [...new Set(rows.map((r) => r.theme))].sort();
    const index = [
        "<p>Every Stand Ability, one page each (A to Z in the page list; use the journal's page search to find one by name). Each page has the ability's full text and a link to its item.</p>",
        ...themes.map((t) => `<h2>${t}</h2><ul>${rows.filter((r) => r.theme === t).map((r) => `<li>@UUID[${pageUuid(E, slugify(r.name))}]{${r.name}}: ${r.tagline}</li>`).join("")}</ul>`),
    ].join("\n");
    const pages = [page(E, "Index by Theme", index, 0), ...rows.map((r, i) => page(E, r.name, r.content, (i + 1) * 100))];
    return journal(E, "Stand Abilities", pages, 100);
}

function typesJournal() {
    const E = "stand-types";
    const ORDER = ["Close-Range Power Stand", "Long-Range Stand", "Automatic Stand", "Colony Stand", "Bound Stand", "Integrated Stand", "Evolving Stand", "Suicidal Stand", "Useless Stand"];
    const types = readSources("stand-features")
        .filter((d) => d.system.traits.otherTags?.includes("stand-type"))
        .sort((a, b) => (ORDER.indexOf(a.name) + 99) % 99 - (ORDER.indexOf(b.name) + 99) % 99 || a.name.localeCompare(b.name));
    const pickIf = (html) => ((html.match(/<strong>Pick this if<\/strong>([^<]*)/) ?? [])[1] ?? "").trim();
    const index = [
        "<p>Every stand type, one page each: its size, attributes, grades, what it does at each level and its actions. Each page links the type's item.</p>",
        `<table><thead><tr><th>Type</th><th>Pick this if</th></tr></thead><tbody>${types.map((t) => `<tr><td>@UUID[${pageUuid(E, slugify(t.name))}]{${t.name}}</td><td>${pickIf(t.system.description.value)}</td></tr>`).join("")}</tbody></table>`,
    ].join("\n");
    const pages = [
        page(E, "Index", index, 0),
        ...types.map((t, i) => page(E, t.name, `<p><em>Stand type</em> · Item: @UUID[${uuidFor("stand-features", t.system.slug)}]{${t.name}}</p><hr />\n${plainLevels(t.system.description.value)}`, (i + 1) * 100)),
    ];
    return journal(E, "Stand Types", pages, 200);
}

export const standJournal = () => [...abilitiesJournal(), ...typesJournal()];
