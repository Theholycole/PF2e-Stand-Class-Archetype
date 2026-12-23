// Trigger reminders (0.5.21, Cole 12-08 "give players reminders for the triggers of their reaction and free action
// abilities"). The active GM's client watches the table (attack and check rolls, Hit Point changes, token moves, turns,
// a stand manifesting) and, when one of a character's Stand reactions or free actions could trigger, whispers its owners a
// short card: the action, its trigger, what just happened and a button that posts the action. Reminders never spend
// anything or roll anything; the player decides. Which events each action listens for is in scripts/reminder-math.js.
import { isOneBody } from "./one-body.js";
import { STRIKE_SLUGS } from "./one-body-math.js";
import { contextLines } from "./context-math.js";
import { costAt } from "./cost-math.js";
import { tokenDistance } from "./automation-math.js";
import { TRIGGER_FALLBACK, firstMatch, rulesFor, standPointCost, triggerText, whyLine } from "./reminder-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const isGM = () => game.user === game.users.activeGM;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mode = () => game.settings.get(MODULE_ID, "reminders");

export function registerReminderSettings() {
    game.settings.register(MODULE_ID, "reminders", {
        name: "Reaction and free action reminders",
        hint: "When a Stand reaction or free action could trigger (an attack hits you, you fail a save by 2, an enemy moves into your stand's reach…), its owners get a private reminder card with a button to use it. Nothing is spent or rolled for them.",
        scope: "world",
        config: true,
        type: String,
        choices: { players: "Player characters", all: "Player characters and NPCs (NPC reminders go to the GM)", off: "Off" },
        default: "players",
    });
    game.settings.register(MODULE_ID, "remindersShow", {
        name: "Show me reaction reminders",
        hint: "Turn this off to hide the Stand reaction and free action reminder cards on this computer only.",
        scope: "client",
        config: true,
        type: Boolean,
        default: true,
    });
}

/* ---------- who holds what ---------- */

const standOf = (a) => { if (isOneBody(a)) return null; const u = a?.getFlag(MODULE_ID, "stand"); return u ? fromUuidSync(u) : null; };
const userOf = (a) => { const u = a?.getFlag(MODULE_ID, "user"); return u ? fromUuidSync(u) : null; };
const tokenOf = (actor, scene) => (actor ? scene?.tokens.find((t) => t.actor?.id === actor.id) ?? null : null);
const sq = (t) => { const g = t.parent?.grid.size ?? 100; return { x: Math.round(t.x / g), y: Math.round(t.y / g), w: t.width ?? 1, h: t.height ?? 1 }; };
const feet = (a, b) => (a && b ? tokenDistance(sq(a), sq(b)) : Infinity);

/** The reaction and free action items on an actor that have reminder rules (mirrored copies on a stand are skipped). */
function reminderItems(actor) {
    const out = [];
    for (const item of actor.items) {
        if (item.getFlag(MODULE_ID, "mirror")) continue;
        const src = item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? "";
        if (!src.startsWith(`Compendium.${MODULE_ID}.`)) continue;
        const rules = rulesFor(item.system?.slug);
        if (rules.length) out.push({ item, rules });
    }
    return out;
}

/** Everyone who can get a reminder: characters (and NPCs if the setting says so) holding a Stand reaction or free action. */
function holders() {
    const want = mode();
    if (want === "off") return [];
    const seen = new Map();
    const consider = (a) => {
        if (!a || seen.has(a.id) || a.getFlag(MODULE_ID, "user")) return;
        if (a.type !== "character" && !(want === "all" && a.type === "npc")) return;
        const items = reminderItems(a);
        if (items.length) seen.set(a.id, { actor: a, items });
    };
    for (const a of game.actors) consider(a);
    for (const t of canvas.scene?.tokens ?? []) consider(t.actor);
    return [...seen.values()];
}

