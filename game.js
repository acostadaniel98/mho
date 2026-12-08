(() => {
"use strict";

const C = window.CONFIG;
const $ = (id) => document.getElementById(id);
const root = document.documentElement;

const R = Math.max(1, C.rows | 0);
const MID = Math.floor(R / 2);                       
const SLOTS = (C.slots || []).map((s, i) => ({
  id: s.id || "slot" + i,
  label: s.label || s.id || "SLOT " + (i + 1),
  optional: !!s.optional,
  enabledByDefault: s.optional ? s.enabled !== false : true,
  symbols: (s.symbols || []).filter(x => x && x.name && x.img),
}));
SLOTS.forEach(s => { s.by = Object.fromEntries(s.symbols.map(x => [x.name, x])); });
const slotById = Object.fromEntries(SLOTS.map(s => [s.id, s]));

const _buf = new Uint32Array(1);
const rnd = () => { crypto.getRandomValues(_buf); return _buf[0] / 4294967296; };

const store = {
  get(k, d) { try { const v = localStorage.getItem("outlanders_" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("outlanders_" + k, JSON.stringify(v)); } catch (e) {} },
};

const savedEnabled = store.get("enabled", {});
const enabled = Object.fromEntries(SLOTS.map(s => [s.id, s.optional ? (savedEnabled[s.id] ?? s.enabledByDefault) : true]));
const excluded = new Set(store.get("excluded", []));          
let history = store.get("history", []);
let muted = store.get("muted", false);
let turbo = store.get("turbo", false);
const locked = {};                                          
const cur = {};                                              
const reelMap = {};                                            
const srcOf = {};
let spinning = false, scale = 1, lastBuild = null;

const key = (slot, name) => slot.id + "::" + name;
const active = () => SLOTS.filter(s => enabled[s.id] && s.symbols.length);
const pool = (slot) => slot.symbols.filter(x => !excluded.has(key(slot, x.name)));

function pickFrom(list, avoid) {
  let l = list;
  if (avoid && l.length > 1) l = l.filter(x => x.name !== avoid);
  const total = l.reduce((a, x) => a + (x.weight > 0 ? x.weight : 1), 0);
  let r = rnd() * total;
  for (const x of l) { r -= (x.weight > 0 ? x.weight : 1); if (r < 0) return x; }
  return l[l.length - 1];
}
const randomRows = (slot) => {
  const p = pool(slot).length ? pool(slot) : slot.symbols;
  return Array.from({ length: R }, () => pickFrom(p).name);
};

function fallbackSrc(name) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#5a3a18"; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
  g.strokeStyle = "#e6b44c"; g.lineWidth = 5; g.stroke();
  g.fillStyle = "#f1dfb4"; g.font = "bold 58px serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(name.trim().slice(0, 2).toUpperCase(), 64, 70);
  return c.toDataURL();
}
const preload = () => Promise.all(SLOTS.flatMap(s => s.symbols).map(x => new Promise(res => {
  if (srcOf[x.img]) return res();
  const im = new Image();
  im.onload = () => { srcOf[x.img] = x.img; res(); };
  im.onerror = () => { console.warn("No se pudo cargar la imagen:", x.img); srcOf[x.img] = fallbackSrc(x.name); res(); };
  im.src = x.img;
})));

function makeCell(slot, name) {
  const sym = slot.by[name];
  const d = document.createElement("div"); d.className = "cell"; d.title = name;
  const im = document.createElement("img"); im.src = srcOf[sym.img]; im.alt = name; im.draggable = false;
  d.appendChild(im); return d;
}

const setY = (strip, cells) => { strip.style.transform = `translateY(calc(var(--cell) * ${-cells}))`; };
function renderReel(slot) {
  const { strip } = reelMap[slot.id];
  strip.replaceChildren(makeCell(slot, pickFrom(slot.symbols).name), ...cur[slot.id].map(n => makeCell(slot, n)));
  setY(strip, 0);
}
function buildReels() {
  root.style.setProperty("--rows", R); root.style.setProperty("--mid", MID);
  const box = $("reels"); box.innerHTML = "";
  Object.keys(reelMap).forEach(k => delete reelMap[k]);
  active().forEach(slot => {
    if (!cur[slot.id]) cur[slot.id] = randomRows(slot);
    const col = document.createElement("div"); col.className = "slot" + (locked[slot.id] ? " locked" : "");
    const head = document.createElement("div"); head.className = "slot-head";
    head.innerHTML = `<span class="slot-label">${slot.label}</span>`;
    const lock = document.createElement("button"); lock.className = "lock"; lock.textContent = "🔒";
    lock.title = "Bloquear: este slot conserva su resultado al girar";
    lock.addEventListener("click", () => { if (spinning) return; locked[slot.id] = !locked[slot.id]; col.classList.toggle("locked", locked[slot.id]); sfx("click"); });
    head.appendChild(lock);
    const reel = document.createElement("div"); reel.className = "reel";
    const strip = document.createElement("div"); strip.className = "strip";
    const ptr = document.createElement("div"); ptr.className = "pointer";
    reel.append(strip, ptr); col.append(head, reel); box.appendChild(col);
    reelMap[slot.id] = { slot, reel, strip }; renderReel(slot);
  });
  layout();
}
function layout() {
  const n = Math.max(1, active().length), gap = n > 5 ? 5 : 8;
  const vw = window.innerWidth, vh = window.innerHeight;
  const wide = window.matchMedia("(orientation: landscape) and (max-height: 520px)").matches;
  const cs = getComputedStyle(document.body);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  let cell;
  if (wide) {
    const gapL = 6;
    const availW = vw - padX - 20 - 12 - 250 - 16 - 2 * gapL - 6;
    const availH = vh - padY - 20 - 16 - 2 * gapL - 24 - 8;
    cell = Math.min(Math.floor((availW - gapL * (n - 1)) / n), Math.floor(availH / R), 130);
    cell = Math.max(36, cell);
    root.style.setProperty("--cell", cell + "px"); root.style.setProperty("--gap", gapL + "px");
    return;
  }
  const availW = Math.min(vw, 1240) - padX - 36 - 28 - 2 * gap - 10;
  cell = Math.floor((availW - gap * (n - 1)) / n);
  const availH = Math.max(vh - padY - 460, 200);
  cell = Math.min(cell, Math.floor(availH / R), 150);
  cell = Math.max(48, cell);
  root.style.setProperty("--cell", cell + "px"); root.style.setProperty("--gap", gap + "px");
}

let AC = null, BUS = null;
function ac() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === "suspended") AC.resume(); } catch (e) {} return AC; }

