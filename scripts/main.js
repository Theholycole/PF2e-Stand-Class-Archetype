import { registerStandElements } from "./stand-elements.js";
// PF2e Stand Class Archetype: registers the Stand trait, adds a "Spend Stand Point" button to Stand Ability surges,
// and links a stand actor to its user (Manifest Stand places or removes the stand's token; the two share Hit Points).
import { registerLinkSpells } from "./link-spells.js";
import { applyBuild, openBuilder } from "./builder.js";
import { calculatorMenuClass, openCalculator } from "./price-calculator.js";
import { requestRewind, rewindButtons, rewindFromSocket, runRewind } from "./rewind.js";
import { abilityButtons, actGate, autoButtons, autoFromSocket, firstUseOf, freeReceipt, hasLongArm, longArmCheck, openStandSpots, payCard, payReply, pickPoint, placeStand, run as runAuto, standFootprint, standSpotProblem, waivedCost } from "./automation.js";
import { registerReminderSettings } from "./reminders.js";
import { refreshAll, regrant, registerItemRefresh } from "./item-refresh.js";
import { repairAll as repairGrants } from "./grant-repair.js";
import { registerStandDC, syncStandDC } from "./stand-dc.js";
import { registerStandLink, standPointPool } from "./stand-link.js";
import { registerStandPairs } from "./stand-pairs.js";
import { registerActionContext } from "./action-context.js";
import { reciprocal } from "./stand-pairs-math.js";
import { pointCost, costAt } from "./cost-math.js";
import { registerStandRunes, syncStandRunes } from "./stand-runes.js";
import { registerEffectLock } from "./effect-lock.js";
import { registerStandVision, standSight } from "./stand-vision.js";
import { registerStandAura } from "./stand-aura.js";
import { registerStandPassives } from "./stand-passives.js";
import { registerColonyFlank } from "./colony-flank.js";
import { registerStandAlliance } from "./stand-alliance.js";
import { registerActionCosts } from "./action-cost.js";
import { isOneBody, registerOneBody } from "./one-body.js";
import "./half-healing.js";
import { MIRROR, OPTION, registerSharedHits, shareHit } from "./shared-hits.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const SOCKET = `module.${MODULE_ID}`;
const FEATURES = `Compendium.${MODULE_ID}.stand-features.Item`;

registerLinkSpells();
// (0.5.28) the stand actor carries its user's stand DC (scripts/stand-dc.js)
registerStandDC();
// (0.5.28) open the linked sheet, link by drag and drop, the user's Stand Points on the stand's sheet (scripts/stand-link.js)
registerStandLink({ linkStand, standOf, userOf, setOutOfSight, buildStand });
registerStandPairs({ standOf, userOf });
Hooks.once("setup", registerActionContext);  // (12-19, after PF2e sets its Item class) Stand Ability child context boxes (scripts/action-context.js)
// (0.5.28) the stand picks up its user's runes (scripts/stand-runes.js)
registerStandRunes();
registerEffectLock();
registerStandVision();
registerStandAura();
registerStandPassives();
// (Colony, Many Hands) flanking from inside an enemy's space (scripts/colony-flank.js)
registerColonyFlank();
registerStandAlliance();
registerActionCosts();
// one effect that catches a stand and its user counts once (scripts/shared-hits.js)
registerSharedHits();
// (Cole 12-23) a Suicidal stand is its user: one sheet, one token (scripts/one-body.js)
registerOneBody({ standOf: linkedStand, runsHere });
registerStandElements({ standOf, userOf, runsHere });

Hooks.once("init", () => {
    const label = "Stand";
    for (const key of ["featTraits", "actionTraits", "effectTraits", "creatureTraits", "npcAttackTraits"]) {
        if (CONFIG.PF2E[key]) CONFIG.PF2E[key].stand = label;
    }
    CONFIG.PF2E.traitsDescriptions.stand =
        "A stand is a visible spirit of its user's will. Stand abilities come from it, and stand creatures are ghostly: they resist all damage except force, spirit and ghost touch.";

    game.settings.register(MODULE_ID, "sharedHp", {
        name: "Stands share Hit Points with their user",
        hint: "When a linked stand or its user loses or regains Hit Points, the other one gets the same value, like an eidolon.",
        scope: "world",
        config: true,
        type: Boolean,
        default: true,
    });
    // (0.5.10, Cole 12-08 "any player can make their stand without the GM") While a GM is logged in, every character with the
    // Stand User feature (or Stand Eidolon) gets an empty stand actor that its players own, so they can build it later alone.
    game.settings.register(MODULE_ID, "standShells", {
        name: "Prepare a stand actor for every Stand User",
        hint: "While a GM is logged in, each character with the Stand User feature gets an empty stand actor owned by its players. Players can then build their stand without a GM. (Players who have Foundry's \"Create New Actors\" permission never need a GM.)",
        scope: "world",
        config: true,
        type: Boolean,
        default: true,
    });
    // (0.5.21, Cole 12-08) reaction and free action trigger reminders (scripts/reminders.js)
    registerReminderSettings();
    // (0.5.27, Cole 12-11) once per module version: actors' changed module items brought up to date, choices kept (scripts/item-refresh.js)
    registerItemRefresh();
    // (0.5.16, Cole 12-08) the Stand Ability point calculator, for players and GMs designing their own stands (last, so a
    // failure here can't stop the settings above from registering)
    try {
        game.settings.registerMenu(MODULE_ID, "priceCalculator", {
            name: "Stand Ability Design Worksheet",
            label: "Open the worksheet",
            hint: "Find the design range for a Stand Ability you design yourself, and count the twenty d20 faces for a save or a Strike (from Making Your Own Stand). It doesn't build anything.",
            icon: "fa-solid fa-calculator",
            type: calculatorMenuClass(),
            restricted: false,
        });
    } catch (e) { console.error(MODULE_ID, "calculator menu", e); }
});

