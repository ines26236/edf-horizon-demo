// Dates de l'interface : chaînes ISO sans fuseau (« 2025-03-01T08:00:00 »), comme dans les données.
// En interne, elles sont lues comme des instants UTC pour additionner des heures sans effet de fuseau.
window.HTB = window.HTB || {};
(function (HTB) {
  const HOUR = 3600000;
  const toMs = (t) => Date.parse(t.length === 16 ? t + ":00Z" : t.replace(/Z$/, "") + "Z");
  const fromMs = (ms) => new Date(ms).toISOString().slice(0, 19);
  const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

  HTB.time = {
    toMs,
    fromMs,
    addHours: (t, h) => fromMs(toMs(t) + h * HOUR),
    floorHour: (t) => fromMs(Math.floor(toMs(t) / HOUR) * HOUR),
    clamp: (t, min, max) => (t < min ? min : t > max ? max : t),
    /** Valeur d'un <input type="datetime-local"> : « 2025-03-01T08:00 ». */
    toInput: (t) => t.slice(0, 16),
    fromInput: (v) => (v.length === 16 ? v + ":00" : v),
    /** « lun. 3 mars 2025, 08:00 ». */
    label: (t) => {
      const d = new Date(toMs(t));
      return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, "0")}:00`;
    },
    short: (t) => {
      const d = new Date(toMs(t));
      return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}h`;
    },
  };
})(window.HTB);
