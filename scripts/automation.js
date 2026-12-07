// Ability automation (0.5.2). Chat-card buttons and GM-side hooks for the Stand Abilities that need the most tracking at the table:
//   1 start-of-turn upkeep (rule elements in content/abilities.mjs) and melee retaliation (Ice Armor, Devouring Flesh)
//   2 delayed hits (Slow Shot, Meteor Call, Time Stop, Bomb Touch, Loop's bomb)
//   3 damage mirroring (Pain Link, Shared Fate, Redirect Misfortune)
//   4 counters and marks (Iron Blood, Lucky Break, Puppet Marks, Duplicate, Card Storage, Phase Store, Paper Seal, free uses)
//   5 zones that prompt saves (Aging, Mold, Rage Field, Liquid Ground, Virus, False Sun, Fog Puppets)
//   6 minions (Wish Golems, Invisible Dead, Storybook, Life-Giving)
//   7 forced movement (Erasure, Gravity Flip)
// Everything that changes a document runs on the active GM's client (players' clicks go through the module socket). Saves roll
// against the user's stand DC; damage is rolled once and applied per creature by its degree of success, through PF2e's
// applyDamage, so resistances and weaknesses apply. What a card can't know (who the area really spares, cover, "the GM decides")
// stays with the GM: every card lists what it did.
import * as M from "./automation-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const SOCKET = `module.${MODULE_ID}`;
const EFFECTS = `${MODULE_ID}.stand-effects`;
const isGM = () => game.user === game.users.activeGM;
const flagKey = (k) => `flags.${MODULE_ID}.${k}`;
const QUIET = { [MODULE_ID]: { quiet: true } };

/* ==================================================================== */
/* Helpers                                                              */
/* ==================================================================== */

const grid = () => canvas.scene?.grid.size ?? 100;
/** A token document as squares: { id, x, y, w, h }. */
function sq(t) {
    const g = t.parent?.grid.size ?? grid();
    return { id: t.id, x: Math.round(t.x / g), y: Math.round(t.y / g), w: t.width ?? 1, h: t.height ?? 1 };
}
const tokenOf = (actor, scene = canvas.scene) => scene?.tokens.find((t) => t.actor?.id === actor?.id) ?? null;
function standActor(user) {
    const uuid = user?.getFlag(MODULE_ID, "stand");
    return uuid ? fromUuidSync(uuid) : null;
}
function userActor(stand) {
    const uuid = stand?.getFlag(MODULE_ID, "user");
    return uuid ? fromUuidSync(uuid) : null;
}
/** Ranges are measured from the stand: its token if it's on the scene, else the user's. */
const sourceToken = (user) => tokenOf(standActor(user)) ?? tokenOf(user);
const standDC = (actor) => actor?.getStatistic?.("stand")?.dc?.value ?? 10 + (actor?.level ?? 0);
const lvOf = (actor) => actor?.level ?? 1;
/** Allies of a user: PF2e's alliance (party / opposition) when both have one, else the token disposition. */
function isAlly(t, user) {
    const a = t.actor;
    if (a?.alliance && user?.alliance) return a.alliance === user.alliance;
    const disp = tokenOf(user)?.disposition ?? user.prototypeToken?.disposition ?? 1;
    return t.disposition === disp;
}
const isUserSide = (t, user) => t.actor && (t.actor.id === user.id || t.actor.id === standActor(user)?.id);
const targetsNow = () => [...game.user.targets].map((t) => t.document);
const names = (list) => list.map((t) => t.name).join(", ");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const DamageRoll = () => CONFIG.Dice.rolls.find((r) => r.name === "DamageRoll");

async function rollDamage(formula) {
    const roll = await new (DamageRoll())(formula).evaluate();
    return roll;
}
/** A damage roll's parts, so the same roll can be applied to several creatures at different multipliers. */
const partsOf = (roll) => roll.instances.map((i) => ({ total: i.total, type: i.type, persistent: !!i.persistent, formula: i.head?.formula ?? i.formula }));

/** Apply rolled parts to a token at a multiplier (basic saves: 2, 1, ½, 0). Persistent parts land only at full or double. */
async function applyParts(t, parts, mult = 1, { persistent = mult >= 1 } = {}) {
    if (!t?.actor || mult <= 0) return 0;
    const bits = [];
    let total = 0;
    for (const p of parts) {
        if (p.persistent) { if (persistent) bits.push(`${p.formula.replace(/\[.*$/, "")}[persistent,${p.type}]`); continue; }
        const n = Math.floor(p.total * mult);
        if (n > 0) { bits.push(`(${n})[${p.type}]`); total += n; }
    }
    if (!bits.length) return 0;
    const roll = await rollDamage(bits.length === 1 ? bits[0] : `{${bits.join(",")}}`);
    await t.actor.applyDamage({ damage: roll, token: t });
    return total;
}

async function addCondition(actor, slug, value = 1) {
    if (!actor) return;
    let cur = actor.itemTypes.condition.find((c) => c.slug === slug);
    if (!cur) { await actor.increaseCondition(slug); cur = actor.itemTypes.condition.find((c) => c.slug === slug); }
    if (cur && cur.value !== null && cur.value !== undefined && value > cur.value) await cur.update({ "system.value.value": value });
}
async function raiseCondition(actor, slug, by, max = 99) {
    const cur = actor?.itemTypes.condition.find((c) => c.slug === slug);
    const next = Math.min(max, (cur?.value ?? 0) + by);
    if (next > 0) await addCondition(actor, slug, next);
    return next;
}
async function removeCondition(actor, slug) {
    const cur = actor?.itemTypes.condition.find((c) => c.slug === slug);
    if (cur) await cur.delete();
}

/** Roll a creature's save against a DC. Returns the degree of success (0 critical failure … 3 critical success). */
async function rollSave(actor, save, dc, { mod = 0, label = "Stand", traits = [] } = {}) {
    const stat = actor?.saves?.[save];
    if (!stat) return 1;
    const modifiers = mod ? [new game.pf2e.Modifier({ label, modifier: mod, type: "circumstance" })] : [];
    const roll = await stat.roll({ dc: { value: dc }, skipDialog: true, modifiers, extraRollOptions: ["stand", ...traits.map((t) => `item:trait:${t}`)] });
    return roll?.degreeOfSuccess ?? 1;
}
const DEGREE = ["critical failure", "failure", "success", "critical success"];
const BASIC = [2, 1, 0.5, 0];

async function effectSource(name) {
    const pack = game.packs.get(EFFECTS);
    const doc = (await pack?.getDocuments({ name }))?.[0];
    return doc?.toObject() ?? null;
}
/** Put (or refresh) a module effect on an actor. `badge` sets a counter; `extraRules` adds rule elements; `data` merges. */
async function putEffect(actor, name, { badge = null, extraRules = [], data = {}, flags = {} } = {}) {
    const src = await effectSource(name);
    if (!src || !actor) return null;
    const existing = actor.itemTypes.effect.find((e) => e.name === name && e.getFlag(MODULE_ID, "origin") === flags.origin);
    if (existing) {
        const upd = { "system.start.value": game.time.worldTime, "system.start.initiative": game.combat?.combatant?.initiative ?? null };
        if (badge !== null) upd["system.badge.value"] = badge;
        await existing.update(upd);
        return existing;
    }
    src.system.rules.push(...extraRules);
    if (badge !== null) src.system.badge = { ...(src.system.badge ?? { type: "counter", labels: null }), value: badge };
    src.system.start = { value: game.time.worldTime, initiative: game.combat?.combatant?.initiative ?? null };
    foundry.utils.mergeObject(src, data);
    src.flags[MODULE_ID] = { ...(src.flags[MODULE_ID] ?? {}), ...flags };
    const [made] = await actor.createEmbeddedDocuments("Item", [src]);
    return made;
}
const effectOn = (actor, name, origin) => actor?.itemTypes.effect.find((e) => e.name === name && (!origin || e.getFlag(MODULE_ID, "origin") === origin)) ?? null;

/** Foundry's "displace" movement (no path, no animation). */
async function displace(scene, moves) {
    if (!moves.length) return;
    const g = scene.grid.size;
    const docs = moves.map((m) => ({ _id: m.id, x: m.x * g, y: m.y * g }));
    await scene.updateEmbeddedDocuments("Token", docs, {
        animate: false, [MODULE_ID]: { rewind: true },
        movement: Object.fromEntries(docs.map((m) => [m._id, { waypoints: [{ x: m.x, y: m.y, action: "displace" }], showRuler: false, autoRotate: false }])),
    });
}

/** Whisper to the GM and the user's owners, or post publicly. */
async function card(actor, title, lines, { actions = [], whisperGM = false, html = "" } = {}) {
    let content = `<p><strong>${title}</strong></p>${lines.length ? `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : ""}${html}`;
    content = await foundry.applications.ux.TextEditor.implementation.enrichHTML(content, { rollData: actor?.getRollData?.() ?? {} });
    const data = { content, speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined, flags: { [MODULE_ID]: { auto: actions } } };
    if (whisperGM) data.whisper = [...new Set([...ChatMessage.getWhisperRecipients("GM"), ...game.users.filter((u) => actor?.testUserPermission(u, "OWNER"))].map((u) => u.id))];
    return ChatMessage.create(data);
}

/** Stand Points: spend one (false and a warning if there are none). */
async function spendPoint(actor, n = 1) {
    const focus = actor.system.resources?.focus;
    if (!focus || focus.value < n) { ui.notifications.warn(`${actor.name} doesn't have ${n} Stand Point${n > 1 ? "s" : ""}.`); return false; }
    await actor.update({ "system.resources.focus.value": focus.value - n });
    return true;
}

/** Per-combat free uses (Time Skip, Redirect Misfortune, Accelerate, Rage Field): free while any are left, then a surge. */
async function useFree(actor, key, { surge = true } = {}) {
    const combat = game.combat;
    const free = M.FREE_USES[key]?.(lvOf(actor)) ?? 0;
    const used = combat?.getFlag(MODULE_ID, `free.${actor.id}.${key}`) ?? 0;
    if (combat?.started) await combat.update({ [flagKey(`free.${actor.id}.${key}`)]: used + 1 }, QUIET);
    if (used < free) return { ok: true, text: `free (${free - used - 1} free left this combat)` };
    if (!surge) return { ok: false, text: "already used this combat" };
    return (await spendPoint(actor)) ? { ok: true, text: "1 Stand Point spent" } : { ok: false, text: "no Stand Points" };
}

/* ==================================================================== */
/* Resolving: saves, damage and conditions, on the GM's client           */
/* ==================================================================== */

/**
 * Resolve an effect on creatures. damage: a formula (rolled once for everyone) or null. save: "fortitude" | "reflex" | "will" |
 * null (no save). basic: damage by degree. outcome(degree, t) → { conditions:[[slug, value]], increase:[[slug, by, max]], notes,
 * remove:[slug], mult } for extra rules. Returns the lines for the card.
 */
