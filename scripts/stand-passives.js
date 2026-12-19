// (0.5.28, Cole 12-12 "The passives on a stand ability should show in the action tab of the character sheet") PF2e's character Actions
// tab lists only actions, reactions and free actions under Encounter. This adds a "Passives" list after them: every passive action item
// the character has (each stand ability's "(passive)" pieces, granted at their level). Click the name to open its text, the icon to post it.
const MODULE_ID = "pf2e-stand-class-archetype";

function row(item) {
    const li = document.createElement("li");
    li.className = "action item stand-passive";
    li.dataset.itemId = item.id;
    li.dataset.uuid = item.uuid;
    li.innerHTML = `<a class="icon item-image framed stand-passive-chat" data-tooltip="Post to chat"><img src="${item.img}"><i class="fa-solid fa-message"></i></a>
        <h4 class="name"><a class="stand-passive-toggle">${foundry.utils.escapeHTML(item.name)}</a></h4>
        <div class="item-controls"><a class="stand-passive-edit" data-tooltip="PF2E.EditItemTitle"><i class="fa-solid fa-fw fa-edit"></i></a></div>
        <div class="item-summary" hidden="hidden"></div>`;
    li.querySelector(".stand-passive-chat").addEventListener("click", (ev) => { ev.preventDefault(); item.toMessage(ev).catch?.(() => {}); });
    li.querySelector(".stand-passive-edit").addEventListener("click", (ev) => { ev.preventDefault(); item.sheet.render(true); });
    li.querySelector(".stand-passive-toggle").addEventListener("click", async (ev) => {
        ev.preventDefault();
        const box = li.querySelector(".item-summary");
        if (!box.hidden) { box.hidden = true; return; }
        if (!box.dataset.filled) {
            box.innerHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(item.system.description.value ?? "", { rollData: item.getRollData?.(), relativeTo: item, secrets: item.isOwner });
            box.dataset.filled = "1";
        }
        box.hidden = false;
    });
    return li;
}

const fromModule = (item) => String(item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "").startsWith(`Compendium.${MODULE_ID}.`);
/** The module's passive actions on the actor, by name (the Passives list). */
export const passiveItems = (actor) => (actor?.itemTypes?.action ?? []).filter((i) => i.system?.actionType?.value === "passive" && fromModule(i)).sort((a, b) => a.name.localeCompare(b.name));
/** PF2e's own rows ({ dataset: { itemId } }) that repeat one of those passives. */
export function nativeDuplicates(rows, items) {
    const ids = new Set(items.map((i) => i.id));
    return rows.filter((li) => !li.classList?.contains?.("stand-passive") && ids.has(li.dataset?.itemId));
}
function hideNative(li) {
    // (its header keeps PF2e's Create Action / Browse controls, so an emptied Free Actions list stays as PF2e shows an empty one)
    li.remove();
}

export function passivesSection(sheet, html) {
    const actor = sheet.actor;
    if (actor?.type !== "character") return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const panel = root?.querySelector('.actions-panel[data-tab="encounter"]');
    if (!panel) return;
    panel.querySelectorAll(".stand-passives").forEach((n) => n.remove());
    const items = passiveItems(actor);
    if (!items.length) return;
    // (round 38) PF2e 8.6 lists a passive action under Free Actions too: the module's own passives are shown once, under Passives (the
    // native row goes). Other passives are left where PF2e puts them.
    for (const li of nativeDuplicates([...panel.querySelectorAll("li[data-item-id]:not(.stand-passive)")], items)) hideNative(li);
    const header = document.createElement("header");
    header.className = "stand-passives";
    header.textContent = "Passives";
    const list = document.createElement("ol");
    list.className = "actions-list item-list directory-list stand-passives";
    for (const item of items) list.append(row(item));
    panel.append(header, list);
}

export function registerStandPassives() {
    Hooks.on("renderCharacterSheetPF2e", passivesSection);
}
