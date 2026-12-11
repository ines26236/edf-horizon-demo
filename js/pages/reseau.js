// Page « Réseau à l'instant » : la carte à la date et l'heure choisies, les contraintes (postes isolés,
// lignes critiques N-1), le détail d'un ouvrage, la simulation (consignation virtuelle), la météo du
// réseau et les exports.
window.HTB = window.HTB || {};
window.HTB.pages = window.HTB.pages || {};
(function (HTB) {
  const { api, time, esc } = HTB;

  HTB.pages.reseau = function (root, ctx) {
    const { config, network } = ctx;
    const RISQUES = { orage: "orage", vent_fort: `rafales ≥ ${config.meteo.gust_alert_kmh} km/h`, chaleur: `chaleur (moyenne du jour ≥ ${config.meteo.heat_alert_mean_c} °C)` };
    // Nom affiché d'un poste : nom réel s'il est configuré (config/noms_postes.csv), sinon identifiant.
    const nom = (id) => network.stations.find((s) => s.id === id)?.name || HTB.projet.station(id)?.name || id;
    // Les textes des contraintes citent les identifiants (Poste16, Poste16-Poste25_B) : on affiche les noms.
    const lisible = (text) => String(text)
      .replace(/(Poste\d+)-(Poste\d+)(?:_([A-Z]))?/g, (m, a, b, c) => `${nom(a)} — ${nom(b)}${c ? ` (${c})` : ""}`)
      .replace(/\bposte (Poste\d+)/gi, (m, a) => `poste ${nom(a)}`)
      .replace(/Poste\d+/g, (a) => nom(a));
    const S = {
      menuProjet: false,
      layers: new Set(config.layers.filter((l) => l.visible).map((l) => l.id).concat("meteo")),
      selection: null, simulation: false, virtual: [], tab: "selection", vue: "ouvertes", meteoOn: false,
      mode: null, pick: [],   // outil du projet en cours : « poste », « ligne » (S.pick = postes choisis) ou « deplacer »
      state: null, n1: null, transits: {}, meteo: null,
    };
    const ic = HTB.icon;
    const DECOUPAGES = [["aucun", "Aucun"], ["communes", "Communes"], ["epci", "EPCI"]];
    // La carte occupe toute la page ; la barre d'outils, les panneaux et la ligne du temps flottent dessus.
    root.innerHTML = `
      <div class="rs-page rs-scene" id="scene">
        <section class="rs-carte rs-carte-fond" aria-label="Carte du réseau">
          <div class="rs-zone" id="carte"></div>
          <div class="rs-couches-menu">
            <button type="button" class="rs-bouton" id="couches" aria-expanded="false">${ic("layers", 16)}<span>Couches</span><em class="compte" id="nb-couches"></em></button>
            <div class="rs-menu rs-menu-couches" id="menu-couches" hidden></div>
          </div>
          <div class="rs-legende-flottante" id="legende"><button type="button" class="rs-bouton" aria-expanded="false" aria-controls="legende-contenu" title="Afficher ou masquer la légende des couleurs">${ic("info", 16)}<span>Légende</span>${ic("chevron-up", 14, "chev")}</button></div>
        </section>
        <div class="rs-surcouche">
          <div class="rs-outils-barre card" id="outils">
            <div class="grp grp-recherche"><span class="etq">Recherche</span>
              <div class="rs-recherche-carte" id="recherche">
                ${ic("search", 16)}
                <input type="search" id="recherche-texte" placeholder="Commune, EPCI, poste…" aria-label="Rechercher une commune, un EPCI ou un poste" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="recherche-liste">
                <ul class="rs-recherche-liste" id="recherche-liste" role="listbox" hidden></ul>
              </div>
            </div>
            <div class="grp"><span class="etq">Analyse</span>
              <div class="rs-ligne-boutons">
                <button type="button" class="rs-interrupteur etsi" id="simulation" aria-pressed="false" title="Ouvrir virtuellement des lignes en cliquant dessus, pour voir leurs impacts"><i></i> Éditer</button>
                <button type="button" class="rs-bouton" id="ouvrir-meteo" aria-pressed="false" title="Météo du réseau : capacité dynamique et risques">${ic("cloud", 16)}<span>Météo</span></button>
              </div></div>
            <div class="grp grp-fin"><span class="etq">Exporter</span>
              <div class="rs-ligne-boutons">
                <div class="rs-exporter">
                  <button type="button" class="rs-bouton" id="exporter" aria-expanded="false">${ic("download", 16)}<span>Exporter</span></button>
                  <div class="rs-menu" id="menu-export" role="menu" hidden>
                    <button role="menuitem" data-f="word"><b>Rapport Word</b><span>Synthèse, carte, lignes hors tension et contraintes, risques N-1</span></button>
                    <button role="menuitem" data-f="pdf"><b>Rapport PDF</b><span>Le même rapport, prêt à imprimer</span></button>
                    <button role="menuitem" data-f="svg"><b>Carte SVG</b><span>Planche A4 vectorielle, modifiable</span></button>
                    <button role="menuitem" data-f="png"><b>Carte PNG</b><span>Planche A4 en image haute définition</span></button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <aside class="rs-gauche" id="gauche">
            <section class="card rs-etat">
              <div class="rs-etat-tete"><span class="etq">État du réseau</span>
                <button type="button" class="rs-replier" id="replier" aria-expanded="true" title="Replier ou déplier le panneau" aria-label="Replier ou déplier le panneau">${ic("chevron-up", 16)}</button></div>
              <h2 id="instant"></h2>
              <div class="rs-tuiles" id="kpis"></div>
            </section>
            <section class="card rs-liste-contraintes">
              <div class="rs-impacts-onglets" role="tablist">
                <button type="button" role="tab" data-vue="ouvertes">Lignes ouvertes <em class="compte" id="nb-ouvertes"></em></button>
                <button type="button" role="tab" data-vue="n1">Risques N-1 <em class="compte" id="nb"></em></button>
              </div>
              <div id="contraintes"></div>
            </section>
          </aside>
          <div class="rs-simulation" id="bandeau" hidden></div>
          <aside class="rs-panneau" id="droite" hidden>
            <div class="rs-onglets" role="tablist">
              <button role="tab" data-tab="selection">Sélection</button>
              <button role="tab" data-tab="meteo">Météo <em class="actif" id="meteo-actif" hidden>●</em></button>
              <button type="button" class="rs-fermer-panneau" id="fermer-droite" title="Fermer le panneau" aria-label="Fermer le panneau">${ic("x", 18)}</button>
            </div>
            <div class="rs-onglet" id="onglet"></div>
          </aside>
          <section class="card rs-curseur-carte" id="curseur-carte" aria-label="Date, heure et curseur temporel">
            <div class="grp grp-temps"><span class="etq">Date et heure de l'état affiché</span><div id="temps"></div></div>
            <div id="curseur"></div>
          </section>
        </div>
      </div>`;
    const $ = (s) => root.querySelector(s);

    const map = new HTB.NetworkMap($("#carte"), { config, network, contour: HTB.CONTOUR, onSelect: choisir, onArea: (info) => { S.selection = { type: "area", ...info }; S.tab = "selection"; menuCouches(); draw(); }, onFullscreen: () => carteSeule() });

    // Mise en page flottante : la place prise par les panneaux est donnée à la carte (cadrage, zooms) et aux
    // éléments posés dessus (couches, zoom, légende, échelle), par des variables CSS.
    const scene = $("#scene");
    function placer() {
      if (!scene.isConnected) return;
      const R = scene.getBoundingClientRect(), box = (id) => { const e = $(id); return e && !e.hidden && e.offsetParent ? e.getBoundingClientRect() : null; };
      const seule = scene.classList.contains("carte-seule"), etroit = R.width < 900;
      const o = box("#outils"), g = box("#gauche"), d = box("#droite"), b = box("#curseur-carte");
      const pad = {
        // Écran étroit : le panneau d'état est sous la barre d'outils, les boutons de la carte passent dessous.
        top: !seule && etroit && g ? g.bottom - R.top + 8 : !seule && o ? o.bottom - R.top + 8 : 12,
        left: !seule && !etroit && g && !$("#gauche").classList.contains("replie") ? g.right - R.left + 8 : 12,
        right: !seule && !etroit && d ? R.right - d.left + 8 : 12,
        bottom: !seule && b ? R.bottom - b.top + 8 : 12,
      };
      for (const [k, v] of Object.entries(pad)) scene.style.setProperty(`--m-${k}`, `${Math.round(v)}px`);
      scene.style.setProperty("--scene-h", `${Math.round(R.height)}px`);
      map.setPadding(pad);
    }
    function carteSeule(force) {
      const on = force ?? !scene.classList.contains("carte-seule");
      scene.classList.toggle("carte-seule", on);
      $("#carte .rs-zoom .plein")?.setAttribute("aria-pressed", String(on));
      placer();
    }
    const ro = new ResizeObserver(placer);
    ["#outils", "#gauche", "#droite", "#curseur-carte", "#scene"].forEach((id) => ro.observe($(id)));
    $("#replier").onclick = () => {
      const r = $("#gauche").classList.toggle("replie");
      $("#replier").setAttribute("aria-expanded", String(!r));
      $("#replier").innerHTML = ic(r ? "chevron-down" : "chevron-up", 16);
      placer();
    };
    $("#fermer-droite").onclick = () => { if (S.selection?.type === "area") map.clearArea(); S.selection = null; S.tab = "selection"; draw(); };
    // La météo s'affiche sur la carte à la première ouverture du panneau ; ensuite, c'est la case qui décide.
    const ouvrirMeteo = () => { if (!S.meteoVue) { S.meteoVue = true; S.meteoOn = true; } S.tab = "meteo"; };
    $("#ouvrir-meteo").onclick = () => { if (S.tab === "meteo") S.tab = "selection"; else ouvrirMeteo(); draw(); };
    const bar = HTB.timeBar($("#temps"), { t: ctx.t, keys: true, onChange: (t) => { ctx.t = t; refresh(); } });
    // Curseur de l'année, avec un repère par coupure (rouge si des postes sont isolés à ce moment).
    const curseur = HTB.timeSlider($("#curseur"), {
      onPick: (t) => { ctx.t = t; bar.set(t); refresh(); },
      lineLabel: (id) => etiquetteLigne(id), stationName: (id) => nom(id),
    });
    const onZoomKey = (e) => {
      if (e.target.closest?.("input,select,textarea") || !root.isConnected) return;
      if (e.key === "+" || e.key === "=") map.zoom(1.4);
      if (e.key === "-") map.zoom(1 / 1.4);
      if (e.key === "0") map.fit();
      if (e.key === "Escape") { S.selection = null; draw(); }
      if (e.key === "f" || e.key === "F") carteSeule();
    };
    document.addEventListener("keydown", onZoomKey);

    // Couches, légende, exports
    // Couches : fond de carte, découpage administratif, éléments du réseau.
    const B = HTB.NetworkMap.BASEMAPS;
    const menuCouches = () => {
      const all = [...config.layers, { id: "meteo", label: "Risques météo" }];
      $("#menu-couches").innerHTML = `<p class="rs-menu-titre">Couches</p>
        ${all.map((l) => `<label class="rs-bascule"><span>${esc(l.label)}</span><input type="checkbox" value="${l.id}" ${S.layers.has(l.id) ? "checked" : ""}><i aria-hidden="true"></i></label>`).join("")}
        <p class="rs-menu-titre">Découpage administratif</p>
        <div class="rs-fonds trois" role="group" aria-label="Découpage administratif">${DECOUPAGES.map(([id, l]) => `<button type="button" data-decoupage="${id}" aria-pressed="${map.decoupage === id}">${l}</button>`).join("")}</div>
        <p class="rs-menu-titre">Fond de carte</p>
        <div class="rs-fonds" role="group" aria-label="Fond de carte">${Object.entries(B).map(([id, b]) => `<button type="button" data-fond="${id}" aria-pressed="${map.basemap === id}" title="${esc(b.detail)}${b.url ? " (en ligne)" : ""}">${esc(b.label)}</button>`).join("")}</div>
        <p class="rs-menu-note">« Plan » fonctionne sans internet ; les autres fonds se chargent en ligne.</p>`;
      $("#nb-couches").textContent = all.filter((l) => S.layers.has(l.id)).length;
    };
    const setFond = (id) => { map.setBasemap(id); map.draw(); map.drawAreas(); menuCouches(); };
    $("#menu-couches").onclick = (e) => {
      const f = e.target.closest("[data-fond]")?.dataset.fond, d = e.target.closest("[data-decoupage]")?.dataset.decoupage;
      if (f) setFond(f);
      if (d) setDecoupage(d);
    };
    const setDecoupage = (v) => {
      map.setDecoupage(v);
      if (v === "aucun" && S.selection?.type === "area") { map.clearArea(); S.selection = null; }
      menuCouches(); draw();
    };
    menuCouches();
    $("#couches").onclick = () => { const m = $("#menu-couches"); m.hidden = !m.hidden; $("#couches").setAttribute("aria-expanded", String(!m.hidden)); };
    $("#menu-couches").onchange = (e) => {
      const t = e.target;
      t.checked ? S.layers.add(t.value) : S.layers.delete(t.value);
      menuCouches();
      draw();
    };

    // Recherche d'une commune, d'un EPCI ou d'un poste : liste au fil de la frappe, ↑ ↓ Entrée, Échap.
    const rIn = $("#recherche-texte"), rList = $("#recherche-liste");
    let rHits = [], rIdx = -1;
    const KIND = { commune: "Commune", epci: "EPCI", station: "Poste" };
    const rRender = () => {
      rList.hidden = !rHits.length && !rIn.value.trim();
      rIn.setAttribute("aria-expanded", String(!rList.hidden));
      rList.innerHTML = rHits.length ? rHits.map((h, i) => `<li role="option" data-i="${i}" aria-selected="${i === rIdx}"><span class="k ${h.kind}">${KIND[h.kind]}</span><b>${esc(h.nom)}</b><small>${esc(h.sub)}</small></li>`).join("")
        : `<li class="vide">Aucun résultat pour « ${esc(rIn.value)} »</li>`;
    };
    const rChoose = (h) => {
      if (!h) return;
      rIn.value = h.nom; rHits = []; rList.hidden = true; rIn.setAttribute("aria-expanded", "false");
      if (h.kind === "station") { map.showStation(h.code); choisir({ type: "station", id: h.code }); }
      else { map.showArea(h.kind, h.code); menuCouches(); }
    };
    rIn.addEventListener("input", () => { rHits = map.search(rIn.value); rIdx = rHits.length ? 0 : -1; rRender(); });
    rIn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); rIdx = Math.min(rHits.length - 1, rIdx + 1); rRender(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); rIdx = Math.max(0, rIdx - 1); rRender(); }
      else if (e.key === "Enter") { e.preventDefault(); rChoose(rHits[rIdx]); }
      else if (e.key === "Escape") { rHits = []; rList.hidden = true; rIn.blur(); }
    });
    rList.addEventListener("mousedown", (e) => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); rChoose(rHits[+li.dataset.i]); } });
    rIn.addEventListener("blur", () => setTimeout(() => { rList.hidden = true; }, 120));
    L.DomEvent.disableClickPropagation($("#recherche"));
    L.DomEvent.disableScrollPropagation($("#recherche"));

    // Légende repliée par défaut, en bas à gauche de la carte ; le choix de l'utilisateur est retenu.
    const legende = (open) => {
      const box = $("#legende"), btn = box.querySelector("button");
      box.classList.toggle("ouverte", open);
      btn.setAttribute("aria-expanded", String(open));
      try { localStorage.setItem("htb-legende", open ? "ouverte" : "fermee"); } catch { /* stockage indisponible */ }
      box.querySelector(".rs-legende")?.remove();
      if (open) box.insertAdjacentHTML("beforeend", HTB.legendHtml(config, [`<span><svg width="20" height="20" viewBox="-10 -10 20 20"><circle r="8" fill="#FFF3C4" stroke="#E8A000" stroke-width="1.5"/><path d="M1.5,-5 L-3,1 L0,1 L-1.5,5 L3,-1 L0,-1 Z" fill="#B7791F"/></svg>Orage / vent fort (météo)</span>`]));
      if (open) box.querySelector(".rs-legende").id = "legende-contenu";
    };
    $("#legende button").onclick = () => legende(!$("#legende").classList.contains("ouverte"));
    let legendeOuverte = false;
    try { legendeOuverte = localStorage.getItem("htb-legende") === "ouverte"; } catch { /* stockage indisponible */ }
    legende(legendeOuverte);
    root.querySelectorAll(".rs-impacts-onglets button").forEach((b) => (b.onclick = () => { S.vue = b.dataset.vue; draw(); }));
    $("#exporter").onclick = () => { $("#menu-export").hidden = !$("#menu-export").hidden; };
    $("#menu-export").onclick = async (e) => {
      const f = e.target.closest("button")?.dataset.f;
      if (!f) return;
      $("#menu-export").hidden = true;
      $("#exporter span").textContent = `Export ${f.toUpperCase()}…`;
      try {
        // Le même contenu pour tous les formats : état, analyse N-1, lignes hors tension et leurs contraintes.
        const open = [...new Set([...S.state.lines.filter((l) => l.state !== "energized").map((l) => l.id || l.line_id), ...virtuelsReseau()])];
        const pairs = f === "svg" || f === "png" ? [] : await Promise.all(open.map(async (id) => [id, (await api.constraints(id).catch(() => ({}))).constraints || []]));
        const doc = {
          t: ctx.t, state: S.state, n1: S.n1, config, network, virtual: virtuelsReseau(), projet: projetAnalyse(), simulation: S.simulation,
          meteo: S.meteoOn ? S.meteo : null, constraintsByLine: Object.fromEntries(pairs), stationName: nom, lisible,
          lineLabel: (id) => { const l = network.lines.find((x) => x.id === id); return l ? map.lineLabel(l) : id; },
          source: api.mode === "api" ? "Données lues par l'API du prototype." : "Données de démonstration (contraintes fictives).",
        };
        if (f === "svg") HTB.exports.svg(doc);
        if (f === "png") await HTB.exports.png(doc);
        if (f === "pdf") HTB.exports.pdf(doc);
        if (f === "word") await HTB.exports.word(doc);
      } catch (err) { alert(`Export impossible : ${err.message}`); }
      $("#exporter span").textContent = "Exporter";
    };

    // Simulation (consignation virtuelle)
    $("#simulation").onclick = () => {
      S.menuProjet = false;
      S.simulation = !S.simulation;
      S.virtual = [];
      outil(null);
      $("#simulation").classList.toggle("on", S.simulation);
      $("#simulation").setAttribute("aria-pressed", String(S.simulation));
      refresh();
    };
    const basculer = (id) => { S.virtual = S.virtual.includes(id) ? S.virtual.filter((x) => x !== id) : [...S.virtual, id]; refresh(); };

    // ---------- Projet de réseau (HTB.projet) : postes et lignes ajoutés, virtuels ou physiques ----------
    const projetActif = () => HTB.projet.active(S.simulation);
    // Lignes consignées pour l'analyse : celles ouvertes à la main et celles remplacées par une ligne du projet.
    const virtuels = () => [...new Set([...S.virtual, ...projetActif().replaced])];
    // Une ligne physique du projet peut être consignée comme une ligne du réseau : son identifiant (« +A-B »)
    // est alors gardé dans S.virtual, et la ligne est retirée des lignes ajoutées envoyées au calcul N-1.
    const estProjet = (id) => id.startsWith("+");
    const virtuelsReseau = () => virtuels().filter((id) => !estProjet(id));
    const projetAnalyse = () => { const p = projetActif(); return { ...p, lines: p.lines.filter((l) => !S.virtual.includes(HTB.projet.lineId(l))) }; };
    const oublier = (id) => { S.virtual = S.virtual.filter((x) => x !== id); };
    const projetLabel = (l) => `${nom(l.from)} — ${nom(l.to)}`;
    const projetDeLigne = (lineId) => projetActif().lines.find((l) => HTB.projet.lineId(l) === lineId);
    const etiquetteLigne = (lineId) => {
      const pl = projetDeLigne(lineId);
      return pl ? `${projetLabel(pl)} (projet)` : map.lineLabel(network.lines.find((l) => l.id === lineId) || { from: lineId, to: "" });
    };
    const AIDE = { poste: "cliquez sur la terre pour placer le nouveau poste", ligne: "cliquez sur le premier poste, puis sur le second", deplacer: "cliquez sur la terre pour la nouvelle position du poste" };
    function outil(mode) {
      S.mode = mode;
      S.pick = [];
      S.horsTerre = false;
      map.onMapClick = mode === "poste" || mode === "deplacer" ? poser : null;
      $("#carte").classList.toggle("rs-outil-actif", !!mode);
      $("#carte").classList.remove("rs-hors-terre");
    }
    // Curseur « interdit » au-dessus de la mer tant qu'un outil de placement est actif.
    map.map.on("mousemove", (e) => {
      const placement = S.mode === "poste" || S.mode === "deplacer";
      $("#carte").classList.toggle("rs-hors-terre", placement && !HTB.projet.onLand(e.latlng.lat, e.latlng.lng));
    });
    function poser(ll) {
      // En mer : rien n'est posé, l'outil reste actif et le bandeau rappelle de cliquer sur la terre.
      if (!HTB.projet.onLand(ll.lat, ll.lng)) { S.horsTerre = true; draw(); return; }
      S.horsTerre = false;
      if (S.mode === "poste") { const id = HTB.projet.addStation(ll.lat, ll.lng); outil(null); S.selection = { type: "pstation", id }; S.tab = "selection"; }
      else if (S.mode === "deplacer" && S.selection?.type === "pstation") { HTB.projet.updateStation(S.selection.id, { lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5) }); outil(null); }
      refresh();
    }
    const onEchapOutil = (e) => { if (e.key === "Escape" && S.mode) { outil(null); draw(); } };
    document.addEventListener("keydown", onEchapOutil);

    // Onglets
    root.querySelectorAll(".rs-onglets button[data-tab]").forEach((b) => (b.onclick = () => {
      if (b.dataset.tab === "meteo") ouvrirMeteo(); else S.tab = b.dataset.tab;
      draw();
    }));

    function choisir(sel, depuisListe = false) {
      if (S.mode === "ligne") {
        if (sel?.type === "station" || sel?.type === "pstation") {
          if (!S.pick.includes(sel.id)) S.pick.push(sel.id);
          if (S.pick.length === 2) {
            const key = HTB.projet.addLine(S.pick[0], S.pick[1]);
            outil(null);
            S.selection = { type: "pline", id: key }; S.tab = "selection";
            refresh();
            return;
          }
        }
        draw();
        return;
      }
      if (S.selection?.type === "area" && sel?.type !== "area") map.clearArea();
      if (!depuisListe && sel?.type === "line" && S.simulation && lineState(sel.id) !== "out_of_service") basculer(sel.id);
      const lp = sel?.type === "pline" && HTB.projet.line(sel.id);
      if (!depuisListe && lp?.physical && S.simulation) basculer(HTB.projet.lineId(lp));
      S.selection = sel;
      if (sel) S.tab = "selection";
      draw();
    }
    const lineState = (id) => (S.virtual.includes(id) ? "virtual_outage" : S.state?.lines.find((l) => (l.id || l.line_id) === id)?.state || "unknown");

    // Numéro de la dernière demande : une réponse arrivée après une demande plus récente
    // (autre date, ou simulation modifiée) est ignorée, pour ne jamais afficher un état périmé.
    let refreshSeq = 0;
    async function refresh() {
      const seq = ++refreshSeq;
      const t = ctx.t;
      curseur.set(t);
      // Projet refusé par l'API (poste hors de la zone du réseau, nom invalide…) : l'analyse est refaite
      // sans le projet et la raison s'affiche dans le bandeau, pour pouvoir corriger ou supprimer l'élément.
      const p = projetAnalyse(), avecProjet = p.stations.length || p.lines.length;
      const analyse = api.n1(t, virtuelsReseau(), p).then((r) => [r, null], async (err) => {
        if (!avecProjet || err.status !== 422) throw err;
        return [await api.n1(t, S.virtual.filter((id) => !estProjet(id)), null), err.message];
      });
      const [state, [n1, erreurProjet], transits] = await Promise.all([
        api.state(t), analyse, t < "2026" ? api.transits(t).catch(() => ({})) : Promise.resolve({}),
      ]);
      if (seq !== refreshSeq || t !== ctx.t) return;
      Object.assign(S, { state, n1, transits, erreurProjet, meteo: api.meteo(t) });
      draw();
    }

    function draw() {
      if (!S.state) return;
      const meteoOn = S.meteoOn && S.meteo?.available;
      map.update({ state: S.state, layers: S.layers, n1: S.n1, virtual: virtuels(), selection: S.selection, transits: S.transits, meteo: meteoOn ? S.meteo : null, projet: projetActif(), projetLabel });
      const open = S.state.lines.filter((l) => l.state === "out_of_service").length + virtuels().length;
      const degraded = S.state.lines.filter((l) => l.state === "degraded").length;
      const iso = S.n1.isolated_stations.length, crit = S.n1.risks.length, nb = iso + crit;
      const pl = (n, w) => `${w}${n > 1 ? "s" : ""}`;
      const total = S.state.lines.length || network.lines.length;
      $("#kpis").innerHTML = `<div class="tuile"><span>${pl(open, "Ligne")} ${pl(open, "coupée")}</span><b>${open}</b><small>sur ${total} lignes</small></div>
        <div class="tuile"><span>État spécial</span><b>${degraded}</b><small>${pl(degraded, "ligne")} ${pl(degraded, "dégradée")}</small></div>
        <div class="tuile ${iso ? "alerte" : ""}"><span>${pl(iso, "Poste")} ${pl(iso, "isolé")}</span><b>${iso}</b><small>hors réseau principal</small></div>
        <div class="tuile ${crit ? "attention" : ""}"><span>${pl(crit, "Ligne")} ${pl(crit, "critique")}</span><b>${crit}</b><small>analyse N-1</small></div>`;
      $("#instant").textContent = time.label(ctx.t);
      $("#bandeau").hidden = !S.simulation && !S.erreurProjet;
      bandeau(pl);
      $("#nb").textContent = nb || "";
      $("#nb").hidden = !nb;
      $("#meteo-actif").hidden = !S.meteoOn;
      root.querySelectorAll(".rs-onglets button[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === S.tab)));
      const ouvert = !!S.selection || S.tab === "meteo";
      if ($("#droite").hidden === ouvert) {
        $("#droite").hidden = !ouvert;
        scene.classList.toggle("panneau-ouvert", ouvert);
        placer();
      }
      $("#ouvrir-meteo").setAttribute("aria-pressed", String(S.tab === "meteo"));
      $("#ouvrir-meteo").classList.toggle("on", S.meteoOn);
      $("#nb-ouvertes").textContent = lignesOuvertes().length || "";
      root.querySelectorAll(".rs-impacts-onglets button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vue === S.vue)));
      (S.vue === "n1" ? contraintes : ouvertes)($("#contraintes"));
      ({ selection, meteo }[S.tab] || selection)($("#onglet"));
    }

    // Lignes qui ne sont pas « sous tension » à l'instant affiché (consignées, en état spécial, ouvertes en
    // simulation), avec leurs contraintes : c'est l'impact demandé par l'énoncé, affiché sans avoir à cliquer.
    const ctrCache = new Map();
    const contraintesDe = (id) => { if (estProjet(id)) return Promise.resolve([]); if (!ctrCache.has(id)) ctrCache.set(id, api.constraints(id).then((r) => r.constraints || [], () => [])); return ctrCache.get(id); };
    function lignesOuvertes() {
      const out = S.state.lines.filter((l) => l.state !== "energized").map((l) => ({ id: l.id || l.line_id, state: l.state, rec: l }));
      for (const id of virtuels()) if (!out.some((o) => o.id === id)) out.push({ id, state: "virtual_outage", rec: {} }); else out.find((o) => o.id === id).state = "virtual_outage";
      return out;
    }
    let ouvertesSeq = 0;
    async function ouvertes(el) {
      const seq = ++ouvertesSeq, list = lignesOuvertes();
      if (!list.length) { el.innerHTML = `<div class="rs-vide ok">${ic("check", 26)}<b>Toutes les lignes sont sous tension</b><small>Aucune consignation ni état spécial à cet instant.</small></div>`; return; }
      const trait = (st) => `<svg width="26" height="8" aria-hidden="true"><line x1="1" y1="4" x2="25" y2="4" stroke="${st.color}" stroke-width="3.5" ${st.dash ? `stroke-dasharray="${st.dash}"` : ""}/></svg>`;
      const bloc = (o, ctr) => {
        const l = network.lines.find((x) => x.id === o.id), st = config.line_states[o.state] || config.line_states.unknown;
        const actif = S.selection?.type === "line" && S.selection.id === o.id;
        return `<li class="rs-ouverte${actif ? " actif" : ""}" data-line="${esc(o.id)}" tabindex="0">
          <div class="rs-ouverte-tete"><b>${esc(l ? map.lineLabel(l) : etiquetteLigne(o.id))}</b><span class="rs-ouverte-etat">${trait(st)}${esc(st.label)}</span></div>
          ${o.rec.start ? `<p class="rs-ouverte-periode">${esc(time.short(o.rec.start))} → ${o.rec.end ? esc(time.short(o.rec.end)) : "—"}${o.rec.record_id ? ` · ${esc(o.rec.record_id)}` : ""}</p>` : ""}
          ${ctr == null ? `<p class="note">Chargement des contraintes…</p>` : ctr.length ? `<ol class="rs-ouverte-ctr">${ctr.map((c) => `<li>${esc(lisible(c.text))}</li>`).join("")}</ol>` : `<p class="note">Aucune contrainte enregistrée pour cette ligne.</p>`}</li>`;
      };
      const render = (ctrs) => {
        el.innerHTML = `<ul class="rs-ouvertes">${list.map((o, i) => bloc(o, ctrs ? ctrs[i] : null)).join("")}</ul>`;
        el.querySelectorAll(".rs-ouverte").forEach((li) => {
          li.onclick = () => {
            const pl = projetDeLigne(li.dataset.line); // ligne du projet consignée : ouvre sa fiche
            if (pl) return choisir({ type: "pline", id: pl.key }, true);
            map.focusLine(li.dataset.line); choisir({ type: "line", id: li.dataset.line }, true);
          };
          li.onkeydown = (e) => { if (e.key === "Enter") li.click(); };
        });
      };
      render(null);
      const ctrs = await Promise.all(list.map((o) => contraintesDe(o.id)));
      if (seq === ouvertesSeq && el.isConnected && S.vue === "ouvertes") render(ctrs);
    }

    function contraintes(el) {
      const iso = S.n1.isolated_stations, risks = S.n1.risks;
      const reprise = new Map((S.n1.backup || []).map((b) => [b.station, b]));
      const mw = (v) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${esc(config.units.power)}`;
      // Fonctionnalité 4 : un poste privé d'alimentation peut-il être repris en secours ?
      const secours = (ids) => {
        const items = ids.map((s) => reprise.get(s)).filter(Boolean);
        return items.length ? `<small class="rs-reprise">${items.map((b) => b.status === "inconnu"
          ? `${esc(nom(b.station))} : capacité de reprise non renseignée`
          : b.deficit_mw > 0
          ? `<em class="deficit">${esc(nom(b.station))} : déficit de reprise ${mw(b.deficit_mw)} (${mw(b.load_mw)} à reprendre, ${mw(b.limit_mw)} en ${esc(b.season)})</em>`
          : `${esc(nom(b.station))} : secours complet (${mw(b.load_mw)} ≤ ${mw(b.limit_mw)})`).join("<br>")}</small>` : "";
      };
      if (!iso.length && !risks.length) { el.innerHTML = `<div class="rs-vide ok">${ic("check", 26)}<b>Aucune contrainte</b><small>Aucun poste isolé, aucune ligne critique.</small></div>`; return; }
      el.innerHTML = `<ul class="rs-contraintes">
        ${iso.map((s) => `<li class="poste_isole" data-station="${esc(s)}" tabindex="0">${ic("isolated", 17)}<span><b>${esc(nom(s))}</b><small>Poste isolé du réseau principal</small>${secours([s])}</span></li>`).join("")}
        ${risks.map((r) => `<li class="charge_elevee" data-line="${esc(r.line_id)}" tabindex="0">${ic("warning", 17)}<span><b>${esc(etiquetteLigne(r.line_id))}</b><small>Critique : sa perte isolerait ${r.isolated_stations.map(nom).map(esc).join(", ")}</small>${secours(r.isolated_stations)}</span></li>`).join("")}</ul>`;
      el.querySelectorAll("li").forEach((li) => (li.onkeydown = (e) => { if (e.key === "Enter") li.click(); }));
      el.querySelectorAll("li").forEach((li) => (li.onclick = () => {
        const pl = li.dataset.line && projetDeLigne(li.dataset.line);
        const st = li.dataset.station;
        choisir(pl ? { type: "pline", id: pl.key } : li.dataset.line ? { type: "line", id: li.dataset.line } : HTB.projet.station(st) ? { type: "pstation", id: st } : { type: "station", id: st });
      }));
    }

    async function selection(el) {
      const sel = S.selection;
      if (!sel) { el.innerHTML = `<div class="rs-vide">Aucun ouvrage sélectionné</div>`; return; }
      const ctxSub = { network, state: S.state, config, virtual: S.virtual, transits: S.transits };
      if (sel.type === "area") { el.innerHTML = zoneHtml(sel); bindZone(el, sel); return; }
      if (sel.type === "pstation" || sel.type === "pline") { panneauProjet(el, sel); return; }
      if (sel.type === "station") {
        const ant = HTB.antennaInfo(sel.id, ctx.t);
        const isolated = S.n1.isolated_stations.includes(sel.id);
        el.innerHTML = `<div class="rs-detail"><span class="rs-kicker">Poste${nom(sel.id) !== sel.id ? ` · ${esc(sel.id)}` : ""}</span><h3>${esc(nom(sel.id))}</h3>
          ${isolated ? `<span class="rs-badge" style="background:${config.n1.isolated_station.color}">Isolé — plus relié au réseau principal</span>` : ""}
          ${(() => { const c = map.communeOf(sel.id); return c ? `<p class="rs-commune-poste">Commune : <button class="rs-lien" data-commune="${esc(c.code)}">${esc(c.nom)}</button>${map.areas ? ` · ${esc(map.areas.epciName.get(map.areas.byCode.get(c.code).properties.epci) || "")}` : ""}</p>` : ""; })()}
          ${ant && ant.load != null ? `<dl><dt>Charge (semaine)</dt><dd>${ant.load.toLocaleString("fr-FR")} ${esc(config.units.power)}</dd><dt>Reprise N-2</dt><dd>${ant.limit ?? "—"} ${esc(config.units.power)} (${ant.season})</dd></dl>
            ${ant.limit != null && ant.load > ant.limit ? `<p class="rs-alerte-texte">Déficit de reprise : ${(ant.load - ant.limit).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${esc(config.units.power)}</p>` : ""}` : ""}
          ${capaciteHtml(api.capacity(sel.id))}
          ${HTB.substationSvg(sel.id, ctxSub)}</div>`;
        el.querySelector("[data-commune]")?.addEventListener("click", (e) => map.showArea("commune", e.currentTarget.dataset.commune));
        return;
      }
      const l = network.lines.find((x) => x.id === sel.id);
      const rec = S.state.lines.find((x) => (x.id || x.line_id) === sel.id) || {};
      const key = lineState(sel.id), st = config.line_states[key];
      const risk = S.n1.risks.find((r) => r.line_id === sel.id);
      const m = S.meteoOn && S.meteo?.available ? S.meteo.lines.find((x) => x.line_id === sel.id) : null;
      const tr = S.transits[sel.id];
      el.innerHTML = `<div class="rs-detail"><span class="rs-kicker">Ligne</span><h3>${esc(nom(l.from))} — ${esc(nom(l.to))}</h3>
        <span class="rs-badge" style="background:${st.color}">${esc(st.label)}</span>
        ${rec.start ? `<p><b>Période :</b> ${esc(time.label(rec.start))} → ${rec.end ? esc(time.label(rec.end)) : "—"}</p>` : ""}
        ${rec.record_id ? `<p><b>Référence :</b> ${esc(rec.record_id)}</p>` : ""}
        ${rec.note ? `<p><b>Annotation :</b> ${esc(rec.note)}</p>` : ""}
        <dl><dt>Ligne</dt><dd>${esc(l.name || l.id)}</dd><dt>Circuit</dt><dd>${esc(l.circuit || "unique")}</dd>
        <dt>Transit</dt><dd>${tr != null ? `${tr.toLocaleString("fr-FR")} ${esc(config.units.power)}${api.mode === "api" ? "" : " (moyenne)"}` : "—"}</dd></dl>
        ${m ? `<p class="rs-meteo-ligne"><b>Météo</b> ${m.temperature} °C, vent ${m.wind} km/h (rafales ${m.gust})${m.storm ? ", orage" : ""} — capacité dynamique (vent prudent) <b>×${m.factor.toLocaleString("fr-FR")}</b></p>` : ""}
        ${risk ? `<p class="rs-alerte-texte"><b>Ligne critique (N-1)</b> : sa perte isolerait ${risk.isolated_stations.map(nom).map(esc).join(", ")}</p>` : ""}
        ${key !== "out_of_service" ? `<button class="${S.virtual.includes(sel.id) ? "primaire" : "ghost"}" id="simuler">${S.virtual.includes(sel.id) ? "Refermer la ligne (simulation)" : "Simuler son ouverture"}</button>` : ""}
        ${S.simulation ? `<details class="rs-projet-form"><summary>Modifier le tracé (projet)</summary>
          <p class="note">Crée une ligne du projet entre les postes choisis ; la ligne actuelle est consignée tant que la modification existe.</p>
          ${choixPostes(l.from, l.to)}<button class="ghost" id="devier">Appliquer</button></details>` : ""}
        <h4 class="rs-sous">Contraintes</h4><div id="ctr" class="note">Chargement…</div>
        <h4 class="rs-sous">Sous-schémas des postes</h4>
        <div class="rs-unifilaire-cadre">${HTB.substationSvg(l.from, ctxSub)}</div>
        <div class="rs-unifilaire-cadre">${HTB.substationSvg(l.to, ctxSub)}</div></div>`;
      el.querySelector("#devier")?.addEventListener("click", () => {
        const [a, b] = [...el.querySelectorAll(".rs-projet-form select")].map((x) => x.value);
        if (a === b) { alert("Choisissez deux postes différents."); return; }
        const k = HTB.projet.addLine(a, b, sel.id);
        S.selection = { type: "pline", id: k };
        refresh();
      });
      el.querySelector("#simuler")?.addEventListener("click", () => {
        if (!S.simulation) { S.simulation = true; $("#simulation").classList.add("on"); $("#simulation").setAttribute("aria-pressed", "true"); }
        basculer(sel.id);
      });
      // Zone prise avant l'attente : si une autre ligne est sélectionnée entre-temps, elle n'est plus
      // dans la page et les contraintes de l'ancienne ligne ne s'affichent pas sous la nouvelle.
      const box = el.querySelector("#ctr");
      const r = await api.constraints(sel.id);
      if (box?.isConnected) box.outerHTML = (r.constraints || []).length ? `<ol class="rs-liste-ctr">${r.constraints.map((c) => `<li>${esc(lisible(c.text))}</li>`).join("")}</ol>` : `<p class="note">Aucune contrainte enregistrée.</p>`;
    }

    // Menu « Projet ▾ » : son état survit aux redessins du bandeau ; clic ailleurs ou Échap le ferment.
    function menuProjet(ouvert) {
      S.menuProjet = ouvert;
      const m = $("#menu-projet"), b = $("#outil-projet");
      if (m) m.hidden = !ouvert;
      b?.setAttribute("aria-expanded", String(ouvert));
      if (ouvert) m?.querySelector("button")?.focus();
    }
    const fermerMenuProjet = (e) => {
      if (!S.menuProjet || (e.type === "keydown" && e.key !== "Escape")) return;
      if (e.type === "mousedown" && (e.target.closest?.("#menu-projet") || e.target.closest?.("#outil-projet"))) return;
      menuProjet(false);
      if (e.type === "keydown") $("#outil-projet")?.focus();
    };
    document.addEventListener("mousedown", fermerMenuProjet);
    document.addEventListener("keydown", fermerMenuProjet);

    // Bandeau de la simulation : lignes ouvertes, outils du projet, effet du projet sur les risques N-1.
    function bandeau(pl) {
      const b = $("#bandeau"), nv = S.virtual.length, rf = S.n1.reinforcement;
      const etat = S.mode ? `<span class="rs-aide">${S.horsTerre ? "<b>Pas en mer :</b> " : ""}${esc(AIDE[S.mode])}${S.mode === "ligne" && S.pick.length ? ` (départ : ${esc(nom(S.pick[0]))})` : ""} · Échap pour annuler</span>`
        : nv ? `${S.virtual.map((id) => esc(etiquetteLigne(id))).join(", ")} ${pl(nv, "ouverte")} <button id="tout">Tout refermer</button>`
        : "cliquez sur une ligne pour l'ouvrir";
      const effet = rf ? `<span class="rs-effet" title="Lignes critiques sans puis avec le projet">Projet : <b>${rf.risks_before} → ${rf.risks_after}</b> ${pl(rf.risks_after, "ligne")} ${pl(rf.risks_after, "critique")}</span>` : "";
      const refus = S.erreurProjet ? `<span class="rs-projet-refuse" role="alert">Projet ignoré par l'analyse : ${esc(S.erreurProjet)}. Déplacez ou supprimez l'élément en cause.</span>` : "";
      b.innerHTML = `<b>Édition</b>${etat}${effet}${refus}
        <span class="rs-outils">
          <button class="${S.mode === "poste" ? "primaire" : "ghost"}" id="outil-poste" title="Ajouter un poste virtuel">+ Poste</button>
          <button class="${S.mode === "ligne" ? "primaire" : "ghost"}" id="outil-ligne" title="Ajouter une ligne virtuelle entre deux postes">+ Ligne</button>
          <button class="ghost" id="outil-projet" aria-haspopup="menu" aria-expanded="${S.menuProjet}" aria-controls="menu-projet" title="Exporter, importer ou vider le projet">Projet ▾</button>
        </span>
        <div class="rs-menu-projet" id="menu-projet" role="menu"${S.menuProjet ? "" : " hidden"}>
          <button id="projet-exporter">Exporter le projet (JSON)</button>
          <button id="projet-importer">Importer un projet…</button>
          <button id="projet-vider">Supprimer les éléments virtuels</button>
          <input type="file" id="projet-fichier" accept=".json,application/json" hidden>
        </div>`;
      $("#tout")?.addEventListener("click", () => { S.virtual = []; refresh(); });
      $("#outil-poste").onclick = () => { outil(S.mode === "poste" ? null : "poste"); draw(); };
      $("#outil-ligne").onclick = () => { outil(S.mode === "ligne" ? null : "ligne"); draw(); };
      $("#outil-projet").onclick = (e) => { e.stopPropagation(); menuProjet(!S.menuProjet); };
      $("#projet-exporter").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([HTB.projet.toFile()], { type: "application/json" }));
        a.download = "ajouts_reseau.json"; a.click(); URL.revokeObjectURL(a.href);
        menuProjet(false);
      };
      $("#projet-importer").onclick = () => { menuProjet(false); $("#projet-fichier").click(); };
      $("#projet-fichier").onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try { HTB.projet.importFile(await f.text()); S.selection = null; refresh(); } catch (err) { alert(`Import impossible : ${err.message}`); }
      };
      $("#projet-vider").onclick = () => {
        menuProjet(false);
        if (!confirm("Supprimer tous les postes et lignes virtuels du projet ? Les éléments physiques sont gardés.")) return;
        HTB.projet.clearVirtual();
        S.virtual = S.virtual.filter((id) => !estProjet(id) || HTB.projet.lines.some((l) => HTB.projet.lineId(l) === id));
        if (S.selection?.type?.startsWith("p") && !HTB.projet.station(S.selection.id) && !HTB.projet.line(S.selection.id)) S.selection = null;
        refresh();
      };
    }

    // Deux listes de postes (réseau et projet), pour choisir les extrémités d'une ligne.
    function choixPostes(from, to) {
      const tous = [...network.stations.map((s) => ({ id: s.id, name: s.name })), ...HTB.projet.stations.map((s) => ({ id: s.id, name: `${s.name} (projet)` }))]
        .sort((a, b) => a.name.localeCompare(b.name, "fr"));
      const liste = (v, label) => `<label>${label}<select>${tous.map((s) => `<option value="${esc(s.id)}"${s.id === v ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>`;
      return `<div class="rs-projet-postes">${liste(from, "Extrémité A")}${liste(to, "Extrémité B")}</div>`;
    }

    // Panneau d'un élément du projet : nom, position ou extrémités, physique ou virtuel, suppression.
    function panneauProjet(el, sel) {
      const isSt = sel.type === "pstation";
      const item = isSt ? HTB.projet.station(sel.id) : HTB.projet.line(sel.id);
      if (!item) { el.innerHTML = `<div class="rs-vide">Élément supprimé</div>`; return; }
      const lineId = isSt ? null : HTB.projet.lineId(item);
      const risk = S.n1.risks.find((r) => r.line_id === lineId);
      const iso = isSt && S.n1.isolated_stations.includes(item.id);
      const raccords = isSt ? HTB.projet.lines.filter((l) => l.from === item.id || l.to === item.id).length : 0;
      const badge = item.physical ? `<span class="rs-badge" style="background:${config.line_states.planned_line.color}">Physique</span>` : `<span class="rs-badge" style="background:#fff;color:${config.line_states.virtual_addition.color};border:2px dashed ${config.line_states.virtual_addition.color}">Virtuel</span>`;
      el.innerHTML = `<div class="rs-detail"><span class="rs-kicker">${isSt ? `Poste du projet · ${esc(item.id)}` : "Ligne du projet"}</span>
        <h3>${esc(isSt ? item.name : projetLabel(item))}</h3>${badge}
        ${!item.physical && !S.simulation ? `<p class="note">Élément virtuel : il ne compte qu'en mode Éditer.</p>` : ""}
        ${isSt ? `<label class="rs-projet-champ">Nom<input id="p-nom" maxlength="60" value="${esc(item.name)}"></label>
          <dl><dt>Latitude</dt><dd>${item.lat.toLocaleString("fr-FR")}</dd><dt>Longitude</dt><dd>${item.lon.toLocaleString("fr-FR")}</dd><dt>Lignes raccordées</dt><dd>${raccords}</dd></dl>
          ${iso ? `<p class="rs-alerte-texte">Poste isolé : raccordez-le avec « + Ligne ».</p>` : ""}
          <button class="ghost" id="p-deplacer">Déplacer</button>`
        : `${item.replaces ? `<p>Remplace la ligne <b>${esc(map.lineLabel(network.lines.find((l) => l.id === item.replaces) || { from: item.replaces, to: "" }))}</b>, consignée tant que cette modification existe.</p>` : ""}
          ${item.physical && S.simulation ? `<button class="${S.virtual.includes(lineId) ? "primaire" : "ghost"}" id="p-ouvrir">${S.virtual.includes(lineId) ? "Refermer la ligne (simulation)" : "Simuler son ouverture"}</button>` : ""}
          ${S.virtual.includes(lineId) ? `<p class="note">Consignée dans la simulation : elle ne compte plus dans l'analyse N-1.</p>` : ""}
          ${choixPostes(item.from, item.to)}<button class="ghost" id="p-extremites">Changer les extrémités</button>
          ${risk ? `<p class="rs-alerte-texte"><b>Ligne critique (N-1)</b> : sa perte isolerait ${risk.isolated_stations.map(nom).map(esc).join(", ")}</p>` : ""}`}
        <div class="rs-projet-actions">
          <button class="primaire" id="p-physique">${item.physical ? "Repasser en virtuel" : "Rendre physique"}</button>
          <button class="ghost rs-danger" id="p-suppr" title="Touche Suppr">Supprimer <kbd>Suppr</kbd></button>
        </div>
        <p class="note">${item.physical ? "Physique : compte aussi hors simulation. Pour l'intégrer à la base, exportez le projet (Projet ▾) dans le fichier paths.network_additions, puis relancez scripts/import_data.py." : "Virtuel : rendez-le physique quand le projet est retenu."}</p></div>`;
      const kind = isSt ? "station" : "line";
      el.querySelector("#p-nom")?.addEventListener("change", (e) => {
        const v = e.target.value.trim();
        if (!/^[\p{L}\p{N} .,'’()·/-]{1,60}$/u.test(v)) { alert("Nom invalide : 1 à 60 caractères simples."); e.target.value = item.name; return; }
        HTB.projet.updateStation(item.id, { name: v }); refresh();
      });
      el.querySelector("#p-deplacer")?.addEventListener("click", () => { outil("deplacer"); draw(); });
      el.querySelector("#p-extremites")?.addEventListener("click", () => {
        const [a, b] = [...el.querySelectorAll(".rs-projet-postes select")].map((x) => x.value);
        if (a === b) { alert("Choisissez deux postes différents."); return; }
        oublier(lineId); HTB.projet.updateLine(item.key, { from: a, to: b }); refresh();
      });
      el.querySelector("#p-ouvrir")?.addEventListener("click", () => basculer(lineId));
      el.querySelector("#p-physique").onclick = () => {
        HTB.projet.setPhysical(kind, sel.id, !item.physical);
        // Repassée en virtuel (ou poste repassé en virtuel avec ses lignes) : la consignation simulée est levée.
        HTB.projet.lines.filter((l) => !l.physical).forEach((l) => oublier(HTB.projet.lineId(l)));
        refresh();
      };
      el.querySelector("#p-suppr").onclick = () => supprimerDuProjet(sel);
    }

    /** Supprime le poste ou la ligne du projet sélectionné (confirmation s'il est physique). */
    function supprimerDuProjet(sel) {
      const isSt = sel?.type === "pstation", item = isSt ? HTB.projet.station(sel.id) : sel?.type === "pline" ? HTB.projet.line(sel.id) : null;
      if (!item) return false;
      if (item.physical && !confirm("Cet élément est physique. Le supprimer du projet ?")) return true;
      if (isSt) HTB.projet.lines.filter((l) => l.from === item.id || l.to === item.id).forEach((l) => oublier(HTB.projet.lineId(l)));
      else oublier(HTB.projet.lineId(item));
      if (isSt) HTB.projet.removeStation(item.id); else HTB.projet.removeLine(item.key);
      S.selection = null; refresh();
      return true;
    }
    // Touche Suppr (ou Retour arrière) : supprime l'élément du projet sélectionné, hors saisie dans un champ.
    const onSupprKey = (e) => {
      if ((e.key !== "Delete" && e.key !== "Backspace") || e.target.closest?.("input, select, textarea, [contenteditable]")) return;
      if (supprimerDuProjet(S.selection)) e.preventDefault();
    };
    document.addEventListener("keydown", onSupprKey);

    // Capacité d'accueil du poste source (open data EDF Corse), si le poste y figure.
    function capaciteHtml(c) {
      if (!c) return "";
      const mw = (v) => (v == null ? "—" : `${v.toLocaleString("fr-FR")} ${esc(config.units.power)}`);
      return `<h4 class="rs-sous">Capacité d'accueil</h4>
        <dl><dt>Injection sur le réseau HTB</dt><dd>${esc(c.injection_htb || "—")}</dd>
        <dt>Capacité de transformation</dt><dd>${mw(c.capacite_transformation_mw)}</dd>
        <dt>File d'attente HTA</dt><dd>${mw(c.file_attente_hta_mw)}</dd>
        <dt>Réservée S3REnR</dt><dd>${mw(c.capacite_reservee_mw)}</dd></dl>
        <p class="note">Open data EDF Corse, mise à jour du ${esc(c.date_mise_a_jour)} (Licence Ouverte 2.0)</p>`;
    }

    // Fiche d'une commune ou d'un EPCI : population, postes situés dans la zone et leur état, lignes concernées.
    function zoneHtml(z) {
      const iso = new Set(S.n1.isolated_stations);
      const crit = new Set(S.n1.risks.map((r) => r.line_id));
      const ids = new Set(z.stations);
      const lignes = network.lines.filter((l) => ids.has(l.from) || ids.has(l.to));
      const etat = (id) => (S.virtual.includes(id) ? "virtual_outage" : S.state.lines.find((x) => (x.id || x.line_id) === id)?.state || "unknown");
      const nbIso = z.stations.filter((s) => iso.has(s)).length;
      return `<div class="rs-detail"><span class="rs-kicker">${z.kind === "epci" ? "Intercommunalité (EPCI)" : `Commune · ${esc(z.code)}`}</span><h3>${esc(z.nom)}</h3>
        ${nbIso ? `<span class="rs-badge" style="background:${config.n1.isolated_station.color}">${nbIso} poste${nbIso > 1 ? "s" : ""} isolé${nbIso > 1 ? "s" : ""} dans la zone</span>` : ""}
        <dl>${z.epci ? `<dt>EPCI</dt><dd><button class="rs-lien" data-epci="${esc(z.epci.code)}">${esc(z.epci.nom)}</button></dd>` : `<dt>Communes</dt><dd>${z.communes}</dd>`}
        <dt>Population</dt><dd>${z.population != null ? z.population.toLocaleString("fr-FR") + " hab." : "—"}</dd>
        <dt>Postes HTB</dt><dd>${z.stations.length}</dd><dt>Lignes raccordées</dt><dd>${lignes.length}</dd></dl>
        <h4 class="rs-sous">Postes de la zone</h4>
        ${z.stations.length ? `<ul class="rs-zone-postes">${z.stations.map((s) => `<li><button data-station="${esc(s)}"><i class="${iso.has(s) ? "iso" : ""}"></i>${esc(nom(s))}<small>${iso.has(s) ? "isolé" : "alimenté"}</small></button></li>`).join("")}</ul>` : `<p class="note">Aucun poste HTB dans ${z.kind === "epci" ? "cet EPCI" : "cette commune"}.</p>`}
        ${lignes.length ? `<h4 class="rs-sous">Lignes raccordées</h4><ul class="rs-zone-lignes">${lignes.map((l) => { const st = config.line_states[etat(l.id)] || config.line_states.unknown; return `<li><button data-line="${esc(l.id)}"><svg width="22" height="8"><line x1="1" y1="4" x2="21" y2="4" stroke="${st.color}" stroke-width="3" ${st.dash ? `stroke-dasharray="${st.dash}"` : ""}/></svg>${esc(nom(l.from))} — ${esc(nom(l.to))}<small>${esc(st.label)}${crit.has(l.id) ? " · critique N-1" : ""}</small></button></li>`; }).join("")}</ul>` : ""}
        <p class="note">${esc(HTB.COMMUNES.source)}</p></div>`;
    }
    function bindZone(el, z) {
      el.querySelector("[data-epci]")?.addEventListener("click", (e) => map.showArea("epci", e.currentTarget.dataset.epci));
      el.querySelectorAll("[data-station]").forEach((b) => (b.onclick = () => { map.showStation(b.dataset.station); choisir({ type: "station", id: b.dataset.station }); }));
      el.querySelectorAll("[data-line]").forEach((b) => (b.onclick = () => { map.focusLine(b.dataset.line); choisir({ type: "line", id: b.dataset.line }); }));
    }

    // Prochain jour (après l'instant affiché) où au moins une ligne est exposée à un risque météo.
    function prochainRisque() {
      const M = HTB.METEO;
      if (!M) return null;
      const jour = ctx.t.slice(0, 10);
      for (const day of M.days) {
        if (day <= jour) continue;
        const m = api.meteo(`${day}T12:00:00`);
        const n = m?.available ? m.lines.filter((x) => x.risks.length).length : 0;
        if (n) return { day, n };
      }
      return null;
    }

    // Onglet Météo : les chiffres restent lisibles ; la case affiche ou masque la météo sur la carte
    // (coefficient de capacité de chaque ligne, pictogrammes de risque) sans fermer le panneau.
    function meteo(el) {
      const m = S.meteo;
      const jour = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
      if (!m?.available) {
        el.innerHTML = `<div class="rs-vide">${ic("cloud", 26)}<b>Pas de météo pour cet instant</b><small>${esc(m?.message || "La météo embarquée couvre l'année 2025 seulement.")}</small></div>`;
        return;
      }
      const avg = m.lines.reduce((s, x) => s + x.factor, 0) / m.lines.length;
      const temp = m.lines.reduce((s, x) => s + (x.temperature ?? 0), 0) / m.lines.length;
      const min = m.lines.reduce((a, x) => (x.factor < a.factor ? x : a));
      const exposed = m.lines.filter((x) => x.risks.length);
      const ecart = Math.round((avg - 1) * 100);
      const lib = (id) => { const l = network.lines.find((x) => x.id === id); return l ? map.lineLabel(l) : id; };
      const suivant = prochainRisque();
      el.innerHTML = `<label class="rs-appliquer"><input type="checkbox" id="sur-carte" ${S.meteoOn ? "checked" : ""}><span><b>Afficher la météo sur la carte</b><small>Coefficient de capacité sur chaque ligne et pictogrammes de risque</small></span></label>
        <div class="rs-meteo">
          <div class="rs-meteo-chiffres"><div><b>${Math.round(temp)} °C</b><span>air moyen sur les lignes</span></div>
          <div class="${ecart < 0 ? "alerte" : "bon"}"><b>${ecart >= 0 ? "+" : ""}${ecart} %</b><span>capacité dynamique moyenne (vent prudent)</span></div></div>
          <p class="rs-ligne-info"><span>Ligne la moins favorisée</span><b>${esc(lib(min.line_id))} · ×${min.factor.toLocaleString("fr-FR")}</b></p>
          <h4 class="rs-sous">Lignes exposées (${exposed.length})</h4>
          ${exposed.length ? `<ul class="rs-contraintes">${exposed.map((x) => `<li class="charge_elevee" data-line="${esc(x.line_id)}" tabindex="0">${ic(x.risks.includes("orage") ? "zap" : x.risks.includes("vent_fort") ? "wind" : "thermo", 17)}<span><b>${esc(lib(x.line_id))}</b><small>${x.risks.map((r) => RISQUES[r]).join(", ")}</small></span></li>`).join("")}</ul>`
            : `<p class="rs-meteo-calme">${ic("check", 16)}Aucune ligne exposée ce jour-là : ni ${RISQUES.orage}, ni ${RISQUES.vent_fort}, ni ${RISQUES.chaleur}.</p>`}
          ${suivant ? `<button type="button" class="rs-bouton rs-prochain" id="prochain">${ic("arrow", 15)}<span>Prochain jour à risque : ${esc(jour(suivant.day))} (${suivant.n} ligne${suivant.n > 1 ? "s" : ""})</span></button>` : ""}
          <h4 class="rs-sous">Jours suivants</h4>
          <div class="rs-meteo-jours">${m.next.map((d) => `<div title="${d.storm} ligne(s) sous orage, ${d.wind} en rafales"><span class="j">${new Date(d.day + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", timeZone: "UTC" })}</span><span class="r ${d.storm ? "orage" : d.wind ? "vent" : ""}">${d.storm ? ic("zap", 12) + d.storm : d.wind ? ic("wind", 12) + d.wind : "—"}</span><span class="f">×${d.factor.toLocaleString("fr-FR")}</span></div>`).join("")}</div>
          <p class="rs-src">${esc(m.source)}. Coefficient indicatif : il ne modifie pas l'analyse des contraintes.</p></div>`;
      el.querySelector("#sur-carte").onchange = (e) => { S.meteoOn = e.target.checked; draw(); };
      el.querySelector("#prochain")?.addEventListener("click", () => { ctx.t = `${suivant.day}T12:00:00`; bar.set(ctx.t); refresh(); });
      el.querySelectorAll("li[data-line]").forEach((li) => { li.onclick = () => { map.focusLine(li.dataset.line); choisir({ type: "line", id: li.dataset.line }, true); }; li.onkeydown = (e) => { if (e.key === "Enter") li.click(); }; });
    }

    refresh();
    // Sur téléphone, le panneau d'état s'ouvre replié : la carte d'abord.
    if (window.innerWidth <= 720 && !$("#gauche").classList.contains("replie")) $("#replier").click();
    placer();
    return () => {
      bar.destroy(); ro.disconnect(); document.removeEventListener("keydown", onZoomKey);
      document.removeEventListener("mousedown", fermerMenuProjet); document.removeEventListener("keydown", fermerMenuProjet);
      document.removeEventListener("keydown", onSupprKey); document.removeEventListener("keydown", onEchapOutil);
    };
  };
})(window.HTB);
