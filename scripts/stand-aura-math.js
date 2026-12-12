// (0.5.28, Cole 12-12 "we should add an aura to stand users to visualize their stand range") The pure part of stand-aura.js.
import { TETHER } from "./stand-math.js";

/** Feet of the stand's tether for a Range grade, or null when it's too far to draw (A 1 mile, B 500 ft). */
export function tetherFeet(grade) {
    const m = /^(\d+) feet$/.exec(TETHER[grade] ?? "");
    const feet = m ? Number(m[1]) : null;
    return feet && feet <= 100 ? feet : null;
}

/** The Aura rule elements for a build: the tether ring, and Point-Blank Power's 10 ft for a close-range power stand. */
export function auraRules(build) {
    const rules = [];
    const feet = tetherFeet(build?.grades?.range);
    if (feet) rules.push({ key: "Aura", slug: "stand-range", radius: feet, traits: [], effects: [],
        appearance: { border: { color: "#7e57c2", alpha: 0.8 }, highlight: { color: "#7e57c2", alpha: 0.08 } } });
    if (build?.type === "close-range-power-stand" && feet !== 10) rules.push({ key: "Aura", slug: "stand-point-blank", radius: 10, traits: [], effects: [],
        appearance: { border: { color: "#e53935", alpha: 0.8 }, highlight: { color: "#e53935", alpha: 0.05 } } });
    return rules;
}
