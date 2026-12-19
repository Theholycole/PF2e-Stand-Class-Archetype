// Colony Stand, Many Hands: "The stand can ... flank from inside an enemy's space." PF2e's flanking (automation setting "Flanking
// Detection") asks whether two flankers' centres lie on opposite sides of the target, which a token inside the target can't satisfy.
// This adds one exception to that geometry test, for that target only: a Colony stand token sharing the target's space (same squares,
// overlapping elevation) counts as opposite any ally that can flank it. Everything else PF2e checks is untouched: the setting, hidden
// tokens, alliances, can-flank and flankable, reach to the target, the attack being a melee Strike. Nothing is applied permanently.
import { insideSpace } from "./placement-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";

/** The token's footprint in squares with its elevation (stored position: not a movement still animating here). */
function box(token) {
    const d = token?.document ?? token, src = d?._source ?? d, g = canvas.grid?.size ?? 100;
    return { x: Math.round((src.x ?? d.x) / g), y: Math.round((src.y ?? d.y) / g), w: src.width ?? d.width ?? 1, h: src.height ?? d.height ?? 1, z: src.elevation ?? d.elevation ?? 0 };
}
/** Is this token a Colony stand's? The stand's build (or its user's) says colony-stand, or the user has the Colony Stand feature. */
export function isColonyStand(actor) {
    const userUuid = actor?.getFlag?.(MODULE_ID, "user");
    if (!userUuid) return false;
    const user = fromUuidSync(userUuid);
    const b = actor.getFlag(MODULE_ID, "build") ?? user?.getFlag?.(MODULE_ID, "build");
    if (b?.type) return b.type === "colony-stand";
    return !!user?.itemTypes?.feat?.some((i) => i.system?.slug === "colony-stand");
}
/** A Colony stand token inside this target's space. */
export const colonyInside = (token, target) => !!token && !!target && token !== target && isColonyStand(token.actor) && insideSpace(box(token), box(target));

export function registerColonyFlank() {
    Hooks.once("ready", () => {
        const proto = CONFIG.Token?.objectClass?.prototype;
        if (!proto || typeof proto.onOppositeSides !== "function" || proto.onOppositeSides.__standColony) return;
        const original = proto.onOppositeSides;
        const patched = function (a, b, target) {
            // the exception only for the target whose space the Colony shares; the other flanker still had to pass PF2e's canFlank
            if (colonyInside(a, target) || colonyInside(b, target)) return true;
            return original.call(this, a, b, target);
        };
        patched.__standColony = true;
        proto.onOppositeSides = patched;
    });
}
