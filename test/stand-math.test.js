// Stand builder numbers (scripts/stand-math.js) against hand-worked eidolon values (AoN Rules 3682/3684, Summoner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TYPES, attributes, gradeProblems, standStats } from "../scripts/stand-math.js";

const close = { power: "A", speed: "B", range: "C", durability: "C", precision: "D", potential: "E" };
const base = { type: "close-range-power-stand", key: "str", grades: close, primary: { form: "maneuver", maneuver: "shove", name: "Fist", damageType: "bludgeoning" }, secondary: { name: "Kick", damageType: "bludgeoning" } };

test("grade spread and type limits", () => {
    assert.deepEqual(gradeProblems("close-range-power-stand", close), []);
    assert.match(gradeProblems("close-range-power-stand", { ...close, range: "A", power: "C" }).join(), /Close-range/);
    assert.match(gradeProblems("close-range-power-stand", { ...close, potential: "A" }).join(), /exactly one A/);
    assert.match(gradeProblems("long-range-stand", close).join(), /Long-range/);
    assert.deepEqual(gradeProblems("long-range-stand", { power: "C", speed: "C", range: "A", durability: "C", precision: "A", potential: "E" }), []);  // (two As: Range and Precision)
    assert.match(gradeProblems("long-range-stand", { power: "C", speed: "B", range: "A", durability: "C", precision: "D", potential: "E" }).join(), /A, A, C, C, C, E/);
    assert.deepEqual(gradeProblems("integrated-stand", { power: "A", speed: "B", range: "E", durability: "C", precision: "C", potential: "D" }), []);  // (no Power limit now)
    assert.match(gradeProblems("automatic-stand", { power: "B", speed: "C", range: "C", durability: "A", precision: "D", potential: "E" }).join(), /Automatic/);
    assert.match(gradeProblems("colony-stand", { power: "C", speed: "A", range: "C", durability: "B", precision: "E", potential: "D" }).join(), /Colony/);
    const evo = { precision: "B", power: "D", durability: "D", speed: "C", range: "E", potential: "A" };
    assert.deepEqual(gradeProblems("evolving-stand", evo), []);
    const e7 = standStats({ ...base, type: "evolving-stand", level: 7, grades: evo }), e15 = standStats({ ...base, type: "evolving-stand", level: 15, grades: evo });
    assert.equal(e7.grades.power, "A"); assert.equal(e15.grades.durability, "C"); assert.equal(e15.strikes[0].bonus - standStats({ ...base, type: "evolving-stand", level: 14, grades: evo }).strikes[0].bonus, 1 + 2 + 1);  // level +1, master +2, Act Three +1
    const auto = { power: "B", speed: "C", range: "C", durability: "B", precision: "E", potential: "D" };
    assert.equal(standStats({ ...base, type: "automatic-stand", level: 1, grades: auto }).strikes[0].damage.startsWith("1d8"), true);  // no Single-Minded d10
    assert.equal(standStats({ ...base, type: "automatic-stand", level: 13, grades: auto }).grades.precision, "D");
    for (const t of Object.keys(TYPES)) assert.ok(TYPES[t].check, t);
});

test("1st-level close-range stand", () => {
    const s = standStats({ ...base, level: 1 });
    assert.deepEqual(s.attributes, { str: 4, dex: 2, con: 2, int: -1, wis: 1, cha: 1 });
    assert.equal(s.ac, 10 + 1 + 2 + 2 + 2 - 1); // trained unarmored, Dex 2 (cap 3), +2 item (Str key), −1 (stand), Durability C
    assert.equal(s.resistance, 1);
    assert.equal(s.saves.fortitude, 1 + 4 + 2); // expert
    assert.equal(s.saves.reflex, 1 + 2 + 2); // trained
    assert.equal(s.saves.will, 1 + 4 + 1); // expert
    assert.equal(s.perception, 1 + 2 + 1);
    assert.equal(s.strikes[0].bonus, 1 + 2 + 4 + 0);
    assert.equal(s.strikes[0].damage, "1d10+4"); // Power A: d8 -> d10
    assert.deepEqual(s.strikes[0].traits, ["unarmed", "shove"]);
    assert.equal(s.strikes[1].damage, "1d6+4");
    assert.equal(s.speed, 30); // Speed B +5
    assert.deepEqual(s.user, { initiative: 1, guard: 0, standDC: 0 });
    assert.equal(s.tether, "100 feet");
});