async function resolve({ actor, tokens, title, damage = null, save = null, basic = true, outcome = null, mod = 0, traits = [], noSaveMult = 1, perToken = null }) {
    const dc = standDC(actor);
    const roll = damage ? await rollDamage(damage) : null;
    const parts = roll ? partsOf(roll) : [];
    if (roll) await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${title}: damage (applied below)` });
    const lines = [];
    for (const t of tokens) {
        if (!t?.actor) continue;
        const degree = save ? await rollSave(t.actor, save, dc, { mod, label: title, traits }) : null;
        const o = outcome ? (outcome(degree, t) ?? {}) : {};
        let mult = save && basic ? BASIC[degree] : save ? (degree <= 1 ? 1 : 0) : noSaveMult;
        if (o.mult !== undefined) mult = o.mult;
        if (perToken?.[t.id] !== undefined) mult *= perToken[t.id];
        const dealt = parts.length ? await applyParts(t, parts, mult, { persistent: o.persistent ?? (save ? degree <= 1 : true) }) : 0;
        for (const [slug, v] of o.conditions ?? []) await addCondition(t.actor, slug, v);
        for (const [slug, by, max] of o.increase ?? []) await raiseCondition(t.actor, slug, by, max);
        for (const slug of o.remove ?? []) await removeCondition(t.actor, slug);
        if (o.untilEnd?.length && game.combat?.started) {
            const cur = game.combat.getFlag(MODULE_ID, `untilEnd.${t.id}`) ?? [];
            await game.combat.update({ [flagKey(`untilEnd.${t.id}`)]: [...new Set([...cur, ...o.untilEnd])] }, QUIET);
        }
        const bits = [];
        if (degree !== null) bits.push(DEGREE[degree]);
        if (parts.length) bits.push(dealt ? `${dealt} damage${mult === 2 ? " (double)" : mult === 0.5 ? " (half)" : ""}` : "no damage");
        const conds = [...(o.conditions ?? []).map(([s, v]) => `${s}${v > 1 || ["frightened", "sickened", "clumsy", "enfeebled", "drained", "stupefied", "slowed", "stunned"].includes(s) ? ` ${v}` : ""}`), ...(o.increase ?? []).map(([s, by]) => `${s} +${by}`)];
        if (conds.length) bits.push(conds.join(", "));
        if (o.notes?.length) bits.push(o.notes.join("; "));
        lines.push(`${esc(t.name)}: ${bits.join(" · ") || "no effect"}`);
    }
    return { lines, roll, dc };
}

/* ==================================================================== */
/* GM operations (players' clicks are sent here)                        */
/* ==================================================================== */

const OPS = {};
/** Run an operation: here if this is the active GM, else on the GM's client. */
export function run(op, args = {}) {
    if (isGM()) return OPS[op](args);
    if (!game.users.activeGM) return ui.notifications.warn("A GM must be logged in for this.");
    game.socket.emit(SOCKET, { type: "auto", op, args: { ...args, from: game.user.id } });
}
export function autoFromSocket({ op, args }) {
    if (!OPS[op]) return;
    return OPS[op](args);
}
const toks = (ids, scene = canvas.scene) => (ids ?? []).map((id) => scene?.tokens.get(id)).filter(Boolean);
const actorFrom = (uuid) => (uuid ? fromUuidSync(uuid) : null);

/* ---------- group 1: retaliation ---------- */

OPS.retaliate = async ({ actorUuid, attackerId, amount, type, source }) => {
    const actor = actorFrom(actorUuid), t = canvas.scene.tokens.get(attackerId);
    if (!t) return;
    const dealt = await applyParts(t, [{ total: amount, type }], 1);
    await card(actor, `${source}: ${t.name} takes ${dealt} ${type}`, []);
};

/* ---------- group 2: delayed hits ---------- */

/** A delayed effect lands at the start of the owner's turn: { id, kind, owner, turns, ... } in combat flags. */
async function addPending(entry) {
    const combat = game.combat;
    if (!combat?.started) { ui.notifications.warn("Delayed effects need a running combat."); return false; }
    const list = combat.getFlag(MODULE_ID, "pending") ?? [];
    await combat.update({ [flagKey("pending")]: [...list, { id: foundry.utils.randomID(), ...entry }] }, QUIET);
    return true;
}

OPS.slowShot = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), user = tokenOf(actor);
    const target = toks(targetIds)[0];
    if (!target || !user) return ui.notifications.warn("Target the creature you shot first.");
    // the held attack: this actor's last attack roll
    const msg = game.messages.contents.findLast((m) => m.actor?.id === actor.id && m.flags.pf2e?.context?.type === "attack-roll");
    const ok = await addPending({ kind: "slow-shot", owner: actorUuid, turns: 1, from: sq(user), at: sq(target), targetId: target.id, messageId: msg?.id ?? null, outcome: msg?.flags.pf2e.context.outcome ?? null });
    if (ok) await card(actor, `Slow Shot hangs in the air toward ${target.name}`, [`It lands at the start of ${actor.name}'s next turn if ${target.name} is still in the shot's line.`, msg ? `Held result: ${msg.flags.pf2e.context.outcome ?? "?"}.` : "Roll the Strike now; the card at your next turn reads its result."]);
};

OPS.slowVolley = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const target = toks(targetIds)[0];
    if (!target) return ui.notifications.warn("Target the creature first.");
    const marked = canvas.scene.tokens.filter((t) => t.actor && (t.id === target.id || (!isAlly(t, actor) && !isUserSide(t, actor) && M.tokenDistance(sq(target), sq(t)) <= 5)));
    const ok = await addPending({ kind: "slow-volley", owner: actorUuid, turns: 1, marks: marked.map((t) => ({ id: t.id, ...sq(t) })) });
    if (ok) await card(actor, `Slow volley loosed at ${target.name}`, [`Lands at the start of your next turn on: ${names(marked)}.`, "A creature that moves more than 10 ft before then takes half."]);
};

OPS.meteor = async ({ actorUuid, point, size, openSky, indoors, follow, surge }) => {
    const actor = actorFrom(actorUuid);
    const ok = await addPending({ kind: "meteor", owner: actorUuid, turns: indoors ? 2 : 1, point, size, openSky, follow: follow ?? null, surge: !!surge });
    if (!ok) return;
    const region = await drawArea({ label: surge ? "Meteor (surge)" : "Meteor", point, radius: surge ? M.meteorSurge(lvOf(actor), openSky).burst : size === 5 ? 0 : size, square: size === 5 && !surge, user: actor });
    const combat = game.combat;
    const list = combat.getFlag(MODULE_ID, "pending");
    list.at(-1).region = region?.id ?? null;
    await combat.update({ [flagKey("pending")]: list }, QUIET);
    await card(actor, `${actor.name} calls a meteor${surge ? " (surge)" : ""}`, [`It lands at the start of ${indoors ? "your turn after next (indoors)" : "your next turn"}${follow ? ", following the marked creature" : ""}.`]);
};

async function landPending(entry, combat) {
    const actor = actorFrom(entry.owner), lv = lvOf(actor), scene = combat.scene ?? canvas.scene;
    if (entry.kind === "slow-shot") {
        const t = scene.tokens.get(entry.targetId);
        const inLine = t && M.onLine(entry.from, entry.at, sq(t));
        const msg = entry.messageId ? game.messages.get(entry.messageId) : null;
        return card(actor, `Slow Shot lands${t ? ` on ${t.name}` : ""}`, [
            t ? (inLine ? `${t.name} is still in the shot's line: the held result applies (${msg?.flags.pf2e?.context?.outcome ?? "see the held roll"}).` : `${t.name} moved out of the line: the shot misses.`) : "The target is gone.",
            "The target was off-guard to it and couldn't react; on a hit it's off-guard for 1 round. Roll damage from the held Strike's card.",
        ], { whisperGM: true });
    }
    if (entry.kind === "slow-volley") {
        const dice = lv >= 17 ? Math.max(16, M.dice.halfS(lv) + M.dice.D(lv)) : M.dice.S(lv);
        const tokens = [], half = {};
        for (const m of entry.marks) {
            const t = scene.tokens.get(m.id);
            if (!t) continue;
            tokens.push(t);
            if (M.tokenDistance(m, sq(t)) > 10) half[t.id] = 0.5;
        }
        const { lines } = await resolve({ actor, tokens, title: "Slow volley", damage: `(${dice}d6)[piercing]`, save: "reflex", perToken: half, outcome: (d) => (d <= 1 ? { conditions: [["off-guard", 1]], notes: ["the off-guard lasts until the end of that turn"] } : {}) });
        return card(actor, "Slow volley lands", lines);
    }
    if (entry.kind === "meteor") {
        let point = entry.point;
        if (entry.follow) { const f = scene.tokens.get(entry.follow); if (f) point = { x: sq(f).x, y: sq(f).y, square: true }; }
        const inArea = (t) => (entry.size === 5 && !entry.surge ? M.tokenDistance({ x: point.x, y: point.y }, sq(t)) === 0 || (sq(t).x <= point.x && point.x < sq(t).x + sq(t).w && sq(t).y <= point.y && point.y < sq(t).y + sq(t).h) : M.inBurst(point.x, point.y, sq(t), entry.surge ? M.meteorSurge(lv, entry.openSky).burst : entry.size));
        const hit = scene.tokens.filter((t) => t.actor && inArea(t) && !isUserSide(t, actor));
        let lines;
        if (entry.surge) {
            const s = M.meteorSurge(lv, entry.openSky);
            const half = Math.ceil(s.dice / 2), rest = s.dice - half;
            ({ lines } = await resolve({ actor, tokens: hit, title: "Meteor (surge)", damage: `{(${half}d6)[bludgeoning],(${rest}d6)[fire]}`, save: "reflex", outcome: (d) => ({ conditions: [...(d <= 1 ? [["frightened", d === 0 ? 2 : 1]] : []), ...(d === 0 || (entry.openSky && d <= 1) ? [["prone", 1]] : []), ...(entry.openSky && d <= 1 ? [["dazzled", 1]] : [])] }) }));
        } else {
            const n = M.meteorDice(lv, entry.size, entry.openSky);
            const half = Math.ceil(n / 2), rest = n - half;
            ({ lines } = await resolve({ actor, tokens: hit, title: "Meteorite", damage: `{(${half}d6)[bludgeoning],(${rest}d6)[fire]}`, save: "reflex", outcome: (d) => ({ conditions: [...(d <= 1 ? [["frightened", d === 0 ? 2 : 1]] : []), ...(d === 0 && entry.openSky ? [["prone", 1]] : [])] }) }));
            // splash on creatures within 5 ft of the square, allies included (not you: your meteors burn up before you)
            const splash = M.meteorSplash(lv);
            const near = scene.tokens.filter((t) => t.actor && !hit.includes(t) && !isUserSide(t, actor) && M.tokenDistance({ x: point.x, y: point.y }, sq(t)) <= 5);
            for (const t of near) { await applyParts(t, [{ total: splash, type: "fire" }]); lines.push(`${esc(t.name)}: ${splash} fire splash`); }
        }
        if (entry.region) await scene.regions.get(entry.region)?.delete();
        lines.push(`Allies within 30 ft of your stand have resistance ${Math.floor(1.5 * lv)} against this meteor (Meteor aura): heal them that much if it hit them.`);
        return card(actor, "The meteor lands", lines);
    }
}

