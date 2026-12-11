// La coque de l'interface EDF Horizon : chargement de la configuration et du réseau, navigation entre
// les pages (#/reseau, #/comparer, #/programme, #/tableau, #/methode), mode clair ou sombre.
(async function (HTB) {
  const { api } = HTB;
  const PAGES = { reseau: "Réseau à l'instant", comparer: "Comparer deux états", tableau: "Statistiques", programme: "Programme de travaux", methode: "Méthode & paramétrage" };
  const page = document.getElementById("page");

  // Mode clair ou sombre, retenu d'une visite à l'autre.
  const theme = { get: () => localStorage.getItem("htb-theme") || "clair" };
  const applyTheme = (t) => {
    document.documentElement.dataset.theme = t;
    localStorage.setItem("htb-theme", t);
    const b = document.getElementById("theme");
    b.innerHTML = HTB.icon(t === "sombre" ? "sun" : "moon", 18);
    b.title = t === "sombre" ? "Passer en mode clair" : "Passer en mode sombre";
    b.setAttribute("aria-label", b.title);
  };
  applyTheme(theme.get());
  document.getElementById("theme").onclick = () => applyTheme(theme.get() === "sombre" ? "clair" : "sombre");

  let config, network;
  try {
    [config, network] = await Promise.all([api.config(), api.network(), api.loadAntenna(), api.loadCapacities()]);
    HTB.CONFIG = config;   // configuration active, lue aussi par les calculs de l'interface (météo)
  } catch (err) {
    page.innerHTML = `<div class="card rs-erreur"><h3>L'API ne répond pas</h3><p>${HTB.esc(err.message)}</p><p class="note">Lancer l'API (<code>python -m uvicorn src.api.app:app</code>) ou ouvrir la page sans <code>?api=</code> pour le mode démo.</p></div>`;
    return;
  }
  // Couleurs des états de la configuration, disponibles pour la feuille de style (planning, puces).
  for (const [k, v] of Object.entries(config.line_states)) document.documentElement.style.setProperty(`--etat-${k.replace(/_/g, "-")}`, v.color);
  document.documentElement.style.setProperty("--poste", config.stations.color);
  document.documentElement.style.setProperty("--alerte-n1", config.n1.isolated_station.color);
  // Nom officiel de chaque poste, sinon sa commune (les identifiants PosteNN restent visibles dans le détail).
  HTB.NetworkMap.nameByCommune(network, HTB.COMMUNES);
  // Seul le mode démo est signalé (données fictives) ; en mode API, aucune pastille.
  const pastille = document.getElementById("mode-label");
  if (api.mode === "api") pastille.closest(".pastille-mode").hidden = true;
  else pastille.textContent = "Mode démo · données fictives";
  const ctx = { config, network, t: "2025-03-11T10:00:00" };

  let cleanup = null;
  function route() {
    const id = location.hash.replace("#/", "").split("?")[0] || "reseau";
    const key = PAGES[id] ? id : "reseau";
    cleanup?.();
    document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.page === key));
    document.getElementById("crumb").textContent = PAGES[key];
    page.innerHTML = "";
    page.className = `content content-large page-${key}`;
    document.title = `${PAGES[key]} · EDF Horizon`;
    void page.offsetWidth;   // relance l'animation d'apparition
    cleanup = HTB.pages[key](page, ctx);
  }
  window.addEventListener("hashchange", route);
  route();
})(window.HTB);
