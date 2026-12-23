// (0.5.28, Cole 12-12 "The stand power effect should be locked so it cant be accidentally deleted") Effect: Stand Power (the stand's) and
// the user's Stand Grades effect are made and replaced only by the stand builder. Deleting one by hand is refused, with a pointer to the
// Manifest card's Rebuild stand button, which rewrites both.
const MODULE_ID = "pf2e-stand-class-archetype";
export const LOCKED = ["power", "grades"];
export const isLocked = (item) => item?.type === "effect" && LOCKED.some((flag) => item.getFlag?.(MODULE_ID, flag));

export function registerEffectLock() {
    Hooks.on("preDeleteItem", (item, options) => {
        if (!isLocked(item) || options?.[MODULE_ID]?.builder) return true;
        ui.notifications.warn(`${item.name} is kept by the Stand module and can't be deleted. To change or reset it, press ${item.getFlag?.(MODULE_ID, "oneBody") ? "Stand builder at the top of the sheet" : "Rebuild stand on the Manifest card"}.`);
        return false;
    });
}
