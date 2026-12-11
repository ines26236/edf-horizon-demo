// Petits composants partagés par les pages : barre du temps, légende, menus.
window.HTB = window.HTB || {};
(function (HTB) {
  const { time, esc } = HTB;

  // Icônes au trait (24 × 24), une seule famille pour toute l'interface.
  const ICONS = {
    "chevron-left": "M15 18l-6-6 6-6",
    "chevron-right": "M9 18l6-6-6-6",
    "chevrons-left": "M11 17l-5-5 5-5M18 17l-5-5 5-5",
    "chevrons-right": "M13 17l5-5-5-5M6 17l5-5-5-5",
    "chevron-down": "M6 9l6 6 6-6",
    "chevron-up": "M18 15l-6-6-6 6",
    play: "M7 4.5v15l12-7.5z",
    pause: "M8 5v14M16 5v14",
    swap: "M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    target: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v4M12 18v4M2 12h4M18 12h4",
    panel: "M4 5h16v14H4zM9 5v14",
    cloud: "M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.25 4.25 0 0 1-.5 8.5H7z",
    layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
    download: "M12 4v11M7 10l5 5 5-5M5 20h14",
    upload: "M12 20V9M7 14l5-5 5 5M5 4h14",
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
    moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
    isolated: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8",
    warning: "M12 3.5L2.5 20h19L12 3.5zM12 10v4.5M12 17.5v.01",
    check: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l2.7 2.7L16 10",
    zap: "M13 2.5L4.5 13.5H12l-1 8 8.5-11H12l1-8z",
    wind: "M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8",
    thermo: "M12 3a2 2 0 0 0-2 2v9.3a4 4 0 1 0 4 0V5a2 2 0 0 0-2-2zM12 10v7",
    x: "M6 6l12 12M18 6L6 18",
    arrow: "M5 12h14M13 6l6 6-6 6",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8v.01",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
    station: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
    line: "M4 18L20 6M4 18a1.5 1.5 0 1 0 0 .01M20 6a1.5 1.5 0 1 0 0 .01",
    database: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
    plug: "M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0V7zM12 17v5",
    calendar: "M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  };
  const FILLED = new Set(["play", "zap"]);
  HTB.icon = (name, size = 16, cls = "") =>
    `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ${FILLED.has(name) ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'}><path d="${ICONS[name] || ""}"/></svg>`;
  const ic = HTB.icon;


  /**
   * Barre du temps : régime (historique 2025 / prévisionnel 2027), navigation heure et jour, saisie,
   * lecture animée. `onChange(t)` reçoit chaque nouvel instant. Raccourcis si `keys` : ← → (heure),
   * Maj + ← → (jour), espace (lecture).
   */
  HTB.timeBar = function (el, { t, onChange, compact = false, keys = false, speedHours = 1 }) {
    const periods = HTB.api.periods();
    const periodOf = (x) => (x < "2026" ? "historical" : "forecast");
    let cur = t, timer = null;
    const clamp = (x) => { const [a, b] = periods[periodOf(x)]; return time.clamp(time.floorHour(x), a, b); };
    el.classList.add("rs-temps");
    if (compact) el.classList.add("compact");
    el.innerHTML = `<div class="rs-nav">
        <button data-h="-24" title="Jour précédent (Maj + ←)" aria-label="Jour précédent">«</button>
        <button data-h="-1" title="Heure précédente (←)" aria-label="Heure précédente">‹</button>
        <input type="datetime-local" step="3600" aria-label="Date et heure">
        <button data-h="1" title="Heure suivante (→)" aria-label="Heure suivante">›</button>
        <button data-h="24" title="Jour suivant (Maj + →)" aria-label="Jour suivant">»</button>
      </div>
      ${compact ? "" : `<button class="rs-lire" title="Lecture animée (espace)" aria-pressed="false">▶</button>
      <button class="rs-maintenant" title="Changer de période"></button>
      <span class="rs-libelle-t"></span>`}`;
    const input = el.querySelector("input");
    const render = () => {
      const p = periodOf(cur);
      // Le régime (historique ou prévisionnel) n'a plus sa pastille : il se lit à l'année et dans l'infobulle.
      input.title = p === "historical" ? "État lu dans l'historique 2025" : "État issu du programme prévisionnel 2027";
      input.value = time.toInput(cur);
      input.min = time.toInput(periods[p][0]);
      input.max = time.toInput(periods[p][1]);
      const m = el.querySelector(".rs-maintenant");
      if (m) m.textContent = p === "historical" ? "Prévisionnel 2027 →" : "← Historique 2025";
      const lab = el.querySelector(".rs-libelle-t");
      if (lab) { lab.textContent = time.label(cur); lab.title = time.label(cur); }
    };
    const set = (x, notify = true) => { cur = clamp(x); render(); if (notify) onChange(cur); };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.h) set(time.addHours(cur, +b.dataset.h));
      if (b.classList.contains("rs-maintenant")) set(periodOf(cur) === "historical" ? "2027-03-02T10:00:00" : "2025-03-11T10:00:00");
      if (b.classList.contains("rs-lire")) play();
    });
    input.addEventListener("change", () => input.value && set(time.fromInput(input.value)));
    function play() {
      if (timer) { clearInterval(timer); timer = null; }
      else timer = setInterval(() => {
        const next = time.addHours(cur, speedHours);
        if (next > periods[periodOf(cur)][1]) return play();
        set(next);
      }, 700);
      const b = el.querySelector(".rs-lire");
      if (b) { b.textContent = timer ? "❚❚" : "▶"; b.classList.toggle("on", !!timer); b.setAttribute("aria-pressed", String(!!timer)); }
    }
    const onKey = (e) => {
      if (!keys || !el.isConnected || e.target.closest?.("input, textarea, select")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); set(time.addHours(cur, e.shiftKey ? 24 : 1)); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); set(time.addHours(cur, e.shiftKey ? -24 : -1)); }
      else if (e.key === " ") { e.preventDefault(); play(); }
    };
    document.addEventListener("keydown", onKey);
    render();
    return {
      set: (x) => set(x, false),
      get: () => cur,
      destroy: () => { if (timer) clearInterval(timer); document.removeEventListener("keydown", onKey); },
    };
  };

  /**
   * Curseur temporel : glisser parcourt la période heure par heure (souris ou clavier), au-dessus des
   * repères des coupures. Molette : zoom (année, mois, semaine, jour) ; Maj + molette : déplacement.
   * keys : une poignée par instant piloté (["t"] par défaut ; ["a", "b"] pour comparer deux états,
   * deux poignées sur la même piste). onPick(t, key) est appelé au relâchement.
   */
  HTB.timeSlider = function (el, { onPick, keys = ["t"], lineLabel = (x) => x, stationName = (x) => x }) {
    const periods = HTB.api.periods();
    const H = 3600000, DAY = 24, MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
    const NIVEAUX = [["Année", Infinity], ["Mois", 31 * DAY], ["Semaine", 7 * DAY], ["Jour", DAY]];
    const double = keys.length > 1, cache = {}, cur = {};
    let period = null, last = keys[keys.length - 1], start = 0, span = 1, vStart = 0, vSpan = 1, events = [];
    el.classList.add("rs-curseur");
    el.classList.toggle("double", double);
    const cfg = HTB.CONFIG || HTB.DEMO_CONFIG; // couleurs de config.yaml : ligne consignée, poste isolé
    el.style.setProperty("--coupure", cfg.line_states.out_of_service.color);
    el.style.setProperty("--isole", cfg.n1.isolated_station.color);
    const nomCle = (k) => (double ? ` ${k.toUpperCase()}` : "");
    el.innerHTML = `<div class="rs-curseur-zoom" role="group" aria-label="Échelle du curseur">${NIVEAUX.map(([n], i) => `<button type="button" data-z="${i}">${n}</button>`).join("")}</div>
      <div class="rs-curseur-piste" title="Molette : zoom · Maj + molette : défiler · clic sur un repère : aller à la coupure">
        <div class="rs-reperes" role="list" aria-label="Coupures de la période"></div>
        <div class="rs-glissieres">${keys.map((k) => `<input type="range" min="0" step="1" data-k="${k}" aria-label="Instant${nomCle(k)} (molette : zoom)">`).join("")}
          ${double ? keys.map((k) => `<span class="rs-poignee ${k}" data-k="${k}" aria-hidden="true">${k.toUpperCase()}</span>`).join("") : ""}</div>
        <div class="rs-curseur-mois" aria-hidden="true"></div>
      </div>
      <div class="rs-curseur-info">${keys.map((k) => `<output data-k="${k}"></output>`).join("")}${double ? "" : `<span class="rs-curseur-legende"><span><i class="c"></i>coupure</span><span><i class="g"></i>postes isolés</span></span>`}</div>`;
    const ranges = Object.fromEntries(keys.map((k) => [k, el.querySelector(`input[data-k="${k}"]`)]));
    const outs = Object.fromEntries(keys.map((k) => [k, el.querySelector(`output[data-k="${k}"]`)]));
    const reperes = el.querySelector(".rs-reperes"), glissieres = el.querySelector(".rs-glissieres");
    const hourOf = (t) => Math.round((time.toMs(t) - start) / H);
    const at = (h) => time.fromMs(start + h * H);
    const pct = (h) => ((h - vStart) / vSpan) * 100;
    const show = (k, t) => { outs[k].textContent = `${double ? k.toUpperCase() + " · " : ""}${time.label(t)}`; ranges[k].setAttribute("aria-valuetext", time.label(t)); };
    const visible = (t) => t && (t < "2026" ? "historical" : "forecast") === period && hourOf(t) >= vStart && hourOf(t) <= vStart + vSpan;

    /** Fenêtre visible : au moins un jour, au plus la période, toujours dans la période. */
    function view(s, w) {
      vSpan = Math.max(DAY, Math.min(span, Math.round(w)));
      vStart = Math.max(0, Math.min(span - vSpan, Math.round(s)));
      draw();
    }
    /** Graduations : le pas le plus fin qui laisse au plus ~14 étiquettes. */
    function graduations() {
      const pas = [1, 3, 6, 12, DAY, 2 * DAY, 7 * DAY].find((p) => vSpan / p <= 14);
      const marks = [];
      if (!pas) { // pas mensuel
        for (let m = 0; m < 12; m++) {
          const h = hourOf(`${at(0).slice(0, 4)}-${String(m + 1).padStart(2, "0")}-01T00:00:00`);
          if (h >= vStart && h <= vStart + vSpan) marks.push([h, MOIS[m]]);
        }
        return marks;
      }
      const first = Math.ceil((vStart + (time.toMs(at(0)) / H) % pas) / pas) * pas - (time.toMs(at(0)) / H) % pas;
      for (let h = first; h <= vStart + vSpan; h += pas) {
        const d = new Date(start + h * H);
        const jour = `${pas >= 7 * DAY ? "" : JOURS[d.getUTCDay()] + " "}${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`;
        marks.push([h, pas >= DAY || d.getUTCHours() === 0 ? jour : `${String(d.getUTCHours()).padStart(2, "0")}h`]);
      }
      return marks;
    }
    /** Place une poignée (et son étiquette A / B) ; masquée si son instant est hors de la fenêtre. */
    function placeThumb(k, h) {
      const r = ranges[k], on = visible(cur[k]);
      r.max = String(vSpan);
      r.value = String(h ?? Math.max(0, Math.min(vSpan, hourOf(cur[k]) - vStart)));
      r.classList.toggle("hors", double && !on);
      const tag = glissieres.querySelector(`.rs-poignee[data-k="${k}"]`);
      if (tag) { tag.hidden = !on; tag.style.left = `calc(${(+r.value / vSpan) * 100}% + ${7 - (+r.value / vSpan) * 14}px)`; }
    }
    function draw() {
      keys.forEach((k) => cur[k] && placeThumb(k));
      el.querySelector(".rs-curseur-mois").innerHTML = graduations().map(([h, l]) => `<span style="left:${pct(h)}%">${esc(l)}</span>`).join("");
      const niveau = NIVEAUX.reduce((best, [, w], i) => (Math.abs(Math.log(Math.min(w, span) / vSpan)) < Math.abs(Math.log(Math.min(NIVEAUX[best][1], span) / vSpan)) ? i : best), 0);
      el.querySelectorAll("[data-z]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.z === niveau)));
      const [, b] = periods[period];
      reperes.innerHTML = events.map((e) => {
        const end = e.end || b, h0 = hourOf(e.start), h1 = hourOf(end) + 1;
        if (h1 < vStart || h0 > vStart + vSpan) return "";
        const left = Math.max(0, pct(h0)), width = Math.max(0.25, Math.min(100, pct(h1)) - left);
        const iso = e.isolated_stations || [];
        const titre = `${lineLabel(e.line_id)} : coupée du ${time.label(e.start)} au ${time.label(end)}${iso.length ? ` · postes isolés : ${iso.map(stationName).join(", ")}` : ""}`;
        return `<button type="button" role="listitem" class="rs-repere${iso.length ? " grave" : ""}" style="left:${left}%;width:${width}%" data-t="${esc(e.start)}" title="${esc(titre)}" aria-label="${esc(titre)}"></button>`;
      }).join("");
    }
    async function load(p) {
      period = p; events = [];
      const [a, b] = periods[p];
      start = time.toMs(a); span = Math.round((time.toMs(b) - start) / H);
      view(0, span);
      const list = await (cache[p] ||= HTB.api.events(p).catch(() => []));
      if (period === p) { events = list; draw(); }
    }
    /** Poignée la plus proche d'une heure de la fenêtre (deux poignées : la plus proche est déplacée). */
    const nearest = (h) => keys.reduce((best, k) => (Math.abs(+ranges[k].value - h) < Math.abs(+ranges[best].value - h) && !ranges[k].classList.contains("hors") ? k : best), keys.find((k) => !ranges[k].classList.contains("hors")) || last);
    const pick = (k, t) => { cur[k] = t; last = k; show(k, t); draw(); onPick(t, k); };
    reperes.addEventListener("click", (e) => {
      const b = e.target.closest("[data-t]"); if (!b) return;
      pick(double ? nearest(hourOf(b.dataset.t) - vStart) : keys[0], b.dataset.t);
    });
    keys.forEach((k) => {
      const r = ranges[k];
      r.addEventListener("input", () => { show(k, at(vStart + +r.value)); placeThumb(k, +r.value); });
      r.addEventListener("change", () => pick(k, at(vStart + +r.value)));
      r.addEventListener("focus", () => { last = k; });
    });
    // Deux poignées : un clic sur la piste (hors poignée) y amène la poignée la plus proche.
    if (double) glissieres.addEventListener("mousedown", (e) => {
      if (e.target.tagName === "INPUT" && e.target !== e.currentTarget) return;
      const R = glissieres.getBoundingClientRect(), h = Math.round(Math.max(0, Math.min(1, (e.clientX - R.left) / R.width)) * vSpan);
      pick(nearest(h), at(vStart + h));
    });
    el.querySelector(".rs-curseur-zoom").addEventListener("click", (e) => {
      const b = e.target.closest("[data-z]"); if (!b) return;
      const w = NIVEAUX[+b.dataset.z][1];
      const on = keys.filter((k) => cur[k] && (cur[k] < "2026" ? "historical" : "forecast") === period).map((k) => hourOf(cur[k]));
      // Les deux instants s'ils tiennent dans la fenêtre, sinon la dernière poignée bougée.
      const c = !on.length ? vStart + vSpan / 2 : Math.max(...on) - Math.min(...on) <= Math.min(w, span) * 0.9 ? (Math.min(...on) + Math.max(...on)) / 2
        : cur[last] && (cur[last] < "2026" ? "historical" : "forecast") === period ? hourOf(cur[last]) : on[0];
      view(c - Math.min(w, span) / 2, w);
    });
    // Molette : zoom autour du pointeur ; Maj + molette ou défilement horizontal : déplacement.
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const R = glissieres.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - R.left) / R.width));
      const pan = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (pan) return view(vStart + Math.sign(e.deltaX || e.deltaY) * vSpan * 0.15, vSpan);
      const w = vSpan * (e.deltaY < 0 ? 1 / 1.5 : 1.5);
      const w2 = Math.max(DAY, Math.min(span, w));
      view(vStart + f * vSpan - f * w2, w2);
    }, { passive: false });
    return {
      /** Fixe l'instant d'une poignée et le garde visible (change de période au besoin). */
      set(t, k = keys[0]) {
        cur[k] = t;
        const p = t < "2026" ? "historical" : "forecast";
        if (p !== period) load(p);
        const h = hourOf(t);
        if (h < vStart || h > vStart + vSpan) view(h - vSpan / 2, vSpan); // garde l'instant visible
        else draw();
        show(k, t);
      },
      get: (k = keys[0]) => cur[k],
    };
  };

  /**
   * Curseur de période (tableau de bord) : même piste que le curseur temporel (repères des coupures,
   * molette : zoom, Maj + molette : déplacement), avec deux poignées, début et fin (heures incluses),
   * et la bande entre les deux. `onRange(début, fin)` est appelé au relâchement ; un clic sur un repère
   * appelle `onPick(t)`. `setRange(période, début, fin)` place les poignées (sans bornes : toute la période).
   */
  HTB.periodSlider = function (el, { onPick = () => {}, onRange = () => {}, lineLabel = (x) => x, stationName = (x) => x }) {
    const plage = true;
    const periods = HTB.api.periods();
    const H = 3600000, DAY = 24, MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
    const NIVEAUX = [["Année", Infinity], ["Mois", 31 * DAY], ["Semaine", 7 * DAY], ["Jour", DAY]];
    const cache = {};
    let period = null, cur = null, start = 0, span = 1, vStart = 0, vSpan = 1, events = [];
    let lo = null, hi = null; // bornes de la période choisie (mode range)
    el.classList.add("rs-curseur");
    el.classList.add("rs-curseur-plage");
    const cfg = HTB.CONFIG || HTB.DEMO_CONFIG; // couleurs de config.yaml : ligne consignée, poste isolé
    el.style.setProperty("--coupure", cfg.line_states.out_of_service.color);
    el.style.setProperty("--isole", cfg.n1.isolated_station.color);
    el.innerHTML = `<div class="rs-curseur-zoom" role="group" aria-label="Échelle du curseur">${NIVEAUX.map(([n], i) => `<button type="button" data-z="${i}">${n}</button>`).join("")}</div>
      <div class="rs-curseur-piste" title="Molette : zoom · Maj + molette : défiler · clic sur un repère : aller à la coupure">
        <div class="rs-reperes" role="list" aria-label="Coupures de la période"></div>
        ${plage
          ? `<div class="rs-glissieres"><div class="rs-bande"></div><input type="range" min="0" step="1" data-b="lo" aria-label="Début de la période (molette : zoom)"><input type="range" min="0" step="1" data-b="hi" aria-label="Fin de la période, heure incluse (molette : zoom)"></div>`
          : `<input type="range" min="0" step="1" aria-label="Curseur de date et heure (molette : zoom)">`}
        <div class="rs-curseur-mois" aria-hidden="true"></div>
      </div>
      <div class="rs-curseur-info"><output></output><span class="rs-curseur-legende"><span><i class="c"></i>coupure</span><span><i class="g"></i>postes isolés</span></span></div>`;
    const range = el.querySelector("input"), [inLo, inHi] = el.querySelectorAll(".rs-glissieres input"), reperes = el.querySelector(".rs-reperes"), out = el.querySelector("output");
    const hourOf = (t) => Math.round((time.toMs(t) - start) / H);
    const at = (h) => time.fromMs(start + h * H);
    const pct = (h) => ((h - vStart) / vSpan) * 100;
    const show = (t) => { out.textContent = time.label(t); range.setAttribute("aria-valuetext", time.label(t)); };
    const showRange = () => {
      const jours = (hourOf(hi) - hourOf(lo) + 1) / DAY;
      out.textContent = `du ${time.label(lo)} au ${time.label(hi)} · ${jours >= 1 ? `${nf(jours)} j` : `${hourOf(hi) - hourOf(lo) + 1} h`}`;
      inLo.setAttribute("aria-valuetext", time.label(lo)); inHi.setAttribute("aria-valuetext", time.label(hi));
    };
    const nf = (v) => Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
    /** Poignées et bande de la période (mode range) ; une borne hors de la fenêtre visible masque sa poignée. */
    function drawRange() {
      if (!lo) return;
      const h0 = hourOf(lo) - vStart, h1 = hourOf(hi) - vStart;
      [[inLo, h0], [inHi, h1]].forEach(([input, h]) => {
        input.max = String(vSpan); input.value = String(Math.max(0, Math.min(vSpan, h)));
        input.style.visibility = h < 0 || h > vSpan ? "hidden" : "";
      });
      inLo.style.zIndex = h0 === h1 && h0 > vSpan / 2 ? 3 : ""; // poignées confondues : celle qu'on peut déplacer dessus
      const bande = el.querySelector(".rs-bande"), a = Math.max(0, Math.min(100, (h0 / vSpan) * 100)), b = Math.max(0, Math.min(100, (h1 / vSpan) * 100));
      // Les poignées (14 px) vont de 7 px à la largeur moins 7 px : la bande suit le même parcours.
      bande.style.left = `calc(7px + ${a / 100} * (100% - 14px))`; bande.style.width = `calc(${Math.max(0, b - a) / 100} * (100% - 14px))`;
    }

    /** Fenêtre visible : au moins un jour, au plus la période, toujours dans la période. */
    function view(s, w) {
      vSpan = Math.max(DAY, Math.min(span, Math.round(w)));
      vStart = Math.max(0, Math.min(span - vSpan, Math.round(s)));
      draw();
    }
    /** Graduations : le pas le plus fin qui laisse au plus ~14 étiquettes. */
    function graduations() {
      const pas = [1, 3, 6, 12, DAY, 2 * DAY, 7 * DAY].find((p) => vSpan / p <= 14);
      const marks = [];
      if (!pas) { // pas mensuel
        for (let m = 0; m < 12; m++) {
          const h = hourOf(`${at(0).slice(0, 4)}-${String(m + 1).padStart(2, "0")}-01T00:00:00`);
          if (h >= vStart && h <= vStart + vSpan) marks.push([h, MOIS[m]]);
        }
        return marks;
      }
      const first = Math.ceil((vStart + (time.toMs(at(0)) / H) % pas) / pas) * pas - (time.toMs(at(0)) / H) % pas;
      for (let h = first; h <= vStart + vSpan; h += pas) {
        const d = new Date(start + h * H);
        const jour = `${pas >= 7 * DAY ? "" : JOURS[d.getUTCDay()] + " "}${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`;
        marks.push([h, pas >= DAY || d.getUTCHours() === 0 ? jour : `${String(d.getUTCHours()).padStart(2, "0")}h`]);
      }
      return marks;
    }
    function draw() {
      range.max = String(vSpan);
      if (plage) drawRange();
      else if (cur) range.value = String(Math.max(0, Math.min(vSpan, hourOf(cur) - vStart)));
      el.querySelector(".rs-curseur-mois").innerHTML = graduations().map(([h, l]) => `<span style="left:${pct(h)}%">${esc(l)}</span>`).join("");
      const niveau = NIVEAUX.reduce((best, [, w], i) => (Math.abs(Math.log(Math.min(w, span) / vSpan)) < Math.abs(Math.log(Math.min(NIVEAUX[best][1], span) / vSpan)) ? i : best), 0);
      el.querySelectorAll("[data-z]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.z === niveau)));
      const [, b] = periods[period];
      reperes.innerHTML = events.map((e) => {
        const end = e.end || b, h0 = hourOf(e.start), h1 = hourOf(end) + 1;
        if (h1 < vStart || h0 > vStart + vSpan) return "";
        const left = Math.max(0, pct(h0)), width = Math.max(0.25, Math.min(100, pct(h1)) - left);
        const iso = e.isolated_stations || [];
        const titre = `${lineLabel(e.line_id)} : coupée du ${time.label(e.start)} au ${time.label(end)}${iso.length ? ` · postes isolés : ${iso.map(stationName).join(", ")}` : ""}`;
        return `<button type="button" role="listitem" class="rs-repere${iso.length ? " grave" : ""}" style="left:${left}%;width:${width}%" data-t="${esc(e.start)}" title="${esc(titre)}" aria-label="${esc(titre)}"></button>`;
      }).join("");
    }
    async function load(p) {
      period = p; events = [];
      const [a, b] = periods[p];
      start = time.toMs(a); span = Math.round((time.toMs(b) - start) / H);
      view(0, span);
      const list = await (cache[p] ||= HTB.api.events(p).catch(() => []));
      if (period === p) { events = list; draw(); }
    }
    reperes.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) onPick(b.dataset.t); });
    if (plage) {
      // Une poignée ne dépasse pas l'autre ; la période est transmise au relâchement (souris ou clavier).
      const glisse = (input) => {
        const h = vStart + +input.value;
        if (input === inLo) lo = at(Math.min(h, hourOf(hi))); else hi = at(Math.max(h, hourOf(lo)));
        drawRange(); showRange();
      };
      [inLo, inHi].forEach((input) => {
        input.addEventListener("input", () => glisse(input));
        input.addEventListener("change", () => onRange(lo, hi));
      });
    } else {
      range.addEventListener("input", () => show(at(vStart + +range.value)));
      range.addEventListener("change", () => onPick(at(vStart + +range.value)));
    }
    el.querySelector(".rs-curseur-zoom").addEventListener("click", (e) => {
      const b = e.target.closest("[data-z]"); if (!b) return;
      const w = NIVEAUX[+b.dataset.z][1], c = plage && lo ? (hourOf(lo) + hourOf(hi)) / 2 : cur ? hourOf(cur) : vStart + vSpan / 2;
      view(c - Math.min(w, span) / 2, w);
    });
    // Molette : zoom autour du pointeur ; Maj + molette ou défilement horizontal : déplacement.
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const R = range.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - R.left) / R.width));
      const pan = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (pan) return view(vStart + Math.sign(e.deltaX || e.deltaY) * vSpan * 0.15, vSpan);
      const w = vSpan * (e.deltaY < 0 ? 1 / 1.5 : 1.5);
      const w2 = Math.max(DAY, Math.min(span, w));
      view(vStart + f * vSpan - f * w2, w2);
    }, { passive: false });
    return {
      set(t) {
        cur = t;
        const p = t < "2026" ? "historical" : "forecast";
        if (p !== period) load(p);
        const h = hourOf(t);
        if (h < vStart || h > vStart + vSpan) view(h - vSpan / 2, vSpan); // garde l'instant visible
        else draw();
        show(t);
      },
      get: () => cur,
      /** Mode range : place les poignées sur [a, b] de la période p (sans bornes : toute la période). */
      setRange(p, a = null, b = null) {
        const [p0, p1] = periods[p];
        if (p !== period) load(p);
        lo = time.clamp(a || p0, p0, p1); hi = time.clamp(b || p1, lo, p1);
        draw(); showRange();
      },
      getRange: () => [lo, hi],
    };
  };

  /** Légende des états des lignes (couleurs et traits de la configuration). */
  HTB.legendHtml = function (config, extra = []) {
    const line = (c, label, dash) => `<span><svg width="26" height="8"><line x1="1" y1="4" x2="25" y2="4" stroke="${c}" stroke-width="3" ${dash ? `stroke-dasharray="${dash}"` : ""}/></svg>${esc(label)}</span>`;
    return `<div class="rs-legende">${Object.values(config.line_states).map((s) => line(s.color, s.label, s.dash)).join("")}
      <span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="${config.stations.color}"/></svg>Poste</span>
      <span><svg width="26" height="10"><line x1="1" y1="5" x2="25" y2="5" stroke="${config.n1.critical_line.color}" stroke-opacity=".45" stroke-width="9" stroke-linecap="round"/></svg>${esc(config.n1.critical_line.label)}</span>
      <span><svg width="16" height="16"><circle cx="8" cy="8" r="6" fill="none" stroke="${config.n1.isolated_station.color}" stroke-width="2.5"/></svg>${esc(config.n1.isolated_station.label)}</span>
      ${extra.join("")}</div>`;
  };

  /** Ferme les menus déroulants ouverts quand on clique ailleurs. */
  document.addEventListener("mousedown", (e) => {
    document.querySelectorAll(".rs-menu").forEach((m) => { if (!m.parentElement.contains(e.target)) m.hidden = true; });
  });
})(window.HTB);