test("boosts, specialization and proficiency steps", () => {
    // (12-17 book) a Close-Range Power Stand's unarmed attacks stay trained until 11th; Long-Range (and Bound, Integrated, Evolving)
    // become expert at 7th; eidolon weapon specialization comes with expert; all reach master at 15th
    const s7 = standStats({ ...base, level: 7 });
    assert.equal(s7.attributes.str, 4); // a boost at +4 is only half a step
    assert.equal(s7.strikes[0].bonus, 7 + 2 + 4); // still trained at 7th
    assert.equal(s7.strikes[0].damage, "1d10+4"); // no specialization yet
    const s11 = standStats({ ...base, level: 11 });
    assert.equal(s11.strikes[0].bonus, 11 + 4 + 5); // expert at 11th
    assert.equal(s11.strikes[0].damage, "1d10+7"); // +2 specialization at 11th
    const lr = { ...base, type: "long-range-stand", grades: { power: "C", speed: "C", range: "A", durability: "C", precision: "A", potential: "E" } };
    assert.equal(standStats({ ...lr, level: 7 }).strikes[0].bonus - standStats({ ...lr, level: 6 }).strikes[0].bonus, 1 + 2); // expert at 7th
    const s10 = attributes({ ...base, level: 10 });
    assert.equal(s10.str, 5);
    const s15 = standStats({ ...base, level: 15 });
    assert.equal(s15.strikes[0].damage, `1d10+${5 + 6}`); // master, greater specialization
    const s17 = attributes({ ...base, level: 17, transcend: "cha" });
    assert.equal(s17.cha, 1 + 1);
});

test("Close-Range Power AC is 1 lower from 5th through 10th", () => {
    const gap = (lv) => standStats({ ...base, level: lv }).ac - standStats({ ...base, type: "bound-stand", level: lv }).ac;
    assert.deepEqual([4, 5, 10, 11].map(gap), [0, -1, -1, 0]);
});

test("Dex key, finesse attack, Power E and the user's effects", () => {
    const s = standStats({ ...base, type: "colony-stand", key: "dex", level: 1, grades: { power: "E", speed: "A", range: "C", durability: "B", precision: "C", potential: "D" }, primary: { form: "deadly", name: "Hands", damageType: "bludgeoning" } });
    assert.equal(s.ac, 10 + 1 + 2 + 4 + 1 - 1 + 1); // Dex 4 (cap 4), +1 item, −1 (stand), Durability B +1
    assert.equal(s.resistance, 1 + 1);
    assert.equal(s.strikes[0].bonus, 1 + 2 + 4); // finesse uses Dex
    assert.equal(s.strikes[0].damage, "1d4+2"); // d6 down to d4, Str 2 damage
    assert.deepEqual(s.user, { initiative: 2, guard: 1, standDC: 0 });
    assert.deepEqual(s.potential, [0, 1]);
});

// (12-19, Astra review) Manifest Will p. 6: a colony stand's Power can be C from 11th
test("Colony Power C is legal from 11th, not before", () => {
    const g = { power: "C", speed: "A", precision: "B", durability: "C", range: "D", potential: "E" };
    assert.match(gradeProblems("colony-stand", g, 10).join(), /Colony/);
    assert.deepEqual(gradeProblems("colony-stand", g, 11), []);
    assert.match(gradeProblems("colony-stand", { ...g, power: "B", precision: "C" }, 20).join(), /Colony/);
});