/** How a token looks from a holder's side. */
function roleOf(token, holder) {
    const a = token?.actor;
    if (!a) return "other";
    if (a.id === holder.id) return "self";
    if (a.id === standOf(holder)?.id) return "stand";
    if (a.alliance && holder.alliance) return a.alliance === holder.alliance ? "ally" : a.alliance === "opposition" || holder.alliance === "opposition" ? "enemy" : "other";
    const disp = tokenOf(holder, token.parent)?.disposition ?? holder.prototypeToken?.disposition ?? 1;
    return token.disposition === disp ? "ally" : token.disposition === -disp ? "enemy" : "other";
}
function distFrom(token, holder) {
    const scene = token?.parent;
    const self = tokenOf(holder, scene), stand = tokenOf(standOf(holder), scene) ?? self;
    return { self: feet(token, self), stand: feet(token, stand) };
}
function ctxFor(holder, scene) {
    // (Cole 12-23) a Suicidal stand is its user: "your stand" is you, always beside you
    if (isOneBody(holder)) return { oneBody: true, standToSelf: 0, standReach: holder.system?.attributes?.reach?.base ?? 5, level: holder.level ?? 0 };
    const self = tokenOf(holder, scene), st = tokenOf(standOf(holder), scene);
    return { standToSelf: self && st ? feet(self, st) : null, standReach: standOf(holder)?.system?.attributes?.reach?.base ?? 5, level: holder.level ?? 0 };
}

/* ---------- sending ---------- */

const sent = new Set();
/** Whisper one reminder card. `key` stops the same event reminding twice. */
async function remind(holder, entry, ev, names, key) {
    const k = `${holder.id}|${entry.item.id}|${key}`;
    if (sent.has(k)) return;
    sent.add(k);
    if (sent.size > 2000) sent.clear();
    const item = entry.item, sys = item.system ?? {};
    // nothing left to spend: no reminder
    const freq = sys.frequency;
    if (freq && Number.isFinite(freq.value) && freq.value <= 0) return;
    const cost = item.flags?.[MODULE_ID]?.pointCost !== undefined ? costAt(item.flags[MODULE_ID], holder?.level ?? 1) : standPointCost(sys.description?.value);
    const focus = holder.system?.resources?.focus;
    if (cost && focus && focus.value < cost) return;

    const players = game.users.filter((u) => !u.isGM && u.active && holder.testUserPermission(u, "OWNER"));
    const whisper = (players.length ? players : game.users.filter((u) => u.isGM)).map((u) => u.id);
    const kind = sys.actionType?.value === "free" ? "Free action" : sys.slug === "stand-duo" ? "Ally reaction" : "Reaction";
    const trig = triggerText(sys.description?.value) || TRIGGER_FALLBACK[sys.slug] || "";
    const extras = [cost ? `costs ${cost} Stand Point${cost > 1 ? "s" : ""}` : "", freq?.max && !["turn", "round"].includes(freq.per) ? `${freq.value ?? freq.max}/${freq.max} left` : ""].filter(Boolean).join(", ");
    const content = `<div class="stand-reminder"><p><b>${kind} available: ${esc(item.name)}</b>${extras ? ` <i>(${esc(extras)})</i>` : ""}</p>`
        + (trig ? `<p><b>Trigger</b> ${esc(trig)}</p>` : "")
        + `<p>${esc(whyLine(ev, names))}</p>`
        // (12-19) the point-of-use reminder and the parent's Price, before the player spends the reaction
        + contextLines(item.getFlag?.(MODULE_ID, "reminder")).map((l) => `<p><i>${esc(l)}</i></p>`).join("")
        + `</div>`;
    await ChatMessage.create({
        content,
        whisper,
        speaker: ChatMessage.getSpeaker({ actor: holder }),
        flags: { [MODULE_ID]: { reminder: { itemUuid: item.uuid } } },
    });
}

/** Offer an event to every holder. `build(holder)` returns the event from that holder's side (or null). */
function dispatch(build, names, key) {
    for (const h of holders()) {
        const ev = build(h.actor);
        if (!ev) continue;
        const ctx = ctxFor(h.actor, canvas.scene);
        for (const entry of h.items) {
            if (firstMatch(entry.rules, ev, ctx)) remind(h.actor, entry, ev, names, key).catch((e) => console.error(MODULE_ID, "reminder", e));
        }
    }
}

