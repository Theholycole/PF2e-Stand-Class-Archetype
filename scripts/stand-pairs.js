// (12-19, Astra review, Cole's play notes) A player who owns a character must also own its stand, or the stand's automation (shared
// HP, surges, its own sheet) silently stops working for them. The GM is asked, never changed silently: once at login for every
// pair, and whenever a character's or stand's ownership changes. Links that don't point both ways are listed too, without changes.
import { isOneBody } from "./one-body.js";
import { missingOwners, pairsBothWays, reciprocal, withOwners } from "./stand-pairs-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
let api = null;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

function pairs() {
    // (12-19, Astra S3) from both sides: a character whose stand doesn't point back, and a stand whose character doesn't
    const links = game.actors.contents.map((a) => a.type === "character"
        ? { uuid: a.uuid, kind: "user", partner: a.getFlag(MODULE_ID, "stand") ?? null }
        : { uuid: a.uuid, kind: "stand", partner: a.getFlag(MODULE_ID, "user") ?? null });
    return pairsBothWays(links).map(({ userUuid, standUuid }) => ({ user: fromUuidSync(userUuid), stand: fromUuidSync(standUuid) }))
        .filter(({ user, stand }) => user?.documentName === "Actor" && stand?.documentName === "Actor")
        .filter(({ user }) => !isOneBody(user));   // (Cole 12-23) a Suicidal stand has no second actor: an old link is one-body.js's to clear
}

function problems(list) {
    const owners = [], broken = [];
    for (const { user, stand } of list) {
        if (!reciprocal(user.uuid, stand.getFlag(MODULE_ID, "user"), user.getFlag(MODULE_ID, "stand"), stand.uuid)) { broken.push({ user, stand }); continue; }
        const ids = missingOwners(user._source.ownership, stand._source.ownership).filter((id) => game.users.get(id) && !game.users.get(id).isGM);
        if (ids.length) owners.push({ user, stand, ids });
    }
    return { owners, broken };
}

let asking = false;
const waiting = new Map();
async function check(list) {
    if (asking || game.user !== game.users.activeGM) return;
    const { owners, broken } = problems(list);
    if (!owners.length && !broken.length) return;
    asking = true;
    try {
        const rows = owners.map(({ user, stand, ids }) => `<li><strong>${esc(user.name)}</strong> is owned by ${ids.map((id) => esc(game.users.get(id).name)).join(", ")}, who can't control <strong>${esc(stand.name)}</strong>.</li>`).join("");
        const bad = broken.map(({ user, stand }) => `<li>${stand.getFlag(MODULE_ID, "user") === user.uuid ? `<strong>${esc(stand.name)}</strong> points at <strong>${esc(user.name)}</strong>, but the character isn't linked to it` : `<strong>${esc(user.name)}</strong> points at <strong>${esc(stand.name)}</strong>, but the stand isn't linked back`}. Drop the stand on the character's sheet to relink it.</li>`).join("");
        const content = (rows ? `<p>Stand automation only works for players who own both sheets:</p><ul>${rows}</ul>` : "") + (bad ? `<p>Links that don't point both ways (shared HP is off for these):</p><ul>${bad}</ul>` : "");
        if (!owners.length) { ChatMessage.create({ content: `<p><strong>Stand links</strong></p>${content}`, whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id) }); return; }
        const ok = await foundry.applications.api.DialogV2.confirm({
            window: { title: "Stand ownership" },
            content: content + "<p>Give those players Owner on their stands?</p>",
            yes: { label: "Give Owner" }, no: { label: "Leave as is" },
        });
        if (!ok) return;
        // (12-19 live check) re-read at the click: a fix made while the prompt was open isn't redone
        const now = problems(list).owners;
        for (const { stand, ids } of now) await stand.update({ ownership: withOwners(stand._source.ownership, ids) }, { diff: false, recursive: false });
        if (now.length) ui.notifications.info(`Stand ownership updated for ${now.length} stand${now.length === 1 ? "" : "s"}.`);
    } finally { asking = false; }
}

export function registerStandPairs(fns) {
    api = fns;
    Hooks.once("ready", () => setTimeout(() => check(pairs()).catch((e) => console.error(MODULE_ID, "stand pairs", e)), 1500));
    Hooks.on("updateActor", (actor, changes) => {
        if (!("ownership" in changes) || game.user !== game.users.activeGM) return;
        const user = actor.type === "character" ? actor : api.userOf(actor);
        const stand = actor.type === "character" ? api.standOf(actor) : actor;
        // (12-19 live check) wait a moment: a GM giving ownership on the character and then the stand isn't asked in between
        if (!user || !stand) return;
        clearTimeout(waiting.get(user.id));
        waiting.set(user.id, setTimeout(() => { waiting.delete(user.id); check([{ user, stand }]).catch((e) => console.error(MODULE_ID, "stand pairs", e)); }, 1500));
    });
}

export { problems as pairProblems };
