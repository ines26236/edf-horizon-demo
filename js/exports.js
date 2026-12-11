// Exports : planche cartographique (SVG, PNG), rapport de situation (PDF, Word) et statistiques (Excel).
// La planche vient de planche.js ; le rapport PDF et le rapport Word partagent la même mise en page (bandeau,
// synthèse, carte aux lignes numérotées, tableau des lignes hors tension et de leurs contraintes, risques N-1,
// météo). En mode API, Word et Excel sont produits par le serveur (src/exports/) ; en mode démo, ils sont
// composés dans le navigateur : Word au format MHTML, Excel en vrai classeur .xlsx (archive ZIP sans compression).
window.HTB = window.HTB || {};
(function (HTB) {
  const esc = HTB.esc;
  const stamp = (t) => t.slice(0, 13).replace("T", "-") + "h";

  function download(content, name, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /** Rend un SVG en image ; `scale` multiplie sa taille, `width` impose une largeur en pixels. */
  async function toPng(svgText, scale = 1, width = null) {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error("rendu du schéma impossible")); img.src = url; });
    const c = document.createElement("canvas");
    if (width) scale = width / (img.naturalWidth || 1280);
    c.width = Math.round((img.naturalWidth || 1280) * scale);
    c.height = Math.round((img.naturalHeight || 1600) * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    return c;
  }

  /** Une ligne CSV (séparateur « ; », comme l'attend Excel en français). */
  const csvRow = (cells) => cells.map((c) => {
    const v = c == null ? "" : typeof c === "number" ? String(c).replace(".", ",") : String(c);
    return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(";");


  const NAVY = "#001A70", ORANGE = "#FE5815";
  const sheetDoc = (doc) => ({ ...doc, contour: HTB.CONTOUR });
  const dateLongue = (t) => { const j = new Date(HTB.time.toMs(t)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); return `${j.charAt(0).toUpperCase()}${j.slice(1)}, ${t.slice(11, 13)} h ${t.slice(14, 16)}`; };
  const court = (t) => (t ? `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)} ${t.slice(11, 13)} h` : "—");

  /**
   * Corps du rapport de situation, commun au PDF et à Word : des tableaux simples (Word ne comprend ni flex ni
   * grille), tailles en points. `carte` est le HTML de la carte (SVG en ligne pour le PDF, image pour Word).
   * doc : { t, state, n1, config, network, virtual, meteo, constraintsByLine, lineLabel, stationName, lisible, simulation }
   */
  function reportBody(doc, numbers, carte) {
    const { state, n1, config } = doc, ls = config.line_states, virt = new Set(doc.virtual || []);
    const lisible = doc.lisible || ((x) => x), nom = doc.stationName, ligne = doc.lineLabel;
    const k = HTB.sheet.kpis(doc), regime = state.source === "historical" ? "État historique" : "État prévisionnel";
    const th = (t, w) => `<th${w ? ` width="${w}"` : ""} bgcolor="${NAVY}" style="background:${NAVY};color:#fff;text-align:left;font-size:9pt;padding:5pt 6pt;border:1px solid ${NAVY}">${t}</th>`;
    const td = (t, extra = "") => `<td style="padding:5pt 6pt;border:1px solid #C9D2E3;font-size:9.5pt;vertical-align:top;${extra}">${t}</td>`;
    const h2 = (n, t) => `<h2 style="font-size:13pt;color:${NAVY};margin:16pt 0 6pt;border-bottom:1.5pt solid ${ORANGE};padding-bottom:3pt">${n}. ${t}</h2>`;
    const rec = new Map(state.lines.map((l) => [l.id || l.line_id, l]));
    const ouvertes = [...numbers.entries()].sort((a, b) => a[1] - b[1]).map(([id, n]) => {
      const r = rec.get(id) || {}, st = ls[virt.has(id) ? "virtual_outage" : r.state] || ls.unknown, ctr = doc.constraintsByLine?.[id] || [];
      return `<tr>${td(`<b>${n}</b>`, "text-align:center")}${td(`<b>${esc(ligne(id))}</b><br><span style="color:#5B6779;font-size:8.5pt">${esc(id)}</span>`)}
        ${td(`<span style="color:${st.color};font-weight:bold">■</span> ${esc(st.label)}`)}${td(r.start ? `du ${esc(court(r.start))}<br>au ${esc(court(r.end))}` : "—", "white-space:nowrap")}${td(esc(r.record_id || "—"))}
        ${td(ctr.length ? ctr.map((c) => `<p style="margin:0 0 3pt">• ${esc(lisible(c.text))}</p>`).join("") : `<span style="color:#5B6779">Aucune contrainte enregistrée</span>`)}</tr>`;
    }).join("");
    const isoles = n1?.isolated_stations || [], risques = n1?.risks || [];
    const meteo = doc.meteo?.available ? doc.meteo : null, exposees = (meteo?.lines || []).filter((m) => m.risks.length);
    const RISQUE = { orage: "orage", vent_fort: "rafales", chaleur: "chaleur" };
    const edite = new Date().toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    return `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td bgcolor="${NAVY}" style="background:${NAVY};padding:12pt 14pt;border-bottom:3pt solid ${ORANGE}">
        <p style="margin:0;color:#fff;font-size:18pt;font-weight:bold">Réseau HTB Corse</p>
        <p style="margin:2pt 0 0;color:#C5CFF0;font-size:10.5pt">Rapport de situation · ${esc(regime)}${doc.simulation ? " · simulation" : ""}</p></td>
        <td bgcolor="${NAVY}" align="right" style="background:${NAVY};padding:12pt 14pt;border-bottom:3pt solid ${ORANGE};text-align:right">
        <p style="margin:0;color:#fff;font-size:12pt;font-weight:bold">${esc(dateLongue(doc.t))}</p>
        <p style="margin:2pt 0 0;color:#C5CFF0;font-size:9pt">EDF Horizon · prototype pédagogique</p></td></tr></table>
      <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:10pt"><tr>${k.map((c) => `<td width="25%" bgcolor="#F6F8FC" style="background:#F6F8FC;border:1px solid #D5DDEA;padding:7pt 9pt">
        <span style="font-size:17pt;font-weight:bold;color:${c.alerte ? "#B42318" : NAVY}">${esc(c.valeur)}</span><br><span style="font-size:8.5pt;color:#5B6779">${esc(c.libelle.join(" "))}</span></td>`).join("")}</tr></table>
      ${h2(1, "Carte de situation")}<div style="text-align:center">${carte}</div>
      <br clear="all" style="page-break-before:always">
      ${h2(2, "Lignes hors tension et contraintes associées")}
      ${ouvertes ? `<p style="font-size:9pt;color:#5B6779;margin:0 0 6pt">Les numéros renvoient aux pastilles de la carte.</p>
        <table width="100%" cellspacing="0" style="border-collapse:collapse"><thead><tr>${th("N°", "5%")}${th("Ligne", "21%")}${th("État", "15%")}${th("Période", "19%")}${th("Référence", "9%")}${th("Contraintes", "31%")}</tr></thead><tbody>${ouvertes}</tbody></table>`
        : `<p style="font-size:10pt">Toutes les lignes sont sous tension à cet instant.</p>`}
      ${h2(3, "Risques N-1")}
      <p style="font-size:10pt;margin:0 0 6pt"><b>Postes isolés du réseau principal :</b> ${isoles.length ? esc(isoles.map(nom).join(", ")) : "aucun"}.</p>
      ${risques.length ? `<table width="100%" cellspacing="0" style="border-collapse:collapse"><thead><tr>${th("Ligne critique", "45%")}${th("Sa perte isolerait", "55%")}</tr></thead><tbody>
        ${risques.map((r) => `<tr>${td(`<b>${esc(ligne(r.line_id))}</b>`)}${td(esc(r.isolated_stations.map(nom).join(", ")))}</tr>`).join("")}</tbody></table>` : `<p style="font-size:10pt">Aucune ligne dont la perte isolerait un poste.</p>`}
      ${meteo ? `${h2(4, "Météo du réseau")}${exposees.length ? `<table width="100%" cellspacing="0" style="border-collapse:collapse"><thead><tr>${th("Ligne exposée", "40%")}${th("Risque", "24%")}${th("Température", "18%")}${th("Rafales", "18%")}</tr></thead><tbody>
        ${exposees.map((m) => `<tr>${td(`<b>${esc(ligne(m.line_id))}</b>`)}${td(esc(m.risks.map((r) => RISQUE[r] || r).join(", ")))}${td(`${m.temperature} °C`)}${td(`${m.gust} km/h`)}</tr>`).join("")}</tbody></table>` : `<p style="font-size:10pt">Aucune ligne exposée à un risque météo.</p>`}
        <p style="font-size:8.5pt;color:#5B6779;margin:4pt 0 0">${esc(meteo.source || "")}. Coefficients indicatifs.</p>` : ""}
      <p style="margin-top:18pt;padding-top:6pt;border-top:1px solid #D5DDEA;font-size:8pt;color:#5B6779">${esc(doc.source || "Données de démonstration (contraintes fictives).")} Document édité le ${esc(edite)} par EDF Horizon, prototype pédagogique.</p>`;
  }

  // ---------- Classeur Excel (.xlsx) écrit dans le navigateur : archive ZIP sans compression ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const [name, text] of files) {
      const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034B50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
      local.setUint32(14, crc, true); local.setUint32(18, d.length, true); local.setUint32(22, d.length, true); local.setUint16(26, n.length, true);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014B50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, d.length, true); cen.setUint32(24, d.length, true); cen.setUint16(28, n.length, true); cen.setUint32(42, offset, true);
      parts.push(local.buffer, n, d); central.push(cen.buffer, n);
      offset += 30 + n.length + d.length;
    }
    const size = central.reduce((s, x) => s + (x.byteLength ?? x.length), 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const colName = (i) => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  /**
   * Classeur : feuilles { name, title, note, widths, head, rows }. Styles : 1 en-tête (blanc sur bleu foncé),
   * 2 titre, 3 entier, 4 une décimale, 5 note grise, 6 texte en gras. Un nombre dans rows est écrit en nombre.
   */
  function workbook(sheets) {
    const sheetXml = (sh) => {
      const lines = [];
      let r = 0;
      const row = (cells, style) => { r++; lines.push(`<row r="${r}"${style === 1 ? ' ht="22" customHeight="1"' : ""}>${cells.map((v, i) => {
        if (v == null || v === "") return "";
        const ref = `${colName(i)}${r}`;
        if (typeof v === "number") return `<c r="${ref}" s="${style ?? (Number.isInteger(v) ? 3 : 4)}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${style != null ? ` s="${style}"` : i === 0 && style == null ? ' s="6"' : ""}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join("")}</row>`); };
      row([sh.title], 2);
      if (sh.note) row([sh.note], 5);
      r++;
      row(sh.head, 1);
      const headRow = r;
      sh.rows.forEach((x) => row(x));
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
        <cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
        <sheetData>${lines.join("")}</sheetData><autoFilter ref="A${headRow}:${colName(sh.head.length - 1)}${Math.max(headRow, r)}"/></worksheet>`;
    };
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.0"/></numFmts>
      <fonts count="5"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF001A70"/><name val="Arial"/></font><font><i/><sz val="9"/><color rgb="FF5B6779"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF001A70"/></patternFill></fill></fills>
      <borders count="2"><border/><border><bottom style="thin"><color rgb="FFD5DDEA"/></bottom></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="7"><xf fontId="0" borderId="1" applyBorder="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment vertical="center"/></xf><xf fontId="2" applyFont="1"/>
        <xf fontId="0" numFmtId="3" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf fontId="0" numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf fontId="3" applyFont="1"/><xf fontId="4" borderId="1" applyFont="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const files = [
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${xml(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", styles],
      ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh)]),
    ];
    return zip(files);
  }

  HTB.exports = {
    /**
     * Statistiques en CSV (mode démo ; l'API produit un classeur Excel) : une section par tableau,
     * séparées par une ligne vide. nom(id) et ligne(id) donnent les libellés affichés.
     */
    dashboardCsv(d, { nom, ligne, power = "MW" }) {
      const k = d.kpis, pct = (h) => Math.round((h / d.hours) * 1000) / 10;
      const sections = [
        [["Indicateur", "Valeur", "Unité"],
          ["Données", d.period === "historical" ? "Historique des consignations" : "Programme prévisionnel des travaux", ""],
          ["Début de la période", d.start.replace("T", " "), ""], ["Fin de la période (heure incluse)", d.end.replace("T", " "), ""],
          ["Durée de la période", d.hours, "h"], ["Coupures de lignes", k.episodes, ""], ["Durée moyenne d'une coupure", k.mean_episode_h, "h"],
          ["Heures-lignes coupées", k.line_hours_out, "h"], ["Au moins une ligne coupée", k.hours_with_outage, "h"],
          ["Au moins une ligne coupée (part du temps)", pct(k.hours_with_outage), "%"], ["Au moins un poste isolé", k.hours_with_isolation, "h"],
          ["Au moins un poste isolé (part du temps)", pct(k.hours_with_isolation), "%"], ["Postes isolés au moins une fois", k.stations_isolated, ""],
          ["Coupures simultanées (max.)", k.max_simultaneous, ""], ["Premier instant du maximum", (k.max_simultaneous_at || "").replace("T", " "), ""],
          ["Lignes critiques en moyenne", k.mean_critical_lines, ""]],
        [["Mois", "Heures avec une ligne coupée", "Heures avec un poste isolé", "Coupures commencées", "Heures-lignes coupées"],
          ...d.monthly.map((m) => [m.month, m.hours_with_outage, m.hours_with_isolation, m.episodes, m.line_hours_out])],
        [["Ligne", "Identifiant", "Coupures", "Heures coupée", "Plus longue (h)", "Début de la plus longue"],
          ...d.lines.map((x) => [ligne(x.line_id), x.line_id, x.episodes, x.hours, x.longest_h, (x.longest_start || "").replace("T", " ")])],
        [["Poste isolé", "Identifiant", "Fois isolé", "Heures isolé"], ...d.stations.map((x) => [nom(x.station), x.station, x.times_isolated, x.hours_isolated])],
        [["Ligne critique", "Identifiant", "Heures critique", "Part du temps (%)"],
          ...d.critical_lines.map((x) => [ligne(x.line_id), x.line_id, x.hours_critical, pct(x.hours_critical)])],
        [["Reprise N-2 : poste", "Identifiant", "Semaines en déficit", "Semaines étudiées", `Déficit max. (${power})`, "Semaine du max."],
          ...d.backup.map((x) => [nom(x.station), x.station, x.weeks_deficit, d.weeks, x.max_deficit_mw, x.week_of_max])],
      ];
      const csv = "\ufeff" + sections.map((rows) => rows.map(csvRow).join("\r\n")).join("\r\n\r\n") + "\r\n";
      download(new Blob([csv], { type: "text/csv;charset=utf-8" }), `statistiques-${d.start.slice(0, 10)}-au-${d.end.slice(0, 10)}.csv`);
    },

    /**
     * Statistiques en classeur Excel (mode démo ; en mode API le serveur produit le sien) : une feuille par
     * tableau, en-têtes figés et filtrables, nombres écrits en nombres. nom(id) et ligne(id) : libellés affichés.
     */
    dashboardXlsx(d, { nom, ligne, power = "MW" }) {
      const k = d.kpis, pct = (h) => Math.round((h / d.hours) * 1000) / 10, dt = (t) => (t || "").replace("T", " ").slice(0, 16);
      const periode = `Du ${dt(d.start)} au ${dt(d.end)} · ${d.period === "historical" ? "historique des consignations" : "programme prévisionnel des travaux"}`;
      const note = `${periode} · EDF Horizon, prototype pédagogique (données de démonstration)`;
      const blob = workbook([
        { name: "Synthèse", title: "Réseau HTB Corse — statistiques de la période", note, widths: [44, 16, 10], head: ["Indicateur", "Valeur", "Unité"], rows: [
          ["Durée de la période", d.hours, "h"], ["Temps avec au moins un poste isolé", k.hours_with_isolation, "h"], ["Part du temps avec un poste isolé", pct(k.hours_with_isolation), "%"],
          ["Postes isolés au moins une fois", k.stations_isolated, "postes"], ["Coupures de lignes", k.episodes, "coupures"], ["Durée moyenne d'une coupure", k.mean_episode_h, "h"],
          ["Heures-lignes coupées", k.line_hours_out, "h"], ["Temps avec au moins une ligne coupée", k.hours_with_outage, "h"], ["Part du temps avec une ligne coupée", pct(k.hours_with_outage), "%"],
          ["Coupures simultanées (maximum)", k.max_simultaneous, "lignes"], ["Premier instant du maximum", dt(k.max_simultaneous_at), ""], ["Lignes critiques en moyenne", k.mean_critical_lines, "lignes"]] },
        { name: "Par mois", title: "Mois par mois", note, widths: [14, 28, 28, 22, 24], head: ["Mois", "Heures avec une ligne coupée", "Heures avec un poste isolé", "Coupures commencées", "Heures-lignes coupées"],
          rows: d.monthly.map((m) => [m.month, m.hours_with_outage, m.hours_with_isolation, m.episodes, m.line_hours_out]) },
        { name: "Lignes coupées", title: "Lignes les plus coupées", note, widths: [44, 22, 12, 16, 16, 24], head: ["Ligne", "Identifiant", "Coupures", "Heures coupée", "Plus longue (h)", "Début de la plus longue"],
          rows: d.lines.map((x) => [ligne(x.line_id), x.line_id, x.episodes, x.hours, x.longest_h, dt(x.longest_start)]) },
        { name: "Postes isolés", title: "Postes les plus souvent isolés", note, widths: [34, 16, 14, 16], head: ["Poste", "Identifiant", "Fois isolé", "Heures isolé"],
          rows: d.stations.map((x) => [nom(x.station), x.station, x.times_isolated, x.hours_isolated]) },
        { name: "Lignes critiques", title: "Lignes critiques le plus longtemps", note, widths: [44, 22, 18, 20], head: ["Ligne", "Identifiant", "Heures critique", "Part du temps (%)"],
          rows: d.critical_lines.map((x) => [ligne(x.line_id), x.line_id, x.hours_critical, pct(x.hours_critical)]) },
        { name: "Reprise N-2", title: "Déficits de reprise N-2", note, widths: [34, 16, 22, 20, 22, 18], head: ["Poste", "Identifiant", "Semaines en déficit", "Semaines étudiées", `Déficit maximal (${power})`, "Semaine du maximum"],
          rows: d.backup.map((x) => [nom(x.station), x.station, x.weeks_deficit, d.weeks, x.max_deficit_mw, x.week_of_max]) },
      ]);
      download(blob, `statistiques-reseau-htb-${d.start.slice(0, 10)}-au-${d.end.slice(0, 10)}.xlsx`);
    },

    /** Planche cartographique complète en SVG (vectoriel, modifiable). */
    svg(doc) { download(HTB.sheet.build(sheetDoc(doc), { full: true }).svg, `carte-reseau-htb-${stamp(doc.t)}.svg`, "image/svg+xml"); },

    /** La même planche en image PNG haute définition (A4 à environ 240 points par pouce). */
    async png(doc) {
      // Le SVG s'adapte à sa fenêtre : on lui donne une taille en pixels le temps d'en faire une image.
      const c = await toPng(HTB.sheet.build(sheetDoc(doc), { full: true }).svg.replace('width="100%" height="100%"', 'width="1000" height="1414"'), 1, 2000);   // 2000 px de large, soit ~240 points par pouce en A4
      c.toBlob((b) => download(b, `carte-reseau-htb-${stamp(doc.t)}.png`));
    },

    /** Rapport de situation en PDF, par la boîte d'impression du navigateur : la carte reste vectorielle. */
    pdf(doc) {
      const w = window.open("", "_blank");
      if (!w) throw new Error("fenêtre d'impression bloquée par le navigateur");
      const { svg, numbers } = HTB.sheet.build(sheetDoc(doc), { full: false });
      w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Réseau HTB Corse — rapport du ${esc(dateLongue(doc.t))}</title>
        <style>@page{size:A4 portrait;margin:14mm 13mm} *{-webkit-print-color-adjust:exact;print-color-adjust:exact} body{font-family:Arial,Helvetica,sans-serif;color:#101828;margin:0;max-width:184mm}
        svg{width:150mm;height:auto} thead{display:table-header-group} tr{page-break-inside:avoid} h2{page-break-after:avoid}
        @media screen{body{margin:10mm auto;padding:0 6mm}}</style></head>
        <body>${reportBody(doc, numbers, svg)}</body></html>`);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 400);
    },

    /** Rapport de situation Word : document du serveur en mode API, sinon MHTML composé ici (même contenu que le PDF). */
    async word(doc) {
      const url = HTB.api.wordUrl(doc.t, doc.virtual || [], doc.projet || null);
      if (url) { location.href = url; return; }   // mode API : document de src/exports/word.py
      const { svg, numbers, width, height } = HTB.sheet.build(sheetDoc(doc), { full: false });
      const c = await toPng(svg, 2);
      const png = c.toDataURL("image/png").split(",")[1];
      const wPt = 400, hPt = Math.round((wPt * height) / width);
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Réseau HTB Corse</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page Section1{size:595.3pt 841.9pt;margin:42pt 40pt 42pt 40pt} div.Section1{page:Section1} body{font-family:Arial,sans-serif;font-size:10pt;color:#101828} p{margin:0}</style></head>
<body><div class="Section1">${reportBody(doc, numbers, `<img src="carte.png" width="${Math.round(wPt * 1.333)}" height="${Math.round(hPt * 1.333)}" style="width:${wPt}pt;height:${hPt}pt">`)}</div></body></html>`;
      const b = "----=_HTB_" + Date.now();
      const mhtml = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${b}"; type="text/html"\r\n\r\n--${b}\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: 8bit\r\nContent-Location: file:///C:/document.htm\r\n\r\n${html}\r\n\r\n--${b}\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-Location: file:///C:/carte.png\r\n\r\n${png.replace(/.{76}/g, "$&\r\n")}\r\n\r\n--${b}--\r\n`;
      download(new Blob([mhtml], { type: "application/msword" }), `rapport-reseau-htb-${stamp(doc.t)}.doc`);
    },

    /** Corps HTML du rapport (pour les tests et l'aperçu). */
    reportHtml(doc) { const { svg, numbers } = HTB.sheet.build(sheetDoc(doc), { full: false }); return reportBody(doc, numbers, svg); },
  };
})(window.HTB);
