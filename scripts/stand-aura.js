// (0.5.28, Cole 12-12) While its stand is manifested (its token on the scene), the user carries an effect "Stand Range" with PF2e auras:
// the tether from the stand's Range grade (C 100 ft, D 30 ft, E 10 ft; A and B are too far to draw) and, for a close-range power
// stand, Point-Blank Power's 10 ft. The world setting "Show stand range auras" turns them off.
import { auraRules } from "./stand-aura-math.js";
const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "standAura";

const userOf = (stand) => { const uuid = stand?.getFlag?.(MODULE_ID, "user"); try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const standOf = (user) => { const uuid = user?.getFlag?.(MODULE_ID, "stand"); try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const manifested = (stand) => !!stand && game.scenes.some((scene) => scene.tokens.some((t) => t.actorId === stand.id));

export async function syncStandAura(user) {
    if (!user || game.user !== game.users.activeGM) return;
    const stand = standOf(user);
    const on = game.settings.get(MODULE_ID, "standAuras") && manifested(stand);
    const rules = on ? auraRules(stand.getFlag(MODULE_ID, "build")) : [];
    const have = user.items.filter((i) => i.getFlag(MODULE_ID, FLAG));
    const key = JSON.stringify(rules);
    if (!rules.length) { if (have.length) await user.deleteEmbeddedDocuments("Item", have.map((i) => i.id)); return; }
    if (have.length === 1 && have[0].getFlag(MODULE_ID, FLAG) === key) return;
    if (have.length) await user.deleteEmbeddedDocuments("Item", have.map((i) => i.id));
    await user.createEmbeddedDocuments("Item", [{ name: "Stand Range", type: "effect", img: "icons/magic/perception/eye-ringed-glow-angry-small-teal.webp",
        system: { slug: "stand-range-aura", description: { value: "<p>Your stand's range (its tether), drawn while it's manifested. Kept by the Stand module; turn it off in the module settings (Show stand range auras).</p>" },
            duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: false }, rules },
        flags: { [MODULE_ID]: { [FLAG]: key } } }]);
}

export function registerStandAura() {
    Hooks.once("init", () => game.settings.register(MODULE_ID, "standAuras", {
        name: "Show stand range auras",
        hint: "While a stand is manifested, its user's token shows the stand's range (C 100 ft, D 30 ft, E 10 ft) and, for a close-range power stand, the 10 ft of Point-Blank Power.",
        scope: "world", config: true, type: Boolean, default: true,
        onChange: () => { for (const u of game.actors.filter((a) => standOf(a))) syncStandAura(u).catch((e) => console.error(MODULE_ID, "stand aura", e)); },
    }));
    const fromToken = (token) => { const stand = token?.actor ?? game.actors.get(token?.actorId); const user = userOf(stand); if (user) syncStandAura(user).catch((e) => console.error(MODULE_ID, "stand aura", e)); };
    Hooks.on("createToken", fromToken);
    Hooks.on("deleteToken", fromToken);
    // a rebuilt stand (new Range grade or type)
    Hooks.on("updateActor", (actor, changes) => { if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.build`)) { const u = userOf(actor); if (u) syncStandAura(u).catch(() => {}); } });
    Hooks.once("ready", () => { for (const u of game.actors.filter((a) => standOf(a))) syncStandAura(u).catch((e) => console.error(MODULE_ID, "stand aura", e)); });
}