/* ---------- table events ---------- */

const CHECKS = new Set(["attack-roll", "saving-throw", "skill-check", "perception-check", "check"]);
function rangedOf(message, ctx) {
    const opts = ctx.options ?? [];
    const item = message.item;
    if (opts.includes("item:ranged") || opts.some((o) => o.startsWith("item:range-increment")) || item?.isRanged) return true;
    if (opts.includes("item:melee") || item?.isMelee) return false;
    return null;
}
const tokenFrom = (uuid) => (uuid ? fromUuidSync(uuid) : null);

Hooks.on("createChatMessage", (message) => {
    if (!isGM() || mode() === "off") return;
    const ctx = message.flags?.pf2e?.context;
    if (!ctx?.type) return;
    const roller = message.token ?? tokenOf(message.actor, canvas.scene);
    if (ctx.type === "damage-roll") {
        // a stand's Strike dealt damage: its user's "your stand's Strike damages a creature" actions
        const one = isOneBody(message.actor) && STRIKE_SLUGS.includes(message.item?.slug);
        const user = one ? message.actor : userOf(message.actor);
        if (user && /strike|melee|weapon/.test(`${ctx.options?.join(" ")} ${message.item?.type}`))
            dispatch((h) => (h.id === user.id ? { kind: "standStrikeDamage" } : null), {}, message.id);
        return;
    }
    if (!CHECKS.has(ctx.type) || !ctx.outcome) return;
    const total = message.rolls?.[0]?.total;
    const dc = ctx.dc?.value;
    const margin = Number.isFinite(total) && Number.isFinite(dc) ? dc - total : null;
    const names = { roller: roller?.name ?? message.actor?.name, attacker: roller?.name ?? message.actor?.name };
    if (ctx.type === "attack-roll") {
        const target = tokenFrom(ctx.target?.token) ?? (ctx.target?.actor ? tokenOf(fromUuidSync(ctx.target.actor), canvas.scene) : null);
        names.target = target?.name;
        const ranged = rangedOf(message, ctx);
        if (target && roller) dispatch((h) => ({
            kind: "attack", outcome: ctx.outcome, ranged,
            targetRole: roleOf(target, h), targetDist: distFrom(target, h),
            attackerRole: roleOf(roller, h), attackerDist: distFrom(roller, h),
        }), names, `${message.id}|a`);
    }
    if (roller) dispatch((h) => ({ kind: "check", checkType: ctx.type, outcome: ctx.outcome, margin, rollerRole: roleOf(roller, h), rollerDist: distFrom(roller, h) }), names, `${message.id}|c`);
    else if (message.actor) dispatch((h) => (message.actor.id === h.id ? { kind: "check", checkType: ctx.type, outcome: ctx.outcome, margin, rollerRole: "self", rollerDist: { self: 0, stand: 0 } } : null), names, `${message.id}|c`);
});

// Hit Points: kept per actor so a drop can be told apart from a heal (the active GM sees every update)
const hp = new Map();
const recentDrop = new Map();
Hooks.once("ready", () => { for (const a of game.actors) { const v = a.system?.attributes?.hp?.value; if (Number.isFinite(v)) hp.set(a.id, v); } });
Hooks.on("updateActor", (actor, changes) => {
    const now = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (now === undefined) return;
    const before = hp.get(actor.id);
    hp.set(actor.id, now);
    if (!isGM() || mode() === "off" || !Number.isFinite(before) || now >= before) return;
    // shared Hit Points: the partner's matching update is the same hit, not a second one
    const partner = standOf(actor) ?? userOf(actor);
    const pk = partner && [actor.id, partner.id].sort().join("|");
    if (pk) {
        const last = recentDrop.get(pk);
        if (last && last.value === now && Date.now() - last.at < 2000 && last.actor !== actor.id) return;
        recentDrop.set(pk, { value: now, at: Date.now(), actor: actor.id });
    }
    const t = tokenOf(actor, canvas.scene);
    const roleFor = (h) => (actor.id === h.id ? "self" : actor.id === standOf(h)?.id ? "stand" : t ? roleOf(t, h) : "other");
    const key = `${actor.id}|${before}>${now}|${Math.floor(Date.now() / 1000)}`;
    dispatch((h) => ({ kind: "damage", role: roleFor(h) }), {}, `${key}|d`);
    if (now <= 0 && before > 0) {
        dispatch((h) => ({ kind: "zero", role: roleFor(h) }), { target: actor.name }, `${key}|z`);
        if (actor.type === "npc" && t) dispatch((h) => ({ kind: "death", dist: distFrom(t, h) }), { target: t.name }, `${key}|x`);
    }
});

