// (12-28) The Final Stand's premade stands: taking the hand-baked runes off reads the stored numbers. The prepared AC already carries
// the Stand Runes effect's potency when that effect came first, and a stand stayed 1 AC too high.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unbakePremade } from "../scripts/stand-runes.js";

test("unbakePremade takes +1 off the stored AC and Strike, whatever the prepared numbers show", async () => {
    globalThis.foundry ??= {};
    foundry.utils ??= {};
    foundry.utils.deepClone ??= structuredClone;
    const note = "<p>+1 striking: the runes of the user's +1 striking handwraps of mighty blows.</p>";
    const strike = { bonus: { value: 14 }, damageRolls: { a: { damage: "2d10+4" } }, description: { value: `${note}<p>x</p>` } };
    const ac = { value: 23, details: "+1 item bonus: the user's +1 explorer's clothing" };
    const got = {};
    const stand = {
        itemTypes: { melee: [{ id: "f", system: { ...strike, bonus: { value: 15 } }, _source: { system: strike } }] },
        system: { attributes: { ac: { ...ac, value: 24 } } }, _source: { system: { attributes: { ac } } },
        updateEmbeddedDocuments: async (_t, u) => { got.strike = u[0]; }, update: async (u) => { got.ac = u; },
    };
    assert.equal(await unbakePremade(stand), true);
    assert.equal(got.ac["system.attributes.ac.value"], 22);
    assert.equal(got.strike["system.bonus.value"], 13);
    assert.equal(got.strike["system.damageRolls"].a.damage, "1d10+4");
    assert.equal(got.strike["system.description.value"], "<p>x</p>");
});
