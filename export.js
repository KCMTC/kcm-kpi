// =============================================================================
// Fabrication d'un fichier Excel (.xlsx) dans le navigateur, sans bibliothèque.
// KCM_EXPORT.excel(feuilles) → Blob ; KCM_EXPORT.telecharger(blob, nom).
//   feuille : { nom, largeurs: [..], lignes: [[cellule..]..], figer: n, filtre: 'A1:C9', fusions: ['A1:C1'] }
//   cellule : null, ou { v: nombre | texte | 'AAAA-MM-JJ' (style date), s: style }
// =============================================================================
(() => {
    const FORMATS = {
        eur: [164, '#,##0.00 "€"'], dec: [165, '#,##0.0'], signe: [166, '+#,##0;-#,##0;0'], date: [167, 'dd/mm/yyyy'],
        ecart: [168, '+0%;-0%;0%'], pts: [169, '+0.0" pts";-0.0" pts";0" pt"'], pct: [9], ent: [3]
    };
    const POLICES = [
        '<sz val="11"/><name val="Calibri"/>',
        '<b/><sz val="11"/><name val="Calibri"/>',
        '<b/><sz val="16"/><color rgb="FF0F6B3E"/><name val="Calibri"/>',
        '<i/><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/>',
        '<b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/>'
    ];
    // Style → [format, police, fond, bordure, alignement]
    const STYLES = {
        defaut: [0, 0, 0, 0, ''], titre: [0, 2, 0, 0, ''], note: [0, 3, 0, 0, ''], entete: [0, 4, 2, 1, 'center'],
        groupe: [0, 1, 3, 1, ''], txt: [0, 0, 0, 1, ''], gras: [0, 1, 0, 1, '']
    };
    Object.keys(FORMATS).forEach(k => {
        STYLES[k] = [FORMATS[k][0], 0, 0, 1, ''];
        STYLES[k + 'Gras'] = [FORMATS[k][0], 1, 0, 1, ''];
    });
    const NOMS_STYLES = Object.keys(STYLES);

    const xml = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    // 0 → A, 25 → Z, 26 → AA
    const colonne = k => {
        let s = '';
        for (let n = k + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
        return s;
    };
    const ENTETE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const NSP = 'http://schemas.openxmlformats.org/package/2006/';
    const serieDate = d => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000 + 25569;

    function stylesXml() {
        const perso = Object.values(FORMATS).filter(f => f[1]);
        const trait = c => `<${c} style="thin"><color rgb="FFD5DDE5"/></${c}>`;
        const fond = c => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`;
        const xf = k => {
            const [f, p, d, b, a] = STYLES[k];
            return `<xf numFmtId="${f}" fontId="${p}" fillId="${d}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"`
                + (a ? ` applyAlignment="1"><alignment horizontal="${a}" vertical="center" wrapText="1"/></xf>` : '/>');
        };
        return `${ENTETE}<styleSheet xmlns="${NS}">`
            + `<numFmts count="${perso.length}">${perso.map(f => `<numFmt numFmtId="${f[0]}" formatCode="${xml(f[1])}"/>`).join('')}</numFmts>`
            + `<fonts count="${POLICES.length}">${POLICES.map(p => `<font>${p}</font>`).join('')}</fonts>`
            + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fond('FF0F6B3E')}${fond('FFE7F4EC')}</fills>`
            + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(trait).join('')}<diagonal/></border></borders>`
            + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + `<cellXfs count="${NOMS_STYLES.length}">${NOMS_STYLES.map(xf).join('')}</cellXfs>`
            + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }

    function feuilleXml(f, textes) {
        const cellule = (c, x, y) => {
            if (!c) return '';
            const ref = `r="${colonne(x)}${y + 1}" s="${Math.max(0, NOMS_STYLES.indexOf(c.s))}"`;
            if (c.v == null || c.v === '' || (typeof c.v === 'number' && !isFinite(c.v))) return `<c ${ref}/>`;
            if (typeof c.v === 'number') return `<c ${ref}><v>${c.v}</v></c>`;
            if (c.s === 'date') return `<c ${ref}><v>${serieDate(c.v)}</v></c>`;
            if (!textes.has(c.v)) textes.set(c.v, textes.size);
            return `<c ${ref} t="s"><v>${textes.get(c.v)}</v></c>`;
        };
        const fusions = f.fusions || [];
        return `${ENTETE}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
            + '<sheetViews><sheetView workbookViewId="0" showGridLines="0">'
            + (f.figer ? `<pane ySplit="${f.figer}" topLeftCell="A${f.figer + 1}" activePane="bottomLeft" state="frozen"/>` : '')
            + '</sheetView></sheetViews>'
            + `<cols>${f.largeurs.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
            + `<sheetData>${f.lignes.map((l, y) => `<row r="${y + 1}">${l.map((c, x) => cellule(c, x, y)).join('')}</row>`).join('')}</sheetData>`
            + (f.filtre ? `<autoFilter ref="${f.filtre}"/>` : '')
            + (fusions.length ? `<mergeCells count="${fusions.length}">${fusions.map(r => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>` : '')
            + '<pageMargins left="0.4" right="0.4" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'
            + '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
    }

    // ------------------------------------------------------------ archive zip (sans compression)
    const TABLE_CRC = Array.from({ length: 256 }, (_, k) => {
        let n = k;
        for (let i = 0; i < 8; i++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
        return n >>> 0;
    });
    function crc32(o) {
        let c = 0xFFFFFFFF;
        for (let k = 0; k < o.length; k++) c = TABLE_CRC[(c ^ o[k]) & 255] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }
    // Suite de nombres [taille en octets (2 ou 4), valeur], en petit-boutiste.
    function bloc(champs) {
        const b = new Uint8Array(champs.reduce((t, c) => t + c[0], 0));
        const v = new DataView(b.buffer);
        let p = 0;
        champs.forEach(([n, x]) => {
            if (n === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true);
            p += n;
        });
        return b;
    }
    function zip(fichiers) {
        const enc = new TextEncoder();
        const morceaux = [], centre = [];
        let pos = 0, tailleCentre = 0;
        fichiers.forEach(([nom, texte]) => {
            const n = enc.encode(nom), o = enc.encode(texte);
            // version, drapeaux (UTF-8), méthode, heure, date, crc, tailles, longueurs
            const commun = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc32(o)], [4, o.length], [4, o.length], [2, n.length], [2, 0]];
            const local = bloc([[4, 0x04034b50], ...commun]);
            const c = bloc([[4, 0x02014b50], [2, 20], ...commun, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]);
            morceaux.push(local, n, o);
            centre.push(c, n);
            pos += local.length + n.length + o.length;
            tailleCentre += c.length + n.length;
        });
        const fin = bloc([[4, 0x06054b50], [2, 0], [2, 0], [2, fichiers.length], [2, fichiers.length], [4, tailleCentre], [4, pos], [2, 0]]);
        return [...morceaux, ...centre, fin];
    }

    function excel(feuilles) {
        const textes = new Map();
        const pages = feuilles.map(f => feuilleXml(f, textes));
        const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
        const partie = (nom, t) => `<Override PartName="/xl/${nom}.xml" ContentType="${type}${t}+xml"/>`;
        const lien = (k, t, cible) => `<Relationship Id="rId${k}" Type="${NSR}/${t}" Target="${cible}"/>`;
        const absolu = ref => ref.replace(/([A-Z]+)(\d+)/g, (_, c, l) => `$${c}$${l}`);
        const filtres = feuilles.map((f, k) => f.filtre
            ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${k}" hidden="1">'${xml(f.nom)}'!${absolu(f.filtre)}</definedName>` : '').join('');
        const n = pages.length;
        const fichiers = [
            ['[Content_Types].xml', `${ENTETE}<Types xmlns="${NSP}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
                + `<Default Extension="xml" ContentType="application/xml"/>${partie('workbook', 'sheet.main')}${pages.map((_, k) => partie(`worksheets/sheet${k + 1}`, 'worksheet')).join('')}`
                + `${partie('styles', 'styles')}${partie('sharedStrings', 'sharedStrings')}</Types>`],
            ['_rels/.rels', `${ENTETE}<Relationships xmlns="${NSP}relationships">${lien(1, 'officeDocument', 'xl/workbook.xml')}</Relationships>`],
            ['xl/workbook.xml', `${ENTETE}<workbook xmlns="${NS}" xmlns:r="${NSR}"><sheets>${feuilles.map((f, k) => `<sheet name="${xml(f.nom)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets>`
                + `${filtres ? `<definedNames>${filtres}</definedNames>` : ''}</workbook>`],
            ['xl/_rels/workbook.xml.rels', `${ENTETE}<Relationships xmlns="${NSP}relationships">${pages.map((_, k) => lien(k + 1, 'worksheet', `worksheets/sheet${k + 1}.xml`)).join('')}`
                + `${lien(n + 1, 'styles', 'styles.xml')}${lien(n + 2, 'sharedStrings', 'sharedStrings.xml')}</Relationships>`],
            ['xl/styles.xml', stylesXml()],
            ['xl/sharedStrings.xml', `${ENTETE}<sst xmlns="${NS}" uniqueCount="${textes.size}">${[...textes.keys()].map(t => `<si><t xml:space="preserve">${xml(t)}</t></si>`).join('')}</sst>`],
            ...pages.map((p, k) => [`xl/worksheets/sheet${k + 1}.xml`, p])
        ];
        return new Blob(zip(fichiers), { type: `${type}sheet` });
    }

    function telecharger(blob, nom) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = nom;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    window.KCM_EXPORT = { excel, telecharger, colonne };
})();
