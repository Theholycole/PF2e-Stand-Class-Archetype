// Act Together, tracked on its own chat card: choose who takes the longer activity, then the card counts each body's actions. Strikes and
// action cards tick by themselves; any box can be ticked or cleared by hand.
import { messageCost, spend, togetherSplits, validSplit } from "./shared-math.js";
import { isOneBody } from "./one-body.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "together", LAST = "actTogether";
const isGM = () => game.user === game.users.activeGM;
// (the encounter the pair is in, and whose turn it is there: moving someone in the initiative order changes neither)
const combatOf = (user) => [game.combat, ...(game.combats ?? [])].find((c) => c?.started && [...(c.combatants ?? [])].some((x) => x.actor?.id === user.id || x.actor?.getFlag?.(MODULE_ID, "user") === user.uuid)) ?? null;
const roundOf = (user) => { const c = combatOf(user); return c ? `${c.id}.${c.round}` : null; };
const turnOf = (user) => { const c = combatOf(user); return c ? `${roundOf(user)}.${c.combatant?.id ?? c.turn}` : null; };
const slugOf = (item) => item?.system?.slug ?? item?.slug ?? null;
const cardUser = (message) => (slugOf(message.item) === "act-together" && message.actor?.type === "character" && !isOneBody(message.actor) ? message.actor : null);
const fullMerge = (user) => user.items.some((i) => slugOf(i) === "full-merge");

/** This round's use: { messageId, message, gone } (gone once its card was deleted: the use still counts), or null. */
function used(user) {
    const last = user.getFlag(MODULE_ID, LAST), round = roundOf(user);
    if (!round || last?.key !== round) return null;
    const message = game.messages.get(last.messageId);
    return { messageId: last.messageId, message: message?.getFlag(MODULE_ID, FLAG) ? message : null, gone: !message };
}