Hooks.once("ready", () => {
    game.socket.on(SOCKET, (data) => {
        if (data?.type === "payReply") { if (data.to === game.user.id) payReply(data); return; }
        // (12-19, Astra round 6) a GM refusal meant for this player (a stale first-use dialog, no target left)
        if (data?.type === "notice") { if (data.to === game.user.id) ui.notifications.warn(data.text); return; }
        if (game.user !== game.users.activeGM) return;
        if (data?.type === "toggle") toggleStand(data.userUuid, data.at ?? null, data.from ?? null, data.mode ?? null).catch((e) => console.error(MODULE_ID, e));
        if (data?.type === "build") buildFromSocket(data).catch((e) => console.error(MODULE_ID, e));
        if (data?.type === "rewind") rewindFromSocket(data.data).catch((e) => console.error(MODULE_ID, e));
        if (data?.type === "auto") Promise.resolve(autoFromSocket(data)).catch((e) => console.error(MODULE_ID, e));
    });
    game.modules.get(MODULE_ID).api = { refreshItems: refreshAll, regrant, repairGrants, syncStandDC, syncStandRunes, linkStand, standOf, userOf, shareHit, toggleStand: requestToggle, createStand, buildStand,
        // (0.5.1) rewind({ kind: "round" | "turn" | "undo" | "lastMove", actorUuid, force }): force skips the use limits and costs (GM macro use)
        rewind: requestRewind,
        // (0.5.2) automation operations, e.g. automation("zone", { actorUuid, slug: "aging" }) (see scripts/automation.js)
        automation: runAuto,
        // (0.5.16) the Stand Ability point calculator
        calculator: openCalculator };
});

/* -------------------------------------------- */
/* Linking                                      */
/* -------------------------------------------- */

/** The separate stand actor a character's link names (a Suicidal character may still have one from an older version). */
function linkedStand(user) {
    const uuid = user?.getFlag(MODULE_ID, "stand");
    return uuid ? fromUuidSync(uuid) : null;
}

/** The user's separate stand; none when the character is its own stand (Suicidal). */
function standOf(user) {
    return isOneBody(user) ? null : linkedStand(user);
}

function userOf(stand) {
    const uuid = stand?.getFlag(MODULE_ID, "user");
    return uuid ? fromUuidSync(uuid) : null;
}

/** (0.5.11) Who runs a follow-up change: the active GM; with no GM online, the player whose change set it off, if they own
 *  every document it touches. So a player alone gets their stand's actions, level-ups and shared HP at once. */
function runsHere(userId, ...docs) {
    if (game.users.activeGM) return game.user === game.users.activeGM;
    return (!userId || userId === game.user.id) && docs.every((d) => d?.isOwner);
}

async function linkStand(user, stand) {
    if (isOneBody(user)) return ui.notifications.warn(`${user.name} is a Suicidal stand: the character is the stand, so there is no second actor to link.`);
    await user.setFlag(MODULE_ID, "stand", stand.uuid);
    await stand.setFlag(MODULE_ID, "user", user.uuid);
    ui.notifications.info(`${stand.name} is now ${user.name}'s stand.`);
    // whoever links them (GM or the owning player) copies the actions over now
    if (user.type === "character" && user.isOwner && stand.isOwner) doSync(user).catch((e) => console.error(MODULE_ID, "stand action sync", e));
}

/** A basic NPC actor for the stand: the user's level and HP, the Ghostly Stand Body, the stand's size. Strikes and
 *  grades are filled in by the player, as with an eidolon. */
