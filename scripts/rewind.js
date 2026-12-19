// Rewind snapshots (0.5.1). During a combat the active GM's client saves every creature token on the combat's scene (position,
// elevation, HP, temp HP, dying / unconscious / wounded) at the start of each round and at the start of each combatant's turn,
// as flags on the Combat. Loop's and Rewind's chat cards get buttons that put creatures back from those snapshots:
//   - Loop (5th): "Rewind the round": every creature back to its space and HP at the start of the round (once per day,
//     2 Stand Points, 1 from 13th; 12-17 book).
//   - Rewind (5th): Heartbeat, "+2 AC against that Strike" on the targeted ally, or on you or your stand (1 Stand Point, once per combat each).
//   - Rewind (9th): Undo Action: the targeted creature returns to where it was before its last move (1 Stand Point, once per day).
//   Rewind's watch reactions share one recovery: the next waits until the start of the third round after (12-17 book).
//   - Rewind (17th): "Rewind 6 seconds": you, your stand and each ally within 30 ft back to their spaces and HP at the start of
//     your last turn (2 Stand Points, once per day).
// Conditions, spent actions and used resources stay as they are, except that a creature brought back above 0 HP loses the
// dying and unconscious it gained since the snapshot, and its wounded goes back to the snapshot's value. Creatures that
// appeared after the snapshot are left alone; ones that are gone are listed, not recreated. Every rewind posts a GM summary
// with an Undo button. Players' clicks go to the GM through the module socket.
import { DAILY, restorePlan, rewindCost, selectTokens, usesPerCombat, watchReady } from "./rewind-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const SOCKET = `module.${MODULE_ID}`;
const isGM = () => game.user === game.users.activeGM;
const AC_EFFECT = "Effect: Rewound Heartbeat";

/* ---------- snapshots ---------- */

function condValue(actor, slug) {
    const c = actor?.itemTypes?.condition?.find((i) => i.slug === slug);
    return c ? (c.value ?? 1) : 0;
}

function tokenRecord(t) {
    const a = t.actor;
    const hp = a?.system?.attributes?.hp;
    if (!a || !hp) return null;
    return {
        name: t.name, actorUuid: a.uuid, x: t.x, y: t.y, elevation: t.elevation ?? 0, disposition: t.disposition,
        hp: hp.value, temp: hp.temp ?? 0, dying: condValue(a, "dying"), unconscious: condValue(a, "unconscious"), wounded: condValue(a, "wounded"),
    };
}

function sceneRecords(scene) {
    const out = {};
    for (const t of scene?.tokens ?? []) {
        const r = tokenRecord(t);
        if (r) out[t.id] = r;
    }
    return out;
}

function snapshot(combat) {
    return { round: combat.round, turn: combat.turn, takenAt: Date.now(), sceneId: combat.scene?.id ?? canvas.scene?.id, tokens: sceneRecords(combat.scene ?? canvas.scene) };
}

async function takeSnapshots(combat, { round = false } = {}) {
    if (!isGM() || !combat?.started) return;
    const snap = snapshot(combat);
    const update = {};
    if (round) update[`flags.${MODULE_ID}.rewind.round`] = snap;
    const cid = combat.combatant?.id;
    if (cid) update[`flags.${MODULE_ID}.rewind.turns.${cid}`] = snap;
    if (Object.keys(update).length) await combat.update(update, { [MODULE_ID]: { snapshot: true } });
}

Hooks.on("combatStart", (combat) => takeSnapshots(combat, { round: true }).catch((e) => console.error(MODULE_ID, e)));
Hooks.on("updateCombat", (combat, changes, options) => {
    if (options?.[MODULE_ID]?.snapshot) return;
    if (!("round" in changes) && !("turn" in changes)) return;
    takeSnapshots(combat, { round: "round" in changes }).catch((e) => console.error(MODULE_ID, e));
});

// Rewind (9th): the position each token had before its last move this combat.
Hooks.on("preUpdateToken", (token, changes, options) => {
    if (options?.[MODULE_ID]?.rewind || !isGM() || !game.combat?.started || token.parent?.id !== (game.combat.scene ?? canvas.scene)?.id) return;
    if (!("x" in changes) && !("y" in changes) && !("elevation" in changes)) return;
    const prev = { x: token.x, y: token.y, elevation: token.elevation ?? 0, name: token.name };
    game.combat.update({ [`flags.${MODULE_ID}.rewind.lastMove.${token.id}`]: prev }, { [MODULE_ID]: { snapshot: true } });
});