function bus() {
  const a = ac(); if (!a) return null;
  if (!BUS) {
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .2;
    comp.connect(a.destination);
    const dry = a.createGain(); dry.gain.value = .9; dry.connect(comp);
    const len = Math.floor(a.sampleRate * 1.9), ib = a.createBuffer(2, len, a.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ib.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.7); }
    const conv = a.createConvolver(); conv.buffer = ib;
    const send = a.createGain(); send.gain.value = .3; send.connect(conv); conv.connect(comp);
    BUS = { dry, send };
  }
  return BUS;
}
const route = (node, wet = true) => { const b = bus(); node.connect(b.dry); if (wet) node.connect(b.send); };

function tone(f, d, type = "sine", v = .12, delay = 0, f2, wet = true) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g); route(g, wet); o.start(t); o.stop(t + d + .03);
}
function noise(d, v, f0, f1, delay = 0, q = 1, wet = true) {
  const a = ac(); if (!a) return;
  const len = Math.floor(a.sampleRate * d), b = a.createBuffer(1, len, a.sampleRate), data = b.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime + delay;
  s.buffer = b; fl.type = "bandpass"; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + d);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + Math.min(.03, d / 4)); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(fl); fl.connect(g); route(g, wet); s.start(t);
}
// rugido: dos sierras desafinadas + distorsión + formante de garganta
function growl(f0, f1, d, v, delay = 0) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + delay, g = a.createGain(), ws = a.createWaveShaper(), lp = a.createBiquadFilter();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 7); }
  ws.curve = curve; lp.type = "lowpass"; lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(350, t + d);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .05); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  [0, 7].forEach(det => {
    const o = a.createOscillator(); o.type = "sawtooth"; o.detune.value = det;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 38; lg.gain.value = f0 * .05;
    lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + d + .05);
    o.connect(ws); o.start(t); o.stop(t + d + .05);
  });
  ws.connect(lp); lp.connect(g); route(g);
}
// chisporroteo de fuego
function crackle(d, v, delay = 0) {
  for (let i = 0; i < Math.floor(d * 22); i++) {
    const at = delay + Math.random() * d;
    noise(.02 + Math.random() * .03, v * (.4 + Math.random() * .6), 2500 + Math.random() * 4000, 900, at, 2, false);
  }
}
const SYNTH = {
  spin() {
    noise(.9, .1, 220, 3600, 0, .8);
    tone(80, .9, "sawtooth", .04, 0, 260);
    for (let i = 0; i < 14; i++) noise(.025, .035, 3200, 1800, .1 + i * .06, 3, false); 
  },
  stop() {
    tone(170, .2, "sine", .3, 0, 42);                   
    tone(1900, .06, "square", .035, 0, 800, false);      
    noise(.08, .08, 2600, 600, 0, 1, false);
  },
  click() { tone(720, .05, "square", .045, 0, 480, false); },
  reveal() {
    tone(62, 1.3, "sine", .42, 0, 22);                    
    tone(110, .5, "triangle", .2, 0, 40);
    growl(150, 46, 1.0, .1, .02);                        
    [0, .07, .14].forEach(d => noise(.3, .11, 9500, 700, d, 1.2));   
    tone(3300, .5, "sine", .05, .04, 2300);               
    crackle(1.3, .05, .15);                              
    [146.8, 220, 293.7, 349.2, 440].forEach((f, k) => tone(f, 1.3, k % 2 ? "triangle" : "sawtooth", .045, .18 + k * .06, f * .995));
    noise(1.6, .05, 600, 120, .1, .6);                   
  },
};
function sfx(kind) {
  if (muted) return;
  const path = C.sounds && C.sounds[kind];
  if (path) { try { new Audio(path).play().catch(() => {}); return; } catch (e) {} }
  try { SYNTH[kind] && SYNTH[kind](); } catch (e) {}
}

