// Stand Ability point calculator window: pick a tier and the Price shifts, add the pieces each level step gives, and see
// the points at 1st, 5th, 9th, 13th, 17th and 20th against the budget. It prices a design; it doesn't build anything.
// The numbers are in scripts/price-math.js (from "Making Your Own Stand", steps 4 and 6). Saved per Foundry user.
import { DICE, GROUPS, LEVELS, PIECE, PIECES, SETTINGS, SHIFTS, STEPS, TIERS, WHEN, blankCalc, budget, evaluate, rowPrice } from "./price-math.js";

const MODULE_ID = "pf2e-stand-class-archetype";
const FLAG = "priceCalculator";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v) => (Math.abs(v) < 0.05 ? "0" : (Math.round(v * 10) / 10).toString().replace("-", "–"));
const sel = (list, value) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("");

const CSS = `.stand-calc{display:flex;flex-direction:column;gap:6px;font-size:13px}.stand-calc fieldset{margin:0;padding:4px 8px}
.stand-calc label{display:inline-flex;gap:4px;align-items:center;margin:2px 10px 2px 0}.stand-calc table{width:100%;border-collapse:collapse}
.stand-calc th,.stand-calc td{padding:2px 4px;border-bottom:1px solid #8883;text-align:center}.stand-calc td.l{text-align:left}
.stand-calc .rows select[name$=".piece"]{width:100%}.stand-calc .rows input[type=number]{width:4em}.stand-calc .opts{font-size:12px;opacity:.9}
.stand-calc .in{color:#1a7a1a;font-weight:bold}.stand-calc .over{color:#b00;font-weight:bold}.stand-calc .under{color:#b46a00;font-weight:bold}
.stand-calc .note{font-size:12px;opacity:.8}.stand-calc .step{background:#8881;font-weight:bold;text-align:left}.stand-calc .custom input{width:3.5em}
.stand-calc .opts{display:flex;flex-wrap:wrap;align-items:center}.stand-calc .opts label{white-space:nowrap}.stand-calc .opts select{width:auto}.stand-calc .opts input[type=checkbox]{margin:0}
.stand-calc .buttons{display:flex;gap:6px}.stand-calc .buttons button{flex:1}`;

function addStyle() {
    if (document.getElementById("stand-calc-css")) return;
    const el = document.createElement("style");
    el.id = "stand-calc-css";
    el.textContent = CSS;
    document.head.append(el);
}

const pieceOptions = (value) =>
    GROUPS.map((g) => `<optgroup label="${esc(g)}">${PIECES.filter((p) => p.group === g).map((p) => `<option value="${p.id}"${p.id === value ? " selected" : ""}>${esc((p.rough ? "~ " : "") + p.label)}</option>`).join("")}</optgroup>`).join("");

