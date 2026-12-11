// Page « Méthode & paramétrage » : d'où viennent les données, comment les impacts sont calculés,
// ce que fait chaque onglet, comment tout se règle sans toucher au code, et les limites.
window.HTB = window.HTB || {};
window.HTB.pages = window.HTB.pages || {};
(function (HTB) {
  HTB.pages.methode = function (root, ctx) {
    const n = ctx.network, m = ctx.config.meteo || {}, api = HTB.api.mode === "api";
    root.innerHTML = `
      <div class="rs-page rs-methode">
        <div class="rs-duo">
          <section class="card"><h4>Les données</h4><ul class="prose">
            <li><b>Topologie</b> : ${n.stations.length} postes et ${n.lines.length} lignes du jeu de démonstration (<code>data/demo/</code>, même structure que le classeur EDF), postes placés par leurs coordonnées.</li>
            <li><b>Noms des postes</b> : noms officiels des postes sources (open data EDF Corse, Licence Ouverte 2.0), autorisés par EDF, dans <code>config/noms_postes.csv</code> ; les identifiants <code>PosteNN</code> restent les clés.</li>
            <li><b>Historique 2025</b> : disponibilité horaire de chaque ligne et transits horaires (base SQLite remplie par <code>scripts/import_data.py</code>).</li>
            <li><b>Prévisionnel 2027</b> : disponibilité horaire et programme des 66 travaux du fichier d'export (<code>evenements_prev</code>). Aucune donnée pour 2026.</li>
            <li><b>Contraintes</b> : textes par ligne, <b>fictifs</b>. <b>Postes en antenne</b> : charge hebdomadaire et limites de reprise N-2 (hiver et été).</li>
            <li><b>Open data</b> : capacités d'accueil des postes (EDF Corse), communes et EPCI (geo.api.gouv.fr), météo journalière 2025 (Open-Meteo, CC BY 4.0). Tout est copié dans le dépôt : aucun appel réseau pendant l'utilisation.</li>
            <li><b>Mode ${api ? "API" : "démo"}</b> : ${api ? "les calculs (état, différence, contraintes, N-1, statistiques) sont faits en Python par l'API FastAPI." : "le navigateur refait les mêmes calculs sur <code>web/js/demo-data.js</code>, sans serveur ; ce mode ajoute des états « dégradé » fictifs pour l'illustration."}</li>
          </ul></section>
          <section class="card"><h4>Le calcul des impacts</h4><ul class="prose">
            <li><b>État à l'instant</b> : historique pour 2025, prévisionnel pour 2027 ; une date hors de ces périodes est refusée par l'API.</li>
            <li><b>Analyse N-1</b> (<code>src/core/n1.py</code>) : un poste est alimenté s'il reste relié au plus grand ensemble du réseau ; une ligne est <b>critique</b> si sa perte isolerait des postes.</li>
            <li><b>Capacité de reprise</b> (<code>src/core/backup.py</code>) : pour chaque poste isolé ou menacé, charge de la semaine comparée à sa limite de reprise de la saison ; un dépassement est un <b>déficit</b>.</li>
            <li><b>Éditer</b> : consigner virtuellement des lignes, ou ajouter des postes et des lignes en <b>projet</b> (virtuels, ou physiques intégrables à la base), et voir aussitôt l'effet sur les postes isolés et les lignes critiques.</li>
            <li><b>Conflits de travaux</b> : deux chantiers qui se recouvrent et qui, ensemble, isolent un poste qu'aucun des deux n'isole seul (chaque paire jugée sur le réseau complet).</li>
            <li><b>Statistiques</b> (<code>src/core/dashboard.py</code>) : la période est découpée aux débuts et fins de coupure, une analyse N-1 par intervalle, pondérée par sa durée.</li>
            <li><b>Météo du réseau</b> : capacité dynamique relative, bilan thermique simplifié I² ∝ (Tc − Ta)(h0 + h1√v) avec un <b>vent prudent fixe</b>, borné à [0,7 ; 1,5] ; seule la température de l'air la fait varier. Alertes : rafales ≥ ${m.gust_alert_kmh ?? "?"} km/h, chaleur si la <b>moyenne</b> du jour atteint ${m.heat_alert_mean_c ?? "?"} °C.</li>
          </ul></section>
        </div>
        <div class="rs-duo">
          <section class="card"><h4>Les onglets</h4><ul class="prose">
            <li><b>Carte du réseau</b> : état à une date et une heure, couches, contraintes des lignes ouvertes avec sous-schémas, risques N-1 ; <b>curseur temporel</b> avec les repères des coupures (molette : zoom de l'année au jour).</li>
            <li><b>Comparer deux états</b> : A et B sur le même curseur, carte « différence » ou côte à côte, changements et contraintes apparues ou levées.</li>
            <li><b>Statistiques</b> : coupures, heures avec un poste isolé, postes et lignes les plus exposés, déficits de reprise, sur une période choisie.</li>
            <li><b>Programme de travaux</b> : planning des chantiers 2027, conflits, import d'un autre programme.</li>
            <li><b>Exports</b> : schéma en SVG, PNG ou PDF ; <b>rapport Word</b> de la journée ou de la simulation (schéma, contraintes, alertes N-1, reprise) ; statistiques en Excel${api ? "" : " (CSV en mode démo)"}.</li>
          </ul></section>
          <section class="card"><h4>Paramétrer sans toucher au code</h4><ul class="prose">
            <li><code>config/config.yaml</code>, section <code>display</code> : libellés, couleurs et traits des états, postes, alertes N-1, comparaison, couches et leur visibilité, unités, paramètres et seuils météo. L'interface les lit par <code>GET /config</code> (mode API) ou dans sa copie de démonstration.</li>
            <li><code>paths</code> : classeur source, base, noms des postes, open data, fichier des ajouts du projet. <code>analysis</code> : mois d'hiver pour la reprise, limites du projet. <code>demo</code> : génération du jeu et rattachements de postes (<code>station_aliases</code>). <code>api.allowed_origins</code> : adresses autorisées pour un déploiement.</li>
            <li><code>config/noms_postes.csv</code> : nom affiché de chaque poste.</li>
          </ul></section>
        </div>
        <section class="card"><h4>Limites</h4><ul class="prose">
          <li>Analyse <b>topologique</b> : ni transits recalculés, ni surcharges, ni tensions ; les transits fournis ne se reportent pas quand une ligne est coupée.</li>
          <li>Ni transformateurs, ni disjoncteurs, ni jeux de barres dans les données : sous-schémas des postes génériques, seules les lignes sont consignables.</li>
          <li>Données 2025 et 2027 seulement ; météo 2025 seulement, sans orage dans l'archive.</li>
          <li>À faire confirmer par EDF : la correspondance des noms des postes et le rattachement de « LORETO » au poste Loreto (Poste24).</li>
          <li><b>Prototype pédagogique</b> : il ne doit pas guider des manœuvres réelles. Liste complète dans <code>docs/limites.md</code>.</li>
        </ul></section>
      </div>`;
    return () => {};
  };
})(window.HTB);
