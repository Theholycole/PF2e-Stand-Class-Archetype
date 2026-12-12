import { test } from "node:test";
import assert from "node:assert/strict";
import { auraRules, tetherFeet } from "../scripts/stand-aura-math.js";

test("tether feet by Range grade; A and B not drawn", () => {
    assert.deepEqual(["A", "B", "C", "D", "E"].map(tetherFeet), [null, null, 100, 30, 10]);
});
test("close-range power stand adds the 10-ft Point-Blank ring", () => {
    assert.deepEqual(auraRules({ type: "close-range-power-stand", grades: { range: "D" } }).map((r) => [r.slug, r.radius]), [["stand-range", 30], ["stand-point-blank", 10]]);
    assert.deepEqual(auraRules({ type: "close-range-power-stand", grades: { range: "E" } }).map((r) => [r.slug, r.radius]), [["stand-range", 10]]);
    assert.deepEqual(auraRules({ type: "long-range-stand", grades: { range: "A" } }), []);
});