const embers = (() => {
  const cv = document.createElement("canvas"), g = cv.getContext("2d"), P = [], F = [];
  document.querySelector(".ember-bg").appendChild(cv);
  const size = () => { cv.width = innerWidth; cv.height = innerHeight; };
  size(); addEventListener("resize", size);

 
  const sprite = (stops) => {
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d");
    const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(([o, col]) => r.addColorStop(o, col)); x.fillStyle = r; x.fillRect(0, 0, 64, 64); return c;
  };
  const SPR = [
    sprite([[0, "rgba(255,248,205,1)"], [.22, "rgba(255,205,80,.9)"], [.55, "rgba(255,120,25,.4)"], [1, "rgba(255,70,10,0)"]]),   
    sprite([[0, "rgba(255,175,55,.95)"], [.4, "rgba(255,95,18,.55)"], [1, "rgba(210,35,10,0)"]]),                                 
    sprite([[0, "rgba(235,65,22,.6)"], [.5, "rgba(150,22,12,.28)"], [1, "rgba(80,0,0,0)"]]),                                    
  ];
  const scaleK = () => Math.max(.7, Math.min(1.6, innerHeight / 560));

  function flame(x, big) {
    const h = cv.height, k = scaleK(), max = 60 + Math.random() * 70;
    F.push({
      x: x ?? Math.random() * cv.width, y: h + 14 - Math.random() * 14,
      s: (big ? 34 : 16) * k * (.6 + Math.random() * .9),
      vy: -(h * ((big ? .26 : .13) + Math.random() * .2)) / max,
      sw: Math.random() * 6.28, sa: .2 + Math.random() * .5,
      life: 0, max,
    });
  }
  const spawn = (x, y, burst) => P.push({
    x, y, vx: (Math.random() - .5) * (burst ? 7 : .6), vy: burst ? -Math.random() * 8 - 2 : -Math.random() * .9 - .25,
    life: 0, max: (burst ? 60 : 260) + Math.random() * 100, r: Math.random() * (burst ? 3.5 : 2.2) + .8, burst, hot: Math.random() < .45,
  });

  (function loop() {
    g.clearRect(0, 0, cv.width, cv.height);
    const cap = Math.min(150, Math.floor(cv.width / 5));
    for (let n = 0; n < 3 && F.length < cap; n++) flame();
    if (P.length < 40 && Math.random() < .3) spawn(Math.random() * cv.width, cv.height + 6, false);

  
    g.globalCompositeOperation = "lighter";
    for (let i = F.length - 1; i >= 0; i--) {
      const f = F[i]; f.life++;
      const age = f.life / f.max;
      if (age >= 1) { F.splice(i, 1); continue; }
      f.y += f.vy; f.x += Math.sin(f.life * .09 + f.sw) * f.sa;
      const sz = f.s * (1 - age * .6);
      const fl = .78 + .22 * Math.sin(f.life * .55 + f.sw * 3);
      g.globalAlpha = Math.pow(1 - age, 1.3) * .75 * fl;
      g.drawImage(SPR[age < .28 ? 0 : age < .62 ? 1 : 2], f.x - sz * .45, f.y - sz, sz * .9, sz * 2);
    }
    g.globalAlpha = 1;

    g.globalCompositeOperation = "source-over";
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.life++; p.x += p.vx + Math.sin(p.life / 25) * .3; p.y += p.vy;
      if (p.burst) { p.vy += .22; p.vx *= .985; }
      const a = 1 - p.life / p.max;
      if (a <= 0) { P.splice(i, 1); continue; }
      g.beginPath(); g.fillStyle = `rgba(255,${p.burst ? (p.hot ? 42 : 200) : 130},${p.burst ? (p.hot ? 109 : 60) : 30},${a * (p.burst ? 1 : .6)})`;
      g.shadowColor = p.hot && p.burst ? "#ff2a6d" : "#ff7a1a"; g.shadowBlur = 8; g.arc(p.x, p.y, p.r, 0, 6.3); g.fill();
    }
    g.shadowBlur = 0;
    requestAnimationFrame(loop);
  })();
  return {
    burst(n = 60) {
      const b = $("reelsWindow").getBoundingClientRect();
      for (let i = 0; i < n; i++) spawn(b.left + b.width * Math.random(), b.top + b.height * .6, true);
      for (let i = 0; i < Math.floor(n / 2); i++) flame(Math.random() * cv.width, true);   // oleada de fuego
    },
  };
})();

