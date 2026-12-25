// Act Together, tracked on its own chat card: choose who takes the longer activity, then the card counts each body's actions. Strikes and
// action cards tick by themselves; any box can be ticked or cleared by hand.
import { messageCost, spend, togetherSplits, validSplit } from "./shared-math.js";
import { isOneBody } from "./one-body.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "together", LAST = "actTogether";
const isGM = () => game.user === game.users.activeGM;
const roundOf = () => (game.combat?.started ? `${game.combat.id}.${game.combat.round}` : null);
const turnOf = () => (game.combat?.started ? `${roundOf()}.${game.combat.turn}` : null);
const slugOf = (item) => item?.system?.slug ?? item?.slug ?? null;
const cardUser = (message) => (slugOf(message.item) === "act-together" && message.actor?.type === "character" && !isOneBody(message.actor) ? message.actor : null);
const fullMerge = (user) => user.items.some((i) => slugOf(i) === "full-merge");

/** The card this round's Act Together was chosen on, if it's still there. */
function current(user) {
    const last = user.getFlag(MODULE_ID, LAST), round = roundOf();
    const message = round && last?.key === round ? game.messages.get(last.messageId) : null;
    return message?.getFlag(MODULE_ID, FLAG) ? message : null;
}

export function registerActTogether({ standActor, userActor, run, OPS, refuse }) {
    const allowed = (user, from) => !from || user.testUserPermission(game.users.get(from), "OWNER");

    OPS.togetherPick = async ({ messageId, you, stand, from }) => {
        const message = game.messages.get(messageId), user = message && cardUser(message);
        if (!user || !standActor(user) || !allowed(user, from)) return refuse("Act Together: post it again from the sheet.");
        if (!validSplit(you, stand, fullMerge(user))) return refuse("Act Together can't split the actions that way.");
        const used = current(user);
        if (message.getFlag(MODULE_ID, FLAG) || (used && used.id !== messageId)) return refuse("Act Together: already used this round.");
        await user.setFlag(MODULE_ID, LAST, { key: roundOf(), messageId });
        await message.setFlag(MODULE_ID, FLAG, { you, stand, done: { you: 0, stand: 0 }, activity: { you: false, stand: false }, turn: turnOf() });
    };
    OPS.togetherTick = async ({ messageId, who, n, from }) => {
        const message = game.messages.get(messageId), user = message && cardUser(message), state = message?.getFlag(MODULE_ID, FLAG);
        if (!state || !user || !allowed(user, from) || !["you", "stand"].includes(who) || ![1, -1].includes(n)) return;
        await message.setFlag(MODULE_ID, `${FLAG}.done`, spend(state, who, n));
    };
    OPS.togetherUndo = async ({ messageId, from }) => {
        const message = game.messages.get(messageId), user = message && cardUser(message);
        if (!user || !allowed(user, from) || !message.getFlag(MODULE_ID, FLAG)) return;
        await message.unsetFlag(MODULE_ID, FLAG);
        if (user.getFlag(MODULE_ID, LAST)?.messageId === messageId) await user.unsetFlag(MODULE_ID, LAST);
    };

    // one message at a time: a Strike and its activity's card can arrive together
    let queue = Promise.resolve();
    Hooks.on("createChatMessage", (posted) => {
        if (!isGM() || !turnOf()) return;
        queue = queue.then(() => tick(posted)).catch((e) => console.error(MODULE_ID, e));
    });
    async function tick(posted) {
        const actor = posted.actor ?? posted.token?.actor, user = actor?.type === "character" ? actor : userActor(actor);
        const message = user && standActor(user) ? current(user) : null, state = message?.getFlag(MODULE_ID, FLAG);
        if (!state || message.id === posted.id || state.turn !== turnOf()) return;
        const who = actor.id === user.id ? "you" : "stand", item = posted.item, context = posted.flags.pf2e?.context;
        if (["act-together", "manifest-stand"].includes(slugOf(item))) return;
        const cost = messageCost({ type: context?.type ?? null, reroll: !!context?.isReroll, itemType: item?.type, text: item?.system?.description?.value ?? "", inActivity: state.activity?.[who],
            actions: item?.type === "spell" ? Number.parseInt(item.system.time?.value, 10) || null : item?.actionCost?.type === "action" ? item.actionCost.value : null });
        if (!cost) return;
        await message.setFlag(MODULE_ID, FLAG, { ...state, done: spend(state, who, cost.n), activity: { ...state.activity, ...(cost.activity ? { [who]: true } : {}) } });
    }

    Hooks.on("updateActor", (actor, changes) => {
        const flags = changes?.flags?.[MODULE_ID];
        if (!flags || !(LAST in flags || `-=${LAST}` in flags)) return;
        for (const m of game.messages.contents.slice(-60)) if (m.actor?.id === actor.id && cardUser(m)) ui.chat?.updateMessage?.(m);
    });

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
            const used = current(user);
            if (used && used.id !== message.id) line("Already used this round.");
            else {
                line("Who takes how many actions?");
                for (const { you, stand: its, cost } of togetherSplits(fullMerge(user)))
                    button(`${user.name} ${you}, ${stand.name} ${its} (costs ${cost})`, () => run("togetherPick", { actorUuid: user.uuid, messageId: message.id, you, stand: its }));
            }
        }
        if (box.children.length) html.querySelector(".message-content")?.append(box);
    });
}
