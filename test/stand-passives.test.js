// Passives on the character sheet's Encounter actions: each module passive appears once, under Passives (PF2e 8.6 also lists passive
// actions under Free Actions); real free actions and non-module passives stay where PF2e puts them.
import { test } from "node:test";
import assert from "node:assert/strict";

const MOD = "pf2e-stand-class-archetype";
globalThis.Hooks ??= { on() {}, once() {} };
const { passiveItems, nativeDuplicates } = await import("../scripts/stand-passives.js");

test("round 38: a module passive is listed once (Passives); PF2e's Free Actions row for it is the duplicate; free actions and non-module passives stay", () => {
    const mk = (id, name, actionType, mod = true) => ({ id, name, system: { actionType: { value: actionType } }, _stats: { compendiumSource: mod ? `Compendium.${MOD}.stand-abilities.Item.${id}` : "Compendium.pf2e.actionspf2e.Item.z" } });
    const actor = { itemTypes: { action: [mk("P2", "Unravel: Web", "passive"), mk("P1", "Unravel: Hear Through Your String", "passive"), mk("F1", "Unravel: Swing", "free"), mk("X1", "Some other passive", "passive", false), mk("A1", "Lash", "action")] } };
    assert.deepEqual(passiveItems(actor).map((i) => i.id), ["P1", "P2"], "module passives only, by name");
    const row = (id, own = false) => ({ dataset: { itemId: id }, classList: { contains: (c) => own && c === "stand-passive" } });
    const rows = [row("P1"), row("F1"), row("X1"), row("A1"), row("P1", true)];
    assert.deepEqual(nativeDuplicates(rows, passiveItems(actor)).map((r) => r.dataset.itemId), ["P1"], "only PF2e's row of the module passive goes; the Passives row stays");
    assert.deepEqual(nativeDuplicates([], passiveItems(actor)), []);
});
