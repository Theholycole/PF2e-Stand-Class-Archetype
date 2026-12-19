// (12-19, Astra round 5) Pull Across's first use: one decision for the save, the stun and the price
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as M from "../scripts/automation-math.js";

const items = Object.fromEntries(fs.readdirSync("packs/_source/stand-abilities/").map((f) => JSON.parse(fs.readFileSync("packs/_source/stand-abilities/" + f))).map((i) => [i.system.slug, i]));
const html = (slug) => items[slug].system.description.value;

test("one key for the parent feature and the action", () => {
    assert.equal(M.firstUseKey(html("dimension-step")), "pull-across");
    assert.equal(M.firstUseKey(html("dimension-step-pull-across")), "pull-across");
    assert.equal(M.firstUseKey(html("ice")), null);
    assert.equal(M.firstUseKey("<p>a creature immune to incapacitation effects</p>"), null);
    const keyed = Object.values(items).filter((i) => M.firstUseKey(i.system.description.value)).map((i) => i.system.slug).sort();
    assert.deepEqual(keyed, ["dimension-step", "dimension-step-pull-across"]);
});

test("first-use state: per combat, the resolved card stays free, none outside a combat", () => {
    assert.deepEqual(M.firstUseState(undefined, "c1", "m1"), { available: true, free: true });
    assert.deepEqual(M.firstUseState({ combat: "c1", messageId: "m1" }, "c1", "m1"), { available: false, free: true });
    assert.deepEqual(M.firstUseState({ combat: "c1", messageId: "m1" }, "c1", "m2"), { available: false, free: false });
    assert.deepEqual(M.firstUseState({ combat: "c1", messageId: "m1" }, "c2", "m1"), { available: true, free: true });  // a new combat
    assert.deepEqual(M.firstUseState(undefined, null, "m1"), { available: false, free: false });
});

test("stunned 1 only on the first use's ordinary failure, both items, 5th and 9th", () => {
    for (const slug of ["dimension-step", "dimension-step-pull-across"]) for (const lv of [5, 9]) {
        const outs = M.markFirstUse(M.conditionOutcomes(html(slug), lv), html(slug));
        const stun = outs.find((o) => o.slug === "stunned");
        assert.equal(stun.firstUse, true, `${slug} ${lv}`);
        for (const [first, want] of [[true, [1]], [false, []]]) for (const d of [3, 2, 1, 0]) assert.equal(M.degreesFor(stun, first).includes(d), want.includes(d), `${slug} ${lv} first=${first} degree ${d}`);
        assert.ok(outs.filter((o) => o !== stun).every((o) => !o.firstUse));
    }
});

test("the written rules follow the chosen use and the 9th-level critical failure", () => {
    assert.match(M.firstUseRules("pull-across", 5, true)[0], /stunned 1/);
    assert.match(M.firstUseRules("pull-across", 5, false)[0], /until the end of your next turn/);
    assert.match(M.firstUseRules("pull-across", 5, true)[1], /critical failure.*until the end of your next turn/);
    assert.match(M.firstUseRules("pull-across", 9, true)[1], /lost in the parallel world for 1 minute/);
    assert.match(M.firstUseRules("pull-across", 9, false)[1], /1 minute/);
    assert.equal(M.firstUseRules("ice", 5, true), null);
});