/* Time Stop: charges (the ability's "time-stop" resource), held Strikes. */
OPS.timeStop = async ({ actorUuid, mode }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    if (mode === "stop" || mode === "surge") {
        if (actor.getFlag(MODULE_ID, "timeStop")) return ui.notifications.warn("Time is already stopped.");
        if (mode === "stop") {
            const r = actor.getResource?.("time-stop");
            if (!r || r.value < 1) return ui.notifications.warn("No Time Stop charges left (they come back after 10 minutes of rest).");
            await actor.updateResource("time-stop", r.value - 1);
        } else if (!(await spendPoint(actor))) return;
        await actor.setFlag(MODULE_ID, "timeStop", { at: Date.now() });
        const n = lv >= 17 ? 3 : lv >= 5 ? 2 : 1;
        return card(actor, `${actor.name} stops time`, [`Take ${n} action${n > 1 ? "s" : ""} while every other creature is frozen${lv >= 17 ? " (at most 2 Strikes or throws)" : lv >= 9 ? " (one can be a Stride)" : ""}.`, "Strikes and throws made now hang in the air: press Time resumes when you're done."]);
    }
    if (mode === "resume") {
        const st = actor.getFlag(MODULE_ID, "timeStop");
        if (!st) return ui.notifications.warn("Time isn't stopped.");
        await actor.unsetFlag(MODULE_ID, "timeStop");
        const stand = standActor(actor);
        const held = game.messages.contents.filter((m) => m.timestamp >= st.at && [actor.id, stand?.id].includes(m.actor?.id) && m.flags.pf2e?.context?.type === "attack-roll");
        const lines = [];
        for (const m of held) {
            const ctx = m.flags.pf2e.context, t = ctx.target?.token ? fromUuidSync(ctx.target.token) : null;
            const out = ctx.outcome ?? "?";
            lines.push(`${m.item?.name ?? "Strike"} at ${t?.name ?? "?"}: ${out} (the target was off-guard: +2 to that roll against its AC)`);
            if (lv >= 5 && t?.actor && ["success", "criticalSuccess"].includes(out)) {
                const v = lv >= 17 ? (out === "criticalSuccess" ? 3 : 2) : out === "criticalSuccess" ? 2 : 1;
                await addCondition(t.actor, "frightened", v);
                lines.push(`${esc(t.name)}: frightened ${v} as the blows land at once`);
            }
        }
        return card(actor, "Time resumes", lines.length ? lines : ["No Strikes were held."]);
    }
    if (mode === "refill") {
        const r = actor.getResource?.("time-stop");
        if (r) await actor.updateResource("time-stop", r.max);
        return card(actor, `${actor.name}'s Time Stop charges come back (10 minutes of rest)`, []);
    }
};

/* Bomb Touch. Object bombs are squares on the scene; creature bombs are an effect on the creature. */
OPS.bombArm = async ({ actorUuid, point, targetIds, creature }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), b = M.bomb(lv);
    if (creature) {
        const t = toks(targetIds)[0];
        if (!t) return ui.notifications.warn("Target the creature your stand touched.");
        if (lv < 13 && !(await spendPoint(actor))) return;
        const d = await rollSave(t.actor, "fortitude", standDC(actor), { label: "Bomb Touch" });
        if (d === 3) return card(actor, `${t.name} shrugs off the creature bomb`, ["critical success: not armed"]);
        const mult = d === 2 ? 0.5 : d === 0 ? 2 : 1;
        await putEffect(t.actor, "Effect: Armed (Bomb Touch)", { flags: { origin: actor.uuid, mult } });
        return card(actor, `${t.name} is armed as a bomb`, [`${DEGREE[d]}: detonating deals ${mult === 2 ? "double" : mult === 0.5 ? "half (a weaker charge)" : "full"} bomb damage, no save.`]);
    }
    const bombs = actor.getFlag(MODULE_ID, "bombs") ?? [];
    const keep = [...bombs, point].slice(-b.max);
    await actor.setFlag(MODULE_ID, "bombs", keep);
    const region = await drawArea({ label: "Bomb", point, radius: 0, square: true, user: actor, alpha: 0.15 });
    await card(actor, `${actor.name}'s stand arms a bomb`, [`${keep.length} of ${b.max} bomb${b.max > 1 ? "s" : ""} armed. ${bombs.length >= b.max ? "The oldest one is disarmed." : ""}`], { whisperGM: true });
    if (region) await actor.setFlag(MODULE_ID, "bombRegions", [...(actor.getFlag(MODULE_ID, "bombRegions") ?? []), region.id].slice(-b.max));
};

OPS.bombDetonate = async ({ actorUuid, which, touchIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), b = M.bomb(lv), scene = canvas.scene;
    const formula = `(${b.dice}d6)[force]`;
    if (which === "touch") {
        const t = toks(touchIds)[0];
        if (!t) return ui.notifications.warn("Target the creature your stand hit.");
        const { lines } = await resolve({ actor, tokens: [t], title: "Killer Queen's touch", damage: formula });
        return card(actor, "The touched creature detonates (no save)", lines);
    }
    if (which === "creature") {
        const armed = scene.tokens.filter((t) => effectOn(t.actor, "Effect: Armed (Bomb Touch)", actor.uuid));
        if (!armed.length) return ui.notifications.warn("No armed creature on this scene.");
        const lines = [];
        for (const t of armed) {
            const e = effectOn(t.actor, "Effect: Armed (Bomb Touch)", actor.uuid);
            const r = await resolve({ actor, tokens: [t], title: "Creature bomb", damage: formula, noSaveMult: e.getFlag(MODULE_ID, "mult") ?? 1 });
            lines.push(...r.lines);
            await e.delete();
        }
        return card(actor, "Creature bomb detonates (no save)", lines);
    }
    const bombs = actor.getFlag(MODULE_ID, "bombs") ?? [];
    if (!bombs.length) return ui.notifications.warn("No object bomb is armed.");
    const going = lv >= 17 ? bombs : [bombs[0]];
    const count = new Map();
    for (const p of going) for (const t of scene.tokens) if (t.actor && M.inBurst(p.x, p.y, sq(t), b.burst)) count.set(t.id, (count.get(t.id) ?? 0) + 1);
    const all = [...count.keys()].map((id) => scene.tokens.get(id));
    const spared = all.filter((t) => isAlly(t, actor) || isUserSide(t, actor));
    const hit = all.filter((t) => !spared.includes(t));
    const extra = lv >= 17 ? Math.max(0, ...hit.map((t) => count.get(t.id) - 1)) : 0;
    const { lines } = await resolve({ actor, tokens: hit, title: "Bomb Touch", damage: `(${b.dice + extra}d6)[force]`, save: "reflex", outcome: (d) => (d === 0 ? { conditions: [["prone", 1]] } : {}) });
    if (spared.length) lines.push(`Spared (you choose): ${names(spared)}`);
    if (extra) lines.push(`Caught in several bursts: +${extra}d6 (rolled into the damage).`);
    const left = bombs.filter((p) => !going.includes(p));
    await actor.setFlag(MODULE_ID, "bombs", left);
    const regions = actor.getFlag(MODULE_ID, "bombRegions") ?? [];
    for (const id of regions.slice(0, going.length)) await scene.regions.get(id)?.delete();
    await actor.setFlag(MODULE_ID, "bombRegions", regions.slice(going.length));
    return card(actor, `${actor.name} detonates ${going.length > 1 ? "every bomb" : "a bomb"} (${b.burst}-ft burst)`, lines.length ? lines : ["Nobody was in the blast."]);
};

/* Loop's bomb in a willing ally: goes off on the first enemy that Strikes or targets it. */
OPS.loopPlant = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), t = toks(targetIds)[0];
    if (!t || !isAlly(t, actor)) return ui.notifications.warn("Target the willing ally to hide the bomb in.");
    for (const tok of canvas.scene.tokens) { const e = effectOn(tok.actor, "Effect: Loop Bomb", actor.uuid); if (e) await e.delete(); }
    await putEffect(t.actor, "Effect: Loop Bomb", { flags: { origin: actor.uuid } });
    await card(actor, `${actor.name} plants Loop's bomb in ${t.name}`, ["The first enemy that Strikes or targets them sets it off."], { whisperGM: true });
};

async function loopTrigger(hostToken, attackerToken) {
    const e = hostToken.actor?.itemTypes.effect.find((x) => x.name === "Effect: Loop Bomb");
    if (!e) return;
    const owner = actorFrom(e.getFlag(MODULE_ID, "origin"));
    if (!owner || !attackerToken?.actor || isAlly(attackerToken, hostToken.actor)) return;
    const lv = lvOf(owner);
    await e.delete();
    if (lv >= 9) {
        return card(owner, `Loop's bomb: ${attackerToken.name} targeted ${hostToken.name}`, ["You choose whether it goes off."], {
            whisperGM: true,
            actions: [{ label: "Set it off", op: "loopBoom", args: { actorUuid: owner.uuid, attackerId: attackerToken.id }, who: `owner:${owner.uuid}` }, { label: "Keep it (put it back)", op: "loopPlant", args: { actorUuid: owner.uuid, targetIds: [hostToken.id] }, who: `owner:${owner.uuid}` }],
        });
    }
    return OPS.loopBoom({ actorUuid: owner.uuid, attackerId: attackerToken.id });
}
OPS.loopBoom = async ({ actorUuid, attackerId }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), t = canvas.scene.tokens.get(attackerId);
    if (!t) return;
    const n = lv >= 9 ? M.dice.S(lv) : M.dice.halfS(lv);
    const { lines } = await resolve({ actor, tokens: [t], title: "Loop's bomb", damage: `(${n}d6)[force]` });
    if (lv >= 17) lines.push(`${esc(t.name)} loses its remaining actions this turn.`);
    return card(actor, `Loop's bomb goes off on ${t.name} (no save)`, lines);
};

/* ---------- group 3: damage mirroring ---------- */

