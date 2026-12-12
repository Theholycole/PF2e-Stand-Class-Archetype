// (0.5.28, Cole 12-12 "change stands made in foundry to have vision enabled") A stand's token sees: darkvision for the stand types that
// have it (Long-range, Suicidal), low-light vision for the rest (PF2e's rules-based vision reads the senses; without it, the mode set here).
// New stands get it from createStand and the builder; on load, existing stands and their placed tokens on every scene are turned on.
import { TYPES } from "./stand-math.js";
const MODULE_ID = "pf2e-stand-class-archetype";

/** prototypeToken.sight for a stand of build type `type` (unknown: low-light). */
export function standSight(type) {
    const dark = (TYPES[type]?.senses ?? []).includes("darkvision");
    return { enabled: true, visionMode: dark ? "darkvision" : "basic", ...(dark ? { range: 60 } : {}) };
}

const isStand = (actor) => actor?.type === "npc" && !!actor.getFlag(MODULE_ID, "user");

export async function standVisionAll() {
    if (game.user !== game.users.activeGM) return;
    for (const stand of game.actors.filter(isStand)) {
        const sight = standSight(stand.getFlag(MODULE_ID, "build")?.type);
        try {
            if (!stand.prototypeToken.sight.enabled) await stand.update({ "prototypeToken.sight": sight });
            for (const scene of game.scenes) {
                const off = scene.tokens.filter((t) => t.actorId === stand.id && !t.sight.enabled);
                if (off.length) await scene.updateEmbeddedDocuments("Token", off.map((t) => ({ _id: t.id, sight })));
            }
        } catch (e) { console.error(MODULE_ID, "stand vision", stand.name, e); }
    }
}

export function registerStandVision() {
    Hooks.once("ready", () => standVisionAll().catch((e) => console.error(MODULE_ID, "stand vision", e)));
}