// Token moves: a cache of where each token was, so a move has a start and an end
const where = new Map();
const remember = (t) => where.set(t.id, { x: t.x, y: t.y, width: t.width, height: t.height, parent: t.parent });
Hooks.on("canvasReady", () => { where.clear(); for (const t of canvas.scene?.tokens ?? []) remember(t); });
Hooks.on("createToken", (token) => {
    remember(token);
    if (!isGM() || mode() === "off") return;
    // a stand's token appearing is its user manifesting it
    const user = userOf(token.actor);
    if (user) dispatch((h) => (h.id === user.id ? { kind: "manifest" } : null), {}, `${token.id}|m`);
});
Hooks.on("updateToken", (token, changes) => {
    if (!("x" in changes) && !("y" in changes)) return;
    const prev = where.get(token.id);
    remember(token);
    if (!isGM() || mode() === "off" || !prev) return;
    const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : `t${Math.floor(Date.now() / 6000)}`;
    const old = { ...prev, parent: token.parent };
    dispatch((h) => {
        const role = roleOf(token, h);
        if (role === "self" || role === "stand") return null;
        const self = tokenOf(h, token.parent), st = tokenOf(standOf(h), token.parent) ?? self;
        if (!self) return null;
        return { kind: "move", role, before: { self: feet(old, self), stand: feet(old, st) }, after: { self: feet(token, self), stand: feet(token, st) } };
    }, { mover: token.name }, `${token.id}|${round}`);
});

// Turns and rounds
Hooks.on("updateCombat", (combat, changes) => {
    if (!isGM() || mode() === "off" || !combat.started) return;
    if ("round" in changes) dispatch(() => ({ kind: "roundStart" }), {}, `${combat.id}|r${combat.round}`);
    if ("turn" in changes || "round" in changes) {
        const actor = combat.combatant?.actor;
        if (!actor) return;
        const helpless = ["unconscious", "paralyzed", "petrified", "stunned"].some((c) => actor.hasCondition?.(c));
        // (12-17 book) every creature's turn start goes out: Six-Second Rewind triggers on any of them
        const t = combat.combatant?.token;
        dispatch((h) => ({ kind: "turnStart", role: actor.id === h.id ? "self" : actor.id === standOf(h)?.id ? "stand" : t ? roleOf(t, h) : "other", helpless }), {}, `${combat.id}|${combat.round}.${combat.turn}`);
    }
});

/* ---------- the card's button ---------- */

Hooks.on("renderChatMessageHTML", (message, html) => {
    const flag = message.getFlag(MODULE_ID, "reminder");
    if (!flag) return;
    if (!game.settings.get(MODULE_ID, "remindersShow")) { html.style.display = "none"; return; }
    html.querySelectorAll(".stand-reminder-buttons").forEach((el) => el.remove());
    const item = fromUuidSync(flag.itemUuid);
    if (!item?.isOwner) return;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `Use ${item.name}`;
    b.addEventListener("click", (ev) => { ev.preventDefault(); item.toMessage?.(); });
    const row = document.createElement("div");
    row.className = "stand-reminder-buttons";
    row.style.cssText = "display:flex;gap:4px;margin-top:4px";
    row.append(b);
    html.querySelector(".message-content")?.append(row);
});