function animateReel(slot, dur, extra) {
  return new Promise(res => {
    const { strip, reel } = reelMap[slot.id];
    const D = R + extra, bounceMs = 190;
    let t = 0, last = performance.now();
    reel.classList.add("spinning");
    (function frame(now) {
      t += (now - last) * scale; last = now;
      if (t < dur) {
        const p = t / dur;
        setY(strip, D * Math.pow(1 - p, 3));
        if (p > .82) reel.classList.remove("spinning");
        requestAnimationFrame(frame);
      } else if (t < dur + bounceMs) {
        reel.classList.remove("spinning");
        setY(strip, -.12 * Math.sin(Math.PI * (t - dur) / bounceMs));
        requestAnimationFrame(frame);
      } else {
        reel.classList.remove("spinning"); renderReel(slot); sfx("stop"); res();
      }
    })(last);
  });
}

function say(text, ok) { const m = $("message"); m.className = "message" + (ok ? " ok" : ""); m.textContent = text; }
function toast(text) {
  const t = $("toast"); t.textContent = text; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 1800);
}
function clearReveal() {
  $("reels").classList.remove("revealed");
  document.querySelectorAll(".cell.hit").forEach(c => c.classList.remove("hit"));
  $("result").innerHTML = "";
}
function updateUI() {
  $("spin").classList.toggle("stopmode", spinning);
  $("spinLabel").textContent = spinning ? "PARAR" : "GIRAR";
  $("turbo").classList.toggle("on", turbo);
  $("mute").textContent = muted ? "🔇" : "🔊";
  document.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", !!enabled[c.dataset.id]));
}
function buildChips() {
  const box = $("chips"); box.innerHTML = "";
  SLOTS.filter(s => s.optional).forEach(s => {
    const b = document.createElement("button"); b.className = "chip"; b.dataset.id = s.id;
    b.innerHTML = `<span class="sw"></span>${s.label}`;
    b.title = "Activar / quitar este slot";
    b.addEventListener("click", () => {
      if (spinning) return;
      enabled[s.id] = !enabled[s.id]; store.set("enabled", enabled);
      clearReveal(); lastBuild = null; buildReels(); updateUI(); sfx("click");
      say(enabled[s.id] ? `${s.label} activado` : `${s.label} quitado`);
    });
    box.appendChild(b);
  });
}