/* ---------- applying ---------- */

/** Update options that put tokens straight back (Foundry's "displace" movement: no path, no animation, no ruler). */
function displace(moves) {
    return {
        animate: false, [MODULE_ID]: { rewind: true },
        movement: Object.fromEntries(moves.map((m) => [m._id, { waypoints: [{ x: m.x, y: m.y, elevation: m.elevation ?? 0, action: "displace" }], showRuler: false, autoRotate: false }])),
    };
}

async function setCondition(actor, slug, value) {
    const cur = actor.itemTypes.condition.find((i) => i.slug === slug);
    if (!cur) return;
    if (value <= 0) await cur.delete();
    else await cur.update({ "system.value.value": value });
}

/** Put the chosen tokens back from a snapshot. Returns { lines, undo } (undo: the same tokens as they were before). */
async function restore(snap, tokenIds) {
    const scene = game.scenes.get(snap.sceneId);
    const lines = [], undo = { ...snap, tokens: {}, takenAt: Date.now() };
    const moves = [];
    for (const id of tokenIds) {
        const t = scene?.tokens.get(id);
        if (!t) { lines.push(`${snap.tokens[id].name}: gone from the scene, not brought back.`); continue; }
        const now = tokenRecord(t), then = snap.tokens[id];
        undo.tokens[id] = now;
        const plan = restorePlan(then, now);
        const bits = [];
        if (plan.position) { moves.push({ _id: id, ...plan.position }); bits.push("moved back"); }
        const actor = t.actor;
        const hpUpdate = {};
        if (plan.hp !== null) { hpUpdate["system.attributes.hp.value"] = plan.hp; bits.push(`HP ${now.hp} → ${plan.hp}`); }
        if (plan.temp !== null) { hpUpdate["system.attributes.hp.temp"] = plan.temp; bits.push(`temp HP ${now.temp} → ${plan.temp}`); }
        if (Object.keys(hpUpdate).length) await actor.update(hpUpdate);
        for (const [slug, v] of Object.entries(plan.conditions)) { await setCondition(actor, slug, v); bits.push(v ? `${slug} ${v}` : `no longer ${slug}`); }
        if (bits.length) lines.push(`${then.name}: ${bits.join(", ")}.`);
    }
    if (moves.length) await scene.updateEmbeddedDocuments("Token", moves, displace(moves));
    const newcomers = Object.keys(sceneRecords(scene)).filter((id) => !snap.tokens[id]).map((id) => scene.tokens.get(id)?.name);
    if (newcomers.length) lines.push(`Left alone (not there at the snapshot): ${newcomers.join(", ")}.`);
    return { lines, undo };
}