OPS.painLink = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const max = lv >= 9 ? 2 : 1;
    const linked = canvas.scene.tokens.filter((t) => effectOn(t.actor, "Effect: Pain Link", actor.uuid));
    const lines = [];
    for (const t of toks(targetIds)) {
        if (linked.length >= max) { lines.push(`${esc(t.name)}: you can link only ${max} creature${max > 1 ? "s" : ""}.`); continue; }
        const { lines: l, } = await resolve({ actor, tokens: [t], title: "Pain Link", damage: `(${M.dice.D(lv)}d6)[mental]`, save: "will", outcome: (d) => (d <= 1 ? { notes: ["linked for 1 minute"] } : {}) });
        lines.push(...l);
        if (/failure/.test(l[0]) && !/success/.test(l[0])) {
            await putEffect(t.actor, "Effect: Pain Link", { flags: { origin: actor.uuid }, extraRules: lv >= 13 ? [{ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm", inMemoryOnly: true, alterations: [{ mode: "override", property: "badge-value", value: 1 }] }] : [] });
            linked.push(t);
        }
    }
    return card(actor, `${actor.name} reaches for a Pain Link`, lines);
};

/** When a user loses Hit Points: Pain Link hurts the hosts, and Shared Fate / Redirect Misfortune offer their reactions. */
async function onUserDamaged(actor, loss) {
    if (!actor || loss <= 0) return;
    const has = (slug) => actor.itemTypes.feat.some((i) => i.system.slug === slug);
    const lv = lvOf(actor), combat = game.combat, round = combat?.round ?? 0;
    // Pain Link
    for (const t of canvas.scene?.tokens ?? []) {
        const e = effectOn(t.actor, "Effect: Pain Link", actor.uuid);
        if (!e) continue;
        const half = Math.floor(loss / 2);
        const dealt = await applyParts(t, [{ total: half, type: "untyped" }]);
        const lines = [`${esc(t.name)} takes ${dealt} (half of ${loss})`];
        if (lv >= 17 && e.getFlag(MODULE_ID, "stunRound") !== round) {
            await addCondition(t.actor, "stunned", 1);
            await e.setFlag(MODULE_ID, "stunRound", round);
            lines.push(`${esc(t.name)} is stunned 1 (first time this round)`);
        }
        await card(actor, `Pain Link: ${actor.name} took ${loss}`, lines);
    }
    const used = (k) => combat?.getFlag(MODULE_ID, `round.${actor.id}.${k}`) === round;
    if (has("shared-fate") && !used("shared-fate")) {
        await card(actor, `Shared Fate: ${actor.name} took ${loss} damage`, [`Reaction (once per round): a creature within ${lv >= 9 ? 60 : 30} ft takes half (${Math.floor(loss / 2)}), basic Will. Target it, then press the button.`], {
            whisperGM: true, actions: [{ label: `Share ${Math.floor(loss / 2)} with the target`, op: "sharedFate", args: { actorUuid: actor.uuid, amount: Math.floor(loss / 2) }, who: `owner:${actor.uuid}`, targets: true }],
        });
    }
    if (has("redirect-misfortune") && !used("redirect-misfortune")) {
        const amount = Math.floor((loss * 3) / 4);
        await card(actor, `Redirect Misfortune: ${actor.name} took ${loss} damage`, [`Reaction (once per round, in a shaft of light): ¾ (${amount}) goes to a creature within ${lv >= 13 ? 60 : 30} ft instead (Will negates${lv >= 5 ? "; all of it on a failure" : ""}). Target it, then press the button.`], {
            whisperGM: true, actions: [{ label: "Redirect to the target", op: "redirect", args: { actorUuid: actor.uuid, loss }, who: `owner:${actor.uuid}`, targets: true }],
        });
    }
}
async function markRound(actor, key) {
    const combat = game.combat;
    if (combat?.started) await combat.update({ [flagKey(`round.${actor.id}.${key}`)]: combat.round }, QUIET);
}

OPS.sharedFate = async ({ actorUuid, amount, targetIds }) => {
    const actor = actorFrom(actorUuid), t = toks(targetIds)[0];
    if (!t) return ui.notifications.warn("Target the creature to share with.");
    await markRound(actor, "shared-fate");
    const { lines } = await resolve({ actor, tokens: [t], title: "Shared Fate", damage: `(${amount})[untyped]`, save: "will" });
    return card(actor, `Shared Fate: ${actor.name} shares the hurt`, lines);
};
OPS.woundShare = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), t = toks(targetIds)[0];
    if (!t) return ui.notifications.warn("Target the creature to share your wounds with.");
    const hp = actor.system.attributes.hp;
    const capRoll = await rollDamage(`(${lv >= 13 ? M.dice.halfC(lv) : M.dice.D(lv)}d6)[force]`);
    const n = Math.min(hp.max - hp.value, capRoll.total);
    const { lines } = await resolve({ actor, tokens: [t], title: "Share your wounds", damage: `(${n})[force]`, save: "will", outcome: (d) => (d === 0 ? { conditions: [["sickened", 1]] } : {}) });
    if ((hp.temp ?? 0) < 5) await actor.update({ "system.attributes.hp.temp": 5 }, QUIET);
    lines.push(`Missing ${hp.max - hp.value} HP, cap rolled ${capRoll.total}: ${n} force. ${esc(actor.name)} gains 5 temporary HP (1 minute).`);
    return card(actor, `${actor.name} shares their wounds`, lines);
};
OPS.redirect = async ({ actorUuid, loss, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), t = toks(targetIds)[0];
    if (!t) return ui.notifications.warn("Target the creature to redirect to.");
    const cost = await useFree(actor, "redirect-misfortune");
    if (!cost.ok) return;
    await markRound(actor, "redirect-misfortune");
    const d = await rollSave(t.actor, "will", standDC(actor), { label: "Redirect Misfortune" });
    const lines = [`${esc(t.name)}: ${DEGREE[d]} (${cost.text})`];
    if (d <= 1) {
        const amount = d <= 1 && lv >= 5 ? loss : Math.floor((loss * 3) / 4);
        const hp = actor.system.attributes.hp;
        await actor.update({ "system.attributes.hp.value": Math.min(hp.max, hp.value + amount) }, QUIET);
        const dealt = await applyParts(t, [{ total: amount, type: "untyped" }]);
        lines.push(`${amount} redirected: ${esc(actor.name)} gets it back, ${esc(t.name)} takes ${dealt}.`);
    } else lines.push("Negated: you keep the damage.");
    return card(actor, "Redirect Misfortune", lines);
};

/* ---------- group 4: counters and marks ---------- */

OPS.ironBlood = async ({ actorUuid, targetIds, surge }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const list = toks(targetIds).slice(0, surge && lv >= 13 ? 2 : 1);
    if (!list.length) return ui.notifications.warn("Target the creature first.");
    if (surge && !(await spendPoint(actor))) return;
    const formula = surge ? `(${M.dice.halfS(lv)}d6)[slashing]` : `{(${M.dice.D(lv)}d6)[slashing]}`;
    const { lines } = await resolve({
        actor, tokens: list, title: "Iron Blood", damage: formula, save: "fortitude",
        outcome: (d) => {
            const o = { conditions: [] };
            if (d <= 1) { o.ironLoss = true; if (surge) o.conditions.push(["sickened", 2]); if (lv >= 13) o.conditions.push(["clumsy", 1]); }
            if (d === 0) { if (lv >= 17) o.conditions.push(["drained", 1]); o.notes = ["1d6 persistent bleed"]; }
            return o;
        },
    });
    for (const t of list) {
        const line = lines.find((l) => l.startsWith(esc(t.name)));
        if (!/failure/.test(line ?? "")) continue;
        if (/critical failure/.test(line)) await applyParts(t, [{ persistent: true, formula: "1d6", type: "bleed" }], 1);
        const e = effectOn(t.actor, "Effect: Iron Loss");
        const n = Math.min(3, (e?.system.badge?.value ?? 0) + 1);
        await putEffect(t.actor, "Effect: Iron Loss", { badge: n, flags: { origin: actor.uuid, raisedAt: game.time.worldTime } });
        for (const [slug, v] of M.ironLoss(n).conditions) await addCondition(t.actor, slug, v);
        lines.push(`${esc(t.name)}: iron loss ${n}${M.ironLoss(n).suffocating ? " (suffocating: a Fortitude save at the end of each of its turns)" : ""}`);
    }
    return card(actor, `${actor.name} pulls iron from the blood${surge ? " (surge)" : ""}`, lines);
};

OPS.luck = async ({ actorUuid, targetIds, kind, points }) => {
    const actor = actorFrom(actorUuid), cap = M.luckCap(lvOf(actor));
    const name = kind === "bad" ? "Effect: Bad Luck" : "Effect: Luck";
    const lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, name);
        const n = Math.min(cap, (e?.system.badge?.value ?? 0) + points);
        await putEffect(t.actor, name, { badge: n, flags: { origin: e?.getFlag(MODULE_ID, "origin") ?? actor.uuid } });
        lines.push(`${esc(t.name)}: ${n} ${kind === "bad" ? "bad luck" : "luck"} (max ${cap}; the minute restarts)`);
    }
    return card(actor, kind === "bad" ? "Tear Cutter: bad luck" : "Lucky Break: luck", lines);
};

OPS.puppetMark = async ({ actorUuid, targetIds, limbs }) => {
    const actor = actorFrom(actorUuid), lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, "Effect: Puppet Marks", actor.uuid);
        const n = Math.min(4, (e?.system.badge?.value ?? 0) + limbs);
        await putEffect(t.actor, "Effect: Puppet Marks", { badge: n, flags: { origin: actor.uuid } });
        lines.push(`${esc(t.name)}: ${n} limb${n > 1 ? "s" : ""} marked${n >= 4 ? " (all four: controlled for 1 round, once per minute, with the 17th-level surge)" : ""}`);
    }
    return card(actor, "Puppet Marks", lines);
};
OPS.wrench = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    const marked = toks(targetIds).filter((t) => effectOn(t.actor, "Effect: Puppet Marks", actor.uuid));
    if (!marked.length) return ui.notifications.warn("Target a creature with one of your marks.");
    const { lines } = await resolve({ actor, tokens: marked.slice(0, 1), title: "Wrench", damage: `(${2 * M.dice.D(lv)}d6)[bludgeoning]`, save: "fortitude", outcome: (d) => (d <= 1 ? { conditions: [["prone", 1], ["off-guard", 1], ...(d === 0 ? [["stunned", 1]] : [])], notes: ["the off-guard lasts until the start of your next turn"] } : {}) });
    return card(actor, "Wrench", lines);
};

OPS.sticker = async ({ actorUuid, targetIds, part, surge }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), cap = M.stickerCap(lv);
    const have = canvas.scene.tokens.filter((t) => effectOn(t.actor, "Effect: Sticker", actor.uuid)).length;
    const lines = [];
    let n = have;
    for (const t of toks(targetIds)) {
        if (n >= cap) { lines.push(`You can keep only ${cap} creature stickers at once.`); break; }
        if (surge && !(await spendPoint(actor))) return;
        const enemy = !isAlly(t, actor);
        const rules = [];
        if (enemy) {
            rules.push({ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.AJh5ex99aV6VTggg", inMemoryOnly: true });
            const l = M.limbSticker(part, lv);
            if (l.condition) rules.push({ key: "GrantItem", uuid: { clumsy: "Compendium.pf2e.conditionitems.Item.i3OJZU2nk64Df3xm", enfeebled: "Compendium.pf2e.conditionitems.Item.MIRkyAjyBeXivMa7" }[l.condition[0]], inMemoryOnly: true, alterations: [{ mode: "override", property: "badge-value", value: l.condition[1] }] });
            if (l.speed) rules.push({ key: "FlatModifier", selector: "all-speeds", type: "status", value: l.speed, label: "Duplicate limb" });
        } else if (["hands", "arms", "legs", "limb"].includes(part)) {
            rules.push({ key: "GrantItem", uuid: "Compendium.pf2e.conditionitems.Item.nlCjDvLMf2EkV2dl", inMemoryOnly: true });
        }
        await putEffect(t.actor, "Effect: Sticker", { extraRules: rules, flags: { origin: actor.uuid, part, surge: !!surge, round: game.combat?.round ?? 0, enemy }, data: { name: "Effect: Sticker" } });
        n++;
        lines.push(`${esc(t.name)}: ${surge ? "duplicate-body sticker" : `${part} sticker`}${enemy ? " (off-guard until it comes off)" : ""}`);
    }
    return card(actor, "Duplicate: stickers", [...lines, `${n} of ${cap} creature stickers in use. They come off at the end of your next turn (the reunion).`]);
};
async function reunion(actor, t, e) {
    const lv = lvOf(actor);
    const formula = e.getFlag(MODULE_ID, "surge") ? `(${M.dice.S(lv)}d6)[force]` : `(${M.reunionDice(lv)}d6)[force]`;
    await e.delete();
    const { lines } = await resolve({ actor, tokens: [t], title: "Reunion", damage: formula, outcome: () => (lv >= 9 && e.getFlag(MODULE_ID, "enemy") ? { conditions: [["prone", 1]] } : {}) });
    return lines;
}
OPS.reunion = async ({ actorUuid, targetIds }) => {
    const actor = actorFrom(actorUuid), lines = [];
    for (const t of toks(targetIds)) {
        const e = effectOn(t.actor, "Effect: Sticker", actor.uuid);
        if (e) lines.push(...(await reunion(actor, t, e)));
    }
    return card(actor, "Duplicate: the reunion (no save)", lines.length ? lines : ["No sticker of yours on the target."]);
};

/* Card Storage, Phase Store, Paper Seal: what's stored, kept as flags on the user. */
OPS.store = async ({ actorUuid, key, entries }) => {
    const actor = actorFrom(actorUuid);
    await actor.setFlag(MODULE_ID, key, entries);
};
OPS.cardFlick = async ({ actorUuid, targetIds, index, surge }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), deck = actor.getFlag(MODULE_ID, "deck") ?? [];
    const card0 = deck[index], t = toks(targetIds)[0];
    if (!card0 || !t) return ui.notifications.warn("Pick a stored object and target a creature.");
    if (surge && !(await spendPoint(actor))) return;
    const formula = surge ? `(${M.dice.halfS(lv)}d6)[bludgeoning]` : `(${M.cardDamage(card0.bulk)})[bludgeoning]`;
    const { lines } = await resolve({ actor, tokens: [t], title: "Card Storage", damage: formula, save: "reflex" });
    deck.splice(index, 1);
    await actor.setFlag(MODULE_ID, "deck", deck);
    return card(actor, `A card bursts open at ${t.name}: ${esc(card0.name)}`, [...lines, "The object lands next to the target."]);
};
OPS.phaseRelease = async ({ actorUuid, targetIds, index }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), list = actor.getFlag(MODULE_ID, "phase") ?? [];
    const blow = list[index], t = toks(targetIds)[0];
    if (!blow || !t) return ui.notifications.warn("Pick a stored blow and target the creature that touched it.");
    const formula = blow.surge ? `(${M.dice.halfS(lv)}d6)[force]` : `(${blow.dice})[${blow.type || "bludgeoning"}]`;
    const { lines } = await resolve({ actor, tokens: [t], title: "Phase Store", damage: formula, save: "reflex", outcome: (d) => (d === 0 && lv >= 5 ? { conditions: [["off-guard", 1], ...(lv >= 17 ? [["immobilized", 1]] : [])], notes: ["thrown off its footing: the off-guard lasts until the end of your next turn"] } : {}) });
    list.splice(index, 1);
    await actor.setFlag(MODULE_ID, "phase", list);
    return card(actor, `A stored blow lands on ${t.name}`, lines);
};
OPS.unfold = async ({ actorUuid, targetIds, index }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), list = actor.getFlag(MODULE_ID, "seals") ?? [];
    const seal = list[index], tokens = toks(targetIds);
    if (!seal || !tokens.length) return ui.notifications.warn("Pick a sealed paper and target the creature (from 5th, every creature in the 10-ft burst).");
    const type = seal.type || "fire";
    const n = Math.ceil(M.dice.D(lv) / 2);
    const { lines } = await resolve({
        actor, tokens: lv >= 5 ? tokens : tokens.slice(0, 1), title: "Paper Seal", damage: `(${n}d6)[${type}]`, save: "reflex",
        outcome: (d) => (lv >= 17 ? (d === 0 ? { conditions: [["frightened", 2]] } : {}) : d === 1 ? { conditions: [["frightened", 1]] } : d === 0 ? { conditions: [["frightened", 2]], notes: [`1d6 persistent ${type}`] } : {}),
    });
    if (lv < 17) for (const t of tokens) { const l = lines.find((x) => x.startsWith(esc(t.name))); if (/critical failure/.test(l ?? "")) await applyParts(t, [{ persistent: true, formula: "1d6", type }]); }
    list.splice(index, 1);
    await actor.setFlag(MODULE_ID, "seals", list);
    return card(actor, `${actor.name} unfolds a sealed paper: ${esc(seal.name)}`, lines);
};

