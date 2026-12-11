// Moteur du mode démo : répond au contrat de l'API (/network, /state, /diff, /constraints, N-1)
// à partir des données fictives de demo-data.js, sans serveur ni base de données.
// En mode API, ces réponses viennent de FastAPI (src/api), qui s'appuie sur src/core.
window.HTB = window.HTB || {};
(function (HTB) {
  const D = HTB.DEMO;
  const { toMs } = HTB.time;
  const PRIORITY = { out_of_service: 3, degraded: 2, energized: 1 };

  function recordsFor(t) {
    return t < "2026" ? D.history : D.works;
  }

  // Historique : « end » est la première heure de retour en service (exclue). Programme de travaux (fichier
  // d'export) : « end » est la dernière heure consignée (incluse), comme dans lignes_dispo_prev et l'API.
  function active(record, ms, endIncluded = false) {
    if (toMs(record.start) > ms) return false;
    if (record.end === null) return true;
    return endIncluded ? ms <= toMs(record.end) : ms < toMs(record.end);
  }

  function lineState(lineId, t) {
    const ms = toMs(t);
    const hits = recordsFor(t).filter((r) => r.line_id === lineId && active(r, ms, t >= "2026"));
    if (!hits.length) return { state: "energized", source: t < "2026" ? "historical" : "forecast", record_id: null };
    hits.sort((a, b) => PRIORITY[b.state] - PRIORITY[a.state]);
    return { state: hits[0].state, source: t < "2026" ? "historical" : "forecast", record_id: hits[0].id, start: hits[0].start, end: hits[0].end, note: hits[0].note || null };
  }

  function state(t) {
    return {
      timestamp: t,
      source: t < "2026" ? "historical" : "forecast",
      stations: D.network.stations,
      lines: D.network.lines.map((l) => ({ ...l, ...lineState(l.id, t) })),
    };
  }

  function diff(t1, t2) {
    const a = new Map(state(t1).lines.map((l) => [l.id, l]));
    const changes = state(t2).lines
      .filter((l) => a.get(l.id).state !== l.state)
      .map((l) => ({ line_id: l.id, change: "changed", before: a.get(l.id), after: l }));
    return { t1, t2, changes };
  }

  function constraints(lineId) {
    return { line_id: lineId, constraints: D.constraints.filter((c) => c.line_id === lineId) };
  }

  // Analyse topologique N-1, même principe que src/core/n1.py : composante principale, postes isolés,
  // et pour chaque ligne restante, les postes qui seraient isolés si elle tombait.
  function components(stationIds, lines) {
    const adj = new Map(stationIds.map((s) => [s, []]));
    lines.forEach((l) => { adj.get(l.from)?.push(l.to); adj.get(l.to)?.push(l.from); });
    const seen = new Set(), out = [];
    for (const s of stationIds) {
      if (seen.has(s)) continue;
      const comp = [s], stack = [s];
      seen.add(s);
      while (stack.length) for (const n of adj.get(stack.pop())) if (!seen.has(n)) { seen.add(n); comp.push(n); stack.push(n); }
      out.push(comp);
    }
    return out;
  }
  const largest = (ids, lines) => new Set(components(ids, lines).sort((a, b) => b.length - a.length)[0] || []);

  // extra : projet de réseau (postes et lignes ajoutés virtuellement), {stations: [{id}], lines: [{id, from, to}]}.
  // Avec un projet, la réponse contient « reinforcement » : son effet, comme compare_risks de src/core/n1.py.
  function n1(t, virtualOutages, extra = null) {
    const result = analyse(t, virtualOutages, extra);
    if (extra && (extra.stations.length || extra.lines.length)) {
      const before = analyse(t, virtualOutages, null);
      const after = new Map(result.risks.map((r) => [r.line_id, new Set(r.isolated_stations)]));
      const removed = [], reduced = [];
      for (const r of before.risks) {
        const rest = after.get(r.line_id) || new Set();
        if (!rest.size) removed.push(r);
        else if (rest.size < r.isolated_stations.length) reduced.push({ line_id: r.line_id, isolated_stations: [...rest].sort(), no_longer_isolated: r.isolated_stations.filter((s) => !rest.has(s)) });
      }
      result.reinforcement = {
        reconnected_stations: before.isolated_stations.filter((s) => !result.isolated_stations.includes(s)),
        removed_risks: removed, reduced_risks: reduced, risks_before: before.risks.length, risks_after: result.risks.length,
      };
    }
    result.backup = backup(t, result);
    return result;
  }

  /** Capacités de reprise des postes isolés ou menacés : même règle que src/core/backup.py. */
  function backup(t, result) {
    const ids = new Set(result.isolated_stations);
    result.risks.forEach((r) => r.isolated_stations.forEach((s) => ids.add(s)));
    return [...ids].sort().map((s) => {
      const a = HTB.antennaInfo(s, t) || { load: null, limit: null, season: null };
      const deficit = a.load == null || a.limit == null ? null : Math.round(Math.max(0, a.load - a.limit) * 10) / 10;
      return { station: s, season: a.season, load_mw: a.load, limit_mw: a.limit, deficit_mw: deficit,
        status: deficit == null ? "inconnu" : deficit > 0 ? "secours partiel" : "secours complet" };
    });
  }

  function analyse(t, virtualOutages, extra) {
    const st = state(t);
    const ids = st.stations.map((s) => s.id).concat((extra?.stations || []).map((s) => s.id));
    const virtual = new Set(virtualOutages);
    const added = (extra?.lines || []).map((l) => ({ id: l.id, from: l.from, to: l.to, added: true }));
    const available = st.lines.filter((l) => l.state !== "out_of_service" && !virtual.has(l.id)).concat(added);
    const main = largest(ids, available);
    const risks = [];
    for (const l of available) {
      const rest = largest(ids, available.filter((x) => x.id !== l.id));
      const lost = [...main].filter((s) => !rest.has(s));
      if (lost.length) risks.push({ line_id: l.id, isolated_stations: lost.sort(), ...(l.added ? { added: true } : {}) });
    }
    return {
      isolated_stations: ids.filter((s) => !main.has(s)).sort(),
      already_open_lines: st.lines.filter((l) => l.state === "out_of_service" || virtual.has(l.id)).map((l) => l.id).sort(),
      risks: risks.sort((a, b) => b.isolated_stations.length - a.isolated_stations.length || a.line_id.localeCompare(b.line_id)),
    };
  }

  /** Transit moyen (MW) d'une ligne pour le mois et l'heure de t — données 2025. */
  function transit(lineId, t) {
    const d = new Date(toMs(t));
    const serie = D.transits_2025[lineId];
    return serie ? serie[d.getUTCMonth() * 24 + d.getUTCHours()] : null;
  }

  // ── Conflits du programme : deux travaux qui se recouvrent et qui, ensemble, isolent un poste
  //    qu'aucun n'isole seul (analyse topologique, comme src/core/n1.py) ─────────────────────────
  function conflicts() {
    const works = D.works.filter((w) => w.state === "out_of_service");
    const out = [];
    for (let i = 0; i < works.length; i++) for (let j = i + 1; j < works.length; j++) {
      const a = works[i], b = works[j];
      if (a.line_id === b.line_id) continue;
      const start = a.start > b.start ? a.start : b.start, end = a.end < b.end ? a.end : b.end;
      if (start >= end) continue;
      // Chaque paire est jugée seule sur le réseau complet : un poste que les deux chantiers isolent
      // ensemble, mais qu'aucun n'isole seul. Les autres chantiers du moment n'interviennent pas.
      const t = HTB.time.addHours(start, 1), saved = D.works;
      const isolatedWith = (ws) => { D.works = ws; try { return new Set(n1(t, []).isolated_stations); } finally { D.works = saved; } };
      const both = isolatedWith([a, b]), onlyA = isolatedWith([a]), onlyB = isolatedWith([b]);
      const isolated = [...both].filter((s) => !onlyA.has(s) && !onlyB.has(s));
      if (isolated.length) out.push({ start, end, works: [a.id, b.id], lines: [a.line_id, b.line_id], isolated_stations: isolated.sort() });
    }
    return out;
  }

  /** Épisodes de coupure d'une période, avec les postes isolés à leur début : même règle que src/core/events.py. */
  function events(period) {
    const hist = period === "historical";
    return (hist ? D.history : D.works)
      .filter((r) => r.state === "out_of_service")
      // Historique : « end » est la première heure rétablie ; programme : la dernière heure consignée.
      .map((r) => ({ line_id: r.line_id, start: r.start, end: r.end === null ? null : hist ? HTB.time.addHours(r.end, -1) : r.end }))
      .sort((a, b) => a.start.localeCompare(b.start) || a.line_id.localeCompare(b.line_id))
      .map((e) => ({ ...e, hours: e.end ? (toMs(e.end) - toMs(e.start)) / 3600000 + 1 : null, isolated_stations: n1(e.start, []).isolated_stations }));
  }

  /**
   * Tableau de bord d'une période : même calcul que src/core/dashboard.py. L'état ne change qu'au début
   * ou à la fin d'une coupure : analyse N-1 une fois par intervalle (et par mois), pondérée par sa durée.
   */
  function dashboard(period, from = null, to = null) {
    const H = 3600000, [p0, p1] = D.periods[period];
    const a0 = from ? HTB.time.floorHour(HTB.time.clamp(from, p0, p1)) : p0, b0 = to ? HTB.time.floorHour(HTB.time.clamp(to, a0, p1)) : p1;
    const start = toMs(a0), stop = toMs(b0) + H;
    // Coupures tronquées à la période : seules leurs heures dans [début, fin] comptent.
    const eps = events(period)
      .map((e) => ({ ...e, s: Math.max(toMs(e.start), start), e: Math.min(e.end === null ? stop - H : toMs(e.end), stop - H) }))
      .filter((e) => e.s <= e.e)
      .map((e) => ({ ...e, start: HTB.time.fromMs(e.s), end: HTB.time.fromMs(e.e), hours: (e.e - e.s) / H + 1 }));
    const cuts = new Set([start, stop]);
    const y0 = new Date(start).getUTCFullYear();
    for (let m = 1; m < 12; m++) { const t = Date.UTC(y0, m, 1); if (t > start && t < stop) cuts.add(t); }
    eps.forEach((e) => [e.s, e.e + H].forEach((t) => { if (t > start && t < stop) cuts.add(t); }));
    const pts = [...cuts].sort((x, y) => x - y);
    const monthly = {}, stH = {}, stRuns = {}, crit = {};
    const mois = (ms) => HTB.time.fromMs(ms).slice(0, 7);
    const M = (k) => (monthly[k] ||= { line_hours_out: 0, hours_with_outage: 0, hours_with_isolation: 0, episodes: 0 });
    let hoursOut = 0, hoursIso = 0, critH = 0, peak = [0, null], prev = new Set();
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], hours = Math.round((pts[i + 1] - a) / H);
      const active = eps.filter((e) => e.s <= a && a <= e.e).length;
      const r = analyse(HTB.time.fromMs(a), [], null), iso = new Set(r.isolated_stations), m = M(mois(a));
      m.line_hours_out += hours * active;
      if (active) { hoursOut += hours; m.hours_with_outage += hours; }
      if (iso.size) { hoursIso += hours; m.hours_with_isolation += hours; }
      iso.forEach((s) => { stH[s] = (stH[s] || 0) + hours; if (!prev.has(s)) stRuns[s] = (stRuns[s] || 0) + 1; });
      critH += hours * r.risks.length;
      r.risks.forEach((k) => { crit[k.line_id] = (crit[k.line_id] || 0) + hours; });
      if (active > peak[0]) peak = [active, HTB.time.fromMs(a)];
      prev = iso;
    }
    const lines = {};
    eps.forEach((e) => {
      M(mois(e.s)).episodes += 1;
      const l = (lines[e.line_id] ||= { episodes: 0, hours: 0, longest_h: 0, longest_start: null });
      l.episodes += 1; l.hours += e.hours;
      if (e.hours > l.longest_h) { l.longest_h = e.hours; l.longest_start = e.start; }
    });
    const total = Math.round((stop - start) / H), sum = eps.reduce((s, e) => s + e.hours, 0);
    const byDesc = (k) => (x, y) => y[k] - x[k] || (x.line_id || x.station).localeCompare(y.line_id || y.station);
    return {
      start: a0, end: b0, hours: total, weeks: weeksIn(y0, start, stop).length,
      kpis: { episodes: eps.length, line_hours_out: sum, mean_episode_h: eps.length ? Math.round((sum / eps.length) * 10) / 10 : 0,
        hours_with_outage: hoursOut, hours_with_isolation: hoursIso, stations_isolated: Object.keys(stH).length,
        max_simultaneous: peak[0], max_simultaneous_at: peak[1], mean_critical_lines: Math.round((critH / total) * 10) / 10 },
      monthly: Object.keys(monthly).sort().map((k) => ({ month: k, ...monthly[k] })),
      lines: Object.entries(lines).map(([line_id, v]) => ({ line_id, ...v })).sort(byDesc("hours")),
      stations: Object.entries(stH).map(([station, h]) => ({ station, hours_isolated: h, times_isolated: stRuns[station] })).sort(byDesc("hours_isolated")),
      critical_lines: Object.entries(crit).map(([line_id, h]) => ({ line_id, hours_critical: h })).sort(byDesc("hours_critical")),
      backup: backupDeficits(y0, weeksIn(y0, start, stop)),
    };
  }

  /** Semaines (0 à 51) de l'année qui recoupent [start, stop[ (millisecondes). */
  function weeksIn(year, start, stop) {
    const out = [];
    for (let w = 0; w < 52; w++) { const a = Date.UTC(year, 0, 1 + 7 * w); if (a + 7 * 86400000 > start && a < stop) out.push(w); }
    return out;
  }

  /** Postes dont la charge hebdomadaire dépasse la limite de reprise N-2 de la saison (hiver : 1-3 et 10-12). */
  function backupDeficits(year, semaines) {
    const winter = [1, 2, 3, 10, 11, 12], out = [], garde = new Set(semaines);
    for (const [station, d] of Object.entries(D.antenna_stations)) {
      let weeks = 0, worst = [0, null];
      (d.weekly_load || []).slice(0, 52).forEach((load, w) => {
        if (!garde.has(w)) return;
        const month = new Date(Date.UTC(year, 0, 1 + 7 * w + 3)).getUTCMonth() + 1;
        const limit = winter.includes(month) ? d.winter_limit : d.summer_limit;
        if (load == null || limit == null || load <= limit) return;
        weeks += 1;
        if (load - limit > worst[0]) worst = [Math.round((load - limit) * 10) / 10, w + 1];
      });
      if (weeks) out.push({ station, weeks_deficit: weeks, max_deficit_mw: worst[0], week_of_max: worst[1] });
    }
    return out.sort((x, y) => y.weeks_deficit - x.weeks_deficit || y.max_deficit_mw - x.max_deficit_mw || x.station.localeCompare(y.station));
  }

  /** Remplace le programme prévisionnel par un fichier d'export (CSV evenements_prev ou JSON). */
  function importWorks(text, fileName) {
    let rows;
    if (/\.json$/i.test(fileName)) {
      const data = JSON.parse(text);
      rows = Array.isArray(data) ? data : data.travaux || data.works;
    } else {
      const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
      const head = lines[0].split(/[;,]/).map((h) => h.trim());
      rows = lines.slice(1).map((l) => Object.fromEntries(l.split(/[;,]/).map((v, i) => [head[i], v.trim()])));
    }
    const known = new Set(D.network.lines.map((l) => l.id));
    const errors = [], works = [];
    rows.forEach((r, i) => {
      const line = r.name || r.line_id || r.ouvrage, start = r.outage_begin || r.start || r.debut, end = r.outage_end || r.end || r.fin;
      if (!known.has(line)) return errors.push(`ligne ${i + 2} : ouvrage inconnu « ${line} »`);
      const s = String(start).replace(" ", "T"), e = String(end).replace(" ", "T");
      if (isNaN(toMs(s)) || isNaN(toMs(e)) || e <= s) return errors.push(`ligne ${i + 2} : dates invalides`);
      works.push({ id: r.id || `W-${String(works.length + 1).padStart(3, "0")}`, line_id: line, state: "out_of_service", start: s.slice(0, 19), end: e.slice(0, 19), duration_h: (toMs(e) - toMs(s)) / 3600000 });
    });
    if (errors.length) throw new Error(errors.slice(0, 8).join(" ; "));
    if (!works.length) throw new Error("le fichier ne contient aucun travaux");
    D.works = works;
    return works.length;
  }

  // ── Météo (archive 2025, embarquée) et capacité dynamique ────────────────────────────────────
  // Bilan thermique simplifié : I² ∝ (Tc − Ta)(h0 + h1·√v), rapporté aux conditions de référence
  // (30 °C, 0,6 m/s), borné à [0,7 ; 1,5]. Facteur relatif : le jeu de données ne donne pas les capacités.
  // Paramètres de display.meteo (config/config.yaml) : configuration chargée par l'interface, sinon la copie démo.
  const meteoCfg = () => (HTB.CONFIG || HTB.DEMO_CONFIG).meteo;
  /**
   * Capacité dynamique relative : bilan thermique simplifié, vent PRUDENT (design_wind_ms) et non le vent
   * maximal du jour, qui surestimerait le refroidissement du conducteur. Seule la température de l'air varie.
   */
  function capacityFactor(temp) {
    const c = meteoCfg(), h = (v) => 1 + 1.5 * Math.sqrt(v);
    const ref = (c.conductor_max_c - c.reference_air_c) * h(c.reference_wind_ms);
    const f = Math.sqrt(Math.max(0, (c.conductor_max_c - temp) * h(c.design_wind_ms)) / ref);
    return Math.min(c.factor_max, Math.max(c.factor_min, f));
  }
  function meteoDay(lineId, day) {
    const M = HTB.METEO;
    const i = M ? M.days.indexOf(day) : -1;
    const s = i >= 0 && M.lines[lineId];
    if (!s) return null;
    const [temp, wind, gust, code] = [s[0][i], s[1][i], s[2][i], s[3][i]];
    const risks = [];
    if (code >= 95) risks.push("orage");
    const c = meteoCfg();
    if (gust >= c.gust_alert_kmh) risks.push("vent_fort");
    if (temp >= c.heat_alert_mean_c) risks.push("chaleur");
    return { line_id: lineId, temperature: temp, wind, gust, storm: code >= 95, factor: Math.round(capacityFactor(temp) * 100) / 100, risks };
  }
  function meteo(t) {
    const day = t.slice(0, 10);
    const lines = D.network.lines.map((l) => meteoDay(l.id, day)).filter(Boolean);
    if (!lines.length) return { available: false, message: "Météo disponible sur l'historique 2025 (archive) ; aucune prévision pour 2027.", lines: [] };
    const next = [];
    for (let k = 0; k < 7; k++) {
      const d = HTB.time.addHours(day + "T12:00:00", 24 * k).slice(0, 10);
      const ls = D.network.lines.map((l) => meteoDay(l.id, d)).filter(Boolean);
      if (ls.length) next.push({ day: d, storm: ls.filter((x) => x.risks.includes("orage")).length, wind: ls.filter((x) => x.risks.includes("vent_fort")).length, factor: Math.round((ls.reduce((s, x) => s + x.factor, 0) / ls.length) * 100) / 100 });
    }
    return { available: true, source: HTB.METEO.source, lines, next };
  }

  HTB.demoEngine = {
    state, diff, constraints, n1, transit, conflicts, events, dashboard, importWorks, meteo,
    works: () => D.works.filter((w) => w.state === "out_of_service"),
    periods: () => D.periods,
    network: () => D.network, config: () => HTB.DEMO_CONFIG, antenna: (id) => D.antenna_stations[id] || null,
  };
})(window.HTB);
