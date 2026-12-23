// (Cole 12-23) "a reminder whenever healing is available ... to hit the half button instead of the full healing button". PF2e's healing
// cards only have a full Heal button (Half on a mixed card halves damage), so a card that could heal a Suicidal stand gets a line that
// says so and a Half heal button beside Heal. PF2e's own handler applies it: selected tokens, rounded down, Shift-click, Revert.
import { isOneBody } from "./one-body.js";
import { halfHealed } from "./one-body-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";

/** The Suicidal characters on the scene being viewed (a token the GM hid is named to the GM only). */
function bodies() {
    const seen = new Map();
    for (const t of canvas?.scene?.tokens ?? []) if (t.actor && (!t.hidden || game.user.isGM) && isOneBody(t.actor)) seen.set(t.actor.id, { id: t.actor.id, name: t.name });
    return [...seen.values()];
}

Hooks.on("renderChatMessageHTML", (message, html) => {
    const heals = [...html.querySelectorAll('button[data-action="applyDamage"][data-multiplier="-1"]')];
    if (!heals.length || html.querySelector(".stand-half-heal")) return;
    const target = message.flags?.pf2e?.context?.target?.actor;
    const who = halfHealed(bodies(), { healer: message.actor?.id ?? null, target: target ? fromUuidSync(target)?.id ?? null : null });
    if (!who.length) return;
    for (const heal of heals) {
        const half = document.createElement("button");
        half.type = "button";
        half.className = `${heal.className} stand-half-heal`;
        half.dataset.action = "applyDamage";
        half.dataset.multiplier = "-0.5";
        half.title = "[Click] Apply half healing to selected tokens.\n[Shift-Click] Adjust value before applying.";
        half.innerHTML = `<i class="fa-solid fa-heart-half-stroke fa-fw" inert></i><span class="label">Half heal</span>`;
        heal.after(half);
    }
    if (game.settings.get(MODULE_ID, "reminders") === "off" || !game.settings.get(MODULE_ID, "remindersShow")) return;
    const note = document.createElement("p");
    note.className = "stand-half-heal-note";
    note.style.cssText = "margin:4px 0 0;font-style:italic";
    const names = who.map((b) => b.name).join(", ");
    note.textContent = `${names}: healing from others restores half. Select the token and press Half heal.`;
    heals.at(-1).closest(".damage-application")?.after(note);
});