/* Free uses and quickened (Time Skip, Accelerate, Rage Field's 17th-level free surge). */
OPS.freeUse = async ({ actorUuid, key, label }) => {
    const actor = actorFrom(actorUuid);
    const r = await useFree(actor, key, { surge: key !== "accelerate-quicken" });
    if (!r.ok) return ui.notifications.warn(`${label}: ${r.text}.`);
    const lines = [r.text];
    if (key === "accelerate-quicken") {
        const stand = standActor(actor);
        if (stand) await putEffect(stand, "Effect: Accelerated", { flags: { origin: actor.uuid } });
        lines.push(`${stand?.name ?? "Your stand"} is quickened for 1 minute (the extra action only to Stride, Step or Strike${lvOf(actor) >= 13 ? "; from 13th, any action" : ""}).`);
    }
    return card(actor, `${actor.name}: ${label}`, lines);
};
OPS.accelerateSurge = async ({ actorUuid }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor);
    if (!(await spendPoint(actor))) return;
    const stand = standActor(actor);
    for (const a of [actor, stand].filter(Boolean)) await putEffect(a, "Effect: Accelerated", { flags: { origin: actor.uuid } });
    const src = sourceToken(actor) ?? tokenOf(actor);
    const radius = lv >= 9 ? 20 : 10;
    const others = canvas.scene.tokens.filter((t) => t.actor && !isUserSide(t, actor) && src && M.inEmanation(sq(src), sq(t), radius));
    const { lines } = await resolve({ actor, tokens: others, title: "Accelerate", save: "will", basic: false, outcome: (d) => (d <= 1 ? { notes: [`–10-ft Speed for 1 round${lv >= 9 ? ", off-guard to you" : ""}`] } : {}) });
    for (const t of others) { const l = lines.find((x) => x.startsWith(esc(t.name))); if (/failure/.test(l ?? "")) await putEffect(t.actor, "Effect: Accelerated World", { flags: { origin: actor.uuid }, data: { system: { duration: { value: 1, unit: "rounds", expiry: "turn-end", sustained: false } } } }); }
    return card(actor, `${actor.name} and the stand are quickened (surge)`, [`Everyone else in the ${radius}-ft emanation:`, ...lines]);
};

/* ---------- group 7: forced movement ---------- */

OPS.pull = async ({ actorUuid, targetIds, mode }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), scene = canvas.scene;
    const standT = tokenOf(standActor(actor)), userT = tokenOf(actor);
    const reach = lv >= 9 ? 30 : 20;
    if (mode === "self") {
        if (!standT || !userT) return ui.notifications.warn("Both you and your stand need tokens on the scene.");
        const dest = M.pullDestination(sq(standT), sq(userT), 20);
        await displace(scene, [{ id: userT.id, ...dest }]);
        return card(actor, `${actor.name} erases the space to the stand`, ["Pulled up to 20 ft toward the stand."]);
    }
    const toward = standT ?? userT;
    const lines = [];
    for (const t of toks(targetIds)) {
        if (M.tokenDistance(sq(toward), sq(t)) > reach) { lines.push(`${esc(t.name)}: farther than ${reach} ft.`); continue; }
        const willing = mode === "ally" && lv >= 9 && isAlly(t, actor);
        const d = willing ? 0 : await rollSave(t.actor, "fortitude", standDC(actor), { label: "Erasure" });
        if (!willing && d >= 2) { lines.push(`${esc(t.name)}: ${DEGREE[d]}, not pulled`); continue; }
        const dest = M.pullDestination(sq(toward), sq(t), reach);
        await displace(scene, [{ id: t.id, ...dest }]);
        lines.push(`${esc(t.name)}: ${willing ? "willing ally, no save" : DEGREE[d]}; pulled ${Math.max(Math.abs(dest.x - sq(t).x), Math.abs(dest.y - sq(t).y)) * 5} ft toward the stand (off-guard until the start of your next turn if it crossed erased space)`);
    }
    return card(actor, "Erasure: pull", lines);
};
OPS.push = async ({ actorUuid }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), scene = canvas.scene, me = tokenOf(actor);
    if (!me) return ui.notifications.warn("Your token isn't on the scene.");
    const radius = lv >= 13 ? 20 : 10, dist = lv >= 9 ? 10 : 5;
    const near = scene.tokens.filter((t) => t.actor && t.id !== me.id && M.inEmanation(sq(me), sq(t), radius));
    const lines = [], moves = [];
    for (const t of near) {
        const d = await rollSave(t.actor, "fortitude", standDC(actor), { label: "Gravity Flip" });
        if (d >= 2) { lines.push(`${esc(t.name)}: ${DEGREE[d]}`); continue; }
        const dest = M.pushDestination(sq(me), sq(t), dist);
        moves.push({ id: t.id, ...dest });
        if (d === 0 && lv >= 9) await addCondition(t.actor, "prone", 1);
        lines.push(`${esc(t.name)}: ${DEGREE[d]}, pushed ${dist} ft away${d === 0 && lv >= 9 ? ", prone" : ""}`);
    }
    await displace(scene, moves);
    return card(actor, `Gravity Flip: everything within ${radius} ft falls away from ${actor.name}`, lines.length ? lines : ["Nobody was in range."]);
};

/* ---------- group 5: zones ---------- */

/** Draw a circle region for an area: point in squares (a grid point for bursts, a square for square:true). */
async function drawArea({ label, point, radius, square = false, user, follow = null, alpha = 0.2 }) {
    const scene = canvas.scene, g = scene.grid.size;
    try {
        const color = game.users.find((u) => u.character?.id === user?.id)?.color?.css ?? "#c06020";
        let shape;
        if (follow) {
            const t = scene.tokens.get(follow);
            shape = { type: "circle", x: t.x + (t.width * g) / 2, y: t.y + (t.height * g) / 2, radius: (radius / 5 + t.width / 2) * g };
        } else if (square || !radius) shape = { type: "rectangle", x: point.x * g, y: point.y * g, width: g, height: g, rotation: 0 };
        else shape = { type: "circle", x: point.x * g, y: point.y * g, radius: (radius / 5) * g };
        const [r] = await scene.createEmbeddedDocuments("Region", [{ name: label, color, shapes: [shape], visibility: CONST.REGION_VISIBILITY?.ALWAYS ?? 2, displayMeasurements: true, flags: { [MODULE_ID]: { area: true } } }]);
        return r;
    } catch (e) {
        console.warn(MODULE_ID, "couldn't draw the area", e);
        return null;
    }
}

OPS.zone = async ({ actorUuid, slug, point }) => {
    const actor = actorFrom(actorUuid), lv = lvOf(actor), spec = M.zoneSpec(slug, lv), combat = game.combat;
    if (!spec) return;
    if (!combat?.started) return ui.notifications.warn("Zones are tracked in a running combat.");
    const src = sourceToken(actor);
    if (spec.shape === "emanation" && !src) return ui.notifications.warn("Your stand (or you) needs a token on the scene.");
    const zones = (combat.getFlag(MODULE_ID, "zones") ?? []).filter((z) => !(z.owner === actorUuid && z.slug === slug && slug !== "virus"));
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (z.owner === actorUuid && z.slug === slug && slug !== "virus" && z.region) await canvas.scene.regions.get(z.region)?.delete();
    const region = await drawArea({ label: spec.label, point, radius: spec.radius, user: actor, follow: spec.shape === "emanation" ? src.id : null });
    const z = { id: foundry.utils.randomID(), owner: actorUuid, slug, point: point ?? null, follow: spec.shape === "emanation" ? src.id : null, until: game.time.worldTime + 60, region: region?.id ?? null };
    await combat.update({ [flagKey("zones")]: [...zones, z] }, QUIET);
    const lines = [`${spec.shape === "emanation" ? `${spec.radius}-ft emanation around ${src.name}` : `${spec.radius}-ft burst`} for 1 minute${spec.sustain ? " (keep concentrating on it)" : ""}.`];
    if (spec.when === "start") lines.push(`${spec.who === "enemies" ? "Enemies" : "Non-allies"} that start their turn in it get a ${spec.save} save card.`);
    if (spec.when === "end") lines.push(`Enemies that end their turn in it get a ${spec.save} save card.`);
    if (spec.when === "move") lines.push("Any creature that moves through it gets the bite (basic Fortitude).");
    if (spec.when === "aura") lines.push("Wounded creatures in it take –1 status to attack rolls (the effect is put on and taken off as they come and go).");
    await card(actor, `${actor.name}: ${spec.label}`, lines);
    if (slug === "fog-puppets") await refreshFog(combat);
};
OPS.endZone = async ({ actorUuid, slug }) => {
    const combat = game.combat;
    const zones = combat?.getFlag(MODULE_ID, "zones") ?? [];
    for (const z of zones.filter((x) => x.owner === actorUuid && (!slug || x.slug === slug))) if (z.region) await canvas.scene.regions.get(z.region)?.delete();
    await combat?.update({ [flagKey("zones")]: zones.filter((x) => !(x.owner === actorUuid && (!slug || x.slug === slug))) }, QUIET);
    if (slug === "fog-puppets" || !slug) await refreshFog(combat);
};

function zoneHas(z, t, lv) {
    const spec = M.zoneSpec(z.slug, lv);
    const scene = canvas.scene;
    if (z.follow) { const src = scene.tokens.get(z.follow); return !!src && src.id !== t.id && M.inEmanation(sq(src), sq(t), spec.radius); }
    return M.inBurst(z.point.x, z.point.y, sq(t), spec.radius);
}