async function spin() {
  if (spinning) { scale = 5; return; }              
  const act = active();
  if (!act.length) { say("No hay slots activos."); return; }
  const todo = act.filter(s => !locked[s.id]);
  if (!todo.length) { say("Todos los slots están bloqueados 🔒"); return; }
  const empty = todo.find(s => !pool(s).length);
  if (empty) { say(`No quedan opciones en ${empty.label}. Revisa FILTROS.`); return; }

  spinning = true; scale = 1; clearReveal(); say("La cacería decide…"); sfx("spin"); updateUI();
  document.dispatchEvent(new CustomEvent("mho:spin"));
  const tf = turbo ? C.turboFactor : 1;

  const jobs = todo.map((slot, k) => {
    const result = pickFrom(pool(slot), C.avoidRepeat ? cur[slot.id][MID] : null).name;
    const p = pool(slot), old = cur[slot.id];
    const rows = Array.from({ length: R }, (_, r) => r === MID ? result : pickFrom(p).name);
    cur[slot.id] = rows;
    const dur = (C.spinDuration + k * C.reelStagger) * tf;
    const extra = Math.max(3, Math.round(dur / 1000 * 15));
    const { strip } = reelMap[slot.id];
    const fillers = Array.from({ length: extra }, () => makeCell(slot, pickFrom(slot.symbols).name));
    strip.replaceChildren(makeCell(slot, pickFrom(slot.symbols).name), ...rows.map(n => makeCell(slot, n)), ...fillers, ...old.map(n => makeCell(slot, n)));
    setY(strip, R + extra);
    return animateReel(slot, dur, extra);
  });
  await Promise.all(jobs);
  spinning = false; scale = 1;
  reveal(act); updateUI();
}

function reveal(act) {
  $("reels").classList.add("revealed");
  act.forEach(s => reelMap[s.id].strip.children[1 + MID].classList.add("hit"));
  lastBuild = act.map(s => ({ slot: s.label, name: cur[s.id][MID], img: s.by[cur[s.id][MID]].img }));
  const box = $("result"); box.innerHTML = "";
  lastBuild.forEach((b, i) => {
    const d = document.createElement("div"); d.className = "res-card"; d.style.animationDelay = i * 90 + "ms";
    d.innerHTML = `<img src="${srcOf[b.img]}" alt=""><div><div class="res-label">${b.slot}</div><div class="res-name">${b.name}</div></div>`;
    box.appendChild(d);
  });
  say("¡Tu build está listo!", true);
  sfx("reveal"); embers.burst(document.body.classList.contains("no-fx") ? 40 : 120);
  document.dispatchEvent(new CustomEvent("mho:reveal", { detail: lastBuild }));
  const cab = $("cabinet"); cab.classList.remove("flash"); void cab.offsetWidth; cab.classList.add("flash");
  history.unshift({ t: Date.now(), build: lastBuild.map(b => ({ slot: b.slot, name: b.name })) });
  history = history.slice(0, 30); store.set("history", history);
}

const buildText = (b) => b.map(x => `${x.slot[0] + x.slot.slice(1).toLowerCase()}: ${x.name}`).join(" | ");
async function copyBuild() {
  if (!lastBuild) { toast("Primero realiza un sorteo"); return; }
  const txt = buildText(lastBuild);
  try { await navigator.clipboard.writeText(txt); }
  catch (e) {
    const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (_) {} ta.remove();
  }
  toast("Build copiado");
}

const openModal = (id) => { $(id).hidden = false; };
const closeModals = () => document.querySelectorAll(".modal").forEach(m => { m.hidden = true; });

