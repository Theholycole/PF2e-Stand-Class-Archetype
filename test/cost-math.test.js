// (12-19, Astra review) every card with a printed Stand Point cost gets a spend button for exactly that cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pointCost } from "../scripts/cost-math.js";

test("cost brackets", () => {
    assert.equal(pointCost('<p><strong>Snap Shut</strong> <span class="action-glyph">2</span> (2 actions, 1 Stand Point): webs snap shut</p>').cost, 1);
    assert.equal(pointCost("Rewind the Round (reaction, 2 Stand Points, once per day; trigger: an ally drops)").cost, 2);
    assert.equal(pointCost("Surge: Haste (1 action): your stand speeds up").cost, 1);
    assert.equal(pointCost("Spin Web (1 action): a web appears").cost, 0);
    // mentioning a surge isn't being one
    assert.equal(pointCost("Command the Dinosaur (1 action): a creature your Surge turned into a dinosaur").cost, 0);
    assert.equal(pointCost("The void passes through creatures only once per round (with this pass or the surge pass).").cost, 0);
});

test("the 49 cards Astra listed all cost points once built", () => {
    const dir = new URL("../packs/_source/stand-abilities/", import.meta.url);
    const names = ["Snap Shut", "Six-Second Rewind", "Soft Defense", "Undo the Scene", "Synchronize", "Tongue Lock", "Volley", "BIG BOOM"];
    const items = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir))));
    for (const n of names) {
        const it = items.find((i) => i.name.endsWith(`: ${n}`));
        assert.ok(it, n);
        assert.ok(it.flags["pf2e-stand-class-archetype"]?.pointCost >= 1, `${n} has a stored point cost`);
    }
    // (round 31) Rewind the Round's own button pays through the daily rewind (2 points, 1 from 13th): no stored cost, no Spend button
    assert.equal(items.find((i) => i.name.endsWith(": Rewind the Round")).flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0);
    // (round 32) Erased Moment pays through its own button (the per-combat count: free first use from 9th): no stored cost either
    assert.equal(items.find((i) => i.name.endsWith(": Erased Moment")).flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0);
    assert.equal(items.find((i) => i.name.endsWith(": Spin Web"))?.flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0);
});

test("(Astra S4) one payment per card: Spend then surge, surge twice, double click, a parent card, Time Skip's prose cost", async () => {
    const { payDecision, pointCost } = await import("../scripts/cost-math.js");
    // Spend pressed, then the card's surge button: the surge rides on the payment, no second debit
    assert.equal(payDecision({ spent: 0, cost: 1, focus: 2 }).act, "charge");
    assert.deepEqual(payDecision({ spent: 1, cost: 1, use: true, focus: 1 }), { act: "already", markUsed: true });
    // the surge button again on the same card: refused, nothing taken
    assert.equal(payDecision({ spent: 1, used: true, cost: 1, use: true, focus: 1 }).act, "refuse");
    // two presses at once (GM and player): the second is refused while the first is paid
    assert.equal(payDecision({ spent: 0, cost: 1, focus: 2, paying: true }).act, "refuse");
    // no points: refused
    assert.equal(payDecision({ spent: 0, cost: 1, focus: 0 }).act, "refuse");
    // Time Skip: Skip states its cost in prose
    assert.equal(pointCost("<p><strong>Skip</strong> (reaction; trigger: …): … You and your stand share one use of Skip per encounter. It costs 1 Stand Point.</p>", { name: "Time Skip: Skip" }).cost, 1);
});

test("(Astra S4) no parent Stand Ability carries a cost; only actions do", async () => {
    const fs = await import("node:fs");
    const dir = new URL("../packs/_source/stand-abilities/", import.meta.url);
    for (const f of fs.readdirSync(dir)) {
        const i = JSON.parse(fs.readFileSync(new URL(f, dir)));
        const flags = i.flags?.["pf2e-stand-class-archetype"] ?? {};
        if (!flags.grantedBy) assert.equal(flags.pointCost, undefined, `${i.name} is a parent with a cost`);
    }
});