/** One creature in one zone at the start or end of its turn. NPCs roll at once; a player's creature gets a button. */
async function zoneTick(z, t) {
    const actor = actorFrom(z.owner), lv = lvOf(actor), spec = M.zoneSpec(z.slug, lv);
    if (!actor || !t.actor) return;
    const ally = isAlly(t, actor) || isUserSide(t, actor);
    if (spec.who === "enemies" && ally) return;
    if (z.slug === "mold" && ally && lv >= 13) return;
    if (t.actor.hasPlayerOwner && !game.user.isGM) return;
    if (t.actor.hasPlayerOwner) {
        return card(actor, `${t.name} is in ${spec.label}`, [`${spec.save[0].toUpperCase()}${spec.save.slice(1)} save against DC ${standDC(actor)}.`], { actions: [{ label: `Roll ${t.name}'s save`, op: "zoneSave", args: { zoneId: z.id, tokenId: t.id }, who: `owner:${t.actor.uuid}` }] });
    }
    return OPS.zoneSave({ zoneId: z.id, tokenId: t.id });
}
OPS.zoneSave = async ({ zoneId, tokenId }) => {
    const combat = game.combat, z = (combat?.getFlag(MODULE_ID, "zones") ?? []).find((x) => x.id === zoneId), t = canvas.scene.tokens.get(tokenId);
    if (!z || !t) return;
    const actor = actorFrom(z.owner), lv = lvOf(actor), spec = M.zoneSpec(z.slug, lv);
    const ally = isAlly(t, actor) || isUserSide(t, actor);
    let o0;
    const { lines } = await resolve({
        actor, tokens: [t], title: spec.label, save: spec.save, mod: spec.saveMod ?? 0, basic: true,
        damage: (() => { o0 = M.zoneOutcome(z.slug, lv, 1); const d = o0.damage; return d ? d.formula ? `(${d.formula})[${d.type}]` : d.persistent ? `(${d.dice}d${d.die})[persistent,${d.type}]` : `(${d.dice}d${d.die})[${d.type}]` : null; })(),
        outcome: (d) => {
            const o = M.zoneOutcome(z.slug, lv, d, { ally });
            const r = { conditions: o.conditions, increase: o.increase, notes: o.notes, untilEnd: o.untilEnd };
            if (o0.damage?.persistent) { r.mult = d <= 1 ? 1 : 0; r.persistent = d <= 1; }
            else if (!o.damage && o0.damage) r.mult = 0;
            return r;
        },
    });
    return card(actor, `${spec.label}: ${t.name}`, lines);
};

/** Fog Puppets: wounded creatures in the fog get Effect: Puppet Fog; everyone else loses it. */
async function refreshFog(combat) {
    const zones = (combat?.getFlag(MODULE_ID, "zones") ?? []).filter((z) => z.slug === "fog-puppets");
    for (const t of canvas.scene?.tokens ?? []) {
        if (!t.actor) continue;
        const hp = t.actor.system.attributes?.hp;
        const z = zones.find((x) => zoneHas(x, t, lvOf(actorFrom(x.owner))));
        const wounded = hp && hp.value < hp.max;
        const e = effectOn(t.actor, "Effect: Puppet Fog");
        if (z && wounded && !e) {
            const lv = lvOf(actorFrom(z.owner));
            await putEffect(t.actor, "Effect: Puppet Fog", { flags: { origin: z.owner }, extraRules: lv >= 17 ? [{ key: "FlatModifier", selector: "ac", type: "status", value: -1, label: "Fog Puppets" }] : [] });
        } else if ((!z || !wounded) && e) await e.delete();
    }
}

/* ---------- group 6: minions ---------- */

function standStrike(user) {
    const stand = standActor(user);
    const strike = stand?.itemTypes?.melee?.[0];
    if (!strike) return null;
    const dmg = Object.values(strike.system.damageRolls ?? {})[0];
    const m = String(dmg?.damage ?? "").match(/^(\d+d\d+)\s*([+-]\s*\d+)?/);
    const flat = m?.[2] ? Number(m[2].replace(/\s/g, "")) : 0;
    return { attack: strike.system.bonus?.value ?? 0, damage: dmg?.damage ?? "1d6", damageMinus4: `${m?.[1] ?? "1d6"}${flat - 4 > 0 ? `+${flat - 4}` : ""}`, flat, damageType: dmg?.damageType };
}

async function minionActor(user, kind) {
    const s = M.minionStats(kind, lvOf(user), standStrike(user));
    const name = `${user.name}'s ${s.name}`;
    let a = game.actors.find((x) => x.getFlag(MODULE_ID, "minionOf") === user.id && x.getFlag(MODULE_ID, "minionKind") === kind);
    const save = { value: s.save };
    const system = {
        details: { level: { value: s.level } },
        attributes: { hp: { value: s.hp, max: s.hp }, ac: { value: s.ac }, speed: { value: s.speed }, resistances: s.resistPhysical ? [{ type: "physical", value: s.resistPhysical }] : [] },
        movement: { speeds: { land: { value: s.speed } } },
        perception: { mod: s.perception },
        saves: { fortitude: save, reflex: save, will: save },
        traits: { value: s.traits, size: { value: s.size } },
    };
    if (!a) {
        a = await Actor.create({
            name, type: "npc", img: "icons/magic/earth/strike-body-stone-crumble.webp", system, ownership: user.ownership,
            prototypeToken: { name: s.name, actorLink: false, disposition: user.prototypeToken.disposition },
            flags: { [MODULE_ID]: { minionOf: user.id, minionKind: kind } },
        });
    } else await a.update({ name, system });
    for (const i of a.itemTypes.melee) await i.delete();
    await a.createEmbeddedDocuments("Item", [{ name: s.strike, type: "melee", system: { bonus: { value: s.attack }, damageRolls: { main: { damage: s.damage, damageType: s.damageType } }, traits: { value: [] } } }]);
    return { a, s };
}

OPS.spawn = async ({ actorUuid, kind }) => {
    const user = actorFrom(actorUuid), scene = canvas.scene, g = scene.grid.size;
    const { a, s } = await minionActor(user, kind);
    const mine = scene.tokens.filter((t) => t.actor?.getFlag(MODULE_ID, "minionKind") === kind && t.actor?.getFlag(MODULE_ID, "minionOf") === user.id);
    if (mine.length >= s.max) return ui.notifications.warn(`${user.name} already has ${s.max} ${s.name}${s.max > 1 ? "s" : ""} (the most at this level).`);
    const near = sourceToken(user) ?? tokenOf(user);
    if (!near) return ui.notifications.warn("Your stand (or you) needs a token on the scene.");
    const taken = new Set(scene.tokens.map((t) => `${sq(t).x},${sq(t).y}`));
    const ring = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2], [-2, 0], [0, -2]];
    const base = sq(near);
    const spot = ring.map(([dx, dy]) => ({ x: base.x + (dx > 0 ? base.w - 1 + dx : dx), y: base.y + (dy > 0 ? base.h - 1 + dy : dy) })).find((p) => !taken.has(`${p.x},${p.y}`)) ?? { x: base.x + base.w, y: base.y };
    const td = await a.getTokenDocument({ x: spot.x * g, y: spot.y * g, disposition: near.disposition, flags: { [MODULE_ID]: { until: game.time.worldTime + 60, owner: actorUuid } } });
    const [t] = await scene.createEmbeddedDocuments("Token", [td.toObject()]);
    if (s.invisible) await t.actor.increaseCondition("invisible");
    await card(user, `${user.name} makes a ${s.name}`, [`Level ${s.level} minion: AC ${s.ac}, ${s.hp} HP, saves +${s.save}, ${s.strike} +${s.attack} (${s.damage} ${s.damageType}). It lasts 1 minute; command it with 1 action.`, `${mine.length + 1} of ${s.max}.`]);
};
OPS.dismiss = async ({ actorUuid, kind }) => {
    const user = actorFrom(actorUuid), scene = canvas.scene;
    const mine = scene.tokens.filter((t) => t.actor?.getFlag(MODULE_ID, "minionOf") === user.id && (!kind || t.actor?.getFlag(MODULE_ID, "minionKind") === kind));
    await scene.deleteEmbeddedDocuments("Token", mine.map((t) => t.id));
};

/* ==================================================================== */
/* Hooks (the active GM's client)                                        */
/* ==================================================================== */

// Remember Hit Points before an update so the GM can tell how much damage a user took.
Hooks.on("preUpdateActor", (actor, changes, options) => {
    if (!("system" in changes) || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.rewind) return;
    const hp = actor.system.attributes?.hp;
    if (hp) options[`${MODULE_ID}-hp`] = (hp.value ?? 0) + (hp.temp ?? 0);
});
Hooks.on("updateActor", (actor, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.rewind) return;
    const before = options[`${MODULE_ID}-hp`];
    if (before === undefined) return;
    const hp = actor.system.attributes?.hp;
    const loss = before - ((hp?.value ?? 0) + (hp?.temp ?? 0));
    if (loss > 0 && actor.type === "character" && actor.itemTypes.feat.some((i) => ["pain-link", "shared-fate", "redirect-misfortune"].includes(i.system.slug)))
        onUserDamaged(actor, loss).catch((e) => console.error(MODULE_ID, e));
});

// Retaliation (Ice Armor, Devouring Flesh) and Loop's bomb read attack and damage messages.
Hooks.on("createChatMessage", (message) => {
    if (!isGM()) return;
    const ctx = message.flags.pf2e?.context;
    if (!ctx?.target?.token) return;
    const target = fromUuidSync(ctx.target.token);
    const attacker = message.token ?? (ctx.token ? fromUuidSync(ctx.token) : null);
    if (!target?.actor || !attacker) return;
    if (["attack-roll", "spell-attack-roll"].includes(ctx.type)) loopTrigger(target, attacker).catch((e) => console.error(MODULE_ID, e));
    if (ctx.type === "damage-roll" && message.item?.isMelee) retaliation(target, attacker).catch((e) => console.error(MODULE_ID, e));
});
async function retaliation(target, attacker) {
    // the wearer: an integrated stand's user, or the stand itself
    let user = target.actor.type === "character" ? target.actor : userActor(target.actor);
    if (!user) return;
    const integrated = user.rollOptions?.all?.["stand-type:integrated"];
    const isStand = target.actor.id !== user.id;
    if (!integrated && !isStand && standActor(user)) return; // a separate stand wears the armor, not you
    const lv = lvOf(user);
    const has = (slug) => user.itemTypes.feat.some((i) => i.system.slug === slug);
    const offers = [];
    if (has("ice-armor")) offers.push({ source: "Ice Armor", amount: Math.max(1, Math.floor(lv / 4)), type: "cold" });
    if (has("devouring-flesh") && lv >= 2) offers.push({ source: "Devouring Flesh", amount: Math.floor(lv / 2), type: "acid" });
    for (const o of offers)
        await card(user, `${o.source}: ${attacker.name} hit ${target.name} in melee`, [`Retaliation: ${o.amount} ${o.type} to ${attacker.name}.`], { whisperGM: true, actions: [{ label: `Apply ${o.amount} ${o.type} to ${attacker.name}`, op: "retaliate", args: { actorUuid: user.uuid, attackerId: attacker.id, amount: o.amount, type: o.type, source: o.source }, who: "gm" }] });
}

// Mold: a creature in your mold that falls prone takes the mold's persistent poison.
Hooks.on("createItem", (item) => {
    if (!isGM() || item.type !== "condition" || item.slug !== "prone" || !game.combat?.started) return;
    const t = item.actor?.getActiveTokens?.(false, true)?.[0];
    if (!t) return;
    for (const z of game.combat.getFlag(MODULE_ID, "zones") ?? []) {
        if (z.slug !== "mold") continue;
        const owner = actorFrom(z.owner), lv = lvOf(owner);
        if (lv >= 13 && (isAlly(t, owner) || isUserSide(t, owner))) continue;
        if (!zoneHas(z, t, lv)) continue;
        applyParts(t, [{ persistent: true, formula: `${M.dice.D(lv)}d6`, type: "poison" }]).then(() => card(owner, `Mold: ${t.name} goes down into the mold`, [`${M.dice.D(lv)}d6 persistent poison.`]));
        break;
    }
});

