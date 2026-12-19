// (round 35, found live) A stand is on its user's side. PF2e gives an actor with no alliance set "party" only when a player owns it,
// else "opposition": a premade's stand or a GM-run stand nobody has been assigned came out as its own user's enemy, so it couldn't
// flank with its user or the party (Colony's Many Hands included). A stand with no alliance of its own now reads its user's.
// Read at runtime only: nothing is written to the actors. A stand given an alliance on purpose keeps it.
const MODULE_ID = "pf2e-stand-class-archetype";

/** The alliance a stand should have: its own set one, else its user's (null when it isn't a stand or has no user). */
export function standAlliance(actor, own) {
    const userUuid = actor?.flags?.[MODULE_ID]?.user;
    if (!userUuid) return own;
    const set = actor?._source?.system?.details?.alliance;
    if (set !== undefined) return own;
    const user = fromUuidSync(userUuid);
    if (!user || user === actor || user.flags?.[MODULE_ID]?.user) return own;
    return user.alliance;
}

export function registerStandAlliance() {
    Hooks.once("init", () => install(CONFIG.Actor?.documentClass));
}
export function install(cls) {
    let proto = cls?.prototype, d = null;
    while (proto && !(d = Object.getOwnPropertyDescriptor(proto, "alliance"))) proto = Object.getPrototypeOf(proto);
    if (!d?.get || d.get.__standAlliance) return false;
    const orig = d.get;
    const get = function () { return standAlliance(this, orig.call(this)); };
    get.__standAlliance = true;
    Object.defineProperty(proto, "alliance", { ...d, get });
    return true;
}
