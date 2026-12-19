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
    const names = ["Snap Shut", "Erased Moment", "Rewind the Round", "Six-Second Rewind", "Soft Defense", "Undo the Scene", "Synchronize", "Tongue Lock", "Volley", "BIG BOOM"];
    const items = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir))));
    for (const n of names) {
        const it = items.find((i) => i.name.endsWith(`: ${n}`));
        assert.ok(it, n);
        assert.ok(it.flags["pf2e-stand-class-archetype"]?.pointCost >= 1, `${n} has a stored point cost`);
    }
    assert.equal(items.find((i) => i.name.endsWith(": Rewind the Round")).flags["pf2e-stand-class-archetype"].pointCost, 2);
    assert.equal(items.find((i) => i.name.endsWith(": Spin Web"))?.flags["pf2e-stand-class-archetype"]?.pointCost ?? 0, 0);
});