// Virus: a creature that moves through a lingering virus takes the bite.
Hooks.on("updateToken", (token, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.rewind || !game.combat?.started) return;
    if (!("x" in changes) && !("y" in changes)) return;
    const combat = game.combat;
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) {
        const owner = actorFrom(z.owner);
        if (!owner) continue;
        if (z.follow === token.id && z.region) {
            const g = token.parent.grid.size, spec = M.zoneSpec(z.slug, lvOf(owner));
            token.parent.regions.get(z.region)?.update({ shapes: [{ type: "circle", x: token.x + (token.width * g) / 2, y: token.y + (token.height * g) / 2, radius: (spec.radius / 5 + token.width / 2) * g }] });
        }
        if (z.slug === "virus" && token.actor && zoneHas(z, token, lvOf(owner))) zoneTick(z, token).catch((e) => console.error(MODULE_ID, e));
    }
    if (combat.getFlag(MODULE_ID, "zones")?.some((z) => z.slug === "fog-puppets")) refreshFog(combat);
});
Hooks.on("updateActor", (actor, changes) => {
    if (!isGM() || foundry.utils.getProperty(changes, "system.attributes.hp.value") === undefined) return;
    if (game.combat?.getFlag(MODULE_ID, "zones")?.some((z) => z.slug === "fog-puppets")) refreshFog(game.combat);
});

// Turn boundaries: delayed hits land, zones prompt saves, stickers come off, iron loss suffocates, things expire.
let turnQueue = Promise.resolve();
Hooks.on("preUpdateCombat", (combat, changes, options) => {
    if (!("turn" in changes) && !("round" in changes)) return;
    options[`${MODULE_ID}-prev`] = combat.combatant?.id ?? null;
    options[`${MODULE_ID}-prevRound`] = combat.round;
});
Hooks.on("updateCombat", (combat, changes, options) => {
    if (!isGM() || options?.[MODULE_ID]?.quiet || options?.[MODULE_ID]?.snapshot) return;
    if (!("turn" in changes) && !("round" in changes)) return;
    // one turn change at a time: the end of a turn waits for what the start of that turn set up (a fast GM can click Next quickly)
    const prev = options[`${MODULE_ID}-prev`], prevRound = options[`${MODULE_ID}-prevRound`] ?? combat.round;
    turnQueue = turnQueue.then(() => turnChange(combat, prev, prevRound)).catch((e) => console.error(MODULE_ID, e));
});
Hooks.on("deleteCombat", async (combat) => {
    if (!isGM()) return;
    for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (z.region) await canvas.scene?.regions.get(z.region)?.delete();
    for (const p of combat.getFlag(MODULE_ID, "pending") ?? []) if (p.region) await canvas.scene?.regions.get(p.region)?.delete();
    for (const t of canvas.scene?.tokens ?? []) for (const e of t.actor?.itemTypes?.effect ?? []) if (["Effect: Puppet Fog", "Effect: Puppet Marks"].includes(e.name)) await e.delete();
});

async function turnChange(combat, prevId, prevRound) {
    const scene = combat.scene ?? canvas.scene;
    const now = game.time.worldTime;
    // end of the previous creature's turn
    const prev = prevId ? combat.combatants.get(prevId) : null;
    const pt = prev?.token;
    if (pt?.actor) {
        // conditions that last "until the end of its turn" (Aging's fatigued and enfeebled 1)
        const ends = combat.getFlag(MODULE_ID, `untilEnd.${pt.id}`);
        if (ends?.length) {
            for (const slug of ends) { const c = pt.actor.itemTypes.condition.find((x) => x.slug === slug); if (c && (c.value ?? 1) <= 1) await c.delete(); }
            await combat.update({ [`flags.${MODULE_ID}.untilEnd.-=${pt.id}`]: null }, QUIET);
        }
        for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) if (M.zoneSpec(z.slug, 1)?.when === "end" && zoneHas(z, pt, lvOf(actorFrom(z.owner)))) await zoneTick(z, pt);
        const iron = effectOn(pt.actor, "Effect: Iron Loss");
        if (iron && (iron.system.badge?.value ?? 0) >= 3) {
            const owner = actorFrom(iron.getFlag(MODULE_ID, "origin"));
            const { lines } = await resolve({ actor: owner, tokens: [pt], title: "Iron loss 3 (suffocating)", save: "fortitude", basic: false, outcome: (d) => (d <= 1 ? { conditions: [["unconscious", 1]], notes: ["unconscious until it regains Hit Points"] } : {}) });
            await card(owner, `${pt.name} is suffocating (iron loss 3)`, lines);
        }
        // Duplicate: stickers placed before this turn of their owner come off now
        for (const t of scene.tokens) {
            for (const e of t.actor?.itemTypes?.effect ?? []) {
                if (e.name !== "Effect: Sticker" || e.getFlag(MODULE_ID, "origin") !== pt.actor.uuid) continue;
                if ((e.getFlag(MODULE_ID, "round") ?? 0) < prevRound) {
                    const lines = await reunion(pt.actor, t, e);
                    await card(pt.actor, "Duplicate: a sticker comes off (the reunion)", lines);
                }
            }
        }
    }
    // start of the new creature's turn
    const cur = combat.combatant, ct = cur?.token;
    if (ct?.actor) {
        // Air Shots' air cushion: 4 HP at the start of each of your turns (yours only)
        const hp = ct.actor.system.attributes?.hp;
        if (ct.actor.itemTypes?.feat?.some((i) => i.system.slug === "air-shots") && hp && hp.value > 0 && hp.value < hp.max) {
            const healed = Math.min(4, hp.max - hp.value);
            await ct.actor.update({ "system.attributes.hp.value": hp.value + healed }, QUIET);
            await card(ct.actor, `Air cushion: ${ct.name} heals ${healed}`, []);
        }
        const pending = combat.getFlag(MODULE_ID, "pending") ?? [];
        const keep = [];
        for (const p of pending) {
            if (p.owner !== ct.actor.uuid) { keep.push(p); continue; }
            if (p.turns > 1) { keep.push({ ...p, turns: p.turns - 1 }); continue; }
            await landPending(p, combat);
        }
        if (keep.length !== pending.length || keep.some((p, i) => p.turns !== pending[i]?.turns)) await combat.update({ [flagKey("pending")]: keep }, QUIET);
        for (const z of combat.getFlag(MODULE_ID, "zones") ?? []) {
            const owner = actorFrom(z.owner), lv = lvOf(owner);
            if (!zoneHas(z, ct, lv)) continue;
            if (M.zoneSpec(z.slug, lv).when === "start") await zoneTick(z, ct);
            if (z.slug === "liquid-ground" && lv >= 9 && ct.actor.itemTypes.condition.some((c) => c.slug === "immobilized") && !isAlly(ct, owner)) {
                const { lines } = await resolve({ actor: owner, tokens: [ct], title: "Liquid Ground squeeze", damage: `(${M.dice.D(lv)}d6)[bludgeoning]` });
                await card(owner, `Liquid Ground squeezes ${ct.name} (no save)`, lines);
            }
        }
    }
    // expiry: zones, minions; iron loss fades by 1 each minute
    const zones = combat.getFlag(MODULE_ID, "zones") ?? [];
    const live = zones.filter((z) => z.until > now);
    for (const z of zones.filter((x) => !live.includes(x))) if (z.region) await scene.regions.get(z.region)?.delete();
    if (live.length !== zones.length) await combat.update({ [flagKey("zones")]: live }, QUIET);
    const expired = scene.tokens.filter((t) => (t.getFlag(MODULE_ID, "until") ?? Infinity) <= now);
    if (expired.length) await scene.deleteEmbeddedDocuments("Token", expired.map((t) => t.id));
    for (const t of scene.tokens) {
        const iron = effectOn(t.actor, "Effect: Iron Loss");
        if (!iron) continue;
        const at = iron.getFlag(MODULE_ID, "raisedAt") ?? now;
        if (now - at >= 60) {
            const n = (iron.system.badge?.value ?? 1) - 1;
            if (n <= 0) await iron.delete();
            else await iron.update({ "system.badge.value": n, [`flags.${MODULE_ID}.raisedAt`]: now });
        }
    }
    if (zones.some((z) => z.slug === "fog-puppets")) await refreshFog(combat);
}

/* ==================================================================== */
/* Chat buttons                                                          */
/* ==================================================================== */

/** Buttons a module card carries (flags.auto): who may press each one. */
export function autoButtons(message, button) {
    const out = [];
    for (const a of message.getFlag(MODULE_ID, "auto") ?? []) {
        const ok = a.who === "gm" ? game.user.isGM : a.who?.startsWith("owner:") ? game.user.isGM || fromUuidSync(a.who.slice(6))?.isOwner : true;
        if (!ok) continue;
        out.push(button(a.label, () => run(a.op, { ...a.args, ...(a.targets ? { targetIds: targetsNow().map((t) => t.id) } : {}) })));
    }
    return out;
}

/** Ask for a point on the canvas (a grid point for a burst, or the square under the cursor). */
function pickPoint(prompt, { square = false } = {}) {
    return new Promise((resolve) => {
        ui.notifications.info(`${prompt} (right-click to cancel)`);
        const stage = canvas.stage;
        const done = (p) => { stage.off("pointerdown", down); resolve(p); };
        const down = (ev) => {
            if (ev.button === 2) return done(null);
            const pos = ev.getLocalPosition(canvas.tokens);
            const g = canvas.grid.size;
            if (square) return done({ x: Math.floor(pos.x / g), y: Math.floor(pos.y / g) });
            return done({ x: Math.round(pos.x / g), y: Math.round(pos.y / g) });
        };
        stage.on("pointerdown", down);
    });
}
/** A burst's centre: the targeted creature's corner if one is targeted, else a click. */
async function burstCentre(prompt) {
    const t = targetsNow()[0];
    if (t) { const s = sq(t); return { x: s.x + Math.floor(s.w / 2), y: s.y + Math.floor(s.h / 2) }; }
    return pickPoint(prompt);
}

async function promptForm(title, html) {
    return foundry.applications.api.DialogV2.prompt({
        window: { title }, content: html, ok: { label: "OK", callback: (_e, b) => Object.fromEntries(new foundry.applications.ux.FormDataExtended(b.form).entries()) }, rejectClose: false,
    });
}

/** Store dialogs (Card Storage's deck, Phase Store's blows, Paper Seal's papers). */
async function editStore(actor, key, { label, max, fields }) {
    const list = actor.getFlag(MODULE_ID, key) ?? [];
    const rows = Array.from({ length: max }, (_, i) => `<div class="form-group"><label>${i + 1}</label>${fields.map((f) => f.options ? `<select name="${f.name}${i}">${f.options.map((o) => `<option value="${o}" ${list[i]?.[f.name] == o ? "selected" : ""}>${o}</option>`).join("")}</select>` : `<input type="text" name="${f.name}${i}" placeholder="${f.placeholder ?? ""}" value="${esc(list[i]?.[f.name] ?? "")}">`).join("")}</div>`).join("");
    const r = await promptForm(label, `<p>Leave a row's name empty to free it.</p>${rows}`);
    if (!r) return;
    const out = [];
    for (let i = 0; i < max; i++) { const e = Object.fromEntries(fields.map((f) => [f.name, r[`${f.name}${i}`]])); if (e[fields[0].name]) out.push(e); }
    run("store", { actorUuid: actor.uuid, key, entries: out });
}
async function pickStored(actor, key, label, show) {
    const list = actor.getFlag(MODULE_ID, key) ?? [];
    if (!list.length) { ui.notifications.warn(`${label}: nothing stored.`); return null; }
    const r = await promptForm(label, `<div class="form-group"><select name="i">${list.map((e, i) => `<option value="${i}">${esc(show(e))}</option>`).join("")}</select></div>`);
    return r ? Number(r.i) : null;
}

