// Accès aux données de l'interface. Deux modes :
//  - démo (par défaut) : données fictives de demo-data.js, aucun serveur nécessaire ;
//  - API : ajouter ?api=http://127.0.0.1:8000 à l'adresse de la page pour interroger FastAPI.
window.HTB = window.HTB || {};
(function (HTB) {
  const base = new URLSearchParams(location.search).get("api");
  const E = HTB.demoEngine;

  async function get(path) {
    const r = await fetch(base.replace(/\/$/, "") + path);
    if (!r.ok) {
      // Message de l'API (champ detail de FastAPI) s'il existe : il dit ce qui est refusé.
      const detail = await r.json().then((b) => (typeof b.detail === "string" ? b.detail : null), () => null);
      const err = new Error(detail || `${path.split("?")[0]} : erreur ${r.status}`);
      err.status = r.status;
      throw err;
    }
    return r.json();
  }
  const q = encodeURIComponent;
  let antennaCache = null; // mode API : réponse de /antenna, chargée une fois au démarrage
  let capacityCache = {};   // mode API : capacités d'accueil (open data EDF Corse), chargées au démarrage

  /** Transit de chaque ligne en mode démo : {line_id: MW}, sans les lignes sans valeur. */
  function demoTransits(t) {
    const out = {};
    for (const l of E.network().lines) {
      const v = E.transit(l.id, t);
      if (v != null) out[l.id] = v;
    }
    return out;
  }

  /** Paramètres de la simulation pour /n1 et /export/word : lignes consignées, lignes et postes ajoutés. */
  function simulationQuery(virtual, projet) {
    let s = virtual.length ? `&line_ids=${q(virtual.join(","))}` : "";
    if (projet?.lines.length) s += `&added_lines=${q(projet.lines.map((l) => `${l.from}-${l.to}`).join(","))}`;
    if (projet?.stations.length) s += `&added_stations=${q(JSON.stringify(projet.stations.map(({ id, name, lat, lon }) => ({ id, name, lat, lon }))))}`;
    return s;
  }
  const demoProjet = (p) => (p ? { stations: p.stations, lines: p.lines.map((l) => ({ id: HTB.projet.lineId(l), from: l.from, to: l.to })) } : null);

  HTB.api = {
    mode: base ? "api" : "demo",
    config: () => (base ? get("/config") : Promise.resolve(E.config())),
    network: () => (base ? get("/network") : Promise.resolve(E.network())),
    state: (t) => (base ? get(`/state?t=${q(t)}`) : Promise.resolve(E.state(t))),
    diff: (t1, t2) => (base ? get(`/diff?t1=${q(t1)}&t2=${q(t2)}`) : Promise.resolve(E.diff(t1, t2))),
    constraints: (id) => (base ? get(`/constraints/${q(id)}`) : Promise.resolve(E.constraints(id))),
    /** Analyse N-1 avec les lignes consignées virtuellement et le projet actif ({stations, lines} de HTB.projet.active). */
    n1: (t, virtual, projet = null) => (base ? get(`/n1?t=${q(t)}${simulationQuery(virtual, projet)}`) : Promise.resolve(E.n1(t, virtual, demoProjet(projet)))),
    /** Adresse du document Word produit par l'API (python-docx), ou null en mode démo. Avec la simulation et le projet. */
    wordUrl: (t, virtual = [], projet = null) => (base ? `${base.replace(/\/$/, "")}/export/word?t=${q(t)}${simulationQuery(virtual, projet)}` : null),
    /** Transits de l'instant : {line_id: MW}. API : valeur de l'heure ; démo : moyenne du mois et de l'heure. */
    transits: (t) => (base ? get(`/transits?t=${q(t)}`).then((r) => r.transits) : Promise.resolve(demoTransits(t))),
    /** Épisodes de coupure d'une période (« historical » ou « forecast ») : repères du curseur temporel. */
    events: (period) => (base ? get(`/events?period=${q(period)}`).then((r) => r.events) : Promise.resolve(E.events(period))),
    /** Tableau de bord d'une période (« historical » ou « forecast »), limité à [start, end] si donnés. */
    dashboard: (period, start = null, end = null) => (base
      ? get(`/dashboard?period=${q(period)}${start ? `&start=${q(start)}` : ""}${end ? `&end=${q(end)}` : ""}`)
      : Promise.resolve(E.dashboard(period, start, end))),
    /** Classeur Excel du tableau de bord (mode API, src/exports/dashboard_xlsx.py) ; null en mode démo. */
    dashboardXlsxUrl: (period, start, end) => (base ? `${base.replace(/\/$/, "")}/export/dashboard?period=${q(period)}&start=${q(start)}&end=${q(end)}` : null),
    /** À appeler une fois au démarrage, avant antenna(). */
    loadAntenna: async () => { if (base) antennaCache = await get("/antenna"); },
    /** Capacités d'accueil des postes sources (open data EDF Corse). Mode démo : aucune. */
    loadCapacities: async () => { if (base) capacityCache = await get("/capacities").catch(() => ({})); },
    capacity: (id) => capacityCache[id] || null,
    antenna: (id) => (base ? (antennaCache && antennaCache[id]) || null : E.antenna(id)),
    // Calculs de l'interface, sur les données de démonstration (pas encore de route d'API) :
    // conflits du programme, import d'un programme, météo embarquée.
    conflicts: () => E.conflicts(),
    works: () => E.works(),
    importWorks: (text, name) => E.importWorks(text, name),
    meteo: (t) => E.meteo(t),
    periods: () => E.periods(),
  };
})(window.HTB);
