// Projet de réseau : postes et lignes ajoutés virtuellement, gardés dans le navigateur (localStorage).
// Un élément « virtuel » ne compte qu'en mode Simulation ; un élément « physique » compte toujours et peut
// être exporté puis intégré à la base par scripts/import_data.py (fichier de config paths.network_additions).
// Rien n'est écrit en base par l'API : elle reçoit le projet à chaque analyse et le valide.
window.HTB = window.HTB || {};
(function (HTB) {
  const KEY = "htb-projet";
  const empty = () => ({ stations: [], lines: [], next: { station: 1, line: 1 } });

  function load() {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) || "null");
      if (p && Array.isArray(p.stations) && Array.isArray(p.lines)) return { ...empty(), ...p };
    } catch { /* projet illisible : on repart d'un projet vide */ }
    return empty();
  }

  const P = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(P));
  const lineId = (l) => `+${l.from}-${l.to}`;

  // Un poste ne se pose que sur la terre : point à l'intérieur du contour de la Corse (HTB.CONTOUR, IGN).
  const inRing = (x, y, ring) => {
    let inside = false;
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [xa, ya] = ring[a], [xb, yb] = ring[b];
      if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside;
    }
    return inside;
  };
  function onLand(lat, lon) {
    const features = HTB.CONTOUR?.features;
    if (!features) return true;   // contour absent : l'API reste seule juge (zone de config/config.yaml)
    return features.some((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)
      .some((poly) => inRing(lon, lat, poly[0]) && !poly.slice(1).some((hole) => inRing(lon, lat, hole))));
  }

  HTB.projet = {
    get stations() { return P.stations; },
    get lines() { return P.lines; },
    isEmpty: () => !P.stations.length && !P.lines.length,
    station: (id) => P.stations.find((s) => s.id === id),
    line: (key) => P.lines.find((l) => l.key === key),
    lineId,
    onLand,

    addStation(lat, lon) {
      const id = `V${P.next.station++}`;
      P.stations.push({ id, name: `Nouveau poste ${id.slice(1)}`, lat: +lat.toFixed(5), lon: +lon.toFixed(5), physical: false });
      save();
      return id;
    },
    addLine(from, to, replaces = null) {
      if (!from || !to || from === to) return null;
      const key = `L${P.next.line++}`;
      P.lines.push({ key, from, to, physical: false, ...(replaces ? { replaces } : {}) });
      save();
      return key;
    },
    updateStation(id, patch) { Object.assign(HTB.projet.station(id) || {}, patch); save(); },
    updateLine(key, patch) {
      const l = HTB.projet.line(key);
      if (!l) return;
      Object.assign(l, patch);
      save();
    },
    /** Supprime un poste virtuel et les lignes qui le raccordent. */
    removeStation(id) {
      P.stations = P.stations.filter((s) => s.id !== id);
      P.lines = P.lines.filter((l) => l.from !== id && l.to !== id);
      save();
    },
    removeLine(key) { P.lines = P.lines.filter((l) => l.key !== key); save(); },
    /** Supprime tous les éléments encore virtuels ; les éléments physiques restent. */
    clearVirtual() {
      P.lines = P.lines.filter((l) => l.physical);
      const used = new Set(P.lines.flatMap((l) => [l.from, l.to]));
      P.stations = P.stations.filter((s) => s.physical || used.has(s.id));
      save();
    },
    /**
     * Rend un élément physique (ou à nouveau virtuel). Une ligne physique rend physiques ses postes virtuels ;
     * un poste redevenu virtuel rend virtuelles ses lignes, pour ne jamais laisser une ligne sans extrémité.
     */
    setPhysical(kind, id, physical) {
      if (kind === "station") {
        HTB.projet.station(id).physical = physical;
        if (!physical) P.lines.forEach((l) => { if (l.from === id || l.to === id) l.physical = false; });
      } else {
        const l = HTB.projet.line(id);
        l.physical = physical;
        if (physical) [l.from, l.to].forEach((s) => { const st = HTB.projet.station(s); if (st) st.physical = true; });
      }
      save();
    },
    /** Éléments pris en compte : tous en simulation, seulement les physiques sinon. */
    active(simulation) {
      const stations = P.stations.filter((s) => simulation || s.physical);
      const ids = new Set(stations.map((s) => s.id));
      const lines = P.lines.filter((l) => (simulation || l.physical) && (!l.from.startsWith("V") || ids.has(l.from)) && (!l.to.startsWith("V") || ids.has(l.to)));
      return { stations, lines, replaced: lines.filter((l) => l.replaces).map((l) => l.replaces) };
    },
    /** Fichier d'échange : le projet entier, relisible par importFile et par scripts/import_data.py. */
    toFile() {
      return JSON.stringify({ format: "htb-projet", version: 1, stations: P.stations, lines: P.lines.map(({ key, ...l }) => ({ ...l, line_id: lineId(l) })) }, null, 2);
    },
    importFile(text) {
      const f = JSON.parse(text);
      if (f.format !== "htb-projet" || !Array.isArray(f.stations) || !Array.isArray(f.lines)) throw new Error("ce fichier n'est pas un projet de réseau");
      const fresh = empty();
      fresh.stations = f.stations.map((s) => ({ id: String(s.id), name: String(s.name), lat: +s.lat, lon: +s.lon, physical: !!s.physical }));
      fresh.lines = f.lines.map((l, i) => ({ key: `L${i + 1}`, from: String(l.from), to: String(l.to), physical: !!l.physical, ...(l.replaces ? { replaces: String(l.replaces) } : {}) }));
      fresh.next = { station: Math.max(0, ...fresh.stations.map((s) => +s.id.slice(1) || 0)) + 1, line: fresh.lines.length + 1 };
      Object.assign(P, fresh);
      save();
    },
  };
})(window.HTB);