async function summary(title, lines, undo, combat) {
    await combat.update({ [`flags.${MODULE_ID}.rewind.undo`]: undo }, { [MODULE_ID]: { snapshot: true } });
    return ChatMessage.create({
        content: `<p><strong>${title}</strong></p>${lines.length ? `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : "<p>Nothing changed.</p>"}<p><em>Conditions, spent actions and used resources stay as they are.</em></p>`,
        whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id),
        flags: { [MODULE_ID]: { rewindUndo: combat.id } },
    });
}

function used(combat, actor, key) {
    return combat.getFlag(MODULE_ID, `rewind.uses.${actor.id}.${key}`) ?? 0;
}
async function use(combat, actor, key) {
    await combat.update({ [`flags.${MODULE_ID}.rewind.uses.${actor.id}.${key}`]: used(combat, actor, key) + 1 }, { [MODULE_ID]: { snapshot: true } });
}

/** Run by the active GM. */
/** (12-17 book) Pay for a daily or watch reaction: once per day, the watch's recovery, and its Stand Points. False if it can't. */
async function pay(combat, actor, key, { watch = false } = {}) {
    const today = Math.floor(game.time.worldTime / 86400);
    const dayFlag = `rewindDay.${key}`;
    if (DAILY.has(key) && actor.getFlag(MODULE_ID, dayFlag) === today) { ui.notifications.warn(`${actor.name} has already used that today.`); return false; }
    const last = combat?.getFlag(MODULE_ID, `watch.${actor.id}`);
    if (watch && combat?.started && !watchReady(last, combat.round)) { ui.notifications.warn(`The watch isn't ready until round ${last + 3}.`); return false; }
    const cost = rewindCost(key, actor.level ?? 1);
    const focus = actor.system.resources?.focus;
    if (!focus || focus.value < cost) { ui.notifications.warn(`That costs ${cost} Stand Point${cost > 1 ? "s" : ""}.`); return false; }
    const upd = { "system.resources.focus.value": focus.value - cost };
    if (DAILY.has(key)) upd[`flags.${MODULE_ID}.${dayFlag}`] = today;
    await actor.update(upd);
    if (watch && combat?.started) await combat.setFlag(MODULE_ID, `watch.${actor.id}`, combat.round).catch(() => ui.notifications.info(`GM: the watch is used this round (round ${combat.round}).`));
    return true;
}

/** (round 31) the stand user who pays for and owns a rewind: a stand's sheet resolves to its user */
function rewinder(actor) {
    const u = actor?.type !== "character" ? actor?.getFlag?.(MODULE_ID, "user") : null;
    return (u && fromUuidSync(u)) || actor;
}
export async function runRewind({ kind, actorUuid, force = false }) {
    const combat = game.combat;
    if (!combat?.started) return ui.notifications.warn("Rewinds need a running combat.");
    const actor = actorUuid ? rewinder(await fromUuid(actorUuid)) : null;
    if (kind === "undo") {
        const snap = combat.getFlag(MODULE_ID, "rewind.undo");
        if (!snap) return ui.notifications.warn("Nothing to undo.");
        const { lines } = await restore(snap, Object.keys(snap.tokens));
        await combat.unsetFlag(MODULE_ID, "rewind.undo");
        return ChatMessage.create({ content: `<p><strong>Rewind undone</strong></p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`, whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id) });
    }
    if (kind === "round") {
        const snap = combat.getFlag(MODULE_ID, "rewind.round");
        if (!snap) return ui.notifications.warn("No snapshot from the start of this round yet.");
        if (actor && !force && !(await pay(combat, actor, "loop-rewind"))) return;
        const { lines, undo } = await restore(snap, selectTokens("round", snap, sceneRecords(game.scenes.get(snap.sceneId))));
        return summary(`${actor?.name ?? "The GM"} rewinds the round (back to the start of round ${snap.round})`, lines, undo, combat);
    }
    if (kind === "turn") {
        const cid = combat.combatants.find((c) => c.actor?.id === actor?.id)?.id;
        const snap = cid && combat.getFlag(MODULE_ID, `rewind.turns.${cid}`);
        if (!snap) return ui.notifications.warn(`No snapshot from the start of ${actor?.name ?? "that"}'s last turn.`);
        const scene = game.scenes.get(snap.sceneId);
        const standUuid = actor.getFlag(MODULE_ID, "stand");
        const userTokenIds = scene.tokens.filter((t) => t.actor?.id === actor.id || (standUuid && t.actor?.uuid === standUuid)).map((t) => t.id);
        if (!force && !(await pay(combat, actor, "rewind-six", { watch: true }))) return;
        const ids = selectTokens("turn", snap, sceneRecords(scene), { userTokenIds, gridSize: scene.grid.size, radius: 30 });
        const { lines, undo } = await restore(snap, ids);
        return summary(`${actor.name} rewinds 6 seconds (you and allies within 30 ft, back to the start of your last turn; 2 Stand Points spent)`, lines, undo, combat);
    }
    if (kind === "lastMove") {
        if (actor && !force && !(await pay(combat, actor, "rewind-undo", { watch: true }))) return;
        const lm = combat.getFlag(MODULE_ID, "rewind.lastMove") ?? {};
        const lines = [];
        for (const t of game.user.targets ?? []) {
            const prev = lm[t.id];
            if (!prev) { lines.push(`${t.name}: hasn't moved this combat.`); continue; }
            const m = { _id: t.id, x: prev.x, y: prev.y, elevation: prev.elevation };
            await canvas.scene.updateEmbeddedDocuments("Token", [m], displace([m]));
            lines.push(`${t.name}: back where it was before its last move. Refund the action it spent; it must choose a different one.`);
        }
        return ChatMessage.create({ content: `<p><strong>${actor?.name ?? "Rewind"} undoes a last action</strong></p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`, whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id) });
    }
}

