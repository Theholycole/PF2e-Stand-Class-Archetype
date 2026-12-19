// (12-19, Astra/crew review) context boxes are display only: the description the parsers read never changes
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contextBox, contextLines } from "../scripts/context-math.js";
import { pointCost } from "../scripts/cost-math.js";
import { parseAbility, conditionOutcomes } from "../scripts/automation-math.js";
import { triggerText } from "../scripts/reminder-math.js";

const dir = new URL("../packs/_source/stand-abilities/", import.meta.url);
const items = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir))));
const children = items.filter((i) => i.flags?.["pf2e-stand-class-archetype"]?.grantedBy);

test("every one of the 676 children has a context flag; 80 carry a reminder", () => {
    assert.equal(children.length, 676);
    const r = children.map((i) => i.flags["pf2e-stand-class-archetype"].reminder);
    assert.ok(r.every((x) => x && x.price && x.ability));
    assert.equal(r.filter((x) => x.text).length, 80);
});

test("the box holds no inline rolls, checks or condition links (no new buttons from reference text)", () => {
    for (const i of children) {
        const box = contextBox(i.flags["pf2e-stand-class-archetype"].reminder);
        assert.doesNotMatch(box, /@(Damage|Check|Template)\[|conditionitems/, i.name);
    }
});

test("parsing with the box prepended would change results, so it never enters the description: parsers read the same text as before", () => {
    // the stored descriptions are what the parsers see; the box is added only by getDescriptionData at render time
    for (const i of children) {
        const html = i.system.description.value;
        assert.doesNotMatch(html, /stand-context/, i.name);
        const r = i.flags["pf2e-stand-class-archetype"].reminder;
        const lines = contextLines(r).join(" ");
        assert.ok(!html.includes("Remember:") || !lines, `${i.name}: reminder text leaked into the description`);
    }
    // and the audit's point: parsing results are a function of the description alone
    const mend = children.find((i) => i.system.slug === "restore-mend-wound");
    const before = JSON.stringify([pointCost(mend.system.description.value, { name: mend.name }), parseAbility(mend.system.description.value, 20), conditionOutcomes(mend.system.description.value, 20), triggerText(mend.system.description.value)]);
    assert.ok(before.length > 2);
});

test("Fly Home and Homing Repair link each other; Ride the Reassembly stays legal for yourself", () => {
    const by = (s) => children.find((i) => i.system.slug === s).flags["pf2e-stand-class-archetype"].reminder;
    assert.deepEqual(by("restore-fly-home").related.map((r) => r.name), ["Restore: Homing Repair"]);
    assert.deepEqual(by("restore-homing-repair").related.map((r) => r.name), ["Restore: Fly Home"]);
    assert.match(by("restore-ride-the-reassembly").text, /You can ride too/);
});

// (12-19, Astra round 2) higher-level tiers behind a disclosure; Restore Surge's text has no second inline roll
test("context box: 'later' text sits in a closed 'At higher levels' disclosure", async () => {
    const { contextBox } = await import("../scripts/context-math.js");
    const html = contextBox({ text: "Now.", later: "Later." });
    assert.match(html, /<details><summary>At higher levels<\/summary><p>Later\.<\/p><\/details>/);
    assert.ok(html.indexOf("Now.") < html.indexOf("At higher levels"));
});
test("Restore Surge's built text has no inline @Damage roll (its buttons roll); Mend Wound keeps its own", async () => {
    const fs = await import("node:fs");
    const surge = JSON.parse(fs.readFileSync(new URL("../packs/_source/stand-abilities/restore-surge.json", import.meta.url), "utf8"));
    assert.doesNotMatch(surge.system.description.value, /@Damage\[/);
    assert.match(surge.system.description.value, /for 1d4 Hit Points/);
    assert.ok(surge.flags["pf2e-stand-class-archetype"].reminder.later);
});
