// (12-19, live rebuild) every module script must evaluate its top level: a use before declaration (OPS.payCard above `const OPS`)
// passes node --check and the unit tests but stops the whole module from loading in Foundry.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("every script's top level runs (stub Foundry globals)", async () => {
    const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : stub), apply: () => stub, construct: () => stub });
    const names = ["Hooks", "game", "CONFIG", "foundry", "ui", "canvas", "CONST", "ChatMessage", "Actor", "Item", "fromUuidSync", "fromUuid", "Roll", "TextEditor", "Dialog", "FormDataExtended"];
    const saved = Object.fromEntries(names.map((k) => [k, globalThis[k]]));
    for (const k of names) globalThis[k] = stub;
    const dir = new URL("../scripts/", import.meta.url);
    const bad = [];
    try {
        for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js"))) {
            try { await import(new URL(f, dir)); } catch (e) { if (/before initialization|is not defined|SyntaxError/.test(String(e))) bad.push(`${f}: ${e}`); }
        }
    } finally { for (const k of names) { if (saved[k] === undefined) delete globalThis[k]; else globalThis[k] = saved[k]; } }
    assert.deepEqual(bad, []);
});