async function createStand(user) {
    if (isOneBody(user)) return buildStand(user);   // the character is the stand
    const body = await fromUuid(`${FEATURES}.${await bodyId()}`);
    const hp = user.system.attributes.hp;
    const stand = await Actor.create({
        name: `${user.name}'s Stand`,
        type: "npc",
        img: user.img,
        ownership: user.ownership,
        system: {
            details: { level: { value: user.level } },
            attributes: { hp: { value: hp.value, max: hp.max } },
            traits: { value: ["eidolon", "stand"], size: { value: user.size ?? "med" } },
        },
        prototypeToken: { name: `${user.name}'s Stand`, actorLink: true, disposition: user.prototypeToken.disposition, alpha: 0.75, sight: standSight(null) },
    });
    if (body) await stand.createEmbeddedDocuments("Item", [body.toObject()]);
    await linkStand(user, stand);
    return stand;
}

async function bodyId() {
    const pack = game.packs.get(`${MODULE_ID}.stand-features`);
    const index = await pack.getIndex({ fields: ["system.slug"] });
    return index.find((e) => e.system?.slug === "ghostly-stand-body")?._id;
}

/* -------------------------------------------- */
/* Manifest Stand                               */
/* -------------------------------------------- */

/**
 * (round 35) Manifest Stand: while the stand is absent, the controlling player picks an open adjacent space (diagonals count), snapped
 * to the stand's footprint; right-click cancels. While it's out, the same button unmanifests it (one click, never a free move).
 * The pick is checked here (what this player can know) and again where the token is made, just before it's made.
 */
async function requestToggle(user, at = null, mode = null) {
    if (!at && !standOut(user)) {
        at = await chooseStandSpot(user, "adjacent");
        if (!at) return;
        mode = "adjacent";
    }
    // (0.5.10) a player allowed to create and delete tokens places their own stand; otherwise the GM's client does it
    if (game.user === game.users.activeGM || (game.user.can("TOKEN_CREATE") && game.user.can("TOKEN_DELETE"))) return toggleStand(user.uuid, at, null, mode);
    if (!game.users.activeGM) return ui.notifications.warn("A GM must be logged in to place the stand's token (or give players Foundry's Create Tokens and Delete Tokens permissions).");
    game.socket.emit(SOCKET, { type: "toggle", userUuid: user.uuid, at, mode, from: game.user.id });
}
/** (round 35) Pick the stand's space: "adjacent" (Manifest Stand) or "longArm" (anywhere in range). Null when cancelled. */
async function chooseStandSpot(user, mode) {
    const { w, h } = standFootprint(user);
    { const no = standSpotProblem(user, { x: -9999, y: -9999 }, mode); if (/merged|off the map/.test(no ?? "")) { ui.notifications.warn(no); return null; } }
    if (mode === "adjacent" && !openStandSpots(user).length) { ui.notifications.warn("Manifest Stand: there's no open space next to you that you can see for your stand."); return null; }
    const prompt = mode === "longArm" ? "Long Arm: click the space to manifest your stand in" : "Manifest Stand: click an open space next to you (diagonals count)";
    for (let tries = 0; tries < 12; tries++) {
        const p = await pickPoint(prompt, { square: true, w, h });
        if (!p) return null;
        const no = standSpotProblem(user, p, mode, { knownOnly: true }) ?? (standOut(user) ? STAND_OUT[mode] : null);
        if (!no) return p;
        ui.notifications.warn(`${no} Pick another space.`);
        if (standOut(user)) return null;
    }
    return null;
}
/** (round 24) Long Arm: manifest the stand on a clicked square within its range (checked here and again where it's placed). */
// (round 25) Long Arm changes where Manifest Stand puts the stand, nothing more: while it's out, Manifest Stand unmanifests it, and a
// new square needs a fresh Manifest.
const standOut = (user) => { const st = standOf(user); return !!st && !!canvas.scene?.tokens.some((t) => t.actorId === st.id); };
const LONG_ARM_OUT = "Long Arm: your stand is already manifested. Manifest Stand unmanifests it; manifest it again to pick a new square.";
const STAND_OUT = { longArm: LONG_ARM_OUT, adjacent: "Manifest Stand: your stand is already manifested (Manifest Stand unmanifests it)." };
async function longArmManifest(user) {
    if (standOut(user)) return ui.notifications.warn(LONG_ARM_OUT);
    const no = longArmCheck(user, { x: 0, y: 0, w: 0, h: 0 });
    if (no && !/feet from you/.test(no)) return ui.notifications.warn(no);
    const p = await chooseStandSpot(user, "longArm");
    if (!p) return;
    requestToggle(user, p, "longArm");
}

