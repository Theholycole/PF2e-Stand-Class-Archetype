// (0.5.27, Cole 12-11 "replace each character's changed module items with the new versions when the world loads, keeping their
// choices") The pure part of the item refresh (item-refresh.js): from an item on an actor and its current compendium version, the
// update that brings the item up to date while keeping what the player chose. No Foundry calls here, so it can be tested in node.

// Values the player or the table set on the copy, kept from the old item (each where the old item has it).
export const KEPT_PATHS = [
    "system.location",            // the feat slot it was taken in / the item that granted it
    "system.level.taken",         // the level a feat was taken at
    "system.keyAbility.selected", // the class's chosen key attribute
    "system.frequency.value",     // uses left
    "system.uses.value",
    "system.quantity",
    "system.equipped",
    "system.containerId",
    "system.identification",
    "system.hp.value",
    "system._migration",          // PF2e's schema mark: the copy's own (the world's items are migrated; the pack's may be older)
];
// Item types left alone: effects and conditions carry the table's timing and badge values.
export const SKIPPED_TYPES = new Set(["effect", "condition"]);

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
function getPath(obj, path) {
    return path.split(".").reduce((at, key) => (at == null ? undefined : at[key]), obj);
}
function setPath(obj, path, value) {
    const keys = path.split(".");
    let at = obj;
    for (const key of keys.slice(0, -1)) {
        if (at[key] == null || typeof at[key] !== "object") at[key] = {};
        at = at[key];
    }
    at[keys.at(-1)] = value;
}
// Stable JSON (sorted keys), for comparing old and new. What saving changes by itself doesn't count: Foundry writes HTML void
// tags as <hr> (the pack has <hr />) and drops the spacing between tags; PF2e stores trait lists sorted.
const html = (text) => text.replace(/\s*\/>/g, ">").replace(/>\s+</g, "><").trim();
export function stable(value, key = "") {
    if (Array.isArray(value)) {
        const parts = value.map((each) => stable(each));
        if ((key === "value" || key === "otherTags") && value.every((each) => typeof each === "string")) parts.sort();
        return `[${parts.join(",")}]`;
    }
    if (typeof value === "string") return JSON.stringify(html(value));
    if (value && typeof value === "object") return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(value[k], k)}`).join(",")}}`;
    return JSON.stringify(value ?? null);
}

// The new rules, each keeping the choice the old copy made: a ChoiceSet's (or any rule's) `selection`, matched by its flag, else by
// the same key at the same place.
export function keepSelections(oldRules = [], newRules = []) {
    return newRules.map((rule, index) => {
        const out = clone(rule);
        // (0.5.28: a GrantItem rule is matched by the item it grants, never by place: Fix in Place gained Release Fix in the middle of
        // its grants, and matching by place handed each later grant its neighbour's link — "already has" on every actor update)
        const match = rule.key === "GrantItem"
            ? (oldRules.find((old) => old?.key === "GrantItem" && old?.uuid === rule.uuid && (!rule.flag || old?.flag === rule.flag)) ?? null)
            : (rule.flag && oldRules.find((old) => old?.key === rule.key && old?.flag === rule.flag))
                ?? (oldRules[index]?.key === rule.key ? oldRules[index] : null);
        if (match && match.selection !== undefined) out.selection = clone(match.selection);
        // (PF2e names each GrantItem rule's flag when the item lands on an actor — the grant's link; kept)
        if (match && match.flag !== undefined && out.flag === undefined) out.flag = match.flag;
        return out;
    });
}

/**
 * The update for one item, or null when it is already up to date (or isn't refreshed).
 * @param {object} oldItem   the actor's item, as toObject()
 * @param {object} source    its compendium version, as toObject()
 * @param {string} moduleId  this module's id (its own flags on the copy: `mirror` kept, the compendium's others taken)
 */
export function refreshUpdate(oldItem, source, moduleId, { level = null } = {}) {
    if (!oldItem || !source || SKIPPED_TYPES.has(oldItem.type) || oldItem.type !== source.type) return null;
    const system = clone(source.system) ?? {};
    system.rules = keepSelections(oldItem.system?.rules ?? [], source.system?.rules ?? []);
    for (const path of KEPT_PATHS) {
        const old = getPath(oldItem.system, path.slice("system.".length));
        // (only where the new version still has the place for it: a frequency the new version dropped isn't brought back half-made)
        const inner = path.slice("system.".length);
        const parent = inner.includes(".") ? getPath(system, inner.split(".").slice(0, -1).join(".")) : system;
        if (old !== undefined && parent && typeof parent === "object") setPath(system, inner, clone(old));
    }
    // Flags: the copy's own (PF2e's grants and choices, other modules') kept; this module's from the compendium, but a stand-sheet
    // mirror keeps the id of the user's item it mirrors.
    const flags = clone(oldItem.flags) ?? {};
    const own = { ...(clone(source.flags?.[moduleId]) ?? {}) };
    if (oldItem.flags?.[moduleId]?.mirror !== undefined) own.mirror = oldItem.flags[moduleId].mirror;
    if (Object.keys(own).length || oldItem.flags?.[moduleId] !== undefined) flags[moduleId] = own;
    else delete flags[moduleId];
    // (round 37) an action whose cost drops with level ("1 action from 9th"): the copy keeps the count its holder's level gives (or the
    // one it has, when the level isn't known), never the pack's base count
    const steps = source.flags?.[moduleId]?.actionSteps;
    if (steps && system.actions) {
        let at = level === null ? (oldItem.system?.actions?.value ?? system.actions.value) : (source.flags[moduleId].actionBase ?? system.actions.value);
        if (level !== null) for (const [lv, c] of steps) if (level >= lv) at = c;
        system.actions = { ...system.actions, value: at };
        // (round 37) and its action icon (the character sheet shows the image)
        const icon = String(source.img ?? "").match(/^(.*systems\/pf2e\/icons\/actions\/)(OneAction|TwoActions|ThreeActions)\.webp$/);
        if (icon && ({ 1: "OneAction", 2: "TwoActions", 3: "ThreeActions" })[at]) source = { ...source, img: `${icon[1]}${({ 1: "OneAction", 2: "TwoActions", 3: "ThreeActions" })[at]}.webp` };
    }
    const next = { name: source.name, img: source.img, system, flags };
    const before = { name: oldItem.name, img: oldItem.img, system: oldItem.system, flags: oldItem.flags ?? {} };
    if (stable(next) === stable(before)) return null;
    return { _id: oldItem._id, ...next };
}