function buildFilters() {
  const body = $("filterBody"); body.innerHTML = "";
  SLOTS.forEach(slot => {
    const sec = document.createElement("div"); sec.className = "f-sec";
    const head = document.createElement("div"); head.className = "f-head";
    const count = document.createElement("b");
    const btns = document.createElement("span");
    const all = document.createElement("button"); all.className = "toggle"; all.textContent = "TODAS";
    const none = document.createElement("button"); none.className = "toggle"; none.textContent = "NINGUNA";
    btns.append(all, none); head.append(count, btns);
    const grid = document.createElement("div"); grid.className = "f-grid";
    const refresh = () => { count.textContent = `${slot.label} (${pool(slot).length}/${slot.symbols.length})`; };
    slot.symbols.forEach(x => {
      const t = document.createElement("div"); t.className = "tile" + (excluded.has(key(slot, x.name)) ? " off" : "");
      t.innerHTML = `<img src="${srcOf[x.img]}" alt=""><span>${x.name}</span>`;
      t.addEventListener("click", () => {
        const k = key(slot, x.name);
        excluded.has(k) ? excluded.delete(k) : excluded.add(k);
        t.classList.toggle("off", excluded.has(k)); store.set("excluded", [...excluded]); refresh();
      });
      grid.appendChild(t);
    });
    const setAll = (on) => {
      slot.symbols.forEach(x => on ? excluded.delete(key(slot, x.name)) : excluded.add(key(slot, x.name)));
      store.set("excluded", [...excluded]); buildFilters();
    };
    all.addEventListener("click", () => setAll(true)); none.addEventListener("click", () => setAll(false));
    refresh(); sec.append(head, grid); body.appendChild(sec);
  });
}
function buildHistory() {
  const body = $("historyBody");
  if (!history.length) { body.innerHTML = `<div class="empty">Aún no hay builds. Realiza el primero!</div>`; return; }
  body.innerHTML = history.map(h => {
    const d = new Date(h.t);
    return `<div class="h-row"><small>${d.toLocaleDateString("es")} ${d.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</small>` +
      h.build.map(x => `${x.slot[0] + x.slot.slice(1).toLowerCase()}: <b>${x.name}</b>`).join(" &nbsp;·&nbsp; ") + `</div>`;
  }).join("");
}

function bind() {
  $("spin").addEventListener("click", () => { ac(); spin(); });
  $("turbo").addEventListener("click", () => { turbo = !turbo; store.set("turbo", turbo); updateUI(); });
  $("mute").addEventListener("click", () => { muted = !muted; store.set("muted", muted); updateUI(); });
  $("filters").addEventListener("click", () => { buildFilters(); openModal("modalFilters"); });
  $("history").addEventListener("click", () => { buildHistory(); openModal("modalHistory"); });
  $("copy").addEventListener("click", copyBuild);
  const cab = $("cabinet"), menuBtn = $("menuBtn");
  const setMenu = (on) => { cab.classList.toggle("menu-open", on); menuBtn.setAttribute("aria-expanded", on); };
  menuBtn.addEventListener("click", (e) => { e.stopPropagation(); setMenu(!cab.classList.contains("menu-open")); });
  document.addEventListener("click", (e) => {
    if (!cab.classList.contains("menu-open")) return;
    if (e.target.closest(".left") && !e.target.closest("#filters,#history,#copy,#fs")) return;
    setMenu(false);
  });
  const fsEl = document.documentElement, fsBtn = $("fs");
  const canFs = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen) && !/iPhone|iPod/.test(navigator.userAgent);
  if (canFs) {
    fsBtn.hidden = false;
    fsBtn.addEventListener("click", () => {
      const inFs = document.fullscreenElement || document.webkitFullscreenElement;
      try { inFs ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl); } catch (_) {}
    });
  }
  $("clearHistory").addEventListener("click", () => { history = []; store.set("history", history); buildHistory(); });
  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModals));
  document.querySelectorAll(".modal").forEach(m => m.addEventListener("click", (e) => { if (e.target === m) closeModals(); }));
  addEventListener("keydown", (e) => {
    if (e.code === "Escape") { closeModals(); $("cabinet").classList.remove("menu-open"); }
    const modalOpen = [...document.querySelectorAll(".modal")].some(m => !m.hidden);
    if (e.code === "Space" && !modalOpen) { e.preventDefault(); if (!e.repeat) { ac(); spin(); } }
  });
  addEventListener("resize", layout);
  addEventListener("orientationchange", () => { setTimeout(layout, 120); setTimeout(layout, 450); });
  if (window.visualViewport) window.visualViewport.addEventListener("resize", layout);
}

(async function init() {
  document.title = C.titulo || "Outlanders";
  $("subtitle").textContent = C.subtitulo || "";
  if (!SLOTS.some(s => s.symbols.length)) { say("Configura al menos un slot con símbolos en config.js"); return; }
  await preload();
  buildChips(); buildReels(); bind(); updateUI();
  window.Ruleta = { get build() { return lastBuild; }, spin, slots: SLOTS };
})();
})();