/** Run by the active GM: remove the stand's tokens from the scene, or place one next to the user's token. */
function refuseToggle(text, from) {
    if (from && from !== game.user.id) game.socket.emit(SOCKET, { type: "notice", to: from, text });
    else ui.notifications.warn(text);
}
async function toggleStand(userUuid, at = null, from = null, mode = null) {
    const user = await fromUuid(userUuid);
    const stand = standOf(user);
    const scene = canvas.scene;
    if (!user || !stand || !scene) return;
    const existing = scene.tokens.filter((t) => t.actorId === stand.id);
    // (round 25) a placement only while the stand is absent: never a free move (a stale pick from before it came out is refused)
    if (existing.length) {
        if (at) return refuseToggle(STAND_OUT[mode ?? "longArm"] ?? LONG_ARM_OUT, from);
        await scene.deleteEmbeddedDocuments("Token", existing.map((t) => t.id));
        return;
    }
    // (round 35) no square picked: nothing is placed (never a silent space to the right)
    if (!at) return refuseToggle("Manifest Stand: pick an open space next to you for your stand (click Manifest again).", from);
    mode ??= "longArm";   // (round 24/25) a Long Arm request from before modes
    // (round 35) checked again here, just before the token is made: bounds, the whole footprint unoccupied (hidden tokens too, never
    // named), adjacency or Long Arm's range, the user's own sight and line of effect, at the user's elevation
    const no = await placeStand(user, at, mode);
    if (no) return refuseToggle(`${no} Nothing was placed; pick another space.`, from);
}

/* -------------------------------------------- */
/* Chat buttons                                 */
/* -------------------------------------------- */

// (round 25) a stand token placed or removed changes the Manifest Stand and Long Arm cards' buttons: redraw them
const redrawManifestCards = (tokenDoc) => {
    if (!tokenDoc?.actor || !userOf?.(tokenDoc.actor)) return;
    for (const m of game.messages.contents.slice(-60)) if (["manifest-stand", "long-arm"].includes(m.item?.system?.slug)) ui.chat?.updateMessage?.(m);
};
Hooks.on("createToken", redrawManifestCards);
Hooks.on("deleteToken", redrawManifestCards);

