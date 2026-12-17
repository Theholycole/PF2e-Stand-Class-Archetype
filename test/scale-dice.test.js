// (12-17 book) Level-scaled inline rolls: a sample of ability cards, read at 5th, 9th, 13th and 17th level, against the numbers the
// book text gives (content/publish/out-*.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { evalRoll, levelTable, scaleDice } from "../tools/lib/scale-dice.mjs";

const dir = new URL("../content/publish/", import.meta.url);
const book = new Map();
for (const f of readdirSync(dir).filter((f) => /^out-.*\.md$/.test(f))) {
    for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/^### (.+)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm)) book.set(m[1].trim(), m[2]);
}

/** The scaled roll whose text starts right after `lead` in the ability's book text, read at 5th/9th/13th/17th. */
function rollAfter(ability, lead) {
    const text = book.get(ability);
    assert.ok(text, `${ability}: not in the book`);
    const line = text.split("\n").find((l) => l.includes(lead));
    assert.ok(line, `${ability}: no line with "${lead}"`);
    const out = scaleDice(line, ability);
    const at = out.indexOf(lead);
    const m = out.slice(at + lead.length).match(/^\u0001(@Damage\[.*?\])\u0001/);
    assert.ok(m, `${ability}: "${lead}" isn't followed by a scaled roll`);
    return { roll: m[1], at: [5, 9, 13, 17].map((l) => evalRoll(m[1], l)) };
}

const CASES = [
    // [ability, text just before the dice, dice at 5th/9th/13th/17th as the book gives them, damage type]
    ["Accelerate", "The Strike deals ", ["5d6", "9d6", "13d6", "17d6"], "bludgeoning"], // 5d6, +2d6 at 7th and every 2 levels
    ["Reflection Travel", "makes a Strike that deals ", ["3d6", "5d6", "7d6", "9d6"], "slashing"],
    ["Meteor Call", "It deals ", ["9d6", "14d6", "18d6", "22d6"], null], // 12d6 at 7th, then +2d6 every 2 levels
    ["Meteor Call", "Under open sky the surge meteor deals ", ["11d6", "18d6", "22d6", "27d6"], null],
    ["Living Graffiti", "takes ", ["2d6", "3d8", "4d8", "5d8"], "acid"], // the die grows to d8 at 9th
    ["Nutrient Drain", "dealing ", ["1d6", "1d6", "2d6", "2d6"], null], // Drink: 2d6 from 13th
    ["Nutrient Drain", "drains deeply from a creature it touches, dealing ", ["4d6", "5d6+1", "5d6+3", "12d6+3"], null],
    ["Gap Crush", "is squeezed for ", ["2d6+16", "3d6+16", "4d6+16", "5d6+23"], "bludgeoning"],
    ["Gap Crush", "crush a creature next to a gap for ", ["6d6+16", "10d6+16", "14d6+16", "18d6+23"], "bludgeoning"],
    ["Shrink", "The squeeze deals ", ["2d6+3", "3d6+3", "4d6+8", "5d6+12"], "bludgeoning"],
    ["Loop", "takes ", ["8d6", "11d6", "19d6", "31d6"], "force"],
    ["Slow Shot", "Each takes ", ["12d6", "16d6", "24d6", "32d6"], "piercing"], // 20d6 at 11th, then +4d6 every 2 levels
    ["Virus", "the virus bites for ", ["1d6+2", "2d6+2", "2d6+4", "3d6+4"], "poison"], // Damage by Level
    ["Virus", "the creature takes ", ["1d6+2", "2d6+2", "2d6+4", "3d6+4"], "persistent,poison"],
    ["Virus", "Capsule Fist deals ", ["12d6+2", "14d6+2", "16d6+4", "18d6+4"], "poison"],
    ["Virus", "A creature in one or more bursts takes ", ["25d6", "25d6", "31d6", "32d6"], "poison"],
];

for (const [ability, lead, want, type] of CASES) {
    test(`${ability}: "${lead.trim()}" scales as the book says`, () => {
        const { roll, at } = rollAfter(ability, lead);
        assert.deepEqual(at, want);
        assert.equal((roll.match(/\[([a-z,]+)\]\]$/) ?? [])[1] ?? null, type);
    });
}

test("the book's top levels: Accelerate 19d6, Loop 34d6, Slow Shot 36d6, Meteor surge 24d6 at 19th", () => {
    const at19 = (ability, lead) => evalRoll(rollAfter(ability, lead).roll, 19);
    assert.equal(at19("Accelerate", "The Strike deals "), "19d6");
    assert.equal(at19("Loop", "takes "), "34d6");
    assert.equal(at19("Slow Shot", "Each takes "), "36d6");
    assert.equal(at19("Meteor Call", "It deals "), "24d6");
    assert.equal(evalRoll(rollAfter("Accelerate", "The Strike deals ").roll, 1), "5d6");
});

test("growth wordings", () => {
    const at = (base, g) => levelTable(base, g).slice(1).map((x) => `${x.n}d${x.die}${x.k ? `+${x.k}` : ""}`);
    const d6 = (n, k = 0) => ({ n, die: 6, k });
    assert.equal(at(d6(5), "increase by 2d6 at 7th level and every 2 levels thereafter, to 19d6 at 19th")[18], "19d6");
    assert.equal(at(d6(9), "12d6 at 7th level, then +2d6 every 2 levels to 24d6 at 19th")[10], "16d6"); // 11th
    assert.equal(at(d6(3), "4d6 at 3rd, 6d6 at 5th, 8d6 at 7th, 12d6 at 9th and +2d6 every 2 levels thereafter, to 22d6 at 19th")[10], "14d6");
    assert.equal(at(d6(6, 16), ". from 7th, 8d6+16, then 10d6+20 at 9th")[8], "10d6+20");
    assert.equal(at(d6(1), "2d6 from 13th level; basic Fortitude save")[12], "2d6");
    assert.equal(levelTable(d6(1), "basic Reflex"), null);
});

test("dice with no growth are left alone", () => {
    assert.equal(scaleDice("deals 2d6 fire damage (basic Reflex save)."), "deals 2d6 fire damage (basic Reflex save).");
    assert.equal(scaleDice("takes 1d6 force damage, and the sticker's effect ends. Reunion damage increases."), "takes 1d6 force damage, and the sticker's effect ends. Reunion damage increases.");
});
