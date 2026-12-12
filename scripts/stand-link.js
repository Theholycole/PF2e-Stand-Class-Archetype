// (0.5.28, Cole 12-11 "Add stand link options 1, 2 and 3") Three ways the user's and the stand's sheets work together:
// 1. a header button on each sheet opens the linked one (user ↔ stand);
// 2. dropping one actor onto the other's sheet links them (a user character and a stand NPC, after a confirm);
// 3. the stand's sheet shows its user's Stand Points (with − / + for the user's owners), and a surge's "Spend Stand Point" button on a
//    stand's card spends the user's points (main.js, standPointPool).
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

const otherOf = (actor) => (actor?.type === "character" ? api.standOf(actor) : api.userOf(actor)) ?? null;
const isStandActor = (actor) => actor?.type === "npc" && (actor.system?.traits?.value?.includes("stand") || actor.items.some((i) => i.system?.slug === "ghostly-stand-body"));
const isUserActor = (actor) => actor?.type === "character";
const el = (html) => (html instanceof HTMLElement ? html : html?.[0] ?? null);

function headerButtons(sheet, buttons) {
    const actor = sheet.actor;
    const other = otherOf(actor);
    if (!other || !other.testUserPermission(game.user, "LIMITED")) return;
    buttons.unshift({
        label: actor.type === "character" ? "Stand" : "User",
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
    if (!user.isOwner || !stand.isOwner) { ui.notifications.warn("To link them you must own both the character and the stand."); return false; }
    if (api.standOf(user) === stand) { ui.notifications.info(`${stand.name} is already ${user.name}'s stand.`); return false; }
    const prevStand = api.standOf(user), prevUser = api.userOf(stand);
    const note = [prevStand ? `${user.name}'s current stand, ${prevStand.name}, will be unlinked.` : "", prevUser && prevUser !== user ? `${stand.name} is now ${prevUser.name}'s stand; it will be unlinked from them.` : ""].filter(Boolean).join(" ");
    const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Link stand" },
        content: `<p>Make <strong>${foundry.utils.escapeHTML(stand.name)}</strong> the stand of <strong>${foundry.utils.escapeHTML(user.name)}</strong>? They will share Hit Points, actions and Stand Points.</p>${note ? `<p>${foundry.utils.escapeHTML(note)}</p>` : ""}`,
    });
    if (!ok) return false;
    if (prevStand && prevStand !== stand && prevStand.isOwner) await prevStand.unsetFlag(MODULE_ID, "user");
    if (prevUser && prevUser !== user && prevUser.isOwner) await prevUser.unsetFlag(MODULE_ID, "stand");
    await api.linkStand(user, stand);
    return false;
}

function standPointsBar(sheet, html) {
    const stand = sheet.actor;
    if (stand?.type === "character") return;
    const user = api.userOf(stand);
    const focus = user?.system?.resources?.focus;
    const root = el(html);
    if (!focus || !root) return;
    root.querySelectorAll(".stand-points-bar").forEach((n) => n.remove());
    const bar = document.createElement("div");
    bar.className = "stand-points-bar";
    bar.style.cssText = "display:flex;align-items:center;gap:6px;padding:3px 8px;margin:2px 0;border:1px solid var(--color-border-light-tertiary,#999);border-radius:4px;font-weight:bold";
    const can = user.isOwner;
    bar.innerHTML = `<i class="fa-solid fa-star"></i><span>Stand Points (${foundry.utils.escapeHTML(user.name)}): ${focus.value} / ${focus.max}</span>` +
        (can ? `<span style="flex:1"></span><button type="button" data-d="-1" style="flex:0 0 26px;line-height:18px">−</button><button type="button" data-d="1" style="flex:0 0 26px;line-height:18px">+</button>` : "");
    bar.querySelectorAll("button").forEach((b) => b.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const f = user.system.resources.focus;
        const next = Math.clamp(f.value + Number(b.dataset.d), 0, f.max);
        if (next !== f.value) await user.update({ "system.resources.focus.value": next });
    }));
    const content = root.querySelector(".window-content form") ?? root.querySelector(".window-content") ?? root;
    content.prepend(bar);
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