// (12-19, Astra round 5) a first use being spent (or a new combat) changes which card is free: redraw those cards
const redrawFirstUseCards = () => {
    for (const m of game.messages.contents.slice(-60)) if (m.item && firstUseOf(m.item, m.actor ?? m.item.actor)) ui.chat?.updateMessage?.(m);
};
Hooks.on("updateActor", (actor, changes) => { { const f = changes?.flags?.[MODULE_ID]; if (f?.firstUse !== undefined || f?.freeCards !== undefined) redrawFirstUseCards(); } });
for (const h of ["createCombat", "deleteCombat"]) Hooks.on(h, () => redrawFirstUseCards());
Hooks.on("updateCombat", (combat, changes) => { if ("active" in (changes ?? {})) redrawFirstUseCards(); });
Hooks.on("renderChatMessageHTML", (message, html) => {
    // (0.5.1) the GM's rewind summary: an Undo button
    if (message.getFlag(MODULE_ID, "rewindUndo") && game.user.isGM && game.combat?.getFlag(MODULE_ID, "rewind.undo")) {
        const b = button("Undo this rewind", () => runRewind({ kind: "undo" }));
        html.querySelector(".message-content")?.append(b);
        return;
    }
    // (0.5.2) the automation's own cards carry their buttons as flags
    if (message.getFlag(MODULE_ID, "auto")?.length) {
        html.querySelectorAll(".stand-buttons").forEach((el) => el.remove());
        const row = document.createElement("div");
        row.className = "stand-buttons";
        row.style.cssText = "display:flex;gap:4px;margin-top:4px;flex-wrap:wrap";
        for (const el of autoButtons(message, button)) row.append(el);
        if (row.children.length) html.querySelector(".message-content")?.append(row);
        return;
    }
    const item = message.item;
    const actor = message.actor;
    if (!item || !actor || !item.system?.traits?.value?.includes("stand")) return;
    // (12-19, Astra screenshots 02/03) the card's icon is PF2e's action glyph, which the title already shows: hide the repeat
    const icon = html.querySelector(".card-header img");
    if (icon && /\/icons\/actions\//.test(icon.getAttribute("src") ?? "")) icon.style.display = "none";
    const owner = actor.isOwner;
    const row = document.createElement("div");
    row.className = "stand-buttons";
    row.style.cssText = "display:flex;gap:4px;margin-top:4px;flex-wrap:wrap";

    // (0.5.28 link option 3) a stand's card spends its user's Stand Points. (12-19, Astra review) the cost is the one stored on the
    // item at build (cost-math.js), else read from its bracket; a card pays once: the message remembers the spend, and the button
    // becomes a note, so a re-render, a double click or a second viewer can't charge again.
    // (12-19, Astra S4) the cost is only the one bound to the action at build (flags.pointCost): parent features and reference text
    // never get a Spend button. The GM records the payment (payCard), so this button, the card's automation buttons, a re-render, a
    // double click and a second viewer all share one payment.
    const pool = standPointPool(actor);
    // (round 33) a cost that drops at a level (Shadow Youth's Surge: 1 from 13th) is read at the user's level
    const cost = costAt(item.flags?.[MODULE_ID], pool?.level ?? actor?.level ?? 1);
    // (round 22) an evolving stand's card from an Act that isn't current gets no Spend button (the GM refuses its payment too)
    if (cost && pool.system.resources?.focus && !actGate(actor, item)) {
        const spent = message.getFlag(MODULE_ID, "spent");
        // (12-19, Astra round 5) the first use each combat costs no Stand Point (Pull Across): no Spend button on that card
        const fu = firstUseOf(item, actor, message.id);
        const waived = waivedCost(item, actor);
        if (!spent && waived) {
            const note = document.createElement("span");
            note.style.cssText = "flex:1 1 auto;text-align:center;opacity:.8";
            note.textContent = waived;
            row.append(note);
            // (12-19, Astra round 16 polish) the effective cost at the top of the card too
            const head = html.querySelector(".card-header");
            if (head && !html.querySelector(".stand-effective-cost")) {
                const top = document.createElement("p");
                top.className = "stand-effective-cost";
                top.style.cssText = "margin:2px 0;font-weight:bold";
                top.textContent = "Cost now: 1 action, no Stand Point (free from 13th)";
                head.after(top);
            }
        } else if (!spent && (fu?.free || freeReceipt(message, actor))) {
            const note = document.createElement("span");
            note.style.cssText = "flex:1 1 auto;text-align:center;opacity:.8";
            note.textContent = fu?.available ? "Free: first use this combat" : "Free: first use (resolved)";
            row.append(note);
        } else if (spent) {
            const note = document.createElement("span");
            note.style.cssText = "flex:1 1 auto;text-align:center;opacity:.8";
            note.textContent = `${spent} Stand Point${spent > 1 ? "s" : ""} spent`;
            row.append(note);
        } else if (pool.isOwner) {
            let busy = false;
            row.append(button(`Spend ${cost} Stand Point${cost > 1 ? "s" : ""}`, async () => {
                if (busy || message.getFlag(MODULE_ID, "spent")) return;
                busy = true;
                try { await payCard({ actorUuid: actor.uuid, messageId: message.id, cost }); } finally { busy = false; }
            }));
        }
    }
    // (Cole 12-23) a Suicidal character is the stand: nothing to manifest; its type's cards build or rebuild it
    if (owner && isOneBody(actor)) {
        if (["suicidal-stand", "remnant", "stand-apex", "manifest-stand"].includes(item.system.slug)) row.append(button(actor.getFlag(MODULE_ID, "build") ? "Rebuild stand (on this sheet)" : "Build stand (on this sheet)", () => buildStand(actor)));
    } else if (owner && item.system.slug === "manifest-stand") {
        const stand = standOf(actor);
        if (stand) {
            row.append(button(`Manifest / unmanifest ${stand.name}`, () => requestToggle(actor)));
            // (round 25) Long Arm's placement only while the stand is absent (an older card still refuses when clicked)
            if (hasLongArm(actor) && !standOut(actor)) row.append(button(`Manifest anywhere in range (Long Arm)`, () => longArmManifest(actor)));
            row.append(button("Rebuild stand", () => buildStand(actor)));
        } else row.append(button("Build stand", () => buildStand(actor)));
    }
    // (round 24) Long Arm's own card places the stand too; Stand Apex's card rebuilds the stand so the A+ stat applies
    if (owner && item.system.slug === "long-arm" && standOf(actor) && hasLongArm(actor)) {
        if (standOut(actor)) row.append(button(`Unmanifest ${standOf(actor).name} (manifest again to pick a square)`, () => requestToggle(actor)));
        else row.append(button("Manifest anywhere in range (Long Arm)", () => longArmManifest(actor)));
    }
    if (owner && item.system.slug === "stand-apex" && standOf(actor)) row.append(button("Rebuild stand (apply A+)", () => buildStand(actor)));
    if (owner) for (const el of rewindButtons(item, actor, button)) row.append(el);
    if (owner) for (const el of abilityButtons(item, actor, button, message)) row.append(el);
    // (0.5.1) a re-render must not add a second row
    html.querySelectorAll(".stand-buttons").forEach((el) => el.remove());
    if (row.children.length) html.querySelector(".message-content")?.append(row);
});

function button(label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.flex = "1 1 auto";
    b.addEventListener("click", (ev) => {
        ev.preventDefault();
        onClick();
    });
    return b;
}

/* -------------------------------------------- */
/* Shared Hit Points                            */
/* -------------------------------------------- */

Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (!game.settings.get(MODULE_ID, "sharedHp")) return;
    if (options[OPTION]?.both || options[MIRROR]) return;   // that client writes both bodies itself
    const changed = foundry.utils.getProperty(changes, "system.attributes.hp") ?? {};
    if (changed.value === undefined && changed.temp === undefined) return;
    const other = standOf(actor) ?? userOf(actor);
    // (12-19, Astra review) only a link that points both ways shares HP: a stale or one-way link never writes to a third actor
    const [u, st] = actor.type === "character" ? [actor, other] : [other, actor];
    if (!u || !st || !reciprocal(u.uuid, st.getFlag(MODULE_ID, "user"), u.getFlag(MODULE_ID, "stand"), st.uuid)) return;
    // Relentless Program: an automatic stand out of its user's sight keeps its own Hit Points
    if (st.getFlag(MODULE_ID, "outOfSight")) return;
    if (!runsHere(userId, other)) return;
    const mine = actor.system.attributes.hp, its = other.system.attributes.hp, update = {};
    if (changed.value !== undefined && its.value !== changed.value && its.value !== Math.min(changed.value, its.max)) update["system.attributes.hp.value"] = Math.min(changed.value, its.max);
    if ((changed.temp !== undefined || options.damageTaken) && (its.temp ?? 0) !== (mine.temp ?? 0)) update["system.attributes.hp.temp"] = mine.temp ?? 0;
    if (!Object.keys(update).length) return;
    // temporary Hit Points that ran out weren't damage
    const quiet = changed.value === undefined && !options.damageTaken ? { [`${MODULE_ID}-notDamage`]: true } : {};
    other.update(update, { ...quiet, [MIRROR]: true });
});

