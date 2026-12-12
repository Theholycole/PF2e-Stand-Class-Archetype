import { test } from "node:test";
import assert from "node:assert/strict";
import { dromedary, repairGrants } from "../scripts/grant-repair-math.js";
import { keepSelections } from "../scripts/item-refresh-math.js";

const P = "Compendium.pf2e-stand-class-archetype.stand-abilities.Item.";
const NAMES = { fix: "Fix in Place: Fix", rel: "Fix in Place: Release Fix", str: "Fix in Place: Fixing Strike", lau: "Fix in Place: Launch", cat: "Fix in Place: Catch", sur: "Fix in Place: Surge", you: "Fix in Place: Fix Yourself" };
const lv = (n) => [{ gte: ["self:level", n] }];
const rule = (k, level, flag) => ({ key: "GrantItem", uuid: P + k, ...(level > 1 ? { predicate: lv(level), reevaluateOnUpdate: true } : {}), ...(flag ? { flag } : {}) });
const item = (k, id, by = "fip") => ({ _id: id, type: "action", name: NAMES[k], slug: null, sourceId: P + k, grantedBy: by });
const nameOf = (uuid) => NAMES[uuid.slice(P.length)];

test("names match PF2e's dromedary sluggify", () => {
    assert.equal(dromedary("Fix in Place: Catch"), "fixInPlaceCatch");
    assert.equal(dromedary("fix-in-place-release-fix"), "fixInPlaceReleaseFix");
    assert.equal(dromedary("Stand's Arm"), "standsArm");
});

test("a healthy granter needs nothing", () => {
    const granter = { _id: "fip", system: { rules: [rule("fix", 1, "fixInPlaceFix"), rule("cat", 5, "fixInPlaceCatch")] },
        flags: { pf2e: { itemGrants: { fixInPlaceFix: { id: "i1" }, fixInPlaceCatch: { id: "i5" } } } } };
    assert.equal(repairGrants(granter, [item("fix", "i1"), item("cat", "i5")], nameOf), null);
});

test("a level-gated grant not reached yet, with its flag and no record, is fine", () => {
    const granter = { _id: "fip", system: { rules: [rule("fix", 1, "fixInPlaceFix"), rule("you", 13, "fixInPlaceFixYourself")] },
        flags: { pf2e: { itemGrants: { fixInPlaceFix: { id: "i1" } } } } };
    assert.equal(repairGrants(granter, [item("fix", "i1")], nameOf), null);
});

test("Cole's case: flags shifted one place by the 0.5.27 refresh are relinked by item; the missing Release Fix is created", () => {
    // the old version had no Release Fix; the refresh gave each rule from index 1 on its old neighbour's flag
    const rules = [rule("fix", 1, "fixInPlaceFix"), rule("rel", 1, "fixInPlaceFixingStrike"), rule("str", 1, "fixInPlaceLaunch"),
        rule("lau", 1, "fixInPlaceCatch"), rule("cat", 5, "fixInPlaceSurge"), rule("sur", 5, "fixInPlaceFixYourself"), rule("you", 13)];
    const grants = { fixInPlaceFix: { id: "i1" }, fixInPlaceFixingStrike: { id: "i2" }, fixInPlaceLaunch: { id: "i3" }, fixInPlaceCatch: { id: "i4" }, fixInPlaceSurge: { id: "i5" } };
    const items = [item("fix", "i1"), item("str", "i2"), item("lau", "i3"), item("cat", "i4"), item("sur", "i5")];
    const out = repairGrants({ _id: "fip", system: { rules }, flags: { pf2e: { itemGrants: grants } } }, items, nameOf);
    assert.deepEqual(out.rules.map((r) => r.flag), ["fixInPlaceFix", "fixInPlaceReleaseFix", "fixInPlaceFixingStrike", "fixInPlaceLaunch", "fixInPlaceCatch", "fixInPlaceSurge", "fixInPlaceFixYourself"]);
    assert.deepEqual(out.itemGrants, { fixInPlaceFix: { id: "i1", onDelete: "detach" }, fixInPlaceFixingStrike: { id: "i2", onDelete: "detach" },
        fixInPlaceLaunch: { id: "i3", onDelete: "detach" }, fixInPlaceCatch: { id: "i4", onDelete: "detach" }, fixInPlaceSurge: { id: "i5", onDelete: "detach" } });
    assert.deepEqual(out.create, [{ uuid: P + "rel", flag: "fixInPlaceReleaseFix" }]);
    assert.deepEqual(out.grantedBy, []);
});

test("a rule with no flag and an item with no link get linked, and the item is marked as granted", () => {
    const granter = { _id: "fip", system: { rules: [rule("cat", 5)] }, flags: { pf2e: { itemGrants: {} } } };
    const out = repairGrants(granter, [item("cat", "i5", null)], nameOf);
    assert.equal(out.rules[0].flag, "fixInPlaceCatch");
    assert.deepEqual(out.itemGrants, { fixInPlaceCatch: { id: "i5", onDelete: "detach" } });
    assert.deepEqual(out.grantedBy, [{ _id: "i5", id: "fip", onDelete: "cascade" }]);
});

test("a link to a deleted item is dropped so PF2e can grant again; other granters' items are never taken", () => {
    const granter = { _id: "fip", system: { rules: [rule("cat", 5, "fixInPlaceCatch")] }, flags: { pf2e: { itemGrants: { fixInPlaceCatch: { id: "gone" }, other: { id: "x9" } } } } };
    const out = repairGrants(granter, [item("cat", "c2", "someoneElse"), { _id: "someoneElse", type: "feat", sourceId: "z" }, { _id: "x9", type: "action", sourceId: "q", grantedBy: "fip" }], nameOf);
    assert.deepEqual(out.itemGrants, { other: { id: "x9" } });
    assert.deepEqual(out.create, []);
});

test("the refresh keeps a GrantItem rule's flag by the item it grants, not by place", () => {
    const old = [rule("fix", 1, "fixInPlaceFix"), rule("str", 1, "fixInPlaceFixingStrike")];
    const next = [rule("fix", 1), rule("rel", 1), rule("str", 1)];
    assert.deepEqual(keepSelections(old, next).map((r) => r.flag), ["fixInPlaceFix", undefined, "fixInPlaceFixingStrike"]);
});
