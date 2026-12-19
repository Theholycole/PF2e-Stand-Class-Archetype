// (12-19) Show each Stand Ability child's context box on the character sheet (expanded action), its chat card and its item sheet.
// It goes into the text PF2e renders (getDescriptionData), not into system.description.value, so nothing that parses the rules
// text sees it: no new costs, rolls or condition buttons come from it.
import { contextBox } from "./context-math.js";
const MODULE_ID = "pf2e-stand-class-archetype";

export function registerActionContext() {
    const proto = CONFIG.Item.documentClass?.prototype;
    if (!proto?.getDescriptionData || proto.getDescriptionData.standContext) return;
    const original = proto.getDescriptionData;
    const wrapped = async function (...args) {
        const data = await original.apply(this, args);
        const box = contextBox(this.getFlag?.(MODULE_ID, "reminder"));
        return box ? { ...data, value: box + (data?.value ?? "") } : data;
    };
    wrapped.standContext = true;
    proto.getDescriptionData = wrapped;

    // the item sheet's own description tab shows the stored text; put the box (Price open) above it
    Hooks.on("renderItemSheet", async (app, html) => {
        const item = app.item ?? app.document;
        const reminder = item?.getFlag?.(MODULE_ID, "reminder");
        if (!reminder) return;
        const root = html?.[0] ?? html;
        const tab = root?.querySelector?.('.tab[data-tab="description"]');
        if (!tab || tab.querySelector(".stand-context")) return;
        const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(contextBox(reminder, { open: true }));
        tab.insertAdjacentHTML("afterbegin", enriched);
    });
}