/** (12-19) Relentless Program (automatic stand, 7th): out of the user's sight the stand has its own HP (5 × level), damage to it doesn't
 *  reach the user, and it gains +2 to saves. Back in sight it shares the user's Hit Points again. */
async function setOutOfSight(stand, away) {
    const user = userOf(stand);
    if (!user || !stand.isOwner) return;
    const fx = stand.items.filter((i) => i.getFlag(MODULE_ID, "outOfSight"));
    if (away) {
        const hp = stand.system.attributes.hp;
        await stand.setFlag(MODULE_ID, "outOfSight", { max: hp.max });
        const own = 5 * user.level;
        await stand.update({ "system.attributes.hp.max": own, "system.attributes.hp.value": own });
        if (!fx.length) await stand.createEmbeddedDocuments("Item", [{ name: "Relentless Program (out of sight)", type: "effect", img: "icons/svg/eye.svg",
            system: { slug: "relentless-program-out-of-sight", description: { value: `<p>Out of ${foundry.utils.escapeHTML(user.name)}'s sight: own Hit Points, damage doesn't reach ${foundry.utils.escapeHTML(user.name)}, +2 to saves. Uncheck "Out of your sight" on the stand's sheet when it's back in sight.</p>` },
                duration: { value: -1, unit: "unlimited", expiry: null, sustained: false }, tokenIcon: { show: true },
                rules: [{ key: "FlatModifier", selector: "saving-throw", value: 2, label: "Relentless Program" }] },
            flags: { [MODULE_ID]: { outOfSight: true } } }]);
    } else {
        const saved = stand.getFlag(MODULE_ID, "outOfSight");
        await stand.unsetFlag(MODULE_ID, "outOfSight");
        const uhp = user.system.attributes.hp;
        await stand.update({ "system.attributes.hp.max": saved?.max ?? uhp.max, "system.attributes.hp.value": Math.min(uhp.value, saved?.max ?? uhp.max) });
        if (fx.length) await stand.deleteEmbeddedDocuments("Item", fx.map((i) => i.id));
    }
}

/* -------------------------------------------- */
/* Stand builder                                */
/* -------------------------------------------- */

/** Open the guided stand builder for a user actor (creates the stand, or updates the linked one). */
function buildStand(user) {
    return openBuilder(user, { stand: linkedStand(user), getStand: () => linkedStand(user), linkStand, requestBuild });
}

/** A player who can't create actors sends the finished build to the GM, who creates the stand. */
function requestBuild(user, build) {
    if (!game.users.activeGM) {
        // (0.5.10) keep the build on the character: the GM's client creates the stand from it the next time a GM logs in
        user.setFlag(MODULE_ID, "pendingBuild", build);
        ui.notifications.info("No GM is logged in. Your stand is saved and will be created the next time a GM logs in. (A GM can let players create it at once: turn on the module's \"Prepare a stand actor\" setting, or give players Foundry's Create New Actors permission.)");
        return null;
    }
    game.socket.emit(SOCKET, { type: "build", userUuid: user.uuid, build });
    ui.notifications.info("Stand sent to the GM to create.");
    return null;
}

