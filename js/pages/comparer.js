// Page « Comparer deux états » : deux instants A et B, synthèse des écarts, cartes côte à côte (zoom
// partagé, changements surlignés) ou carte « différence » colorée par évolution, tableaux des changements.
window.HTB = window.HTB || {};
window.HTB.pages = window.HTB.pages || {};
(function (HTB) {
  const { api, time, esc } = HTB;
  const EVO = {
    coupee: { libelle: "Coupée", couleur: "#D92D20" },
    retablie: { libelle: "Rétablie", couleur: "#1A9E55" },
    degradee: { libelle: "Dégradée", couleur: "#E8A000" },
    amelioree: { libelle: "Améliorée", couleur: "#2B7BD8" },
    autre: { libelle: "Autre", couleur: "#7A4FC8" },
  };
  const evolution = (a, b) => (a !== "out_of_service" && b === "out_of_service" ? "coupee" : a === "out_of_service" && b !== "out_of_service" ? "retablie" : b === "degraded" ? "degradee" : a === "degraded" ? "amelioree" : "autre");

  HTB.pages.comparer = function (root, ctx) {
    const { config, network } = ctx;
    const nom = (id) => network.stations.find((s) => s.id === id)?.name || id;
    const C = { a: ctx.t, b: clampB(time.addHours(ctx.t, 168)), mode: "difference", fond: "hors-ligne", decoupage: "aucun" };
    function clampB(t) { const p = api.periods()[ctx.t < "2026" ? "historical" : "forecast"]; return time.clamp(t, p[0], p[1]); }
    const ic = HTB.icon;
    // Les cartes occupent toute la page ; la barre A / B et le panneau des écarts flottent dessus.
    root.innerHTML = `
      <div class="rs-page rs-scene rs-scene-comparer" id="scene">
        <div class="rs-fond-cartes" id="cartes"></div>
        <div class="rs-surcouche">
          <aside class="rs-panneau rs-ecarts" id="droite">
            <div class="rs-ecarts-tete"><h3>Écarts de A à B</h3>
              <button type="button" class="rs-replier" id="replier" aria-expanded="true" title="Replier ou déplier le panneau" aria-label="Replier ou déplier le panneau">${ic("chevron-up", 16)}</button></div>
            <div class="rs-onglet">
              <div class="rs-options-carte">
                <label>Fond <select id="fond">${Object.entries(HTB.NetworkMap.BASEMAPS).map(([id, b]) => `<option value="${id}">${esc(b.label)}</option>`).join("")}</select></label>
                <label>Découpage <select id="decoupage"><option value="aucun">Aucun</option><option value="communes">Communes</option><option value="epci">EPCI</option></select></label>
              </div>
              <div class="rs-synthese" id="synthese"></div>
              <h4 class="rs-sous">Changements d'état</h4><div id="changements"></div>
              <h4 class="rs-sous">Contraintes apparues en B</h4><div id="apparues"></div>
              <h4 class="rs-sous">Contraintes levées en B</h4><div id="levees"></div>
            </div>
          </aside>
          <section class="card rs-curseur-carte rs-bas-comparer" id="outils" aria-label="Dates et heures des états comparés">
            <div class="rs-bas-tete"><span class="etq">Date et heure des états comparés</span></div>
            <div class="rs-comparateur">
              <div class="rs-instant a"><span class="rs-lettre">A</span><div id="ta"></div></div>
              <div class="rs-pivot">
                <button type="button" class="rs-bouton" id="inverser" title="Inverser A et B" aria-label="Inverser A et B">${ic("swap", 16)}</button>
                <div class="rs-segment" id="raccourcis"><button data-h="24">+1 j</button><button data-h="168">+1 sem.</button><button data-h="720">+1 mois</button></div>
              </div>
              <div class="rs-instant b"><span class="rs-lettre b">B</span><div id="tb"></div></div>
            </div>
            <div id="curseur"></div>
          </section>
        </div>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const ta = HTB.timeBar($("#ta"), { t: C.a, compact: true, onChange: (t) => { C.a = t; refresh(); } });
    const tb = HTB.timeBar($("#tb"), { t: C.b, compact: true, onChange: (t) => { C.b = t; refresh(); } });
    $("#inverser").onclick = () => { [C.a, C.b] = [C.b, C.a]; ta.set(C.a); tb.set(C.b); refresh(); };
    // Curseur temporel (repères des coupures, zoom à la molette) : une poignée pour A, une pour B.
    const ligneDe = (id) => { const l = network.lines.find((x) => x.id === id); return l ? `${nom(l.from)} — ${nom(l.to)}${l.circuit ? ` (${l.circuit})` : ""}` : id; };
    const curseur = HTB.timeSlider($("#curseur"), {
      keys: ["a", "b"],
      onPick: (t, k) => { C[k] = t; (k === "a" ? ta : tb).set(t); refresh(); },
      lineLabel: ligneDe, stationName: nom,
    });
    $("#raccourcis").onclick = (e) => { if (e.target.dataset.h) { C.b = time.addHours(C.a, +e.target.dataset.h); tb.set(C.b); refresh(); } };
    let maps = [];
    // La place prise par la barre et le panneau est donnée à chaque carte (cadrage) et à ses éléments flottants.
    const scene = $("#scene");
    function placer() {
      if (!scene.isConnected) return;
      const seule = scene.classList.contains("carte-seule");
      const o = $("#outils").getBoundingClientRect(), d = $("#droite").getBoundingClientRect(), replie = $("#droite").classList.contains("replie");
      // Côte à côte : les deux cartes se partagent la place à gauche du panneau, pour rester entières.
      const duo = $("#cartes .rs-duo-cartes");
      if (duo) duo.style.paddingRight = seule || replie ? "0px" : `${Math.round(scene.getBoundingClientRect().right - d.left + 12)}px`;
      maps.forEach((m) => {
        const box = m.el.closest(".rs-carte"), r = box.getBoundingClientRect();
        const pad = { top: 12, left: 12, bottom: seule ? 12 : r.bottom - o.top + 8,
          right: !seule && !replie && r.right > d.left && r.width - (r.right - d.left) > 280 ? r.right - d.left + 8 : 12 };
        for (const [k, v] of Object.entries(pad)) box.style.setProperty(`--m-${k}`, `${Math.round(v)}px`);
        m.setPadding(pad);
      });
    }
    function carteSeule() { scene.classList.toggle("carte-seule"); placer(); }
    const ro = new ResizeObserver(placer);
    ["#outils", "#droite", "#scene"].forEach((id) => ro.observe($(id)));
    $("#replier").onclick = () => {
      const r = $("#droite").classList.toggle("replie");
      $("#replier").setAttribute("aria-expanded", String(!r));
      $("#replier").innerHTML = ic(r ? "chevron-down" : "chevron-up", 16);
      placer();
    };
    $("#fond").onchange = (e) => { C.fond = e.target.value; maps.forEach((m) => { m.setBasemap(C.fond); m.draw(); m.drawAreas(); }); };
    $("#decoupage").onchange = (e) => { C.decoupage = e.target.value; maps.forEach((m) => m.setDecoupage(C.decoupage)); };

    function layout() {
      const layers = new Set(["lines", "stations", "station_names"]);
      if (C.mode === "cote") {
        $("#cartes").innerHTML = `<div class="rs-duo-cartes">${["A", "B"].map((l) => `<section class="rs-carte rs-carte-duo"><div class="rs-zone" id="carte-${l}"></div><div class="rs-titre-carte" id="titre-${l}"><span class="rs-lettre ${l === "B" ? "b" : ""}">${l}</span><span></span></div></section>`).join("")}</div>`;
        maps = ["A", "B"].map((l) => new HTB.NetworkMap($(`#carte-${l}`), { config, network, contour: HTB.CONTOUR, onFullscreen: carteSeule }));
        maps[0].link(maps[1]); maps[1].link(maps[0]);
      } else {
        $("#cartes").innerHTML = `<section class="rs-carte rs-carte-difference"><div class="rs-zone" id="carte-D"></div>
          <div class="rs-titre-carte">Différence de A à B · état en B</div>
          <div class="rs-legende-diff">${Object.values(EVO).map((e) => `<span><i style="background:${e.couleur}"></i>${e.libelle}</span>`).join("")}<span><i style="background:#B8C2D8"></i>Inchangée</span></div></section>`;
        maps = [new HTB.NetworkMap($("#carte-D"), { config, network, contour: HTB.CONTOUR, onFullscreen: carteSeule })];
      }
      maps.forEach((m) => { m.opts.layers = layers; m.setBasemap(C.fond); m.setDecoupage(C.decoupage); });
      placer();
    }

    // Seule la réponse à la dernière demande est affichée (changements rapides de A ou de B).
    let refreshSeq = 0;
    async function refresh() {
      const seq = ++refreshSeq;
      curseur.set(C.a, "a"); curseur.set(C.b, "b");
      const [sa, sb, diff, na, nb] = await Promise.all([api.state(C.a), api.state(C.b), api.diff(C.a, C.b), api.n1(C.a, []), api.n1(C.b, [])]);
      if (seq !== refreshSeq) return;
      const changes = diff.changes.map((c) => ({ ...c, evo: evolution(c.before?.state, c.after?.state) }));
      const changed = new Set(changes.map((c) => c.line_id));
      const coupees = (s) => s.lines.filter((l) => l.state === "out_of_service").length;
      const keys = (n) => new Set([...n.isolated_stations.map((s) => "P:" + s), ...n.risks.map((r) => "L:" + r.line_id)]);
      const ka = keys(na), kb = keys(nb);
      const apparues = [...kb].filter((k) => !ka.has(k)), levees = [...ka].filter((k) => !kb.has(k));
      const ligne = (id) => { const l = network.lines.find((x) => x.id === id); return l ? `${nom(l.from)} — ${nom(l.to)}${l.circuit ? ` (${l.circuit})` : ""}` : id; };
      const libelle = (k, n) => (k.startsWith("P:") ? `${nom(k.slice(2))} isolé` : `${ligne(k.slice(2))} critique : sa perte isolerait ${n.risks.find((r) => r.line_id === k.slice(2))?.isolated_stations.map(nom).join(", ")}`);

      $("#synthese").innerHTML = `
        <div><span>Lignes qui changent</span><b>${changes.length}</b></div>
        <div><span>Lignes coupées</span><b>${coupees(sa)} → ${coupees(sb)}</b></div>
        <div class="${apparues.length ? "alerte" : ""}"><span>Contraintes</span><b>${ka.size} → ${kb.size}</b><small>+${apparues.length} apparue(s) · −${levees.length} levée(s)</small></div>
        <div><span>Postes isolés</span><b>${na.isolated_stations.length} → ${nb.isolated_stations.length}</b></div>
        <div class="rs-segment mode"><button data-m="cote" aria-pressed="${C.mode === "cote"}">Côte à côte</button><button data-m="difference" aria-pressed="${C.mode === "difference"}">Différence</button></div>`;
      $("#synthese .mode").onclick = (e) => { if (e.target.dataset.m && e.target.dataset.m !== C.mode) { C.mode = e.target.dataset.m; layout(); refresh(); } };

      if (C.mode === "cote") {
        [[sa, C.a, "A"], [sb, C.b, "B"]].forEach(([s, t, l], i) => {
          maps[i].update({ state: s, highlight: changed, dim: changed.size > 0, labels: changed, compact: true });
          root.querySelector(`#titre-${l} span:last-child`).textContent = `${time.short(t)} · ${s.source === "historical" ? "historique" : "prévisionnel"}`;
        });
      } else {
        const colors = new Map(network.lines.map((l) => [l.id, "#B8C2D8"]));
        changes.forEach((c) => colors.set(c.line_id, EVO[c.evo].couleur));
        maps[0].update({ state: sb, colors, highlight: changed, labels: changed });
      }

      const st = config.line_states;
      $("#changements").innerHTML = changes.length ? `<table class="rs-table"><thead><tr><th>Ligne</th><th>A</th><th>B</th><th>Évolution</th></tr></thead><tbody>${changes.map((c) => {
        const a = st[c.before?.state] || st.unknown, b = st[c.after?.state] || st.unknown;
        return `<tr data-id="${esc(c.line_id)}"><td><b>${esc(ligne(c.line_id))}</b></td><td><span class="rs-puce" style="border-color:${a.color};color:${a.color}">${esc(a.label)}</span></td><td><span class="rs-puce" style="border-color:${b.color};color:${b.color}">${esc(b.label)}</span></td><td><span class="rs-puce plein" style="background:${EVO[c.evo].couleur}">${EVO[c.evo].libelle}</span></td></tr>`;
      }).join("")}</tbody></table>` : `<div class="rs-vide">Aucune ligne ne change d'état</div>`;
      $("#changements").querySelectorAll("tr[data-id]").forEach((tr) => {
        tr.onmouseenter = () => maps.forEach((m) => m.update({ focus: tr.dataset.id }));
        tr.onmouseleave = () => maps.forEach((m) => m.update({ focus: null }));
        tr.onclick = () => maps[0].focusLine(tr.dataset.id);
      });
      const liste = (ks, n, cls) => (ks.length ? `<ul class="rs-contraintes">${ks.map((k) => `<li class="${cls}"><i>${cls === "levee" ? "✓" : "▲"}</i>${esc(libelle(k, n))}</li>`).join("")}</ul>` : `<div class="rs-vide petit">Aucune</div>`);
      $("#apparues").innerHTML = liste(apparues, nb, "poste_isole");
      $("#levees").innerHTML = liste(levees, na, "levee");
    }

    layout();
    refresh();
    // Sur téléphone, le panneau des écarts s'ouvre replié : les cartes d'abord.
    if (window.innerWidth <= 720 && !$("#droite").classList.contains("replie")) $("#replier").click();
    return () => { ta.destroy(); tb.destroy(); ro.disconnect(); };
  };
})(window.HTB);
