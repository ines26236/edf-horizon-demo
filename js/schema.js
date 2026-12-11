// Schéma du réseau en SVG (moteur des exports SVG, PDF, PNG et Word) : la Corse en fond, les postes à leurs
// coordonnées, les lignes colorées selon l'état (config/config.yaml), alertes N-1, risques météo, comparaison.
// La carte interactive est dans map.js (Leaflet) ; ce moteur produit le schéma vectoriel autonome des exports.
window.HTB = window.HTB || {};
(function (HTB) {
  const NS = "http://www.w3.org/2000/svg";
  const W = 640, PAD = 34, PAD_RIGHT = 120;
  const T = { line: 3.6, station: 7, name: 13, transit: 11.5, gap: 6, hit: 16, picto: 10 };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function projection(stations, contour) {
    const pts = stations.filter((s) => s.latitude != null).map((s) => [s.longitude, s.latitude]);
    if (pts.length !== stations.length) {   // repli : coordonnées x, y de l'API de démonstration
      const xs = stations.map((s) => s.x), ys = stations.map((s) => s.y);
      const k = (W - PAD - PAD_RIGHT) / Math.max(1, Math.max(...xs) - Math.min(...xs));
      return { H: (Math.max(...ys) - Math.min(...ys)) * k + 2 * PAD, xy: null, pos: (s) => ({ x: PAD + (s.x - Math.min(...xs)) * k, y: PAD + (s.y - Math.min(...ys)) * k }) };
    }
    for (const f of contour?.features || []) for (const poly of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) pts.push(...poly[0]);
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const [lo0, lo1, la0, la1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const k = Math.cos(((la0 + la1) / 2) * Math.PI / 180), sc = (W - PAD - PAD_RIGHT) / ((lo1 - lo0) * k);
    const xy = (lon, lat) => ({ x: PAD + (lon - lo0) * k * sc, y: PAD + (la1 - lat) * sc });
    return { H: (la1 - la0) * sc + 2 * PAD, xy, pos: (s) => xy(s.longitude, s.latitude) };
  }

  class SchemaMap {
    constructor(container, { config, network, contour, onSelect }) {
      this.el = container;
      this.config = config;
      this.network = network;
      this.onSelect = onSelect;
      const proj = projection(network.stations, contour);
      this.H = proj.H;
      this.pos = new Map(network.stations.map((s) => [s.id, proj.pos(s)]));
      this.contourPath = proj.xy ? (contour.features || []).flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates))
        .map((poly) => "M" + poly[0].map(([lo, la]) => { const p = proj.xy(lo, la); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join("L") + "Z").join("") : "";
      this.full = { x: 0, y: 0, w: W, h: this.H };
      this.view = { ...this.full };
      this.linked = [];
      this.opts = {};
      this.rank = this.ranks();
      container.classList.add("rs-zoomable");
      container.innerHTML = `<svg class="rs-schema" xmlns="${NS}" role="img" aria-label="Schéma du réseau HTB"></svg>
        <div class="rs-zoom" role="group" aria-label="Zoom de la carte">
          <button data-z="in" title="Zoomer (+)" aria-label="Zoomer">+</button><span></span>
          <button data-z="out" title="Dézoomer (−)" aria-label="Dézoomer">−</button>
          <button data-z="fit" class="ajuster" title="Voir tout le réseau (0)" aria-label="Voir tout le réseau">⤢</button></div>`;
      this.svg = container.querySelector("svg");
      this.bind();
      new ResizeObserver(() => this.draw()).observe(container);
    }

    ranks() {
      const g = new Map();
      for (const l of this.network.lines) { const k = [l.from, l.to].sort().join("|"); g.set(k, [...(g.get(k) || []), l.id]); }
      const out = new Map();
      for (const ids of g.values()) ids.forEach((id, i) => out.set(id, i - (ids.length - 1) / 2));
      return out;
    }

    /** Partage le zoom avec d'autres cartes (comparaison côte à côte). */
    link(...maps) { this.linked = maps; }
    setView(v, propagate = true) {
      this.view = v;
      this.draw();
      if (propagate) this.linked.forEach((m) => m.setView({ ...v }, false));
    }
    update(opts) { this.opts = { ...this.opts, ...opts }; this.draw(); }
    fit() { this.setView({ ...this.full }); }

    zoom(f, cx = 0.5, cy = 0.5) {
      const v = this.view, w = Math.min(W, Math.max(W / 6, v.w / f)), h = (w * this.H) / W;
      this.setView({ x: v.x + (v.w - w) * cx, y: v.y + (v.h - h) * cy, w, h });
    }
    focusLine(id, factor = 2.6) {
      const l = this.network.lines.find((x) => x.id === id), a = this.pos.get(l.from), b = this.pos.get(l.to);
      const w = W / factor, h = (w * this.H) / W;
      this.setView({ x: (a.x + b.x) / 2 - w / 2, y: (a.y + b.y) / 2 - h / 2, w, h });
    }
    scale() {
      const r = this.el.getBoundingClientRect();
      return Math.min(r.width / this.view.w, r.height / this.view.h) || 1;
    }

    bind() {
      this.el.querySelector(".rs-zoom").addEventListener("click", (e) => {
        const z = e.target.closest("button")?.dataset.z;
        if (z === "in") this.zoom(1.4);
        if (z === "out") this.zoom(1 / 1.4);
        if (z === "fit") this.fit();
      });
      this.svg.addEventListener("wheel", (e) => {
        e.preventDefault();
        const r = this.svg.getBoundingClientRect();
        this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      }, { passive: false });
      let drag = null;
      this.svg.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, v: { ...this.view }, moved: false }; });
      window.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        const k = this.scale();
        this.setView({ ...drag.v, x: drag.v.x - dx / k, y: drag.v.y - dy / k });
      });
      window.addEventListener("pointerup", () => setTimeout(() => (drag = null), 0));
      this.svg.addEventListener("click", (e) => {
        if (drag?.moved) return;
        const g = e.target.closest("[data-line],[data-station]");
        const r = this.el.getBoundingClientRect();
        this.onSelect?.(g ? (g.dataset.line ? { type: "line", id: g.dataset.line } : { type: "station", id: g.dataset.station }) : null, { x: e.clientX - r.left, y: e.clientY - r.top });
      });
    }

    draw() {
      const o = this.opts, cfg = this.config, ls = cfg.line_states, u = 1 / this.scale();
      const layers = o.layers || new Set(), show = (id) => layers.has(id);
      const byLine = new Map((o.state?.lines || []).map((l) => [l.id || l.line_id, l]));
      const critical = new Map((o.n1?.risks || []).map((r) => [r.line_id, r]));
      const isolated = new Set(o.n1?.isolated_stations || []);
      const virt = new Set(o.virtual || []);
      const meteo = new Map((o.meteo?.lines || []).map((m) => [m.line_id, m]));
      const k = o.compact ? 0.92 : 1, cx = W / 2;
      let s = `<rect class="rs-mer" x="${-W}" y="${-this.H}" width="${W * 3}" height="${this.H * 3}" fill="#E9F0FA"/>`;
      if (this.contourPath) s += `<path class="rs-terre" d="${this.contourPath}" fill="#FFFFFF" stroke="#B9C6DE" stroke-width="${1.4 * u}"/>`;

      if (show("lines")) for (const l of this.network.lines) {
        const a = this.pos.get(l.from), b = this.pos.get(l.to);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const off = (this.rank.get(l.id) || 0) * T.gap * u, nx = (-dy / len) * off, ny = (dx / len) * off;
        const [x1, y1, x2, y2] = [a.x + nx, a.y + ny, b.x + nx, b.y + ny];
        const key = virt.has(l.id) ? "virtual_outage" : byLine.get(l.id)?.state || "unknown";
        const st = ls[key] || ls.unknown;
        const color = o.colors?.get(l.id) || st.color;
        const hl = o.highlight?.has(l.id);
        const ep = T.line * k * u * (hl && o.colors ? 1.35 : 1);
        const dash = st.dash ? st.dash.split(" ").map((v) => v * 1.3 * u).join(" ") : "";
        const sel = o.selection?.type === "line" && o.selection.id === l.id;
        const dim = o.dim && o.highlight && !hl ? 0.3 : 1;
        s += `<g class="rs-ligne" data-line="${esc(l.id)}" opacity="${dim}">`;
        if (hl) s += `<line class="rs-surbrillance${o.focus === l.id ? " focus" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.focus === l.id ? "#0B1533" : "#E0218A"}" stroke-opacity="${o.focus === l.id ? 0.35 : 0.5}" stroke-width="${ep + (o.focus === l.id ? 16 : 11) * u}" stroke-linecap="round"/>`;
        if (show("n1_alerts") && critical.has(l.id) && !o.colors) s += `<line class="rs-halo" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${cfg.n1.critical_line.color}" stroke-opacity=".42" stroke-width="${ep + 10 * u}" stroke-linecap="round"/>`;
        if (sel) s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#0B1533" stroke-opacity=".3" stroke-width="${ep + 7 * u}" stroke-linecap="round"/>`;
        s += `<line class="rs-trait" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${ep}" ${dash ? `stroke-dasharray="${dash}"` : 'stroke-linecap="round"'}/>`;
        const tr = o.transits?.[l.id];
        if (show("transits") && tr != null && key === "energized" && !o.compact && len / u > 70)
          s += `<text class="rs-transit" x="${(x1 + x2) / 2 + (dy / len) * 10 * u}" y="${(y1 + y2) / 2 - (dx / len) * 10 * u}" font-size="${T.transit * u}" stroke-width="${3 * u}" text-anchor="middle" dominant-baseline="middle">${Math.round(tr)} ${esc(this.config.units?.power || "MW")}</text>`;
        const m = meteo.get(l.id);
        if (show("meteo") && m && m.risks.length && !o.compact) s += picto((x1 + x2) / 2 - (dy / len) * 16 * u, (y1 + y2) / 2 + (dx / len) * 16 * u, m.risks, u);
        if (o.labels?.has(l.id)) s += `<g transform="translate(${(x1 + x2) / 2 + (dy / len) * 15 * u},${(y1 + y2) / 2 - (dx / len) * 15 * u}) scale(${u})" class="rs-etiquette"><rect x="-36" y="-10" width="72" height="20" rx="10" fill="${color}" stroke="#fff" stroke-width="2"/><text text-anchor="middle" y="4" font-size="10.5" font-weight="700" fill="#fff">${esc(l.id.replace(/Poste/g, "P"))}</text></g>`;
        s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="${T.hit * u}"><title>${esc(l.name || l.id)} — ${esc(st.label)}</title></line></g>`;
      }

      for (const st of this.network.stations) {
        const p = this.pos.get(st.id), r = T.station * k * u, right = p.x > cx;
        const sel = o.selection?.type === "station" && o.selection.id === st.id;
        s += `<g class="rs-poste" data-station="${esc(st.id)}" transform="translate(${p.x},${p.y})">`;
        if (show("n1_alerts") && isolated.has(st.id) && !o.colors) s += `<circle class="rs-pulse" r="${r + 8 * u}" fill="none" stroke="${cfg.n1.isolated_station.color}" stroke-width="${3 * u}"/>`;
        if (sel) s += `<circle r="${r + 6 * u}" fill="none" stroke="#FE5815" stroke-width="${3 * u}"/>`;
        if (show("stations")) s += `<circle class="rs-pastille" r="${r}" fill="${cfg.stations.color}" stroke="#fff" stroke-width="${2 * u}"/>`;
        if (show("station_names")) s += `<text class="rs-nom" x="${right ? r + 6 * u : -r - 6 * u}" y="${4.5 * u}" text-anchor="${right ? "start" : "end"}" font-size="${(o.compact ? 12 : T.name) * u}" stroke-width="${4 * u}">${esc(st.name)}</text>`;
        s += `<circle r="${r + 7 * u}" fill="transparent"><title>${esc(st.name)}${isolated.has(st.id) ? " — isolé" : ""}</title></circle></g>`;
      }
      this.svg.setAttribute("viewBox", `${this.view.x} ${this.view.y} ${this.view.w} ${this.view.h}`);
      this.svg.innerHTML = s;
      this.el.querySelector(".rs-zoom span").textContent = `${Math.round((W / this.view.w) * 100)} %`;
    }

    /** Cadre du schéma entier, agrandi pour contenir tout ce qui est dessiné (noms des postes compris). */
    exportBox(margin = 8) {
      let x0 = 0, y0 = 0, x1 = W, y1 = this.H;
      const ctm = this.svg.getScreenCTM();
      if (!ctm) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const toSvg = ctm.inverse();
      for (const el of this.svg.querySelectorAll(".rs-poste, .rs-ligne")) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const a = new DOMPoint(r.left, r.top).matrixTransform(toSvg), b = new DOMPoint(r.right, r.bottom).matrixTransform(toSvg);
        x0 = Math.min(x0, a.x - margin); y0 = Math.min(y0, a.y - margin); x1 = Math.max(x1, b.x + margin); y1 = Math.max(y1, b.y + margin);
      }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }

    /** Le schéma entier en SVG autonome (styles en ligne, couleurs claires), pour les exports. */
    exportSvg(title) {
      const saved = this.view;
      this.view = { ...this.full };   // le réseau entier, quel que soit le zoom affiché
      this.draw();
      const box = this.exportBox();
      const clone = this.svg.cloneNode(true);
      this.view = saved;
      this.draw();
      clone.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);
      clone.setAttribute("width", Math.round(box.w * 2));
      clone.setAttribute("height", Math.round(box.h * 2));
      clone.querySelectorAll(".rs-nom").forEach((t) => Object.entries({ fill: "#0B1533", stroke: "#fff", "paint-order": "stroke", "font-weight": "700", "font-family": "Arial, sans-serif" }).forEach(([k, v]) => t.setAttribute(k, v)));
      clone.querySelectorAll(".rs-transit").forEach((t) => Object.entries({ fill: "#33405F", stroke: "#fff", "paint-order": "stroke", "font-weight": "700", "font-family": "Arial, sans-serif" }).forEach(([k, v]) => t.setAttribute(k, v)));
      clone.querySelectorAll("title").forEach((t) => t.remove());
      clone.insertAdjacentHTML("afterbegin", `<title>${esc(title)}</title>`);
      return `<?xml version="1.0" encoding="UTF-8"?>\n` + new XMLSerializer().serializeToString(clone);
    }
  }

  /** Pictogramme d'un risque météo sur une ligne : éclair (orage), rafales, thermomètre (chaleur). */
  function picto(x, y, risks, u) {
    const storm = risks.includes("orage"), wind = risks.includes("vent_fort");
    const body = storm ? `<path d="M1.5,-6 L-3.5,1 L0,1 L-1.5,6 L3.5,-1 L0,-1 Z" fill="#B7791F"/>`
      : wind ? `<path d="M-5,-2.5 H3 a2,2 0 1 0 -2,-2 M-5,1 H5 a2,2 0 1 1 -2,2 M-5,4 H0" fill="none" stroke="#2B7BD8" stroke-width="1.4" stroke-linecap="round"/>`
      : `<path d="M0,-5 V2 M-2,4 a2.4,2.4 0 1 0 4,0" fill="none" stroke="#FE5815" stroke-width="1.6" stroke-linecap="round"/>`;
    return `<g transform="translate(${x},${y}) scale(${u})"><circle r="${T.picto}" fill="${storm ? "#FFF3C4" : wind ? "#E3F2FD" : "#FFE3D6"}" stroke="${storm ? "#E8A000" : wind ? "#2B7BD8" : "#FE5815"}" stroke-width="1.6"/>${body}</g>`;
  }

  HTB.SchemaMap = SchemaMap;
  HTB.esc = esc;
})(window.HTB);
