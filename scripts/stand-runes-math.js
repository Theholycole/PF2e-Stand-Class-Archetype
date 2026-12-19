// (0.5.28, Cole 12-11 "Make the stand's Strikes, AC and saves pick up the user's handwraps or invested weapon runes and armor potency
// and resilient runes automatically", AoN Rules 3682, Gear and Your Eidolon) The pure part of stand-runes.js: from the user's gear,
// the item bonuses the stand gets. No Foundry calls here, so it can be tested in node.
//  - Strikes: the fundamental and property runes of the user's invested handwraps of mighty blows; failing those, of a magic weapon
//    the user holds (the one weapon shared, as if invested). Only runes that can apply to the stand's unarmed attacks.
//  - AC: the user's worn armor's potency rune, or bands of force; saves: the armor's resilient rune, or bands of force (the higher).

/** Property runes that add damage to every hit, as the stand's Strikes can take them: [damage type, die]. */
export const ENERGY_RUNES = {
    flaming: ["fire", "d6"], "greater-flaming": ["fire", "d6"],
    frost: ["cold", "d6"], "greater-frost": ["cold", "d6"],
    shock: ["electricity", "d6"], "greater-shock": ["electricity", "d6"],
    corrosive: ["acid", "d6"], "greater-corrosive": ["acid", "d6"],
    thundering: ["sonic", "d6"], "greater-thundering": ["sonic", "d6"],
    holy: ["spirit", "d4"], unholy: ["spirit", "d4"],
};
/** (12-19, Astra review; PF2e 8.6 RUNE_DATA) holy and unholy: 1d4 spirit, 2d4 against a target of the opposed trait. */
export const OPPOSED = { holy: "unholy", unholy: "holy" };
/** PF2e 8.x stores property runes camelCase (greaterFlaming); the tables here are kebab-case. */
export const runeSlug = (p) => String(p ?? "").replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
const BANDS = { "bands-of-force": 1, "bands-of-force-greater": 2, "bands-of-force-major": 3 };
const HANDWRAPS = /^handwraps-of-mighty-blows/;

/**
 * @param {object} gear  { items: [{ slug, type, runes: { potency, striking, resilient, property[] }, invested, worn, held, magical }] }
 * @returns {{ attack, striking, energy: [type, die, rune][], otherRunes: string[], ac, saves, strikeSource, defenseSource } | null}
 */
export function standRunes({ items = [] } = {}) {
    const runes = (i) => i.runes ?? {};
    const wraps = items.find((i) => HANDWRAPS.test(i.slug ?? "") && i.invested && i.worn);
    const held = items.filter((i) => i.type === "weapon" && i.held && (runes(i).potency || runes(i).striking || runes(i).property?.length))
        .sort((a, b) => (runes(b).potency ?? 0) - (runes(a).potency ?? 0) || (runes(b).striking ?? 0) - (runes(a).striking ?? 0))[0];
    const strikeItem = wraps ?? held ?? null;
    const r = strikeItem ? runes(strikeItem) : {};
    const props = (r.property ?? []).filter(Boolean).map(runeSlug);
    const energy = props.filter((p) => ENERGY_RUNES[p]).map((p) => [...ENERGY_RUNES[p], p]);
    // (12-19, Astra review) the armor actually worn as armor: carried spare armor never masks it
    const armor = items.find((i) => i.type === "armor" && (i.equipped ?? i.worn));
    const bands = items.filter((i) => BANDS[i.slug] && i.invested && i.worn).map((i) => BANDS[i.slug]).reduce((a, b) => Math.max(a, b), 0);
    const armorAC = armor ? runes(armor).potency ?? 0 : 0;
    const armorSaves = armor ? runes(armor).resilient ?? 0 : 0;
    const out = {
        attack: r.potency ?? 0,
        striking: r.striking ?? 0,
        energy,
        otherRunes: props.filter((p) => !ENERGY_RUNES[p]),
        ac: Math.max(armorAC, bands),
        saves: Math.max(armorSaves, bands),
        strikeSource: strikeItem?.name ?? null,
        defenseSource: bands > Math.max(armorAC, armorSaves) ? "bands of force" : armor?.name ?? null,
    };
    return out.attack || out.striking || out.energy.length || out.otherRunes.length || out.ac || out.saves ? out : null;
}

/** The effect's rule elements for those bonuses. `forceful`: the stand Power effect's forceful rules (one die's worth), copied here
 *  per die when striking adds dice (circumstance bonuses don't stack, so the bigger copy wins). */
export function runeRules(b, forceful = []) {
    if (!b) return [];
    const rules = [];
    if (b.attack) rules.push({ key: "FlatModifier", selector: "strike-attack-roll", type: "item", value: b.attack, label: `Potency (${b.strikeSource})` });
    if (b.striking) {
        rules.push({ key: "DamageDice", selector: "strike-damage", override: { diceNumber: 1 + b.striking }, label: `Striking (${b.strikeSource})` });
        // (Cole 12-12: Boost Eidolon's +2 a weapon damage die reads the stand's dice from this.)
        rules.push({ key: "RollOption", domain: "all", option: `stand-dice:${1 + b.striking}` });
        for (const f of forceful) rules.push({ ...JSON.parse(JSON.stringify(f)), slug: `${f.slug}-dice`, value: Number(f.value) * (1 + b.striking) });
    }
    for (const [type, die, rune] of b.energy) {
        const opp = OPPOSED[rune];
        if (!opp) { rules.push({ key: "DamageDice", selector: "strike-damage", diceNumber: 1, dieSize: die, damageType: type, label: rune }); continue; }
        rules.push({ key: "DamageDice", selector: "strike-damage", diceNumber: 1, dieSize: die, damageType: type, label: rune, predicate: [{ not: `target:trait:${opp}` }] });
        rules.push({ key: "DamageDice", selector: "strike-damage", diceNumber: 2, dieSize: die, damageType: type, label: `${rune} (against ${opp})`, predicate: [`target:trait:${opp}`] });
    }
    if (b.ac) rules.push({ key: "FlatModifier", selector: "ac", type: "item", value: b.ac, label: `Armor potency (${b.defenseSource})` });
    if (b.saves) rules.push({ key: "FlatModifier", selector: "saving-throw", type: "item", value: b.saves, label: `Resilient (${b.defenseSource})` });
    return rules;
}