function rowHtml(r, i) {
    const p = PIECE[r.piece] ?? PIECES[0];
    const dice = p.dice ? `<select name="rows.${i}.dice" title="A fixed number, or the defaults' dice by level">${sel([["", "number"], ...Object.entries(DICE).map(([k, d]) => [k, d.label])], r.dice ?? "")}</select>` : "";
    const qty = p.unit === "flat" ? "" : `<label>× ${p.dice && DICE[r.dice] ? "" : `<input type="number" name="rows.${i}.qty" value="${esc(r.qty ?? 1)}" min="0" step="1" title="How many (${esc(p.unit)})">`}${dice} ${esc(p.unit)}</label>`;
    const custom = p.custom ? `<span class="custom">1st–8th <input type="number" step="0.5" name="rows.${i}.c0" value="${esc(r.custom?.[0] ?? 0)}"> 9th–16th <input type="number" step="0.5" name="rows.${i}.c1" value="${esc(r.custom?.[1] ?? 0)}"> 17th–20th <input type="number" step="0.5" name="rows.${i}.c2" value="${esc(r.custom?.[2] ?? 0)}"> <input type="text" name="rows.${i}.label" value="${esc(r.label ?? "")}" placeholder="what it is" style="width:10em"></span>` : "";
    const until = `<select name="rows.${i}.until">${sel([["", "–"], ...STEPS.filter((s) => s > Number(r.from ?? 1)).map((s) => [s, `${s}th`])], r.until ?? "")}</select>`;
    const share = r.setting === "custom" ? `<input type="number" name="rows.${i}.share" value="${esc(r.share ?? 0.5)}" min="0" max="1" step="0.05" title="Share of fights where it works">` : "";
    return `<tr data-i="${i}"><td class="l" colspan="2"><select name="rows.${i}.piece">${pieceOptions(p.id)}</select>${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
        <div class="opts">${qty}${custom}
        <label>From <select name="rows.${i}.from">${sel(STEPS.map((s) => [s, s === 1 ? "1st" : `${s}th`]), r.from ?? 1)}</select></label>
        <label title="A later step replaces it (e.g. sickened 1 until 9th, then a sickened 2 row from 9th)">Until ${until}</label>
        <label>When <select name="rows.${i}.when">${sel(Object.entries(WHEN), r.when ?? "hit")}</select></label>
        <label><input type="checkbox" name="rows.${i}.surge"${r.surge ? " checked" : ""}> Surge (÷3)</label>
        ${p.cond ? `<label><input type="checkbox" name="rows.${i}.minute"${r.minute ? " checked" : ""}> 1 minute</label>` : ""}
        ${p.incap ? `<label><input type="checkbox" name="rows.${i}.incap"${r.incap ? " checked" : ""}> Incapacitation</label>` : ""}
        <label>Targets <select name="rows.${i}.targets">${sel([[1, "1"], [2, "2 (+½)"], [3, "3 (+⅓)"]], r.targets ?? 1)}</select></label>
        <label>Works in <select name="rows.${i}.setting">${sel([...Object.entries(SETTINGS).map(([k, s]) => [k, s.label]), ["custom", "Share of fights…"]], r.setting ?? "always")}</select>${share}</label>
        <label title="Any other multiplier (for example a foe's weak save, 2 to 5)">× <input type="number" name="rows.${i}.mult" value="${esc(r.mult ?? 1)}" step="0.1" min="0"></label>
        </div></td>
        ${LEVELS.map((lv) => `<td>${num(rowPrice(r, lv))}</td>`).join("")}
        <td><a data-action="remove" data-i="${i}" title="Remove"><i class="fa-solid fa-trash"></i></a></td></tr>`;
}

