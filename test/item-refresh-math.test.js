import { test } from "node:test";
import assert from "node:assert/strict";
import { keepSelections, refreshUpdate, stable } from "../scripts/item-refresh-math.js";

const M = "pf2e-stand-class-archetype";
const base = (over = {}) => ({
    _id: "abc", name: "Lie Curse", type: "feat", img: "a.webp",
    system: { description: { value: "old" }, rules: [], location: "class-4", level: { value: 1, taken: 4 }, _migration: { version: 0.97 } },
    flags: { pf2e: { itemGrants: { x: { id: "g1" } } }, [M]: { theme: "mind" } },
    ...over,
});

test("an unchanged item gives no update", () => {
    const old = base();
    const src = base({ _id: "pack", system: { ...base().system, location: null, level: { value: 1 }, _migration: { version: 0.961 } }, flags: { [M]: { theme: "mind" } } });
    assert.equal(refreshUpdate(old, src, M), null);
});

test("a changed item takes the new text, keeps its id, slot, level taken, grants and schema mark", () => {
    const old = base();
    const src = base({ _id: "pack", system: { description: { value: "new" }, rules: [], level: { value: 1 }, _migration: { version: 0.961 } }, flags: { [M]: { theme: "mind" } } });
    const u = refreshUpdate(old, src, M);
    assert.equal(u._id, "abc");
    assert.equal(u.system.description.value, "new");
    assert.equal(u.system.location, "class-4");
    assert.equal(u.system.level.taken, 4);
    assert.deepEqual(u.system._migration, { version: 0.97 });
    assert.deepEqual(u.flags.pf2e.itemGrants, { x: { id: "g1" } });
});

test("choice-set picks are kept, by flag or by place", () => {
    const rules = keepSelections(
        [{ key: "ChoiceSet", flag: "type", selection: "close" }, { key: "ChoiceSet", selection: "str" }],
        [{ key: "GrantItem", uuid: "u" }, { key: "ChoiceSet", flag: "type", choices: ["close", "long", "colony"] }],
    );
    assert.equal(rules[1].selection, "close");
    assert.equal(rules[0].selection, undefined);
    const byPlace = keepSelections([{ key: "ChoiceSet", selection: "str" }], [{ key: "ChoiceSet", choices: ["str", "dex"] }]);
    assert.equal(byPlace[0].selection, "str");
});

test("a stand-sheet mirror keeps its mirror flag; effects are left alone", () => {
    const old = base({ flags: { [M]: { mirror: "userItem", theme: "mind" } } });
    const src = base({ system: { description: { value: "new" }, rules: [] }, flags: { [M]: { theme: "mind" } } });
    assert.equal(refreshUpdate(old, src, M).flags[M].mirror, "userItem");
    assert.equal(refreshUpdate(base({ type: "effect" }), base({ type: "effect", name: "X" }), M), null);
});

test("uses left and equipment state are kept", () => {
    const old = base({ type: "equipment", system: { quantity: 3, equipped: { carryType: "worn" }, rules: [], description: { value: "old" } } });
    const src = base({ type: "equipment", system: { quantity: 1, equipped: { carryType: "held" }, rules: [], description: { value: "new" } } });
    const u = refreshUpdate(old, src, M);
    assert.equal(u.system.quantity, 3);
    assert.deepEqual(u.system.equipped, { carryType: "worn" });
});

test("a kept value whose place the new version dropped is not brought back", () => {
    const old = base({ system: { ...base().system, frequency: { value: 0, max: 1, per: "day" } } });
    const src = base({ system: { description: { value: "new" }, rules: [], level: { value: 1 } } });
    assert.equal(refreshUpdate(old, src, M).system.frequency, undefined);
});

test("what saving changes by itself (void tags, spacing between tags, trait order) doesn't count as a change", () => {
    assert.equal(stable({ d: "<p>a</p>\n<hr />\n<p>b</p>", value: ["summoner", "stand"] }), stable({ d: "<p>a</p><hr><p>b</p>", value: ["stand", "summoner"] }));
    assert.notEqual(stable({ d: "<p>a b</p>" }), stable({ d: "<p>a  c</p>" }));
});

test("the flags PF2e gave the copy's grant rules, and an empty module flag, don't count as a change", () => {
    const old = base({ system: { ...base().system, rules: [{ key: "GrantItem", uuid: "u", flag: "gapCrushSqueeze" }] }, flags: { [M]: {} } });
    const src = base({ system: { ...base().system, location: null, level: { value: 1 }, _migration: { version: 0.961 }, rules: [{ key: "GrantItem", uuid: "u" }] }, flags: {} });
    assert.equal(refreshUpdate(old, src, M), null);
});