export function registerActTogether({ standActor, userActor, run, OPS, refuse }) {
    const allowed = (user, from) => !from || user.testUserPermission(game.users.get(from), "OWNER");

    // One change at a time for each character, on the GM's client.
    const queues = new Map();
    const inTurn = (id, run) => { const next = (queues.get(id) ?? Promise.resolve()).then(run); queues.set(id, next.catch(() => null)); return next; };
    const release = (user) => user.unsetFlag(MODULE_ID, LAST);

    OPS.togetherPick = ({ messageId, you, stand, from }) => inTurn(game.messages.get(messageId)?.actor?.id, async () => {
        const message = game.messages.get(messageId), user = message && cardUser(message);
        if (!user || !standActor(user) || !allowed(user, from)) return refuse("Act Together: post it again from the sheet.");
        if (!validSplit(you, stand, fullMerge(user))) return refuse("Act Together can't split the actions that way.");
        if (message.getFlag(MODULE_ID, FLAG) || (used(user)?.messageId ?? messageId) !== messageId) return refuse("Act Together: already used this round.");
        const key = roundOf(user), before = user.getFlag(MODULE_ID, LAST) ?? null;
        // the round's use first, read back, then the card: a card never shows a use that isn't held
        await user.setFlag(MODULE_ID, LAST, { key, messageId });
        const held = user.getFlag(MODULE_ID, LAST);
        if (held?.messageId !== messageId || held.key !== key) return refuse("Act Together couldn't be recorded. Try again.");
        const giveBack = async () => { if (before) await user.setFlag(MODULE_ID, LAST, before); else await release(user); };
        try { await message.setFlag(MODULE_ID, FLAG, { you, stand, done: { you: 0, stand: 0 }, activity: { you: false, stand: false }, turn: turnOf(user) }); }
        catch (e) { console.error(MODULE_ID, e); }
        if (!message.getFlag(MODULE_ID, FLAG)) { await giveBack(); return refuse("Act Together couldn't be recorded. Try again."); }
    });
    OPS.togetherTick = ({ messageId, who, n, from }) => inTurn(game.messages.get(messageId)?.actor?.id, async () => {
        const message = game.messages.get(messageId), user = message && cardUser(message), state = message?.getFlag(MODULE_ID, FLAG);
        if (!state || !user || !allowed(user, from) || !["you", "stand"].includes(who) || ![1, -1].includes(n)) return;
        await message.setFlag(MODULE_ID, `${FLAG}.done`, spend(state, who, n));
    });
    // Undo frees the round's use, from its own card or, once that's gone, from another one.
    OPS.togetherUndo = ({ messageId, from }) => inTurn(game.messages.get(messageId)?.actor?.id, async () => {
        const message = game.messages.get(messageId), user = message && cardUser(message);
        if (!user || !allowed(user, from)) return;
        const last = used(user), own = message.getFlag(MODULE_ID, FLAG);
        const mine = own ? user.getFlag(MODULE_ID, LAST)?.messageId === messageId : last?.gone;
        // the round's use first: if that stays, so does the card with its Undo
        if (mine) await release(user);
        if (mine && user.getFlag(MODULE_ID, LAST)) return refuse("Act Together couldn't be undone. Try again.");
        if (own) await message.unsetFlag(MODULE_ID, FLAG);
        if (own && message.getFlag(MODULE_ID, FLAG)) refuse("Act Together is undone, but this card couldn't be cleared. Delete it.");
    });

    // one message at a time: a Strike and its activity's card can arrive together
    Hooks.on("createChatMessage", (posted) => {
        if (!isGM()) return;
        const actor = posted.actor ?? posted.token?.actor, user = actor?.type === "character" ? actor : userActor(actor);
        if (user && turnOf(user)) inTurn(user.id, () => tick(posted)).catch((e) => console.error(MODULE_ID, e));
    });
    async function tick(posted) {
        const actor = posted.actor ?? posted.token?.actor, user = actor?.type === "character" ? actor : userActor(actor);
        const message = user && standActor(user) ? used(user)?.message : null, state = message?.getFlag(MODULE_ID, FLAG);
        if (!state || message.id === posted.id || state.turn !== turnOf(user)) return;
        const who = actor.id === user.id ? "you" : "stand", item = posted.item, context = posted.flags.pf2e?.context;
        if (["act-together", "manifest-stand"].includes(slugOf(item))) return;
        const cost = messageCost({ type: context?.type ?? null, reroll: !!context?.isReroll, itemType: item?.type, text: item?.system?.description?.value ?? "", inActivity: state.activity?.[who],
            actions: item?.type === "spell" ? Number.parseInt(item.system.time?.value, 10) || null : item?.actionCost?.type === "action" ? item.actionCost.value : null });
        if (!cost) return;
        await message.setFlag(MODULE_ID, FLAG, { ...state, done: spend(state, who, cost.n), activity: { ...state.activity, ...(cost.activity ? { [who]: true } : {}) } });
    }

    const refresh = (actor) => { for (const m of game.messages.contents.slice(-60)) if (m.actor?.id === actor.id && cardUser(m)) ui.chat?.updateMessage?.(m); };
    Hooks.on("updateActor", (actor, changes) => {
        const flags = changes?.flags?.[MODULE_ID];
        if (flags && (LAST in flags || `-=${LAST}` in flags)) refresh(actor);
    });
    Hooks.on("deleteChatMessage", (message) => { const user = message.getFlag(MODULE_ID, FLAG) ? cardUser(message) : null; if (user) refresh(user); });

    Hooks.on("renderChatMessageHTML", (message, html) => {
        const user = cardUser(message), stand = user && standActor(user);
        if (!stand) return;
        html.querySelector(".stand-together")?.remove();
        const box = document.createElement("div"), state = message.getFlag(MODULE_ID, FLAG), owner = user.isOwner;
        box.className = "stand-together";
        const line = (text) => { const p = document.createElement("p"); p.textContent = text; box.append(p); return p; };
        const button = (label, onClick) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", onClick); box.append(b); };
        if (state) {
            const cost = state.you + state.stand - 1;
            line(`Act Together: ${cost} of your 3 actions.`);
            for (const [who, name] of [["you", user.name], ["stand", stand.name]]) {
                const row = line(`${name}: ${state.done[who]} of ${state[who]} used `);
                for (let i = 0; i < state[who]; i++) {
                    const input = document.createElement("input");
                    input.type = "checkbox";
                    input.checked = i < state.done[who];
                    input.disabled = !owner;
                    input.ariaLabel = `${name}, action ${i + 1}`;
                    input.addEventListener("change", () => run("togetherTick", { actorUuid: user.uuid, messageId: message.id, who, n: input.checked ? 1 : -1 }));
                    row.append(input);
                }
            }
            if (owner) button("Undo", () => run("togetherUndo", { actorUuid: user.uuid, messageId: message.id }));
        } else if (owner) {
            const last = used(user);
            if (last && last.messageId !== message.id) {
                line("Already used this round.");
                if (last.gone) button("Undo", () => run("togetherUndo", { actorUuid: user.uuid, messageId: message.id }));
            }
            else {
                line("Who takes how many actions?");
                for (const { you, stand: its, cost } of togetherSplits(fullMerge(user)))
                    button(`${user.name} ${you}, ${stand.name} ${its} (costs ${cost})`, () => run("togetherPick", { actorUuid: user.uuid, messageId: message.id, you, stand: its }));
            }
        }
        if (box.children.length) html.querySelector(".message-content")?.append(box);
    });
}
