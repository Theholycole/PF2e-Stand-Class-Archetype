// You and your stand share one multiple attack penalty. The GM's client counts both bodies' attacks each turn (countAttack in
// automation.js). When either rolls with a lower penalty than the count asks for, the player rolling is asked which to use.
import { penaltyStep } from "./shared-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const isPenalty = (m) => /multiple-?attack-?penalty/i.test(`${m.slug} ${m.label}`) || m.label === game.i18n.localize("PF2E.MultipleAttackPenalty");

/** PF2e's own penalty for that attack (agile, feats that lower it), else the usual one. */
function penaltyOf(actor, item, step) {
    const strikes = (actor.system.actions ?? []).flatMap((s) => [s, ...(s.altUsages ?? [])]);
    const strike = strikes.find((s) => s.item === item) ?? strikes.find((s) => item && s.item?.id === item.id);
    const own = strike?.variants?.[step]?.penalty;
    if (Number.isFinite(own)) return own;
    return step * (item?.system?.traits?.value?.includes("agile") ? -4 : -5);
}

/** Grapple, Trip and the like: PF2e's skill actions carry the attack trait and a penalty, not a count of attacks. Work it out from both. */
function skillAttack(check, context) {
    if (context.type !== "skill-check" || Number.isInteger(context.mapIncreases)) return null;
    const traits = (context.traits ?? []).map((t) => t?.name ?? t);
    if (!traits.includes("attack")) return null;
    const penalty = Math.min(0, ...check.modifiers.filter((m) => m.enabled !== false && isPenalty(m)).map((m) => m.modifier));
    return penalty === 0 ? 0 : penalty <= -8 ? 2 : 1;
}

async function shared(check, context, attacksMade, inPair) {
    const actor = context.origin?.actor ?? context.actor;
    if (context.isReroll || !actor) return true;
    // (noted on the roll, so its chat message counts as an attack too)
    const skill = inPair(actor) ? skillAttack(check, context) : null;
    if (skill !== null) context.mapIncreases = skill;
    if (!Number.isInteger(context.mapIncreases)) return true;
    const made = attacksMade(actor), step = made ? penaltyStep(made.n, context.mapIncreases) : null;
    if (step === null) return true;
    const penalty = penaltyOf(actor, context.origin?.item ?? context.item, step);
    const sign = (n) => (n < 0 ? `−${-n}` : `+${n}`), nth = made.n === 1 ? "second" : made.n === 2 ? "third" : "next";
    const esc = foundry.utils.escapeHTML;
    const pick = await foundry.applications.api.DialogV2.wait({
        window: { title: "Multiple attack penalty" }, rejectClose: false,
        content: `<p>${esc(made.user)} and ${esc(made.stand)} share one penalty. This is their ${nth} attack this turn.</p>`,
        buttons: [{ action: "shared", label: `Roll at ${sign(penalty)}`, default: true }, { action: "picked", label: "Roll as picked" }],
    }).catch(() => null);
    if (!pick) return false;
    if (pick === "picked") return true;
    for (const m of check.modifiers.filter(isPenalty)) check.delete(m.slug);
    if (penalty) check.push(new game.pf2e.Modifier({ slug: "multiple-attack-penalty", label: "PF2E.MultipleAttackPenalty", modifier: penalty }));
    const options = new Set(context.options ?? []);
    for (const o of [...options]) if (/^map:increases:/.test(o)) options.delete(o);
    options.add(`map:increases:${step}`);
    context.options = options;
    context.mapIncreases = step;
    check.calculateTotal(options);
    return true;
}

/** attacksMade(actor) → { n, user, stand } on the pair's own turn, else null. */
export function registerSharedAttacks({ attacksMade, inPair }) {
    Hooks.once("ready", () => {
        const Check = game.pf2e?.Check;
        if (!Check || Check.roll.__stand) return;
        const orig = Check.roll;
        const wrapped = async function (check, context = {}, ...rest) {
            if (!(await shared(check, context, attacksMade, inPair).catch((e) => { console.error(MODULE_ID, e); return true; }))) return null;
            return orig.call(this, check, context, ...rest);
        };
        wrapped.__stand = true;
        Check.roll = wrapped;
    });
}
