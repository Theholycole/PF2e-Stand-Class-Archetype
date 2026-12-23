// (0.5.28, Cole 12-11 "Add stand link options 1, 2 and 3") Three ways the user's and the stand's sheets work together:
// 1. a header button on each sheet opens the linked one (user ↔ stand);
// 2. dropping one actor onto the other's sheet links them (a user character and a stand NPC, after a confirm);
// 3. the stand's sheet shows its user's Stand Points (with − / + for the user's owners), and a surge's "Spend Stand Point" button on a
//    stand's card spends the user's points (main.js, standPointPool).
import { isOneBody } from "./one-body.js";
const MODULE_ID = "pf2e-stand-class-archetype";

let api = null;  // { linkStand, standOf, userOf } from main.js

/** The actor whose Stand Points a card of `actor` spends: a linked stand spends its user's. */
export function standPointPool(actor) {
    if (actor?.type !== "character") {
        const user = api?.userOf(actor);
        if (user?.system?.resources?.focus) return user;
    }
    return actor;
}

const oneBody = (actor) => actor?.type === "character" && isOneBody(actor);
const otherOf = (actor) => (actor?.type === "character" ? api.standOf(actor) : api.userOf(actor)) ?? null;
const isStandActor = (actor) => actor?.type === "npc" && (actor.system?.traits?.value?.includes("stand") || actor.items.some((i) => i.system?.slug === "ghostly-stand-body"));
const isUserActor = (actor) => actor?.type === "character";
const el = (html) => (html instanceof HTMLElement ? html : html?.[0] ?? null);

function headerButtons(sheet, buttons) {
    const actor = sheet.actor;
    // (Cole 12-23) a Suicidal character is the stand: its own sheet rebuilds it
    if (oneBody(actor) && actor.isOwner) buttons.unshift({ label: "Stand builder", class: "stand-rebuild", icon: "fa-solid fa-person-rays", onclick: () => api.buildStand(actor) });
    const other = otherOf(actor);
    if (!other || !other.testUserPermission(game.user, "LIMITED")) return;
    buttons.unshift({
        // (12-19, Astra review: the bare chain icon read as "repair link") names the sheet it opens
        label: `Open ${other.name}`,
        class: "stand-open-linked",
        icon: "fa-solid fa-link",
        onclick: () => other.sheet.render(true),
    });
}

async function dropLink(target, data) {
    if (data?.type !== "Actor") return true;
    const dropped = await fromUuid(data.uuid).catch(() => null);
    if (!dropped || dropped === target) return true;
    const user = isUserActor(target) ? target : isUserActor(dropped) ? dropped : null;
    const stand = isStandActor(target) ? target : isStandActor(dropped) ? dropped : null;
    if (!user || !stand) return true;  // not a user–stand pair: the sheet's own drop goes on
    if (oneBody(user)) { ui.notifications.warn(`${user.name} is a Suicidal stand: the character is the stand, so there is no second actor to link.`); return false; }
    if (!user.isOwner || !stand.isOwner) { ui.notifications.warn("To link them you must own both the character and the stand."); return false; }
    // (12-19, Astra S3) "already" only for a link that points both ways; a one-way link is repaired by this drop
    if (api.standOf(user) === stand && api.userOf(stand) === user) { ui.notifications.info(`${stand.name} is already ${user.name}'s stand.`); return false; }
    const prevStand = api.standOf(user), prevUser = api.userOf(stand);
    // (12-19, Astra review) no partial relinks: if an old partner can't be edited, its flag would keep pointing here
    const locked = [prevStand && prevStand !== stand && !prevStand.isOwner ? prevStand : null, prevUser && prevUser !== user && !prevUser.isOwner ? prevUser : null].filter(Boolean);
    if (locked.length) { ui.notifications.warn(`Can't relink: you don't own ${locked.map((a) => a.name).join(" and ")}, which is still linked. Ask the GM.`); return false; }
    const note = [prevStand ? `${user.name}'s current stand, ${prevStand.name}, will be unlinked.` : "", prevUser && prevUser !== user ? `${stand.name} is now ${prevUser.name}'s stand; it will be unlinked from them.` : ""].filter(Boolean).join(" ");
    const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Link stand" },
        content: `<p>Make <strong>${foundry.utils.escapeHTML(stand.name)}</strong> the stand of <strong>${foundry.utils.escapeHTML(user.name)}</strong>? They will share Hit Points, actions and Stand Points.</p>${note ? `<p>${foundry.utils.escapeHTML(note)}</p>` : ""}`,
    });
    if (!ok) return false;
    // an old partner is cleared only while it still points back here (never another pair's link)
    if (prevStand && prevStand !== stand && prevStand.isOwner && prevStand.getFlag(MODULE_ID, "user") === user.uuid) await prevStand.unsetFlag(MODULE_ID, "user");
    if (prevUser && prevUser !== user && prevUser.isOwner && prevUser.getFlag(MODULE_ID, "stand") === stand.uuid) await prevUser.unsetFlag(MODULE_ID, "stand");
    await api.linkStand(user, stand);
    return false;
}

