// Planche cartographique des exports (SVG, PNG, et carte des rapports PDF et Word) : un document autonome au
// format A4 portrait — bandeau de titre, date et régime, chiffres clés, carte du réseau (états des lignes selon
// config/config.yaml, noms des postes placés sans chevauchement, lignes hors tension numérotées), légende,
// échelle, nord, pied de page. Tout est calculé en coordonnées fixes, sans mesure à l'écran : le même SVG
// s'ouvre dans un navigateur, Inkscape ou Word. Polices génériques (Arial) pour rester portable.
window.HTB = window.HTB || {};
(function (HTB) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const W = 1000, H = 1414;                       // A4 portrait ; le SVG s'adapte à la fenêtre qui l'ouvre (page entière visible)
  const FRAME = { x: 40, y: 196, w: 920, h: 1114 }; // cadre de la carte
  const NAVY = "#001A70", ORANGE = "#FE5815", INK = "#101828", GRIS = "#5B6779", TRAIT = "#D5DDEA";
  const FONT = "Arial, Helvetica, sans-serif";
  const LABEL = 11.5, CHAR = LABEL * 0.6;          // taille des noms et largeur moyenne d'un caractère gras

  const rings = (contour) => (contour?.features || []).flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates));

  /** Projection commune (correction cos(latitude)) qui inscrit la Corse et les postes dans le cadre. */
  function projection(points, pad) {
    const lons = points.map((p) => p[0]), lats = points.map((p) => p[1]);
    const [lo0, lo1, la0, la1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const k = Math.cos(((la0 + la1) / 2) * Math.PI / 180);
    const sc = Math.min((FRAME.w - 2 * pad) / ((lo1 - lo0) * k), (FRAME.h - 2 * pad) / (la1 - la0));
    const ox = FRAME.x + (FRAME.w - (lo1 - lo0) * k * sc) / 2, oy = FRAME.y + (FRAME.h - (la1 - la0) * sc) / 2;
    return { sc, xy: (lon, lat) => [ox + (lon - lo0) * k * sc, oy + (la1 - lat) * sc] };
  }

  const hit = (b, boxes) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);

  /**
   * Construit la planche.
   * doc : { config, network, contour, state, n1, virtual, projet, t, source }
   * full : avec bandeau, chiffres clés et pied de page (export SVG / PNG) ; sinon la carte seule (rapports).
   * Retourne { svg, numbers } : numbers associe chaque ligne hors tension au numéro posé sur la carte.
   */
  function build(doc, { full = true } = {}) {
    const { config: cfg, network, contour, state, n1 } = doc;
    const ls = cfg.line_states, time = HTB.time;
    const virt = new Set(doc.virtual || []);
    const byLine = new Map((state?.lines || []).map((l) => [l.id || l.line_id, l]));
    const critical = new Set((n1?.risks || []).map((r) => r.line_id));
    const isolated = new Set(n1?.isolated_stations || []);
    const pStations = (doc.projet?.stations || []).map((s) => ({ id: s.id, name: s.name || s.id, latitude: s.lat, longitude: s.lon, projet: true }));
    const stations = [...network.stations, ...pStations].filter((s) => s.latitude != null);
    const pts = stations.map((s) => [s.longitude, s.latitude]);
    for (const poly of rings(contour)) pts.push(...poly[0]);
    const proj = projection(pts, 46);
    const pos = new Map(stations.map((s) => [s.id, proj.xy(s.longitude, s.latitude)]));
    const stateOf = (id) => (virt.has(id) ? "virtual_outage" : byLine.get(id)?.state || "unknown");

    // ---- Lignes : rang des circuits parallèles, style de l'état, numéro des lignes hors tension
    const groups = new Map();
    for (const l of network.lines) { const key = [l.from, l.to].sort().join("|"); groups.set(key, [...(groups.get(key) || []), l.id]); }
    const rank = new Map();
    for (const ids of groups.values()) ids.forEach((id, i) => rank.set(id, i - (ids.length - 1) / 2));
    const segs = [], numbers = new Map();
    let halos = "", traits = "", badges = "";
    const obstacles = [], samples = [];
    const seg = (l, key, extra = {}) => {
      const a = pos.get(l.from), b = pos.get(l.to);
      if (!a || !b) return null;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, off = (rank.get(l.id) || 0) * 5.5;
      const nx = (-dy / len) * off, ny = (dx / len) * off;
      return { l, key, x1: a[0] + nx, y1: a[1] + ny, x2: b[0] + nx, y2: b[1] + ny, len, ux: dx / len, uy: dy / len, ...extra };
    };
    for (const l of network.lines) { const s = seg(l, stateOf(l.id)); if (s) segs.push(s); }
    for (const l of doc.projet?.lines || []) { const s = seg({ id: `+${l.from}-${l.to}`, from: l.from, to: l.to }, "virtual_addition", { projet: true }); if (s) segs.push(s); }
    // Les lignes sous tension d'abord, les autres par-dessus.
    segs.sort((a, b) => (a.key === "energized") - (b.key === "energized")).reverse();
    for (const s of segs) {
      const st = s.projet ? { color: "#00965E", dash: "6 4", label: "Ligne ajoutée (simulation)" } : ls[s.key] || ls.unknown;
      const coords = `x1="${s.x1.toFixed(1)}" y1="${s.y1.toFixed(1)}" x2="${s.x2.toFixed(1)}" y2="${s.y2.toFixed(1)}"`;
      if (critical.has(s.l.id)) halos += `<line ${coords} stroke="${esc(cfg.n1.critical_line.color)}" stroke-opacity=".22" stroke-width="11" stroke-linecap="round"/>`;
      traits += `<line ${coords} stroke="${esc(st.color)}" stroke-width="${s.key === "energized" ? 3 : 3.4}" ${st.dash ? `stroke-dasharray="${esc(st.dash)}"` : 'stroke-linecap="round"'}/>`;
      for (let d = 10; d < s.len - 10; d += 12) samples.push([s.x1 + s.ux * d - 3, s.y1 + s.uy * d - 3, s.x1 + s.ux * d + 3, s.y1 + s.uy * d + 3]);
    }
    // Numéros : lignes hors tension (consignées, état spécial, simulées), dans l'ordre de l'état fourni.
    const horsTension = segs.filter((s) => !s.projet && s.key !== "energized" && s.key !== "unknown").sort((a, b) => a.l.id.localeCompare(b.l.id, "fr", { numeric: true }));
    horsTension.forEach((s, i) => {
      const n = i + 1, st = ls[s.key] || ls.unknown;
      numbers.set(s.l.id, n);
      let cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2, box;
      for (const k of [0, 14, -14, 28, -28]) {   // glisse le long de la ligne si la place est prise
        cx = (s.x1 + s.x2) / 2 + s.ux * k; cy = (s.y1 + s.y2) / 2 + s.uy * k; box = [cx - 11, cy - 11, cx + 11, cy + 11];
        if (!hit(box, obstacles)) break;
      }
      obstacles.push(box);
      badges += `<g><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9.5" fill="#fff" stroke="${esc(st.color)}" stroke-width="2.2"/><text x="${cx.toFixed(1)}" y="${(cy + 3.8).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${INK}">${n}</text></g>`;
    });

    // ---- Encarts posés sur la carte : légende, échelle, nord (réservés avant de placer les noms)
    const etats = [...new Set(segs.filter((s) => !s.projet).map((s) => s.key))].filter((k) => ls[k]);
    const ordre = ["energized", "out_of_service", "degraded", "virtual_outage", "unknown"].filter((k) => etats.includes(k));
    const lignesLegende = [
      ...ordre.map((k) => ({ type: "ligne", color: ls[k].color, dash: ls[k].dash, label: ls[k].label })),
      ...(segs.some((s) => s.projet) ? [{ type: "ligne", color: "#00965E", dash: "6 4", label: "Ligne ajoutée (simulation)" }] : []),
      { type: "poste", color: cfg.stations.color, label: "Poste" },
      ...(critical.size ? [{ type: "halo", color: cfg.n1.critical_line.color, label: "Ligne critique (N-1)" }] : []),
      ...(isolated.size ? [{ type: "isole", color: cfg.n1.isolated_station.color, label: cfg.n1.isolated_station.label }] : []),
      ...(numbers.size ? [{ type: "numero", label: "Ligne hors tension (voir le tableau)" }] : []),
    ];
    const LG = { w: 252, h: 38 + lignesLegende.length * 21, x: FRAME.x + 18 };
    LG.y = FRAME.y + FRAME.h - LG.h - 18;
    obstacles.push([LG.x - 6, LG.y - 6, LG.x + LG.w + 6, LG.y + LG.h + 6]);
    const km = [50, 40, 30, 20, 10].find((v) => (v / 111.32) * proj.sc <= 190) || 10, barre = (km / 111.32) * proj.sc;
    const EC = { x: FRAME.x + FRAME.w - 24 - barre, y: FRAME.y + FRAME.h - 34 };
    obstacles.push([EC.x - 10, EC.y - 22, EC.x + barre + 10, EC.y + 16]);
    const NO = { x: FRAME.x + FRAME.w - 44, y: FRAME.y + 50 };
    obstacles.push([NO.x - 18, NO.y - 30, NO.x + 18, NO.y + 28]);

    // ---- Postes et noms : huit positions autour du poste, puis plus loin avec un trait de rappel
    const R = 5.6, degree = new Map();
    for (const s of segs) for (const id of [s.l.from, s.l.to]) degree.set(id, (degree.get(id) || 0) + 1);
    for (const p of pos.values()) obstacles.push([p[0] - R - 2, p[1] - R - 2, p[0] + R + 2, p[1] + R + 2]);
    const cx0 = FRAME.x + FRAME.w / 2, hLab = LABEL * 1.15;
    const ordrePostes = [...stations].sort((a, b) => isolated.has(b.id) - isolated.has(a.id) || (degree.get(b.id) || 0) - (degree.get(a.id) || 0) || a.name.localeCompare(b.name, "fr"));
    let noms = "", rappels = "";
    for (const st of ordrePostes) {
      const p = pos.get(st.id), w = st.name.length * CHAR + 4;
      let choix = null;
      for (const avecLignes of [true, false]) {
        for (const g of [R + 5, R + 16, R + 28, R + 42]) {
          // [x du bord gauche, y du haut] relatifs au poste
          const c = [[g, -hLab / 2], [-g - w, -hLab / 2], [-w / 2, -g - hLab], [-w / 2, g], [g * 0.72, -g * 0.72 - hLab], [g * 0.72, g * 0.72], [-g * 0.72 - w, -g * 0.72 - hLab], [-g * 0.72 - w, g * 0.72]];
          if (p[0] < cx0) [c[0], c[1]] = [c[1], c[0]];
          for (const [ox, oy] of c) {
            const box = [p[0] + ox, p[1] + oy, p[0] + ox + w, p[1] + oy + hLab];
            if (box[0] < FRAME.x + 6 || box[2] > FRAME.x + FRAME.w - 6 || box[1] < FRAME.y + 6 || box[3] > FRAME.y + FRAME.h - 6) continue;
            if (hit(box, obstacles) || (avecLignes && hit(box, samples))) continue;
            choix = { box, loin: g > R + 5 };
            break;
          }
          if (choix) break;
        }
        if (choix) break;
      }
      if (!choix) choix = { box: [p[0] + R + 5, p[1] - hLab / 2, p[0] + R + 5 + w, p[1] + hLab / 2], loin: false };
      obstacles.push(choix.box);
      const [bx0, by0, bx1, by1] = choix.box, tx = bx0 + 2, ty = by1 - hLab * 0.22;
      if (choix.loin) {
        const ax = Math.max(bx0, Math.min(p[0], bx1)), ay = Math.max(by0, Math.min(p[1], by1));
        rappels += `<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke="#8A94A6" stroke-width=".8"/>`;
      }
      noms += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-size="${LABEL}" font-weight="700" fill="${INK}" stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(st.name)}</text>`;
    }
    let postes = "";
    for (const st of stations) {
      const p = pos.get(st.id);
      if (isolated.has(st.id)) postes += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${R + 5}" fill="none" stroke="${esc(cfg.n1.isolated_station.color)}" stroke-width="2.4"/>`;
      postes += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${R}" fill="${st.projet ? "#00965E" : esc(cfg.stations.color)}" stroke="#fff" stroke-width="1.7"/>`;
    }

    // ---- Fond : mer, terre
    const terre = rings(contour).map((poly) => "M" + poly[0].map(([lo, la]) => { const [x, y] = proj.xy(lo, la); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join("L") + "Z").join("");
    const symbole = (e, x, y) => e.type === "ligne" ? `<line x1="${x}" y1="${y}" x2="${x + 30}" y2="${y}" stroke="${esc(e.color)}" stroke-width="3.2" ${e.dash ? `stroke-dasharray="${esc(e.dash)}"` : 'stroke-linecap="round"'}/>`
      : e.type === "poste" ? `<circle cx="${x + 15}" cy="${y}" r="5.4" fill="${esc(e.color)}" stroke="#fff" stroke-width="1.5"/>`
      : e.type === "halo" ? `<line x1="${x + 2}" y1="${y}" x2="${x + 28}" y2="${y}" stroke="${esc(e.color)}" stroke-opacity=".25" stroke-width="10" stroke-linecap="round"/>`
      : e.type === "isole" ? `<circle cx="${x + 15}" cy="${y}" r="8" fill="none" stroke="${esc(e.color)}" stroke-width="2.2"/><circle cx="${x + 15}" cy="${y}" r="3.6" fill="${esc(cfg.stations.color)}"/>`
      : `<circle cx="${x + 15}" cy="${y}" r="8.5" fill="#fff" stroke="${GRIS}" stroke-width="1.8"/><text x="${x + 15}" y="${y + 3.6}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${INK}">n</text>`;
    const legende = `<g><rect x="${LG.x}" y="${LG.y}" width="${LG.w}" height="${LG.h}" rx="6" fill="#fff" stroke="${TRAIT}"/>
      <text x="${LG.x + 14}" y="${LG.y + 22}" font-size="10" font-weight="700" fill="${GRIS}" letter-spacing="1.2">LÉGENDE</text>
      ${lignesLegende.map((e, i) => `${symbole(e, LG.x + 14, LG.y + 42 + i * 21)}<text x="${LG.x + 56}" y="${LG.y + 46 + i * 21}" font-size="11.5" fill="${INK}">${esc(e.label)}</text>`).join("")}</g>`;
    const echelle = `<g><rect x="${EC.x - 10}" y="${EC.y - 22}" width="${barre + 20}" height="38" rx="5" fill="#fff" fill-opacity=".9"/>
      <path d="M${EC.x},${EC.y - 5} V${EC.y} H${EC.x + barre} V${EC.y - 5} M${EC.x + barre / 2},${EC.y - 3} V${EC.y}" fill="none" stroke="${INK}" stroke-width="1.4"/>
      <text x="${EC.x}" y="${EC.y - 9}" font-size="10" fill="${GRIS}">0</text><text x="${EC.x + barre}" y="${EC.y - 9}" text-anchor="end" font-size="10" fill="${GRIS}">${km} km</text></g>`;
    const nord = `<g><circle cx="${NO.x}" cy="${NO.y}" r="17" fill="#fff" stroke="${TRAIT}"/><path d="M${NO.x},${NO.y - 12} L${NO.x + 5.5},${NO.y + 6} L${NO.x},${NO.y + 2} L${NO.x - 5.5},${NO.y + 6} Z" fill="${NAVY}"/><text x="${NO.x}" y="${NO.y - 20}" text-anchor="middle" font-size="10" font-weight="700" fill="${NAVY}">N</text></g>`;
    const carte = `<g><clipPath id="cadre-carte"><rect x="${FRAME.x}" y="${FRAME.y}" width="${FRAME.w}" height="${FRAME.h}" rx="8"/></clipPath>
      <rect x="${FRAME.x}" y="${FRAME.y}" width="${FRAME.w}" height="${FRAME.h}" rx="8" fill="#EEF3F9"/>
      <g clip-path="url(#cadre-carte)"><path d="${terre}" fill="#FFFFFF" stroke="#BCC7D8" stroke-width="1"/>${halos}${traits}${rappels}${postes}${badges}${noms}</g>
      ${legende}${echelle}${nord}
      <rect x="${FRAME.x}" y="${FRAME.y}" width="${FRAME.w}" height="${FRAME.h}" rx="8" fill="none" stroke="${TRAIT}"/></g>`;

    const titre = `Réseau HTB Corse — ${time.label(doc.t)}`;
    if (!full) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FRAME.x - 1} ${FRAME.y - 1} ${FRAME.w + 2} ${FRAME.h + 2}" width="${FRAME.w + 2}" height="${FRAME.h + 2}" font-family="${FONT}"><title>${esc(titre)}</title>${carte}</svg>`;
      return { svg, numbers, width: FRAME.w + 2, height: FRAME.h + 2 };
    }

    // ---- Planche complète : bandeau, chiffres clés, pied de page
    const k = HTB.sheet.kpis(doc);
    const regime = state?.source === "historical" ? "État historique" : "État prévisionnel";
    const jour = new Date(HTB.time.toMs(doc.t)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const heure = `${doc.t.slice(11, 13)} h ${doc.t.slice(14, 16)}`;
    const soleil = `<g transform="translate(64,50)"><circle r="9" fill="${ORANGE}"/><g stroke="${ORANGE}" stroke-width="3.6" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="14" y1="0" x2="21" y2="0" transform="rotate(${a})"/>`).join("")}</g></g>`;
    const bandeau = `<rect width="${W}" height="100" fill="${NAVY}"/><rect y="100" width="${W}" height="5" fill="${ORANGE}"/>${soleil}
      <text x="100" y="46" font-size="27" font-weight="700" fill="#fff">Réseau HTB Corse</text>
      <text x="100" y="70" font-size="14" fill="#C5CFF0">${esc(regime)}${doc.simulation ? " · simulation" : ""} · carte de situation</text>
      <text x="${W - 40}" y="46" text-anchor="end" font-size="19" font-weight="700" fill="#fff">${esc(jour.charAt(0).toUpperCase() + jour.slice(1))}</text>
      <text x="${W - 40}" y="70" text-anchor="end" font-size="14" fill="#C5CFF0">${esc(heure)}</text>`;
    const cw = (W - 80 - 3 * 14) / 4;
    const chiffres = k.map((c, i) => { const x = 40 + i * (cw + 14); return `<g><rect x="${x}" y="122" width="${cw}" height="58" rx="6" fill="#F6F8FC" stroke="${TRAIT}"/>
      <text x="${x + 16}" y="160" font-size="28" font-weight="700" fill="${c.alerte ? "#B42318" : NAVY}">${esc(c.valeur)}</text>
      <text x="${x + 16 + String(c.valeur).length * 17 + 10}" y="152" font-size="12" fill="${GRIS}">${esc(c.libelle[0])}</text>
      <text x="${x + 16 + String(c.valeur).length * 17 + 10}" y="167" font-size="12" fill="${GRIS}">${esc(c.libelle[1] || "")}</text></g>`; }).join("");
    const edite = new Date().toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const pied = `<line x1="40" y1="1330" x2="${W - 40}" y2="1330" stroke="${TRAIT}"/>
      <text x="40" y="1352" font-size="10.5" fill="${GRIS}">${esc(doc.source || "Données de démonstration (contraintes fictives) · contour : france-geojson, Licence Ouverte")}</text>
      <text x="40" y="1369" font-size="10.5" fill="${GRIS}">EDF Horizon · prototype pédagogique · document édité le ${esc(edite)}</text>
      <text x="${W - 40}" y="1352" text-anchor="end" font-size="10.5" font-weight="700" fill="${NAVY}">Réseau HTB Corse</text>`;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="${FONT}"><title>${esc(titre)}</title>
      <rect width="${W}" height="${H}" fill="#fff"/>${bandeau}${chiffres}${carte}${pied}</svg>`;
    return { svg, numbers, width: W, height: H };
  }

  HTB.sheet = {
    build,
    /** Les quatre chiffres clés d'un état, partagés par la planche et les rapports. */
    kpis(doc) {
      const virt = new Set(doc.virtual || []);
      const lines = doc.state?.lines || [];
      const coupees = lines.filter((l) => l.state === "out_of_service" || virt.has(l.id || l.line_id)).length + [...virt].filter((id) => !lines.some((l) => (l.id || l.line_id) === id)).length;
      const speciales = lines.filter((l) => l.state === "degraded" && !virt.has(l.id || l.line_id)).length;
      const iso = (doc.n1?.isolated_stations || []).length, crit = (doc.n1?.risks || []).length, s = (n) => (n > 1 ? "s" : "");
      return [
        { valeur: coupees, libelle: [`ligne${s(coupees)} coupée${s(coupees)}`, `sur ${doc.network.lines.length}`] },
        { valeur: speciales, libelle: [`ligne${s(speciales)} en`, "état spécial"] },
        { valeur: iso, libelle: [`poste${s(iso)} isolé${s(iso)}`, "du réseau principal"], alerte: iso > 0 },
        { valeur: crit, libelle: [`ligne${s(crit)} critique${s(crit)}`, "analyse N-1"] },
      ];
    },
  };
})(window.HTB);
