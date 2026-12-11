// =============================================================================
// Onglet KPI de la fiche mobile (remplace les Excel « KCM - TDB KPI »).
// Lecture seule. Données Supabase, protégées par le code d'accès :
//   - kpi_lire(code, année)          : mois de l'année et de l'année précédente
//   - kpi_jours_mois(code, 'AAAA-MM') : jours d'un mois, pour les 3 clubs
// Pont avec la page (index.html) : window.KCM_MOBILE.
// =============================================================================
(() => {
    'use strict';
    const P = window.KCM_MOBILE;
    const vue = document.getElementById('view-kpi');
    if (!P || !vue) return;

    // ------------------------------------------------------------ constantes
    const CLUBS = [
        { cle: 'DUCOS', court: 'Ducos', abr: 'Ducos', couleur: '#2a78d6' },
        { cle: 'FORT-DE-FRANCE', court: 'Fort-de-France', abr: 'FDF', couleur: '#eb6834' },
        { cle: 'ROBERT CRÉOLIS', court: 'Robert', abr: 'Robert', couleur: '#1baf7a' }
    ];
    const RESEAU = { cle: 'RESEAU', court: 'Réseau', abr: 'Réseau', couleur: '#334155' };
    const TOUS = [RESEAU, ...CLUBS];
    // Couleurs du support « Rapport réseau » : année affichée en vert foncé,
    // année précédente en gris, parts en vert Keepcool, résiliations en saumon.
    const VERT_N = '#0f6b3e';
    const GRIS_N1 = '#a6b0ab';
    const VERT_CLAIR = '#5fbf8f';
    const SAUMON = '#ee8577';
    // Écart N-1 (en %) sous lequel le chiffre est encadré en rouge.
    const SEUIL_ALERTE = -15;
    const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    const MOIS_INITIALE = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    const PREMIER_MOIS = '2025-01';
    const PREMIERE_FICHE = '2026-11-23';        // premier jour consultable dans l'onglet Comptes rendus
    // Avertissements propres à un mois (« AAAA-MM » → texte).
    const NOTES_MOIS = {};

    const pad = n => String(n).padStart(2, '0');
    const aujourdHui = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const moisCourant = () => aujourdHui().slice(0, 7);
    const anneeCourante = () => Number(moisCourant().slice(0, 4));

    const etat = { vue: 'tableau', periode: 'mois', mois: moisCourant(), annee: anneeCourante(), semaine: null, du: null, au: null, club: 'RESEAU' };
    const cacheAnnees = new Map();
    const cacheMois = new Map();
    let graphiques = new Map();
    let numeroRendu = 0;

    // ------------------------------------------------------------ formats
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    const fini = v => typeof v === 'number' && isFinite(v);
    const fmtEnt = v => fini(v) ? Math.round(v).toLocaleString('fr-FR') : '–';
    const fmtEur = v => fini(v) ? `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '–';
    // Résiliations que la fiche journalière ne compte pas (mêmes règles que l'extension).
    const RESIL_NON_COMPTEES = ['changement de formule', 'mise en recouvrement', 'annulation avant date d\'effet', 'résiliation d\'office', 'cession', 'résiliation faite par Maylis'];
    const fmtPct = v => fini(v) ? `${Math.round(v)} %` : '–';
    const fmtSigne = v => fini(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtEnt(Math.abs(v))}` : '–';
    const fmtMoy = v => !fini(v) ? '–' : Math.abs(v) < 10 ? v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : fmtEnt(v);
    const fmtDate = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
    // Écart en % (arrondi) entre une valeur et sa référence, ou null.
    const pctEcart = (v, ref) => (fini(v) && fini(ref) && ref !== 0) ? Math.round(100 * (v - ref) / Math.abs(ref)) : null;
    const txtEcart = p => p == null ? '–' : `${p >= 0 ? '+' : '−'}${Math.abs(p)} %`;
    // Inscriptions d'une ligne journalière (total saisi, ou somme du détail).
    const insJour = x => x.inscriptions_total != null ? x.inscriptions_total
        : (x.v_inscrites || 0) + (x.retours_v || 0) + (x.sd_inscrites || 0) + (x.retours_sd || 0) + (x.anciens_adh || 0) + (x.autres || 0);
    const libMois = m => `${MOIS_LONG[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
    const libMoisCourt = m => `${MOIS_COURT[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
    function decalerMois(m, n) {
        let a = Number(m.slice(0, 4));
        let k = Number(m.slice(5)) - 1 + n;
        a += Math.floor(k / 12);
        k = ((k % 12) + 12) % 12;
        return `${a}-${pad(k + 1)}`;
    }
    const joursDansMois = m => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
    const club = cle => TOUS.find(c => c.cle === cle) || RESEAU;
    const somme = arr => arr.reduce((a, b) => a + b, 0);

    function delta(v, ref) {
        if (!fini(v) || !fini(ref) || ref === 0) return '';
        const d = 100 * (v - ref) / Math.abs(ref);
        const r = Math.round(d);
        const hausse = r >= 0;
        return `<span class="kpi-delta ${hausse ? 'kpi-hausse' : 'kpi-baisse'}">${hausse ? '▲' : '▼'} ${hausse ? '+' : '−'}${Math.abs(r)} %</span>`;
    }
    function ecart(v, ref) {
        if (!fini(v) || !fini(ref)) return '';
        const d = Math.round(v - ref);
        return `<span class="kpi-delta ${d >= 0 ? 'kpi-hausse' : 'kpi-baisse'}">${d >= 0 ? '▲' : '▼'} ${fmtSigne(d)}</span>`;
    }

    // ------------------------------------------------------------ données
    async function rpc(nom, args) {
        const r = await P.appelRpc(nom, Object.assign({ p_code: P.code() }, args));
        if (!r || !r.ok) {
            const e = r && r.erreur;
            if (e === 'code' || e === 'essais') P.verrouiller(P.messages[e]);
            throw new Error(e === 'code' ? 'code refusé' : e === 'essais' ? 'trop de codes faux' : (e || 'réponse vide'));
        }
        return r;
    }
    // Index « club|AAAA-MM » → ligne mensuelle, pour l'année a et a-1.
    function chargerAnnee(a) {
        if (!cacheAnnees.has(a)) {
            const p = rpc('kpi_lire', { p_annee: a }).then(r => {
                const index = new Map();
                (r.mois || []).forEach(l => index.set(`${l.club}|${l.mois}`, l));
                return index;
            });
            p.catch(() => cacheAnnees.delete(a));
            cacheAnnees.set(a, p);
        }
        return cacheAnnees.get(a);
    }
    // Relevés de la base adhérente (tableau de bord Kléo, et fins de mois saisies depuis KCView).
    let cacheBase = null;
    function chargerBase() {
        if (!cacheBase) {
            cacheBase = rpc('kpi_base_lire', {}).then(r => r.releves || []);
            cacheBase.catch(() => { cacheBase = null; });
        }
        return cacheBase;
    }
    // Base d'un club à la fin d'un mois : le relevé des 3 premiers jours du mois
    // suivant s'il existe (relevé du début de mois), sinon le dernier relevé du
    // mois (pour le mois en cours : le plus récent). Réseau : somme des trois
    // clubs, seulement si les trois ont une valeur.
    function baseFinMois(releves, cle, mois) {
        if (cle === 'RESEAU') {
            const v = CLUBS.map(c => baseFinMois(releves, c.cle, mois));
            return v.every(x => x) ? { actifs: somme(v.map(x => x.actifs)), date: v.map(x => x.date).sort().pop() } : null;
        }
        const suivant = decalerMois(mois, 1);
        const debut = releves.find(x => x.club === cle && x.date.slice(0, 7) === suivant && Number(x.date.slice(8, 10)) <= 3 && fini(x.actifs));
        if (debut) return debut;
        const dansMois = releves.filter(x => x.club === cle && x.date.slice(0, 7) === mois && fini(x.actifs));
        return dansMois.length ? dansMois[dansMois.length - 1] : null;
    }
    // Passages des adhérents par jour (Kléo, STATS > Fréquentation, relevés par
    // Automation Manager) : club → (AAAA-MM-JJ → accès), depuis deux ans avant l'année.
    const cacheFreq = new Map();
    function chargerFrequentation(a) {
        if (!cacheFreq.has(a)) {
            const p = rpc('kpi_frequentation_lire', { p_depuis: `${a - 2}-01-01` }).then(r => {
                const parClub = new Map(CLUBS.map(c => [c.cle, new Map()]));
                (r.jours || []).forEach(([c, d, n]) => { if (parClub.has(c)) parClub.get(c).set(d, Number(n)); });
                return parClub;
            });
            p.catch(() => cacheFreq.delete(a));
            cacheFreq.set(a, p);
        }
        return cacheFreq.get(a);
    }
    // Passages d'un club du 1er au jour « dernier » d'un mois ; null s'il manque un jour.
    function passages(fq, cle, mois, dernier) {
        const jours = fq && fq.get(cle);
        if (!jours || dernier < 1) return null;
        let t = 0;
        for (let j = 1; j <= dernier; j++) {
            const v = jours.get(`${mois}-${pad(j)}`);
            if (v === undefined) return null;
            t += v;
        }
        return t;
    }
    // Dernier jour d'un mois relevé pour un club (0 si aucun).
    function dernierJourFreq(fq, cle, mois) {
        const jours = fq && fq.get(cle);
        let d = 0;
        if (jours) for (let j = 1; j <= 31; j++) if (jours.has(`${mois}-${pad(j)}`)) d = j;
        return d;
    }
    function chargerJours(m) {
        if (!cacheMois.has(m)) {
            const p = rpc('kpi_jours_mois', { p_mois: m }).then(r => r.jours || []);
            p.catch(() => cacheMois.delete(m));
            cacheMois.set(m, p);
        }
        return cacheMois.get(m);
    }

    // ------------------------------------------------------------ indicateurs
    // Une ligne mensuelle d'un club → indicateurs affichés. Le résultat officiel
    // du mois est le « résultat final » s'il existe, sinon la somme des jours.
    function indicateurs(l) {
        const r = l || {};
        const x = r.excel || {};
        const nj = r.nb_jours || 0;
        const i = {
            nbJours: nj,
            nbJoursEnc: r.nb_jours_enc || 0,
            dernierJour: r.dernier_jour || null,
            dernierJourEnc: r.dernier_jour_enc || null,
            depuisFiche: !!r.depuis_fiche
        };
        i.encFinal = r.encaissement_final != null;
        // Résultat final saisi à l'euro près : la somme des jours, si elle concorde, donne les centimes.
        const centimes = i.nbJoursEnc && Number.isInteger(Number(r.encaissement_final)) && Math.abs(r.encaissement - r.encaissement_final) < 1;
        i.enc = r.encaissement_final != null && !centimes ? r.encaissement_final : (i.nbJoursEnc ? r.encaissement : null);
        i.insFinal = r.inscriptions_final != null;
        i.ins = r.inscriptions_final != null ? r.inscriptions_final : (nj ? (r.inscriptions || 0) : null);
        i.objEnc = r.obj_encaissement != null ? r.obj_encaissement : null;
        i.objIns = r.obj_inscriptions != null ? r.obj_inscriptions : null;
        i.objCn = r.obj_cartes_nettes != null ? r.obj_cartes_nettes : null;
        i.resil = r.resiliations_mesurees ? (r.resiliations || 0) : null;
        i.cnFinal = r.cartes_nettes_final != null;
        i.cn = i.cnFinal ? r.cartes_nettes_final : (i.resil != null && fini(i.ins) ? i.ins - i.resil : null);
        // Départs : déduits du résultat final (inscriptions − cartes nettes), sinon résiliations relevées.
        i.departs = fini(i.ins) && fini(i.cn) ? i.ins - i.cn : i.resil;
        const detail = nj > 0 && !r.visites_sans_detail;
        i.visites = nj ? (r.visites || 0) : (x.x_visites != null ? x.x_visites : null);
        i.sd = nj ? (r.sd || 0) : (x.x_sd != null ? x.x_sd : null);
        i.vi = detail ? (r.v_inscrites || 0) : null;
        i.vnt = detail ? (r.v_non_trans || 0) : null;
        i.sdi = detail ? (r.sd_inscrites || 0) : null;
        i.sdnt = detail ? (r.sd_non_trans || 0) : null;
        i.annul = r.presence_mesuree && detail ? (r.sd_annul || 0) : null;
        i.retoursV = nj ? (r.retours_v || 0) : null;
        i.retoursSd = nj ? (r.retours_sd || 0) : null;
        i.txVisite = detail ? (i.vi + i.vnt > 0 ? 100 * i.vi / (i.vi + i.vnt) : null) : (!nj && x.x_taux_transfo_visite != null ? x.x_taux_transfo_visite : null);
        i.txSd = detail ? (i.sdi + i.sdnt > 0 ? 100 * i.sdi / (i.sdi + i.sdnt) : null) : (!nj && x.x_taux_transfo_sd != null ? x.x_taux_transfo_sd : null);
        i.presenceSd = i.annul != null
            ? (i.sdi + i.sdnt + i.annul > 0 ? 100 * (i.sdi + i.sdnt) / (i.sdi + i.sdnt + i.annul) : null)
            : (x.x_taux_presence_sd != null ? x.x_taux_presence_sd : null);
        i.coaching = nj ? (r.coaching_seances || 0) : (x.x_coaching_seances != null ? x.x_coaching_seances : null);
        i.boostProg = nj ? (r.boost_prog || 0) : (x.x_boost_prog != null ? x.x_boost_prog : null);
        i.regul = r.regularisations != null ? r.regularisations : null;
        i.prospects = r.prospects_nouveaux != null ? r.prospects_nouveaux : null;
        i.relances = r.relances != null ? r.relances : null;
        i.reponses = r.relances_reponses != null ? r.relances_reponses : null;
        i.pctReponses = i.relances ? 100 * (i.reponses || 0) / i.relances : null;
        // Origine des inscriptions (jours saisis avec le détail seulement).
        const origine = nj > 0 && !r.inscriptions_sans_detail;
        ORIGINES.forEach(([k, champ]) => { i[k] = origine ? (r[champ] || 0) : null; });
        i.vide = i.enc == null && i.ins == null && !nj;
        return i;
    }
    const ORIGINES = [
        ['insV', 'v_inscrites', 'Après une visite'],
        ['insSd', 'sd_inscrites', 'Après une séance d\'essai'],
        ['insRetV', 'retours_v', 'Retour après une visite'],
        ['insRetSd', 'retours_sd', 'Retour après une SD'],
        ['insAnc', 'anciens_adh', 'Ancien adhérent'],
        ['insAutres', 'autres', 'Autres']
    ];

    // Réseau : somme des clubs, taux recalculés sur les sommes.
    function sommeIndicateurs(liste) {
        const s = k => { const v = liste.map(i => i[k]).filter(fini); return v.length ? somme(v) : null; };
        const tous = k => liste.every(i => fini(i[k])) ? somme(liste.map(i => i[k])) : null;
        const i = {};
        ['enc', 'ins', 'resil', 'cn', 'departs', 'visites', 'sd', 'coaching', 'boostProg', 'regul', 'prospects', 'relances', 'reponses',
         'nbJoursEnc', 'retoursV', 'retoursSd', ...ORIGINES.map(o => o[0])].forEach(k => { i[k] = s(k); });
        i.origineClubs = liste.filter(x => x.insV != null).length;
        ['objEnc', 'objIns', 'objCn'].forEach(k => { i[k] = tous(k); });
        const det = liste.filter(x => x.vi != null);
        if (det.length) {
            const vi = somme(det.map(x => x.vi)), vnt = somme(det.map(x => x.vnt));
            const sdi = somme(det.map(x => x.sdi)), sdnt = somme(det.map(x => x.sdnt));
            i.txVisite = vi + vnt > 0 ? 100 * vi / (vi + vnt) : null;
            i.txSd = sdi + sdnt > 0 ? 100 * sdi / (sdi + sdnt) : null;
            // Gardés pour additionner encore (réseau d'une année, par exemple).
            Object.assign(i, { vi, vnt, sdi, sdnt });
            const pres = det.filter(x => x.annul != null);
            if (pres.length) {
                const a = somme(pres.map(x => x.sdi + x.sdnt)), b = somme(pres.map(x => x.annul));
                i.presenceSd = a + b > 0 ? 100 * a / (a + b) : null;
                if (pres.length === det.length) i.annul = b;
            }
        }
        if (i.presenceSd == null) {
            const p = liste.map(x => x.presenceSd).filter(fini);
            i.presenceSd = p.length === liste.length ? somme(p) / p.length : null;
        }
        i.pctReponses = i.relances ? 100 * (i.reponses || 0) / i.relances : null;
        i.encFinal = liste.every(x => x.encFinal);
        i.insFinal = liste.every(x => x.insFinal);
        i.cnFinal = liste.every(x => x.cnFinal);
        i.cnPart = liste.some(x => x.cnFinal || x.cnPart);
        i.cnReparti = liste.some(x => x.cnReparti);
        i.nbJours = Math.max(0, ...liste.map(x => x.nbJours || 0));
        i.dernierJour = liste.map(x => x.dernierJour).filter(Boolean).sort().pop() || null;
        i.dernierJourEnc = liste.map(x => x.dernierJourEnc).filter(Boolean).sort().pop() || null;
        i.depuisFiche = liste.some(x => x.depuisFiche);
        i.vide = liste.every(x => x.vide);
        return i;
    }
    function indic(index, cle, mois) {
        if (cle === 'RESEAU') return sommeIndicateurs(CLUBS.map(c => indicateurs(index.get(`${c.cle}|${mois}`))));
        return indicateurs(index.get(`${cle}|${mois}`));
    }

    // Texte sur l'origine des chiffres du mois.
    function noteSource(i, mois) {
        const notes = [];
        if (NOTES_MOIS[mois]) notes.push(`<p class="kpi-note alerte">${esc(NOTES_MOIS[mois])}</p>`);
        if (i.vide) return notes.join('') || '<p class="kpi-note">Aucune donnée pour ce mois.</p>';
        if (i.encFinal && i.insFinal) {
            notes.push('<p class="kpi-note">Résultats finaux du mois.</p>');
        } else if (i.dernierJour) {
            const d = i.dernierJour.slice(8, 10).replace(/^0/, '');
            notes.push(`<p class="kpi-note">En cours : chiffres du 1er au ${d}${d === '1' ? 'er' : ''} ${MOIS_LONG[Number(mois.slice(5)) - 1]}${i.depuisFiche ? ', repris des fiches journalières' : ''}.</p>`);
        }
        if (mois >= '2026-12' && !i.nbJoursEnc) {
            notes.push("<p class=\"kpi-note\">Encaissement : pas encore reçu de KCView pour ce mois.</p>");
        }
        return notes.join('');
    }

    // ------------------------------------------------------------ morceaux d'interface
    // Valeur / objectif ; sans aucun objectif, barres comparées entre elles.
    function jauges(lignes, fmt) {
        const pcts = lignes.map(l => (fini(l.valeur) && l.objectif) ? 100 * l.valeur / l.objectif : null).filter(fini);
        const echelle = Math.max(110, Math.ceil(Math.max(0, ...pcts) / 10) * 10);
        const sansObjectif = !lignes.some(l => l.objectif);
        const maxValeur = Math.max(0, ...lignes.map(l => l.valeur).filter(fini));
        return `<div class="kpi-jauges">${lignes.map(l => {
            const pct = (fini(l.valeur) && l.objectif) ? 100 * l.valeur / l.objectif : null;
            const larg = sansObjectif ? (fini(l.valeur) && maxValeur > 0 ? Math.max(0, l.valeur) / maxValeur * 100 : 0)
                : (pct == null ? 0 : Math.max(0, Math.min(pct, echelle)) / echelle * 100);
            return `<div>
                <div class="kpi-jauge-tete"><span class="kpi-pastille" style="background:${l.couleur}"></span>
                    <span class="kpi-jauge-nom">${esc(l.nom)}</span>
                    <span class="kpi-jauge-val">${fmt(l.valeur)}${l.objectif ? ` <span class="kpi-sec">/ ${fmt(l.objectif)}</span>` : ''}</span>
                    <span class="kpi-jauge-pct">${pct == null ? '' : fmtPct(pct)}</span></div>
                <div class="kpi-jauge-piste" role="img" aria-label="${esc(`${l.nom} : ${fmt(l.valeur)}${l.objectif ? ` sur ${fmt(l.objectif)}` : ''}`)}">
                    ${fini(l.valeur) && (l.objectif || sansObjectif) ? `<div class="kpi-jauge-rempli" style="width:${larg.toFixed(1)}%;background:${l.couleur}"></div>` : ''}
                    ${l.objectif ? `<div class="kpi-jauge-repere" style="left:${(100 / echelle * 100).toFixed(1)}%" title="Objectif"></div>` : ''}
                </div></div>`;
        }).join('')}</div>`;
    }
    function tuile(lbl, val, sous) {
        return `<div class="kpi-tuile"><span class="lbl">${lbl}</span><span class="val">${val}</span>${sous ? `<span class="sous">${sous}</span>` : ''}</div>`;
    }
    function legende(items) {
        return `<div class="kpi-legende">${items.map(it => `<span><i class="${it.trait ? 'trait' : ''}" style="background:${it.couleur}"></i>${esc(it.nom)}</span>`).join('')}</div>`;
    }
    function placeGraphique(spec) {
        const id = `g${graphiques.size + 1}`;
        graphiques.set(id, spec);
        return `<div class="kpi-graph" data-graph="${id}"></div>`;
    }

    // ------------------------------------------------------------ graphiques (SVG)
    function pasRond(max, n) {
        if (!(max > 0)) return 1;
        const brut = max / n;
        const p = Math.pow(10, Math.floor(Math.log10(brut)));
        const m = brut / p;
        return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
    }
    function etiqAxe(v, euros) {
        if (euros && v >= 1000) return `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`;
        return v.toLocaleString('fr-FR');
    }
    // Haut de barre arrondi (4 px), base plate posée sur l'axe.
    function barre(x, y, l, h, couleur) {
        if (h <= 0) return '';
        const r = Math.min(4, l / 2, h);
        return `<path d="M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + l - r}Q${x + l},${y} ${x + l},${y + r}V${y + h}Z" fill="${couleur}"/>`;
    }
    function bulleAttr(titre, lignes) {
        return esc(JSON.stringify({ t: titre, l: lignes }));
    }
    function grille(g, max, pas, euros) {
        let s = '';
        for (let v = 0; v <= max + 1e-9; v += pas) {
            const y = g.y(v);
            s += `<line x1="${g.gauche}" x2="${g.largeur - g.droite}" y1="${y}" y2="${y}" stroke="${v === 0 ? '#cbd5e1' : '#e2e8f0'}" stroke-width="1"/>`;
            s += `<text x="${g.gauche - 6}" y="${y + 3.5}" text-anchor="end">${etiqAxe(v, euros)}</text>`;
        }
        return s;
    }
    function cadre(largeur, hauteur, maxVal, opts) {
        const g = { largeur, hauteur, gauche: opts.gauche || 38, droite: opts.droite || 6, haut: opts.haut || 10, bas: 20 };
        const nb = largeur < 360 ? 3 : 4;
        const pas = pasRond(maxVal * 1.05, nb);
        const max = Math.max(pas, Math.ceil((maxVal * 1.05) / pas) * pas);
        g.max = max; g.pas = pas;
        g.y = v => g.haut + (hauteur - g.haut - g.bas) * (1 - v / max);
        return g;
    }

    // Colonnes par paire, comme le support « Rapport réseau » : année précédente
    // (gris) à gauche, année affichée (vert foncé) à droite, objectif en trait,
    // écart en % au-dessus de chaque paire (spec.ecarts).
    // spec.etiquettes : [{ i, c, l }] (initiale, court, long) ; douze mois par défaut.
    function svgMois(spec, largeur) {
        const nb = spec.n.length;
        const etiq = spec.etiquettes || MOIS_COURT.map((c, k) => ({ i: MOIS_INITIALE[k], c, l: c }));
        const titres = spec.titres || MOIS_LONG.map(m => `${m} ${spec.annee}`);
        const ecarts = !!(spec.ecarts && spec.n1);
        const hauteur = ecarts ? 205 : 190;
        const vals = [...spec.n, ...(spec.n1 || []), ...(spec.obj || [])].filter(fini);
        const g = cadre(largeur, hauteur, Math.max(1, ...vals), { gauche: spec.euros ? 38 : 30, haut: ecarts ? 24 : 10 });
        const zone = largeur - g.gauche - g.droite;
        const lg = zone / nb;
        // Barres plus étroites que la place du mois : les traits d'objectif
        // de deux mois voisins ne se touchent jamais.
        const lb = Math.max(3, Math.min(18, (lg - 7) / (spec.n1 ? 2 : 1)));
        const couleur = spec.couleur || VERT_N;
        const nomAxe = e => lg >= 46 ? e.l : lg >= 28 ? e.c : e.i;
        let s = grille(g, g.max, g.pas, spec.euros);
        for (let k = 0; k < nb; k++) {
            const cx = g.gauche + lg * k + lg / 2;
            const v = spec.n[k], v1 = spec.n1 ? spec.n1[k] : null;
            const xN = spec.n1 ? cx + 1 : cx - lb / 2;
            if (spec.n1 && fini(v1)) s += barre(cx - lb - 1, g.y(Math.max(0, v1)), lb, g.y(0) - g.y(Math.max(0, v1)), GRIS_N1);
            if (fini(v)) s += barre(xN, g.y(Math.max(0, v)), lb, g.y(0) - g.y(Math.max(0, v)), couleur);
            let haut = Math.min(fini(v) ? g.y(Math.max(0, v)) : g.y(0), fini(v1) ? g.y(Math.max(0, v1)) : g.y(0));
            if (spec.obj && fini(spec.obj[k])) {
                const yo = g.y(spec.obj[k]);
                const x1 = spec.n1 ? cx - lb - 2 : cx - lb / 2 - 1;
                const x2 = spec.n1 ? cx + lb + 2 : cx + lb / 2 + 1;
                s += `<line x1="${x1}" x2="${x2}" y1="${yo}" y2="${yo}" stroke="#0f172a" stroke-width="2" stroke-linecap="round"/>`;
                haut = Math.min(haut, yo);
            }
            const p = ecarts && !(spec.sansEcart && spec.sansEcart[k]) ? pctEcart(v, v1) : null;
            if (p != null && lg >= 18 && nb <= 16) {
                const txt = lg >= 34 ? txtEcart(p) : `${p >= 0 ? '+' : '−'}${Math.abs(p)}`;
                s += `<text class="ecart ${p >= 0 ? 'hausse' : 'baisse'}" x="${cx}" y="${haut - 5}" text-anchor="middle">${txt}</text>`;
            }
            // Jours d'un mois serrés : un numéro sur cinq.
            if (nb <= 16 || lg >= 15 || k === 0 || (k + 1) % 5 === 0) s += `<text x="${cx}" y="${hauteur - 5}" text-anchor="middle">${esc(nomAxe(etiq[k]))}</text>`;
            const nomN1 = spec.nomsN1 ? spec.nomsN1[k] : spec.nomN1;
            const lignes = [[spec.nomsN ? spec.nomsN[k] : spec.nomN, spec.fmt(v), couleur]];
            if (spec.n1) lignes.push([nomN1, spec.fmt(v1), GRIS_N1]);
            if (ecarts && p != null) lignes.push(['Écart', `${txtEcart(p)} (${spec.fmt(v - v1).replace(/^(\d)/, '+$1')})`, '']);
            if (spec.obj && fini(spec.obj[k])) {
                lignes.push(['Objectif', spec.fmt(spec.obj[k]), '']);
                if (fini(v) && spec.obj[k]) lignes.push(['Atteint', fmtPct(100 * v / spec.obj[k]), '']);
            }
            s += `<rect class="cible" x="${g.gauche + lg * k}" y="${g.haut}" width="${lg}" height="${hauteur - g.haut - g.bas}" fill="transparent" data-bulle="${bulleAttr(titres[k], lignes)}"/>`;
        }
        return `<svg viewBox="0 0 ${largeur} ${hauteur}" height="${hauteur}" role="img" aria-label="${esc(spec.titre)}">${s}</svg>`;
    }

    // Évolution cumulée sur l'année (cartes nettes) : année affichée en trait
    // plein sur une aire légère, année précédente en pointillé, valeur au bout.
    function svgBase(spec, largeur) {
        const hauteur = 200;
        const nb = 12;
        const vals = [...spec.n, ...spec.n1].filter(fini);
        // spec.absolu : nombre d'adhérents (axe sans zéro forcé, écart en %) ;
        // sinon cumul signé (cartes nettes) autour de zéro.
        const abs = !!spec.absolu;
        const fv = v => abs ? fmtEnt(v) : fmtSigne(v);
        const vmin = abs ? Math.min(...vals) : Math.min(0, ...vals), vmax = abs ? Math.max(...vals) : Math.max(0, ...vals);
        const g = { largeur, hauteur, gauche: abs ? 42 : 34, droite: 70, haut: 14, bas: 20 };
        const pas = pasRond(Math.max(abs ? 20 : 1, (vmax - vmin) * 1.1), largeur < 360 ? 3 : 4);
        const bas = abs ? Math.max(0, Math.floor((vmin - pas * 0.3) / pas) * pas) : Math.min(0, Math.floor(vmin * 1.08 / pas) * pas);
        const haut = abs ? Math.ceil((vmax + pas * 0.3) / pas) * pas : Math.max(pas, Math.ceil(vmax * 1.08 / pas) * pas);
        const ecartTxt = (v, v1) => abs
            ? `${v >= v1 ? '+' : '−'}${(Math.abs(v - v1) / v1 * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`
            : fmtSigne(v - v1);
        g.y = v => g.haut + (hauteur - g.haut - g.bas) * (haut - v) / (haut - bas);
        const lg = (largeur - g.gauche - g.droite) / nb;
        const x = k => g.gauche + lg * k + lg / 2;
        let s = '';
        for (let v = bas; v <= haut + 1e-9; v += pas) {
            const y = g.y(v);
            s += `<line x1="${g.gauche}" x2="${largeur - g.droite}" y1="${y}" y2="${y}" stroke="${!abs && Math.abs(v) < 1e-9 ? '#94a3b8' : '#e2e8f0'}" stroke-width="1"/>`;
            s += `<text x="${g.gauche - 6}" y="${y + 3.5}" text-anchor="end">${fv(Math.round(v))}</text>`;
        }
        for (let k = 0; k < nb; k++) s += `<text x="${x(k)}" y="${hauteur - 5}" text-anchor="middle">${lg >= 30 ? MOIS_COURT[k] : MOIS_INITIALE[k]}</text>`;
        const trace = serie => serie.map((v, k) => fini(v) ? [x(k), g.y(v)] : null).filter(Boolean);
        const pts1 = trace(spec.n1);
        if (pts1.length > 1) s += `<path d="${pts1.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('')}" fill="none" stroke="${GRIS_N1}" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`;
        const pts = trace(spec.n);
        if (pts.length) {
            const ligne = pts.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
            const y0 = g.y(abs ? bas : 0).toFixed(1);
            if (pts.length > 1) s += `<path d="${ligne}L${pts[pts.length - 1][0].toFixed(1)},${y0}L${pts[0][0].toFixed(1)},${y0}Z" fill="${VERT_N}" fill-opacity="0.10"/>`;
            s += `<path d="${ligne}" fill="none" stroke="${VERT_N}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
            const fin = pts[pts.length - 1];
            const kFin = spec.n.map((v, k) => fini(v) ? k : -1).filter(k => k >= 0).pop();
            s += `<circle cx="${fin[0]}" cy="${fin[1]}" r="4.5" fill="${VERT_N}" stroke="#ffffff" stroke-width="2"/>`;
            const ecartFin = fini(spec.n1[kFin]) && (!abs || spec.n1[kFin] > 0) ? spec.n[kFin] - spec.n1[kFin] : null;
            s += `<text class="valeur" x="${fin[0] + 9}" y="${fin[1] + 1}">${fv(spec.n[kFin])}</text>`;
            if (ecartFin != null) s += `<text class="ecart ${ecartFin >= 0 ? 'hausse' : 'baisse'}" x="${fin[0] + 9}" y="${fin[1] + 14}">${ecartTxt(spec.n[kFin], spec.n1[kFin])} vs ${spec.annee - 1}</text>`;
        }
        for (let k = 0; k < nb; k++) {
            const lignes = [[String(spec.annee), fini(spec.n[k]) ? fv(spec.n[k]) : '–', VERT_N], [String(spec.annee - 1), fini(spec.n1[k]) ? fv(spec.n1[k]) : '–', GRIS_N1]];
            if (fini(spec.n[k]) && fini(spec.n1[k]) && (!abs || spec.n1[k] > 0)) lignes.push(['Écart', abs ? `${fmtSigne(spec.n[k] - spec.n1[k])} (${ecartTxt(spec.n[k], spec.n1[k])})` : fmtSigne(spec.n[k] - spec.n1[k]), '']);
            s += `<rect class="cible" x="${g.gauche + lg * k}" y="${g.haut}" width="${lg}" height="${hauteur - g.haut - g.bas}" fill="transparent" data-bulle="${bulleAttr(`Fin ${MOIS_LONG[k]}`, lignes)}"/>`;
        }
        return `<svg viewBox="0 0 ${largeur} ${hauteur}" height="${hauteur}" role="img" aria-label="${esc(spec.titre)}">${s}</svg>`;
    }

    // Anneau découpé par part (2 px d'écart entre les parts), total au centre.
    function svgAnneau(parts, centre, sous, taille = 150) {
        const r = taille / 2 - 12, ep = 18, C = 2 * Math.PI * r;
        const total = somme(parts.map(p => fini(p.valeur) ? Math.max(0, p.valeur) : 0));
        let s = `<circle cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="#eef2f6" stroke-width="${ep}"/>`;
        if (total > 0) {
            let deja = 0;
            const ecart = parts.filter(p => p.valeur > 0).length > 1 ? 2 : 0;
            parts.forEach(p => {
                if (!(p.valeur > 0)) return;
                const long = C * p.valeur / total;
                s += `<circle class="part" cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="${p.couleur}" stroke-width="${ep}"
                    stroke-dasharray="${Math.max(0.5, long - ecart).toFixed(2)} ${(C - Math.max(0.5, long - ecart)).toFixed(2)}" stroke-dashoffset="${(-deja).toFixed(2)}"
                    transform="rotate(-90 ${taille / 2} ${taille / 2})" data-bulle="${bulleAttr(p.nom, [[p.nom, p.fmt ? p.fmt(p.valeur) : fmtEnt(p.valeur), p.couleur], ['Part', fmtPct(100 * p.valeur / total), '']])}"/>`;
                deja += long;
            });
        }
        s += `<text class="centre" x="${taille / 2}" y="${taille / 2 + 4}" text-anchor="middle">${esc(centre)}</text>`;
        s += `<text class="centre-sous" x="${taille / 2}" y="${taille / 2 + 21}" text-anchor="middle">${esc(sous)}</text>`;
        return `<svg class="kpi-anneau" viewBox="0 0 ${taille} ${taille}" width="${taille}" height="${taille}" role="img" aria-label="${esc(`${centre} ${sous}`)}">${s}</svg>`;
    }

    // Anneau d'avancement vers l'objectif (plein au-delà de 100 %).
    function svgAvancement(pct, couleur, centre, sous, taille = 116) {
        const r = taille / 2 - 10, ep = 13, C = 2 * Math.PI * r;
        const long = fini(pct) ? C * Math.max(0, Math.min(pct, 100)) / 100 : 0;
        let s = `<circle cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="#eef2f6" stroke-width="${ep}"/>`;
        if (long > 0) s += `<circle cx="${taille / 2}" cy="${taille / 2}" r="${r}" fill="none" stroke="${couleur}" stroke-width="${ep}" stroke-linecap="${pct >= 100 ? 'butt' : 'round'}"
            stroke-dasharray="${long.toFixed(2)} ${(C - long).toFixed(2)}" transform="rotate(-90 ${taille / 2} ${taille / 2})"/>`;
        s += `<text class="centre" x="${taille / 2}" y="${taille / 2 + 3}" text-anchor="middle">${esc(centre)}</text>`;
        s += `<text class="centre-sous" x="${taille / 2}" y="${taille / 2 + 19}" text-anchor="middle">${esc(sous)}</text>`;
        return `<svg class="kpi-anneau" viewBox="0 0 ${taille} ${taille}" width="${taille}" height="${taille}" role="img" aria-label="${esc(`${centre} ${sous}${fini(pct) ? `, ${fmtPct(pct)} de l'objectif` : ''}`)}">${s}</svg>`;
    }

    // Courbes par mois (une par club), étiquettes au bout des courbes.
    function svgCourbes(spec, largeur) {
        const hauteur = 190;
        const vals = spec.series.flatMap(se => se.valeurs).filter(fini);
        const g = cadre(largeur, hauteur, Math.max(1, ...vals), { gauche: 30, droite: 70 });
        const zone = largeur - g.gauche - g.droite;
        const lg = zone / 12;
        const xm = k => g.gauche + lg * k + lg / 2;
        let s = grille(g, g.max, g.pas, false);
        for (let k = 0; k < 12; k++) s += `<text x="${xm(k)}" y="${hauteur - 5}" text-anchor="middle">${MOIS_INITIALE[k]}</text>`;
        const fins = [];
        spec.series.forEach(se => {
            let d = '';
            let dernier = null;
            let precedent = false;
            se.valeurs.forEach((v, k) => {
                if (!fini(v)) { precedent = false; return; }
                d += `${precedent ? 'L' : 'M'}${xm(k).toFixed(1)},${g.y(v).toFixed(1)}`;
                precedent = true;
                dernier = k;
            });
            if (d) s += `<path d="${d}" fill="none" stroke="${se.couleur}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
            se.valeurs.forEach((v, k) => {
                if (fini(v)) s += `<circle cx="${xm(k)}" cy="${g.y(v)}" r="4" fill="${se.couleur}" stroke="#ffffff" stroke-width="2"/>`;
            });
            if (dernier != null) fins.push({ y: g.y(se.valeurs[dernier]), x: xm(dernier), nom: se.nom });
        });
        // Étiquettes de fin : écartées d'au moins 13 px.
        fins.sort((a, b) => a.y - b.y);
        for (let k = 1; k < fins.length; k++) if (fins[k].y - fins[k - 1].y < 13) fins[k].y = fins[k - 1].y + 13;
        fins.forEach(f => { s += `<text class="etiq" x="${f.x + 8}" y="${f.y + 4}">${esc(f.nom)}</text>`; });
        for (let k = 0; k < 12; k++) {
            const lignes = spec.series.map(se => [se.nom, spec.fmt(se.valeurs[k]), se.couleur]);
            s += `<rect class="cible" x="${g.gauche + lg * k}" y="${g.haut}" width="${lg}" height="${hauteur - g.haut - g.bas}" fill="transparent" data-bulle="${bulleAttr(`${MOIS_LONG[k]} ${spec.annee}`, lignes)}"/>`;
        }
        return `<svg viewBox="0 0 ${largeur} ${hauteur}" height="${hauteur}" role="img" aria-label="${esc(spec.titre)}">${s}</svg>`;
    }

    function dessinerGraphiques() {
        vue.querySelectorAll('.kpi-graph[data-graph]').forEach(el => {
            const spec = graphiques.get(el.dataset.graph);
            if (!spec) return;
            const largeur = Math.max(260, Math.round(el.clientWidth || 320));
            el.innerHTML = spec.type === 'courbes' ? svgCourbes(spec, largeur)
                : spec.type === 'base' ? svgBase(spec, largeur) : svgMois(spec, largeur);
        });
    }

    // Bulle d'information (survol à la souris, appui sur téléphone).
    const bulle = document.createElement('div');
    bulle.className = 'kpi-bulle';
    bulle.setAttribute('role', 'status');
    document.body.appendChild(bulle);
    let cibleActive = null;
    function montrerBulle(cible, x, y) {
        let d;
        try { d = JSON.parse(cible.getAttribute('data-bulle')); } catch (e) { return; }
        bulle.innerHTML = `<b>${esc(d.t)}</b>${d.l.map(([n, v, c]) => `<div class="ligne"><span>${c ? `<i style="background:${c}"></i>` : ''}${esc(n)}</span><span>${esc(v)}</span></div>`).join('')}`;
        bulle.style.display = 'block';
        const lb = bulle.offsetWidth, hb = bulle.offsetHeight;
        let gx = x + 12, gy = y - hb - 12;
        if (gx + lb > window.innerWidth - 8) gx = x - lb - 12;
        if (gx < 8) gx = 8;
        if (gy < 8) gy = y + 16;
        bulle.style.left = `${gx}px`;
        bulle.style.top = `${gy}px`;
        if (cibleActive && cibleActive !== cible) cibleActive.classList.remove('actif');
        cibleActive = cible;
        cible.classList.add('actif');
    }
    function cacherBulle() {
        bulle.style.display = 'none';
        if (cibleActive) cibleActive.classList.remove('actif');
        cibleActive = null;
    }
    vue.addEventListener('pointermove', e => {
        if (e.pointerType !== 'mouse') return;
        const c = e.target.closest && e.target.closest('[data-bulle]');
        if (c) montrerBulle(c, e.clientX, e.clientY); else cacherBulle();
    });
    vue.addEventListener('pointerleave', cacherBulle);
    vue.addEventListener('click', e => {
        const c = e.target.closest && e.target.closest('[data-bulle]');
        if (c) { montrerBulle(c, e.clientX, e.clientY); e.stopPropagation(); }
    });
    document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('[data-bulle]')) cacherBulle(); });
    window.addEventListener('scroll', cacherBulle, { passive: true });

    // ------------------------------------------------------------ tableau de bord
    // Mise en page du support « Rapport réseau » de la franchise. En haut, le
    // choix de la période (semaine, mois ou année) et du club (ou du réseau) ;
    // chaque chiffre est comparé à la même période un an plus tôt.

    // Chiffre clé avec son libellé dessous (colonne du « Ventes par canal »).
    function stat(val, lbl, cls = '') {
        return `<div class="kpi-stat ${cls}"><b>${val}</b><span>${lbl}</span></div>`;
    }
    function badgeEcart(p, inverse = false) {
        if (p == null) return '–';
        const bon = inverse ? p <= 0 : p >= 0;
        return `<span class="kpi-delta ${bon ? 'kpi-hausse' : 'kpi-baisse'}">${p >= 0 ? '▲' : '▼'} ${txtEcart(p)}</span>`;
    }
    // Barres horizontales triées, libellé à gauche, valeur à droite.
    function barresH(items, couleur, fmt) {
        const max = Math.max(0, ...items.map(it => it.valeur).filter(fini));
        return `<div class="kpi-hbarres">${items.map(it => `
            <div class="kpi-hbarre" ${it.bulle ? `data-bulle="${it.bulle}"` : ''}>
                <span class="nom">${it.pastille ? `<i class="kpi-pastille" style="background:${it.pastille}"></i>` : ''}${esc(it.nom)}</span>
                <span class="piste"><i style="width:${max > 0 && fini(it.valeur) ? (100 * Math.max(0, it.valeur) / max).toFixed(1) : 0}%;background:${couleur}"></i></span>
                <span class="val">${fmt(it.valeur)}${it.sous ? ` <small>${it.sous}</small>` : ''}</span>
            </div>`).join('')}</div>`;
    }
    // Deux colonnes N-1 / N avec l'écart en % au-dessus (bilan des leads).
    function duo(nom, v, v1, sous) {
        const max = Math.max(fini(v) ? v : 0, fini(v1) ? v1 : 0);
        const h = x => fini(x) && max > 0 ? Math.max(1.5, 78 * Math.max(0, x) / max) : 0;
        const p = pctEcart(v, v1);
        return `<div class="kpi-duo">
            <div class="kpi-duo-ecart ${p == null ? 'vide' : p >= 0 ? 'kpi-hausse' : 'kpi-baisse'}">${p == null ? '&nbsp;' : txtEcart(p)}</div>
            <div class="kpi-duo-barres">
                <div class="col"><span>${fmtEnt(v1)}</span><i style="height:${h(v1).toFixed(1)}%;background:${GRIS_N1}"></i></div>
                <div class="col"><span>${fmtEnt(v)}</span><i style="height:${h(v).toFixed(1)}%;background:${VERT_N}"></i></div>
            </div>
            <div class="kpi-duo-nom">${esc(nom)}</div>
            ${sous ? `<div class="kpi-duo-sous">${sous}</div>` : ''}
        </div>`;
    }
    // Cellule de tableau avec barre de données.
    function celluleBarre(v, max, couleur, fmt) {
        const l = fini(v) && max > 0 ? Math.min(100, 100 * Math.abs(v) / max) : 0;
        return `<div class="kpi-cellbarre"><i style="width:${l.toFixed(1)}%;background:${couleur}"></i><span>${fmt(v)}</span></div>`;
    }

    // ------------------------------------------------------------ périodes
    // Une période se décrit par des morceaux : mois entiers (lignes mensuelles,
    // avec les résultats finaux quand ils existent) et plages de jours (lignes
    // journalières). La même période un an plus tôt se décrit de la même façon.
    const JOURS_COURT = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
    const NOMS_JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    const versDate = s => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)), 12);
    const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const decalerJour = (s, n) => { const d = versDate(s); d.setDate(d.getDate() + n); return isoDate(d); };
    const lundiDe = s => decalerJour(s, -((versDate(s).getDay() + 6) % 7));
    const jourSemaine = s => (versDate(s).getDay() + 6) % 7;
    const libJour = s => `${Number(s.slice(8, 10))}${s.slice(8, 10) === '01' ? 'er' : ''} ${MOIS_COURT[Number(s.slice(5, 7)) - 1]}`;
    // Même date un an plus tôt (le 29 février devient le 28).
    const decalerAn = s => { const a = Number(s.slice(0, 4)) - 1; const m = s.slice(5, 7); const j = Math.min(Number(s.slice(8, 10)), joursDansMois(`${a}-${m}`)); return `${a}-${m}-${pad(j)}`; };
    function joursEntre(du, au) {
        const t = [];
        for (let d = du; d <= au; d = decalerJour(d, 1)) t.push(d);
        return t;
    }
    const PREMIERE_SEMAINE = lundiDe(`${PREMIER_MOIS}-01`);
    const PREMIER_JOUR = `${PREMIER_MOIS}-01`;
    // Une plage de dates, découpée mois par mois : mois entier, ou jours d'un mois entamé.
    function morceauxDe(du, au) {
        const t = [];
        for (let m = du.slice(0, 7); m <= au.slice(0, 7); m = decalerMois(m, 1)) {
            const d1 = `${m}-01`, d2 = `${m}-${pad(joursDansMois(m))}`;
            t.push(du <= d1 && au >= d2 ? { mois: m } : { du: du > d1 ? du : d1, au: au < d2 ? au : d2 });
        }
        return t;
    }
    const unAnAvant = s => s.mois ? { mois: decalerMois(s.mois, -12) } : { du: decalerAn(s.du), au: decalerAn(s.au) };
    // « 3 nov. → 10 déc. 2026 » (l'année du début seulement si elle diffère).
    const libPlage = (du, au) => du === au ? `${libJour(du)} ${du.slice(0, 4)}`
        : `${libJour(du)}${du.slice(0, 4) !== au.slice(0, 4) ? ` ${du.slice(0, 4)}` : ''} → ${libJour(au)} ${au.slice(0, 4)}`;

    function periodeCourante() {
        const auj = aujourdHui();
        const mC = moisCourant();
        if (etat.periode === 'libre') {
            const du = etat.du, au = etat.au;
            const segN = morceauxDe(du, au);
            const nb = joursEntre(du, au).length;
            // Aucun chiffre avant PREMIER_JOUR : pas de comparaison si N-1 commence plus tôt.
            const comparable = decalerAn(du) >= PREMIER_JOUR;
            return { type: 'libre', comparable, grain: nb <= 31 ? 'jour' : nb <= 120 ? 'semaine' : 'mois', prorata: segN.some(s => !s.mois),
                du, au, fin: au, enCours: false, decaler: decalerAn,
                segN, segN1: comparable ? segN.map(unAnAvant) : [], segN1Mois: null,
                lib: libPlage(du, au), libN1: libPlage(decalerAn(du), decalerAn(au)) };
        }
        if (etat.periode === 'semaine') {
            const du = etat.semaine, fin = decalerJour(du, 6);
            const au = fin < auj ? fin : auj;
            const n1du = decalerJour(du, -364), n1au = decalerJour(au, -364);
            return { type: 'semaine', grain: 'jour', prorata: true, du, au, fin, enCours: fin >= auj, decaler: s => decalerJour(s, -364),
                segN: [{ du, au }], segN1: [{ du: n1du, au: n1au }], segN1Mois: null,
                lib: `Semaine du ${libJour(du)} au ${libJour(fin)} ${fin.slice(0, 4)}`,
                libN1: `${libJour(n1du)} → ${libJour(n1au)} ${n1au.slice(0, 4)}` };
        }
        if (etat.periode === 'annee') {
            const a = etat.annee, enCours = a === anneeCourante();
            const mois = Array.from({ length: 12 }, (_, k) => `${a}-${pad(k + 1)}`).filter(m => m <= mC);
            const j = new Date().getDate();
            const au = enCours ? auj : `${a}-12-31`;
            return { type: 'annee', grain: 'mois', prorata: enCours, du: `${a}-01-01`, au, fin: `${a}-12-31`, enCours, mois, decaler: decalerAn,
                // Mois en cours : objectifs au prorata des jours échus.
                segN: mois.map(m => m === mC ? { mois: m, prorata: j / joursDansMois(m) } : { mois: m }),
                segN1: mois.map(m => m === mC ? { du: decalerAn(`${m}-01`), au: decalerAn(auj) } : { mois: decalerMois(m, -12) }),
                segN1Mois: mois.map(m => ({ mois: decalerMois(m, -12) })),
                lib: `Année ${a}`, libN1: enCours ? `1er janv. → ${libJour(auj)} ${a - 1}` : String(a - 1) };
        }
        const m = etat.mois, mN1 = decalerMois(m, -12), enCours = m === mC;
        const j = enCours ? new Date().getDate() : joursDansMois(m);
        const fin = `${m}-${pad(joursDansMois(m))}`;
        return { type: 'mois', grain: 'jour', prorata: false, du: `${m}-01`, au: enCours ? auj : fin, fin, enCours, mois: [m], decaler: decalerAn,
            segN: [{ mois: m }],
            segN1: enCours ? [{ du: `${mN1}-01`, au: `${mN1}-${pad(Math.min(j, joursDansMois(mN1)))}` }] : [{ mois: mN1 }],
            segN1Mois: [{ mois: mN1 }],
            lib: libMois(m).replace(/^./, s => s.toUpperCase()),
            libN1: enCours ? `${j === 1 ? '1er' : `1er → ${j}`} ${MOIS_COURT[Number(mN1.slice(5)) - 1]} ${mN1.slice(0, 4)}` : libMoisCourt(mN1) };
    }

    // Colonnes des graphiques d'évolution : les jours de la semaine ou du mois
    // (comparés au même jour de la semaine, 364 jours plus tôt), ou les 12 mois
    // de l'année. parMois : 13 derniers mois en vue mois (chiffres mensuels).
    function seaux(p, parMois = false) {
        const auj = aujourdHui(), mC = moisCourant();
        const moisB = (x, dernier) => {
            const k = Number(x.slice(5)) - 1, y = decalerMois(x, -12);
            const courant = x === mC;
            const j = new Date().getDate();
            return { etiq: { i: MOIS_INITIALE[k], c: MOIS_COURT[k], l: `${MOIS_COURT[k]} ${x.slice(2, 4)}` }, titre: libMois(x),
                n: x <= mC ? [{ mois: x }] : null,
                n1: courant ? [{ du: `${y}-01`, au: decalerAn(auj) }] : [{ mois: y }], n1Mois: [{ mois: y }],
                plage: [`${x}-01`, `${x}-${pad(joursDansMois(x))}`],
                nomN: courant ? `${j === 1 ? '1er' : `1er → ${j}`} ${MOIS_COURT[k]}` : libMoisCourt(x),
                nomN1: courant ? `${j === 1 ? '1er' : `1er → ${j}`} ${MOIS_COURT[k]} ${y.slice(0, 4)}` : libMoisCourt(y), dernier };
        };
        if (p.type === 'libre' && p.grain === 'mois') return p.segN.map(s => {
            const m = s.mois || s.du.slice(0, 7), num = Number(m.slice(5)) - 1, s1 = unAnAvant(s);
            return { etiq: { i: MOIS_INITIALE[num], c: MOIS_COURT[num], l: `${MOIS_COURT[num]} ${m.slice(2, 4)}` },
                titre: s.mois ? libMois(m) : libPlage(s.du, s.au),
                n: [s], n1: [s1], n1Mois: null, plage: s.mois ? [`${m}-01`, `${m}-${pad(joursDansMois(m))}`] : [s.du, s.au],
                nomN: s.mois ? libMoisCourt(m) : libPlage(s.du, s.au), nomN1: s1.mois ? libMoisCourt(s1.mois) : libPlage(s1.du, s1.au) };
        });
        if (p.grain === 'semaine') {
            const t = [];
            for (let d = p.du; d <= p.au; d = decalerJour(lundiDe(d), 7)) {
                const dim = decalerJour(lundiDe(d), 6), f = dim < p.au ? dim : p.au;
                const d1 = decalerJour(d, -364), f1 = decalerJour(f, -364);
                const lib = `${Number(d.slice(8, 10))}/${d.slice(5, 7)}`;
                t.push({ etiq: { i: String(Number(d.slice(8, 10))), c: lib, l: lib }, titre: libPlage(d, f),
                    n: [{ du: d, au: f }], n1: [{ du: d1, au: f1 }], n1Mois: null, plage: [d, f], nomN: libPlage(d, f), nomN1: libPlage(d1, f1) });
            }
            return t;
        }
        if (p.grain === 'jour' && !(p.type === 'mois' && parMois)) return joursEntre(p.du, p.fin).map(d => {
            const k = jourSemaine(d), d1 = decalerJour(d, -364), num = String(Number(d.slice(8, 10)));
            return { etiq: p.type !== 'semaine' ? { i: num, c: num, l: num }
                    : { i: JOURS_COURT[k][0].toUpperCase(), c: JOURS_COURT[k], l: `${JOURS_COURT[k]} ${num}` },
                titre: `${NOMS_JOURS[k]} ${libJour(d)} ${d.slice(0, 4)}`,
                n: d <= auj ? [{ du: d, au: d }] : null, n1: [{ du: d1, au: d1 }], n1Mois: null, plage: [d, d],
                nomN: `${JOURS_COURT[k]} ${libJour(d)}`, nomN1: `${JOURS_COURT[k]} ${libJour(d1)} ${d1.slice(0, 4)}` };
        });
        if (p.type === 'annee') return Array.from({ length: 12 }, (_, k) => moisB(`${etat.annee}-${pad(k + 1)}`));
        return Array.from({ length: 13 }, (_, k) => moisB(decalerMois(etat.mois, k - 12), k === 12));
    }

    // ------------------------------------------------------------ données d'une période
    // Lignes journalières → ligne au format des lignes mensuelles (kpi_lire).
    function ligneDepuisJours(js) {
        const num = v => Number(v) || 0;
        const s = k => somme(js.map(x => num(x[k])));
        const a = k => js.some(x => x[k] != null);
        const enc = js.filter(x => x.encaissement != null);
        const dates = js.map(x => x.date).sort();
        return {
            nb_jours: js.length, nb_jours_enc: enc.length,
            dernier_jour: dates.length ? dates[dates.length - 1] : null,
            dernier_jour_enc: enc.length ? enc.map(x => x.date).sort().pop() : null,
            encaissement: enc.length ? somme(enc.map(x => num(x.encaissement))) : null,
            inscriptions: somme(js.map(insJour)),
            resiliations_mesurees: a('resiliations'), resiliations: s('resiliations'),
            visites: somme(js.map(x => x.visites_total != null ? num(x.visites_total) : num(x.v_inscrites) + num(x.v_non_trans))),
            sd: somme(js.map(x => x.sd_total != null ? num(x.sd_total) : num(x.sd_inscrites) + num(x.sd_non_trans))),
            visites_sans_detail: js.some(x => x.visites_total != null && x.v_inscrites == null && x.v_non_trans == null),
            inscriptions_sans_detail: js.some(x => x.inscriptions_total != null && ORIGINES.every(([, ch]) => x[ch] == null)),
            v_inscrites: s('v_inscrites'), v_non_trans: s('v_non_trans'), sd_inscrites: s('sd_inscrites'), sd_non_trans: s('sd_non_trans'),
            sd_annul: s('sd_annul'), presence_mesuree: a('sd_annul'),
            retours_v: s('retours_v'), retours_sd: s('retours_sd'), anciens_adh: s('anciens_adh'), autres: s('autres'),
            coaching_seances: somme(js.map(x => x.coaching_seances != null ? num(x.coaching_seances)
                : num(x.coach_x1) + 5 * num(x.coach_x5) + 10 * num(x.coach_x10) + 20 * num(x.coach_x20))),
            boost_prog: somme(js.map(x => num(x.boost) + num(x.prog) + num(x.boost_prog))),
            regularisations: a('regularisations') ? s('regularisations') : null
        };
    }

    async function chargerDonnees(p) {
        const a = Number(p.au.slice(0, 4));
        const aDebut = Number(p.du.slice(0, 4));
        const annees = Array.from({ length: Math.max(1, a - aDebut) }, (_, k) => a - 1 - k);     // en plus de l'année a
        const mC = moisCourant();
        const moisJours = new Set();
        const plage = (du, au) => joursEntre(du, au).forEach(d => moisJours.add(d.slice(0, 7)));
        [...p.segN, ...p.segN1].forEach(s => { if (!s.mois) plage(s.du, s.au); });
        if (p.grain !== 'mois') plage(p.du, p.fin);
        if (p.grain !== 'mois') plage(decalerJour(p.du, -364), decalerJour(p.fin, -364));
        const listeMois = [...moisJours].filter(m => m <= mC && m >= decalerMois(PREMIER_MOIS, -12));
        const [idx, idxAvant, releves, fq, ...joursMois] = await Promise.all([
            chargerAnnee(a), Promise.all(annees.map(x => chargerAnnee(x).catch(() => new Map()))),
            chargerBase().catch(() => []), chargerFrequentation(Math.min(a, aDebut + 1)).catch(() => null),
            ...listeMois.map(m => chargerJours(m).catch(() => []))]);
        const jours = new Map(listeMois.map((m, k) => [m, joursMois[k]]));
        // Dernier jour de passages relevé par club.
        const finFreq = new Map(CLUBS.map(c => { const j = fq && fq.get(c.cle); return [c.cle, j && j.size ? [...j.keys()].sort().pop() : null]; }));
        return {
            idx: new Map([...idxAvant.reverse().flatMap(x => [...x]), ...idx]), releves, fq, finFreq,
            joursDe(cle, du, au) {
                const t = [];
                for (let m = du.slice(0, 7); m <= au.slice(0, 7); m = decalerMois(m, 1)) {
                    (jours.get(m) || []).forEach(x => { if (x.club === cle && x.date >= du && x.date <= au) t.push(x); });
                }
                return t;
            }
        };
    }

    // Indicateurs d'un club (ou du réseau) sur des morceaux de période.
    function indicSegments(D, cle, segs) {
        if (cle === 'RESEAU') return sommeIndicateurs(CLUBS.map(c => indicSegments(D, c.cle, segs)));
        const morceaux = segs.map(s => {
            if (s.mois) {
                const i = indicateurs(D.idx.get(`${cle}|${s.mois}`));
                if (s.prorata != null) ['objEnc', 'objIns', 'objCn'].forEach(k => { if (fini(i[k])) i[k] = i[k] * s.prorata; });
                return i;
            }
            const i = indicateurs(ligneDepuisJours(D.joursDe(cle, s.du, s.au)));
            // Objectifs du mois au prorata des jours.
            const prorata = k => {
                let t = 0;
                for (const d of joursEntre(s.du, s.au)) {
                    const l = D.idx.get(`${cle}|${d.slice(0, 7)}`);
                    if (!l || l[k] == null) return null;
                    t += Number(l[k]) / joursDansMois(d.slice(0, 7));
                }
                return t;
            };
            i.objEnc = prorata('obj_encaissement');
            i.objIns = prorata('obj_inscriptions');
            i.objCn = prorata('obj_cartes_nettes');
            // Résiliations non relevées ces jours-là : départs du mois (résultat final) répartis par jour.
            if (i.resil == null && fini(i.ins)) {
                let t = 0;
                for (const d of joursEntre(s.du, s.au)) {
                    const im = indicateurs(D.idx.get(`${cle}|${d.slice(0, 7)}`));
                    t = t != null && im.cnFinal && fini(im.departs) ? t + im.departs / joursDansMois(d.slice(0, 7)) : null;
                    if (t == null) break;
                }
                if (t != null) { i.departs = Math.round(t); i.cn = i.ins - i.departs; i.cnReparti = true; }
            }
            return i;
        });
        return morceaux.length === 1 ? morceaux[0] : sommeIndicateurs(morceaux);
    }

    // Base adhérente à la fin de la période (dernier relevé connu pour une semaine ou une période libre).
    function baseFin(D, cle, p) {
        if (p.type !== 'semaine' && p.type !== 'libre') return baseFinMois(D.releves, cle, (p.au < p.fin ? p.au : p.fin).slice(0, 7));
        if (cle === 'RESEAU') {
            const v = CLUBS.map(c => baseFin(D, c.cle, p));
            return v.every(x => x) ? { actifs: somme(v.map(x => x.actifs)), date: v.map(x => x.date).sort().pop() } : null;
        }
        const avant = D.releves.filter(x => x.club === cle && x.date <= p.au && fini(x.actifs));
        return avant.length ? avant[avant.length - 1] : null;
    }

    // Passages d'une liste de clubs entre deux dates ; null s'il manque un jour.
    function passagesPlage(D, cles, du, au) {
        if (!D.fq || du > au) return null;
        let t = 0;
        for (const c of cles) {
            const j = D.fq.get(c);
            if (!j) return null;
            for (const d of joursEntre(du, au)) {
                const v = j.get(d);
                if (v === undefined) return null;
                t += v;
            }
        }
        return t;
    }

    // ------------------------------------------------------------ tableau de bord
    async function vueTableau() {
        const p = periodeCourante();
        const D = await chargerDonnees(p);
        const cle = etat.club, sc = club(cle), reseau = cle === 'RESEAU';
        const r = indicSegments(D, cle, p.segN);
        const ref = indicSegments(D, cle, p.segN1);
        const refMois = p.segN1Mois ? indicSegments(D, cle, p.segN1Mois) : null;
        const nbJ = joursEntre(p.du, p.fin).length;
        const jEchus = joursEntre(p.du, p.au).length;
        const libRef = p.libN1;
        const mensuel = p.type === 'mois' || p.type === 'annee';
        const nomFin = { semaine: 'fin de semaine', mois: 'fin de mois', annee: 'fin d\'année' }[p.type];
        const parClub = CLUBS.map(c => ({ c, i: indicSegments(D, c.cle, p.segN), ref: indicSegments(D, c.cle, p.segN1) }));

        // Graphiques d'évolution (jours de la semaine ou mois), comparés à N-1.
        const B = seaux(p);
        const etiquettes = B.map(b => b.etiq);
        const serie = k => ({
            n: B.map(b => b.n ? indicSegments(D, cle, b.n)[k] : null),
            n1: B.map(b => b.n1 ? indicSegments(D, cle, b.n1)[k] : null)
        });
        const graphique = (titre, s, fmt, euros, obj) => placeGraphique({ type: 'mois', titre, euros, fmt, couleur: VERT_N, ecarts: true,
            n: s.n, n1: s.n1, obj, etiquettes, titres: B.map(b => b.titre), nomsN: B.map(b => b.nomN), nomsN1: B.map(b => b.nomN1) });
        const parQuoi = { jour: 'par jour', semaine: 'par semaine', mois: 'par mois' }[p.grain];
        const noteEvol = p.grain === 'semaine'
            ? 'Chaque semaine à côté de la même semaine un an plus tôt. Touchez une semaine pour voir les chiffres.'
            : p.type === 'libre' && p.grain === 'mois' ? 'Chaque mois à côté du même mois un an plus tôt (mêmes jours pour un mois incomplet).'
            : p.type === 'semaine'
            ? 'Chaque jour à côté du même jour de la semaine un an plus tôt. Au-dessus : l\'écart en %.'
            : p.grain === 'jour' ? 'Chaque jour à côté du même jour de la semaine un an plus tôt (un lundi avec un lundi). Touchez un jour pour voir les chiffres.'
            : `Chaque mois à côté du même mois un an plus tôt${p.enCours ? ' (mêmes jours pour le mois en cours)' : ''}. Au-dessus : l'écart en %.`;
        const itemsEvol = [{ nom: p.type === 'semaine' ? 'Semaine affichée' : p.type === 'annee' ? String(etat.annee) : p.type === 'libre' ? 'Période affichée' : 'Mois affiché', couleur: VERT_N },
            { nom: 'Un an plus tôt (N-1)', couleur: GRIS_N1 }, ];
        const legendeSimple = legende(itemsEvol);
        const legendeEvol = legende([...itemsEvol, ...(p.grain === 'mois' ? [{ nom: 'Objectif', couleur: '#0f172a', trait: true }] : [])]);
        const objSerie = k => p.grain === 'mois' ? B.map(b => b.n ? indicSegments(D, cle, b.n)[k] : null) : null;

        // ---- En-tête
        const note = p.type === 'mois' ? noteSource(r, etat.mois)
            : p.type === 'libre'
                ? `<p class="kpi-note">Du ${libJour(p.du)} ${p.du.slice(0, 4)} au ${libJour(p.au)} ${p.au.slice(0, 4)}, ${p.comparable ? `comparé aux mêmes dates un an plus tôt (${esc(libRef)})` : 'sans total comparé : les chiffres ne remontent qu\'à janvier 2025'}.</p>`
            : p.type === 'semaine'
                ? `<p class="kpi-note">Du lundi ${libJour(p.du)} au dimanche ${libJour(p.fin)}, repris des fiches journalières ; comparé à la même semaine un an plus tôt (${esc(libRef)}).</p>`
                : `<p class="kpi-note">Cumul ${p.enCours ? `du 1er janvier au ${libJour(p.au)}` : 'de l\'année'}, comparé à ${esc(libRef)}.</p>`;
        let h = `<div class="card kpi-rapport-titre">
            <div class="kpi-rapport-tete"><h2><span>${reseau ? 'Rapport réseau' : esc(sc.court)}</span> | ${esc(p.lib)}</h2>
                ${r.dernierJour ? `<span class="kpi-maj">Chiffres jusqu'au ${fmtDate(r.dernierJour)}</span>` : ''}</div>
            ${note}
            ${r.vide ? '' : '<div class="kpi-export"><span>Exporter :</span><button type="button" data-export="excel">Excel</button><button type="button" data-export="pdf">PDF</button></div>'}</div>`;
        if (r.vide) return h + '<div class="card"><p class="kpi-vide">Pas encore de chiffres pour cette période.</p></div>';

        // ---- Inscriptions : anneau (par club, ou avancement vers l'objectif), chiffres clés, origine
        const pIns = pctEcart(r.ins, ref.ins);
        const origines = ORIGINES.map(([k, , nom]) => ({ nom, valeur: r[k] })).filter(o => fini(o.valeur));
        const totalOrig = somme(origines.map(o => o.valeur));
        const pctObjIns = r.objIns && fini(r.ins) ? 100 * r.ins / r.objIns : null;
        const libObj = o => o ? `de l'objectif (${fmtEnt(o)}${p.prorata ? ' au prorata' : ''})` : 'objectif non saisi';
        h += `<div class="card kpi-ventes">
            <div class="card-head"><h3>Inscriptions</h3><span class="kpi-sec">${jEchus} jour${jEchus > 1 ? 's' : ''}${p.enCours ? ` échu${jEchus > 1 ? 's' : ''}` : ''}</span></div>
            <div class="kpi-ventes-corps">
                <div class="kpi-ventes-anneau">
                    ${reseau
                        ? svgAnneau(parClub.map(x => ({ nom: x.c.court, couleur: x.c.couleur, valeur: x.i.ins })), fmtEnt(r.ins), 'inscriptions')
                          + legende(parClub.map(x => ({ nom: `${x.c.court} ${fmtEnt(x.i.ins)}`, couleur: x.c.couleur })))
                        : svgAvancement(pctObjIns, sc.couleur, fmtEnt(r.ins), 'inscriptions', 150)}
                </div>
                <div class="kpi-stats">
                    ${stat(fmtMoy(fini(r.ins) ? r.ins / jEchus : null), 'inscriptions moy. / jour')}
                    ${stat(badgeEcart(pIns), `vs ${esc(libRef)}${fini(ref.ins) ? ` (${fmtEnt(ref.ins)})` : ''}`, pIns != null && pIns < SEUIL_ALERTE ? 'alerte' : '')}
                    ${stat(pctObjIns != null ? fmtPct(pctObjIns) : '–', libObj(r.objIns))}
                    ${p.enCours && fini(r.ins) && jEchus >= 3 && jEchus < nbJ ? stat(`~${fmtEnt(r.ins / jEchus * nbJ)}`, `au rythme actuel, ${nomFin}`) : ''}
                </div>
                <div class="kpi-origine">
                    <h4>Origine des adhérents</h4>
                    ${totalOrig > 0
                        ? barresH(origines.sort((x, y) => y.valeur - x.valeur).map(o => ({ nom: o.nom, valeur: 100 * o.valeur / totalOrig, sous: `(${fmtEnt(o.valeur)})` })), VERT_CLAIR, v => fmtPct(v))
                          + (fini(r.ins) && totalOrig !== r.ins ? `<p class="kpi-note">Détail repris jour par jour (${fmtEnt(totalOrig)} inscriptions), qui peut différer du résultat final.</p>` : '')
                          + (reseau && p.type !== 'annee' && r.origineClubs < CLUBS.length ? `<p class="kpi-note">Détail saisi dans ${r.origineClubs} club${r.origineClubs > 1 ? 's' : ''} sur ${CLUBS.length}.</p>` : '')
                        : '<p class="kpi-vide">Pas de détail des inscriptions pour cette période.</p>'}
                </div>
            </div></div>`;

        // ---- Passages : plage relevée (jusqu'au dernier jour relevé dans tous les clubs suivis)
        const clesFreq = (reseau ? CLUBS.map(c => c.cle) : [cle]).filter(c => D.finFreq.get(c));
        const finF = clesFreq.length ? clesFreq.map(c => D.finFreq.get(c)).sort()[0] : null;
        const auF = finF && finF < p.au ? finF : p.au;
        const freqClub = c => { const f = D.finFreq.get(c); const a = f && f < p.au ? f : p.au; const n = passagesPlage(D, [c], p.du, a); return fini(n) ? n / joursEntre(p.du, a).length : null; };

        // ---- Une carte par club (réseau)
        if (reseau) {
            h += `<div class="kpi-clubs">${parClub.map(x => {
                const pctObj = x.i.objIns && fini(x.i.ins) ? 100 * x.i.ins / x.i.objIns : null;
                const e = pctEcart(x.i.ins, x.ref.ins);
                const b = baseFin(D, x.c.cle, p);
                const pj = freqClub(x.c.cle);
                return `<div class="card kpi-club-carte kpi-club-choix" data-club="${esc(x.c.cle)}" style="border-top-color:${x.c.couleur}" title="Voir ${esc(x.c.court)}">
                    <div class="card-head"><h3>${esc(x.c.court)}</h3><span class="kpi-sec">${fmtEur(x.i.enc)}</span></div>
                    <div class="kpi-club-corps">
                        ${svgAvancement(pctObj, x.c.couleur, fmtEnt(x.i.ins), 'inscriptions')}
                        <div class="kpi-stats">
                            ${stat(fmtMoy(fini(x.i.ins) ? x.i.ins / jEchus : null), 'moy. / jour')}
                            ${stat(pctObj != null ? fmtPct(pctObj) : '–', libObj(x.i.objIns))}
                            ${stat(badgeEcart(e), `vs ${esc(libRef)}`, e != null && e < SEUIL_ALERTE ? 'alerte' : '')}
                            ${b ? stat(fmtEnt(b.actifs), `adhérents actifs au ${fmtDate(b.date).slice(0, 5)}`) : ''}
                            ${fini(pj) ? stat(fmtMoy(pj), 'passages / jour') : ''}
                        </div>
                    </div></div>`;
            }).join('')}</div>`;
        }

        // ---- Encaissement : chiffre de la période + évolution comparée à N-1
        const pEnc = pctEcart(r.enc, ref.enc);
        let cumul = '';
        if (p.type === 'mois') {
            const a = Number(etat.mois.slice(0, 4));
            const moisA = Array.from({ length: Number(etat.mois.slice(5)) }, (_, k) => `${a}-${pad(k + 1)}`);
            const cN = indicSegments(D, cle, moisA.map(x => ({ mois: x })));
            const cN1 = indicSegments(D, cle, [...moisA.slice(0, -1).map(x => ({ mois: decalerMois(x, -12) })), ...p.segN1]);
            if (fini(cN.enc)) cumul = `<div><span>Cumul depuis le 1er janvier</span><b>${fmtEur(cN.enc)} ${fini(cN1.enc) ? badgeEcart(pctEcart(cN.enc, cN1.enc)) : ''}</b></div>`;
        }
        h += `<div class="kpi-rangee kpi-rangee-ca">
            <div class="card kpi-ca">
                <span class="kpi-heros-lbl">Encaissement TTC · ${esc(p.lib)}</span>
                <span class="kpi-heros-val">${fmtEur(r.enc)}</span>
                <div class="kpi-ca-lignes">
                    <div><span>Écart vs ${esc(libRef)}</span><b>${badgeEcart(pEnc)}</b></div>
                    ${fini(ref.enc) ? `<div><span>${esc(libRef)}</span><b class="kpi-sec">${fmtEur(ref.enc)}</b></div>` : ''}
                    <div><span>Objectif${p.prorata ? ' (prorata)' : ''}</span><b>${r.objEnc ? `${fmtEur(r.objEnc)}${fini(r.enc) ? ` · ${fmtPct(100 * r.enc / r.objEnc)}` : ''}` : '<span class="kpi-sec">non saisi</span>'}</b></div>
                    ${cumul}
                    ${fini(r.enc) ? `<div><span>Moyenne par jour</span><b>${fmtEur(r.enc / jEchus)}</b></div>` : ''}
                    ${p.enCours && fini(r.enc) && r.nbJoursEnc >= 3 && jEchus < nbJ ? `<div><span>Au rythme actuel</span><b>~${fmtEur(r.enc / jEchus * nbJ)}</b></div>` : ''}
                </div>
                ${r.objEnc && fini(r.enc) ? jauges([{ nom: 'Vers l\'objectif', couleur: VERT_N, valeur: r.enc, objectif: r.objEnc }], fmtEur) : ''}
            </div>
            <div class="card">
                <div class="card-head"><h3>Encaissement ${parQuoi}, comparé à N-1</h3></div>
                <p class="kpi-note">${noteEvol}</p>
                ${legendeEvol}
                ${graphique(`Encaissement ${parQuoi} comparé à l'année précédente`, serie('enc'), fmtEur, true, objSerie('objEnc'))}
            </div></div>`;

        // ---- Inscriptions : évolution comparée à N-1
        h += `<div class="card">
            <div class="card-head"><h3>Inscriptions ${parQuoi}, comparées à N-1</h3></div>
            <p class="kpi-note">${noteEvol}</p>
            ${legendeEvol}
            ${graphique(`Inscriptions ${parQuoi} comparées à l'année précédente`, serie('ins'), fmtEnt, false, objSerie('objIns'))}
        </div>`;

        // ---- Évolution de la base (année de la période) et résiliations
        const a = Number(p.au.slice(0, 4));
        const kM = Number(p.au.slice(5, 7)) - 1;
        const cumulerCn = valeurs => { let t = 0; return valeurs.map(v => { if (fini(v)) { t += v; return t; } return null; }); };
        const cnMois = (an, k) => indicSegments(D, cle, [{ mois: `${an}-${pad(k + 1)}` }]).cn;
        const cnN = cumulerCn(Array.from({ length: 12 }, (_, k) => k <= kM ? cnMois(a, k) : null));
        const cnN1 = cumulerCn(Array.from({ length: 12 }, (_, k) => cnMois(a - 1, k)));
        const baseN = Array.from({ length: 12 }, (_, k) => { const x = `${a}-${pad(k + 1)}`; const b = k <= kM ? baseFinMois(D.releves, cle, x) : null; return b ? b.actifs : null; });
        const baseN1 = Array.from({ length: 12 }, (_, k) => { const b = baseFinMois(D.releves, cle, `${a - 1}-${pad(k + 1)}`); return b ? b.actifs : null; });
        const baseActuelle = baseFin(D, cle, p);
        const vraieBase = baseN.filter(fini).length + baseN1.filter(fini).length >= 2;
        // Cartes nettes : résultat final quand il est saisi, approximation sinon.
        const cnEstime = !r.cnFinal;
        const ecartCn = fini(r.cn) && fini(ref.cn) ? r.cn - ref.cn : null;
        const libFinal = 'Dès que le résultat final est mis dans Saisie, il remplace cette estimation.';
        const noteCn = r.cnReparti
            ? '<b>Estimation.</b> Les résiliations du mois sont réparties par jour, faute de détail pour cette période.'
            : !cnEstime ? '<b>Résultat final saisi.</b> Les résiliations en sont déduites : inscriptions − cartes nettes.'
            : r.cnPart ? '<b>En partie estimé.</b> Les mois terminés donnent le résultat final ; pour les autres, les résiliations sont celles relevées dans les fiches journalières.'
            : `<b>Estimation.</b> Les résiliations sont celles relevées dans les fiches journalières. ${libFinal}`;
        const objCn = fini(r.objCn) ? Math.round(r.objCn) : null;
        const tonCn = v => fini(v) ? (v < 0 ? 'baisse' : v > 0 ? 'hausse' : '') : '';
        const lireCn = (v, estime) => fini(v) ? `${estime ? '≈ ' : ''}${fmtSigne(v)}` : '–';
        const manqueCn = objCn != null && fini(r.cn) ? objCn - r.cn : null;
        const compteCn = (valeur, nom, classe = '') => `<div class="kpi-cn-case ${classe}"><b>${valeur}</b><span>${nom}</span></div>`;
        const nomAbos = n => `${fmtEnt(n)} abonnement${n > 1 ? 's' : ''}`;
        h += `<div class="kpi-rangee">
            <div class="card">
                <div class="card-head"><h3>Évolution de la base adhérente</h3><span class="kpi-sec">${baseActuelle ? `${fmtEnt(baseActuelle.actifs)} actifs au ${fmtDate(baseActuelle.date).slice(0, 5)}` : fini(r.cn) ? `${fmtSigne(r.cn)} cartes nettes` : ''}</span></div>
                ${vraieBase
                    ? `<p class="kpi-note">Adhérents actifs (prélèvement + comptant, hors freemium) à la fin de chaque mois ; ${a - 1} en pointillé.</p>`
                    : `<p class="kpi-note">Cartes nettes (inscriptions − résiliations) cumulées depuis le 1er janvier ; ${a - 1} en pointillé.</p>`}
                ${legende([{ nom: String(a), couleur: VERT_N }, { nom: String(a - 1), couleur: GRIS_N1, trait: true }])}
                ${vraieBase
                    ? placeGraphique({ type: 'base', absolu: true, titre: `Adhérents actifs en fin de mois, ${a} et ${a - 1}`, annee: a, n: baseN, n1: baseN1 })
                    : cnN.some(fini) || cnN1.some(fini)
                    ? placeGraphique({ type: 'base', titre: `Cartes nettes cumulées ${a} et ${a - 1}`, annee: a, n: cnN, n1: cnN1 })
                    : '<p class="kpi-vide">Pas encore de cartes nettes pour cette année.</p>'}
            </div>
            <div class="card">
                <div class="card-head"><h3>Cartes nettes</h3><span class="kpi-sec">${fini(r.cn) ? (cnEstime ? (r.cnPart ? 'en partie estimé' : 'estimation') : 'résultat final') : ''}</span></div>
                ${fini(r.cn) || fini(r.departs) ? `
                    <div class="kpi-cn">
                        ${compteCn(fmtEnt(r.ins), 'inscriptions')}<i>−</i>
                        ${compteCn(fmtEnt(r.departs), 'résiliations')}<i>=</i>
                        ${compteCn(lireCn(r.cn, cnEstime && !r.cnPart), 'cartes nettes', `total ${tonCn(r.cn)}`)}
                    </div>
                    ${objCn != null ? `<div class="kpi-cn-ligne"><span>Objectif${p.prorata ? ' (prorata)' : ''}</span><b>${fmtSigne(objCn)}</b>${manqueCn == null ? '' : manqueCn > 0 ? `<em class="baisse">il manque ${nomAbos(manqueCn)}</em>` : '<em class="hausse">objectif atteint</em>'}</div>` : ''}
                    ${ecartCn != null ? `<div class="kpi-cn-ligne"><span>Un an plus tôt <small>(${esc(libRef)})</small></span><b>${lireCn(ref.cn, ref.cnReparti)}</b><em class="${tonCn(ecartCn)}">${ecartCn ? `${nomAbos(Math.abs(ecartCn))} de ${ecartCn > 0 ? 'plus' : 'moins'}` : 'identique'}</em></div>` : ''}
                    ${reseau ? `<table class="kpi-table kpi-cn-clubs"><thead><tr><th>Club</th><th>Inscr.</th><th>Résil.</th><th>Cartes nettes</th><th>Obj.</th></tr></thead><tbody>${parClub.map(x => `
                        <tr><td><i class="kpi-pastille" style="background:${x.c.couleur}"></i>${esc(x.c.court)}</td><td>${fmtEnt(x.i.ins)}</td><td>${fmtEnt(x.i.departs)}</td><td class="fort ${tonCn(x.i.cn)}">${fini(x.i.cn) ? fmtSigne(x.i.cn) : '–'}</td><td>${fini(x.i.objCn) ? fmtSigne(Math.round(x.i.objCn)) : '–'}</td></tr>`).join('')}</tbody></table>` : ''}
                    <div class="kpi-cn-note">
                        <p>${noteCn}${!cnEstime && fini(r.resil) && r.departs !== r.resil ? ` Résiliations relevées dans les fiches : ${fmtEnt(r.resil)}.` : ''}</p>
                        ${fini(r.resil) ? `<p><b>Résiliations non comptées dans les fiches :</b></p><ul>${RESIL_NON_COMPTEES.map(m => `<li>${m}</li>`).join('')}</ul>` : ''}
                    </div>`
                    : '<p class="kpi-vide">Ni résultat final ni résiliations relevées pour cette période.</p>'}
            </div></div>`;

        // ---- Passages des adhérents (Kléo, STATS > Fréquentation)
        if (clesFreq.length && auF >= p.du) {
            const dJ = joursEntre(p.du, auF).length;
            const pN = passagesPlage(D, clesFreq, p.du, auF);
            const pN1 = passagesPlage(D, clesFreq, p.decaler(p.du), p.decaler(auF));
            const libP = p.type === 'semaine' ? `${libJour(p.decaler(p.du))} → ${libJour(p.decaler(auF))} ${p.decaler(auF).slice(0, 4)}`
                : auF === p.fin && p.type === 'mois' ? libMoisCourt(decalerMois(etat.mois, -12))
                : `${libJour(p.decaler(p.du))} → ${libJour(p.decaler(auF))} ${p.decaler(auF).slice(0, 4)}`;
            const bases = clesFreq.map(c => baseFin(D, c, p));
            const actifs = bases.every(x => x) ? somme(bases.map(x => x.actifs)) : null;
            const parJS = NOMS_JOURS.map(() => []);
            joursEntre(p.du, auF).forEach(d => {
                const v = passagesPlage(D, clesFreq, d, d);
                if (fini(v)) parJS[jourSemaine(d)].push(v);
            });
            const fN = B.map(b => {
                if (!b.n) return null;
                const au = b.plage[1] < auF ? b.plage[1] : auF;
                return au >= b.plage[0] ? passagesPlage(D, clesFreq, b.plage[0], au) : null;
            });
            const fN1 = B.map(b => {
                const au = b.n && b.plage[1] > auF ? auF : b.plage[1];
                return au >= b.plage[0] ? passagesPlage(D, clesFreq, p.grain !== 'mois' ? decalerJour(b.plage[0], -364) : decalerAn(b.plage[0]),
                    p.grain !== 'mois' ? decalerJour(au, -364) : decalerAn(au)) : null;
            });
            const complet = auF >= p.fin;
            h += `<div class="kpi-rangee kpi-rangee-ca">
                <div class="card kpi-ca">
                    <span class="kpi-heros-lbl">Passages des adhérents · ${esc(p.lib)}</span>
                    <span class="kpi-heros-val">${fmtEnt(pN)}</span>
                    <div class="kpi-ca-lignes">
                        <div><span>Écart vs ${esc(libP)}</span><b>${badgeEcart(pctEcart(pN, pN1))}</b></div>
                        ${fini(pN1) ? `<div><span>${esc(libP)}</span><b class="kpi-sec">${fmtEnt(pN1)}</b></div>` : ''}
                        <div><span>Moyenne par jour</span><b>${fmtMoy(fini(pN) ? pN / dJ : null)}</b></div>
                        ${actifs && fini(pN) ? `<div><span>Par adhérent actif${complet ? '' : ` (${dJ} j)`}</span><b>${fmtMoy(pN / actifs)}</b></div>` : ''}
                        ${!complet && actifs && fini(pN) && dJ >= 3 ? `<div><span>Au rythme actuel, par adhérent</span><b>~${fmtMoy(pN / dJ * nbJ / actifs)}</b></div>` : ''}
                    </div>
                    <h4 class="kpi-freq-titre">Moyenne par jour de la semaine</h4>
                    ${barresH(NOMS_JOURS.map((nom, k) => ({ nom, valeur: parJS[k].length ? somme(parJS[k]) / parJS[k].length : null })), VERT_CLAIR, fmtEnt)}
                </div>
                <div class="card">
                    <div class="card-head"><h3>Passages ${parQuoi}, comparés à N-1</h3>${complet ? '' : `<span class="kpi-sec">jusqu'au ${fmtDate(auF).slice(0, 5)}</span>`}</div>
                    <p class="kpi-note">Accès principaux réussis (Kléo, STATS › Fréquentation). ${noteEvol}${reseau && clesFreq.length < CLUBS.length ? ` <b>${clesFreq.map(c => club(c).court).join(' et ')} seulement.</b>` : ''}</p>
                    ${legendeSimple}
                    ${placeGraphique({ type: 'mois', titre: `Passages des adhérents ${parQuoi} comparés à l'année précédente`, euros: true, fmt: fmtEnt, couleur: VERT_N, ecarts: true,
                        n: fN, n1: fN1, etiquettes, titres: B.map(b => b.titre), nomsN: B.map(b => b.nomN), nomsN1: B.map(b => b.nomN1) })}
                </div></div>`;
        }

        // ---- Activité commerciale (N-1 / N) et prospects
        const sousTx = (lbl, v) => fini(v) ? `${lbl} ${fmtPct(v)}` : '';
        h += `<div class="card">
            <div class="card-head"><h3>Activité commerciale</h3></div>
            ${legende([{ nom: libRef, couleur: GRIS_N1 }, { nom: p.lib, couleur: VERT_N }])}
            <div class="kpi-duos">
                ${duo('Visites', r.visites, ref.visites, sousTx('transformées', r.txVisite))}
                ${duo('Séances d\'essai', r.sd, ref.sd, [sousTx('transformées', r.txSd), sousTx('présence', r.presenceSd)].filter(Boolean).join('<br>'))}
                ${mensuel ? duo('Nouveaux prospects', r.prospects, refMois && refMois.prospects, '') : ''}
                ${mensuel ? duo('Relances Kléo', r.relances, refMois && refMois.relances, sousTx('réponses', r.pctReponses)) : ''}
                ${duo('Coaching (séances)', r.coaching, ref.coaching, '')}
            </div>
            <p class="kpi-note" style="margin-top:8px">${mensuel ? `Prospects et relances : saisis une fois par mois (vue Saisie), comparés aux mois entiers de ${p.type === 'annee' ? etat.annee - 1 : decalerMois(etat.mois, -12).slice(0, 4)}.` : 'Prospects et relances : saisis par mois, visibles en vue Mois ou Année.'}</p>
        </div>`;
        if (mensuel) {
            // Chiffres mensuels : toujours par mois.
            const BM = seaux(p, true);
            const sRel = { n: BM.map(b => b.n ? indicSegments(D, cle, b.n).relances : null), n1: BM.map(b => indicSegments(D, cle, b.n1Mois).relances) };
            const avecRel = sRel.n.some(fini) || sRel.n1.some(fini);
            const avecProsp = fini(r.prospects) || fini(r.relances);
            if (avecRel) {
                const courbes = p.type === 'annee' && reseau
                    ? CLUBS.map(c => ({ nom: c.court, couleur: c.couleur, valeurs: B.map(b => b.n ? indicSegments(D, c.cle, b.n).pctReponses : null) }))
                    : null;
                h += `<div class="${courbes || avecProsp ? 'kpi-rangee' : ''}">
                    <div class="card">
                        <div class="card-head"><h3>Relances Kléo par mois</h3><span class="kpi-sec">${fini(r.relances) ? `${fmtEnt(r.relances)} · ${fmtPct(r.pctReponses)} de réponses` : ''}</span></div>
                        ${legende([{ nom: 'Mois (N)', couleur: VERT_N }, { nom: 'Un an plus tôt (N-1)', couleur: GRIS_N1 }])}
                        ${placeGraphique({ type: 'mois', titre: 'Relances Kléo par mois comparées à l\'année précédente', fmt: fmtEnt, couleur: VERT_N, ecarts: true,
                            n: sRel.n, n1: sRel.n1, etiquettes: BM.map(b => b.etiq), titres: BM.map(b => b.titre), nomsN: BM.map(b => b.nomN), nomsN1: BM.map(b => libMoisCourt(b.n1Mois[0].mois)) })}
                    </div>
                    ${courbes || avecProsp ? `<div class="card">
                        ${courbes
                            ? `<div class="card-head"><h3>% de réponses par club</h3></div>
                               ${legende(courbes.map(s => ({ nom: s.nom, couleur: s.couleur })))}
                               ${placeGraphique({ type: 'courbes', titre: `Pourcentage de réponses par club, ${etat.annee}`, annee: etat.annee, fmt: fmtPct, series: courbes })}`
                            : `<div class="card-head"><h3>Prospects</h3></div>
                               <div class="kpi-stats kpi-stats-ligne">
                                   ${stat(fmtEnt(r.prospects), 'nouveaux prospects')}
                                   ${stat(fmtEnt(r.relances), 'relances Kléo')}
                                   ${stat(fmtPct(r.pctReponses), `de réponses${refMois && fini(refMois.pctReponses) ? ` (${fmtPct(refMois.pctReponses)} un an plus tôt)` : ''}`)}
                               </div>
                               ${reseau ? barresH(parClub.map(x => ({ nom: x.c.court, pastille: x.c.couleur, valeur: x.i.pctReponses, sous: fini(x.i.relances) ? `· ${fmtEnt(x.i.relances)} relances` : '' })), VERT_CLAIR, fmtPct) : ''}`}
                    </div>` : ''}</div>`;
            }
        }

        // ---- Classement des clubs (réseau)
        if (reseau) {
            const tri = parClub.slice().sort((x, y) => (y.i.ins || 0) - (x.i.ins || 0) || (y.i.enc || 0) - (x.i.enc || 0));
            const maxEnc = Math.max(0, ...parClub.map(x => x.i.enc).filter(fini));
            const maxIns = Math.max(0, ...parClub.map(x => x.i.ins).filter(fini));
            const maxCn = Math.max(0, ...parClub.map(x => Math.abs(x.i.cn)).filter(fini));
            h += `<div class="card"><div class="card-head"><h3>Classement des clubs</h3><span class="kpi-sec">par inscriptions · touchez un club pour le voir seul</span></div>
                <div class="kpi-defile"><table class="kpi-table kpi-classement">
                <thead><tr><th>Club</th><th>Inscriptions</th><th>vs N-1</th><th>Encaissement</th><th>% obj.</th><th>Cartes nettes</th><th>Transfo. visite</th></tr></thead><tbody>
                ${tri.map(x => `<tr class="cliquable" data-club="${esc(x.c.cle)}">
                    <td><span class="kpi-pastille" style="background:${x.c.couleur};display:inline-block;margin-right:6px"></span>${esc(x.c.court)}</td>
                    <td>${celluleBarre(x.i.ins, maxIns, VERT_CLAIR, fmtEnt)}</td>
                    <td>${badgeEcart(pctEcart(x.i.ins, x.ref.ins))}</td>
                    <td>${celluleBarre(x.i.enc, maxEnc, VERT_CLAIR, fmtEur)}</td>
                    <td>${x.i.objEnc && fini(x.i.enc) ? fmtPct(100 * x.i.enc / x.i.objEnc) : '–'}</td>
                    <td>${celluleBarre(x.i.cn, maxCn, fini(x.i.cn) && x.i.cn < 0 ? SAUMON : VERT_CLAIR, v => fini(v) ? fmtSigne(v) : '–')}</td>
                    <td>${fmtPct(x.i.txVisite)}</td></tr>`).join('')}
                <tr class="total"><td>Réseau</td><td>${fmtEnt(r.ins)}</td><td>${badgeEcart(pIns)}</td><td>${fmtEur(r.enc)}</td>
                    <td>${r.objEnc && fini(r.enc) ? fmtPct(100 * r.enc / r.objEnc) : '–'}</td><td>${fini(r.cn) ? fmtSigne(r.cn) : '–'}</td><td>${fmtPct(r.txVisite)}</td></tr>
                </tbody></table></div></div>`;
        }

        // ---- Jour par jour (semaine, mois) ou mois par mois (année)
        h += p.type === 'annee' ? tableauMois(D, cle, sc) : p.grain === 'mois' ? tableauMorceaux(D, cle, p, r, ref) : tableauJours(D, cle, sc, p);

        // ---- Détail complet par club (réseau)
        if (reseau) {
            const colonnes = [...parClub.map(x => ({ nom: x.c.abr, i: x.i, n1: x.ref })), { nom: RESEAU.abr, i: r, n1: ref }];
            const ligne = (lbl, f, cls = '') => `<tr><td>${lbl}</td>${colonnes.map(c => `<td class="${cls}">${f(c.i, c.n1)}</td>`).join('')}</tr>`;
            const groupe = lbl => `<tr class="groupe"><td>${lbl}</td>${colonnes.map(() => '<td></td>').join('')}</tr>`;
            h += `<details class="card kpi-details"><summary>Détail complet par club</summary><div class="kpi-defile"><table class="kpi-table">
                <thead><tr><th></th>${colonnes.map(c => `<th>${esc(c.nom)}</th>`).join('')}</tr></thead><tbody>
                ${groupe('Encaissement')}
                ${ligne('Résultat', i => fmtEur(i.enc), 'fort')}
                ${ligne('Objectif', i => fmtEur(i.objEnc), 'n')}
                ${ligne('% objectif', i => i.objEnc && fini(i.enc) ? fmtPct(100 * i.enc / i.objEnc) : '–')}
                ${ligne(esc(libRef), (i, n1) => fmtEur(n1.enc), 'n')}
                ${groupe('Adhérents')}
                ${ligne('Inscriptions', i => fmtEnt(i.ins), 'fort')}
                ${ligne('Objectif', i => fmtEnt(i.objIns), 'n')}
                ${ligne(esc(libRef), (i, n1) => fmtEnt(n1.ins), 'n')}
                ${ligne('Résiliations', i => fmtEnt(i.departs))}
                ${ligne('Cartes nettes', i => fini(i.cn) ? fmtSigne(i.cn) : '–', 'fort')}
                ${ligne('Obj. cartes nettes', i => fini(i.objCn) ? fmtSigne(Math.round(i.objCn)) : '–', 'n')}
                ${groupe('Commercial')}
                ${ligne('Visites', i => fmtEnt(i.visites))}
                ${ligne('Transfo. visite', i => fmtPct(i.txVisite))}
                ${ligne('Séances d\'essai', i => fmtEnt(i.sd))}
                ${ligne('Transfo. SD', i => fmtPct(i.txSd))}
                ${ligne('Présence SD', i => fmtPct(i.presenceSd))}
                ${ligne('Coaching (séances)', i => fmtEnt(i.coaching))}
                ${ligne('Boost & programme', i => fmtEnt(i.boostProg))}
                ${mensuel ? `${groupe('Prospects')}
                ${ligne('Nouveaux prospects', i => fmtEnt(i.prospects))}
                ${ligne('Relances Kléo', i => fmtEnt(i.relances))}
                ${ligne('% de réponses', i => fmtPct(i.pctReponses))}` : ''}
                </tbody></table></div>
                <p class="kpi-note" style="margin-top:8px">Transformation : inscrits directement après la visite ou la SD (sans les retours). Présence SD : SD faites / SD prévues (no show et annulées comprises).</p>
            </details>`;
        }
        return h;
    }

    // Tableau jour par jour d'une semaine ou d'un mois (somme des clubs pour le réseau) ;
    // un jour s'ouvre en fiche journalière pour un club.
    const CHAMPS_JOUR = ['v_inscrites', 'retours_v', 'sd_inscrites', 'retours_sd', 'anciens_adh', 'autres', 'inscriptions_total', 'v_non_trans', 'sd_non_trans',
        'visites_total', 'sd_total', 'sd_annul', 'resiliations', 'regularisations', 'coach_x1', 'coach_x5', 'coach_x10', 'coach_x20', 'coaching_seances',
        'boost', 'prog', 'boost_prog', 'encaissement'];
    function tableauJours(D, cle, sc, p) {
        const dates = joursEntre(p.du, p.fin);
        const parJour = dates.map(date => ({ date, a: false }));
        (cle === 'RESEAU' ? CLUBS.map(c => c.cle) : [cle]).forEach(c => D.joursDe(c, p.du, p.fin).forEach(j => {
            const d = parJour[dates.indexOf(j.date)];
            if (!d) return;
            CHAMPS_JOUR.forEach(ch => { if (j[ch] != null) { d[ch] = (d[ch] || 0) + Number(j[ch]); d.a = true; } });
        }));
        parJour.forEach(d => {
            d.ins = insJour(d);
            d.coach = d.coaching_seances != null ? d.coaching_seances : (d.coach_x1 || 0) + 5 * (d.coach_x5 || 0) + 10 * (d.coach_x10 || 0) + 20 * (d.coach_x20 || 0);
            d.bp = (d.boost || 0) + (d.prog || 0) + (d.boost_prog || 0);
        });
        if (!parJour.some(d => d.a)) return '';
        const detail = !parJour.some(d => d.inscriptions_total != null);
        const cols = [
            ['Encaiss.', d => d.encaissement, false, true],
            ['Inscr.', d => d.ins, true],
            ...(detail ? [['Visite', d => d.v_inscrites], ['Ret. V', d => d.retours_v], ['SD', d => d.sd_inscrites], ['Ret. SD', d => d.retours_sd], ['Anc.', d => d.anciens_adh], ['Autres', d => d.autres]] : []),
            ['NT visite', d => d.v_non_trans], ['NT SD', d => d.sd_non_trans], ['No show', d => d.sd_annul],
            ['Résil.', d => d.resiliations], ['Régul.', d => d.regularisations], ['Coaching', d => d.coach || null], ['B & P', d => d.bp || null]
        ].filter(([nom, f]) => nom === 'Inscr.' || parJour.some(d => d.a && fini(f(d)) && f(d) !== 0));
        const cliquable = d => cle !== 'RESEAU' && d.date >= PREMIERE_FICHE && d.date <= aujourdHui();
        const valeur = (f, d, euros) => { const v = f(d); return fini(v) && v !== 0 ? (euros ? fmtEur(v) : fmtEnt(v)) : ''; };
        const jourLib = d => `${JOURS_COURT[jourSemaine(d.date)]} ${p.type === 'libre' ? libJour(d.date) : Number(d.date.slice(8, 10))}`;
        return `<div class="card kpi-long"><div class="card-head"><h3>Jour par jour</h3><span class="kpi-sec">${parJour.filter(d => d.a).length} jour(s) rempli(s)</span></div>
            <details class="kpi-details-inter" open><summary>Tableau des jours</summary><div class="kpi-defile"><table class="kpi-table">
            <thead><tr><th>Jour</th>${cols.map(([n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>
            <tr class="total"><td>Total</td>${cols.map(([, f, , e]) => { const v = somme(parJour.map(d => { const x = f(d); return fini(x) ? x : 0; })); return `<td>${v ? (e ? fmtEur(v) : fmtEnt(v)) : '–'}</td>`; }).join('')}</tr>
            ${parJour.map(d => `<tr class="${d.a ? '' : 'vide'} ${cliquable(d) ? 'cliquable' : ''}" ${cliquable(d) ? `data-fiche="${d.date}"` : ''}>
                <td>${jourLib(d)}</td>${cols.map(([, f, fort, e]) => `<td class="${fort ? 'fort' : ''}">${valeur(f, d, e)}</td>`).join('')}</tr>`).join('')}
            </tbody></table></div>
            ${cle !== 'RESEAU' && parJour.some(cliquable) ? '<p class="kpi-note" style="margin-top:8px">Touchez un jour pour ouvrir sa fiche journalière.</p>' : ''}
            ${cle === 'RESEAU' ? '<p class="kpi-note" style="margin-top:8px">Somme des trois clubs. Choisissez un club pour ouvrir la fiche d\'un jour.</p>' : ''}
            </details></div>`;
    }

    // Longue période libre : une ligne par mois (ou partie de mois).
    function tableauMorceaux(D, cle, p, r, ref) {
        const ligne = (lib, i, n1, cls = '') => `<tr class="${cls}"><td>${esc(lib)}</td>
            <td>${fmtEur(i.enc)}</td><td>${badgeEcart(pctEcart(i.enc, n1.enc))}</td>
            <td class="fort">${fmtEnt(i.ins)}</td><td>${badgeEcart(pctEcart(i.ins, n1.ins))}</td>
            <td>${fini(i.cn) ? fmtSigne(i.cn) : '–'}</td><td>${fmtEnt(i.visites)}</td><td>${fmtEnt(i.sd)}</td></tr>`;
        return `<div class="card kpi-long"><div class="card-head"><h3>Mois par mois</h3></div><div class="kpi-defile"><table class="kpi-table">
            <thead><tr><th>Mois</th><th>Encaiss.</th><th>vs N-1</th><th>Inscr.</th><th>vs N-1</th><th>Cartes nettes</th><th>Visites</th><th>SD</th></tr></thead><tbody>
            ${ligne('Total', r, ref, 'total')}
            ${seaux(p).map(b => ligne(b.nomN, indicSegments(D, cle, b.n), indicSegments(D, cle, b.n1))).join('')}
            </tbody></table></div></div>`;
    }

    // Tableau de l'année, mois par mois (façon feuille annuelle).
    function tableauMois(D, cle, sc) {
        const a = etat.annee;
        const mois = Array.from({ length: 12 }, (_, k) => `${a}-${pad(k + 1)}`);
        const I = mois.map(m => indicSegments(D, cle, [{ mois: m }]));
        const I1 = mois.map(m => indicSegments(D, cle, [{ mois: decalerMois(m, -12) }]));
        const tot = (k, f = fmtEnt) => { const v = I.map(i => i[k]).filter(fini); return v.length ? f(somme(v)) : '–'; };
        const moy = k => { const v = I.map(i => i[k]).filter(fini); return v.length ? fmtPct(somme(v) / v.length) : '–'; };
        const pctObj = (k, o) => I.map(i => (fini(i[k]) && i[o]) ? fmtPct(100 * i[k] / i[o]) : '–');
        const sumObj = (k, o) => { const ks = I.map((i, j) => j).filter(j => fini(I[j][k]) && I[j][o]); return ks.length ? fmtPct(100 * somme(ks.map(j => I[j][k])) / somme(ks.map(j => I[j][o]))) : '–'; };
        const totN1 = (k, f = fmtEnt) => { const v = I1.map(i => i[k]).filter(fini); return v.length ? f(somme(v)) : '–'; };
        const ligne = (lbl, cellules, total, cls = '') => `<tr><td>${lbl}</td>${cellules.map(v => `<td class="${cls}">${v}</td>`).join('')}<td class="fort">${total}</td></tr>`;
        const groupe = lbl => `<tr class="groupe"><td>${lbl}</td>${'<td></td>'.repeat(13)}</tr>`;
        const signe = v => fini(v) ? fmtSigne(v) : '–';
        const totSigne = (liste, k) => { const v = liste.map(i => i[k]).filter(fini); return v.length ? fmtSigne(somme(v)) : '–'; };
        const pctRep = liste => { const rel = somme(liste.map(i => i.relances).filter(fini)), rep = somme(liste.map(i => i.reponses).filter(fini)); return rel ? fmtPct(100 * rep / rel) : '–'; };
        return `<details class="card kpi-details" open><summary>Mois par mois · ${esc(sc.court)} ${a}</summary><div class="kpi-defile"><table class="kpi-table">
            <thead><tr><th></th>${MOIS_COURT.map(n => `<th>${n}</th>`).join('')}<th>Total</th></tr></thead><tbody>
            ${groupe('Encaissement')}
            ${ligne('Objectif', I.map(i => fmtEur(i.objEnc)), tot('objEnc', fmtEur), 'n')}
            ${ligne('Résultat', I.map(i => fmtEur(i.enc)), tot('enc', fmtEur), 'fort')}
            ${ligne('% objectif', pctObj('enc', 'objEnc'), sumObj('enc', 'objEnc'))}
            ${ligne(String(a - 1), I1.map(i => fmtEur(i.enc)), totN1('enc', fmtEur), 'n')}
            ${groupe('Inscriptions')}
            ${ligne('Objectif', I.map(i => fmtEnt(i.objIns)), tot('objIns'), 'n')}
            ${ligne('Résultat', I.map(i => fmtEnt(i.ins)), tot('ins'), 'fort')}
            ${ligne('% objectif', pctObj('ins', 'objIns'), sumObj('ins', 'objIns'))}
            ${ligne(String(a - 1), I1.map(i => fmtEnt(i.ins)), totN1('ins'), 'n')}
            ${groupe('Cartes nettes')}
            ${ligne('Objectif', I.map(i => signe(i.objCn)), totSigne(I, 'objCn'), 'n')}
            ${ligne('Résultat', I.map(i => signe(i.cn)), totSigne(I, 'cn'), 'fort')}
            ${ligne('Résiliations', I.map(i => fmtEnt(i.departs)), tot('departs'))}
            ${groupe('Commercial')}
            ${ligne('Visites', I.map(i => fmtEnt(i.visites)), tot('visites'))}
            ${ligne('Transfo. visite', I.map(i => fmtPct(i.txVisite)), moy('txVisite'))}
            ${ligne('Séances d\'essai', I.map(i => fmtEnt(i.sd)), tot('sd'))}
            ${ligne('Transfo. SD', I.map(i => fmtPct(i.txSd)), moy('txSd'))}
            ${ligne('Présence SD', I.map(i => fmtPct(i.presenceSd)), moy('presenceSd'))}
            ${ligne('Coaching (séances)', I.map(i => fmtEnt(i.coaching)), tot('coaching'))}
            ${ligne('Boost & programme', I.map(i => fmtEnt(i.boostProg)), tot('boostProg'))}
            ${groupe('Prospects')}
            ${ligne('Nouveaux prospects', I.map(i => fmtEnt(i.prospects)), tot('prospects'))}
            ${ligne('Relances Kléo', I.map(i => fmtEnt(i.relances)), tot('relances'))}
            ${ligne('Avec réponse', I.map(i => fmtEnt(i.reponses)), tot('reponses'))}
            ${ligne('% de réponses', I.map(i => fmtPct(i.pctReponses)), pctRep(I))}
            ${ligne(`% ${a - 1}`, I1.map(i => fmtPct(i.pctReponses)), pctRep(I1), 'n')}
            </tbody></table></div>
            <p class="kpi-note" style="margin-top:8px">Moyenne des mois pour les taux. Les mois passés montrent les résultats finaux de l'Excel quand ils existent.</p>
        </details>`;
    }

    // ------------------------------------------------------------ vue Saisie (objectifs et prospects)
    const CHAMPS_SAISIE = [
        { cle: 'obj_encaissement', lib: 'Objectif encaissement', unite: '€', groupe: 'Objectifs', ref: i => i.objEnc, res: i => i.enc, fmt: fmtEur },
        { cle: 'obj_inscriptions', lib: 'Objectif inscriptions', groupe: 'Objectifs', ref: i => i.objIns, res: i => i.ins, fmt: fmtEnt },
        { cle: 'obj_cartes_nettes', lib: 'Objectif cartes nettes', groupe: 'Objectifs', ref: i => i.objCn, res: i => i.cn, fmt: v => fini(v) ? fmtSigne(v) : '–', signe: true },
        { cle: 'encaissement_final', lib: 'Encaissement final', unite: '€', groupe: 'Résultats finaux', ref: i => i.enc, fmt: fmtEur, final: true },
        { cle: 'inscriptions_final', lib: 'Inscriptions finales', groupe: 'Résultats finaux', ref: i => i.ins, fmt: fmtEnt, final: true },
        { cle: 'cartes_nettes_final', lib: 'Cartes nettes finales', groupe: 'Résultats finaux', ref: i => i.cn, fmt: v => fini(v) ? fmtSigne(v) : '–', signe: true, final: true },
        { cle: 'prospects_nouveaux', lib: 'Nouveaux prospects (Keepcool)', groupe: 'Prospects', ref: i => i.prospects, fmt: fmtEnt },
        { cle: 'relances', lib: 'Relances (Kléo)', groupe: 'Prospects', ref: i => i.relances, fmt: fmtEnt },
        { cle: 'relances_reponses', lib: 'Relances avec réponse', groupe: 'Prospects', ref: i => i.reponses, fmt: fmtEnt }
    ];
    async function vueSaisie() {
        const m = etat.mois;
        const mN1 = decalerMois(m, -12);
        const idx = await chargerAnnee(Number(m.slice(0, 4)));
        let h = `<div class="card kpi-titre"><h2>Saisie · ${esc(libMois(m))}</h2>
            <p class="kpi-note">Objectifs, résultats finaux et prospects du mois, club par club. Laisser une case vide l'efface. Sous chaque case : le même mois de ${mN1.slice(0, 4)}.</p></div>`;
        h += '<div class="kpi-saisie-grille">';
        CLUBS.forEach(c => {
            const ligne = idx.get(`${c.cle}|${m}`) || {};
            const iN1 = indicateurs(idx.get(`${c.cle}|${mN1}`));
            // Chiffres calculés par le site, montrés tant que le résultat final n'est pas saisi.
            const iAuto = indicateurs({ ...ligne, encaissement_final: null, inscriptions_final: null, cartes_nettes_final: null });
            let groupe = '';
            h += `<form class="card kpi-saisie" data-club="${esc(c.cle)}" novalidate>
                <div class="card-head"><h3><span class="kpi-pastille" style="background:${c.couleur};display:inline-block;margin-right:6px"></span>${esc(c.court)}</h3>
                    <span class="kpi-etat" aria-live="polite"></span></div>`;
            CHAMPS_SAISIE.forEach(ch => {
                if (ch.final && m > moisCourant()) return;
                if (ch.groupe !== groupe) {
                    groupe = ch.groupe;
                    h += `<div class="kpi-saisie-groupe">${groupe}</div>`;
                    if (ch.final) h += '<p class="kpi-note">Remplace le chiffre calculé dans tout le tableau de bord. À remplir une fois le mois terminé.</p>';
                }
                const auto = ch.final && fini(ch.ref(iAuto)) ? ch.fmt(ch.ref(iAuto)) : '';
                const v = ligne[ch.cle];
                const repere = [fini(ch.ref(iN1)) ? `${ch.cle.startsWith('obj_') ? 'obj. ' : ''}${ch.fmt(ch.ref(iN1))}` : '',
                    ch.res && fini(ch.res(iN1)) ? `résultat ${ch.fmt(ch.res(iN1))}` : ''].filter(Boolean).join(' · ');
                h += `<label class="kpi-champ"><span>${esc(ch.lib)}${ch.unite ? ` (${ch.unite})` : ''}</span>
                    <input name="${ch.cle}" type="text" inputmode="${ch.signe ? 'text' : 'decimal'}" autocomplete="off"
                        value="${v != null ? esc(String(v)) : ''}" placeholder="${auto ? `calculé : ${esc(auto)}` : '–'}">
                    <small>${repere ? `${esc(libMoisCourt(mN1))} : ${repere}` : `${esc(libMoisCourt(mN1))} : –`}</small></label>`;
            });
            h += `<button type="submit" class="kpi-bouton kpi-enregistrer">Enregistrer ${esc(c.court)}</button></form>`;
        });
        h += '</div>';
        return h;
    }
    async function enregistrerSaisie(form) {
        const clubCle = form.dataset.club;
        const etatEl = form.querySelector('.kpi-etat');
        const bouton = form.querySelector('.kpi-enregistrer');
        const valeurs = {};
        form.querySelectorAll('input[name]').forEach(inp => { inp.classList.remove('erreur'); valeurs[inp.name] = inp.value.trim(); });
        bouton.disabled = true;
        etatEl.className = 'kpi-etat';
        etatEl.textContent = 'Enregistrement…';
        try {
            const r = await P.appelRpc('kpi_mois_enregistrer', { p_code: P.code(), p_club: clubCle, p_mois: etat.mois, p_valeurs: valeurs });
            if (!r || !r.ok) {
                const e = r && r.erreur;
                if (e === 'code' || e === 'essais') { P.verrouiller(P.messages[e]); return; }
                if (e === 'valeur' && r.champ) {
                    const inp = form.querySelector(`input[name="${r.champ}"]`);
                    if (inp) { inp.classList.add('erreur'); inp.focus(); }
                    const ch = CHAMPS_SAISIE.find(x => x.cle === r.champ);
                    throw new Error(`valeur incorrecte : ${ch ? ch.lib : r.champ}`);
                }
                throw new Error(e || 'réponse vide');
            }
            // Les vues relisent Supabase la prochaine fois.
            cacheAnnees.clear();
            const d = new Date();
            etatEl.className = 'kpi-etat ok';
            etatEl.textContent = `✓ Enregistré à ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        } catch (err) {
            etatEl.className = 'kpi-etat ko';
            etatEl.textContent = `✗ ${err.message || err}`;
        } finally {
            bouton.disabled = false;
        }
    }

    // ------------------------------------------------------------ export Excel et PDF
    const nomExport = p => `KPI ${club(etat.club).court} - ${p.lib}`.replace(/→/g, 'au').replace(/[\\/:*?"<>|]/g, '-');

    // Trois feuilles : synthèse comparée à N-1, détail (par jour ou par mois) et évolution.
    async function classeurExcel(p) {
        const cle = etat.club, reseau = cle === 'RESEAU';
        const D = await chargerDonnees(p);
        const mensuel = p.type === 'mois' || p.type === 'annee';
        const clubs = reseau ? CLUBS : [club(cle)];
        const colonnes = reseau ? TOUS : clubs;
        const X = KCM_EXPORT.colonne;
        const t = (v, s = 'txt') => ({ v, s });
        const pct = v => fini(v) ? v / 100 : null;
        const rel = (v, v1) => fini(v) && fini(v1) && v1 !== 0 ? (v - v1) / Math.abs(v1) : null;
        const atteint = (v, o) => fini(v) && o ? v / o : null;

        // ---- Synthèse
        const suivis = clubs.map(c => c.cle).filter(c => D.finFreq.get(c));
        const finF = suivis.map(c => D.finFreq.get(c)).sort()[0];
        const auF = finF && finF < p.au ? finF : p.au;
        const passagesDe = (c, du, au) => {
            const liste = c === 'RESEAU' ? suivis : suivis.filter(x => x === c);
            return liste.length ? passagesPlage(D, liste, du, au) : null;
        };
        const col = colonnes.map(c => {
            const b = baseFin(D, c.cle, p);
            return {
                c, i: indicSegments(D, c.cle, p.segN), n1: indicSegments(D, c.cle, p.segN1),
                m1: p.segN1Mois ? indicSegments(D, c.cle, p.segN1Mois) : {},
                actifs: b ? b.actifs : null,
                pas: passagesDe(c.cle, p.du, auF),
                pas1: passagesDe(c.cle, p.decaler(p.du), p.decaler(auF))
            };
        });
        const pr = p.prorata ? ' (prorata)' : '';
        // [libellé, style, valeur N, valeur N-1, type d'écart] ; libellé seul : titre de groupe.
        const L = [
            ['Encaissement'],
            ['Encaissement TTC', 'eurGras', x => x.i.enc, x => x.n1.enc, 'ecart'],
            [`Objectif encaissement${pr}`, 'eur', x => x.i.objEnc],
            ['% de l\'objectif', 'pct', x => atteint(x.i.enc, x.i.objEnc)],
            ['Adhérents'],
            ['Inscriptions', 'entGras', x => x.i.ins, x => x.n1.ins, 'ecart'],
            [`Objectif inscriptions${pr}`, 'ent', x => x.i.objIns],
            ['% de l\'objectif', 'pct', x => atteint(x.i.ins, x.i.objIns)],
            ...ORIGINES.map(([k, , nom]) => [`   ${nom}`, 'ent', x => x.i[k], x => x.n1[k], 'ecart']),
            ['Résiliations', 'ent', x => x.i.departs, x => x.n1.departs, 'ecart'],
            ['Cartes nettes', 'signeGras', x => x.i.cn, x => x.n1.cn, 'signe'],
            [`Objectif cartes nettes${pr}`, 'signe', x => x.i.objCn],
            ['Adhérents actifs (dernier relevé)', 'ent', x => x.actifs],
            ['Fréquentation'],
            [`Passages${auF < p.au ? ` (jusqu'au ${fmtDate(auF).slice(0, 5)})` : ''}`, 'ent', x => x.pas, x => x.pas1, 'ecart'],
            ['Passages par jour', 'dec', x => fini(x.pas) ? x.pas / joursEntre(p.du, auF).length : null],
            ['Commercial'],
            ['Visites', 'ent', x => x.i.visites, x => x.n1.visites, 'ecart'],
            ['Transformation visite', 'pct', x => pct(x.i.txVisite), x => pct(x.n1.txVisite), 'pts'],
            ['Séances d\'essai', 'ent', x => x.i.sd, x => x.n1.sd, 'ecart'],
            ['Transformation SD', 'pct', x => pct(x.i.txSd), x => pct(x.n1.txSd), 'pts'],
            ['Présence SD', 'pct', x => pct(x.i.presenceSd), x => pct(x.n1.presenceSd), 'pts'],
            ['Coaching (séances)', 'ent', x => x.i.coaching, x => x.n1.coaching, 'ecart'],
            ['Boost & programme', 'ent', x => x.i.boostProg, x => x.n1.boostProg, 'ecart'],
            ['Régularisations', 'ent', x => x.i.regul, x => x.n1.regul, 'ecart'],
            ...(mensuel ? [
                ['Prospects (comparés aux mois entiers)'],
                ['Nouveaux prospects', 'ent', x => x.i.prospects, x => x.m1.prospects, 'ecart'],
                ['Relances Kléo', 'ent', x => x.i.relances, x => x.m1.relances, 'ecart'],
                ['Relances avec réponse', 'ent', x => x.i.reponses, x => x.m1.reponses, 'ecart'],
                ['% de réponses', 'pct', x => pct(x.i.pctReponses), x => pct(x.m1.pctReponses), 'pts']
            ] : [])
        ];
        const trois = f => col.flatMap(x => [0, 1, 2].map(k => f(x, k)));
        const syn = [
            [t(`${reseau ? 'Rapport réseau' : club(cle).court} | ${p.lib}`, 'titre')],
            [t(`${p.enCours ? `Période en cours, chiffres jusqu'au ${fmtDate(p.au)}. ` : ''}N-1 = ${p.libN1}${p.comparable === false ? ' (pas de chiffres avant janvier 2025)' : ''}.`, 'note')],
            [t(`Exporté le ${fmtDate(aujourdHui())}. Les totaux suivent les résultats finaux saisis : la somme des jours peut être différente.${col[0].i.cnFinal ? '' : ' Cartes nettes : estimation en attendant le résultat final. Résiliations non comptées dans les fiches : ' + RESIL_NON_COMPTEES.join(', ') + '.'}`, 'note')],
            [],
            [t('', 'entete'), ...trois((x, k) => t(k ? '' : x.c.court, 'entete'))],
            [t('Indicateur', 'entete'), ...trois((x, k) => t(['Période', 'N-1', 'Écart'][k], 'entete'))]
        ];
        L.forEach(([nom, st, f, f1, e]) => {
            if (!f) { syn.push([t(nom, 'groupe'), ...trois(() => t('', 'groupe'))]); return; }
            syn.push([t(nom, st.endsWith('Gras') ? 'gras' : 'txt'), ...col.flatMap(x => {
                const v = f(x), v1 = f1 ? f1(x) : null;
                const d = !e ? null : e === 'ecart' ? rel(v, v1) : fini(v) && fini(v1) ? (v - v1) * (e === 'pts' ? 100 : 1) : null;
                return [t(v, st), t(v1, st.replace('Gras', '')), t(d, e || 'txt')];
            })]);
        });
        const feuilles = [{ nom: 'Synthèse', lignes: syn, figer: 6, largeurs: [36, ...col.flatMap(() => [13, 13, 11])],
            fusions: col.map((_, k) => `${X(1 + 3 * k)}5:${X(3 + 3 * k)}5`) }];

        // Tableau simple : en-têtes sur la première ligne, filtres activés.
        // cols : [libellé, style, largeur]
        const tableau = (nom, cols, lignes) => feuilles.push({ nom, figer: 1, largeurs: cols.map(c => c[2] || Math.max(11, c[0].length + 3)),
            filtre: lignes.length ? `A1:${X(cols.length - 1)}${lignes.length + 1}` : null,
            lignes: [cols.map(c => t(c[0], 'entete')), ...lignes.map(l => l.map((v, k) => t(v, cols[k][1])))] });
        const B = seaux(p).filter(b => b.n);

        // ---- Détail : un jour par club, ou un mois par club
        if (p.grain !== 'mois') {
            const index = new Map();
            clubs.forEach(c => D.joursDe(c.cle, p.du, p.au).forEach(j => index.set(`${c.cle}|${j.date}`, j)));
            const lignes = [];
            joursEntre(p.du, p.au).forEach(d => clubs.forEach(c => {
                const j = index.get(`${c.cle}|${d}`) || {};
                const pas = passagesPlage(D, [c.cle], d, d);
                if (!j.date && pas == null) return;
                const num = k => j[k] != null ? Number(j[k]) : null;
                const rempli = ks => ks.some(k => j[k] != null);
                lignes.push([d, NOMS_JOURS[jourSemaine(d)], c.court, num('encaissement'),
                    rempli(['inscriptions_total', ...ORIGINES.map(o => o[1])]) ? insJour(j) : null,
                    ...ORIGINES.map(o => num(o[1])),
                    num('v_non_trans'), num('sd_non_trans'), num('sd_annul'), num('resiliations'), num('regularisations'),
                    rempli(['coaching_seances', 'coach_x1', 'coach_x5', 'coach_x10', 'coach_x20']) ? ligneDepuisJours([j]).coaching_seances : null,
                    rempli(['boost', 'prog', 'boost_prog']) ? ligneDepuisJours([j]).boost_prog : null, pas]);
            }));
            tableau('Jour par jour', [['Date', 'date', 12], ['Jour', 'txt', 11], ['Club', 'txt', 16], ['Encaissement', 'eurGras', 15], ['Inscriptions', 'entGras', 14],
                ['Après visite', 'ent'], ['Après SD', 'ent'], ['Retour visite', 'ent'], ['Retour SD', 'ent'], ['Ancien adhérent', 'ent'], ['Autres', 'ent'],
                ['Visites non transf.', 'ent'], ['SD non transf.', 'ent'], ['No show', 'ent'], ['Résiliations', 'ent'], ['Régularisations', 'ent'],
                ['Coaching', 'ent'], ['Boost & prog.', 'ent'], ['Passages', 'ent']], lignes);
        } else {
            const lignes = [];
            B.forEach(b => colonnes.forEach(c => {
                const i = indicSegments(D, c.cle, b.n);
                if (i.vide) return;
                lignes.push([b.nomN, c.court, i.enc, i.objEnc, atteint(i.enc, i.objEnc), i.ins, i.objIns, atteint(i.ins, i.objIns), i.departs, i.cn,
                    i.visites, pct(i.txVisite), i.sd, pct(i.txSd), pct(i.presenceSd), i.coaching, i.boostProg, i.prospects, i.relances, pct(i.pctReponses)]);
            }));
            tableau('Mois par mois', [['Mois', 'txt', 24], ['Club', 'txt', 16], ['Encaissement', 'eurGras', 15], ['Objectif encaiss.', 'eur'], ['% objectif', 'pct'],
                ['Inscriptions', 'entGras', 14], ['Objectif inscr.', 'ent'], ['% objectif inscr.', 'pct'], ['Résiliations', 'ent'], ['Cartes nettes', 'signe'],
                ['Visites', 'ent'], ['Transfo. visite', 'pct'], ['Séances d\'essai', 'ent'], ['Transfo. SD', 'pct'], ['Présence SD', 'pct'], ['Coaching', 'ent'],
                ['Boost & prog.', 'ent'], ['Nouv. prospects', 'ent'], ['Relances', 'ent'], ['% réponses', 'pct']], lignes);
        }

        // ---- Évolution comparée à N-1 (les points des graphiques)
        tableau('Évolution', [[{ jour: 'Jour', semaine: 'Semaine', mois: 'Mois' }[p.grain], 'txt', 26], ['Encaissement', 'eurGras', 15], ['Inscriptions', 'entGras', 14],
            ['Comparé à (N-1)', 'txt', 26], ['Encaissement N-1', 'eur'], ['Inscriptions N-1', 'ent'], ['Écart encaiss.', 'ecart'], ['Écart inscr.', 'ecart']],
            B.map(b => {
                const i = indicSegments(D, cle, b.n), i1 = indicSegments(D, cle, b.n1);
                return [b.nomN, i.enc, i.ins, b.nomN1, i1.enc, i1.ins, rel(i.enc, i1.enc), rel(i.ins, i1.ins)];
            }));
        return feuilles;
    }
    async function exporterExcel(bouton) {
        bouton.disabled = true;
        try {
            const p = periodeCourante();
            const nom = nomExport(p);
            KCM_EXPORT.telecharger(KCM_EXPORT.excel(await classeurExcel(p)), `${nom}.xlsx`);
        } catch (e) {
            alert(`Export Excel impossible (${e.message || e}).`);
        } finally {
            bouton.disabled = false;
        }
    }

    // PDF : mise en page A4 (kpi.css, « kpi-impression »), puis fenêtre d'impression
    // du navigateur, où l'on choisit « Enregistrer au format PDF ».
    let finImpression = null;
    function preparerImpression() {
        if (finImpression) finImpression();
        cacherBulle();
        const titre = document.title, haut = window.scrollY;
        const fermes = [...contenu.querySelectorAll('details:not([open])')];
        document.title = nomExport(periodeCourante());
        fermes.forEach(d => { d.open = true; });
        document.body.classList.add('kpi-impression');
        dessinerGraphiques();
        finImpression = () => {
            finImpression = null;
            document.title = titre;
            fermes.forEach(d => { d.open = false; });
            document.body.classList.remove('kpi-impression');
            dessinerGraphiques();
            window.scrollTo(0, haut);
        };
    }
    window.addEventListener('afterprint', () => { if (finImpression) finImpression(); });
    // Secours si le navigateur ne signale pas la fin de l'impression.
    document.addEventListener('pointerdown', () => { if (finImpression) finImpression(); });
    function exporterPdf() {
        preparerImpression();
        window.print();
    }

    // ------------------------------------------------------------ squelette et navigation
    // Deux onglets : le tableau de bord (période et club au choix) et la saisie
    // des objectifs et prospects (par mois).
    vue.innerHTML = `
        <div class="kpi-barre" role="tablist" aria-label="Vues KPI">
            <button type="button" role="tab" data-kv="tableau">Tableau de bord</button>
            <button type="button" role="tab" data-kv="saisie">Saisie</button>
        </div>
        <div class="kpi-filtres">
            <div class="kpi-choix kpi-choix-periode" role="group" aria-label="Période">
                <button type="button" data-periode="semaine">Semaine</button>
                <button type="button" data-periode="mois">Mois</button>
                <button type="button" data-periode="annee">Année</button>
                <button type="button" data-periode="libre">Période</button>
            </div>
            <div class="kpi-dates" style="display:none">
                <input type="date" data-date="du" aria-label="Du">
                <span>au</span>
                <input type="date" data-date="au" aria-label="Au">
            </div>
            <div class="kpi-nav">
                <button type="button" data-pas="-1" aria-label="Période précédente">‹</button>
                <span class="kpi-periode" aria-live="polite"></span>
                <button type="button" data-pas="1" aria-label="Période suivante">›</button>
            </div>
            <button type="button" class="kpi-rafraichir" aria-label="Recharger les chiffres" title="Recharger">↻</button>
        </div>
        <div class="kpi-choix kpi-choix-club" role="group" aria-label="Club">
            ${TOUS.map(cl => `<button type="button" data-club="${esc(cl.cle)}"><i class="kpi-pastille" style="background:${cl.couleur}"></i>${esc(cl.court)}</button>`).join('')}
        </div>
        <div class="kpi-contenu" style="display:flex;flex-direction:column;gap:10px"></div>`;
    const contenu = vue.querySelector('.kpi-contenu');
    const libPeriode = vue.querySelector('.kpi-periode');
    const choixPeriode = vue.querySelector('.kpi-choix-periode');
    const choixClub = vue.querySelector('.kpi-choix-club');
    const navPeriode = vue.querySelector('.kpi-nav');
    const choixDates = vue.querySelector('.kpi-dates');
    const champsDate = [...choixDates.querySelectorAll('input')];

    // Période réellement naviguée : la saisie se fait toujours par mois.
    const typePeriode = () => etat.vue === 'saisie' ? 'mois' : etat.periode;
    function majFiltres() {
        if (!etat.semaine) etat.semaine = lundiDe(aujourdHui());
        vue.querySelectorAll('[data-kv]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kv === etat.vue)));
        const t = typePeriode();
        // Les objectifs se saisissent jusqu'à un an à l'avance ; le tableau de bord s'arrête à aujourd'hui.
        const dernierMois = etat.vue === 'saisie' ? decalerMois(moisCourant(), 12) : moisCourant();
        if (etat.mois > dernierMois) etat.mois = dernierMois;
        if (etat.semaine > lundiDe(aujourdHui())) etat.semaine = lundiDe(aujourdHui());
        if (etat.annee > anneeCourante()) etat.annee = anneeCourante();
        navPeriode.style.display = t === 'libre' ? 'none' : '';
        choixDates.style.display = t === 'libre' ? '' : 'none';
        if (t === 'libre') {
            champsDate.forEach(c => {
                c.min = PREMIER_JOUR;
                c.max = aujourdHui();
                if (c.value !== etat[c.dataset.date]) c.value = etat[c.dataset.date];
            });
        }
        if (t === 'semaine') {
            const fin = decalerJour(etat.semaine, 6);
            libPeriode.textContent = `${libJour(etat.semaine)} → ${libJour(fin)} ${fin.slice(0, 4)}`;
        } else {
            libPeriode.textContent = t === 'mois' ? libMois(etat.mois).replace(/^./, s => s.toUpperCase()) : String(etat.annee);
        }
        const [prec, suiv] = vue.querySelectorAll('[data-pas]');
        prec.disabled = t === 'semaine' ? etat.semaine <= PREMIERE_SEMAINE : t === 'mois' ? etat.mois <= PREMIER_MOIS : etat.annee <= Number(PREMIER_MOIS.slice(0, 4));
        suiv.disabled = t === 'semaine' ? etat.semaine >= lundiDe(aujourdHui()) : t === 'mois' ? etat.mois >= dernierMois : etat.annee >= anneeCourante();
        choixPeriode.style.display = etat.vue === 'saisie' ? 'none' : '';
        choixClub.style.display = etat.vue === 'saisie' ? 'none' : '';
        choixPeriode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.periode === etat.periode)));
        choixClub.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.club === etat.club)));
    }

    async function afficher() {
        if (!P.code()) return;          // écran du code affiché : rien à charger
        majFiltres();
        const n = ++numeroRendu;
        graphiques = new Map();
        cacherBulle();
        contenu.innerHTML = '<div class="card kpi-chargement">Chargement des KPI…</div>';
        try {
            const html = await (etat.vue === 'saisie' ? vueSaisie() : vueTableau());
            if (n !== numeroRendu) return;
            contenu.innerHTML = html;
            dessinerGraphiques();
        } catch (e) {
            if (n !== numeroRendu) return;
            contenu.innerHTML = `<div class="card"><p class="kpi-erreur">Impossible de charger les KPI (${esc(e.message || e)}).</p>
                <button type="button" class="kpi-bouton" data-reessayer>Réessayer</button></div>`;
        }
    }

    // Changement de type de période : on garde le même moment.
    function changerPeriode(type) {
        if (type === etat.periode) return;
        const auj = aujourdHui();
        // Jour de référence de la période actuelle (sa fin, sans dépasser aujourd'hui).
        const fin = etat.periode === 'libre' ? etat.au : etat.periode === 'semaine' ? decalerJour(etat.semaine, 6)
            : etat.periode === 'mois' ? `${etat.mois}-${pad(joursDansMois(etat.mois))}` : `${etat.annee}-12-31`;
        const ref = fin < auj ? fin : auj;
        if (type === 'libre') {
            const debut = etat.periode === 'semaine' ? etat.semaine : etat.periode === 'mois' ? `${etat.mois}-01` : `${etat.annee}-01-01`;
            etat.du = debut < PREMIER_JOUR ? PREMIER_JOUR : debut;
            etat.au = ref;
        }
        etat.periode = type;
        etat.semaine = lundiDe(ref);
        etat.mois = ref.slice(0, 7);
        etat.annee = Number(ref.slice(0, 4));
    }

    vue.addEventListener('click', e => {
        const t = e.target.closest && e.target.closest('button, tr[data-fiche], [data-club]');
        if (!t || !vue.contains(t)) return;
        if (t.dataset.export === 'excel') { exporterExcel(t); return; }
        if (t.dataset.export === 'pdf') { exporterPdf(); return; }
        if (t.dataset.kv) { etat.vue = t.dataset.kv; afficher(); return; }
        if (t.dataset.periode) { changerPeriode(t.dataset.periode); afficher(); return; }
        if (t.dataset.club) { etat.club = etat.club === t.dataset.club && t.closest('.kpi-contenu') ? 'RESEAU' : t.dataset.club; afficher(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        if (t.dataset.pas) {
            const pas = Number(t.dataset.pas);
            const type = typePeriode();
            if (type === 'semaine') {
                etat.semaine = decalerJour(etat.semaine, 7 * pas);
                const f = decalerJour(etat.semaine, 6) < aujourdHui() ? decalerJour(etat.semaine, 6) : aujourdHui();
                etat.mois = f.slice(0, 7);
                etat.annee = Number(f.slice(0, 4));
            } else if (type === 'mois') {
                etat.mois = decalerMois(etat.mois, pas);
                etat.annee = Number(etat.mois.slice(0, 4));
                const f = `${etat.mois}-${pad(joursDansMois(etat.mois))}`;
                etat.semaine = lundiDe(f < aujourdHui() ? f : aujourdHui());
            } else {
                etat.annee += pas;
                etat.mois = etat.annee === anneeCourante() ? moisCourant() : `${etat.annee}-12`;
                etat.semaine = lundiDe(etat.annee === anneeCourante() ? aujourdHui() : `${etat.annee}-12-31`);
            }
            afficher();
            return;
        }
        if (t.classList.contains('kpi-rafraichir') || t.hasAttribute('data-reessayer')) {
            cacheAnnees.clear(); cacheMois.clear(); cacheBase = null; cacheFreq.clear();
            afficher();
            return;
        }
        if (t.dataset.fiche && etat.club !== 'RESEAU') P.ouvrirFiche(etat.club, t.dataset.fiche);
    });
    // Dates d'une période libre. Une date hors limites (année en cours de frappe,
    // par exemple) est ignorée, puis remise en quittant le champ.
    champsDate.forEach(c => {
        c.addEventListener('change', () => {
            const v = c.value, k = c.dataset.date;
            if (!v || v < PREMIER_JOUR || v > aujourdHui() || v === etat[k]) return;
            etat[k] = v;
            if (etat.du > etat.au) etat[k === 'du' ? 'au' : 'du'] = v;
            etat.mois = etat.au.slice(0, 7);
            etat.annee = Number(etat.au.slice(0, 4));
            etat.semaine = lundiDe(etat.au);
            afficher();
        });
        c.addEventListener('blur', () => { c.value = etat[c.dataset.date]; });
    });
    vue.addEventListener('submit', e => {
        const form = e.target.closest && e.target.closest('form.kpi-saisie');
        if (!form) return;
        e.preventDefault();
        enregistrerSaisie(form);
    });

    let affiche = document.body.classList.contains('kpi-actif');     // onglet ouvert au départ
    document.addEventListener('kcm-vue', e => {
        const visible = e.detail === 'view-kpi';
        if (visible && !affiche) afficher();
        affiche = visible;
        if (!visible) cacherBulle();
    });
    // Connexion : tableau de bord du réseau, mois en cours.
    document.addEventListener('kcm-deverrouille', () => {
        Object.assign(etat, { vue: 'tableau', periode: 'mois', mois: moisCourant(), annee: anneeCourante(), semaine: null, club: 'RESEAU' });
        if (affiche) afficher();
    });
    let attente = null;
    window.addEventListener('resize', () => {
        clearTimeout(attente);
        attente = setTimeout(() => { if (affiche) dessinerGraphiques(); }, 200);
    });
    if (affiche) afficher();
})();
