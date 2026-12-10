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
    assert.equal(s.ac, 10 + 1 + 2 + 2 + 2 - 1 - 1); // trained unarmored, Dex 2 (cap 3), +2 item (Str key), −1 (stand), −1 (close-range), Durability C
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
    assert.deepEqual(s.user, { initiative: 1, guard: 0, standDC: 0, acCut: 0 });
    assert.equal(s.tether, "100 feet");
});

test("boosts, specialization and proficiency steps", () => {
    const s7 = standStats({ ...base, level: 7 });
    assert.equal(s7.attributes.str, 4); // a boost at +4 is only half a step
    assert.equal(s7.strikes[0].bonus, 7 + 4 + 4); // expert at 7th
    assert.equal(standStats({ ...base, level: 6 }).strikes[0].bonus, 6 + 2 + 4); // still trained at 6th
    assert.equal(s7.strikes[0].damage, "1d10+6"); // +2 specialization at 7th
    const s10 = attributes({ ...base, level: 10 });
    assert.equal(s10.str, 5);
    const s15 = standStats({ ...base, level: 15 });
    assert.equal(s15.strikes[0].damage, `1d10+${5 + 6}`); // master, greater specialization
    const s17 = attributes({ ...base, level: 17, transcend: "cha" });
    assert.equal(s17.cha, 1 + 1);
});

test("Dex key, finesse attack, Power E and the user's effects", () => {
    const s = standStats({ ...base, type: "colony-stand", key: "dex", level: 1, grades: { power: "E", speed: "A", range: "C", durability: "B", precision: "C", potential: "D" }, primary: { form: "deadly", name: "Hands", damageType: "bludgeoning" } });
    assert.equal(s.ac, 10 + 1 + 2 + 4 + 1 - 1 + 1 - 1); // Dex 4 (cap 4), +1 item, −1 (stand), Durability B +1, −1 (colony)
    assert.equal(s.resistance, 1); // half of 1 + 1 (colony)
    assert.equal(s.strikes[0].bonus, 1 + 2 + 4); // finesse uses Dex
    assert.equal(s.strikes[0].damage, "1d4+2"); // d6 down to d4, Str 2 damage
    assert.deepEqual(s.user, { initiative: 2, guard: 1, standDC: 0, acCut: 0 });
    assert.deepEqual(s.potential, [0, 1]);
});

test("type cuts (2026-12-10)", () => {
    const at = (type) => standStats({ ...base, type, level: 12 }), plain = at("integrated-stand");
    assert.equal(at("close-range-power-stand").ac, plain.ac - 1);
    assert.equal(at("close-range-power-stand").resistance, Math.floor(plain.resistance / 2));
    assert.equal(at("colony-stand").resistance, Math.floor(plain.resistance / 2));
    assert.equal(at("suicidal-stand").resistance, Math.max(1, Math.floor(plain.resistance / 4)));
    assert.equal(at("suicidal-stand").ac, plain.ac);
    assert.equal(at("bound-stand").strikes[0].bonus, plain.strikes[0].bonus - 1);
    assert.equal(at("useless-stand").user.acCut, 1);
});
