// (round 35) Where a token may be placed: Manifest Stand's open adjacent space, Long Arm's square in range, and the other placements
// (Worn Stand separating, minions, Undying Remnant reforming). Pure grid math; scripts/placement.js adds walls, sight and the scene.
// Spots are in grid squares: { x, y, w, h } with x/y the top-left square.

/** Do two footprints share a square? */
export const overlaps = (a, b) => a.x < b.x + (b.w ?? 1) && b.x < a.x + (a.w ?? 1) && a.y < b.y + (b.h ?? 1) && b.y < a.y + (a.h ?? 1);

/** Is the footprint next to the other one (touching on a side or a corner) without sharing a square? */
export const adjacent = (a, b) => !overlaps(a, b) && a.x <= b.x + (b.w ?? 1) && b.x <= a.x + (a.w ?? 1) && a.y <= b.y + (b.h ?? 1) && b.y <= a.y + (a.h ?? 1);

/** Is the whole footprint inside the playable area (scene rectangle in squares; the padding is outside)? */
export const inside = (p, r) => p.x >= r.x && p.y >= r.y && p.x + (p.w ?? 1) <= r.x + r.w && p.y + (p.h ?? 1) <= r.y + r.h;

/** The squares of a footprint. */
export function cellsOf(p) {
    const out = [];
    for (let dy = 0; dy < (p.h ?? 1); dy++) for (let dx = 0; dx < (p.w ?? 1); dx++) out.push({ x: p.x + dx, y: p.y + dy });
    return out;
}

/** Do two creatures' vertical extents meet? A creature fills its elevation up to its size in feet (5 ft a square). A flier 80 ft up
 *  doesn't fill the ground square under it. */
export function sameLevel(a, b) {
    const ha = Math.max(a.w ?? 1, a.h ?? 1) * 5, hb = Math.max(b.w ?? 1, b.h ?? 1) * 5, za = a.z ?? 0, zb = b.z ?? 0;
    return za < zb + hb && zb < za + ha;
}

/** Every top-left spot where a w×h footprint is adjacent to `to` (sides and corners), row by row from the top left. */
export function adjacentSpots(to, w = 1, h = 1) {
    const out = [], seen = new Set();
    for (let y = to.y - h; y <= to.y + (to.h ?? 1); y++) for (let x = to.x - w; x <= to.x + (to.w ?? 1); x++) {
        const p = { x, y, w, h };
        if (!adjacent(p, to) || seen.has(`${x},${y}`)) continue;
        seen.add(`${x},${y}`); out.push(p);
    }
    return out;
}

/** The footprint a click picks: centred on the clicked point, snapped to squares (a Medium stand takes the clicked square). */
export const spotAt = (px, py, g, w = 1, h = 1) => ({ x: Math.round(px / g - w / 2), y: Math.round(py / g - h / 2), w, h });

/**
 * Why a footprint can't be used, or null. One test for every placement.
 * spot {x,y,w,h,z}; bounds {x,y,w,h} in squares; occupants [{x,y,w,h,z,id}] (every token on the scene, hidden ones too, except
 * the ones being placed or moved); from {x,y,w,h,z} the user's footprint; mode "adjacent" (an open space next to `from`) or "range"
 * (within maxFeet of `from`, by distance(from, spot)); sees(cell) / reaches(cell) → boolean, the user's sight and line of effect.
 * Codes: bounds, adjacent, range, occupied, sight, effect. The caller words them; occupied never names who is there.
 */
export function spaceProblem({ spot, bounds = null, occupants = [], from = null, mode = null, maxFeet = Infinity, distance = null, sees = null, reaches = null, lit = null }) {
    if (bounds && !inside(spot, bounds)) return "bounds";
    if (mode === "adjacent" && from && !adjacent(spot, from)) return "adjacent";
    if (mode === "range" && from && distance && distance(from, spot) > maxFeet) return "range";
    if (from && overlaps(spot, from) && sameLevel(spot, from)) return "occupied";
    if (occupants.some((o) => overlaps(spot, o) && sameLevel(spot, o))) return "occupied";
    const cells = cellsOf(spot);
    if (sees && !cells.every((c) => sees(c))) return "sight";
    // (round 35) light: lit(cell) → can the user's own senses make out that square (light, darkvision)?
    if (lit && !cells.every((c) => lit(c))) return "dark";
    if (reaches && !cells.every((c) => reaches(c))) return "effect";
    return null;
}

/** (Colony, Many Hands) Is a token inside the target's space: sharing a square with it at an overlapping elevation? */
export const insideSpace = (a, target) => overlaps(a, target) && sameLevel(a, target);

/** (round 35) Can a creature's own senses make out a square? lit: the square is in light (bright or dim, from the scene or a light
 *  source); magical: inside a darkness source; senses: its PF2e senses. Darkvision sees in ordinary darkness, greater darkvision in
 *  magical darkness too; blinded sees nothing. */
export function senseSees({ lit, magical = false, senses = [], blinded = false }) {
    if (blinded) return false;
    if (senses.includes("greater-darkvision")) return true;
    if (magical) return false;
    return !!lit || senses.includes("darkvision");
}