function html(c) {
    const ev = evaluate(c);
    const b = ev.budget;
    const rows = (c.rows ?? []).map((r, i) => [r, i]).sort((x, y) => Number(x[0].from ?? 1) - Number(y[0].from ?? 1) || x[1] - y[1]);
    let last = null;
    const body = rows.map(([r, i]) => {
        const from = Number(r.from ?? 1), head = from !== last ? `<tr><td class="step" colspan="${LEVELS.length + 3}">${from === 1 ? "1st: the core" : from === 5 ? "5th: the first surge" : `${from}th: an upgrade`}</td></tr>` : "";
        last = from;
        return head + rowHtml(r, i);
    }).join("");
    const verdict = (l) => (l.verdict === "core" ? "–" : `<span class="${l.verdict}">${l.verdict}</span>`) + (l.drop ? ` <span class="over" title="Lower than the level before">drop</span>` : "");
    return `<form class="stand-calc">
    <fieldset><legend>The ability</legend>
        <label>Name <input type="text" name="name" value="${esc(c.name)}" style="width:14em"></label>
        <label>Tier <select name="tier">${sel(Object.entries(TIERS).map(([k, t]) => [k, t.label]), c.tier)}</select></label><br>
        ${Object.entries(SHIFTS).map(([k, s]) => `<label><input type="checkbox" name="shifts.${k}"${c.shifts?.[k] ? " checked" : ""}> ${esc(s.label)} +${s.value}</label>`).join("")}<br>
        <label title="Core and type with no ability: 69 to 72">Type points <input type="number" name="type" value="${esc(c.type ?? 70)}" min="60" max="80" step="0.5" style="width:4em"></label>
        <span class="note">Budget ${num(b.lo)}–${num(b.hi)} points (never past 28). A fighter is 100.</span>
    </fieldset>
    <table class="rows"><thead><tr><th class="l" colspan="2">Piece</th>${LEVELS.map((l) => `<th>${l === 1 ? "1st" : `${l}th`}</th>`).join("")}<th></th></tr></thead>
    <tbody>${body || `<tr><td colspan="${LEVELS.length + 3}" class="note">Add the pieces each level step gives.</td></tr>`}</tbody>
    <tfoot>
        <tr><th class="l" colspan="2">Ability points</th>${ev.levels.map((l) => `<th>${num(l.total)}</th>`).join("")}<th></th></tr>
        <tr><td class="l" colspan="2">Budget ${num(b.lo)}–${num(b.hi)} (from 5th)</td>${ev.levels.map((l) => `<td>${verdict(l)}</td>`).join("")}<td></td></tr>
        <tr><td class="l" colspan="2">Stand user (type + ability, fighter = 100)</td>${ev.levels.map((l) => `<td class="${l.overFighter ? "over" : ""}">${num(l.user)}</td>`).join("")}<td></td></tr>
    </tfoot></table>
    <div class="buttons"><button type="button" data-action="add"><i class="fa-solid fa-plus"></i> Add piece</button>
        <button type="button" data-action="chat"><i class="fa-solid fa-comment"></i> Post to chat</button>
        <button type="button" data-action="clear"><i class="fa-solid fa-eraser"></i> Clear</button></div>
    <div class="note">Prices are from "Making Your Own Stand", step 6, for a piece that lands on a hit or a failed save. A ~ price is rough.
    Rows count from their level until a later step replaces them. Surge pieces count a third (add "A surge costs 1 action" for a 1-action surge).
    Critical only uses the table's critical column (a fifth of the price where it has none); "even on a success" adds three quarters; 1 minute ×1.4 (dazzled and enfeebled ×2).
    It prices a design only: it doesn't make items or change any stand.</div>
    </form>`;
}

/** Read the form back into a calculation. */
function read(form, old) {
    const fd = new FormData(form);
    const get = (k) => fd.get(k);
    const c = { name: get("name") ?? "", tier: get("tier") ?? "B", type: Number(get("type") ?? 70), shifts: {}, rows: [] };
    for (const k of Object.keys(SHIFTS)) c.shifts[k] = fd.has(`shifts.${k}`);
    (old.rows ?? []).forEach((o, i) => {
        if (!form.querySelector(`[name="rows.${i}.piece"]`)) return;
        const r = { piece: get(`rows.${i}.piece`), from: Number(get(`rows.${i}.from`) ?? 1), until: get(`rows.${i}.until`) || "", when: get(`rows.${i}.when`) ?? "hit",
            qty: Number(get(`rows.${i}.qty`) ?? o.qty ?? 1), surge: fd.has(`rows.${i}.surge`), minute: fd.has(`rows.${i}.minute`), incap: fd.has(`rows.${i}.incap`),
            targets: Number(get(`rows.${i}.targets`) ?? 1), setting: get(`rows.${i}.setting`) ?? "always", share: Number(get(`rows.${i}.share`) ?? o.share ?? 0.5),
            mult: Number(get(`rows.${i}.mult`) ?? 1), dice: get(`rows.${i}.dice`) ?? "" };
        if (r.until && Number(r.until) <= r.from) r.until = "";
        if (PIECE[r.piece]?.custom) { r.custom = [0, 1, 2].map((k) => Number(get(`rows.${i}.c${k}`) ?? 0)); r.label = get(`rows.${i}.label`) ?? ""; }
        c.rows.push(r);
    });
    return c;
}

