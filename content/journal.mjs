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
        // the first line: "From X · what it does" (or "From X · Price: …", cut to "From X")
        const tagline = (p?.body.split("\n")[0] ?? (d.system.description.value.match(/<p><em>(.*?)<\/em><\/p>/) ?? [])[1] ?? "")
            .replace(/<[^>]+>/g, "").replace(/ · (\*\*)?Price:?.*$/, "").replace(/\*\*?([^*]+)\*\*?/g, "$1");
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
    // (Cole 12-08) indexes by combat and out-of-combat tier, from the book's Chapter 3 tier tables (content/book/tiers.json,
    // out-of-combat tier per ability; the combat tier is its inverse)
    const TIER = JSON.parse(fs.readFileSync(new URL("./book/tiers.json", import.meta.url), "utf8"));
    const INV = { S: "C", A: "B", B: "A", C: "S" };
    const OOC = { S: "Solves whole scenes: hidden rooms, invisibility, frozen time, reading minds. Useful almost every session, often at will.",
        A: "Strong, common tricks that need some setup or fit a narrower problem: travel, sealing, second chances.",
        B: "Situational tools: handy in the right scene, but mostly made for fights.", C: "Almost only for fighting." };
    const CB = { S: "The hardest hitters and strongest controllers in a fight.", A: "Strong in a fight.", B: "Solid in a fight, with more of their strength outside it.",
        C: "The lightest in a fight; their strength is outside it." };
    const tierIntro = "<p>Every Stand Ability has two tiers, from S (most) to C (least). Its <strong>out-of-combat tier</strong> says how much it does while exploring, in social scenes and in downtime; its <strong>combat tier</strong> says how much it does in a fight. The two are inverse: an S-tier out-of-combat ability is a C-tier combat ability, A pairs with B, B with A, and C with S. Every ability is about as useful over a whole adventure; they differ in when they shine.</p>";
    const tierPage = (label, key, txt) => [tierIntro, ...["S", "A", "B", "C"].map((t) => {
        const list = rows.filter((r) => key(r.name) === t);
        return `<h2>${label} ${t}</h2><p><em>${txt[t]}</em></p><ul>${list.map((r) => `<li>@UUID[${pageUuid(E, slugify(r.name))}]{${r.name}} (${r.theme}): ${r.tagline}</li>`).join("")}</ul>`;
    }), ...(rows.some((r) => !TIER[r.name]) ? [`<p><em>Not in the tier tables:</em> ${rows.filter((r) => !TIER[r.name]).map((r) => `@UUID[${pageUuid(E, slugify(r.name))}]{${r.name}}`).join(", ")}.</p>`] : [])].join("\n");
    const pages = [
        page(E, "Index by Theme", index, 0),
        page(E, "Index by Combat Tier", tierPage("Combat tier", (n) => TIER[n] && INV[TIER[n]], CB), 10),
        page(E, "Index by Out-of-Combat Tier", tierPage("Out-of-combat tier", (n) => TIER[n], OOC), 20),
        ...rows.map((r, i) => page(E, r.name, r.content, (i + 1) * 100)),
    ];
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


