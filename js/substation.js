// Sous-schéma unifilaire d'un poste (style EDF Horizon) : jeu de barres, un départ par ligne raccordée
// (disjoncteur plein = fermé, vide = ouvert, couleur de l'état). Le jeu de données ne décrit pas
// l'intérieur des postes : c'est une représentation générique, générée depuis la topologie.
window.HTB = window.HTB || {};
(function (HTB) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  HTB.substationSvg = function (stationId, { network, state, config, virtual = [], transits = {} }) {
    const lines = network.lines.filter((l) => l.from === stationId || l.to === stationId);
    // Noms affichés (commune du poste) ; raccourcis pour tenir au-dessus de chaque départ.
    const nom = (id) => network.stations.find((x) => x.id === id)?.name || id;
    const court = (id) => { const n = nom(id).split(" · ").pop(); return n.length > 13 ? n.slice(0, 12) + "…" : n; };
    const byLine = new Map((state?.lines || []).map((l) => [l.id || l.line_id, l]));
    const virt = new Set(virtual);
    const step = 74, n = Math.max(lines.length, 2), w = n * step + 40, h = 170;
    const x0 = (i) => 20 + (w - 40) / 2 + (i - (lines.length - 1) / 2) * step;
    let s = `<svg class="rs-unifilaire" viewBox="0 0 ${w} ${h}" style="max-width:${w * 1.15}px" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif" role="img" aria-label="Schéma unifilaire du poste ${esc(stationId)}">`;
    s += `<rect width="${w}" height="${h}" fill="#fff"/><text x="12" y="18" font-size="12" font-weight="700" fill="#001A70">${esc(nom(stationId))}</text>`;
    s += `<rect x="14" y="128" width="${w - 28}" height="6" rx="2" fill="#0B1533"/><text x="${w - 16}" y="150" font-size="9.5" fill="#7C86A6" text-anchor="end">jeu de barres</text>`;
    lines.forEach((l, i) => {
      const x = x0(i);
      const key = virt.has(l.id) ? "virtual_outage" : byLine.get(l.id)?.state || "unknown";
      const st = config.line_states[key] || config.line_states.unknown;
      const open = key === "out_of_service" || key === "virtual_outage";
      const other = l.from === stationId ? l.to : l.from;
      const tr = transits[l.id];
      s += `<line x1="${x}" y1="128" x2="${x}" y2="94" stroke="${st.color}" stroke-width="2.5"/>`;
      s += open ? `<rect x="${x - 7}" y="80" width="14" height="14" fill="#fff" stroke="${st.color}" stroke-width="2"/><line x1="${x - 4}" y1="90" x2="${x + 6}" y2="80" stroke="${st.color}" stroke-width="2"/>`
        : `<rect x="${x - 7}" y="80" width="14" height="14" fill="${st.color}"/>`;
      s += `<line x1="${x}" y1="80" x2="${x}" y2="52" stroke="${st.color}" stroke-width="2.5" ${open ? 'stroke-dasharray="4 3"' : ""}/>`;
      s += `<text x="${x}" y="44" font-size="10" font-weight="600" fill="#0B1533" text-anchor="middle">${esc(court(other))}${l.circuit ? " " + esc(l.circuit) : ""}</text>`;
      s += `<text x="${x}" y="32" font-size="9" fill="#4A5578" text-anchor="middle">${esc(other)}</text>`;
      s += `<text x="${x + 10}" y="112" font-size="9" fill="#4A5578">${open ? "ouvert" : tr != null ? `${Math.round(tr)} MW` : "fermé"}</text>`;
    });
    return s + "</svg>";
  };

  /** Charge de la semaine de t et limite de reprise N-2 (saison) d'un poste en antenne, ou null. */
  HTB.antennaInfo = function (stationId, t) {
    const a = HTB.api.antenna(stationId);
    if (!a) return null;
    const d = new Date(HTB.time.toMs(t));
    const week = Math.min(51, Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / (7 * 86400000)));
    const winter = [0, 1, 2, 9, 10, 11].includes(d.getUTCMonth());
    return { load: a.weekly_load?.[week] ?? null, limit: winter ? a.winter_limit : a.summer_limit, season: winter ? "hiver" : "été" };
  };
})(window.HTB);