function summary(c) {
    const ev = evaluate(c);
    const lines = (c.rows ?? []).map((r) => {
        const p = PIECE[r.piece];
        const opts = [r.surge && "surge", r.when !== "hit" && WHEN[r.when]?.toLowerCase(), r.minute && "1 minute", r.incap && "incapacitation", r.targets > 1 && `${r.targets} targets`, r.setting && r.setting !== "always" && (SETTINGS[r.setting]?.label ?? `${Math.round((r.share ?? 0) * 100)}% of fights`), Number(r.mult ?? 1) !== 1 && `×${r.mult}`].filter(Boolean);
        const qty = p.dice && DICE[r.dice] ? ` ×${DICE[r.dice].label}` : p.unit !== "flat" && Number(r.qty ?? 1) !== 1 ? ` ×${r.qty}` : "";
        return `<li>${r.from}th${r.until ? `–${Number(r.until) - 1}th` : "+"}: ${esc(p.custom ? r.label || "Own piece" : p.label)}${qty}${opts.length ? ` (${esc(opts.join(", "))})` : ""}</li>`;
    }).join("").replace(/>1th/g, ">1st");
    return `<h3>${esc(c.name || "New Stand Ability")}: tier ${esc(c.tier)}, budget ${num(ev.budget.lo)}–${num(ev.budget.hi)}</h3><ul>${lines}</ul>
        <p>${ev.levels.map((l) => `<b>${l.level === 1 ? "1st" : `${l.level}th`}</b> ${num(l.total)}${l.verdict === "core" ? "" : ` (${l.verdict})`}`).join(" · ")}</p>`;
}

let open = null;

/** Open the calculator (one window; it remembers the last design for this Foundry user). */
export function openCalculator() {
    if (open?.rendered) return open.bringToFront?.();
    addStyle();
    const AppV2 = foundry.applications.api.ApplicationV2;
    class StandPriceCalculator extends AppV2 {
        static DEFAULT_OPTIONS = { id: "stand-price-calculator", window: { title: "Stand Ability Point Calculator", resizable: true, icon: "fa-solid fa-calculator" }, position: { width: 880, height: 640 } };
        calc = foundry.utils.deepClone(game.user.getFlag(MODULE_ID, FLAG) ?? blankCalc());
        async _renderHTML() { return html(this.calc); }
        _replaceHTML(result, content) {
            content.innerHTML = result;
            content.style.overflowY = "auto";
            const form = content.querySelector("form");
            form.addEventListener("change", () => this.update(read(form, this.calc)));
            form.addEventListener("submit", (e) => e.preventDefault());
            content.querySelector('[data-action="add"]').addEventListener("click", () => {
                const c = read(form, this.calc);
                const from = c.rows.length ? Math.max(...c.rows.map((r) => r.from)) : 1;
                c.rows.push({ piece: "off-guard", from, qty: 1, when: "hit", targets: 1, setting: "always", mult: 1, surge: from >= 5 && !c.rows.some((r) => r.from === from) });
                this.update(c);
            });
            for (const a of content.querySelectorAll('[data-action="remove"]')) a.addEventListener("click", () => {
                const c = read(form, this.calc);
                c.rows.splice(Number(a.dataset.i), 1);
                this.update(c);
            });
            content.querySelector('[data-action="clear"]').addEventListener("click", () => this.update(blankCalc()));
            content.querySelector('[data-action="chat"]').addEventListener("click", () => ChatMessage.create({ content: summary(read(form, this.calc)), speaker: ChatMessage.getSpeaker() }));
        }
        update(c) {
            this.calc = c;
            game.user.setFlag(MODULE_ID, FLAG, c).catch(() => {});
            const y = this.element?.querySelector(".window-content")?.scrollTop ?? 0;
            this.render().then(() => { const w = this.element?.querySelector(".window-content"); if (w) w.scrollTop = y; });
        }
    }
    open = new StandPriceCalculator();
    open.render(true);
    return open;
}

/** Settings-menu shim: Foundry needs an ApplicationV2 subclass and calls its render, which opens the calculator instead. */
export function calculatorMenuClass() {
    return class CalculatorMenu extends foundry.applications.api.ApplicationV2 {
        async render() { openCalculator(); return this; }
    };
}

export { budget };