// (0.5.12, Cole 12-08 "put all the stand class archetype features in the journal too and go over what the grades mean") The
// "Stand User" journal: the class archetype from the book's Chapter 1 (content/book/ch1-extras.md, a copy of the book source),
// a page on grades, and one page per class feature, type feature and type action. Feats are left out (Foundry searches them).
function bookSections() {
    const md = fs.readFileSync(new URL("./book/ch1-extras.md", import.meta.url), "utf8");
    const out = new Map();
    for (const block of md.split(/^(?=## )/m).slice(1)) out.set(block.match(/^## (.+)$/m)[1].trim(), block.replace(/^## .+\n/, "").trim());
    return out;
}
const inline = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/&lt;br&gt;/g, "<br>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");
/** Book markdown with tables, lists and bold headings → journal HTML. */
function mdToHtml(md) {
    const out = [];
    let table = null, list = null;
    const flush = () => {
        if (table) out.push(`<table><thead><tr>${table[0].map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${table.slice(2).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`), (table = null);
        if (list) out.push(`<ul>${list.join("")}</ul>`), (list = null);
    };
    for (const line of md.split("\n")) {
        const l = line.trim();
        if (l.startsWith("|")) { if (list) flush(); (table ??= []).push(l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim())); continue; }
        if (table) flush();
        if (!l) { flush(); continue; }
        const num = l.match(/^\d+\. (.*)$/);
        if (l.startsWith("- ") || num) { (list ??= []).push(`<li>${inline(num ? num[1] : l.slice(2))}</li>`); continue; }
        flush();
        const h = l.match(/^\*\*([^*]+)\*\*$/);
        out.push(h ? `<h3>${inline(h[1])}</h3>` : `<p>${inline(l)}</p>`);
    }
    flush();
    return out.join("\n");
}

function standUserJournal() {
    const E = "stand-user";
    const book = bookSections();
    const sec = (name) => `<h2>${name}</h2>\n${mdToHtml(book.get(name) ?? "")}`;
    const features = readSources("stand-features");
    const byId = new Map(features.map((d) => [d._id, d]));
    const link = (d) => `@UUID[${uuidFor("stand-features", d.system.slug)}]{${d.name}}`;
    const lvl = (d) => d.system.level?.value;
    const ord = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

    const overview = [
        "<p>The Stand User is a summoner class archetype: your eidolon is a stand. This journal covers the class archetype, what the grades mean, and every class and type feature. Stand Abilities and stand types have their own journals; feats are in the Stand Feats compendium.</p>",
        sec("Class Archetype Rules"), sec("Power Has a Price"), sec("Stand User Progression"), sec("Summoner Feats and Stands"), sec("Type Features and Expert Stand"), sec("Stand Types: Common Rules"),
        "<p>Beyond the seven stand types there are two variant types, Suicidal and Useless (see the Stand Types journal).</p>",
    ].join("\n");
    // (Cole 12-08 "a page on what grades A to E mean for each stat") one section per stat, A to E, from the book's grade rules
    const STATS = [
        ["Power", "How hard your stand hits: it steps the die of its primary attack.", ["The primary attack's damage die is one size larger.", "No change.", "No change.", "The primary attack's damage die is one size smaller.", "The primary attack's damage die is one size smaller."],
            "A close-range stand counts its Power one step lower beyond 10 feet of you."],
        ["Speed", "How fast your stand reacts and moves: your initiative and the stand's Speed (25 feet base).", ["+2 to your initiative; the stand's Speed is 35 feet.", "+1 to your initiative; the stand's Speed is 30 feet.", "No initiative change; Speed 25 feet.", "−1 to your initiative; Speed 25 feet.", "−2 to your initiative; Speed 25 feet."], ""],
        ["Range", "How far your stand can go from you (its tether). Forced beyond it, the stand unmanifests.", ["1 mile.", "500 feet.", "100 feet.", "30 feet.", "10 feet."], ""],
        ["Durability", "How tough your stand is: its AC, its ghostly resistance, and its guard (a circumstance bonus to your AC while it's adjacent to you; a merged or held stand counts as adjacent).", ["Stand AC +2, ghostly resistance +2, guard +2.", "Stand AC +1, ghostly resistance +1, guard +1.", "No change, no guard.", "Stand AC −1.", "Stand AC −2."], ""],
        ["Precision", "How accurate your stand is: its Strikes and your stand DC.", ["+1 to the stand's Strikes and your stand DC.", "+0.", "+0.", "+0.", "−1 to the stand's Strikes and your stand DC."], ""],
        ["Potential", "How much your stand can grow: bonus evolution feats (each must be one you could take at the level you gain it).", ["Two bonus evolution feats at 1st level.", "One bonus evolution feat at 1st level and one at 11th.", "One bonus evolution feat at 1st level.", "One bonus evolution feat at 11th level.", "No bonus evolution feats."], ""],
    ];
    const gradeIntro = "<p>A stand has six stats, each graded from A (best) to E. At creation you give it one A, one B, two C, one D and one E, within the limits of its type (below). The stand builder (on Manifest Stand) applies every grade to the stand's actor for you.</p>";
    const perStat = STATS.map(([stat, what, g, note]) => `<h2>${stat}</h2><p>${what}</p><table><thead><tr><th>Grade</th><th>Effect</th></tr></thead><tbody>${g.map((e, i) => `<tr><td><strong>${"ABCDE"[i]}</strong></td><td>${e}</td></tr>`).join("")}</tbody></table>${note ? `<p>${note}</p>` : ""}`).join("\n");
    const grades = [gradeIntro, perStat, `<h2>Grade limits by type and attack forms</h2>`, mdToHtml(book.get("Stand Attacks and Grade Effects") ?? "")].join("\n");

    // class features, in the order a Stand User meets them
    const CORE = ["stand-eidolon", "stand-user", "manifest-stand", "ghostly-stand-body", "stand-transcendence", "stand-instinct"];
    const core = CORE.map((s) => features.find((d) => d.system.slug === s && d.type !== "class")).filter(Boolean);
    const corePage = (d) => {
        const note = d.system.slug === "stand-user" ? "Class feature (standalone, for older characters; new characters take Stand Eidolon)" : d.type === "action" ? "Class action" : `Class feature${lvl(d) ? `, ${ord(lvl(d))} level` : ""}`;
        return [d.system.slug === "stand-user" ? "Stand User (feature)" : d.name, `<p><em>${note}</em> · Item: ${link(d)}</p><hr />\n${plainLevels(d.system.description.value)}`];
    };

    // type features and actions, grouped by type in type order
    const ORDER = ["Close-Range Power Stand", "Long-Range Stand", "Automatic Stand", "Colony Stand", "Bound Stand", "Integrated Stand", "Evolving Stand", "Suicidal Stand", "Useless Stand"];
    const types = features.filter((d) => d.system.traits.otherTags?.includes("stand-type")).sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name));
    const seen = new Set([...core.map((d) => d._id), ...types.map((d) => d._id)]);
    const typePages = [];
    for (const t of types) {
        const ids = [...t.system.rules.filter((r) => r.key === "GrantItem").map((r) => r.uuid?.split(".").pop()),
            ...[...t.system.description.value.matchAll(/stand-features\.Item\.(\w{16})/g)].map((m) => m[1])];
        // plus actions linked from those features' text (Detach Sub-Stand from Many Hands)
        for (const id of [...ids]) for (const m of (byId.get(id)?.system.description.value ?? "").matchAll(/stand-features\.Item\.(\w{16})/g)) ids.push(m[1]);
        const mine = [...new Set(ids)].map((id) => byId.get(id)).filter((d) => d && !seen.has(d._id));
        // an action that shares its name with the feature that grants it is shown on the feature's page
        const featNames = new Set(mine.filter((d) => d.type === "feat").map((d) => d.name));
        for (const d of mine.sort((a, b) => (a.type === "action") - (b.type === "action") || (lvl(a) ?? 0) - (lvl(b) ?? 0))) {
            seen.add(d._id);
            if (d.type === "action" && featNames.has(d.name)) continue;
            const kind = d.type === "action" ? `${t.name} action` : `${t.name} feature${lvl(d) ? `, ${ord(lvl(d))} level` : ""}`;
            const twin = d.type === "feat" ? mine.find((a) => a.type === "action" && a.name === d.name) : null;
            const body = plainLevels(d.system.description.value).replace(/^<p><em>[^<]*(?:feature|action)[^<]*<\/em><\/p>/, "");
            typePages.push([d.name, `<p><em>${kind}</em> · Item: ${link(d)}${twin ? ` · Action: ${link(twin)}` : ""}</p><hr />\n${body}${twin ? `<h3>The action</h3>\n${plainLevels(twin.system.description.value)}` : ""}`, t.name, d.type === "action" ? null : lvl(d)]);
        }
    }
    const index = [
        "<p>Pages in this journal:</p><ul>",
        `<li>@UUID[${pageUuid(E, "features-by-level")}]{Features by Level}: every class and type feature at the level you gain it.</li>`,
        `<li>@UUID[${pageUuid(E, "overview")}]{Overview}: the class archetype, its progression and its rules.</li>`,
        `<li>@UUID[${pageUuid(E, "what-the-grades-mean")}]{What the Grades Mean}: what A to E means for Power, Speed, Range, Durability, Precision and Potential.</li>`,
        `<li>Class features: ${core.map((d) => { const [n] = corePage(d); return `@UUID[${pageUuid(E, slugify(n))}]{${n}}`; }).join(", ")}.</li>`,
        `<li>Type features and actions: ${typePages.map(([n]) => `@UUID[${pageUuid(E, slugify(n))}]{${n}}`).join(", ")}.</li>`,
        "</ul>",
    ].join("\n");
    // (Cole 12-08 "every Stand User archetype feature by level") the progression's Stand User column, with each type's features at
    // their levels and links to their pages
    const prog = (book.get("Stand User Progression") ?? "").split("\n").filter((l) => /^\| \d+ \|/.test(l)).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
    const typeFeat = (lv) => types.flatMap((t) => typePages.filter(([n, , tn, l]) => tn === t.name && l === lv).map(([n]) => `${t.name.replace(/ Stand$/, "")}: @UUID[${pageUuid(E, slugify(n))}]{${n}}`));
    const byLevel = [
        "<p>Every Stand User feature at the level you gain it. <strong>Class</strong> is what every Stand User gets (\"Same\" means the summoner's feature as written, with \"eidolon\" meaning your stand). <strong>Your type</strong> lists each stand type's own features; you get only your type's.</p>",
        `<table><thead><tr><th>Level</th><th>Class</th><th>Your type</th></tr></thead><tbody>${prog.map(([lv, , su]) => `<tr><td><strong>${lv}</strong></td><td>${inline(su)}</td><td>${typeFeat(Number(lv)).join("<br>") || "—"}</td></tr>`).join("")}</tbody></table>`,
        "<p>Type actions (Mark, Feed the Program, Vessel Guard, Switch Acts, Leave Host, Read the Flow and the rest) come with the feature that grants them.</p>",
    ].join("\n");
    const all = [["Contents", index], ["Features by Level", byLevel], ["Overview", overview], ["What the Grades Mean", grades], ...core.map(corePage), ...typePages];
    return journal(E, "Stand User", all.map(([n, c], i) => page(E, n, c, i * 100)), 0);
}

export const standJournal = () => [...standUserJournal(), ...abilitiesJournal(), ...typesJournal()];
