// (12-19, Astra round 4) incapacitation belongs to the save it's written with: the inline check and the resolver read the same data
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { markIncap } from "../tools/lib/enrich.mjs";
import * as M from "../scripts/automation-math.js";
const item = (slug) => JSON.parse(fs.readFileSync(new URL(`../packs/_source/stand-abilities/${slug}.json`, import.meta.url))).system;

test("markIncap: lead parenthetical, beside the save, never 'no incapacitation trait', first use gets its own save", () => {
    const c = (s) => `@Check[${s}|against:stand]{${s}}`;
    assert.match(markIncap("**Surge** [one-action] (1 action, 1 Stand Point; incapacitation): …", `x ${c("fortitude")} save`), /traits:incapacitation/);
    assert.match(markIncap("it attempts a Will save (incapacitation).", `it attempts a ${c("will")} save (incapacitation).`), /traits:incapacitation/);
    assert.match(markIncap("(Will; incapacitation)", `(${c("will")}; incapacitation)`), /traits:incapacitation/);
    assert.doesNotMatch(markIncap("basic Will). It has no incapacitation trait.", `${c("will")}). It has no incapacitation trait.`), /traits:incapacitation/);
    assert.doesNotMatch(markIncap("**Cube a Part** [one-action] (1 action, once per turn; Fortitude): …", c("fortitude")), /traits:incapacitation/);
    const pull = markIncap("(Will negates). Your first Pull Across each combat costs no Stand Point and has the incapacitation trait, but …",
        `(${c("will")} negates). Your first Pull Across each combat costs no Stand Point and has the incapacitation trait, but …`);
    assert.equal((pull.match(/@Check\[will\|against:stand\]/g) ?? []).length, 1, "the ordinary save stays plain");
    assert.match(pull, /first use: @Check\[will\|against:stand\|traits:incapacitation\]/);
});

test("built items: a later step's incapacitation never reaches an earlier save; the three beside-the-save cases are marked", () => {
    for (const slug of ["ice", "disassemble"]) {
        const d = item(slug).description.value;
        assert.ok(M.parseAbility(d, 1).checks.length > 0);
        assert.ok(M.parseAbility(d, 1).checks.every((c) => !c.incap), `${slug} at 1st`);
    }
    assert.ok(M.parseAbility(item("ice").description.value, 17).checks.some((c) => c.save === "fortitude" && c.incap), "Freeze at 17th");
    assert.ok(M.parseAbility(item("disassemble").description.value, 5).checks.some((c) => c.save === "fortitude" && c.incap), "Surge at 5th");
    for (const slug of ["dinosaurify-surge", "heat-theft-brain-stem", "life-giving-surge-overload", "disassemble-surge"]) {
        const s = item(slug);
        assert.ok(s.traits.value.includes("incapacitation"), `${slug} trait`);
        assert.ok(M.parseAbility(s.description.value, 20).checks.every((c) => c.incap), `${slug} saves`);
    }
    const cut = item("fog-puppets-cutting-thread");
    assert.ok(!cut.traits.value.includes("incapacitation") && M.parseAbility(cut.description.value, 20).checks.every((c) => !c.incap), "Cutting Thread unadjusted");
    const pull = item("dimension-step-pull-across");
    assert.equal(M.firstUseKey(pull.description.value), "pull-across");
    assert.deepEqual(M.parseAbility(pull.description.value, 20).checks.map((c) => c.incap), [false, true], "plain save plus the first-use save");
    assert.ok(!pull.traits.value.includes("incapacitation"));
});

test("every built save: the inline check and the resolver agree", () => {
    const dir = new URL("../packs/_source/stand-abilities/", import.meta.url);
    for (const f of fs.readdirSync(dir)) {
        const d = JSON.parse(fs.readFileSync(new URL(f, dir))).system?.description?.value ?? "";
        const inline = (d.match(/@Check\[(?:fortitude|reflex|will)\|[^\]]*\]/g) ?? []).map((c) => /traits:[^|\]]*incapacitation/.test(c));
        const resolver = M.parseAbility(d, 20).checks.map((c) => c.incap);
        for (const v of resolver) assert.ok(inline.includes(v), f);
    }
});