/** Buttons for a Stand Ability's chat card. */
export function abilityButtons(item, actor, button) {
    const lv = lvOf(actor), slug = item.system.slug, out = [];
    const A = { actorUuid: actor.uuid };
    const T = () => targetsNow().map((t) => t.id);
    const add = (label, fn, at = 1) => { if (lv >= at) out.push(button(label, fn)); };
    switch (slug) {
        // group 2
        case "slow-shot":
            add("Hold my last shot (lands next turn)", () => run("slowShot", { ...A, targetIds: T() }));
            add("Slow volley at target (surge)", async () => { if (await spendPoint(actor)) run("slowVolley", { ...A, targetIds: T() }); }, 5);
            break;
        case "meteor-call":
            add("Call a meteor", async () => {
                const sizes = lv >= 5 ? `<select name="size"><option value="5">5-ft square</option><option value="10">10-ft burst</option><option value="20">20-ft burst</option></select>` : `<input type="hidden" name="size" value="5">5-ft square`;
                const r = await promptForm("Meteor Call", `<div class="form-group"><label>Size</label>${sizes}</div><div class="form-group"><label>Open sky</label><input type="checkbox" name="openSky"></div><div class="form-group"><label>Indoors (lands a turn later)</label><input type="checkbox" name="indoors"></div>${lv >= 9 ? `<div class="form-group"><label>Follow the targeted (marked) creature</label><input type="checkbox" name="follow"></div>` : ""}`);
                if (!r) return;
                const size = Number(r.size);
                const point = size === 5 ? await (async () => { const t = targetsNow()[0]; return t ? { x: sq(t).x, y: sq(t).y } : pickPoint("Click the square", { square: true }); })() : await burstCentre("Click the burst's centre");
                if (!point) return;
                run("meteor", { ...A, point, size, openSky: !!r.openSky, indoors: !!r.indoors, follow: r.follow ? targetsNow()[0]?.id : null });
            });
            add("Meteor surge (10-ft burst)", async () => {
                const r = await promptForm("Meteor surge", `<div class="form-group"><label>Open sky</label><input type="checkbox" name="openSky"></div><div class="form-group"><label>Indoors</label><input type="checkbox" name="indoors"></div>`);
                if (!r || !(await spendPoint(actor))) return;
                const point = await burstCentre("Click the burst's centre");
                if (point) run("meteor", { ...A, point, size: 10, openSky: !!r.openSky, indoors: !!r.indoors, surge: true });
            }, 5);
            break;
        case "time-stop": {
            const r = actor.getResource?.("time-stop");
            if (actor.getFlag(MODULE_ID, "timeStop")) add("Time resumes", () => run("timeStop", { ...A, mode: "resume" }));
            else {
                add(`Stop time (${r?.value ?? 0}/${r?.max ?? 0} charges)`, () => run("timeStop", { ...A, mode: "stop" }));
                add("Stop time (surge)", () => run("timeStop", { ...A, mode: "surge" }), 5);
            }
            add("Charges back (10 min rest)", () => run("timeStop", { ...A, mode: "refill" }));
            break;
        }
        case "bomb-touch":
            add("Arm a bomb (click its square)", async () => { const p = await pickPoint("Click the armed object's square", { square: true }); if (p) run("bombArm", { ...A, point: p }); });
            add("Detonate", () => run("bombDetonate", { ...A, which: "object" }));
            add("Touch: detonate target (after a hit)", () => run("bombDetonate", { ...A, which: "touch", touchIds: T() }));
            add("Arm targeted creature (surge)", () => run("bombArm", { ...A, creature: true, targetIds: T() }), 5);
            add("Detonate armed creature", () => run("bombDetonate", { ...A, which: "creature" }), 5);
            break;
        case "loop":
            add("Plant the bomb in targeted ally", () => run("loopPlant", { ...A, targetIds: T() }));
            break;
        // group 3
        case "pain-link":
            add("Link targeted creature", () => run("painLink", { ...A, targetIds: T() }));
            break;
        case "shared-fate":
            add("Share your wounds with target", () => run("woundShare", { ...A, targetIds: T() }));
            break;
        // group 4
        case "iron-blood":
            add("Iron Blood at target", () => run("ironBlood", { ...A, targetIds: T() }));
            add("Iron Blood surge", () => run("ironBlood", { ...A, targetIds: T(), surge: true }), 5);
            break;
        case "lucky-break":
            add("Bad luck +1 on target (hit)", () => run("luck", { ...A, targetIds: T(), kind: "bad", points: 1 }));
            add("Bad luck +2 (critical hit)", () => run("luck", { ...A, targetIds: T(), kind: "bad", points: 2 }));
            add("Luck +1 on targeted ally", () => run("luck", { ...A, targetIds: T(), kind: "good", points: 1 }));
            break;
        case "puppet-marks":
            add(`Mark ${lv >= 9 ? "two limbs" : "a limb"} (after a hit)`, () => run("puppetMark", { ...A, targetIds: T(), limbs: lv >= 9 ? 2 : 1 }));
            add("Wrench target", () => run("wrench", { ...A, targetIds: T() }));
            break;
        case "duplicate":
            add("Sticker on target", async () => {
                const r = await promptForm("Duplicate: sticker", `<div class="form-group"><label>Part</label><select name="part"><option value="none">no limb (just the sticker)</option><option value="hands">hands (enemy: clumsy)</option><option value="arms">arms (enemy: enfeebled)</option><option value="legs">legs (enemy: –Speed)</option><option value="limb">limb on you or an ally (quickened)</option><option value="other">head, eyes, ears… (±1 by hand)</option></select></div>`);
                if (r) run("sticker", { ...A, targetIds: T(), part: r.part });
            });
            add("Duplicate-body sticker (surge)", () => run("sticker", { ...A, targetIds: T(), part: "body", surge: true }), 5);
            add("Reunion now (targeted)", () => run("reunion", { ...A, targetIds: T() }));
            break;
        case "card-storage":
            add("Deck (store / pull out)", () => editStore(actor, "deck", { label: `Card Storage (cap ${M.cardCap(lv)} Bulk)`, max: 4, fields: [{ name: "name", placeholder: "object" }, { name: "bulk", options: ["L", "1", "2", "3", "4", "6", "12"] }] }));
            add("Flick a card at target", async () => { const i = await pickStored(actor, "deck", "Which card?", (e) => `${e.name} (Bulk ${e.bulk}: ${M.cardDamage(e.bulk)})`); if (i !== null) run("cardFlick", { ...A, targetIds: T(), index: i }); });
            add("Card surge at target (half S)", async () => { const i = await pickStored(actor, "deck", "Which card?", (e) => e.name); if (i !== null) run("cardFlick", { ...A, targetIds: T(), index: i, surge: true }); }, 9);
            break;
        case "phase-store":
            add("Stored blows", () => editStore(actor, "phase", { label: "Phase Store", max: lv >= 17 ? 2 : 1, fields: [{ name: "where", placeholder: "object or surface" }, { name: "dice", placeholder: "weapon dice, e.g. 2d8" }, { name: "type", options: ["bludgeoning", "piercing", "slashing", "force"] }] }));
            add("Release on target", async () => { const i = await pickStored(actor, "phase", "Which blow?", (e) => `${e.where}: ${e.dice} ${e.type}`); if (i !== null) run("phaseRelease", { ...A, targetIds: T(), index: i }); });
            break;
        case "paper-seal":
            add("Sealed papers", () => editStore(actor, "seals", { label: "Paper Seal", max: 6, fields: [{ name: "name", placeholder: "what's sealed" }, { name: "type", options: ["fire", "cold", "bludgeoning", "piercing", "slashing", "acid", "electricity", "sonic", "poison"] }] }));
            add("Unfold at target(s)", async () => { const i = await pickStored(actor, "seals", "Which paper?", (e) => `${e.name} (${e.type})`); if (i !== null) run("unfold", { ...A, targetIds: T(), index: i }); });
            break;
        case "time-skip":
            add("Skip (first each combat free)", () => run("freeUse", { ...A, key: "time-skip", label: "Time Skip" }));
            add("Erased-moment Strike (first free)", () => run("freeUse", { ...A, key: "erased-moment", label: "Erased-moment Strike" }), 5);
            break;
        case "accelerate":
            add("Quicken the stand (once per combat)", () => run("freeUse", { ...A, key: "accelerate-quicken", label: "Accelerate" }));
            add("Surge: quicken you and the stand", () => run("accelerateSurge", A), 5);
            break;
        // group 5
        case "aging": add("Gas aura (zone)", () => run("zone", { ...A, slug: "aging" })); add("End the aura", () => run("endZone", { ...A, slug: "aging" })); break;
        case "mold": add("Release mold (zone)", () => run("zone", { ...A, slug: "mold" })); add("End the mold", () => run("endZone", { ...A, slug: "mold" })); break;
        case "false-sun": add("Rise as a sun (zone)", () => run("zone", { ...A, slug: "false-sun" })); add("Set the sun", () => run("endZone", { ...A, slug: "false-sun" })); break;
        case "rage-field":
            add("Spread the field (zone)", async () => { const p = await burstCentre("Click the field's centre"); if (p) run("zone", { ...A, slug: "rage-field", point: p }); });
            add("End the field", () => run("endZone", { ...A, slug: "rage-field" }));
            add("Surge (first each combat free)", () => run("freeUse", { ...A, key: "rage-field-surge", label: "Rage Field surge" }), 17);
            break;
        case "liquid-ground":
            add("Liquefy (zone)", async () => { const p = await burstCentre("Click the burst's centre (touching you or your stand)"); if (p) run("zone", { ...A, slug: "liquid-ground", point: p }); });
            add("Contact breaks (end)", () => run("endZone", { ...A, slug: "liquid-ground" }));
            break;
        case "virus":
            add("Lingering virus (zone)", async () => { const p = await burstCentre("Click the burst's centre"); if (p) run("zone", { ...A, slug: "virus", point: p }); });
            add("Kill the virus (all)", () => run("endZone", { ...A, slug: "virus" }), 13);
            break;
        case "fog-puppets":
            add("Fog (zone)", async () => { const p = await burstCentre("Click the fog's centre"); if (p) run("zone", { ...A, slug: "fog-puppets", point: p }); });
            add("Clear the fog", () => run("endZone", { ...A, slug: "fog-puppets" }));
            break;
        // group 6
        case "wish-golems": add("Shape a golem", () => run("spawn", { ...A, kind: "wish-golem" })); add("Dismiss golems", () => run("dismiss", { ...A, kind: "wish-golem" })); break;
        case "invisible-dead": add("Raise a zombie", () => run("spawn", { ...A, kind: "invisible-dead" })); add("Dismiss zombies", () => run("dismiss", { ...A, kind: "invisible-dead" })); break;
        case "storybook": add("Pull out a character", () => run("spawn", { ...A, kind: "storybook" })); add("Close the book", () => run("dismiss", { ...A, kind: "storybook" })); break;
        case "life-giving": add("Make an animal", () => run("spawn", { ...A, kind: "life-giving" })); add("Dismiss animals", () => run("dismiss", { ...A, kind: "life-giving" })); break;
        // group 7
        case "erasure":
            add("Pull target toward the stand", () => run("pull", { ...A, targetIds: T(), mode: "foe" }));
            add("Pull yourself to the stand", () => run("pull", { ...A, mode: "self" }));
            add("Pull a willing ally (no save)", () => run("pull", { ...A, targetIds: T(), mode: "ally" }), 9);
            break;
        case "gravity-flip":
            add("Push everyone near you", () => run("push", A));
            break;
    }
    return out;
}
