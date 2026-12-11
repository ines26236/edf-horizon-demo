// Page « Statistiques » : ce que disent les données d'une période (historique 2025 ou programme 2027) :
// coupures, temps passé avec un poste isolé, postes et lignes les plus exposés, déficits de reprise N-2.
// Le curseur à deux poignées limite l'étude à une période (début et fin) ; l'export suit cette période.
window.HTB = window.HTB || {};
window.HTB.pages = window.HTB.pages || {};
(function (HTB) {
  const { api, time, esc, icon: ic } = HTB;
  const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const nf = (v, d = 0) => Number(v).toLocaleString("fr-FR", { maximumFractionDigits: d });

  HTB.pages.tableau = function (root, ctx) {
    const { config, network } = ctx;
    const nom = (id) => network.stations.find((s) => s.id === id)?.name || id;
    const ligne = (id) => { const l = network.lines.find((x) => x.id === id); return l ? `${nom(l.from)} — ${nom(l.to)}${l.circuit ? ` (${l.circuit})` : ""}` : id; };
    let period = ctx.t < "2026" ? "historical" : "forecast", seq = 0, data = null;
    let [debut, fin] = [null, null]; // bornes choisies au curseur ; null : toute la période
    const V = { temps: "jour", classement: "lignes" };   // ce que montrent les deux blocs

    root.innerHTML = `<div class="rs-page rs-tableau">
      <div class="rs-entete-page"><div><h2>Statistiques</h2><p id="sous-titre"></p></div>
        <div class="rs-segment" id="periode" role="group" aria-label="Période">
          <button type="button" data-p="historical">Historique 2025</button><button type="button" data-p="forecast">Prévisionnel 2027</button></div></div>
      <section class="card tb-periode" aria-label="Période étudiée">
        <div class="tb-periode-tete"><span class="etq" title="Faites glisser les deux poignées : début et fin de la période (heures incluses)">Période étudiée</span>
          <div class="tb-actions"><button type="button" class="rs-bouton" id="toute">Toute l'année</button>
            <button type="button" class="rs-bouton primaire" id="exporter" title="Exporter les statistiques de la période choisie">${ic("download", 16)}<span></span></button></div></div>
        <div id="curseur"></div></section>
      <section class="card tb-bande" aria-label="Chiffres clés de la période">
        <div class="tb-chiffres" id="tuiles"></div>
        <p class="tb-faits" id="retenir"></p>
      </section>
      <section class="card tb-carte">
        <div class="tb-carte-tete"><h3>Dans le temps</h3>
          <div class="rs-segment" id="vue-temps" role="group" aria-label="Échelle"><button type="button" data-v="jour">Par jour</button><button type="button" data-v="mois">Par mois</button></div>
          <div class="tb-legende"><span><i class="tb-c-coupure"></i>ligne coupée</span><span><i class="tb-c-isole"></i>poste isolé</span></div></div>
        <div class="tb-calendrier" id="calendrier"></div>
        <div class="tb-graphe" id="graphe" hidden></div>
      </section>
      <section class="card tb-carte">
        <div class="tb-carte-tete"><h3>Classements</h3>
          <div class="rs-segment" id="vue-classement" role="group" aria-label="Classement">
            <button type="button" data-v="lignes">Lignes coupées</button><button type="button" data-v="postes">Postes isolés</button><button type="button" data-v="critiques">Lignes critiques</button><button type="button" data-v="reprise">Reprise N-2</button></div></div>
        <p class="tb-note" id="classement-note"></p>
        <div id="classement"></div>
      </section></div>`;
    const $ = (s) => root.querySelector(s);
    const voir = (t) => { ctx.t = t; location.hash = "#/reseau"; };
    $("#exporter span").textContent = "Exporter (Excel)";
    const curseur = HTB.periodSlider($("#curseur"), {
      onPick: voir,
      onRange: (a, b) => { debut = a; fin = b; charger(); },
      lineLabel: ligne, stationName: nom,
    });

    /** Tableau à barres horizontales : une valeur par ligne, la barre proportionnelle au maximum. */
    function table(rows, cols, max) {
      if (!rows.length) return `<p class="tb-vide">Aucun cas sur la période.</p>`;
      return `<table class="tb-table"><thead><tr>${cols.map((c) => `<th${c.num ? ' class="num"' : ""}>${esc(c.titre)}</th>`).join("")}</tr></thead><tbody>
        ${rows.map((r, i) => `<tr${r.t ? ` data-t="${esc(r.t)}" tabindex="0" title="Voir sur la carte"` : ""}>${cols.map((c, j) => j === 0
          ? `<td><span class="tb-rang">${i + 1}</span>${esc(c.format(r))}${r.t ? ic("chevron-right", 14, "tb-voir") : ""}</td>` : c.barre
          ? `<td class="tb-barre-cell"><span class="tb-barre" style="width:${Math.max(2, (r[c.cle] / max) * 100)}%"></span><b>${esc(c.format(r))}</b></td>`
          : `<td${c.num ? ' class="num"' : ""}>${esc(c.format(r))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    }

    /**
     * Barres emboîtées par mois, un seul axe (heures) : la barre large et claire compte les heures avec au
     * moins une ligne coupée, la barre étroite et vive, dedans, celles avec un poste isolé (elles en font
     * partie). La valeur « poste isolé » est écrite sur chaque mois ; le mois le plus exposé est marqué.
     */
    function graphe(monthly) {
      const W = 960, Hh = 200, pad = { l: 44, r: 8, t: 18, b: 26 };
      const max = Math.max(24, ...monthly.map((m) => m.hours_with_outage));
      const pas = [24, 48, 100, 200, 250, 500].find((p) => max / p <= 5) || 1000;
      const top = Math.ceil(max / pas) * pas, y = (v) => pad.t + (1 - v / top) * (Hh - pad.t - pad.b);
      const bw = (W - pad.l - pad.r) / monthly.length, large = Math.min(46, bw - 14), etroite = Math.max(8, large * 0.42);
      const pire = monthly.reduce((a, m) => (m.hours_with_isolation > a.hours_with_isolation ? m : a), monthly[0] || { hours_with_isolation: 0 });
      const grille = [];
      for (let v = 0; v <= top; v += pas) grille.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="tb-grille-ligne"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" class="tb-axe">${nf(v)} h</text>`);
      const barres = monthly.map((m, i) => {
        const cx = pad.l + i * bw + bw / 2, mois = MOIS[+m.month.slice(5) - 1], iso = m.hours_with_isolation, max = pire === m && iso > 0;
        return `<g class="tb-mois${max ? " pire" : ""}" data-i="${i}">
          ${m.hours_with_outage > 0 ? `<rect class="tb-b-coupure" x="${cx - large / 2}" y="${y(m.hours_with_outage)}" width="${large}" height="${y(0) - y(m.hours_with_outage)}" rx="4"/>` : ""}
          ${iso > 0 ? `<rect class="tb-b-isole" x="${cx - etroite / 2}" y="${y(iso)}" width="${etroite}" height="${y(0) - y(iso)}" rx="3"/>
            <text x="${cx}" y="${y(iso) - 5}" text-anchor="middle" class="tb-valeur">${nf(iso)} h</text>` : ""}
          <rect class="tb-cible" x="${pad.l + i * bw}" y="${pad.t}" width="${bw}" height="${Hh - pad.t - pad.b}" fill="transparent"/>
          <text x="${cx}" y="${Hh - 8}" text-anchor="middle" class="tb-axe${max ? " fort" : ""}">${mois}</text></g>`;
      }).join("");
      $("#graphe").innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Heures par mois avec une ligne coupée, dont heures avec un poste isolé">${grille.join("")}${barres}</svg><div class="tb-bulle" hidden></div>`;
      const bulle = $("#graphe .tb-bulle");
      $("#graphe svg").querySelectorAll(".tb-mois").forEach((g) => {
        g.onmouseenter = () => {
          const m = monthly[+g.dataset.i], [an, mo] = m.month.split("-");
          bulle.innerHTML = `<b>${MOIS[+mo - 1]} ${an}</b><span>${nf(m.hours_with_outage)} h avec au moins une ligne coupée</span><span>dont ${nf(m.hours_with_isolation)} h avec un poste isolé</span><span>${nf(m.episodes)} coupure(s) commencée(s), ${nf(m.line_hours_out)} heures-lignes</span>`;
          bulle.hidden = false;
          const R = $("#graphe").getBoundingClientRect(), r = g.querySelector(".tb-cible").getBoundingClientRect();
          bulle.style.left = `${Math.min(R.width - 240, Math.max(0, r.left - R.left + r.width / 2 - 120))}px`;
        };
        g.onmouseleave = () => { bulle.hidden = true; };
      });
    }

    /**
     * Calendrier de la période : une case par jour, une colonne par semaine (lundi en haut). Mise en forme des
     * épisodes de coupure fournis par l'API (/events) : nombre de lignes coupées ce jour-là (teinte), et point
     * rouge si l'un des épisodes en cours isole un poste. Les jours hors de la période étudiée sont estompés.
     */
    const JOUR = 86400000, evCache = {};
    const evenements = (p) => (evCache[p] ||= api.events(p).catch(() => []));
    async function calendrier(d, s) {
      const ev = await evenements(period);
      if (s !== seq || !root.isConnected) return;
      const [pa, pb] = api.periods()[period];
      const j0 = Date.UTC(+pa.slice(0, 4), +pa.slice(5, 7) - 1, +pa.slice(8, 10)), j1 = Date.UTC(+pb.slice(0, 4), +pb.slice(5, 7) - 1, +pb.slice(8, 10));
      const n = Math.round((j1 - j0) / JOUR) + 1, jours = Array.from({ length: n }, () => ({ lignes: new Set(), isoles: new Set() }));
      const ms = (t) => Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13) || 0);
      for (const e of ev) {
        const a = Math.max(0, Math.floor((ms(e.start) - j0) / JOUR)), b = Math.min(n - 1, Math.floor((ms(e.end) - 1 - j0) / JOUR));
        for (let i = a; i <= b; i++) { jours[i].lignes.add(e.line_id); (e.isolated_stations || []).forEach((x) => jours[i].isoles.add(x)); }
      }
      const decal = (new Date(j0).getUTCDay() + 6) % 7, semaines = Math.ceil((n + decal) / 7), C = 15, G = 3, L = 22, T = 18;
      const dansPeriode = (i) => { const t = j0 + i * JOUR; return t + JOUR > ms(d.start) && t <= ms(d.end); };
      const iso = (i) => new Date(j0 + i * JOUR).toISOString().slice(0, 10);
      let cases = "", mois = "", dernier = -1;
      for (let i = 0; i < n; i++) {
        const col = Math.floor((i + decal) / 7), row = (i + decal) % 7, x = L + col * (C + G), y = T + row * (C + G), j = jours[i], dt = new Date(j0 + i * JOUR);
        if (dt.getUTCMonth() !== dernier && dt.getUTCDate() <= 7) { dernier = dt.getUTCMonth(); mois += `<text x="${x}" y="11" class="tb-axe">${MOIS[dernier]}</text>`; }
        cases += `<rect class="tb-jour ${j.isoles.size ? "isole" : j.lignes.size ? "coupure" : ""}${dansPeriode(i) ? "" : " hors"}" data-i="${i}" x="${x}" y="${y}" width="${C}" height="${C}" rx="3"/>`;
      }
      const W = L + semaines * (C + G), Hc = T + 7 * (C + G);
      $("#calendrier").innerHTML = `<svg viewBox="0 0 ${W} ${Hc}" style="max-width:${W * 1.2}px" role="img" aria-label="Calendrier des lignes coupées et des postes isolés, jour par jour">${mois}
        ${[["L", 0], ["J", 3], ["D", 6]].map(([l, r]) => `<text x="${L - 7}" y="${T + r * (C + G) + 11.5}" text-anchor="end" class="tb-axe">${l}</text>`).join("")}${cases}</svg><div class="tb-bulle" hidden></div>`;
      const bulle = $("#calendrier .tb-bulle"), svg = $("#calendrier svg");
      svg.onmousemove = (e) => {
        const g = e.target.closest(".tb-jour");
        if (!g) { bulle.hidden = true; return; }
        const i = +g.dataset.i, j = jours[i];
        bulle.innerHTML = `<b>${new Date(j0 + i * JOUR).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</b>
          <span>${j.lignes.size ? `${j.lignes.size} ligne${j.lignes.size > 1 ? "s" : ""} coupée${j.lignes.size > 1 ? "s" : ""} : ${[...j.lignes].map(ligne).map(esc).join(", ")}` : "Aucune ligne coupée"}</span>
          ${j.isoles.size ? `<span class="iso">Poste${j.isoles.size > 1 ? "s" : ""} isolé${j.isoles.size > 1 ? "s" : ""} : ${[...j.isoles].map(nom).map(esc).join(", ")}</span>` : ""}`;
        bulle.hidden = false;
        const R = $("#calendrier").getBoundingClientRect(), r = g.getBoundingClientRect();
        bulle.style.left = `${Math.min(R.width - 280, Math.max(0, r.left - R.left - 130))}px`;
        bulle.style.top = `${r.bottom - R.top + 6}px`;
      };
      svg.onmouseleave = () => { bulle.hidden = true; };
      svg.onclick = (e) => { const g = e.target.closest(".tb-jour"); if (g) voir(`${iso(+g.dataset.i)}T12:00:00`); };
    }

    /** Trois faits marquants sur une ligne : simple lecture des chiffres du tableau de bord. */
    function retenir(d) {
      const faits = [];
      const pire = d.monthly.reduce((a, m) => (m.hours_with_isolation > (a?.hours_with_isolation || 0) ? m : a), null);
      if (pire) faits.push(`Mois le plus exposé <b>${MOIS[+pire.month.slice(5) - 1]}</b>`);
      if (d.stations[0]) faits.push(`Poste le plus touché <b>${esc(nom(d.stations[0].station))}</b>`);
      if (d.lines[0]) faits.push(`Ligne la plus coupée <b>${esc(ligne(d.lines[0].line_id))}</b>`);
      $("#retenir").innerHTML = faits.map((f) => `<span>${f}</span>`).join("");
      $("#retenir").hidden = !faits.length;
    }

    /** Le bloc « Dans le temps » montre le calendrier ou le graphique mensuel ; « Classements », un tableau. */
    function vues() {
      root.querySelectorAll("#vue-temps button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === V.temps)));
      $("#calendrier").hidden = V.temps !== "jour";
      $("#graphe").hidden = V.temps !== "mois";
      root.querySelectorAll("#vue-classement button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === V.classement)));
      if (!data) return;
      const d = data, top = (x) => x.slice(0, 8);
      const C = {
        lignes: () => ["Cliquer une ligne ouvre la carte au début de sa plus longue coupure.", table(top(d.lines).map((l) => ({ ...l, t: l.longest_start })), [
          { titre: "Ligne", format: (r) => ligne(r.line_id) },
          { titre: "Coupures", num: true, format: (r) => nf(r.episodes) },
          { titre: "Heures coupée", barre: true, cle: "hours", format: (r) => `${nf(r.hours)} h` },
          { titre: "Plus longue", num: true, format: (r) => `${nf(r.longest_h)} h` },
        ], d.lines[0]?.hours || 1)],
        postes: () => ["Postes qui n'étaient plus reliés au réseau principal.", table(top(d.stations), [
          { titre: "Poste", format: (r) => nom(r.station) },
          { titre: "Fois", num: true, format: (r) => nf(r.times_isolated) },
          { titre: "Heures isolé", barre: true, cle: "hours_isolated", format: (r) => `${nf(r.hours_isolated)} h` },
        ], d.stations[0]?.hours_isolated || 1)],
        critiques: () => ["Heures pendant lesquelles la perte de la ligne isolerait un poste. Les lignes d'un poste en antenne sont critiques en permanence.", table(top(d.critical_lines), [
          { titre: "Ligne", format: (r) => ligne(r.line_id) },
          { titre: "Heures critique", barre: true, cle: "hours_critical", format: (r) => `${nf(r.hours_critical)} h · ${nf((r.hours_critical / d.hours) * 100)} %` },
        ], d.hours)],
        reprise: () => ["Semaines où la charge du poste dépasse sa limite de reprise de la saison (hiver ou été).", table(top(d.backup), [
          { titre: "Poste", format: (r) => nom(r.station) },
          { titre: "Semaines en déficit", barre: true, cle: "weeks_deficit", format: (r) => `${nf(r.weeks_deficit)} / ${nf(d.weeks)}` },
          { titre: "Déficit max.", num: true, format: (r) => `${nf(r.max_deficit_mw, 1)} ${config.units.power} (sem. ${r.week_of_max})` },
        ], d.weeks || 1)],
      };
      const [note, html] = C[V.classement]();
      $("#classement-note").textContent = note;
      $("#classement").innerHTML = html;
      root.querySelectorAll("#classement [data-t]").forEach((el) => {
        el.onclick = () => voir(el.dataset.t);
        el.onkeydown = (e) => { if (e.key === "Enter") voir(el.dataset.t); };
      });
    }
    $("#vue-temps").onclick = (e) => { const v = e.target.closest("[data-v]")?.dataset.v; if (v) { V.temps = v; vues(); } };
    $("#vue-classement").onclick = (e) => { const v = e.target.closest("[data-v]")?.dataset.v; if (v) { V.classement = v; vues(); } };

    async function charger() {
      const s = ++seq;
      root.querySelectorAll("#periode button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === period)));
      curseur.setRange(period, debut, fin);
      $("#toute").disabled = !debut && !fin;
      let d;
      try { d = await api.dashboard(period, debut, fin); } catch (err) {
        if (s === seq) $("#tuiles").innerHTML = `<p class="tb-vide" role="alert">${esc(err.message)}</p>`;
        return;
      }
      if (s !== seq || !root.isConnected) return;
      data = { ...d, period };
      const k = d.kpis, pct = (h) => `${nf((h / d.hours) * 100)} % du temps`;
      $("#sous-titre").textContent = `${period === "historical" ? "Historique des consignations" : "Programme prévisionnel des travaux"} · du ${time.label(d.start)} au ${time.label(d.end)} · ${api.mode === "api" ? "calculé par l'API" : "mode démo"}`;
      const chiffre = (titre, valeur, detail, alerte = false) => `<div class="tb-chiffre${alerte ? " alerte" : ""}"><span>${esc(titre)}</span><b>${valeur}</b><small>${esc(detail)}</small></div>`;
      $("#tuiles").innerHTML = [
        chiffre("Temps avec un poste isolé", `${nf(k.hours_with_isolation)} h`, pct(k.hours_with_isolation), k.hours_with_isolation > 0),
        chiffre("Postes isolés au moins une fois", `${nf(k.stations_isolated)}<i> / ${nf(network.stations.length)}</i>`, "postes du réseau"),
        chiffre("Coupures de lignes", nf(k.episodes), `${nf(k.mean_episode_h, 1)} h en moyenne`),
        chiffre("Lignes critiques", nf(k.mean_critical_lines, 1), "en moyenne sur la période"),
      ].join("");
      retenir(d);
      graphe(d.monthly);
      calendrier(d, s);
      vues();
    }
    $("#periode").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b && b.dataset.p !== period) { period = b.dataset.p; debut = fin = null; charger(); } };
    $("#toute").onclick = () => { if (debut || fin) { debut = fin = null; charger(); } };
    // Export de la période choisie : classeur Excel de l'API, ou CSV composé dans le navigateur en mode démo.
    $("#exporter").onclick = () => {
      if (!data) return;
      const url = api.dashboardXlsxUrl(period, data.start, data.end);
      if (url) location.href = url;
      else HTB.exports.dashboardXlsx(data, { nom, ligne, power: config.units.power });
    };
    charger();
    return () => { seq++; };
  };
})(window.HTB);
