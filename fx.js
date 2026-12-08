
(() => {
"use strict";
const $ = (id) => document.getElementById(id);
const KEY = "outlanders_fx";
const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
let on;
try { const v = localStorage.getItem(KEY); on = v === null ? !reduce : JSON.parse(v); } catch (e) { on = !reduce; }

const mk = (cls, parent = document.body, tag = "div") => { const d = document.createElement(tag); d.className = cls; parent.appendChild(d); return d; };


mk("fx-layer fx-aurora"); mk("fx-layer fx-vignette");
const flash = mk("fx-layer fx-flash");
const slashBox = mk("fx-layer fx-slashes");
const claws = ["a", "b"].map(k => { const c = mk("claw " + k, slashBox); for (let i = 0; i < 3; i++) { const b = document.createElement("i"); b.style.top = (i - 1) * 46 + "px"; c.appendChild(b); } return c; });

function apply() {
  document.body.classList.toggle("no-fx", !on);
  const b = $("fxBtn"); if (b) b.classList.toggle("on", on);
}
apply();

const restart = (el, cls, ms) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); if (ms) setTimeout(() => el.classList.remove(cls), ms); };

document.addEventListener("mho:spin", () => {
  if (!on) return;
  $("cabinet").classList.add("heat");
});

document.addEventListener("mho:reveal", () => {
  $("cabinet").classList.remove("heat");
  if (!on) return;
  restart(flash, "go");
  claws.forEach(c => restart(c, "go"));
  restart($("cabinet"), "shake", 650);
  const r = $("reelsWindow").getBoundingClientRect();
  const ring = mk("fx-ring"); ring.style.left = (r.left + r.width / 2) + "px"; ring.style.top = (r.top + r.height / 2) + "px";
  setTimeout(() => ring.remove(), 900);
  if (navigator.vibrate) { try { navigator.vibrate([40, 30, 80]); } catch (e) {} }
});

const btn = $("fxBtn");
if (btn) btn.addEventListener("click", () => {
  on = !on; try { localStorage.setItem(KEY, JSON.stringify(on)); } catch (e) {}
  apply();
  const t = $("toast"); if (t) { t.textContent = on ? "Efectos épicos activados" : "Efectos desactivados"; t.hidden = false; clearTimeout(t._t2); t._t2 = setTimeout(() => { t.hidden = true; }, 1600); }
});
})();