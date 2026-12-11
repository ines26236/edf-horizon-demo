// Page « Programme de travaux » : le programme prévisionnel 2027 (evenements_prev), sa synthèse, son
// planning (diagramme de Gantt) et sa liste, les conflits détectés, et l'import d'un fichier d'export.
window.HTB = window.HTB || {};
window.HTB.pages = window.HTB.pages || {};
(function (HTB) {
  const { api, time, esc } = HTB;
  const JOUR = 86400000;
  const heures = (w) => (time.toMs(w.end) - time.toMs(w.start)) / 3600000;
  const duree = (w) => { const h = heures(w); return h >= 24 ? `${(Math.round((h / 24) * 10) / 10).toLocaleString("fr-FR")} j` : `${Math.round(h)} h`; };
  const jour = (t) => Math.floor(time.toMs(t) / JOUR) * JOUR;

  HTB.pages.programme = function (root, ctx) {
    const P = { vue: "planning", filtre: "", tri: "debut", echelle: "jours", fichier: null };
    root.innerHTML = `
      <div class="rs-page">
        <div class="rs-entete-page"><div><h2>Programme prévisionnel de travaux</h2><p id="fichier"></p></div>
          <button class="primaire" id="importer">Importer un programme</button></div>
        <div class="rs-synthese rs-synthese-5" id="synthese"></div>
        <div class="rs-grille-programme">
          <section class="card">
            <div class="rs-table-tete">
              <div class="rs-segment" id="vues"><button data-v="planning">Planning</button><button data-v="liste">Liste</button></div>
              <div class="rs-filtres"><input type="search" id="filtre" placeholder="Rechercher : ligne, poste…"><select id="tri" aria-label="Trier" hidden><option value="debut">Trier par date</option><option value="ligne">Trier par ligne</option><option value="duree">Trier par durée</option></select></div>
            </div>
            <div id="vue"></div>
          </section>
          <aside class="card rs-conflits-carte"><h4>Conflits détectés</h4><p class="rs-aide">Deux chantiers qui, ensemble, isolent un poste qu'aucun n'isole seul.</p><div id="conflits"></div></aside>
        </div>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const voir = (t) => { ctx.t = t; location.hash = "#/reseau"; };
    // Noms officiels des postes, comme sur la carte : « Casamozza — Lucciana (A) » plutôt que Poste16-Poste25_A.
    const nom = (id) => ctx.network.stations.find((s) => s.id === id)?.name || id;
    const ligne = (id) => { const l = ctx.network.lines.find((x) => x.id === id); return l ? `${nom(l.from)} — ${nom(l.to)}${l.circuit ? ` (${l.circuit})` : ""}` : id; };
    $("#vues").onclick = (e) => { if (e.target.dataset.v) { P.vue = e.target.dataset.v; render(); } };
    $("#filtre").oninput = (e) => { P.filtre = e.target.value.toLowerCase(); render(); };
    $("#tri").onchange = (e) => { P.tri = e.target.value; render(); };
    $("#importer").onclick = fenetreImport;

    function render() {
      const works = api.works();
      const conflits = api.conflicts();
      const enConflit = new Set(conflits.flatMap((c) => c.works));
      const visibles = works.filter((w) => !P.filtre || [w.id, w.line_id, ligne(w.line_id)].join(" ").toLowerCase().includes(P.filtre))
        .sort((a, b) => (P.tri === "ligne" ? a.line_id.localeCompare(b.line_id) || a.start.localeCompare(b.start) : P.tri === "duree" ? heures(b) - heures(a) : a.start.localeCompare(b.start)));
      const premier = works.reduce((m, w) => (w.start < m ? w.start : m), works[0]?.start || ""), dernier = works.reduce((m, w) => (w.end > m ? w.end : m), "");
      $("#fichier").innerHTML = P.fichier ? `Fichier <b>${esc(P.fichier)}</b> importé dans cette page (mode démo)` : `Fichier d'export du jeu de démo : <b>data/demo/evenements_prev.csv</b>`;
      $("#synthese").innerHTML = `
        <div><span>Chantiers prévus</span><b>${works.length}</b></div>
        <div><span>Période</span><b class="petit">${premier ? `${time.short(premier).replace(/ \d+h$/, "")} → ${time.short(dernier).replace(/ \d+h$/, "")}` : "–"}</b></div>
        <div><span>Lignes concernées</span><b>${new Set(works.map((w) => w.line_id)).size}<small> / ${ctx.network.lines.length}</small></b></div>
        <div><span>Consignation cumulée</span><b>${Math.round(works.reduce((s, w) => s + heures(w), 0) / 24)} j</b></div>
        <div class="${conflits.length ? "alerte" : "ok"}"><span>Conflits</span><b>${conflits.length}</b></div>`;
      root.querySelectorAll("#vues button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === P.vue)));
      $("#tri").hidden = P.vue !== "liste";
      if (P.vue === "planning") planning($("#vue"), visibles, enConflit);
      else $("#vue").innerHTML = `<div class="rs-table-defile"><table class="rs-table"><thead><tr><th>Référence</th><th>Ligne</th><th>Début</th><th>Fin</th><th class="num">Durée</th><th></th></tr></thead><tbody>${visibles.map((w) => `<tr class="${enConflit.has(w.id) ? "conflit" : ""}"><td>${esc(w.id)}${enConflit.has(w.id) ? `<span class="rs-puce plein conflit">conflit</span>` : ""}</td><td><b title="${esc(w.line_id)}">${esc(ligne(w.line_id))}</b></td><td>${esc(time.label(w.start))}</td><td>${esc(time.label(w.end))}</td><td class="num">${duree(w)}</td><td><button class="rs-lien" data-t="${w.start}">Carte →</button></td></tr>`).join("")}</tbody></table></div>`;
      $("#vue").querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => voir(b.dataset.t)));
      $("#conflits").innerHTML = conflits.length ? `<ul class="rs-conflits">${conflits.map((c) => `<li><div class="rs-conflit-tete"><b>${c.works.map(esc).join(" + ")}</b></div><span class="rs-conflit-date">${esc(time.short(c.start))} → ${esc(time.short(c.end))}</span><p class="poste_isole">${c.lines.map((x) => esc(ligne(x))).join(" + ")} : ${c.isolated_stations.map((x) => esc(nom(x))).join(", ")} isolé${c.isolated_stations.length > 1 ? "s" : ""}</p><button class="rs-lien" data-t="${time.addHours(c.start, 1)}">Voir sur la carte →</button></li>`).join("")}</ul>` : `<div class="rs-vide ok">✓ Aucun conflit</div>`;
      $("#conflits").querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => voir(b.dataset.t)));
    }

    // Planning (diagramme de Gantt) en HTML : colonne des ouvrages et dates figées, une case par jour.
    function planning(el, works, enConflit) {
      const [a, b] = api.periods().forecast;
      const d0 = jour(a), n = Math.round((jour(b) - d0) / JOUR) + 1, px = P.echelle === "jours" ? 38 : 14;
      const days = Array.from({ length: n }, (_, i) => new Date(d0 + i * JOUR));
      const mois = [];
      days.forEach((d, i) => { const m = d.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }); if (!mois.length || mois.at(-1).m !== m) mois.push({ m, i, n: 0 }); mois.at(-1).n++; });
      // Ouvrages dans l'ordre de leur premier chantier : le programme se lit en diagonale.
      const debut = new Map();
      for (const w of works) if (!debut.has(w.line_id) || w.start < debut.get(w.line_id)) debut.set(w.line_id, w.start);
      const lignes = [...debut.keys()].sort((x, y) => debut.get(x).localeCompare(debut.get(y)) || x.localeCompare(y));
      const premier = works.length ? Math.max(0, (jour(works.reduce((m, w) => (w.start < m ? w.start : m), works[0].start)) - d0) / JOUR - 3) : 0;
      const barre = (w) => { const g = (jour(w.start) - d0) / JOUR, k = Math.max(1, Math.round((jour(time.fromMs(time.toMs(w.end) - 1)) - jour(w.start)) / JOUR) + 1); return { left: g * px, width: k * px - 3 }; };
      el.innerHTML = `<div class="pl"><div class="pl-outils"><div class="rs-segment" id="echelle"><button data-e="jours" aria-pressed="${P.echelle === "jours"}">Jours</button><button data-e="ensemble" aria-pressed="${P.echelle !== "jours"}">Vue d'ensemble</button></div>
        <div class="pl-legende"><span><i class="c"></i> Consignation</span><span><i class="x"></i> En conflit</span></div></div>
        <div class="pl-defile" style="--px:${px}px"><div class="pl-grille" style="width:${230 + n * px}px">
          <div class="pl-tete"><div class="pl-coin">Ouvrage</div><div class="pl-dates">
            <div class="pl-mois">${mois.map((m) => `<span style="left:${m.i * px}px;width:${m.n * px}px">${esc(m.m)}</span>`).join("")}</div>
            <div class="pl-jours">${days.map((d, i) => `<span class="${d.getUTCDay() % 6 === 0 ? "we" : ""}" style="left:${i * px}px;width:${px}px">${P.echelle === "jours" ? `<small>${"DLMMJVS"[d.getUTCDay()]}</small>${d.getUTCDate()}` : d.getUTCDay() === 1 ? d.getUTCDate() : ""}</span>`).join("")}</div>
          </div></div>
          ${lignes.map((l) => `<div class="pl-ligne"><div class="pl-ouvrage"><b class="pl-nom" title="${esc(l)}">${esc(ligne(l))}</b></div><div class="pl-piste">${works.filter((w) => w.line_id === l).map((w) => { const r = barre(w); return `<button class="pl-barre${enConflit.has(w.id) ? " conflit" : ""}" style="left:${r.left}px;width:${r.width}px" data-id="${esc(w.id)}" title="${esc(w.id)} · ${esc(duree(w))}">${r.width > 30 ? duree(w) : ""}</button>`; }).join("")}</div></div>`).join("")}
        </div></div><div class="pl-info" id="pl-info"><span class="vide">Survolez un chantier pour son détail · cliquez pour le voir sur la carte</span></div></div>`;
      el.querySelector(".pl-defile").scrollLeft = premier * px;
      el.querySelector("#echelle").onclick = (e) => { if (e.target.dataset.e) { P.echelle = e.target.dataset.e; render(); } };
      const parId = new Map(works.map((w) => [w.id, w]));
      el.querySelectorAll(".pl-barre").forEach((b) => {
        const w = parId.get(b.dataset.id);
        b.onclick = () => voir(time.addHours(w.start, 1));
        b.onmouseenter = () => { el.querySelector("#pl-info").innerHTML = `<b>${esc(w.id)}</b><span>${esc(ligne(w.line_id))}</span><span>${esc(time.label(w.start))} → ${esc(time.label(w.end))} (${duree(w)})</span>${enConflit.has(w.id) ? "<em>en conflit</em>" : ""}`; };
      });
    }

    // Import d'un fichier d'export (CSV evenements_prev : name, outage_begin, outage_end, duration_h ; ou JSON).
    function fenetreImport() {
      const v = document.createElement("div");
      v.className = "rs-voile";
      v.innerHTML = `<div class="rs-fenetre" role="dialog" aria-modal="true" aria-labelledby="titre-import">
        <div class="rs-fenetre-tete"><h3 id="titre-import">Importer un programme de travaux</h3><button class="rs-fermer" aria-label="Fermer">×</button></div>
        <label class="rs-depot"><input type="file" accept=".csv,.json"><b>Choisir le fichier d'export</b><span>CSV ou JSON</span></label>
        <p class="rs-format"><code>name, outage_begin, outage_end, duration_h</code></p>
        <p class="note">${api.mode === "api" ? "En mode API, la base se met à jour avec <code>scripts/import_data.py</code> ; ici, le fichier est lu dans la page seulement." : "En mode démo, le fichier remplace le programme dans cette page (rien n'est enregistré)."}</p>
        <p class="rs-message" hidden></p>
        <div class="rs-fenetre-pied"><button class="rs-bouton" data-x>Fermer</button><button class="primaire" data-ok disabled>Importer</button></div></div>`;
      document.body.appendChild(v);
      const fermer = () => v.remove();
      let fichier = null;
      v.querySelector(".rs-fermer").onclick = fermer;
      v.querySelector("[data-x]").onclick = fermer;
      v.onmousedown = (e) => e.target === v && fermer();
      v.querySelector("input").onchange = (e) => {
        fichier = e.target.files[0] || null;
        const d = v.querySelector(".rs-depot");
        d.classList.toggle("plein", !!fichier);
        d.querySelector("b").textContent = fichier ? fichier.name : "Choisir le fichier d'export";
        v.querySelector("[data-ok]").disabled = !fichier;
      };
      v.querySelector("[data-ok]").onclick = async () => {
        const msg = v.querySelector(".rs-message");
        try {
          const n = api.importWorks(await fichier.text(), fichier.name);
          P.fichier = fichier.name;
          msg.className = "rs-message rs-ok";
          msg.textContent = `${n} chantiers importés.`;
          render();
        } catch (err) {
          msg.className = "rs-message rs-erreur-ligne";
          msg.textContent = err.message;
        }
        msg.hidden = false;
      };
    }

    render();
    return () => document.querySelector(".rs-voile")?.remove();
  };
})(window.HTB);