async function buildFromSocket({ userUuid, build }) {
    const user = await fromUuid(userUuid);
    if (user) await applyBuild(user, build, { stand: linkedStand(user), linkStand });
}

// When the Stand User feature lands on a character, offer the builder to the player who added it.
Hooks.on("createItem", (item, options, userId) => {
    if (userId !== game.user.id || !["stand-user", "stand-eidolon"].includes(item.system?.slug) || item.actor?.type !== "character") return;
    const actor = item.actor;
    setTimeout(async () => {
        const go = await foundry.applications.api.DialogV2.confirm({
            window: { title: "Build your stand" },
            content: "<p>Build your stand now? The builder asks for its type, name, size, stat grades, attacks and attribute boosts.</p>",
        });
        if (go) buildStand(actor);
    }, 500);
});

// When the user reaches a level with new stand choices (boosts at 5/10/15/20, Stand Transcendence at 17), the player who
// owns the character gets the builder, prefilled, to pick them.
Hooks.on("updateActor", (actor, changes, options, userId) => {
    const level = foundry.utils.getProperty(changes, "system.details.level.value");
    if (level === undefined || game.user.isGM || !actor.isOwner) return;
    const build = (isOneBody(actor) ? actor : standOf(actor))?.getFlag(MODULE_ID, "build");
    if (!build) return;
    const due = [5, 10, 15, 17, 20].some((at) => level >= at && (at === 17 ? !build.transcendPicked : !(build.boosts?.[at]?.length === 4)));
    if (due) setTimeout(() => {
        ui.notifications.info(`${actor.name} reached level ${level}: choose your stand's new attribute boosts.`);
        buildStand(actor);
    }, 800);
});

// (0.5.6) Stands built before Stand Power was automated: rebuild once from the saved build so they get the effect.
Hooks.once("ready", () => {
    if (game.user !== game.users.activeGM) return;
    for (const stand of game.actors) {
        const build = stand.getFlag(MODULE_ID, "build"), user = userOf(stand);
        if (!build || !user || isOneBody(user) || stand.itemTypes.effect?.some((e) => e.getFlag(MODULE_ID, "power"))) continue;
        applyBuild(user, build, { stand, linkStand }).catch((e) => console.error(MODULE_ID, e));
    }
});

// (12-19, Astra round 12) feats the build reads (Endless Colony's halved area weakness): gaining or losing one recalculates the stand
const BUILD_FEATS = ["endless-colony"];
for (const hook of ["createItem", "deleteItem"])
    Hooks.on(hook, (item, options, userId) => {
        const actor = item.parent;
        if (actor?.type !== "character" || !BUILD_FEATS.includes(item.slug ?? item.system?.slug)) return;
        const stand = standOf(actor);
        if (!runsHere(userId, actor, stand)) return;
        const build = stand?.getFlag(MODULE_ID, "build");
        if (stand && build) applyBuild(actor, build, { stand, linkStand }).catch((e) => console.error(MODULE_ID, e));
    });

// When the user levels up, the GM recalculates the stand from its saved build.
Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (foundry.utils.getProperty(changes, "system.details.level.value") === undefined) return;
    const stand = standOf(actor);
    if (!runsHere(userId, actor, stand)) return;
    const build = stand?.getFlag(MODULE_ID, "build");
    if (stand && build) applyBuild(actor, build, { stand, linkStand }).catch((e) => console.error(MODULE_ID, e));
});

/* -------------------------------------------- */
/* Stand actions on the stand's sheet (0.5.9)    */
/* -------------------------------------------- */