function standPointsBar(sheet, html) {
    // (12-19, Cole: "it created a whole column ... the rest of the content had to be squished") The NPC sheet's form is a flex row
    // (sidebar | body): anything prepended to it becomes a third column. The points now sit inside the sidebar, under Hit Points,
    // styled as one of its subsections; without a sidebar (another sheet), at the top of the sheet body.
    const stand = sheet.actor;
    if (stand?.type === "character") return;
    const user = api.userOf(stand);
    const focus = user?.system?.resources?.focus;
    const root = el(html);
    if (!focus || !root) return;
    root.querySelectorAll(".stand-points-bar").forEach((n) => n.remove());
    const box = document.createElement("div");
    box.className = "subsection stand-points-bar";
    box.title = `${user.name}'s Stand Points: your stand's surges spend them.`;
    const can = user.isOwner;
    const btn = (d, label) => `<button type="button" data-d="${d}" aria-label="${label}" style="flex:0 0 22px;height:20px;line-height:16px;padding:0">${d < 0 ? "−" : "+"}</button>`;
    box.innerHTML = `<h4 style="margin:0">Stand Points</h4>` +
        `<div style="display:flex;align-items:center;gap:4px">` +
        (can ? btn(-1, "Spend a Stand Point") : "") +
        `<span style="flex:1;text-align:center;font-weight:bold">${focus.value} / ${focus.max}</span>` +
        (can ? btn(1, "Regain a Stand Point") : "") + `</div>`;
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const f = user.system.resources.focus;
        const next = Math.clamp(f.value + Number(b.dataset.d), 0, f.max);
        if (next !== f.value) await user.update({ "system.resources.focus.value": next });
    }));
    // (12-19, Astra review: "shared HP can damage the wrong actor") an automatic stand from 7th: Relentless Program's out-of-sight switch
    const build = stand.getFlag(MODULE_ID, "build") ?? user.getFlag(MODULE_ID, "build");
    if (build?.type === "automatic-stand" && user.level >= 7) {
        const away = !!stand.getFlag(MODULE_ID, "outOfSight");
        const row = document.createElement("label");
        row.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:4px;font-size:var(--font-size-12)";
        row.title = `Relentless Program: out of ${user.name}'s sight the stand has its own ${5 * user.level} Hit Points (damage to it doesn't reach ${user.name}) and +2 to saves.`;
        row.innerHTML = `<input type="checkbox" ${away ? "checked" : ""} ${can ? "" : "disabled"}> Out of your sight`;
        row.querySelector("input").addEventListener("change", (ev) => api.setOutOfSight?.(stand, ev.currentTarget.checked));
        box.append(row);
    }
    const sidebar = root.querySelector("section.sidebar");
    if (sidebar) {
        const after = sidebar.querySelector(".subsection.health") ?? sidebar.querySelector(".subsection.armor-class");
        if (after) after.after(box); else sidebar.append(box);
        return;
    }
    const body = root.querySelector(".npc-body, .sheet-body") ?? root.querySelector(".window-content") ?? root;
    body.prepend(box);
}

export function registerStandLink(fns) {
    api = fns;
    Hooks.on("getActorSheetHeaderButtons", headerButtons);
    Hooks.on("dropActorSheetData", (actor, _sheet, data) => {
        if (data?.type !== "Actor") return true;
        // only a user–stand pair is ours (the sheet's own drop goes on for anything else); the confirm is async, so the sheet's
        // drop is stopped first and the link made after it
        let dropped = null;
        try { dropped = fromUuidSync(data.uuid); } catch { dropped = null; }
        const pair = dropped && dropped !== actor && ((isUserActor(actor) && isStandActor(dropped)) || (isStandActor(actor) && isUserActor(dropped)));
        if (!pair) return true;
        dropLink(actor, data).catch((e) => console.error(MODULE_ID, "drop link", e));
        return false;
    });
    Hooks.on("renderActorSheet", standPointsBar);
    // the user's Stand Points changing: the stand's open sheet shows the new count
    Hooks.on("updateActor", (actor, changes) => {
        if (!foundry.utils.hasProperty(changes, "system.resources.focus")) return;
        const stand = actor.type === "character" ? api.standOf(actor) : null;
        if (stand?.sheet?.rendered) stand.sheet.render(false);
    });
}
