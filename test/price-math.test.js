// The design worksheet (scripts/price-math.js) against the worked numbers in "Making Your Own Stand" (12-17 book).
import { test } from "node:test";
import assert from "node:assert/strict";
import { basicSaveMean, designRange, faces, halfDiceMean, middleGrade, strikeMean } from "../scripts/price-math.js";

test("step 4: the middle of five grades", () => {
    assert.equal(middleGrade(["S", "C", "A", "B", "A"]), "A");
    assert.equal(middleGrade(["C", "C", "B", "S", "S"]), "B");
    assert.equal(middleGrade([]), null);
});

test("step 5: Still Rain and Air Shots", () => {
    assert.deepEqual(designRange({ grade: "B", obstacle: 3 }).range, [29, 35]);  // widespread rain
    assert.deepEqual(designRange({ grade: "B", obstacle: 3, friendlyFire: true }).range, [31, 35]);  // sunlight and allies, capped at 35
    assert.equal(designRange({ grade: "S", obstacle: 3, friendlyFire: true }).add, 5);  // the total increase stops at 5
    assert.deepEqual(designRange({ grade: "A" }).range, [23, 29]);  // Living Graffiti keeps its range
});

test("step 7: the twenty faces", () => {
    assert.deepEqual(faces(12, 22), [1, 8, 10, 1]);  // +12 vs AC 22: ten hits and one critical
    assert.deepEqual(faces(7, 22), [5, 9, 5, 1]);
    assert.deepEqual(faces(2, 22), [10, 9, 0, 1]);  // only the natural 20 hits
    assert.equal(strikeMean({ attack: 12, ac: 22, flat: 10 }), 6);
    assert.equal(strikeMean({ attack: 7, ac: 22, flat: 10 }), 3.5);
    assert.equal(strikeMean({ attack: 2, ac: 22, flat: 10 }), 1);
});

test("step 14: one bolt or a splash", () => {
    assert.equal(halfDiceMean(6, 6), 10.25);
    assert.equal(basicSaveMean({ save: 0, dc: 10, dice: 6 }), 15.625);  // Electric Goop, the foe needs a 10
    assert.equal(basicSaveMean({ save: 0, dc: 10, dice: 9 }), 23.5);  // Electric Stroke
});