// (Cole 12-08 "Put the stand's actions on the stand sheet too") Every action item the module gives the user (Stand Ability
// actions, type-feature actions such as Blinding Speed or Read the Flow) is copied onto the linked stand actor, so it shows
// on the stand's Actions too. Copies carry flags.<module>.mirror = the user's item id; they're added and removed as the
// user's items come and go (levels, ability swaps). Manifest Stand stays on the user only.
const USER_ONLY = new Set(["manifest-stand", "ghostly-stand-body"]);
function isStandAction(item) {
    const src = item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "";
    return item.type === "action" && src.startsWith(`Compendium.${MODULE_ID}.`) && !USER_ONLY.has(item.system?.slug);
}
const syncing = new Map();
function syncStandActions(user, userId) {
    if (!user || user.type !== "character" || !runsHere(userId, user, standOf(user))) return;
    clearTimeout(syncing.get(user.id));
    syncing.set(user.id, setTimeout(() => {
        syncing.delete(user.id);
        doSync(user).catch((e) => console.error(MODULE_ID, "stand action sync", e));
    }, 400));
}
async function doSync(user) {
    const stand = standOf(user);
    if (!stand) return;
    const wanted = new Map(user.items.filter(isStandAction).map((i) => [i.id, i]));
    const mirrors = stand.items.filter((i) => i.getFlag(MODULE_ID, "mirror"));
    const stale = mirrors.filter((i) => !wanted.has(i.getFlag(MODULE_ID, "mirror"))).map((i) => i.id);
    const have = new Set(mirrors.map((i) => i.getFlag(MODULE_ID, "mirror")));
    const add = [...wanted.values()].filter((i) => !have.has(i.id)).map((i) => {
        const data = i.toObject();
        delete data._id;
        foundry.utils.setProperty(data, `flags.${MODULE_ID}.mirror`, i.id);
        delete data.flags?.pf2e?.grantedBy;
        return data;
    });
    if (stale.length) await stand.deleteEmbeddedDocuments("Item", stale);
    if (add.length) await stand.createEmbeddedDocuments("Item", add);
}
Hooks.on("createItem", (item, options, userId) => { if (isStandAction(item) && item.actor) syncStandActions(item.actor, userId); });
Hooks.on("deleteItem", (item, options, userId) => { if (isStandAction(item) && item.actor) syncStandActions(item.actor, userId); });
// (12-19, Astra review) a changed user action (refresh after an update, an edited description, new uses) updates its copy on the stand
Hooks.on("updateItem", (item, changes, options, userId) => {
    if (!isStandAction(item) || item.actor?.type !== "character" || options?.standMirror) return;
    const stand = standOf(item.actor);
    if (!stand || !runsHere(userId, item.actor, stand)) return;
    const copy = stand.items.find((i) => i.getFlag(MODULE_ID, "mirror") === item.id);
    if (!copy) return;
    const data = item.toObject();
    delete data._id; delete data.flags?.pf2e?.grantedBy;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.mirror`, item.id);
    copy.update(data, { standMirror: true, diff: true }).catch((e) => console.error(MODULE_ID, "stand mirror update", e));
});
// at login: the GM catches every stand up; with no GM, a player catches up their own character's
Hooks.once("ready", () => {
    for (const a of game.actors) {
        if (a.type !== "character" || !standOf(a)) continue;
        // (one player per character: the first active owner by id)
        const owner = game.users.filter((u) => u.active && !u.isGM && a.testUserPermission(u, "OWNER")).sort((x, y) => x.id.localeCompare(y.id))[0];
        if (game.users.activeGM || owner === game.user) syncStandActions(a);
    }
});


/* -------------------------------------------- */
/* Stands without a GM (0.5.10)                  */
/* -------------------------------------------- */

const STAND_FEATURES = ["stand-user", "stand-eidolon"];
const isStandUser = (a) => a?.type === "character" && a.items.some((i) => STAND_FEATURES.includes(i.system?.slug));
async function prepareShell(actor) {
    if (game.user !== game.users.activeGM || !isStandUser(actor)) return;
    const pending = actor.getFlag(MODULE_ID, "pendingBuild");
    if (!isOneBody(actor) && !standOf(actor) && (pending || game.settings.get(MODULE_ID, "standShells"))) await createStand(actor);
    if (pending) {
        await applyBuild(actor, pending, { stand: linkedStand(actor), linkStand });
        await actor.unsetFlag(MODULE_ID, "pendingBuild");
    }
    // (0.5.11) a stand a player made alone joins the user's party when a GM logs in
    const stand = standOf(actor);
    if (stand?.getFlag(MODULE_ID, "build"))
        for (const party of actor.parties ?? []) if (!party.members?.includes(stand)) await party.addMembers?.(stand).catch(() => {});
}
Hooks.once("ready", async () => {
    if (game.user !== game.users.activeGM) return;
    for (const a of game.actors) await prepareShell(a).catch((e) => console.error(MODULE_ID, "stand shell", e));
});
Hooks.on("createItem", (item) => {
    if (STAND_FEATURES.includes(item.system?.slug) && item.actor) prepareShell(item.actor).catch((e) => console.error(MODULE_ID, "stand shell", e));
});

/* -------------------------------------------- */
/* Point calculator button (0.5.16)             */
/* -------------------------------------------- */

// A button at the top of the Journal tab opens the Stand Ability point calculator for anyone.
Hooks.on("renderJournalDirectory", (app, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    const where = root?.querySelector(".header-actions") ?? root?.querySelector(".directory-header");
    if (!where || where.querySelector(".stand-calc-open")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "stand-calc-open";
    b.innerHTML = '<i class="fa-solid fa-calculator"></i> Stand Design';
    b.title = "Stand Ability Design Worksheet";
    b.addEventListener("click", (e) => { e.preventDefault(); openCalculator(); });
    where.append(b);
});