/** Anyone: run it here if this is the active GM, or send it to the GM. Targets go along for "lastMove". */
export function requestRewind(data) {
    if (isGM()) return runRewind(data);
    if (!game.users.activeGM) return ui.notifications.warn("A GM must be logged in to rewind.");
    game.socket.emit(SOCKET, { type: "rewind", data: { ...data, targets: [...game.user.targets].map((t) => t.id) } });
    ui.notifications.info("Rewind sent to the GM.");
}

export async function rewindFromSocket(data) {
    if (data.kind === "lastMove" && data.targets) {
        for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
        for (const id of data.targets) canvas.tokens.get(id)?.setTarget(true, { releaseOthers: false });
    }
    return runRewind(data);
}

/** Rewind (5th): +2 circumstance AC against the Strike that just hit, on the targeted creature (or yourself). */
async function heartbeat(actor, who) {
    const combat = game.combat;
    const key = who === "self" ? "rewind-self" : "rewind-ally";
    if (combat?.started) {
        if (used(combat, actor, key) >= usesPerCombat(key, actor.level)) return ui.notifications.warn(`${actor.name} has used that rewind this combat.`);
    }
    // (12-17 book) "you or your stand": the targeted one if it's your stand, else you
    const stand = [...game.user.targets].map((t) => t.actor).find((a) => a && a.uuid === actor.getFlag(MODULE_ID, "stand"));
    const targets = who === "self" ? [stand ?? actor] : [...game.user.targets].map((t) => t.actor).filter(Boolean);
    if (!targets.length) return ui.notifications.warn("Target the ally the Strike hit first.");
    // (12-17 book) Heartbeat costs 1 Stand Point and the watch's recovery
    if (!(await pay(combat, actor, key, { watch: true }))) return;
    const pack = game.packs.get(`${MODULE_ID}.stand-effects`);
    const effect = (await pack.getDocuments({ name: AC_EFFECT }))[0];
    if (!effect) return ui.notifications.error(`${AC_EFFECT} is missing from the effects compendium.`);
    for (const t of targets) {
        if (t.isOwner) await t.createEmbeddedDocuments("Item", [effect.toObject()]);
        else ui.notifications.warn(`Drag ${AC_EFFECT} onto ${t.name} (you don't own it).`);
    }
    if (combat?.started) await use(combat, actor, key).catch(() => {});
    ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p>${actor.name} turns the watch back a heartbeat: ${targets.map((t) => t.name).join(", ")} gains +2 circumstance AC against that Strike. Re-check the attack against the new AC.</p>` });
}

/** Buttons for Loop's and Rewind's chat cards. `button(label, fn)` comes from main.js. */
export function rewindButtons(item, actor, button) {
    const out = [];
    const lv = actor.level ?? 1;
    // (round 31) the standalone Rewind the Round card, from either sheet, uses the same daily rewind; the user pays (one charge)
    if ((item.system.slug === "loop" || item.system.slug === "loop-rewind-the-round") && lv >= 5) {
        const user = rewinder(actor);
        out.push(button(`Rewind the round (${lv >= 13 ? 1 : 2} SP, 1/day)`, () => requestRewind({ kind: "round", actorUuid: user.uuid })));
    }
    if (item.system.slug === "rewind") {
        const hint = document.createElement("p");
        hint.style.cssText = "flex:1 1 100%;margin:0;font-size:var(--font-size-12)";
        hint.textContent = "Reroll: right-click the check's chat message and choose Reroll, keeping the new result.";
        out.push(hint);
        if (lv >= 5) {
            out.push(button("Heartbeat +2 AC: targeted ally (1 SP)", () => heartbeat(actor, "ally")));
            out.push(button("Heartbeat +2 AC: you or your stand (1 SP)", () => heartbeat(actor, "self")));
        }
        if (lv >= 9) out.push(button("Undo Action: targeted creature's last move (1 SP, 1/day)", () => requestRewind({ kind: "lastMove", actorUuid: actor.uuid })));
        if (lv >= 17) out.push(button("Rewind 6 seconds (2 Stand Points)", () => requestRewind({ kind: "turn", actorUuid: actor.uuid })));
    }
    return out;
}

export { AC_EFFECT };
