// Carte interactive du réseau (Leaflet, copié dans web/vendor/leaflet) : fonds de carte (hors ligne par
// défaut, plan OpenStreetMap, plan IGN, photographies aériennes IGN), découpage administratif (communes,
// EPCI), et par-dessus le réseau : lignes colorées selon l'état (config/config.yaml), postes et leurs noms
// (placés sans chevauchement), alertes N-1, transits, risques météo, comparaison. Traits et noms gardent
// leur taille à l'écran quel que soit le zoom. Les exports utilisent le schéma vectoriel de schema.js.
window.HTB = window.HTB || {};
(function (HTB) {
  const T = { line: 3.6, station: 7, name: 12.5, gap: 6, hit: 16 };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // Fonds de carte. « hors-ligne » ne charge rien d'internet (règle du projet) ; les autres sont des
  // services publics sans clé, utilisables seulement avec une connexion.
  const IGN = (layer, format) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&TILEMATRIXSET=PM&FORMAT=${format}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
  const OSM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png", OSM_ATTR = "© les contributeurs d'OpenStreetMap";
  const BASEMAPS = {
    "hors-ligne": { label: "Plan", detail: "Plan épuré, sans internet" },
    osm: { label: "OSM", detail: "Plan OpenStreetMap : routes, villes", url: OSM, maxNativeZoom: 19, attribution: OSM_ATTR },
    clair: { label: "Plan clair", detail: "Plan OpenStreetMap en gris clair", url: OSM, maxNativeZoom: 19, cls: "rs-tuiles-claires", attribution: OSM_ATTR },
    sombre: { label: "Sombre", detail: "Plan OpenStreetMap assombri", url: OSM, maxNativeZoom: 19, cls: "rs-tuiles-sombres", dark: true, attribution: OSM_ATTR },
    relief: { label: "Relief", detail: "Carte topographique OpenTopoMap", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", maxNativeZoom: 17, attribution: "© OpenStreetMap, SRTM · style © OpenTopoMap (CC-BY-SA)" },
    ign: { label: "Plan IGN", detail: "Cartographie officielle", url: IGN("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png"), maxNativeZoom: 19, attribution: "© IGN Géoplateforme" },
    satellite: { label: "Satellite", detail: "Photographies aériennes IGN", url: IGN("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg"), maxNativeZoom: 19, dark: true, attribution: "© IGN Géoplateforme, orthophotos" },
  };

  /** Point dans un polygone GeoJSON (Polygon ou MultiPolygon), par lancer de rayon. */
  function inPolygon([x, y], geom) {
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    return polys.some((rings) => {
      let inside = false;
      rings.forEach((ring, k) => {
        let c = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i], [xj, yj] = ring[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
        }
        if (k === 0) inside = c; else if (c) inside = false;   // les anneaux suivants sont des trous
      });
      return inside;
    });
  }

  class NetworkMap {
    constructor(container, { config, network, contour, onSelect, onArea, onFullscreen }) {
      this.onFullscreen = onFullscreen;
      this.el = container;
      this.config = config;
      this.network = network;
      this.contour = contour;
      this.onSelect = onSelect;
      this.onArea = onArea;
      this.opts = {};
      this.linked = [];
      this.basemap = "hors-ligne";
      this.decoupage = "aucun";
      this.pad = { top: 40, left: 40, right: 40, bottom: 40 };   // place prise par les panneaux flottants
      this.focusArea = null;
      this.rank = this.ranks();
      this.stationLL = new Map(network.stations.map((s) => [s.id, L.latLng(s.latitude, s.longitude)]));
      this.areas = HTB.COMMUNES ? this.indexAreas(HTB.COMMUNES) : null;

      container.classList.add("rs-zoomable", "rs-leaflet");
      const m = (this.map = L.map(container, {
        zoomControl: false, attributionControl: true, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 100,
        minZoom: 7, maxZoom: 18, maxBounds: L.latLngBounds([40.9, 7.9], [43.4, 10.2]), maxBoundsViscosity: 0.8,
      }));
      m.attributionControl.setPrefix("Leaflet");   // crédit en texte : aucune adresse internet dans la page
      [["fond", 210], ["routes", 220], ["decoupage", 350], ["zones-noms", 360], ["halos", 400], ["reseau", 420], ["postes", 440], ["noms", 620]].forEach(([n, z]) => { m.createPane(n).style.zIndex = z; });
      m.getPane("zones-noms").style.pointerEvents = "none";
      m.getPane("noms").style.pointerEvents = "none";
      // Un moteur SVG par calque, pour que l'ordre des calques (découpage < halos < lignes < postes) soit tenu.
      this.R = Object.fromEntries(["decoupage", "halos", "reseau", "postes"].map((p) => [p, L.svg({ pane: p, padding: 0.5 })]));

      // Fond hors ligne : la terre (contour embarqué) sur la mer (couleur du conteneur).
      this.land = L.geoJSON(contour, { pane: "fond", interactive: false, style: { className: "rs-terre-l", color: "#B9C6DE", weight: 1, fillColor: "#FFFFFF", fillOpacity: 1 } });
      // Routes principales du plan hors ligne (OpenStreetMap, embarquées) : liseré puis chaussée, à la
      // manière d'un plan grand public ; les routes secondaires apparaissent en zoomant.
      this.roads = L.layerGroup();
      this.roadLayers = [];
      if (HTB.ROUTES) {
        const rr = L.svg({ pane: "routes", padding: 0.5 });
        const ll = (lines) => lines.map((l) => l.map(([x, y]) => [y, x]));
        for (const [cls, lines] of [["secondaires", HTB.ROUTES.secondaires], ["axes", HTB.ROUTES.axes]]) {
          const bord = L.polyline(ll(lines), { renderer: rr, pane: "routes", interactive: false, className: `rs-route-bord ${cls}`, color: cls === "axes" ? "#E3C777" : "#D8D2C2", lineCap: "round", lineJoin: "round" });
          const voie = L.polyline(ll(lines), { renderer: rr, pane: "routes", interactive: false, className: `rs-route ${cls}`, color: cls === "axes" ? "#FBE7A8" : "#FFFFFF", lineCap: "round", lineJoin: "round" });
          this.roadLayers.push({ cls, bord, voie });
        }
      }
      this.tiles = null;
      this.setBasemap("hors-ligne");

      this.places = L.layerGroup().addTo(m);
      this.areaLayer = L.layerGroup().addTo(m);
      this.areaLabels = L.layerGroup().addTo(m);
      this.net = L.layerGroup().addTo(m);

      container.insertAdjacentHTML("beforeend", `<div class="rs-zoom" role="group" aria-label="Zoom de la carte">
          <button type="button" data-z="in" title="Zoomer (+)" aria-label="Zoomer">${HTB.icon ? HTB.icon("plus", 18) : "+"}</button><span></span>
          <button type="button" data-z="out" title="Dézoomer (−)" aria-label="Dézoomer">${HTB.icon ? HTB.icon("minus", 18) : "−"}</button>
          <button type="button" data-z="fit" class="ajuster" title="Voir tout le réseau (0)" aria-label="Voir tout le réseau">${HTB.icon ? HTB.icon("target", 18) : "⤢"}</button>
          <button type="button" data-z="plein" class="plein" title="Carte seule : masquer ou afficher les panneaux (F)" aria-label="Carte seule" aria-pressed="false">${HTB.icon ? HTB.icon("fit", 18) : "⛶"}</button></div>
        <div class="rs-tuiles-ko" hidden>Fond en ligne inaccessible (pas de connexion ?) : le fond hors ligne reste disponible.</div>`);
      const zoomBox = container.querySelector(".rs-zoom");
      L.DomEvent.disableClickPropagation(zoomBox);
      L.DomEvent.disableScrollPropagation(zoomBox);
      zoomBox.addEventListener("click", (e) => {
        const z = e.target.closest("button")?.dataset.z;
        if (z === "in") m.zoomIn();
        if (z === "out") m.zoomOut();
        if (z === "fit") this.fit();
        if (z === "plein") this.onFullscreen?.();
      });
      L.control.scale({ position: "bottomright", imperial: false, maxWidth: 120 }).addTo(m);

      m.on("zoomend", () => { this.styleRoads(); this.draw(); this.drawAreaLabels(); this.drawPlaces(); this.updateZoomLabel(); });
      m.on("moveend", () => { this.drawAreaLabels(); this.drawPlaces(); });
      m.on("move", () => { if (!this._syncing) this.linked.forEach((o) => o.follow(m.getCenter(), m.getZoom())); });
      // onMapClick (posé par la page) : placement d'un poste du projet ; sinon un clic dans le vide désélectionne.
      m.on("click", (e) => (this.onMapClick ? this.onMapClick(e.latlng) : this.onSelect?.(null)));
      this.fit(false);
      // Tant que l'utilisateur n'a ni déplacé ni zoomé la carte, elle se recadre sur tout le réseau quand sa
      // place change (mise en page, fenêtre redimensionnée).
      this._moved = false;
      m.on("dragstart zoomstart", () => { if (!this._fitting && !this._syncing) this._moved = true; });
      new ResizeObserver(() => { m.invalidateSize({ pan: false }); if (!this._moved) this.fit(false); }).observe(container);
    }

    /** Index des communes et EPCI : poste → commune (point dans le polygone), recherche par nom. */
    indexAreas(data) {
      const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[-'’]/g, " ");
      const epciName = new Map(data.epcis.features.map((f) => [f.properties.code, f.properties.nom]));
      const stationCommune = new Map();
      for (const st of this.network.stations) {
        const f = data.communes.features.find((c) => { const b = c.properties.bbox; return st.longitude >= b[0] && st.longitude <= b[2] && st.latitude >= b[1] && st.latitude <= b[3] && inPolygon([st.longitude, st.latitude], c.geometry); });
        if (f) stationCommune.set(st.id, f.properties.code);
      }
      const items = [
        ...data.communes.features.map((f) => ({ kind: "commune", code: f.properties.code, nom: f.properties.nom, sub: `${f.properties.code} · ${epciName.get(f.properties.epci) || ""}`, key: norm(f.properties.nom + " " + f.properties.code) })),
        ...data.epcis.features.map((f) => ({ kind: "epci", code: f.properties.code, nom: f.properties.nom, sub: `Intercommunalité · ${f.properties.communes} communes`, key: norm(f.properties.nom) })),
        ...this.network.stations.map((s) => ({ kind: "station", code: s.id, nom: s.name, sub: `Poste · ${s.official ? s.official + " · " : ""}${s.id}`, key: norm(`${s.name} ${s.official || ""} ${s.id}`) })),
      ];
      return { data, norm, epciName, stationCommune, items, byCode: new Map([...data.communes.features, ...data.epcis.features].map((f) => [f.properties.code, f])) };
    }

    /** Recherche : communes, EPCI et postes dont le nom (sans accents) contient chaque mot saisi. */
    search(text, limit = 8) {
      if (!this.areas || !text.trim()) return [];
      const words = this.areas.norm(text).split(/\s+/).filter(Boolean);
      const hits = this.areas.items.filter((it) => words.every((w) => it.key.includes(w)));
      const starts = (it) => (it.key.startsWith(words[0]) ? 0 : 1);
      const order = { commune: 0, epci: 1, station: 2 };
      return hits.sort((a, b) => starts(a) - starts(b) || order[a.kind] - order[b.kind] || a.nom.localeCompare(b.nom, "fr")).slice(0, limit);
    }

    /** Informations d'une commune ou d'un EPCI : population, communes, postes situés dans la zone. */
    areaInfo(kind, code) {
      const A = this.areas, f = A?.byCode.get(code);
      if (!f) return null;
      const p = f.properties;
      const communes = kind === "epci" ? A.data.communes.features.filter((c) => c.properties.epci === code) : [f];
      const codes = new Set(communes.map((c) => c.properties.code));
      const stations = this.network.stations.filter((s) => codes.has(A.stationCommune.get(s.id))).map((s) => s.id);
      return { kind, code, nom: p.nom, population: p.population, epci: kind === "commune" ? { code: p.epci, nom: A.epciName.get(p.epci) } : null, communes: communes.length, stations };
    }

    /** Libellé d'une ligne : « Poste A — Poste B » avec les noms affichés, et le circuit s'il y en a plusieurs. */
    lineLabel(l) {
      const n = (id) => this.network.stations.find((s) => s.id === id)?.name || id;
      return `${n(l.from)} — ${n(l.to)}${l.circuit ? ` (${l.circuit})` : ""}`;
    }
    /** Commune d'un poste (code et nom), ou null. */
    communeOf(stationId) {
      const code = this.areas?.stationCommune.get(stationId);
      return code ? { code, nom: this.areas.byCode.get(code).properties.nom } : null;
    }

    // ---------- Fonds et découpage ----------
    setBasemap(id) {
      const b = BASEMAPS[id] || BASEMAPS["hors-ligne"];
      this.basemap = BASEMAPS[id] ? id : "hors-ligne";
      if (this.tiles) { this.map.removeLayer(this.tiles); this.tiles = null; }
      this.el.querySelector(".rs-tuiles-ko")?.setAttribute("hidden", "");
      this.el.dataset.fond = this.basemap;
      // Avec des tuiles, le zoom avance par niveaux entiers (tuiles nettes, sans liseré entre elles) ;
      // sur le fond hors ligne, vectoriel, il reste fin.
      this.map.options.zoomSnap = b.url ? 1 : 0.25;
      this.map.options.zoomDelta = b.url ? 1 : 0.5;
      if (b.url && this.map._loaded && !Number.isInteger(this.map.getZoom())) this.map.setZoom(Math.floor(this.map.getZoom()), { animate: false });
      if (b.url) {
        this.tiles = L.tileLayer(b.url, { maxZoom: 18, maxNativeZoom: b.maxNativeZoom, attribution: b.attribution, crossOrigin: true, className: b.cls || "" });
        let failed = 0;
        this.tiles.on("tileerror", () => { if (++failed === 3) this.el.querySelector(".rs-tuiles-ko")?.removeAttribute("hidden"); });
        this.tiles.on("tileload", () => { failed = 0; this.el.querySelector(".rs-tuiles-ko")?.setAttribute("hidden", ""); });
        this.tiles.addTo(this.map);
        this.map.removeLayer(this.land);
      } else this.land.addTo(this.map);
      if (b.url) this.map.removeLayer(this.roads); else { this.roads.addTo(this.map); this.styleRoads(); }
      if (this.places) this.drawPlaces();
    }

    /** Épaisseur des routes selon le zoom ; les routes secondaires n'apparaissent qu'à partir du zoom 9,5. */
    styleRoads() {
      if (!this.map.hasLayer(this.roads) && !this.roadLayers.length) return;
      const z = this.map.getZoom();
      for (const { cls, bord, voie } of this.roadLayers) {
        const w = cls === "axes" ? (z < 9 ? 1.5 : z < 10.5 ? 2.4 : z < 12 ? 3.6 : 5) : (z < 10.5 ? 1.2 : z < 12 ? 2.2 : 3.4);
        const visible = cls === "axes" || z >= 9.5;
        for (const [layer, weight] of [[bord, w + 1.6], [voie, w]]) {
          if (visible) { layer.setStyle({ weight }); if (!this.roads.hasLayer(layer)) this.roads.addLayer(layer); }
          else this.roads.removeLayer(layer);
        }
      }
      this.roadLayers.forEach(({ voie }) => voie.bringToFront());
    }

    /** Découpage affiché : "aucun", "communes" ou "epci". */
    setDecoupage(mode) {
      this.decoupage = mode;
      this.drawAreas();
      this.drawPlaces();
    }

    drawAreas() {
      this.areaLayer.clearLayers();
      if (!this.areas || this.decoupage === "aucun") { this.drawAreaLabels(); return; }
      const fc = this.decoupage === "epci" ? this.areas.data.epcis : this.areas.data.communes;
      const iso = new Set((this.opts.n1?.isolated_stations || []).map((s) => this.areas.stationCommune.get(s)).filter(Boolean));
      const isoEpci = new Set([...iso].map((c) => this.areas.byCode.get(c)?.properties.epci));
      const touched = (p) => (this.decoupage === "epci" ? isoEpci.has(p.code) : iso.has(p.code));
      const sat = !!BASEMAPS[this.basemap].dark;
      const base = (p) => ({
        pane: "decoupage", renderer: this.R.decoupage,
        className: `rs-zone-l ${this.decoupage}${touched(p) ? " touchee" : ""}${this.focusArea === p.code ? " focus" : ""}${sat ? " sur-satellite" : ""}`,
        color: sat ? "#FFFFFF" : "#5B6B8C", weight: this.focusArea === p.code ? 3 : this.decoupage === "epci" ? 1.6 : 0.7,
        opacity: this.focusArea === p.code ? 1 : this.decoupage === "epci" ? 0.85 : 0.6,
        fillColor: touched(p) ? "#D92D20" : "#1D5BD6", fillOpacity: touched(p) ? 0.14 : 0,
      });
      L.geoJSON(fc, {
        style: (f) => base(f.properties),
        onEachFeature: (f, layer) => {
          const p = f.properties;
          layer.bindTooltip(`<b>${esc(p.nom)}</b>${this.decoupage === "communes" ? `<br>${esc(this.areas.epciName.get(p.epci) || "")}` : `<br>${p.communes} communes`}${touched(p) ? `<br><em>poste isolé dans la zone</em>` : ""}`, { sticky: true, className: "rs-bulle", direction: "top", offset: [0, -8] });
          layer.on("mouseover", () => layer.setStyle({ weight: 2.5, opacity: 1, fillOpacity: touched(p) ? 0.22 : 0.08 }));
          layer.on("mouseout", () => layer.setStyle(base(p)));
          layer.on("click", (e) => { L.DomEvent.stopPropagation(e); if (this.placer(e)) return; this.showArea(this.decoupage === "epci" ? "epci" : "commune", p.code, false); });
        },
      }).addTo(this.areaLayer);
      this.drawAreaLabels();
    }

    /** Noms des zones : EPCI dès le zoom 8, communes à partir du zoom 11 (seulement celles à l'écran). */
    drawAreaLabels() {
      this.areaLabels.clearLayers();
      if (!this.areas || this.decoupage === "aucun") return;
      const z = this.map.getZoom(), view = this.map.getBounds().pad(0.1);
      const fc = this.decoupage === "epci" ? this.areas.data.epcis : this.areas.data.communes;
      if (this.decoupage === "communes" && z < 10.5) return;
      // Les noms des postes passent avant : un nom de zone trop proche d'un poste n'est pas affiché.
      const postes = this.network.stations.map((s) => this.map.latLngToLayerPoint(this.stationLL.get(s.id)));
      for (const f of fc.features) {
        const [lon, lat] = f.properties.label;
        if (!view.contains([lat, lon])) continue;
        const p = this.map.latLngToLayerPoint([lat, lon]);
        if (postes.some((q) => Math.abs(q.x - p.x) < 70 && Math.abs(q.y - p.y) < 16)) continue;
        L.marker([lat, lon], { pane: "zones-noms", interactive: false, keyboard: false,
          icon: L.divIcon({ className: `rs-zone-nom ${this.decoupage}${BASEMAPS[this.basemap].dark ? " sur-satellite" : ""}`, html: `<span>${esc(f.properties.nom.replace(/^(CC|CA) (de la |de l'|du |des |de )?/, ""))}</span>`, iconSize: null }) }).addTo(this.areaLabels);
      }
    }

    /**
     * Noms des villes sur le plan hors ligne, à la manière d'un plan grand public : les communes les plus
     * peuplées d'abord, davantage en zoomant. Une commune qui porte déjà un poste (donc son nom) est omise,
     * comme un nom trop proche d'un poste ou d'un autre nom.
     */
    drawPlaces() {
      this.places.clearLayers();
      if (!this.areas || this.basemap !== "hors-ligne" || this.decoupage === "communes") return;
      const z = this.map.getZoom(), view = this.map.getBounds().pad(0.05);
      const seuil = z < 8.75 ? 2800 : z < 9.75 ? 1400 : z < 10.75 ? 600 : z < 11.75 ? 200 : 0;
      const pris = new Set(this.network.stations.map((s) => s.commune).filter(Boolean));
      const boxes = this.network.stations.map((s) => { const p = this.map.latLngToLayerPoint(this.stationLL.get(s.id)); return [p.x - 60, p.y - 14, p.x + 60, p.y + 14]; });
      const list = this.areas.data.communes.features.filter((f) => (f.properties.population || 0) >= seuil && !pris.has(f.properties.nom))
        .sort((a, b) => (b.properties.population || 0) - (a.properties.population || 0));
      for (const f of list) {
        const [lon, lat] = f.properties.label;
        if (!view.contains([lat, lon])) continue;
        const p = this.map.latLngToLayerPoint([lat, lon]), w = f.properties.nom.length * 3.4 + 6;
        const box = [p.x - w, p.y - 9, p.x + w, p.y + 9];
        if (boxes.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
        boxes.push(box);
        const grande = (f.properties.population || 0) >= 9000;
        L.marker([lat, lon], { pane: "zones-noms", interactive: false, keyboard: false,
          icon: L.divIcon({ className: `rs-ville${grande ? " grande" : ""}`, html: `<span>${esc(f.properties.nom)}</span>`, iconSize: null }) }).addTo(this.places);
      }
    }

    /** Centre la carte sur une commune ou un EPCI, la met en évidence et prévient la page (onArea). */
    showArea(kind, code, fly = true) {
      const f = this.areas?.byCode.get(code);
      if (!f) return;
      if (this.decoupage === "aucun" || (kind === "epci") !== (this.decoupage === "epci")) this.decoupage = kind === "epci" ? "epci" : "communes";
      this.focusArea = code;
      this.drawAreas();
      this.drawPlaces();
      const [x0, y0, x1, y1] = f.properties.bbox;
      if (fly) this.map.flyToBounds([[y0, x0], [y1, x1]], { ...this.padding(30), maxZoom: 13, duration: 0.6 });
      this.onArea?.(this.areaInfo(kind, code));
    }
    clearArea() { this.focusArea = null; this.drawAreas(); }

    /** Centre la carte sur un poste. */
    showStation(id) {
      const ll = this.stationLL.get(id);
      if (ll) this.map.flyTo(ll, Math.max(this.map.getZoom(), 11), { duration: 0.6 });
    }

    // ---------- API commune avec l'ancienne carte ----------
    ranks() {
      const g = new Map();
      for (const l of this.network.lines) { const k = [l.from, l.to].sort().join("|"); g.set(k, [...(g.get(k) || []), l.id]); }
      const out = new Map();
      for (const ids of g.values()) ids.forEach((id, i) => out.set(id, i - (ids.length - 1) / 2));
      return out;
    }
    /** Partage la vue avec d'autres cartes (comparaison côte à côte). */
    link(...maps) { this.linked = maps; }
    follow(center, zoom) { this._syncing = true; this.map.setView(center, zoom, { animate: false }); this._syncing = false; }
    update(opts) {
      const n1Changed = opts.n1 && opts.n1 !== this.opts.n1;
      this.opts = { ...this.opts, ...opts };
      this.draw();
      if (n1Changed && this.decoupage !== "aucun") this.drawAreas();
    }
    bounds() { return L.latLngBounds([...this.stationLL.values()]); }
    /** Place occupée par les panneaux posés sur la carte : la vue utile est ce qui reste. */
    setPadding(pad) {
      const changed = ["top", "left", "right", "bottom"].some((k) => Math.abs((pad[k] ?? this.pad[k]) - this.pad[k]) > 4);
      this.pad = { ...this.pad, ...pad };
      if (changed && !this._moved) this.fit(false);
    }
    padding(extra = 0) {
      const s = this.map.getSize(), p = this.pad;
      // Si les panneaux ne laissent presque rien (petite fenêtre), on ignore leurs marges latérales.
      const side = s.x - p.left - p.right > 260 ? [p.left, p.right] : [24, 24];
      const vert = s.y - p.top - p.bottom > 200 ? [p.top, p.bottom] : [24, 24];
      return { paddingTopLeft: [side[0] + extra, vert[0] + extra], paddingBottomRight: [side[1] + extra, vert[1] + extra] };
    }
    fit(animate = true) {
      this._fitting = true;
      this.map.fitBounds(this.bounds(), { ...this.padding(24), animate });
      this._moved = false;
      setTimeout(() => { this._fitting = false; }, animate ? 400 : 0);
    }
    zoom(f) { if (f > 1) this.map.zoomIn(); else this.map.zoomOut(); }
    focusLine(id) {
      const l = this.network.lines.find((x) => x.id === id);
      if (l) this.map.flyToBounds(L.latLngBounds([this.stationLL.get(l.from), this.stationLL.get(l.to)]), { ...this.padding(80), maxZoom: 12, duration: 0.6 });
    }
    /** Outil de placement actif (onMapClick, posé par la page) : un clic sur une ligne, un poste ou une commune
     *  place l'élément à l'endroit cliqué au lieu de sélectionner l'objet touché. Renvoie true si c'est le cas. */
    placer(e) {
      if (!this.onMapClick) return false;
      this.onMapClick(e.latlng);
      return true;
    }
    updateZoomLabel() { const s = this.el.querySelector(".rs-zoom span"); if (s) s.textContent = `z ${this.map.getZoom().toLocaleString("fr-FR")}`; }

    // ---------- Dessin du réseau ----------
    draw() {
      const o = this.opts, cfg = this.config, ls = cfg.line_states, m = this.map;
      if (!m) return;
      this.net.clearLayers();
      const layers = o.layers || new Set(), show = (id) => layers.has(id);
      const byLine = new Map((o.state?.lines || []).map((l) => [l.id || l.line_id, l]));
      const critical = new Map((o.n1?.risks || []).map((r) => [r.line_id, r]));
      const isolated = new Set(o.n1?.isolated_stations || []);
      const virt = new Set(o.virtual || []);
      const meteo = new Map((o.meteo?.lines || []).map((x) => [x.line_id, x]));
      const k = o.compact ? 0.92 : 1, sat = !!BASEMAPS[this.basemap].dark;
      const P = (ll) => m.latLngToLayerPoint(ll), LL = (p) => m.layerPointToLatLng(p);
      const R = this.R, tags = [];

      if (show("lines")) for (const l of this.network.lines) {
        const a = this.stationLL.get(l.from), b = this.stationLL.get(l.to);
        if (!a || !b) continue;
        const pa = P(a), pb = P(b), dx = pb.x - pa.x, dy = pb.y - pa.y, len = Math.hypot(dx, dy) || 1;
        const off = (this.rank.get(l.id) || 0) * T.gap, nx = (-dy / len) * off, ny = (dx / len) * off;
        const p1 = L.point(pa.x + nx, pa.y + ny), p2 = L.point(pb.x + nx, pb.y + ny), pts = [LL(p1), LL(p2)];
        const key = virt.has(l.id) ? "virtual_outage" : byLine.get(l.id)?.state || "unknown";
        const st = ls[key] || ls.unknown;
        const color = o.colors?.get(l.id) || st.color;
        const hl = o.highlight?.has(l.id);
        const ep = T.line * k * (hl && o.colors ? 1.35 : 1) * (sat ? 1.15 : 1);
        const dash = st.dash ? st.dash.split(" ").map((v) => v * 1.3).join(" ") : null;
        const sel = o.selection?.type === "line" && o.selection.id === l.id;
        const dim = o.dim && o.highlight && !hl ? 0.3 : 1;
        const base = { renderer: R.halos, interactive: false, lineCap: "round" };
        if (hl) L.polyline(pts, { ...base, pane: "halos", color: o.focus === l.id ? "#0B1533" : "#E0218A", opacity: o.focus === l.id ? 0.35 : 0.5, weight: ep + (o.focus === l.id ? 16 : 11) }).addTo(this.net);
        if (show("n1_alerts") && critical.has(l.id) && !o.colors) L.polyline(pts, { ...base, pane: "halos", className: "rs-halo", color: cfg.n1.critical_line.color, opacity: 0.42, weight: ep + 10 }).addTo(this.net);
        if (sel) L.polyline(pts, { ...base, pane: "halos", className: "rs-choisie", color: "#0B1533", opacity: 0.35, weight: ep + 8 }).addTo(this.net);
        if (sat) L.polyline(pts, { ...base, renderer: R.reseau, pane: "reseau", color: "#0B1533", opacity: 0.55 * dim, weight: ep + 3 }).addTo(this.net);
        L.polyline(pts, { ...base, renderer: R.reseau, pane: "reseau", className: "rs-trait", color, weight: ep, opacity: dim, dashArray: dash, lineCap: dash ? "butt" : "round" }).addTo(this.net);
        const hit = L.polyline(pts, { renderer: R.reseau, pane: "reseau", color: "#000", opacity: 0, weight: T.hit, interactive: true, className: "rs-touche" }).addTo(this.net);
        hit.bindTooltip(`<b>${esc(this.lineLabel(l))}</b><br>${esc(st.label)}`, { sticky: true, className: "rs-bulle", direction: "top", offset: [0, -8] });
        hit.on("click", (e) => { L.DomEvent.stopPropagation(e); if (!this.placer(e)) this.onSelect?.({ type: "line", id: l.id }); });
        const mid = L.point((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        const tr = o.transits?.[l.id];
        if (show("transits") && tr != null && key === "energized" && !o.compact && len > 70)
          L.marker(LL(L.point(mid.x + (dy / len) * 11, mid.y - (dx / len) * 11)), { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: "rs-transit-ic", html: `<span>${Math.round(tr)} ${esc(this.config.units?.power || "MW")}</span>`, iconSize: null }) }).addTo(this.net);
        const mt = meteo.get(l.id);
        // Météo affichée : coefficient de capacité dynamique de la ligne (vert au-dessus de 1, orange en dessous).
        if (show("meteo") && mt && mt.factor != null && !o.compact && len > 64)
          L.marker(LL(L.point(mid.x + (dy / len) * 12, mid.y - (dx / len) * 12)), { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: `rs-coef-ic ${mt.factor < 1 ? "bas" : "haut"}`, html: `<span>×${mt.factor.toLocaleString("fr-FR")}</span>`, iconSize: null }) }).addTo(this.net);
        if (show("meteo") && mt && mt.risks.length && !o.compact)
          L.marker(LL(L.point(mid.x - (dy / len) * 16, mid.y + (dx / len) * 16)), { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: "rs-picto-ic", html: picto(mt.risks), iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(this.net);
        if (o.labels?.has(l.id)) {
          const c = L.point(mid.x + (dy / len) * 15, mid.y - (dx / len) * 15);
          tags.push([c.x - 37, c.y - 11, c.x + 37, c.y + 11]);
          L.marker(LL(c), { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: "rs-etiquette-ic", html: `<span style="background:${color}">${esc(l.id.replace(/Poste/g, "P"))}</span>`, iconSize: [74, 22], iconAnchor: [37, 11] }) }).addTo(this.net);
        }
      }

      this.drawProjet(o, R, show, k);
      const r = T.station * k;
      const places = show("station_names") ? this.placeLabels({ r, isolated, selected: o.selection?.type === "station" ? o.selection.id : null, extra: tags, size: o.compact ? 11.5 : T.name }) : new Map();
      for (const st of this.network.stations) {
        const ll = this.stationLL.get(st.id);
        const sel = o.selection?.type === "station" && o.selection.id === st.id;
        const iso = show("n1_alerts") && isolated.has(st.id) && !o.colors;
        if (iso) L.circleMarker(ll, { renderer: R.postes, pane: "postes", className: "rs-pulse", radius: r + 8, color: cfg.n1.isolated_station.color, weight: 3, fill: false, interactive: false }).addTo(this.net);
        if (sel) L.circleMarker(ll, { renderer: R.postes, pane: "postes", radius: r + 6, color: "#FE5815", weight: 3, fill: false, interactive: false }).addTo(this.net);
        if (show("stations")) {
          const c = L.circleMarker(ll, { renderer: R.postes, pane: "postes", className: "rs-pastille-l", radius: r, color: "#FFFFFF", weight: 2, fillColor: cfg.stations.color, fillOpacity: 1 }).addTo(this.net);
          const com = this.communeOf(st.id);
          c.bindTooltip(`<b>${esc(st.name)}</b><br>${esc(st.commune && st.commune !== st.name ? `${st.commune} · ${st.id}` : st.id)}${isolated.has(st.id) ? "<br><em>isolé</em>" : ""}`, { className: "rs-bulle", direction: "top", offset: [0, -10] });
          c.on("click", (e) => { L.DomEvent.stopPropagation(e); if (!this.placer(e)) this.onSelect?.({ type: "station", id: st.id }); });
        }
        const lab = places.get(st.id);
        if (lab) L.marker(ll, { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: `rs-nom-ic${sat ? " sur-satellite" : ""}`, html: `<span style="font-size:${lab.size}px">${esc(st.name)}</span>`, iconSize: [lab.w, lab.h], iconAnchor: [lab.ax, lab.ay] }) }).addTo(this.net);
      }
    }

    /**
     * Projet de réseau (o.projet = HTB.projet.active) : lignes et postes ajoutés, en pointillés s'ils sont
     * virtuels, en trait plein s'ils sont physiques. Cliquables : sélection « pline » (clé) ou « pstation ».
     */
    drawProjet(o, R, show, k) {
      const p = o.projet, ls = this.config.line_states;
      if (!p || (!p.lines.length && !p.stations.length)) return;
      const pos = (id) => this.stationLL.get(id) || ((s) => s && L.latLng(s.lat, s.lon))(p.stations.find((x) => x.id === id));
      const sel = (type, id) => o.selection?.type === type && o.selection.id === id;
      const risky = new Set((o.n1?.risks || []).map((r) => r.line_id));
      if (show("lines")) for (const l of p.lines) {
        const a = pos(l.from), b = pos(l.to);
        if (!a || !b) continue;
        const coupee = (o.virtual || []).includes(HTB.projet.lineId(l)); // ligne physique consignée dans la simulation
        const st = coupee ? ls.virtual_outage : l.physical ? ls.planned_line || ls.virtual_addition : ls.virtual_addition;
        const ep = T.line * k, base = { renderer: R.halos, interactive: false, lineCap: "round" };
        if (sel("pline", l.key)) L.polyline([a, b], { ...base, pane: "halos", color: "#0B1533", opacity: 0.35, weight: ep + 8 }).addTo(this.net);
        if (show("n1_alerts") && risky.has(HTB.projet.lineId(l))) L.polyline([a, b], { ...base, pane: "halos", className: "rs-halo", color: this.config.n1.critical_line.color, opacity: 0.42, weight: ep + 10 }).addTo(this.net);
        L.polyline([a, b], { ...base, renderer: R.reseau, pane: "reseau", color: st.color, weight: ep, dashArray: st.dash ? st.dash.split(" ").map((v) => v * 1.3).join(" ") : null, lineCap: st.dash ? "butt" : "round" }).addTo(this.net);
        const hit = L.polyline([a, b], { renderer: R.reseau, pane: "reseau", color: "#000", opacity: 0, weight: T.hit, interactive: true, className: "rs-touche rs-touche-projet" }).addTo(this.net);
        hit.bindTooltip(`<b>${esc(o.projetLabel?.(l) || HTB.projet.lineId(l))}</b><br>${esc(st.label)}`, { sticky: true, className: "rs-bulle", direction: "top", offset: [0, -8] });
        hit.on("click", (e) => { L.DomEvent.stopPropagation(e); if (!this.placer(e)) this.onSelect?.({ type: "pline", id: l.key }); });
      }
      if (!show("stations")) return;
      const r = T.station * k, green = (ls.planned_line || ls.virtual_addition).color;
      for (const st of p.stations) {
        const ll = L.latLng(st.lat, st.lon);
        if (sel("pstation", st.id)) L.circleMarker(ll, { renderer: R.postes, pane: "postes", radius: r + 6, color: "#FE5815", weight: 3, fill: false, interactive: false }).addTo(this.net);
        if (show("n1_alerts") && (o.n1?.isolated_stations || []).includes(st.id)) L.circleMarker(ll, { renderer: R.postes, pane: "postes", className: "rs-pulse", radius: r + 8, color: this.config.n1.isolated_station.color, weight: 3, fill: false, interactive: false }).addTo(this.net);
        const c = L.circleMarker(ll, { renderer: R.postes, pane: "postes", className: "rs-pastille-projet", radius: r + 1, color: green, weight: 3, dashArray: st.physical ? null : "3 3", fillColor: st.physical ? green : "#FFFFFF", fillOpacity: 1 }).addTo(this.net);
        c.bindTooltip(`<b>${esc(st.name)}</b><br>${st.physical ? "Poste du projet (physique)" : "Poste virtuel"}`, { className: "rs-bulle", direction: "top", offset: [0, -10] });
        c.on("click", (e) => { L.DomEvent.stopPropagation(e); if (!this.placer(e)) this.onSelect?.({ type: "pstation", id: st.id }); });
        if (show("station_names")) L.marker(ll, { pane: "noms", interactive: false, keyboard: false, icon: L.divIcon({ className: "rs-nom-ic rs-nom-projet", html: `<span style="font-size:${T.name}px">${esc(st.name)}</span>`, iconSize: null, iconAnchor: [-r - 6, 9] }) }).addTo(this.net);
      }
    }

    /**
     * Place le nom de chaque poste sans chevaucher un autre nom, un poste ni une étiquette : huit positions
     * essayées autour du poste, les postes choisi, isolés et les plus raccordés d'abord. Un nom sans place
     * libre n'est pas dessiné à ce zoom : il apparaît en zoomant. Calcul en pixels d'écran.
     */
    placeLabels({ r, isolated, selected, extra = [], size }) {
      const m = this.map, degree = new Map();
      for (const l of this.network.lines) for (const id of [l.from, l.to]) degree.set(id, (degree.get(id) || 0) + 1);
      const g = r + 5, cw = size * 0.6, h = Math.ceil(size * 1.25);
      const pos = new Map(this.network.stations.map((s) => [s.id, m.latLngToLayerPoint(this.stationLL.get(s.id))]));
      const obstacles = [...pos.values()].map((p) => [p.x - r - 1, p.y - r - 1, p.x + r + 1, p.y + r + 1]).concat(extra);
      const hit = (b) => obstacles.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      const cx = [...pos.values()].reduce((s, p) => s + p.x, 0) / pos.size;
      const order = [...this.network.stations].sort((a, b) =>
        (b.id === selected) - (a.id === selected) || isolated.has(b.id) - isolated.has(a.id) || (degree.get(b.id) || 0) - (degree.get(a.id) || 0));
      const out = new Map();
      for (const st of order) {
        const p = pos.get(st.id), w = Math.ceil(st.name.length * cw) + 6;
        // [décalage x du coin gauche, décalage y du haut] par rapport au poste
        const c = [[g, -h / 2], [-g - w, -h / 2], [-w / 2, -g - h], [-w / 2, g], [g * 0.7, -g * 0.7 - h], [g * 0.7, g * 0.7], [-g * 0.7 - w, -g * 0.7 - h], [-g * 0.7 - w, g * 0.7]];
        if (p.x < cx) [c[0], c[1]] = [c[1], c[0]];
        let chosen = null;
        for (const [ox, oy] of c) {
          const box = [p.x + ox, p.y + oy, p.x + ox + w, p.y + oy + h];
          if (!hit(box)) { chosen = { ox, oy, box }; break; }
        }
        if (!chosen && st.id === selected) chosen = { ox: c[0][0], oy: c[0][1], box: null };
        if (!chosen) continue;
        if (chosen.box) obstacles.push(chosen.box);
        out.set(st.id, { w, h, ax: -chosen.ox, ay: -chosen.oy, size });
      }
      return out;
    }

    /** Le schéma entier en SVG autonome, produit par le moteur des exports (schema.js) sur les mêmes données. */
    exportSvg(title) {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;left:-10000px;top:0;width:900px;height:1300px;";
      document.body.appendChild(box);
      try {
        const s = new HTB.SchemaMap(box, { config: this.config, network: this.network, contour: this.contour });
        s.opts = { ...this.opts };
        s.draw();
        return s.exportSvg(title);
      } finally { box.remove(); }
    }
  }

  /** Pictogramme d'un risque météo : éclair (orage), rafales, thermomètre (chaleur). */
  function picto(risks) {
    const storm = risks.includes("orage"), wind = risks.includes("vent_fort");
    const body = storm ? `<path d="M1.5,-6 L-3.5,1 L0,1 L-1.5,6 L3.5,-1 L0,-1 Z" fill="#B7791F"/>`
      : wind ? `<path d="M-5,-2.5 H3 a2,2 0 1 0 -2,-2 M-5,1 H5 a2,2 0 1 1 -2,2 M-5,4 H0" fill="none" stroke="#2B7BD8" stroke-width="1.4" stroke-linecap="round"/>`
      : `<path d="M0,-5 V2 M-2,4 a2.4,2.4 0 1 0 4,0" fill="none" stroke="#FE5815" stroke-width="1.6" stroke-linecap="round"/>`;
    return `<svg width="22" height="22" viewBox="-11 -11 22 22"><circle r="10" fill="${storm ? "#FFF3C4" : wind ? "#E3F2FD" : "#FFE3D6"}" stroke="${storm ? "#E8A000" : wind ? "#2B7BD8" : "#FE5815"}" stroke-width="1.6"/>${body}</svg>`;
  }

  /**
   * Nomme chaque poste d'après la commune où il se trouve (coordonnées du poste, contours embarqués).
   * Plusieurs postes dans la même commune : « Commune · nom officiel » si ce nom est connu
   * (config/noms_postes.csv, copié dans noms-postes.js), sinon « Commune 1 », « Commune 2 ». L'identifiant et le nom
   * d'origine restent dans `id` et `official` ; la commune dans `commune`.
   */
  NetworkMap.nameByCommune = function (network, data) {
    if (!data) return;
    const groups = new Map();
    for (const st of network.stations) {
      if (st.official !== undefined || st.latitude == null) continue;
      const f = data.communes.features.find((c) => { const b = c.properties.bbox; return st.longitude >= b[0] && st.longitude <= b[2] && st.latitude >= b[1] && st.latitude <= b[3] && inPolygon([st.longitude, st.latitude], c.geometry); });
      st.official = st.name && st.name !== st.id ? st.name : (HTB.NOMS_POSTES && HTB.NOMS_POSTES[st.id]) || null;
      st.commune = f ? f.properties.nom : null;
      // Nom officiel du poste (config/noms_postes.csv), le même que l'API, le Word et la notice EDF ;
      // la commune reste affichée dans l'infobulle et la fiche du poste. Sans nom officiel : la commune.
      if (st.official) { st.name = st.official; continue; }
      if (f) groups.set(st.commune, [...(groups.get(st.commune) || []), st]);
    }
    for (const [commune, list] of groups) {
      if (list.length === 1) { list[0].name = commune; continue; }
      list.sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));
      list.forEach((st, i) => { st.name = `${commune} ${i + 1}`; });
    }
  };
  NetworkMap.BASEMAPS = BASEMAPS;
  HTB.NetworkMap = NetworkMap;
  HTB.esc = esc;
})(window.HTB);