test("(Astra S5) out-of-sight HP survives Update stand; leaving automatic or level returns to shared HP", async () => {
    const { outOfSightHp } = await import("../scripts/stand-math.js");
    const userHp = { value: 80, max: 100 };
    assert.deepEqual(outOfSightHp({ type: "automatic-stand", level: 7, value: 10, userHp }), { away: true, hp: { value: 10, max: 35 } });
    assert.deepEqual(outOfSightHp({ type: "automatic-stand", level: 8, value: 10, userHp }), { away: true, hp: { value: 10, max: 40 } });
    assert.deepEqual(outOfSightHp({ type: "automatic-stand", level: 6, value: 10, userHp }), { away: false, hp: { value: 80, max: 100 } });
    assert.deepEqual(outOfSightHp({ type: "long-range-stand", level: 9, value: 10, userHp }), { away: false, hp: { value: 80, max: 100 } });
});

test("(Astra P6) recorded Strike overrides apply only to the same build at the same level", async () => {
    const { buildKey, strikeOverridesApply } = await import("../scripts/stand-math.js");
    const b = { type: "long-range-stand", name: "Glass Lark", img: "a.webp", grades: { power: "B", speed: "A" }, primary: { name: "Tendril" } };
    const ov = { level: 7, key: buildKey(b), strikes: {} };
    assert.equal(buildKey({ ...b, name: "Other", img: "b.webp", grades: { speed: "A", power: "B" } }), ov.key, "name, image and key order don't matter");
    assert.ok(strikeOverridesApply(ov, b, 7));
    assert.ok(!strikeOverridesApply(ov, b, 8));
    assert.ok(!strikeOverridesApply(ov, { ...b, grades: { power: "A", speed: "A" } }, 7));
});

test("round 24: Stand Apex makes one A-graded stat A+ at 20th (nothing below 20th or on a stat that isn't A)", async () => {
    const M = await import("../scripts/stand-math.js");
    const base = { type: "close-range-power-stand", key: "str", level: 20, grades: { power: "A", speed: "B", range: "E", durability: "C", precision: "C", potential: "D" }, primary: { form: "forceful", name: "Fist", damageType: "bludgeoning" }, secondary: { name: "Kick", damageType: "bludgeoning" } };
    const plain = M.standStats(base);
    const power = M.standStats({ ...base, apex: "power" });
    assert.equal(plain.power.die, 8); assert.equal(power.power.die, 10); assert.equal(power.apex, "power");
    assert.equal(standStats({ ...base, apex: "speed" }).apex, null);  // Speed is B
    assert.equal(standStats({ ...base, level: 19, apex: "power" }).power.die, 8);
    const g2 = { ...base.grades, power: "C", speed: "A", durability: "B", precision: "A", range: "C", potential: "E" };
    // (Precision A here only for the test of each stat; the A+ values replace A's)
    assert.deepEqual([M.standStats({ ...base, grades: { ...g2 }, apex: "speed" }).speed, M.standStats({ ...base, grades: { ...g2 }, apex: "speed" }).user.initiative], [40, 3]);
    const pr = M.standStats({ ...base, grades: { ...g2 }, apex: "precision" });
    assert.equal(pr.user.standDC, 2);
    assert.equal(pr.strikes[0].bonus - M.standStats({ ...base, grades: { ...g2 } }).strikes[0].bonus, 1);
    assert.equal(standStats({ ...base, grades: { ...g2, durability: "A", precision: "B" }, apex: "durability" }).user.guard, 3);
    assert.equal(standStats({ ...base, grades: { ...g2, range: "A", speed: "B" }, apex: "range" }).tether, "unlimited (same plane)");
    assert.equal(standStats({ ...base, grades: { ...g2, potential: "A", speed: "B" }, apex: "potential" }).apexFeat, 1);
});
test("round 25: Far Eyes (long-range, 7th) doubles the tether shown; Apex Range stays unlimited", () => {
    const lr = { ...base, type: "long-range-stand", grades: { ...close, range: "A" } };
    assert.equal(standStats({ ...lr, level: 6 }).tether, "1 mile");
    assert.equal(standStats({ ...lr, level: 7 }).tether, "2 miles");
    assert.equal(standStats({ ...base, level: 7, grades: { ...close, range: "C" } }).tether, "100 feet");  // not long-range
});
