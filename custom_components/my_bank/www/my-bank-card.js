/**
 * My Bank card — thin UI over the my_bank services, which relay My Bank API.
 * No business rule here (balances, transfer legs, the deletion lock on
 * reconciled transactions, tree rules all live in the API): every read and write is a
 * my_bank.* service call. Configurable per instance via `sections`.
 */

// --- Traduction ---------------------------------------------------------------------------------
// Le texte français sert de clé : chaque langue prise en charge utilise son dictionnaire ; les autres reçoivent l'anglais.
// « {nom} » dans un texte est remplacé par vars.nom. Un contexte après « | » distingue deux
// sens d'un même mot (« Saisie|vue ») et n'est jamais affiché. Dictionnaires : I18N, en fin de fichier.
let LANG = "fr";
let LOCALE = "fr-FR";
let DATE_LOCALE = "fr-FR";
// Correspondance du réglage HA « Format de date » (profil utilisateur, indépendant de la langue)
// vers une locale qui force cet ordre jour/mois/année avec Intl : en-GB → JJ/MM/AAAA, en-US →
// MM/JJ/AAAA, en-CA → AAAA-MM-JJ. "language"/"system" (ou absent) laisse DATE_LOCALE suivre LOCALE.
const DATE_FORMAT_LOCALE = { DMY: "en-GB", MDY: "en-US", YMD: "en-CA" };

function setLanguage(hass) {
  const lang = (hass && ((hass.locale && hass.locale.language) || hass.language))
    || document.documentElement.lang || navigator.language || "fr";
  LANG = lang.slice(0, 2).toLowerCase();
  // hass ne fournit qu'une langue nue ("en", "nl"...), sans région : Intl la résoudrait en
  // locale par défaut (ex. en-US, jj/mm vs mm/jj) au lieu de celle réellement voulue par
  // l'utilisateur. La locale du navigateur, elle, porte la région (ex. fr-BE, nl-BE) ; on la
  // préfère pour le format des dates/nombres dès qu'elle correspond à la même langue. Mais le
  // navigateur peut aussi être réglé dans une langue sans région (ex. Windows en anglais avec une
  // région Belgique) : dans ce cas, seul le réglage explicite de HA (ci-dessous) peut corriger l'ordre.
  const browserLocale = navigator.language || lang;
  const locale = browserLocale.slice(0, 2).toLowerCase() === LANG ? browserLocale : lang;
  LOCALE = locale;
  NUMBER = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Le réglage « Format de date » du profil HA (hass.locale.date_format : DMY/MDY/YMD, ou
  // language/system pour suivre la langue) est explicite et prioritaire sur toute déduction à
  // partir de la langue ou du navigateur — c'est le seul endroit où l'utilisateur peut forcer
  // l'ordre jour/mois/année quand ni HA ni le navigateur ne la devinent correctement.
  const dateFormat = hass && hass.locale && hass.locale.date_format;
  DATE_LOCALE = DATE_FORMAT_LOCALE[dateFormat] || LOCALE;
}

function t(text, vars) {
  const source = text.includes("|") ? text.slice(0, text.indexOf("|")) : text;
  let out = LANG === "fr" ? source : (I18N[LANG] && I18N[LANG][text]) || I18N.en[text] || source;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}

// Libellés traduits à la lecture : la langue n'est connue qu'à l'arrivée de `hass`, après le chargement du module.
function translated(map) {
  const out = {};
  for (const [k, v] of Object.entries(map)) Object.defineProperty(out, k, { enumerable: true, get: () => t(v) });
  return out;
}

const SECTION_DEFS = [
  { key: "dashboard", get label() { return t("Tableau de bord"); } },
  { key: "transactions", get label() { return t("Opérations"); } },
  { key: "accounts", get label() { return t("Comptes"); } },
  { key: "categories", get label() { return t("Rubriques"); } },
  { key: "tags", get label() { return t("Classes"); } }, // clé historique conservée pour les cartes déjà configurées
  { key: "payees", get label() { return t("Tiers"); } },
  { key: "budgets", get label() { return t("Budgets"); } },
  { key: "recurrences", get label() { return t("Échéancier"); } },
  { key: "shares", get label() { return t("Partages"); } }, // comptes partagés, indépendants des comptes bancaires
  { key: "help", get label() { return t("Aide"); } },
];

const ACCOUNT_KINDS = translated({ checking: "Courant", savings: "Épargne", card: "Carte", cash: "Espèces", other: "Autre" });
const CATEGORY_KINDS = translated({ expense: "Dépense", income: "Recette", savings: "Épargne" });
const KIND_TITLES = translated({ income: "Recettes", expense: "Dépenses", savings: "Épargne" });
const COLLAPSE_KEY = "my-bank-budget-collapsed";
const BUDGET_CARD_COLLAPSE_KEY = "my-bank-budget-card-collapsed"; // carte Budget simple
// one : tous les 1 ; many : tous les N ({n}) ; plural : unité d'une durée.
const UNITS = {
  day: translated({ one: "Tous les jours", many: "Tous les {n} jours", plural: "jour(s)" }),
  week: translated({ one: "Toutes les semaines", many: "Toutes les {n} semaines", plural: "semaine(s)" }),
  month: translated({ one: "Tous les mois", many: "Tous les {n} mois", plural: "mois" }),
  quarter: translated({ one: "Tous les trimestres", many: "Tous les {n} trimestres", plural: "trimestre(s)" }),
  year: translated({ one: "Tous les ans", many: "Tous les {n} ans", plural: "an(s)" }),
};
const RANGES = [
  { key: "month", get label() { return t("Mois en cours et à venir"); } },
  { key: "month_strict", get label() { return t("Mois en cours strict"); } }, // borne « Au » au dernier jour du mois
  { key: "previous", get label() { return t("Mois précédent"); } },
  { key: "3months", get label() { return t("3 derniers mois"); } },
  { key: "12months", get label() { return t("12 derniers mois"); } },
  { key: "year", get label() { return t("Année en cours"); } },
  { key: "all", get label() { return t("Toutes les dates"); } }, // aucune borne : tout l'historique du compte
  { key: "custom", get label() { return t("Plage de dates…"); } },
];
const MAX_INSTALLMENTS = 400; // limite de l'API pour un échéancier (plus de 30 ans de mensualités)
const STEP_MONTHS = { month: 1, quarter: 3, year: 12 };
const TERM_DAYS = 30; // prévenir quand la dernière échéance d'une planification tombe dans ce délai (= « À venir (30 jours) »)
const TERM_DISMISS_KEY = "my-bank-term-dismissed";
const SCHED_GROUP_KEY = "my-bank-schedules-grouped"; // échéancier regroupé par rubrique (défaut : oui)
const DUE_BANNER_MAX = 5; // opérations à payer listées dans le bandeau du volet Opérations
const TERM_REFRESH_MS = 5 * 60 * 1000;
const NAV_KEY = "myBankCard"; // clé de la carte dans history.state (bouton Retour du navigateur)

// Niveau d'accès de l'utilisateur connecté (none / read / write, options de l'intégration), demandé une fois par
// connexion et partagé par toutes les cartes : sans accès, un message clair au lieu d'une série d'appels refusés.
const ACCESS = new WeakMap();
function myBankAccess(hass) {
  const conn = hass.connection;
  if (!ACCESS.has(conn)) {
    ACCESS.set(conn, conn
      .sendMessagePromise({ type: "call_service", domain: "my_bank", service: "get_access", service_data: {}, return_response: true })
      // en cas d'échec (intégration non chargée…) : laisser passer, l'appel suivant affichera la vraie erreur
      .then((res) => (res && res.response && res.response.level) || "write", () => { ACCESS.delete(conn); return "write"; }));
  }
  return ACCESS.get(conn);
}

// Opérations à payer (décision 027) : non pointées, date limite dépassée (« overdue », rouge) ou dans le délai
// d'alerte réglé dans les options de l'intégration (« soon », orange). Lues une fois pour toutes les cartes de la
// connexion, relues après toute écriture d'une carte ou au bout de DUE_REFRESH_MS. null si le service est indisponible.
const DUE = new WeakMap();
const DUE_REFRESH_MS = 5 * 60 * 1000;
function myBankDue(hass) {
  const conn = hass.connection;
  const cached = DUE.get(conn);
  if (cached && Date.now() - cached.at < DUE_REFRESH_MS) return cached.promise;
  const promise = conn
    .sendMessagePromise({ type: "call_service", domain: "my_bank", service: "list_due_transactions", service_data: {}, return_response: true })
    .then((res) => (res && res.response) || null, () => { DUE.delete(conn); return null; });
  DUE.set(conn, { at: Date.now(), promise });
  return promise;
}

// Profils (décision 028) : jeux séparés de comptes, rubriques, classes et tiers, gérés dans les options de
// l'intégration. Lus pour toutes les cartes de la connexion, relus au bout de PROFILES_REFRESH_MS (un profil ajouté
// dans les options apparaît sans recharger la page). [] si le service est indisponible (intégration plus ancienne).
// Un échec passager (connexion perdue, HA qui redémarre) n'est jamais gardé : la dernière liste lue reste valable,
// sinon la carte croirait n'avoir qu'un profil et mélangerait les données de tous les profils.
const PROFILES = new WeakMap();
const PROFILES_LAST = new WeakMap(); // dernière liste lue avec succès, par connexion
const PROFILES_WATCHED = new WeakSet(); // connexions dont la reconnexion est suivie
const PROFILES_REFRESH_MS = 60 * 1000;
const PROFILE_KEY = "my-bank-profile"; // profil affiché, choisi dans ce navigateur
const PROFILE_CHANGES = new EventTarget(); // un autre profil vient d'être choisi dans une carte de la page
const PROFILES_STALE = new EventTarget(); // connexion rétablie : profils à relire par chaque carte
// Services filtrés (lectures) ou rattachés (créations) au profil affiché ; jamais quand un compte est précisé.
const PROFILE_SCOPED = new Set([
  "list_accounts", "list_categories", "list_classes", "list_payees", "search_transactions", "list_schedules",
  "list_upcoming_occurrences", "list_budgets", "create_account", "create_category", "create_class", "create_payee",
]);
function myBankProfiles(hass) {
  const conn = hass.connection;
  if (!PROFILES_WATCHED.has(conn) && typeof conn.addEventListener === "function") {
    PROFILES_WATCHED.add(conn);
    conn.addEventListener("ready", () => {
      PROFILES.delete(conn);
      DUE.delete(conn);
      PERIODS.delete(conn);
      PROFILES_STALE.dispatchEvent(new Event("stale"));
    });
  }
  const cached = PROFILES.get(conn);
  if (cached && Date.now() - cached.at < PROFILES_REFRESH_MS) return cached.promise;
  const entry = { at: Date.now() };
  entry.promise = conn
    .sendMessagePromise({ type: "call_service", domain: "my_bank", service: "list_profiles", service_data: {}, return_response: true })
    .then(
      (res) => {
        const items = (res && res.response && res.response.items) || [];
        PROFILES_LAST.set(conn, items);
        return items;
      },
      () => {
        if (PROFILES.get(conn) === entry) PROFILES.delete(conn); // relu à la prochaine demande
        return PROFILES_LAST.get(conn) || [];
      },
    );
  PROFILES.set(conn, entry);
  return entry.promise;
}

// Périodes (décision 031) : un « mois » peut commencer un autre jour que le 1er (jour de paie). Une règle par profil et
// des dates propres à certains mois, réglées depuis la carte, lues une fois pour toutes les cartes de la connexion.
// Le calcul des bornes est le même que celui de l'API (periods.py). Service indisponible : mois du calendrier.
const CALENDAR_RULE = { profile_id: null, start_day: 1, previous_month: true, starts: new Map() };
const PERIODS = new WeakMap();
const PERIODS_LAST = new WeakMap(); // dernières règles lues avec succès, par connexion (échec passager)
const PERIODS_REFRESH_MS = 5 * 60 * 1000;
const PERIOD_CHANGES = new EventTarget(); // un début de mois vient de changer : toutes les cartes sont à redessiner
function myBankPeriods(hass) {
  const conn = hass.connection;
  const cached = PERIODS.get(conn);
  if (cached && Date.now() - cached.at < PERIODS_REFRESH_MS) return cached.promise;
  const entry = { at: Date.now() };
  entry.promise = conn
    .sendMessagePromise({ type: "call_service", domain: "my_bank", service: "list_periods", service_data: {}, return_response: true })
    .then(
      (res) => {
        const items = (res && res.response && res.response.items) || [];
        const rules = new Map(items.map((p) => [p.profile_id, { ...p, starts: new Map(p.starts.map((x) => [x.month, x.start])) }]));
        PERIODS_LAST.set(conn, rules);
        return rules;
      },
      () => {
        if (PERIODS.get(conn) === entry) PERIODS.delete(conn);
        return PERIODS_LAST.get(conn) || new Map();
      },
    );
  PERIODS.set(conn, entry);
  return entry.promise;
}

// Début d'un mois ("2027-01") donné par la seule règle ; jour absent du mois (31, 30, 29) : son dernier jour.
function ruleStart(rule, ym) {
  if (rule.start_day === 1) return `${ym}-01`;
  const [y, m] = (rule.previous_month ? addMonths(ym, -1) : ym).split("-").map(Number);
  return isoDate(new Date(y, m - 1, Math.min(rule.start_day, new Date(y, m, 0).getDate())));
}

function periodStart(rule, ym) {
  return rule.starts.get(ym) || ruleStart(rule, ym);
}

// Dernier jour compris : la veille du début du mois suivant.
function periodEnd(rule, ym) {
  const [y, m, d] = periodStart(rule, addMonths(ym, 1)).split("-").map(Number);
  return isoDate(new Date(y, m - 1, d - 1));
}

// Mois dont la période contient une date. Un début tombe dans le mois même ou celui d'avant, une fin au plus tard dans le mois.
function periodMonth(rule, iso) {
  const ym = iso.slice(0, 7);
  if (rule.start_day === 1 && !rule.starts.size) return ym;
  for (const n of [1, 0, -1]) {
    const m = addMonths(ym, n);
    if (periodStart(rule, m) <= iso) return m;
  }
  return addMonths(ym, -2);
}

// " (18 déc. – 24 janv.)" pour un mois qui ne suit pas le calendrier, "" sinon.
function periodDates(rule, ym) {
  const start = periodStart(rule, ym);
  const end = periodEnd(rule, ym);
  const [y, m] = ym.split("-").map(Number);
  return start === `${ym}-01` && end === isoDate(new Date(y, m, 0)) ? "" : ` (${axisDate(start)} – ${axisDate(end)})`;
}

// Mois auquel une date servirait de début : celui dont le début prévu par la règle en est le plus proche.
function nearestPeriod(rule, iso) {
  const gap = (ym) => Math.abs(new Date(ruleStart(rule, ym)) - new Date(iso));
  return [1, 0, -1].map((n) => addMonths(iso.slice(0, 7), n)).reduce((a, b) => (gap(b) < gap(a) ? b : a));
}

function budgetCovers(b, ym) {
  return b.start_month.slice(0, 7) <= ym && b.end_month.slice(0, 7) >= ym;
}

// Profil affiché : celui choisi dans ce navigateur s'il existe encore, sinon le premier (profil par défaut).
// null avec un seul profil : aucun filtre, la carte se comporte exactement comme avant les profils.
function activeProfileId(profiles) {
  if (profiles.length < 2) return null;
  let stored = null;
  try { stored = Number(window.localStorage.getItem(PROFILE_KEY)); } catch (e) { /* stockage indisponible */ }
  return (profiles.find((p) => p.id === stored) || profiles[0]).id;
}

// Ce qui, dans la liste des profils, change l'affichage (ajout, suppression, renommage, ordre).
function profilesSignature(profiles) {
  return profiles.map((p) => `${p.id}:${p.name}`).join("|");
}

// Carte de nouveau affichée (retour sur le tableau de bord, par exemple depuis les options de l'intégration) :
// profils relus — une fois pour toutes les cartes qui se rattachent ensemble — et carte redessinée s'ils ont changé.
async function refreshProfilesOnReturn(card) {
  if (!card._hass || card._profilesSig === undefined) return;
  const conn = card._hass.connection;
  const cached = PROFILES.get(conn);
  if (cached && Date.now() - cached.at > 2000) PROFILES.delete(conn);
  if (profilesSignature(await myBankProfiles(card._hass)) !== card._profilesSig) card._renderActive(true);
}

function chooseProfile(id) {
  try { window.localStorage.setItem(PROFILE_KEY, String(id)); } catch (e) { /* stockage indisponible */ }
  PROFILE_CHANGES.dispatchEvent(new Event("changed"));
}

// Statut d'une opération d'après sa date limite : "overdue", "soon" ou null (pas de date limite, pointée, ou lointaine).
function dueStatus(tx, due) {
  if (!due || !tx.due_date || tx.state >= 1) return null;
  if (tx.due_date < due.today) return "overdue";
  const [y, m, d] = due.today.split("-").map(Number);
  return tx.due_date <= isoDate(new Date(y, m - 1, d + due.warning_days)) ? "soon" : null;
}

// Badge « Impayée » / « À payer » d'une ligne d'opération ("" sans statut).
function dueBadgeHtml(due) {
  return due ? `<span class="due-badge ${due}">${due === "overdue" ? t("Impayée") : t("À payer")}</span>` : "";
}

// Résumé des opérations à payer d'un compte (carte Soldes, tuiles du tableau de bord) : une ligne rouge pour les
// impayées, une orange pour celles à payer bientôt ; montants signés, comme dans la liste des opérations.
function dueSummaryHtml(due, accountId, currency) {
  if (!due) return "";
  const own = due.items.filter((x) => x.account_id === accountId);
  const lines = ["overdue", "soon"].map((status) => {
    const list = own.filter((x) => x.status === status);
    if (!list.length) return "";
    const total = list.reduce((sum, x) => sum + Math.round(Number(x.amount) * 100), 0) / 100;
    const vars = { n: list.length, amount: fmtMoney(total, currency), days: due.warning_days };
    const text = status === "overdue"
      ? t("{n} opération(s) impayée(s), date limite dépassée : {amount}", vars)
      : due.warning_days === 0
        ? t("{n} opération(s) à payer aujourd'hui : {amount}", vars)
        : t("{n} opération(s) à payer dans les {days} jours : {amount}", vars);
    return `<div class="due-alert ${status}"><span>${status === "overdue" ? "⚠" : "⏰"} ${text}</span></div>`;
  }).join("");
  return lines && `<div class="due-sum">${lines}</div>`;
}

// Prévient les cartes de la page qu'une donnée a changé (la carte de solde ne lit plus de capteur).
const CHANGES = new EventTarget();
let changeTimer = null;
function notifyChange() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => CHANGES.dispatchEvent(new Event("changed")), 500);
}

// Planifications à durée finie dont la dernière échéance tombe dans les TERM_DAYS jours (ou est en retard) :
// toutes leurs échéances restantes figurent dans les échéances à venir de la période. Triées par date de fin.
function endingSchedules(schedules, upcoming) {
  return schedules
    .filter((s) => s.active && s.remaining > 0)
    .map((s) => {
      const own = upcoming.filter((o) => o.schedule_id === s.id);
      return own.length === s.remaining ? { schedule: s, last: own[own.length - 1] } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.last.date.localeCompare(b.last.date));
}

// « aujourd'hui », « demain », « dans 12 jours », « en retard ».
function daysFromToday(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (days < 0) return t("en retard");
  if (days === 0) return t("aujourd'hui");
  return days === 1 ? t("demain") : t("dans {n} jours", { n: days });
}

// Date de l'échéance n° rank, comme l'API : jours et semaines ajoutés ; mois ramenés au dernier jour si besoin (31 → 30, 28/29).
function occurrenceDate(start, unit, every, rank) {
  const [y, m, d] = start.split("-").map(Number);
  const steps = (rank - 1) * every;
  if (unit === "day") return isoDate(new Date(y, m - 1, d + steps));
  if (unit === "week") return isoDate(new Date(y, m - 1, d + 7 * steps));
  const first = new Date(y, m - 1 + steps * STEP_MONTHS[unit], 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return isoDate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)));
}

// Décale `date` de l'écart entre `from` et `to` : en mois s'ils tombent le même jour du mois (1er juin → 1er septembre),
// sinon en jours. Sert à repousser les échéances qui suivent celle dont on change la date.
function shiftDate(date, from, to) {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const [y, m, d] = date.split("-").map(Number);
  if (fd === td) {
    const first = new Date(y, m - 1 + (ty - fy) * 12 + (tm - fm), 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return isoDate(new Date(first.getFullYear(), first.getMonth(), Math.min(d, last)));
  }
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
  return isoDate(new Date(y, m - 1, d + days));
}

// Première échéance dont la date précède celle de la précédente ({ rank, date }), ou undefined.
function misorderedDate(list) {
  return list.find((o, i) => i > 0 && o.date < list[i - 1].date);
}

const TX_FILTERS = {
  type: "", min: "", max: "", payee: "", category: "", sub: true, class: "", method: "",
  pointed: "", reconciled: "", number: "", text: "",
};
const TX_FILTERS_DEFAULT_KEY = "my-bank-tx-filters-default"; // critères enregistrés comme vue par défaut des opérations

const STYLE = `
  :host { display: block; width: 100%; box-sizing: border-box; }
  ha-card { display: block; width: 100%; box-sizing: border-box; padding: 16px; overflow: hidden; }
  .body { width: 100%; box-sizing: border-box; }
  .table-wrap { width: 100%; overflow-x: auto; }
  .tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 12px; border-bottom: 1px solid var(--divider-color); }
  .tabs button {
    background: none; border: none; cursor: pointer; padding: 10px 14px; min-height: 44px;
    color: var(--primary-text-color); font-size: 14px; border-bottom: 2px solid transparent;
  }
  .tabs button.active { border-bottom-color: var(--primary-color); color: var(--primary-color); font-weight: 500; }
  .profiles { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .profiles button {
    cursor: pointer; padding: 6px 16px; min-height: 36px; border-radius: 18px; font-size: 14px;
    border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color);
  }
  .profiles button.active { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); font-weight: 500; }
  .tab-badge {
    display: inline-block; min-width: 18px; padding: 0 5px; margin-left: 4px; border-radius: 9px; box-sizing: border-box;
    font-size: 11px; line-height: 18px; text-align: center; background: var(--warning-color, #ffa600); color: var(--text-primary-color, #fff);
  }
  .term-alert {
    display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-bottom: 8px; padding: 2px 4px 2px 12px;
    border-left: 4px solid var(--warning-color, #ffa600); border-radius: 4px; font-size: 14px;
    background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.15);
  }
  .term-alert span { flex: 1 1 220px; padding: 6px 0; }
  .term-alert button { background: none; border: none; cursor: pointer; min-width: 44px; min-height: 44px; font-size: 14px; color: var(--primary-color); }
  .term-alert button.term-hide { color: var(--secondary-text-color); font-size: 16px; }
  .due-alert {
    display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-bottom: 8px; padding: 2px 4px 2px 12px;
    border-radius: 4px; font-size: 14px;
  }
  .due-alert span { flex: 1 1 220px; padding: 6px 0; }
  .due-sum { margin-top: 8px; }
  .due-sum .due-alert:last-child { margin-bottom: 0; }
  .due-alert.overdue { border-left: 4px solid var(--error-color, #db4437); background: rgba(var(--rgb-error-color, 219, 68, 55), 0.15); }
  .due-alert.soon { border-left: 4px solid var(--warning-color, #ffa600); background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.15); }
  .due-alert button { background: none; border: none; cursor: pointer; min-height: 44px; font-size: 14px; color: var(--primary-color); }
  .due-badge { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 9px; font-size: 11px; line-height: 18px; color: #fff; vertical-align: 1px; }
  .due-badge.overdue { background: var(--error-color, #db4437); }
  .due-badge.soon { background: var(--warning-color, #ffa600); }
  .tx-row.due-overdue { border-left: 4px solid var(--error-color, #db4437); }
  .tx-row.due-soon { border-left: 4px solid var(--warning-color, #ffa600); }
  form.entity-form .f-off { display: none !important; }
  .ok-msg { margin-bottom: 8px; padding: 10px 12px; border-radius: 4px; font-size: 14px;
    border-left: 4px solid var(--success-color, #43a047); background: rgba(var(--rgb-success-color, 67, 160, 71), 0.15); }
  .share-row { cursor: pointer; }
  .share-go { font-size: 22px; color: var(--secondary-text-color); padding: 0 4px; }
  .share-head { margin-bottom: 8px; }
  .share-name { font-size: 18px; font-weight: 500; }
  .share-nextpayer { margin: 8px 0; padding: 10px 12px; border-radius: 8px; font-size: 15px;
    background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.1); border-left: 4px solid var(--primary-color); }
  .share-closed { margin: 8px 0; padding: 10px 12px; border-radius: 8px; font-size: 15px; background: var(--secondary-background-color); }
  .share-transfer { display: flex; justify-content: space-between; gap: 8px; padding: 10px 4px; font-size: 15px; border-bottom: 1px solid var(--divider-color); }
  .share-person { display: flex; gap: 6px; align-items: center; margin-top: 6px; }
  .share-person input { flex: 1; }
  .share-person button { background: none; border: none; cursor: pointer; font-size: 18px; min-width: 44px; min-height: 44px; color: var(--primary-text-color); }
  .share-person button:disabled { opacity: 0.3; cursor: not-allowed; }
  .share-actions { margin-top: 16px; }
  table.share-table td.pos { color: var(--success-color, #43a047); }
  table.share-table td.neg { color: var(--error-color, #db4437); }
  .badge.warn { background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.25); color: var(--primary-text-color); }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--divider-color); }
  th { color: var(--secondary-text-color); font-weight: 500; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tr.tree-branch td { background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.08); font-weight: 600; font-size: 15px; }
  td.actions { text-align: right; white-space: nowrap; }
  td.actions button, .tx-actions button, .split-row button.remove {
    background: none; border: none; cursor: pointer; font-size: 18px; min-width: 44px; min-height: 44px; padding: 4px;
    color: var(--primary-text-color);
  }
  .tx-actions button ha-icon { --mdc-icon-size: 20px; display: block; margin: auto; }
  .muted { color: var(--secondary-text-color); }
  .toolbar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; align-items: center; margin-bottom: 8px; }
  .toolbar input[type="search"] { flex: 1 1 160px; }
  .toolbar button, .tx-toolbar button, .form-actions button, button.secondary {
    background: var(--primary-color); color: var(--text-primary-color, #fff);
    border: none; border-radius: 4px; padding: 12px 20px; min-height: 44px; cursor: pointer; font-size: 14px;
  }
  .form-actions button.cancel, button.secondary { background: var(--secondary-background-color); color: var(--primary-text-color); }
  .loading, .error, .empty { color: var(--secondary-text-color); padding: 12px 0; }
  .error { color: var(--error-color, #db4437); }
  input, select {
    font-size: 14px; padding: 6px; min-height: 36px; box-sizing: border-box; border: 1px solid var(--divider-color);
    border-radius: 4px; background: var(--card-background-color); color: var(--primary-text-color);
  }
  form.entity-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; margin-top: 12px; padding: 12px; background: var(--secondary-background-color); border-radius: 8px; }
  form.entity-form label { display: flex; flex-direction: column; font-size: 12px; color: var(--secondary-text-color); gap: 2px; }
  form.entity-form .field-label { display: flex; align-items: center; gap: 4px; }
  form.entity-form label.check { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 14px; }
  form.entity-form label.check .hint { flex-basis: 100%; margin: 0; }
  /* Sans ça, la grille étire la cellule à la hauteur de la ligne (ex. un champ texte voisin plus
     haut) et la case, plus petite, reste collée en haut au lieu d'être centrée dans cet espace. */
  form.entity-form label.check:not(.check-aligned) { align-self: center; }
  /* Variante utilisée par les champs case-à-cocher génériques (_fieldHtml), mêlés dans la grille
     à des champs texte : même rythme vertical que ceux-ci (ligne de libellé, puis une ligne de la
     hauteur d'un input) pour que la case démarre au même niveau que ses voisins, au lieu de
     flotter plus haut dans sa cellule comme avec .check seule (ligne unique, étirée par défaut). */
  form.entity-form label.check-aligned { flex-direction: column; align-items: stretch; gap: 2px; }
  form.entity-form label.check-aligned .check-spacer { font-size: 12px; visibility: hidden; }
  form.entity-form label.check-aligned .check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 36px; font-size: 14px; }
  form.entity-form label.check-aligned .hint { flex-basis: auto; }
  /* la case hérite sinon des 36 px des champs (+ ses marges) : la ligne dépasserait la hauteur d'un champ */
  form.entity-form label.check-aligned .check-row input[type="checkbox"] { min-height: 0; margin: 0; }
  form.entity-form .field-help {
    background: none; border: 1px solid var(--divider-color); border-radius: 50%; cursor: pointer;
    width: 16px; height: 16px; padding: 0; font-size: 10px; line-height: 14px; color: var(--primary-color);
    flex-shrink: 0;
  }
  form.entity-form .field-help:hover { border-color: var(--primary-color); }
  form.entity-form .hint { display: none; margin: 0; }
  form.entity-form .hint.shown {
    display: block; position: fixed; z-index: 10; box-sizing: border-box; padding: 8px 10px;
    background: var(--card-background-color, #fff); color: var(--primary-text-color);
    border: 1px solid var(--divider-color); border-radius: 6px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    font-size: 12px; line-height: 1.4; font-weight: normal; white-space: normal; text-align: left;
  }
  form.entity-form input[readonly] { opacity: 0.55; cursor: not-allowed; background: var(--secondary-background-color); }
  tr.editing { display: none; }
  tr.form-row > td { padding: 4px 0 8px; }
  tr.form-row form.entity-form { margin-top: 0; outline: 2px solid var(--primary-color); outline-offset: -2px; }
  tr.flash > td { animation: flash 2s ease-out; }
  @keyframes flash { from { background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.25); } to { background: transparent; } }
  .form-actions, .full { grid-column: 1 / -1; }
  .lead-group { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
  form.entity-form .lead-group label.lead-days-field { flex-direction: row; align-items: center; gap: 6px; }
  .lead-group .lead-days-field input { width: 70px; }
  .form-actions { display: flex; gap: 8px; margin-top: 4px; flex-wrap: wrap; }
  .att-field { display: flex; flex-direction: column; gap: 4px; }
  .att-current { font-size: 12px; color: var(--secondary-text-color); }
  /* Notes : repliées par défaut (juste le libellé + un "+"), pour ne pas occuper une cellule entière
     la plupart du temps ; le "+" déplie une zone de texte sur toute la largeur du formulaire.
     display: flex en colonne (comme les autres champs, des <label>) : sinon, en simple bloc, la grille
     étire quand même la cellule à la hauteur de ses voisins mais le contenu (une seule ligne tant que
     la zone de texte est masquée) se retrouve mal calé dans cet espace au lieu de rester en haut. */
  /* Pas un <label> (le bouton + y serait cliqué avec le champ) : même présentation que les libellés des autres champs. */
  .notes-field { display: flex; flex-direction: column; gap: 2px; font-size: 12px; font-weight: normal; color: var(--secondary-text-color); }
  .notes-field.expanded { grid-column: 1 / -1; }
  /* Replié (pas de zone de texte) : comme une case à cocher alignée (label.check-aligned), un espace à la hauteur
     des libellés puis « Notes + » sur la ligne des champs, au niveau de « Pointée » / « Rapprochée ». */
  .notes-field:not(.expanded)::before { content: "\\00a0"; font-size: 12px; visibility: hidden; }
  .notes-field:not(.expanded) .field-label { min-height: 36px; font-size: 14px; gap: 8px; }
  .notes-field textarea {
    width: 100%; min-height: 60px; box-sizing: border-box; font: inherit; font-size: 14px; resize: vertical;
    border: 1px solid var(--divider-color); border-radius: 4px; background: var(--card-background-color); color: var(--primary-text-color); padding: 6px;
  }
  .notes-field textarea[hidden] { display: none; }
  .notes-toggle {
    background: none; border: 1px solid var(--secondary-text-color); border-radius: 50%; cursor: pointer;
    width: 16px; height: 16px; padding: 0; font-size: 11px; line-height: 14px; color: var(--secondary-text-color); flex-shrink: 0;
  }
  /* Hiérarchie du budget : liseré de couleur sur les rubriques qui ont des sous-rubriques (dépassement/objectif
     atteint), en plus du fond et du gras déjà appliqués par .tree-branch — pour repérer le statut sans lire le %. */
  tr.tree-branch.b-over > td:first-child { border-left: 3px solid var(--error-color, #db4437); }
  tr.tree-branch.b-good > td:first-child { border-left: 3px solid var(--success-color, #43a047); }
  .dashboard-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .balance-tile { background: var(--secondary-background-color); border-radius: 8px; padding: 12px; }
  .balance-tile .name { font-size: 14px; font-weight: 500; margin-bottom: 6px; }
  .balance-line { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--secondary-text-color); padding: 2px 0; }
  .balance-line strong { color: var(--primary-text-color); font-weight: 600; }
  .balance-line.main strong { font-size: 16px; }
  /* Pointé/Rapproché : une seule ligne secondaire compacte au lieu de deux lignes à poids égal avec le solde. */
  .balance-line.sub { display: block; font-size: 12px; }
  .balance-line.sub strong { font-size: 12px; font-weight: 500; }
  .tx-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
  .tx-summary {
    display: flex; gap: 16px; flex-wrap: wrap; align-items: baseline; font-size: 13px; color: var(--secondary-text-color);
    margin-top: 10px; margin-bottom: 8px; padding: 8px 12px; background: var(--secondary-background-color); border-radius: 8px;
  }
  .tx-summary strong { color: var(--primary-text-color); }
  .tx-summary .emph { font-size: 15px; color: var(--primary-text-color); }
  .tx-summary .emph strong { font-size: 18px; color: var(--primary-color); }
  .tx-summary-right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
  .tx-select-inline { display: flex; align-items: center; gap: 6px; padding-right: 10px; border-right: 1px solid var(--divider-color); font-size: 13px; }
  .tx-select-inline .tx-select-count { color: var(--secondary-text-color); }
  .tx-select-inline button {
    background: none; border: 1px solid var(--divider-color); border-radius: 4px; cursor: pointer;
    min-height: 32px; padding: 4px 8px; font-size: 12px; color: var(--primary-text-color);
  }
  .tx-select-inline .tx-bulk-edit:disabled { opacity: 0.5; cursor: not-allowed; }
  .tx-summary .tx-refresh, .tx-summary .tx-download {
    background: none; border: 1px solid var(--divider-color); border-radius: 50%;
    cursor: pointer; width: 39px; height: 39px; padding: 0; font-size: 18px; line-height: 36px;
    color: var(--primary-color); vertical-align: middle;
  }
  .tx-summary .tx-refresh:hover, .tx-summary .tx-download:hover { border-color: var(--primary-color); background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.12); }
  .month-sep {
    font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
    color: var(--primary-color); background: var(--secondary-background-color);
    padding: 6px 10px; border-radius: 4px; margin: 10px 0 4px;
  }
  .tx-row { border-bottom: 1px solid var(--divider-color); padding: 8px 4px; }
  .tx-row.future { opacity: 0.75; }
  .tx-row.alt { background: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.05); } /* une ligne sur deux, pour se repérer */
  .tx-main { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .tx-info { flex: 1 1 160px; min-width: 0; }
  .tx-desc { font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx-sub { font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx-right { display: flex; align-items: center; gap: 10px; margin-left: auto; flex-shrink: 0; }
  .tx-amounts { text-align: right; flex-shrink: 0; }
  .tx-amount { font-size: 14px; font-weight: 600; }
  .tx-amount.credit { color: var(--success-color, #43a047); }
  .tx-amount.debit { color: var(--error-color, #db4437); }
  .tx-balance { font-size: 11px; color: var(--secondary-text-color); }
  .tx-actions { display: flex; gap: 6px; flex-shrink: 0; }
  .att-slot { display: inline-flex; justify-content: flex-start; width: 44px; flex-shrink: 0; }
  .tx-actions button.tx-state { border: 1px solid var(--divider-color); border-radius: 4px; line-height: 1; opacity: 0.45; }
  .tx-actions button.tx-state.on { color: var(--primary-color); border-color: var(--primary-color); opacity: 1; }
  .tx-row.editing { display: none; }
  .tx-edit form.entity-form { margin: 4px 0 8px; outline: 2px solid var(--primary-color); outline-offset: -2px; }
  .tx-filters { margin-bottom: 8px; }
  .tx-filters form.entity-form { margin-top: 0; }
  .tx-count { font-size: 13px; color: var(--secondary-text-color); margin-bottom: 8px; }
  .tx-recon-btn.active, .periods-btn.active { background: var(--primary-color); color: var(--text-primary-color, #fff); }
  .tx-recon {
    display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 8px; padding: 8px 12px;
    background: var(--secondary-background-color); border-radius: 8px;
  }
  .tx-recon[hidden] { display: none; }
  .tx-recon label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--secondary-text-color); }
  .tx-recon input { width: 110px; }
  .tx-recon .recon-diff { font-size: 14px; font-weight: 600; }
  .tx-recon .recon-ok { color: var(--success-color, #43a047); }
  .tx-row.recon-match { border-left: 4px solid var(--warning-color, #ffa600); background: rgba(var(--rgb-warning-color, 255, 166, 0), 0.12); }
  .tx-row.recon-sign { border-left: 4px solid var(--error-color, #db4437); background: rgba(var(--rgb-error-color, 219, 68, 55), 0.12); }
  .tx-recon .recon-sign-hint { color: var(--error-color, #db4437); font-weight: 500; }
  .tx-recon .recon-adjust { padding: 6px 12px; min-height: 32px; margin-left: 8px; font-weight: 400; }
  .imp-panel { margin: 4px 0 12px; padding: 12px; border-left: 4px solid var(--primary-color); background: var(--secondary-background-color); border-radius: 8px; }
  .imp-panel form.entity-form { background: var(--card-background-color); }
  .imp-panel details { margin-top: 10px; }
  .imp-panel summary { cursor: pointer; font-size: 14px; font-weight: 500; padding: 6px 0; }
  .imp-labels { display: flex; flex-wrap: wrap; gap: 4px 14px; border: 1px solid var(--divider-color); border-radius: 4px; }
  .imp-sample table, .imp-history-box table { font-size: 12px; }
  .imp-summary { margin: 12px 0 6px; font-size: 14px; font-weight: 500; }
  .imp-balance { font-size: 13px; margin-bottom: 6px; color: var(--warning-color, #ffa600); }
  .imp-balance.ok { color: var(--success-color, #43a047); }
  .imp-table td { vertical-align: top; }
  .imp-unmatched { margin-top: 16px; }
  .imp-unmatched .imp-summary.warn { color: var(--warning-color, #ffa600); }
  .imp-unmatched-table td { vertical-align: top; }
  .imp-table tr.imp-groups th { text-align: center; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
  .imp-table th.g-file { color: var(--primary-color); border-bottom: 2px solid var(--primary-color); }
  .imp-table th.g-ops { color: var(--success-color, #43a047); border-bottom: 2px solid var(--success-color, #43a047); }
  .imp-table th.imp-action-cell, .imp-table td.imp-action-cell { border-left: 1px solid var(--divider-color); vertical-align: middle; }
  .imp-table th.imp-action-cell { vertical-align: bottom; }
  .imp-table .g-start { border-left: 1px solid var(--divider-color); }
  .imp-table select, .imp-table input { max-width: 240px; width: 100%; }
  .imp-table td.imp-label { max-width: 320px; word-break: break-word; font-size: 13px; }
  .imp-table tr.imp-duplicate td, .imp-table tr.imp-skipped td { color: var(--secondary-text-color); }
  .imp-table tr.imp-skipped td.imp-label { text-decoration: line-through; }
  .imp-source { font-size: 11px; margin-top: 2px; }
  .imp-done { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 10px; padding: 8px 12px; border-radius: 8px; background: rgba(var(--rgb-success-color, 67, 160, 71), 0.15); font-size: 14px; }
  .imp-done button { padding: 6px 12px; min-height: 32px; }
  .panel-title { flex-basis: 100%; margin: 0 0 4px; padding-bottom: 8px; font-size: 13px; font-weight: 700; color: var(--primary-text-color); border-bottom: 2px solid var(--divider-color); }
  form.entity-form .panel-title { grid-column: 1 / -1; }
  form.entity-form .form-intro { grid-column: 1 / -1; margin: 0 0 4px; }
  .b-bar .b-add { margin-left: auto; }
  .reorder-hint { font-size: 12px; }
  .sched-filters select, .sched-filters input[type="search"] { max-width: 220px; }
  .sched-group { margin-bottom: 10px; }
  .sched-group > .tx-row { margin-left: 20px; padding-left: 10px; border-left: 2px solid var(--divider-color); }
  @media (max-width: 480px) { .sched-group > .tx-row { margin-left: 10px; padding-left: 8px; } }
  .sched-group-head { display: flex; justify-content: space-between; gap: 8px; padding: 6px 4px 4px; font-size: 13px; font-weight: 600;
    color: var(--primary-color); border-bottom: 1px solid var(--divider-color); }
  .b-pick select { max-width: 100%; }
  .b-form form.entity-form { margin: 0 0 12px; border-left: 4px solid var(--primary-color); }
  .b-viewbar { display: flex; gap: 0; margin: 4px 0 12px; border-bottom: 2px solid var(--divider-color); }
  .b-viewbar button { background: none; color: var(--secondary-text-color); border: none; border-bottom: 3px solid transparent;
    border-radius: 0; margin-bottom: -2px; padding: 8px 14px; font-weight: 500; }
  .b-viewbar button.active { color: var(--primary-color); border-bottom-color: var(--primary-color); }
  .budget-grid button.b-auto { min-height: 24px; padding: 0 6px; font-size: 11px; margin-left: 4px; }
  .tx-row.selectable { display: flex; align-items: center; gap: 8px; }
  .tx-row.selectable .tx-main { flex: 1; min-width: 0; }
  .tx-select-box { display: flex; align-items: center; flex-shrink: 0; }
  .tx-select-box input { width: 20px; height: 20px; margin: 0; cursor: pointer; }
  .tx-row.selected { background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.1); }
  .help-layout { display: flex; gap: 20px; align-items: flex-start; }
  .help-menu { display: flex; flex-direction: column; gap: 2px; flex: 0 0 180px; }
  .help-menu button {
    text-align: left; background: none; border: none; cursor: pointer; padding: 10px 12px;
    border-radius: 6px; font-size: 14px; color: var(--primary-text-color);
  }
  .help-menu button.active { background: var(--secondary-background-color); color: var(--primary-color); font-weight: 500; }
  .help-content { flex: 1 1 320px; min-width: 0; font-size: 14px; line-height: 1.6; }
  .help-content h3 { margin: 0 0 8px; font-size: 16px; color: var(--primary-color); }
  .help-content h3:not(:first-child) { margin-top: 20px; }
  .help-content p, .help-content ul, .help-content ol { margin: 0 0 10px; }
  .help-content ul, .help-content ol { padding-left: 22px; }
  .help-content li { margin-bottom: 6px; }
  @media (max-width: 560px) {
    .help-layout { flex-direction: column; }
    .help-menu { flex-direction: row; flex-wrap: wrap; flex: 0 0 auto; }
  }
  .help-mock { display: flex; gap: 16px; flex-wrap: wrap; margin: 10px 0; }
  .help-mock-col { flex: 1 1 260px; min-width: 240px; border: 1px solid var(--divider-color); border-radius: 8px; overflow: hidden; }
  .help-mock-title {
    font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em;
    color: var(--secondary-text-color); background: var(--secondary-background-color); padding: 8px 12px;
  }
  .help-mock-row {
    box-sizing: border-box; min-height: 44px; display: flex; align-items: center; gap: 10px;
    padding: 8px 12px; border-bottom: 1px solid var(--divider-color); font-size: 13px;
  }
  .help-mock-row:last-child { border-bottom: none; }
  .help-mock-row.ghost {
    justify-content: center; color: var(--secondary-text-color); font-style: italic; font-size: 12px;
    background: repeating-linear-gradient(135deg, transparent, transparent 6px, rgba(128,128,128,0.08) 6px, rgba(128,128,128,0.08) 12px);
  }
  .help-mock-icon {
    width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center;
    justify-content: center; font-size: 10px; font-weight: 600; color: #fff;
  }
  .help-mock-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .help-mock-label { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .help-mock-sub { font-size: 11px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .help-mock-amount { font-weight: 600; white-space: nowrap; flex-shrink: 0; }
  .help-mock-state { font-size: 13px; flex-shrink: 0; white-space: nowrap; }
  .help-mock-point, .help-mock-reco { opacity: .45; }
  .help-mock-point.on, .help-mock-reco.on { opacity: 1; color: var(--primary-color); }
  .help-mock-check, .help-mock-tick, .help-mock-state-empty {
    width: 20px; height: 20px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center;
    justify-content: center; font-size: 10px;
  }
  .help-mock-check { background: #2d3a4a; color: #fff; }
  .help-mock-tick { border: 1px solid var(--divider-color); }
  .help-mock-state-empty { color: var(--secondary-text-color); opacity: .5; }
  @media (max-width: 560px) { .help-mock { flex-direction: column; } }
  .tiers-suggestions div.active { background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.2); }
  .tiers-field { position: relative; }
  .tiers-suggestions {
    position: absolute; top: 100%; left: 0; right: 0; z-index: 20; margin-top: 2px;
    background: var(--card-background-color); border: 1px solid var(--divider-color);
    border-radius: 4px; max-height: 180px; overflow-y: auto; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  }
  .tiers-suggestions div { padding: 10px; font-size: 14px; cursor: pointer; color: var(--primary-text-color); }
  .tiers-suggestions div:hover { background: var(--secondary-background-color); }
  .splits { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 6px; }
  .split-row { display: grid; grid-template-columns: 2fr 1.5fr 1fr 1.5fr auto; gap: 6px; align-items: center; }
  .split-rest { font-size: 13px; }
  .split-rest.bad { color: var(--error-color, #db4437); }
  .badge { font-size: 11px; font-weight: 500; padding: 1px 6px; border-radius: 8px; background: var(--secondary-background-color); color: var(--secondary-text-color); }
  .tx-row.overdue .tx-sub { color: var(--error-color, #db4437); }
  td.pos { color: var(--success-color, #43a047); }
  td.neg, .balance-line.neg span { color: var(--error-color, #db4437); }
  tr.kind-row td { font-weight: 600; text-transform: uppercase; font-size: 12px; letter-spacing: 0.04em; color: var(--primary-color); }
  .hint { font-size: 12px; margin: 6px 0; }
  .f-lead-info { font-size: 11px; line-height: 1.3; }
  .check-inline { display: flex; align-items: center; gap: 6px; font-size: 14px; }
  .occ-panel table input, .inst-box table input { width: 90px; text-align: right; }
  .occ-panel table input[type="date"], .inst-box table input[type="date"] { width: auto; text-align: left; }
  .occ-panel input.custom { border-color: var(--primary-color); }
  .inst-box { border-top: 1px solid var(--divider-color); padding-top: 8px; }
  .inst-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 6px; }
  .inst-wrap { max-height: 420px; overflow-y: auto; }
  .inst-box input.custom { border-color: var(--primary-color); }
  .inst-info.bad { color: var(--error-color, #db4437); }
  .inst-box td.actions button { min-width: 36px; min-height: 32px; }
  table.budget-grid { width: auto; }
  table.budget-grid input { width: 72px; text-align: right; min-height: 32px; padding: 4px; }
  table.budget-grid td, table.budget-grid th { padding: 3px 4px; white-space: nowrap; text-align: right; }
  table.budget-grid .sticky { text-align: left; }
  table.budget-grid tr.kind-row td, table.budget-grid tr.sum-row td, table.budget-grid tfoot td { padding-right: 8px; }
  table.budget-grid tr.sum-row td { font-style: italic; color: var(--secondary-text-color); }
  table.budget-grid tfoot td { font-weight: 600; border-top: 2px solid var(--divider-color); }
  table.budget-grid tr.cur-row > td, table.budget-grid .cur-col { box-shadow: inset 0 0 0 9999px rgba(var(--rgb-primary-color, 3, 169, 244), 0.07); }
  table.budget-grid tr.cur-row > td.cur-col { box-shadow: inset 0 0 0 9999px rgba(var(--rgb-primary-color, 3, 169, 244), 0.18); }
  table.budget-grid tr.cur-row input, table.budget-grid td.cur-col input { background: transparent; }
  button.cat-info {
    background: none; border: 1px solid var(--divider-color); border-radius: 50%; cursor: pointer; width: 22px; height: 22px;
    padding: 0; margin-left: 6px; font-size: 12px; line-height: 20px; color: var(--primary-color); vertical-align: middle;
  }
  button.cat-info:hover { border-color: var(--primary-color); }
  table.dash-budget { margin-bottom: 4px; }
  table.dash-budget td { padding: 4px 8px; }
  table.dash-budget td.bar { width: 120px; }
  .periods-panel { border: 1px solid var(--divider-color); border-radius: 8px; padding: 12px; margin: 8px 0; font-size: 14px; }
  .periods-panel .panel-title { display: block; margin-bottom: 8px; }
  .periods-panel p { margin: 6px 0; }
  .periods-panel td, .periods-panel th { padding-left: 4px; padding-right: 4px; }
  .periods-panel input, .periods-panel select { padding: 8px; border: 1px solid var(--divider-color); border-radius: 4px; background: var(--card-background-color); color: var(--primary-text-color); font-size: 14px; min-height: 36px; box-sizing: border-box; }
  .periods-panel input.custom { border-color: var(--primary-color); }
  .periods-panel table { width: auto; }
  .periods-panel td.actions { white-space: nowrap; }
  .periods-panel td.actions button { min-width: 36px; padding-left: 6px; padding-right: 6px; }
  .periods-panel tr.p-current td { font-weight: 500; }
  .periods-panel .p-day { width: 64px; text-align: right; }
  .p-rule { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .periods-panel button:not(.secondary):not(.cancel), .tx-period button { padding: 8px 12px; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; min-height: 36px; }
  .periods-panel button:not(.secondary):not(.cancel) { background: var(--primary-color); color: var(--text-primary-color, #fff); }
  .periods-panel [hidden] { display: none !important; }
  .tx-period { margin: 0 0 12px; font-size: 14px; }
  .tx-back { background: none !important; color: var(--primary-color) !important; padding-left: 0 !important; }
  .pbar { position: relative; width: 110px; height: 16px; border-radius: 8px; background: var(--secondary-background-color); overflow: hidden; }
  .pbar > div { height: 100%; background: var(--primary-color); opacity: 0.55; }
  .pbar.over > div { background: var(--error-color, #db4437); }
  .pbar.good > div { background: var(--success-color, #43a047); }
  .pbar > span { position: absolute; inset: 0; font-size: 11px; line-height: 16px; text-align: center; color: var(--primary-text-color); font-weight: 500; }
  table.budget-grid .sticky { position: sticky; left: 0; z-index: 1; background: var(--card-background-color); min-width: 140px; }
  table.budget-grid tr.tree-branch .sticky { background: var(--card-background-color); background-image: linear-gradient(rgba(var(--rgb-primary-color, 3, 169, 244), 0.08), rgba(var(--rgb-primary-color, 3, 169, 244), 0.08)); }
  table.budget-grid button.b-right { background: none; border: none; cursor: pointer; font-size: 16px; min-width: 36px; min-height: 36px; color: var(--primary-color); }
  button.tree-toggle { background: none; border: none; cursor: pointer; font-size: 14px; width: 28px; min-height: 32px; padding: 0; color: var(--primary-text-color); }
  span.tree-spacer { display: inline-block; width: 28px; }
  table.budget-grid .agg { display: none; }
  table.budget-grid tr.collapsed .agg { display: inline-block; width: 72px; text-align: right; padding: 4px; box-sizing: border-box; }
  table.budget-grid tr.collapsed input, table.budget-grid tr.collapsed button.b-right { display: none; }
  tr[hidden] { display: none; }
  .occ-panel td.actions button { min-width: 40px; }
  @media (max-width: 480px) {
    form.entity-form { grid-template-columns: 1fr; }
    .split-row { grid-template-columns: 1fr 1fr; }
    .tx-info { flex-basis: 100%; }
    .tx-toolbar { flex-direction: column; align-items: stretch; }
    .tx-toolbar select, .tx-toolbar button { width: 100%; }
    .dashboard-grid { grid-template-columns: 1fr 1fr; }
  }
`;

let NUMBER = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
setLanguage(null); // langue de la page en attendant `hass` (HA renseigne <html lang>)

const SUB_HELP = () => t("Avec une rubrique choisie : cochée, la liste montre aussi les opérations de ses sous-rubriques, à tous les niveaux ; décochée, seulement celles rattachées directement à la rubrique. Le total ne compte que la part de ces rubriques dans les opérations ventilées.");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Bouton "i" cliquable à côté du libellé d'un champ de formulaire : affiche/masque le `.hint` du
// même champ au clic (délégué par `_showForm`), au lieu de l'imposer en permanence sous le champ.
function fieldHelpButtonHtml(help) {
  return help ? `<button type="button" class="field-help" aria-label="${esc(t("Aide"))}" title="${esc(t("Aide"))}">i</button>` : "";
}

function fieldHintHtml(help) {
  return help ? `<span class="hint">${esc(help)}</span>` : "";
}

// Ouvre / ferme l'aide d'un bouton "i" en bulle flottante (position fixe, calculée sous le bouton, au-dessus
// s'il manque de place en bas) : rien ne bouge dans le formulaire. Fermée par un clic ailleurs, Échap,
// un défilement ou un redimensionnement ; une seule bulle ouverte à la fois.
function closeFieldHint(hint) {
  hint.classList.remove("shown");
  if (hint._cleanup) hint._cleanup();
  hint._cleanup = null;
}

function toggleFieldHint(btn) {
  const hint = btn.closest("label").querySelector(".hint");
  if (!hint) return;
  const wasOpen = hint.classList.contains("shown");
  btn.getRootNode().querySelectorAll(".hint.shown").forEach(closeFieldHint);
  if (wasOpen) return;
  hint.classList.add("shown");
  const r = btn.getBoundingClientRect();
  const width = Math.min(300, window.innerWidth - 16);
  hint.style.width = `${width}px`;
  hint.style.left = `${Math.max(8, Math.min(r.left - 12, window.innerWidth - width - 8))}px`;
  const below = r.bottom + 6;
  hint.style.top = `${below + hint.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - 6 - hint.offsetHeight) : below}px`;
  const onPointer = (ev) => {
    const path = ev.composedPath();
    if (!path.includes(hint) && !path.includes(btn)) closeFieldHint(hint);
  };
  const onKey = (ev) => { if (ev.key === "Escape") closeFieldHint(hint); };
  const onMove = () => closeFieldHint(hint);
  window.addEventListener("pointerdown", onPointer, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("scroll", onMove, true);
  window.addEventListener("resize", onMove);
  hint._cleanup = () => {
    window.removeEventListener("pointerdown", onPointer, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("scroll", onMove, true);
    window.removeEventListener("resize", onMove);
  };
}

// Amounts come from the API as decimal strings ("-14.80"); displayed in the user's number format.
function fmtAmount(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? esc(NUMBER.format(n)) : esc(value);
}

// Formateurs Intl « monnaie » mis en cache par devise (et par locale, en cas de changement de langue).
const MONEY_FORMATTERS = new Map();
function moneyFormatter(currency) {
  const key = `${LOCALE}:${currency}`;
  let f = MONEY_FORMATTERS.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(LOCALE, { style: "currency", currency });
    } catch (err) {
      // Code devise invalide (ne devrait pas arriver, l'API le valide) : nombre nu plutôt qu'une exception.
      f = NUMBER;
    }
    MONEY_FORMATTERS.set(key, f);
  }
  return f;
}

// Comme fmtAmount, mais avec le symbole/la position/les séparateurs propres à la devise du compte
// (ex. 1 234,56 € en EUR, $1,234.56 en USD) plutôt qu'un € systématique.
function fmtMoney(value, currency) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? esc(moneyFormatter(currency || "EUR").format(n)) : esc(value);
}

// For an <input>: "14,80" in French or German, "14.80" otherwise (the API accepts both).
function inputAmount(value) {
  if (value === null || value === undefined || value === "") return "";
  const text = String(Math.abs(Number(value)).toFixed(2));
  return LANG === "fr" || LANG === "de" ? text.replace(".", ",") : text;
}

// Comme inputAmount, mais signé (CSV) : un tableur réglé en fr/de lit la virgule comme décimale.
function csvNumber(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const text = n.toFixed(2);
  return LANG === "fr" || LANG === "de" ? text.replace(".", ",") : text;
}

// Séparateur ';' (la virgule décimale ci-dessus serait sinon ambiguë avec un ',' séparateur de
// colonnes) ; BOM UTF-8 et fin de ligne CRLF pour qu'Excel détecte l'encodage et les lignes.
// Cellule de texte lue comme une formule par un tableur (=, +, -, @, tabulation, retour chariot en tête) :
// précédée d'une apostrophe. Les libellés importés viennent de la banque, donc de tiers. Un nombre reste tel quel.
function csvCell(value) {
  const text = String(value ?? "");
  return /^[=+\-@\t\r]/.test(text) && !/^[-+]?\d[\d\s.,]*$/.test(text) ? `'${text}` : text;
}

function downloadCsv(filename, headers, rows) {
  const field = (v) => `"${csvCell(v).replace(/"/g, '""')}"`;
  const text = [headers, ...rows].map((r) => r.map(field).join(";")).join("\r\n");
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Montant d'une case de grille : vide = invalide (et non 0).
function gridNumber(text) {
  return String(text ?? "").trim() === "" ? NaN : toNumber(text);
}

function toNumber(text) {
  const n = Number(String(text ?? "").trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

// Justificatif (décision 023) : même limite que l'API (routers/transactions.py, MAX_ATTACHMENT_SIZE),
// pour prévenir avant l'envoi plutôt qu'après un 422.
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const IMPORT_DAYS_HELP = () => t("Une opération saisie à la main de même montant, jusqu'à ce nombre de jours avant ou après la date de la banque, est prise pour la même opération.");
// Relevé à importer (décision 030) : un relevé, même de plusieurs années, tient très en dessous.
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Date d'inscription automatique d'une échéance : sa date moins les jours d'anticipation (comme l'API) ;
// ou, si la planification suit le réglage global actif, le 1er du mois de l'échéance moins ses jours
// (plus tôt possible : la tâche quotidienne peut l'inscrire n'importe quel jour à partir de celle-ci).
// null si la saisie est manuelle ou sans anticipation (inscrite le jour même).
function autoEntryDate(date, s, globalSettings) {
  if (!s || !s.auto) return null;
  const [y, m, d] = date.split("-").map(Number);
  if (s.use_global_lead_days) {
    if (!globalSettings || !globalSettings.auto_entry_enabled) return null;
    return isoDate(new Date(y, m - 1, 1 - globalSettings.auto_entry_days_before_month_start));
  }
  if (!s.lead_days) return null;
  return isoDate(new Date(y, m - 1, d - s.lead_days));
}

// Date courte dans le format de l'utilisateur (09/10/2026, 10/9/2026, 09.10.2026).
function frDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString(DATE_LOCALE, { day: "2-digit", month: "2-digit", year: "numeric" });
}

function freqLabel(s) {
  const u = UNITS[s.unit] || UNITS.month;
  const base = s.every === 1 ? u.one : t(u.many, { n: s.every }); // u.many est déjà traduit : t() n'y change que {n}
  if (s.end_mode === "count") return t("{base}, {n} fois", { base, n: s.count });
  if (s.end_mode === "date") return t("{base}, jusqu'au {date}", { base, date: frDate(s.end_date) });
  return base;
}

// "2026-01" → "janv. 2026" (short) ou "janvier 2026" (long).
function monthLabel(ym, style) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(LOCALE, { month: style, year: style === "short" ? "2-digit" : "numeric" });
}

// "janvier 2027", suivi de ses dates s'il ne suit pas le calendrier : "janvier 2027 (18 déc. – 24 janv.)".
function periodLabel(rule, ym, style) {
  return monthLabel(ym, style) + periodDates(rule, ym);
}

function errMsg(err) {
  if (err && (err.code === "unauthorized" || err.message === "Unauthorized")) {
    return t("Action refusée : votre compte Home Assistant n'a pas les droits nécessaires sur My Bank.");
  }
  return (err && (err.message || err.error || (err.body && err.body.message))) || String(err);
}

// Soldes affichables (bandeau du volet Opérations, carte Soldes). Config : `balances` = soldes affichés, dans
// l'ordre ; `balances_emphasis` = ceux mis en emphase. `summary` : libellé dans le bandeau des opérations.
const BALANCE_DEFS = [
  ["total", "Solde prévisionnel", "Solde prévisionnel total :"],
  ["month_end", "Solde prévisionnel fin de mois", "Solde prévisionnel fin de mois :"],
  ["with_budget", "Solde (budget inclus)", "Solde (budget inclus) :"],
  ["pointed", "Solde banque (pointé)", "Solde banque :"],
  ["reconciled", "Rapproché", "Rapproché :"],
].map(([key, label, summary]) => ({ key, get label() { return t(label); }, get summary() { return t(summary); } }));
const WITH_BUDGET_HELP = "Solde prévisionnel fin de mois, plus ce qui reste à réaliser du budget du mois en cours (prévu non encore réalisé, rubrique par rubrique ; les dépassements sont déjà dans le solde)";
// Réglage absent : le bandeau des opérations montre tout, la carte Soldes ses trois soldes historiques.
const SUMMARY_BALANCES = { balances: BALANCE_DEFS.map((d) => d.key), emphasis: [] };
const CARD_BALANCES = { balances: ["total", "pointed", "reconciled"], emphasis: ["total"] };

// Soldes à afficher d'après la config, dans l'ordre choisi, chacun marqué s'il est en emphase.
function balanceLayout(config, defaults) {
  const keys = BALANCE_DEFS.map((d) => d.key);
  const shown = Array.isArray(config.balances) ? config.balances.filter((k, i, all) => keys.includes(k) && all.indexOf(k) === i) : defaults.balances;
  const emphasis = new Set(Array.isArray(config.balances_emphasis) ? config.balances_emphasis : defaults.emphasis);
  return shown.map((k) => ({ def: BALANCE_DEFS.find((d) => d.key === k), emphasis: emphasis.has(k) }));
}

// Valeurs des soldes d'un compte : ceux du service, plus ceux calculés par la carte (null tant qu'inconnus).
// `adj` : ajustements lus par _balanceAdjustments pour ce compte, ou null.
function balanceValues(account, adj) {
  const b = account.balances || {};
  const cents = (v) => Math.round(Number(v) * 100);
  const monthEnd = adj && adj.afterCents != null ? cents(b.total) - adj.afterCents : null;
  return {
    total: b.total,
    pointed: b.pointed,
    reconciled: b.reconciled,
    month_end: monthEnd == null ? null : monthEnd / 100,
    with_budget: monthEnd == null || adj.remainingCents == null ? null : (monthEnd + adj.remainingCents) / 100,
  };
}

// Éditeur des soldes (carte principale, carte Opérations, carte Soldes) : une ligne par solde avec une case
// « affiché », des flèches d'ordre et une case « emphase ». Les soldes masqués sont listés après les autres.
function balancesEditorHtml(config, defaults) {
  const layout = balanceLayout(config, defaults);
  const hidden = BALANCE_DEFS.filter((d) => !layout.some((x) => x.def === d)).map((def) => ({ def, emphasis: false, hidden: true }));
  const rows = [...layout, ...hidden].map((x) => `<div class="bal-row" data-bal-key="${x.def.key}">
      <label class="bal-show"><input type="checkbox" data-bal ${x.hidden ? "" : "checked"}>${esc(x.def.label)}</label>
      <label class="bal-emph" title="${esc(t("Mettre ce solde en avant (plus grand)"))}"><input type="checkbox" data-bal-emph ${x.emphasis ? "checked" : ""}>${t("Emphase")}</label>
      <button type="button" data-move="up" title="${esc(t("Monter"))}">↑</button>
      <button type="button" data-move="down" title="${esc(t("Descendre"))}">↓</button>
    </div>`).join("");
  return `<style>
      .bal-row { display: flex; align-items: center; gap: 8px; padding: 2px 0; }
      .bal-row label { display: flex; flex-direction: row; align-items: center; gap: 8px; margin: 0; font-size: 14px; color: var(--primary-text-color); }
      .bal-row .bal-show { flex: 1; }
      .bal-row .bal-emph { font-size: 13px; color: var(--secondary-text-color); }
      .bal-row button { min-width: 32px; min-height: 28px; padding: 0 8px; font-size: 15px; line-height: 1; cursor: pointer; }
      .bal-row.off .bal-show { color: var(--secondary-text-color); }
    </style><div class="bal-rows">${rows}</div>`;
}

// État des commandes : emphase et flèches inactives sur un solde masqué, flèches inactives aux extrémités.
function syncBalancesEditor(root) {
  const rows = [...root.querySelectorAll(".bal-row")];
  rows.forEach((row, i) => {
    const on = row.querySelector("[data-bal]").checked;
    row.classList.toggle("off", !on);
    row.querySelector("[data-bal-emph]").disabled = !on;
    row.querySelector('[data-move="up"]').disabled = !on || i === 0;
    row.querySelector('[data-move="down"]').disabled = !on || i === rows.length - 1;
  });
}

// Branche l'éditeur des soldes ; `emit` est appelé après un déplacement (les cases passent par l'écouteur de l'éditeur).
function wireBalancesEditor(root, emit) {
  syncBalancesEditor(root);
  root.querySelectorAll(".bal-row input").forEach((el) => el.addEventListener("change", () => syncBalancesEditor(root)));
  root.querySelectorAll(".bal-row button").forEach((btn) => btn.addEventListener("click", () => {
    const row = btn.closest(".bal-row");
    if (btn.dataset.move === "up" && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
    if (btn.dataset.move === "down" && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    syncBalancesEditor(root);
    emit();
  }));
}

// Reporte l'éditeur des soldes dans la config ; une valeur égale au réglage par défaut est retirée.
function readBalancesEditor(root, config, defaults) {
  const rows = [...root.querySelectorAll(".bal-row")].filter((row) => row.querySelector("[data-bal]").checked);
  if (!root.querySelector(".bal-row")) return;
  const balances = rows.map((row) => row.dataset.balKey);
  const emphasis = rows.filter((row) => row.querySelector("[data-bal-emph]").checked).map((row) => row.dataset.balKey);
  if (balances.join() === defaults.balances.join()) delete config.balances;
  else config.balances = balances;
  if ([...emphasis].sort().join() === [...defaults.emphasis].sort().join()) delete config.balances_emphasis;
  else config.balances_emphasis = emphasis;
}

class MyBankCard extends HTMLElement {
  setConfig(config) {
    config = config || {};
    const requested = Array.isArray(config.sections) ? config.sections : null;
    this._sections = requested && requested.length
      ? SECTION_DEFS.filter((s) => requested.includes(s.key))
      : SECTION_DEFS.slice();
    if (!this._sections.length) this._sections = SECTION_DEFS.slice();
    // Cartes déjà configurées avec une liste de sections explicite, figée avant l'ajout de l'aide :
    // le nouvel onglet doit quand même apparaître après une mise à jour, sans retouche de leur config.
    // Condition sur length > 1 : ne touche pas aux cartes à volet unique volontairement sans onglets
    // (dont MyBankShareCard, qui force sections: ["shares"]).
    if (requested && this._sections.length > 1 && !this._sections.some((s) => s.key === "help")) {
      this._sections.push(SECTION_DEFS.find((s) => s.key === "help"));
    }
    this._config = config;
    this._lookups = null;
    // une clé par configuration : deux cartes d'une même vue gardent chacune leur historique
    this._navKey = this._sections.map((s) => s.key).join(",");
    // F5 recrée la carte (nouveau setConfig) sur la même entrée d'historique : s'il s'y trouve un écran
    // noté par _navCommit, on y retourne plutôt que de rouvrir le premier onglet.
    if (!this._navRestoreInitial()) this._active = this._sections[0].key;
    this._render();
  }

  // Écran à restaurer au tout premier rendu (F5), si l'entrée d'historique courante en contient un pour cette carte.
  _navRestoreInitial() {
    const st = history.state;
    if (this.preview || (st && ("dialog" in st || "dialogData" in st || "opensDialog" in st))) return false;
    const view = st && st[NAV_KEY] && st[NAV_KEY][this._navKey];
    if (!view || !this._sections.some((s) => s.key === view.active)) return false;
    this._applyNavView(view);
    return true;
  }

  connectedCallback() {
    if (!this._onPopState) this._onPopState = (ev) => this._navPop(ev);
    window.addEventListener("popstate", this._onPopState);
    if (!this._onProfile) this._onProfile = () => this._renderActive();
    PROFILE_CHANGES.addEventListener("changed", this._onProfile);
    if (!this._onProfilesStale) this._onProfilesStale = () => refreshProfilesOnReturn(this);
    PROFILES_STALE.addEventListener("stale", this._onProfilesStale);
    // Écriture faite ailleurs sur la page (tiers, compte, rubrique créés dans une autre carte) : listes à relire.
    if (!this._onLookupsStale) this._onLookupsStale = () => (this._lookupsStale = true);
    CHANGES.addEventListener("changed", this._onLookupsStale);
    this._watchPeriods(true);
    // retour sur la vue du tableau de bord (nouvelle entrée d'historique) : y noter l'écran affiché
    if (this._hass && this._bodyEl) this._navCommit(true);
    refreshProfilesOnReturn(this);
  }

  // Un début de mois changé dans une carte de la page : redessinée, sauf saisie en cours (les dates suivront).
  _watchPeriods(on) {
    if (!this._onPeriods) this._onPeriods = () => {
      if (this._hass && !this._noPeriods && !this._bodyEl.querySelector("[data-dirty]")) this._renderActive(true);
    };
    PERIOD_CHANGES[on ? "addEventListener" : "removeEventListener"]("changed", this._onPeriods);
  }

  disconnectedCallback() {
    this._watchPeriods(false);
    if (this._onPopState) window.removeEventListener("popstate", this._onPopState);
    if (this._onProfile) PROFILE_CHANGES.removeEventListener("changed", this._onProfile);
    if (this._onProfilesStale) PROFILES_STALE.removeEventListener("stale", this._onProfilesStale);
    if (this._onLookupsStale) CHANGES.removeEventListener("changed", this._onLookupsStale);
  }

  set hass(hass) {
    this._hass = hass;
    setLanguage(hass);
    // setConfig() runs before `hass` is first assigned: render once it arrives.
    if (this._needsInitialRender) {
      this._needsInitialRender = false;
      this._renderActive();
    }
  }

  getCardSize() {
    return 6;
  }

  static getStubConfig() {
    return { sections: SECTION_DEFS.map((s) => s.key) };
  }

  static getConfigElement() {
    return document.createElement("my-bank-card-editor");
  }

  async _call(service, data, wantResponse) {
    if (this._profileScope != null && PROFILE_SCOPED.has(service) && data && data.profile_id === undefined && data.account_id === undefined) {
      data = { ...data, profile_id: this._profileScope };
    }
    const res = await this._hass.connection.sendMessagePromise({
      type: "call_service",
      domain: "my_bank",
      service,
      service_data: data || {},
      return_response: !!wantResponse,
    });
    if (!/^(list|get|search|preview)_/.test(service)) {
      DUE.delete(this._hass.connection); // une écriture a pu changer une date limite ou un pointage
      notifyChange();
    }
    if (service === "update_period_settings" || service === "set_period_start") {
      PERIODS.delete(this._hass.connection);
      PERIOD_CHANGES.dispatchEvent(new Event("changed"));
    }
    return wantResponse ? res && res.response : res;
  }

  async _items(service, data) {
    const res = await this._call(service, data || {}, true);
    const items = (res && res.items) || [];
    return service === "list_accounts" ? sortAccounts(items) : items;
  }

  // `_lookupsStale` : une écriture a eu lieu (dans cette carte ou une autre carte My Bank de la page, voir
  // `notifyChange`) depuis le dernier chargement ; la prochaine lecture recharge, sans casser un formulaire ouvert.
  async _ensureLookups(force) {
    if (this._lookups && !force && !this._lookupsStale) return this._lookups;
    this._lookupsStale = false;
    const [accounts, categories, classes, payees, methods] = await Promise.all([
      this._items("list_accounts"),
      this._items("list_categories"),
      this._items("list_classes"),
      this._items("list_payees"),
      this._items("list_payment_methods"),
    ]);
    const byId = (list) => new Map(list.map((x) => [x.id, x]));
    this._lookups = {
      accounts, categories, classes, payees, methods,
      account: byId(accounts), category: byId(categories), class: byId(classes), payee: byId(payees), method: byId(methods),
    };
    return this._lookups;
  }

  // Compte à préselectionner : celui configuré sur la carte (s'il existe toujours), sinon le compte
  // par défaut de l'intégration, sinon le premier. `configured` est déjà un nombre ou NaN/undefined.
  _pickAccountId(accounts, configured) {
    if (accounts.some((a) => a.id === configured)) return configured;
    const def = accounts.find((a) => a.is_default);
    if (def) return def.id;
    return accounts.length ? accounts[0].id : null;
  }

  // Devise d'un compte (celle réglée dans Paramètres > Général de HA si l'identifiant est inconnu,
  // absent, ou que les comptes ne sont pas encore chargés — ex. comptes partagés, qui n'en ont pas).
  _currency(accountId) {
    const account = this._lookups && this._lookups.account.get(accountId);
    return (account && account.currency) || (this._hass && this._hass.config.currency) || "EUR";
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card><div class="profiles" hidden></div><div class="term-alerts"></div><div class="tabs"></div><div class="body"><div class="loading">${t("Chargement…")}</div></div></ha-card>`;
    this._profilesEl = this.shadowRoot.querySelector(".profiles");
    this._profilesEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-profile]");
      if (btn && Number(btn.dataset.profile) !== this._profileScope) chooseProfile(Number(btn.dataset.profile));
    });
    this._alertsEl = this.shadowRoot.querySelector(".term-alerts");
    this._tabsEl = this.shadowRoot.querySelector(".tabs");
    this._bodyEl = this.shadowRoot.querySelector(".body");
    this._alertsAt = 0;
    this._alertsEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      const box = ev.target.closest(".term-alert");
      if (!btn || !box) return;
      if (btn.classList.contains("term-hide")) {
        this._setTermDismissed([...this._termDismissed(), box.dataset.key]);
        this._paintAlerts();
      } else if (btn.classList.contains("term-see")) {
        this._returnTo = null;
        this._active = "recurrences";
        this._openSchedule = Number(box.dataset.id);
        this._renderTabs();
        this._renderActive();
      }
    });
    // Saisie en cours : marquée sur son formulaire, pour demander confirmation avant de la perdre par Retour.
    const markDirty = (ev) => {
      const form = ev.target.closest(".entity-form, table.budget-grid");
      if (form && !form.closest(".tx-filters")) form.dataset.dirty = "1";
    };
    this._bodyEl.addEventListener("input", markDirty);
    this._bodyEl.addEventListener("change", markDirty);
    // ⓘ d'une rubrique, où qu'il soit : ouvre ses opérations (contexte éventuel dans data-account / data-start / data-end).
    this._bodyEl.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button.cat-info");
      if (!btn) return;
      ev.preventDefault();
      const d = btn.dataset;
      this._showCategoryOps(Number(d.infoCat), { account: d.account ? Number(d.account) : null, start: d.start, end: d.end });
    });
    this._renderTabs();
    this._needsInitialRender = !this._hass;
    this._renderActive();
  }

  _renderTabs() {
    if (this._sections.length <= 1) {
      this._tabsEl.style.display = "none";
      return;
    }
    this._tabsEl.style.display = "flex";
    const ending = (this._ending || []).length;
    const badge = (key) => (key === "recurrences" && ending
      ? `<span class="tab-badge" title="${esc(t("{n} planification(s) arrivant à terme dans les {days} jours", { n: ending, days: TERM_DAYS }))}">${ending}</span>`
      : "");
    this._tabsEl.innerHTML = this._sections
      .map((s) => `<button data-key="${s.key}" class="${s.key === this._active ? "active" : ""}">${esc(s.label)}${badge(s.key)}</button>`)
      .join("");
    this._tabsEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._returnTo = null;
        this._shareId = null;
        this._active = btn.dataset.key;
        this._renderTabs();
        this._renderActive();
      });
    });
  }

  // quiet : rafraîchissement sur place, sans « Chargement… » qui ferait perdre la position de défilement
  async _renderActive(quiet) {
    if (!this._hass) return;
    if (!quiet) this._bodyEl.innerHTML = `<div class="loading">${t("Chargement…")}</div>`;
    if ((await myBankAccess(this._hass)) === "none") {
      this._tabsEl.style.display = "none";
      this._alertsEl.innerHTML = "";
      this._bodyEl.innerHTML = `<div class="empty">${t("Votre compte Home Assistant n'a pas accès à My Bank.")}</div>`;
      return;
    }
    await this._syncProfiles();
    this._periodRules = await myBankPeriods(this._hass);
    // L'échéancier rafraîchit lui-même le bandeau « arrive à terme » avec ses propres données.
    if (!this._noAlerts && this._active !== "recurrences" && Date.now() - this._alertsAt > TERM_REFRESH_MS) this._refreshAlerts();
    try {
      switch (this._active) {
        case "dashboard": return await this._renderDashboard();
        case "transactions": return await this._renderTransactions();
        case "accounts": return await this._renderCrud(this._accountsConfig());
        case "categories": return await this._renderCrud(this._treeConfig("category"));
        case "tags": return await this._renderCrud(this._treeConfig("class"));
        case "payees": return await this._renderCrud(this._payeesConfig());
        case "budgets": return await this._renderBudgets();
        case "recurrences": return await this._renderSchedules();
        case "shares": return await this._renderShares();
        case "help": return await this._renderHelp();
        default:
          this._bodyEl.innerHTML = `<div class="empty">${t("Section inconnue.")}</div>`;
      }
    } catch (err) {
      this._bodyEl.innerHTML = `<div class="error">${esc(errMsg(err))}</div>`;
    } finally {
      this._focusId = null;
      this._navCommit();
    }
  }

  // --- Profils (décision 028) : sélecteur en haut de la carte, dès qu'il y a au moins deux profils ----

  async _syncProfiles() {
    const profiles = await myBankProfiles(this._hass);
    const scope = activeProfileId(profiles);
    this._profilesSig = profilesSignature(profiles);
    if (scope !== this._profileScope) {
      if (this._profileScope !== undefined) this._resetProfileState();
      this._profileScope = scope;
      this._profileDefault = profiles.length ? profiles[0].id : null;
    }
    if (!this._profilesEl) return;
    this._profilesEl.hidden = scope == null || this._noProfiles;
    this._profilesEl.innerHTML = scope == null ? "" : profiles
      .map((p) => `<button data-profile="${p.id}" class="${p.id === scope ? "active" : ""}">${esc(p.name)}</button>`)
      .join("");
  }

  // Autre profil affiché : tout ce qui désigne un compte, une rubrique, un tiers… du profil précédent est oublié.
  _resetProfileState() {
    this._lookups = null;
    this._txAccountId = this._budgetId = this._openSchedule = this._txFilters = undefined;
    this._txSelected = undefined;
    this._txRecon = false;
    this._returnTo = null;
    this._ending = [];
    this._alertsAt = 0;
    if (this._alertsEl) this._alertsEl.innerHTML = "";
    if (this._tabsEl && this._sections) this._renderTabs();
  }

  // --- Planifications arrivant à terme (bandeau en haut de la carte, quel que soit l'onglet) -------

  // data : [planifications, échéances à venir sur TERM_DAYS jours] déjà chargées par l'échéancier.
  async _refreshAlerts(data) {
    this._alertsAt = Date.now();
    try {
      const [schedules, upcoming] = data || await Promise.all([
        this._items("list_schedules"),
        this._items("list_upcoming_occurrences", { days: TERM_DAYS }),
      ]);
      this._ending = endingSchedules(schedules, upcoming);
    } catch (err) {
      return; // best-effort, comme les échéances du tableau de bord
    }
    this._paintAlerts();
  }

  _termKey(e) {
    return `${e.schedule.id}@${e.last.date}`;
  }

  _termDismissed() {
    try {
      return JSON.parse(window.localStorage.getItem(TERM_DISMISS_KEY) || "[]");
    } catch (err) {
      return [];
    }
  }

  _setTermDismissed(keys) {
    try {
      window.localStorage.setItem(TERM_DISMISS_KEY, JSON.stringify(keys));
    } catch (err) {
      // stockage indisponible : le bandeau reviendra au prochain chargement
    }
  }

  // Une ligne par planification arrivant à terme, sauf celles masquées (✕) ; masquer vaut pour cette date de fin :
  // si la dernière échéance change de date, l'alerte revient. Le badge de l'onglet Échéancier les compte toutes.
  _paintAlerts() {
    const ending = this._ending || [];
    const keys = ending.map((e) => this._termKey(e));
    const dismissed = this._termDismissed().filter((k) => keys.includes(k));
    this._setTermDismissed(dismissed); // oublie les planifications terminées
    const canSee = this._sections.some((s) => s.key === "recurrences");
    this._alertsEl.innerHTML = ending
      .filter((e) => !dismissed.includes(this._termKey(e)))
      .map((e) => {
        const s = e.schedule;
        const vars = { label: esc(s.label), date: esc(frDate(e.last.date)), when: esc(daysFromToday(e.last.date)) };
        const text = s.mode === "installments"
          ? t("L'échéancier « {label} » arrive à terme : dernière échéance le {date} ({when})", vars)
          : t("La planification « {label} » arrive à terme : dernière échéance le {date} ({when})", vars);
        const left = s.remaining > 1 ? t(" · encore {n} échéances", { n: s.remaining }) : "";
        return `<div class="term-alert" data-id="${s.id}" data-key="${esc(this._termKey(e))}">
          <span>⚠ ${text}${left}</span>
          ${canSee ? `<button type="button" class="term-see" title="${t("Voir ses échéances")}">${t("Voir")}</button>` : ""}
          <button type="button" class="term-hide" title="${t("Masquer cette alerte")}">✕</button>
        </div>`;
      })
      .join("");
    this._renderTabs();
  }

  // --- Navigation interne et bouton Retour (navigateur, souris, Android) ---------------------------
  // Chaque écran de la carte (onglet, compte, période, critères, budget et vue) est noté dans history.state,
  // à la même URL : HA ne réagit pas (il ne regarde que l'URL et ses propres clés de dialogue), et Retour
  // ramène à l'écran précédent de la carte avant de quitter la vue.

  _navView() {
    return {
      active: this._active,
      returnTo: this._returnTo || null,
      txAccountId: this._txAccountId ?? null,
      txAllAccounts: !!this._txAllAccounts,
      txRange: this._txRange || null,
      txStart: this._txStart || "",
      txEnd: this._txEnd || "",
      txFilters: this._txFilters ? { ...this._txFilters } : null,
      txFiltersOpen: !!this._txFiltersOpen,
      txRecon: !!this._txRecon,
      txReconBalance: this._txReconBalance || "",
      txReconSaved: this._txReconSaved || null,
      budgetId: this._budgetId ?? null,
      budgetView: this._budgetView || null,
      shareId: this._shareId || null,
      helpTopic: this._helpTopic || null,
    };
  }

  _navEnabled() {
    const st = history.state;
    // pas dans l'aperçu de l'éditeur de carte, ni par-dessus un dialogue de HA (il gère Retour avec history.state)
    return this.isConnected && !this.preview && !(st && ("dialog" in st || "dialogData" in st || "opensDialog" in st));
  }

  // Note l'écran affiché : nouvelle entrée d'historique s'il a changé, ou mise à jour de l'entrée courante
  // (replace, première fois sur cette entrée, ou écran rétabli par Retour).
  _navCommit(replace) {
    if (!this._navEnabled()) return;
    const st = history.state || {};
    const map = st[NAV_KEY] || {};
    const view = this._navView();
    const current = map[this._navKey];
    if (current && JSON.stringify(current) === JSON.stringify(view)) return;
    const views = { ...map, [this._navKey]: view };
    if (replace || !current || this._navRestoring) history.replaceState({ ...st, [NAV_KEY]: views }, "");
    else history.pushState({ [NAV_KEY]: views }, "");
  }

  // Reporte les champs d'un écran noté (history.state) sur l'instance, pour _navPop et _navRestoreInitial.
  _applyNavView(view) {
    this._active = view.active;
    this._returnTo = view.returnTo;
    this._txAccountId = view.txAccountId ?? undefined;
    this._txAllAccounts = !!view.txAllAccounts;
    this._txRange = view.txRange || undefined;
    this._txStart = view.txStart;
    this._txEnd = view.txEnd;
    this._txFilters = view.txFilters ? { ...view.txFilters } : undefined;
    this._txFiltersOpen = view.txFiltersOpen;
    this._txRecon = !!view.txRecon;
    this._txReconBalance = view.txReconBalance || "";
    this._txReconSaved = view.txReconSaved || null;
    this._budgetId = view.budgetId ?? undefined;
    this._budgetView = view.budgetView || undefined;
    this._shareId = view.shareId || null;
    this._helpTopic = view.helpTopic || undefined;
  }

  async _navPop(ev) {
    const view = ev.state && ev.state[NAV_KEY] && ev.state[NAV_KEY][this._navKey];
    if (!view || !this._hass || !this._sections || !this._sections.some((s) => s.key === view.active)) return;
    if (JSON.stringify(view) === JSON.stringify(this._navView())) return;
    const dirty = this._bodyEl.querySelector("[data-dirty]");
    if (dirty && !confirm(t("Abandonner la saisie en cours ?"))) {
      // rester sur place : l'écran actuel redevient la dernière entrée
      history.pushState({ [NAV_KEY]: { ...ev.state[NAV_KEY], [this._navKey]: this._navView() } }, "");
      return;
    }
    this._applyNavView(view);
    this._renderTabs();
    this._navRestoring = true;
    try {
      await this._renderActive();
    } finally {
      this._navRestoring = false;
    }
  }

  // Bouton ⓘ d'une rubrique ; ctx = { account, start, end } quand la vue a une période (suivi de budget, tableau de bord).
  _catInfoHtml(categoryId, ctx) {
    const attrs = [`data-info-cat="${categoryId}"`];
    if (ctx && ctx.account) attrs.push(`data-account="${ctx.account}"`);
    if (ctx && ctx.start) attrs.push(`data-start="${ctx.start}"`, `data-end="${ctx.end || ""}"`);
    return `<button type="button" class="cat-info" ${attrs.join(" ")} title="${t("Voir les opérations de la rubrique (sous-rubriques comprises)")}">i</button>`;
  }

  // Ouvre le volet Opérations filtré sur la rubrique et ses sous-rubriques : sur la période donnée,
  // sinon la vue par défaut (mois en cours). Un bouton « ← Retour » ramène à la vue d'origine.
  async _showCategoryOps(categoryId, ctx) {
    if (this._active !== "transactions") this._returnTo = { active: this._active };
    this._active = "transactions";
    if (ctx.account) {
      this._txAccountId = ctx.account;
      this._txAllAccounts = false;
    }
    this._txFilters = { ...TX_FILTERS, category: String(categoryId), sub: true };
    this._txFiltersOpen = true;
    if (ctx.start) {
      this._txRange = "custom";
      this._txStart = ctx.start;
      this._txEnd = ctx.end || "";
    } else {
      this._txRange = "month";
    }
    this._renderTabs();
    await this._renderActive();
    this.scrollIntoView({ block: "start" });
  }

  // --- Périodes (décision 031) -------------------------------------------------------------------

  // Règle du profil d'un compte, sinon du profil affiché ; avec un seul profil, la sienne.
  _rule(accountId) {
    const rules = this._periodRules || new Map();
    const account = accountId != null && this._lookups ? this._lookups.account.get(accountId) : null;
    const id = (account && account.profile_id) ?? this._profileScope;
    return rules.get(id) || (rules.size === 1 ? [...rules.values()][0] : CALENDAR_RULE);
  }

  // Mois en cours ("2027-01") : celui dont la période contient aujourd'hui.
  _currentMonth(accountId) {
    return periodMonth(this._rule(accountId), isoDate(new Date()));
  }

  // "2026-10" → bornes du mois, pour une période de suivi de budget.
  _monthBounds(first, last, accountId) {
    const rule = this._rule(accountId);
    return { start: periodStart(rule, first), end: periodEnd(rule, last) };
  }

  // Panneau « Début des mois » (volets Opérations et Budgets) : la règle, puis les mois proches avec leur date de début.
  _periodsPanelHtml() {
    if (!this._periodsOpen) return "";
    const rule = this._rule();
    const current = this._currentMonth();
    const months = [...new Set([...rule.starts.keys(), ...monthRange(addMonths(current, -2), addMonths(current, 6))])].sort();
    const rows = months.map((m) => {
      const custom = rule.starts.has(m);
      return `<tr data-month="${m}" class="${m === current ? "p-current" : ""}">
          <td title="${esc(monthLabel(m, "long"))}">${esc(monthLabel(m, "short"))}${m === current ? ` <span class="badge">${t("en cours")}</span>` : ""}</td>
          <td><input type="date" class="p-start ${custom ? "custom" : ""}" aria-label="${esc(t("Commence le"))}" value="${periodStart(rule, m)}"></td>
          <td>${esc(axisDate(periodEnd(rule, m)))}</td>
          <td class="actions"><button type="button" class="p-save" title="${esc(t("Enregistrer"))}" hidden>✓</button>${custom ? `<button type="button" class="secondary p-reset" title="${esc(t("Revenir à la règle générale pour ce mois"))}">↺</button>` : ""}</td>
        </tr>`;
    }).join("");
    return `<div class="periods-panel">
        <span class="panel-title">${t("Début des mois")}</span>
        <p>${t("Fais commencer tes mois le jour de ta paie plutôt que le 1er. Budgets, soldes de fin de mois, listes et graphiques suivent.")}</p>
        <div class="p-rule">
          <label class="check-inline">${t("Chaque mois commence le")} <input type="number" class="p-day" min="1" max="31" value="${rule.start_day}"></label>
          <select class="p-prev" aria-label="${esc(t("Chaque mois commence le"))}" ${rule.start_day === 1 ? "hidden" : ""}>
            <option value="1" ${rule.previous_month ? "selected" : ""}>${t("du mois précédent")}</option>
            <option value="0" ${rule.previous_month ? "" : "selected"}>${t("du mois même")}</option>
          </select>
          <button type="button" class="p-rule-save" hidden>${t("Enregistrer")}</button>
        </div>
        <p>${t("Paie en avance ou en retard ? Change la date de ce mois seulement :")}</p>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("Mois")}</th><th>${t("Commence le")}</th><th>${t("Finit le")}</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <p class="muted hint">${t("Changer une date redécoupe aussi le réalisé des budgets, mois passés compris. Aucune opération n'est modifiée.")}</p>
        <div class="form-actions"><button type="button" class="cancel p-close">${t("Fermer")}</button></div>
      </div>`;
  }

  // Bouton `.periods-btn` et panneau `.periods-box` du volet affiché.
  _wirePeriods() {
    const box = this._bodyEl.querySelector(".periods-box");
    const toggle = this._bodyEl.querySelector(".periods-btn");
    if (!box || !toggle) return;
    const paint = () => {
      box.innerHTML = this._periodsPanelHtml();
      toggle.classList.toggle("active", !!this._periodsOpen);
    };
    paint();
    toggle.addEventListener("click", () => { this._periodsOpen = !this._periodsOpen; paint(); });
    // L'enregistrement redessine toutes les cartes (PERIOD_CHANGES), panneau compris.
    const send = async (btn, service, data) => {
      btn.disabled = true;
      try {
        await this._call(service, { ...data, profile_id: this._rule().profile_id }, false);
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    };
    box.addEventListener("input", (ev) => {
      const rule = this._rule();
      const row = ev.target.closest("tr[data-month]");
      if (row) {
        const value = row.querySelector(".p-start").value;
        row.querySelector(".p-save").hidden = !value || value === periodStart(rule, row.dataset.month);
        return;
      }
      const day = Number(box.querySelector(".p-day").value);
      const prev = box.querySelector(".p-prev");
      prev.hidden = day === 1;
      box.querySelector(".p-rule-save").hidden = !(Number.isInteger(day) && day >= 1 && day <= 31)
        || (day === rule.start_day && (prev.value === "1") === rule.previous_month);
    });
    box.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      if (!btn) return;
      const row = btn.closest("tr[data-month]");
      if (btn.classList.contains("p-close")) {
        this._periodsOpen = false;
        paint();
      } else if (btn.classList.contains("p-rule-save")) {
        send(btn, "update_period_settings", { start_day: Number(box.querySelector(".p-day").value), previous_month: box.querySelector(".p-prev").value === "1" });
      } else if (btn.classList.contains("p-reset")) {
        send(btn, "set_period_start", { month: row.dataset.month, start: null });
      } else if (btn.classList.contains("p-save")) {
        const start = row.querySelector(".p-start").value;
        // date donnée par la règle générale : retirer la date propre plutôt que de la figer
        const back = start === ruleStart(this._rule(), row.dataset.month) && this._rule().starts.has(row.dataset.month);
        send(btn, "set_period_start", { month: row.dataset.month, start: back ? null : start });
      }
    });
  }

  // Sous le formulaire d'une opération (la paie, par exemple) : faire commencer le mois à sa date.
  _appendPeriodStart(box, tx) {
    const rule = this._rule(tx.account_id);
    if (rule.profile_id == null) return; // règles illisibles (service indisponible)
    const started = [1, 0].map((n) => addMonths(tx.date.slice(0, 7), n)).find((m) => periodStart(rule, m) === tx.date);
    const month = started || nearestPeriod(rule, tx.date);
    const vars = { month: monthLabel(month, "long"), date: frDate(tx.date) };
    const line = document.createElement("div");
    line.className = "tx-period";
    line.innerHTML = started
      ? `<span class="muted">📅 ${esc(t("Cette opération ouvre {month}.", vars))}</span>`
      : `<button type="button" class="secondary">📅 ${esc(t("Faire commencer {month} à cette date", vars))}</button>`;
    box.appendChild(line);
    const btn = line.querySelector("button");
    if (btn) btn.addEventListener("click", async () => {
      if (!confirm(t("Faire commencer {month} le {date} ? Le mois d'avant finira la veille. Budgets et totaux suivent ; aucune opération n'est modifiée.", vars))) return;
      btn.disabled = true;
      try {
        await this._call("set_period_start", { month, start: tx.date, profile_id: rule.profile_id }, false);
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    });
  }

  // --- Tableau de bord ---------------------------------------------------------------------------

  async _renderDashboard() {
    const [all, due] = await Promise.all([this._items("list_accounts"), myBankDue(this._hass)]);
    const accounts = all.filter((a) => !a.closed);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const tiles = accounts
      .map((a) => `<div class="balance-tile">
          <div class="name">${esc(a.name)}</div>
          <div class="balance-line main"><span>${t("Solde")}</span><strong>${fmtMoney(a.balances.total, a.currency)}</strong></div>
          <div class="balance-line sub">${t("Pointé")} <strong>${fmtMoney(a.balances.pointed, a.currency)}</strong> · ${t("Rapproché")} <strong>${fmtMoney(a.balances.reconciled, a.currency)}</strong></div>
          ${dueSummaryHtml(due, a.id, a.currency)}
        </div>`)
      .join("");
    this._bodyEl.innerHTML = `<div class="dashboard-grid">${tiles || `<div class="empty">${t("Aucun compte.")}</div>`}</div>`;
    // Budgets couvrant le mois en cours : best-effort, comme les échéances.
    try {
      await this._renderDashboardBudgets();
    } catch (err) {
      // ignoré
    }
    // Prochaines échéances : best-effort, le tableau de bord reste utilisable sans.
    try {
      const upcoming = await this._items("list_upcoming_occurrences", { days: 7 });
      if (!upcoming.length) return;
      const lines = upcoming
        .map((o) => `<div class="balance-line ${o.overdue ? "neg" : ""}"><span>${esc(frDate(o.date))} · ${esc(o.label)}${o.overdue ? ` (${t("en retard")})` : ""}</span><strong>${fmtMoney(o.amount, (accountById.get(o.account_id) || {}).currency)}</strong></div>`)
        .join("");
      this._bodyEl.insertAdjacentHTML("beforeend", `<div class="month-sep">${t("Échéances des 7 prochains jours")}</div><div class="balance-tile">${lines}</div>`);
    } catch (err) {
      // ignoré
    }
  }

  // Un bloc par budget couvrant le mois en cours (les uns sous les autres) : barres de réalisation du mois
  // pour les rubriques racines et leur premier niveau qui ont un montant prévu ou réalisé ce mois-ci
  // (un réalisé sans prévu est marqué « hors budget »), plus une barre par type.
  async _renderDashboardBudgets() {
    const month = this._currentMonth();
    const budgets = (await this._items("list_budgets")).filter((b) => !b.archived && budgetCovers(b, month));
    if (!budgets.length) return;
    await this._ensureLookups();
    const reports = await Promise.all(budgets.map((b) => this._call("get_budget_report", { budget_id: b.id }, true)));
    const blocks = budgets.map((b, k) => {
      const r = reports[k];
      const i = r.months.indexOf(month);
      if (i < 0) return "";
      const ctx = { account: b.account_id, ...this._monthBounds(month, month, b.account_id) };
      const currency = this._currency(b.account_id);
      const groups = this._byKind(r.rows.filter((x) => x.depth <= 1 && (Number(x.planned[i]) || Number(x.actual[i]))))
        .filter((g) => g.rows.length)
        .map((g) => {
          const tot = r.totals[g.kind];
          return `<tr class="kind-row"><td>${esc(KIND_TITLES[g.kind])}</td><td class="bar">${this._progressHtml(g.kind, tot.planned[i], tot.actual[i])}</td><td class="num">${fmtAmount(tot.actual[i])} / ${fmtMoney(tot.planned[i], currency)}</td></tr>`
            + g.rows.map((x) => {
              const branch = x.depth === 0 && x.has_children;
              const cls = branch ? `tree-branch b-${this._progressClass(g.kind, x.planned[i], x.actual[i]) || "none"}` : "";
              return `<tr class="${cls}">
            <td><span style="display: inline-block; padding-left: ${x.depth * 20}px">${esc(x.name)}</span>${this._catInfoHtml(x.category_id, ctx)}</td>
            <td class="bar">${this._progressHtml(g.kind, x.planned[i], x.actual[i])}</td>
            <td class="num">${fmtAmount(x.actual[i])} / ${fmtMoney(x.planned[i], currency)}</td>
          </tr>`;
            }).join("");
        })
        .join("");
      const account = this._lookups.account.get(b.account_id);
      return `<div class="month-sep">${t("Budget « {name} »", { name: esc(b.name) })} — ${esc(account ? account.name : "")} — ${esc(periodLabel(this._rule(b.account_id), month, "long"))}</div>
        <div class="table-wrap"><table class="dash-budget"><tbody>${groups || `<tr><td class="muted">${t("Rien de prévu ce mois-ci.")}</td></tr>`}</tbody></table></div>`;
    });
    this._bodyEl.insertAdjacentHTML("beforeend", blocks.join(""));
  }

  // --- Opérations --------------------------------------------------------------------------------

  // Bornes d'une plage (clés de RANGES, TREND_PERIODS et SPENDING_PERIODS), en mois du profil ; `end` = fin du dernier mois.
  _rangeBounds(range, accountId) {
    const rule = this._rule(accountId);
    const current = this._currentMonth(accountId);
    const last = range === "previous" ? addMonths(current, -1) : current;
    const back = { "3months": 2, "6months": 5, "12months": 11 }[range] || 0;
    const first = range === "year" ? `${current.slice(0, 4)}-01` : addMonths(last, -back);
    return { start: periodStart(rule, first), end: periodEnd(rule, last) };
  }

  _categoryLabel(tx) {
    if (tx.splits.length > 1) return t("Ventilée ({n})", { n: tx.splits.length });
    const c = this._lookups.category.get(tx.splits[0] && tx.splits[0].category_id);
    return c ? c.path : "";
  }

  _txTitle(tx) {
    if (tx.label) return tx.label;
    const p = this._lookups.payee.get(tx.payee_id);
    if (p) return p.name;
    return tx.transfer_account_id ? t("Virement") : t("Opération");
  }

  _txCounterpart(tx) {
    if (tx.transfer_account_id) {
      const other = this._lookups.account.get(tx.transfer_account_id);
      return `${Number(tx.amount) < 0 ? "→" : "←"} ${other ? other.name : t("compte {id}", { id: tx.transfer_account_id })}`;
    }
    const p = this._lookups.payee.get(tx.payee_id);
    return p ? p.name : "";
  }

  // `partAmount` : part de l'opération sur la rubrique filtrée (non null seulement si un filtre de
  // rubrique est actif) ; sinon le montant affiché est celui de l'opération entière.
  _txRowHtml(tx, alt = false, partAmount = null) {
    const today = isoDate(new Date());
    const shown = partAmount !== null ? partAmount : Number(tx.amount);
    const credit = shown > 0;
    const method = this._lookups.method.get(tx.payment_method_id);
    const due = dueStatus(tx, this._due);
    const dueText = tx.due_date ? t("limite le {date}", { date: frDate(tx.due_date) }) : "";
    const accountName = this._txAllAccounts ? ((this._lookups.account.get(tx.account_id) || {}).name || "") : "";
    const sub = [frDate(tx.date), accountName, this._txCounterpart(tx), this._categoryLabel(tx), method ? method.name : "", dueText]
      .filter(Boolean)
      .map(esc)
      .join(" · ");
    const badge = dueBadgeHtml(due);
    const checkbox = `<label class="tx-select-box"><input type="checkbox" class="tx-select" ${this._txSelected.has(tx.id) ? "checked" : ""}></label>`;
    return `<div class="tx-row selectable ${alt ? "alt" : ""} ${tx.date > today ? "future" : ""} ${due ? `due-${due}` : ""} ${this._txSelected.has(tx.id) ? "selected" : ""}" data-id="${tx.id}">
      ${checkbox}
      <div class="tx-main">
        <div class="tx-info">
          <div class="tx-desc" ${tx.bank_label && tx.bank_label !== tx.label ? `title="${esc(t("Libellé de la banque : {label}", { label: tx.bank_label }))}"` : ""}>${esc(this._txTitle(tx))}${badge}</div>
          <div class="tx-sub">${sub}</div>
        </div>
        <div class="tx-right">
          <div class="tx-amounts">
            <div class="tx-amount ${credit ? "credit" : shown < 0 ? "debit" : ""}">${credit ? "+" : ""}${fmtMoney(shown, this._currency(tx.account_id))}</div>
            <div class="tx-balance">${t("Solde :")} ${fmtAmount(tx.balance_after)}</div>
          </div>
          <div class="tx-actions">
            <span class="att-slot">${tx.attachment ? `<button class="att" title="${t("Ouvrir le justificatif")}">📎</button>` : ""}</span>
            ${this._stateButtonsHtml(tx.state)}
            <button class="edit" title="${t("Modifier")}">✎</button>
            <button class="del" title="${t("Supprimer")}">✕</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  // Bandeau du volet Opérations : une ligne par opération à payer du compte (les DUE_BANNER_MAX premières, impayées
  // d'abord), même hors de la période affichée, avec un bouton pour la pointer.
  _dueBannerHtml(accountId) {
    if (!this._due) return "";
    const own = this._due.items
      .filter((x) => accountId == null || x.account_id === accountId)
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "overdue" ? -1 : 1));
    const lines = own.slice(0, DUE_BANNER_MAX).map((x) => {
      const vars = { label: esc(this._txTitle(x)), amount: fmtMoney(x.amount, this._currency(x.account_id)), date: esc(frDate(x.due_date)), when: esc(daysFromToday(x.due_date)) };
      const text = x.status === "overdue"
        ? t("Impayée : « {label} » ({amount}), date limite le {date} ({when})", vars)
        : t("À payer : « {label} » ({amount}), date limite le {date} ({when})", vars);
      return `<div class="due-alert ${x.status}" data-id="${x.id}">
          <span>${x.status === "overdue" ? "⚠" : "⏰"} ${text}</span>
          <button type="button" class="due-point" title="${esc(t("Marquer l'opération comme pointée (payée)"))}">☑ ${t("Pointer")}</button>
        </div>`;
    });
    if (own.length > DUE_BANNER_MAX) lines.push(`<div class="muted">${t("… et {n} autre(s)", { n: own.length - DUE_BANNER_MAX })}</div>`);
    return lines.join("");
  }

  async _renderTransactions() {
    await this._ensureLookups();
    const accounts = this._lookups.accounts.filter((a) => !a.closed);
    if (!accounts.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte. Crée d'abord un compte dans l'onglet « Comptes ».")}</div>`;
      return;
    }
    if (!accounts.some((a) => a.id === this._txAccountId)) this._txAccountId = this._pickAccountId(accounts);
    // « Rechercher dans tous les comptes » : tous les comptes du profil affiché (clôturés compris, pour
    // retrouver une ancienne opération) ; sans objet avec un seul compte.
    const multi = this._lookups.accounts.length > 1;
    if (!multi) this._txAllAccounts = false;
    const all = !!this._txAllAccounts;
    if (all && this._txRecon) {
      // le rapprochement porte sur un seul compte : quitté, période d'avant rétablie
      this._txRecon = false;
      this._txFilters = this._txFilters && { ...this._txFilters, reconciled: "" };
      if (this._txReconSaved) {
        this._txRange = this._txReconSaved.range;
        this._txStart = this._txReconSaved.start;
        this._txEnd = this._txReconSaved.end;
        this._txReconSaved = null;
      }
    }
    this._txRange = this._txRange || "month";
    this._txFilters = this._txFilters || this._loadDefaultTxFilters();
    this._txSelected = this._txSelected || new Set();
    const query = { account_id: this._txAccountId, order: "desc" };
    if (this._txRange === "custom") {
      // plage inversée retenue d'avant (historique de navigation) : la date de fin est oubliée, sinon l'API refuse
      // la liste et l'onglet resterait bloqué sur le message d'erreur, sans critères pour corriger.
      if (this._txStart && this._txEnd && this._txStart > this._txEnd) this._txEnd = "";
      if (this._txStart) query.start = this._txStart;
      if (this._txEnd) query.end = this._txEnd;
    } else if (this._txRange !== "all") {
      const bounds = this._rangeBounds(this._txRange, all ? null : this._txAccountId);
      query.start = bounds.start;
      if (this._txRange === "month_strict" || this._txRange === "previous") query.end = bounds.end;
    }
    const load = all
      ? Promise.all(this._lookups.accounts.map((a) => this._items("list_account_transactions", { ...query, account_id: a.id })))
        .then((lists) => lists.flat().sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1)))
      : this._call("list_account_transactions", query, true).then((data) => (data && data.items) || []);
    const [items, due] = await Promise.all([load, myBankDue(this._hass)]);
    this._due = due;
    this._txAll = items;
    this._txItems = new Map(this._txAll.map((x) => [x.id, x]));

    // Mois hors calendrier : ses dates à côté des plages d'un seul mois.
    const rangeDates = (key) => (key === "month_strict" || key === "previous"
      ? periodDates(this._rule(), addMonths(this._currentMonth(), key === "previous" ? -1 : 0)) : "");
    this._bodyEl.innerHTML = `
      <div class="tx-toolbar">
        ${this._returnTo ? `<button class="secondary tx-back">← ${t("Retour")}</button>` : ""}
        <select class="tx-account">${all ? `<option value="all" selected>${t("Tous")}</option>` : ""}${accounts.map((a) => `<option value="${a.id}" ${!all && a.id === this._txAccountId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        ${multi ? `<label class="check-inline tx-all-label"><input type="checkbox" class="tx-all-accounts" ${all ? "checked" : ""}> ${t("Rechercher dans tous les comptes")}</label>` : ""}
        <select class="tx-range">${RANGES.map((r) => `<option value="${r.key}" ${r.key === this._txRange ? "selected" : ""}>${esc(r.label + rangeDates(r.key))}</option>`).join("")}</select>
        <button class="secondary periods-btn" title="${esc(t("Faire commencer les mois un autre jour que le 1er (jour de paie)"))}">${t("Début des mois")}</button>
        <button class="secondary tx-filter-btn"></button>
        <button class="secondary tx-recon-btn ${this._txRecon ? "active" : ""}" ${all ? `disabled title="${esc(t("Le rapprochement se fait compte par compte : choisir un compte"))}"` : ""}>${t("Rapprochement")}</button>
        <button class="secondary tx-import-btn" ${all ? `disabled title="${esc(t("L'import se fait compte par compte : choisir un compte"))}"` : `title="${esc(t("Importer un relevé de la banque (CSV, OFX, CAMT.053, MT940, QIF)"))}"`}>${t("Importer")}</button>
        <button class="add">+ ${t("Ajouter")}</button>
      </div>
      <div class="periods-box"></div>
      <div class="tx-filters" ${this._txFiltersOpen ? "" : "hidden"}>${this._txFiltersHtml(query)}</div>
      <div class="tx-recon" ${this._txRecon ? "" : "hidden"}>
        <span class="panel-title">${t("Rapprochement")}</span>
        <label>${t("Solde du site bancaire")}<input type="text" inputmode="decimal" name="reconBalance" value="${esc(this._txReconBalance || "")}"></label>
        <span class="recon-diff"></span>
      </div>
      <div class="tx-due">${this._dueBannerHtml(all ? null : this._txAccountId)}</div>
      <div class="form-container"></div>
      <div class="tx-summary"></div>
      <div class="tx-count"></div>
      <div class="tx-list"></div>
    `;
    this._paintSummary(all ? null : this._lookups.account.get(this._txAccountId));
    this._refreshSummary().catch(() => {}); // soldes éventuellement modifiés ailleurs depuis le dernier chargement
    this._paintTxList();

    this._wirePeriods();
    const formContainer = this._bodyEl.querySelector(".form-container");
    const list = this._bodyEl.querySelector(".tx-list");
    // Import en cours sur ce compte (rendu de nouveau après un import ou une annulation) : panneau rouvert tel quel.
    if (this._import && (all || this._import.accountId !== this._txAccountId)) this._import = null;
    if (this._import) this._showImportPanel(formContainer);
    this._bodyEl.querySelector(".tx-import-btn").addEventListener("click", () => {
      if (all) return;
      if (this._import) { // 2e clic : referme le panneau
        this._import = null;
        formContainer.innerHTML = "";
        return;
      }
      list.querySelectorAll(".tx-edit").forEach((el) => el.remove());
      this._import = { accountId: this._txAccountId };
      this._showImportPanel(formContainer);
    });
    const filtersBox = this._bodyEl.querySelector(".tx-filters");
    // Bandeau des opérations à payer : « Pointer » la marque payée, où qu'elle soit (hors de la période affichée comprise).
    this._bodyEl.querySelector(".tx-due").addEventListener("click", async (ev) => {
      const btn = ev.target.closest(".due-point");
      if (!btn) return;
      btn.disabled = true;
      try {
        await this._call("set_transaction_state", { transaction_id: Number(btn.closest(".due-alert").dataset.id), state: 1 }, false);
        this._renderActive(true);
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    });
    // Un seul formulaire ouvert à la fois : en haut (ajout) ou à la place de la ligne (modification).
    const closeForms = () => {
      this._import = null; // un autre formulaire remplace le panneau d'import
      formContainer.innerHTML = "";
      list.querySelectorAll(".tx-edit").forEach((el) => el.remove());
      list.querySelectorAll(".tx-row.editing").forEach((el) => el.classList.remove("editing"));
    };
    const back = this._bodyEl.querySelector(".tx-back");
    if (back) back.addEventListener("click", () => {
      this._active = this._returnTo.active;
      this._returnTo = null;
      this._renderTabs();
      this._renderActive();
    });
    this._bodyEl.querySelector(".tx-account").addEventListener("change", (ev) => {
      if (ev.target.value === "all") return;
      this._txAccountId = Number(ev.target.value);
      this._txAllAccounts = false; // un compte choisi : on quitte la recherche dans tous les comptes
      this._renderActive();
    });
    const allBox = this._bodyEl.querySelector(".tx-all-accounts");
    if (allBox) allBox.addEventListener("change", () => {
      this._txAllAccounts = allBox.checked;
      this._txSelected.clear();
      this._renderActive();
    });
    this._bodyEl.querySelector(".tx-range").addEventListener("change", (ev) => {
      this._txRange = ev.target.value;
      if (this._txRange === "custom") {
        // les dates de la plage partent de la période affichée ; on les ajuste dans les filtres
        this._txStart = this._txStart || query.start || "";
        this._txFiltersOpen = true;
      }
      this._renderActive(true);
    });
    this._bodyEl.querySelector(".tx-filter-btn").addEventListener("click", () => {
      this._txFiltersOpen = !this._txFiltersOpen;
      filtersBox.hidden = !this._txFiltersOpen;
      this._navCommit(true);
    });
    // Rapprochement : filtre sur les opérations non rapprochées, et compare le solde saisi (site bancaire)
    // au solde rapproché de l'intégration pour repérer l'opération en trop ou manquante.
    // La période affichée est mémorisée à l'entrée et rétablie à la sortie ; pendant le rapprochement,
    // toutes les dates : une opération non rapprochée d'un mois passé (ou saisie en avance) doit rester visible.
    this._bodyEl.querySelector(".tx-recon-btn").addEventListener("click", () => {
      this._txRecon = !this._txRecon;
      this._txFilters.reconciled = this._txRecon ? "no" : "";
      if (this._txRecon) {
        this._txReconSaved = { range: this._txRange, start: this._txStart || "", end: this._txEnd || "" };
        this._txRange = "all";
      } else if (this._txReconSaved) {
        this._txRange = this._txReconSaved.range;
        this._txStart = this._txReconSaved.start;
        this._txEnd = this._txReconSaved.end;
        this._txReconSaved = null;
      }
      this._renderActive(true);
    });
    const reconBox = this._bodyEl.querySelector(".tx-recon");
    // Écart restant que rien n'explique (frais, carte prépayée sans relevé…) : une opération de l'écart, pointée.
    reconBox.addEventListener("click", async (ev) => {
      const btn = ev.target.closest(".recon-adjust");
      if (!btn) return;
      const account = this._lookups.account.get(this._txAccountId);
      const entered = toNumber(reconBox.querySelector('[name="reconBalance"]').value);
      if (!account || !Number.isFinite(entered)) return;
      const diff = Math.round(entered * 100 - Math.round(Number(account.balances.pointed) * 100)) / 100;
      const amount = (diff > 0 ? "+" : "") + fmtMoney(diff, account.currency);
      if (!confirm(t("Créer une opération « Ajustement de solde » de {amount}, pointée et datée d'aujourd'hui, pour que le solde pointé égale le solde saisi ?", { amount }))) return;
      btn.disabled = true;
      try {
        await this._call("adjust_balance", { account_id: account.id, balance: entered.toFixed(2), basis: "pointed", label: t("Ajustement de solde") }, true);
        this._renderActive(true);
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    });
    reconBox.querySelector('[name="reconBalance"]').addEventListener("input", (ev) => {
      this._txReconBalance = ev.target.value;
      this._paintRecon();
      this._navCommit(true);
    });
    // Sélection multiple : case à cocher devant chaque opération (toujours affichée), Maj+clic coche toute
    // une plage (voir le gestionnaire de clic de la liste), panneau de modification en masse (décision 026).
    // Le compteur, « tout sélectionner/désélectionner » et le CSV vivent dans le bandeau des soldes
    // (`_paintSummary`), reconstruit à chaque rafraîchissement : délégation sur `.tx-summary`, qui lui ne
    // bouge pas, pour que les clics marchent aussi après un rafraîchissement des soldes.
    this._bodyEl.querySelector(".tx-summary").addEventListener("click", (ev) => {
      if (ev.target.closest(".tx-refresh")) { this._renderActive(true); return; }
      // Export CSV : la liste affichée (critères compris), jamais tronquée côté API
      // (list_account_transactions n'a pas de limite/pagination), donc toujours la totalité des résultats.
      if (ev.target.closest(".tx-download")) { this._downloadTxCsv(); return; }
      if (ev.target.closest(".tx-select-all")) {
        this._txVisibleItems().forEach((tx) => this._txSelected.add(tx.id));
        this._paintTxSelection();
        return;
      }
      if (ev.target.closest(".tx-select-none")) {
        this._txSelected.clear();
        this._paintTxSelection();
        return;
      }
      if (ev.target.closest(".tx-bulk-edit")) {
        if (!this._txSelected.size) return;
        closeForms();
        this._showBulkEditForm(formContainer, [...this._txSelected].sort((a, b) => a - b), closeForms);
      }
    });
    const filterForm = filtersBox.querySelector("form");
    const readFilters = () => {
      const f = this._txFilters;
      for (const key of Object.keys(TX_FILTERS)) {
        const el = filterForm.querySelector(`[name="${key}"]`);
        f[key] = el.type === "checkbox" ? el.checked : el.value;
      }
      this._paintTxList();
      this._navCommit(true); // critères notés sur l'écran courant, sans nouvelle entrée d'historique
    };
    filterForm.addEventListener("input", (ev) => { if (!ev.target.matches('[type="date"]')) readFilters(); });
    filterForm.addEventListener("change", (ev) => {
      if (!ev.target.matches('[type="date"]')) return readFilters();
      // changer une date recharge la période (le solde après chaque ligne vient de l'API) ; une plage inversée
      // n'est pas envoyée (l'API la refuse) : message sous les dates, champs laissés en place pour la corriger.
      const start = filterForm.querySelector('[name="start"]').value;
      const end = filterForm.querySelector('[name="end"]').value;
      const dateError = filterForm.querySelector(".f-date-error");
      dateError.hidden = !(start && end && start > end);
      if (!dateError.hidden) return;
      this._txRange = "custom";
      this._txStart = start;
      this._txEnd = end;
      this._renderActive(true);
    });
    filterForm.addEventListener("submit", (ev) => ev.preventDefault());
    filterForm.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".field-help");
      if (!btn) return;
      ev.preventDefault(); // dans un <label> : ne pas cocher / décocher la case
      toggleFieldHint(btn);
    });
    filterForm.querySelector(".f-reset").addEventListener("click", () => {
      // tous les champs du bandeau, y compris les dates (période initiale : mois en cours) et le rapprochement
      this._txFilters = { ...TX_FILTERS };
      this._txRange = "month";
      this._txStart = "";
      this._txEnd = "";
      this._txRecon = false;
      this._txReconSaved = null;
      this._renderActive(true);
    });
    filterForm.querySelector(".f-save-default").addEventListener("click", () => {
      this._saveDefaultTxFilters();
      this._renderActive(true); // fait apparaître le bouton « Réinitialiser vue par défaut »
    });
    const clearDefaultBtn = filterForm.querySelector(".f-clear-default");
    if (clearDefaultBtn) clearDefaultBtn.addEventListener("click", () => {
      this._clearDefaultTxFilters();
      this._renderActive(true);
    });
    this._bodyEl.querySelector(".add").addEventListener("click", () => {
      // Un 2e clic replie l'encart au lieu de le rouvrir tout neuf (et de reforcer le focus dessus) ;
      // le panneau d'import, lui, est remplacé par l'encart d'ajout.
      if (formContainer.innerHTML && !this._import) { closeForms(); return; }
      closeForms();
      // tous les comptes : le compte de la nouvelle opération se choisit dans le formulaire
      this._showTransactionForm(formContainer, null, undefined, this._txAllAccounts ? { chooseAccount: true } : {});
    });
    list.addEventListener("click", (ev) => {
      const checkbox = ev.target.closest(".tx-select");
      if (checkbox) {
        const id = Number(checkbox.closest(".tx-row").dataset.id);
        // Maj+clic : coche toute la plage entre la dernière case cochée hors Maj et celle-ci
        // (comme un gestionnaire de fichiers), quel que soit l'état précédent des cases intermédiaires.
        const ids = [...list.querySelectorAll(".tx-row[data-id]")].map((r) => Number(r.dataset.id));
        if (ev.shiftKey && this._txLastClickedId != null && ids.includes(this._txLastClickedId)) {
          const i = ids.indexOf(this._txLastClickedId);
          const j = ids.indexOf(id);
          const [a, b] = i < j ? [i, j] : [j, i];
          ids.slice(a, b + 1).forEach((rid) => this._txSelected.add(rid));
        } else if (checkbox.checked) {
          this._txSelected.add(id);
        } else {
          this._txSelected.delete(id);
        }
        this._txLastClickedId = id;
        this._paintTxSelection();
        return;
      }
      const btn = ev.target.closest("button");
      const row = ev.target.closest(".tx-row");
      if (!btn || !row) return;
      const tx = this._txItems.get(Number(row.dataset.id));
      if (btn.classList.contains("edit")) {
        closeForms();
        const box = document.createElement("div");
        box.className = "tx-edit";
        row.after(box);
        row.classList.add("editing");
        this._showTransactionForm(box, tx, closeForms);
        this._appendPeriodStart(box, tx);
      } else if (btn.classList.contains("del")) {
        this._deleteTransaction(row, btn, tx);
      } else if (btn.classList.contains("tx-point")) {
        this._toggleState(row, tx, "point");
      } else if (btn.classList.contains("tx-reco")) {
        this._toggleState(row, tx, "reco");
      } else if (btn.classList.contains("att")) {
        this._openAttachment(tx);
      }
    });
  }

  // Justificatif (décision 023) : un lien s'ouvre directement, un fichier passe par la vue de
  // l'intégration (/api/my_bank/attachment/…) avec un chemin signé — le jeton de My Bank API
  // n'est connu que du serveur HA, jamais du navigateur.
  async _openAttachment(tx) {
    const att = tx && tx.attachment;
    if (!att) return;
    if (att.kind === "link") {
      // http(s) seulement : un lien javascript: enregistré avant que l'API ne le refuse s'exécuterait ici.
      if (/^https?:\/\//i.test(att.url || "")) window.open(att.url, "_blank", "noopener");
      return;
    }
    try {
      const signed = await this._hass.connection.sendMessagePromise({
        type: "auth/sign_path",
        path: `/api/my_bank/attachment/${tx.id}`,
        expires: 30,
      });
      const url = this._hass.hassUrl ? this._hass.hassUrl(signed.path) : signed.path;
      window.open(url, "_blank", "noopener");
    } catch (err) {
      alert(errMsg(err));
    }
  }

  // Critères sur tous les champs d'une opération ; la plage de dates recharge la liste, le reste filtre sur place.
  _txFiltersHtml(query) {
    const f = this._txFilters;
    const L = this._lookups;
    const sel = (name, opts) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(f[name]) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const tree = (list) => [["", t("Toutes")], ...list.map((c) => [c.id, `${"  ".repeat(c.depth)}${c.name}`])];
    const yesNo = [["", t("Indifférent")], ["yes", t("Oui")], ["no", t("Non")]];
    return `<form class="entity-form">
      <span class="panel-title">${t("Critères de recherche")}</span>
      <label>${t("Du")}<input type="date" name="start" value="${esc(query.start || "")}"></label>
      <label>${t("Au")}<input type="date" name="end" value="${esc(query.end || "")}"></label>
      <div class="error full f-date-error" hidden>${t("La date « Du » doit être antérieure ou égale à la date « Au ».")}</div>
      <label>${t("Type")}${sel("type", [["", t("Tous")], ["expense", t("Dépenses")], ["income", t("Recettes")], ["transfer", t("Virements")]])}</label>
      <label>${t("Montant min.")}<input type="text" name="min" inputmode="decimal" value="${esc(f.min)}"></label>
      <label>${t("Montant max.")}<input type="text" name="max" inputmode="decimal" value="${esc(f.max)}"></label>
      <label>${t("Tiers / autre compte")}<input type="text" name="payee" value="${esc(f.payee)}"></label>
      <label>${t("Rubrique")}${sel("category", tree(L.categories))}</label>
      <label class="check check-aligned"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="sub" ${f.sub ? "checked" : ""}>${t("Sous-rubriques")}${fieldHelpButtonHtml(SUB_HELP())}</span>${fieldHintHtml(SUB_HELP())}</label>
      <label>${t("Classe")}${sel("class", tree(L.classes))}</label>
      <label>${t("Mode de règlement")}${sel("method", [["", t("Tous")], ...L.methods.map((m) => [m.id, m.name])])}</label>
      <label>${t("Pointée")}${sel("pointed", yesNo)}</label>
      <label>${t("Rapprochée")}${sel("reconciled", yesNo)}</label>
      <label>${t("N° de chèque")}<input type="text" name="number" value="${esc(f.number)}"></label>
      <label>${t("Libellé / notes")}<input type="text" name="text" value="${esc(f.text)}"></label>
      <div class="form-actions">
        <button type="button" class="cancel f-reset">${t("Réinitialiser les critères")}</button>
        <button type="button" class="secondary f-save-default">${t("Enregistrer par défaut")}</button>
        ${this._hasDefaultTxFilters() ? `<button type="button" class="secondary f-clear-default">${t("Réinitialiser vue par défaut")}</button>` : ""}
      </div>
    </form>`;
  }

  _txFilterCount() {
    const f = this._txFilters;
    return Object.keys(TX_FILTERS).filter((k) => k !== "sub" && f[k] !== "").length;
  }

  // Critères enregistrés comme vue par défaut des opérations (bouton « Enregistrer par défaut » du bandeau).
  // Une vue par défaut par profil (elle désigne des rubriques, des tiers…) ; celle d'avant les profils reste au premier.
  _txFiltersKey() {
    const scope = this._profileScope;
    return scope == null || scope === this._profileDefault ? TX_FILTERS_DEFAULT_KEY : `${TX_FILTERS_DEFAULT_KEY}-${scope}`;
  }

  _loadDefaultTxFilters() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(this._txFiltersKey()) || "null");
      return saved ? { ...TX_FILTERS, ...saved } : { ...TX_FILTERS };
    } catch (e) {
      return { ...TX_FILTERS }; // stockage indisponible : vue par défaut d'origine
    }
  }

  _hasDefaultTxFilters() {
    try { return window.localStorage.getItem(this._txFiltersKey()) !== null; } catch (e) { return false; }
  }

  _saveDefaultTxFilters() {
    try { window.localStorage.setItem(this._txFiltersKey(), JSON.stringify(this._txFilters)); } catch (e) { /* stockage indisponible */ }
  }

  _clearDefaultTxFilters() {
    try { window.localStorage.removeItem(this._txFiltersKey()); } catch (e) { /* idem */ }
  }

  _txMatches(tx, f) {
    const L = this._lookups;
    const amount = Number(tx.amount);
    const transfer = !!tx.transfer_account_id;
    if (f.type === "transfer" && !transfer) return false;
    if (f.type === "expense" && (transfer || amount >= 0)) return false;
    if (f.type === "income" && (transfer || amount <= 0)) return false;
    const min = toNumber(f.min);
    const max = toNumber(f.max);
    if (f.min !== "" && Number.isFinite(min) && Math.abs(amount) < min) return false;
    if (f.max !== "" && Number.isFinite(max) && Math.abs(amount) > max) return false;
    const has = (text, needle) => String(text || "").toLowerCase().includes(needle.trim().toLowerCase());
    if (f.payee && !has(this._txCounterpart(tx), f.payee)) return false;
    if (f.category) {
      const cat = L.category.get(Number(f.category));
      const ok = (id) => {
        const c = L.category.get(id);
        return !!c && (c.id === cat.id || (f.sub && c.path.startsWith(cat.path + " > ")));
      };
      if (!cat || !tx.splits.some((s) => ok(s.category_id))) return false;
    }
    if (f.class && !tx.splits.some((s) => s.class_id === Number(f.class))) return false;
    if (f.method && tx.payment_method_id !== Number(f.method)) return false;
    if (f.pointed && (tx.state >= 1) !== (f.pointed === "yes")) return false;
    if (f.reconciled && (tx.state === 2) !== (f.reconciled === "yes")) return false;
    if (f.number && !has(tx.number, f.number)) return false;
    if (f.text && !has(`${tx.label || ""} ${tx.notes || ""} ${tx.bank_label || ""}`, f.text)) return false;
    return true;
  }

  // CSV de la liste affichée (mêmes lignes, mêmes critères que `_paintTxList`) : les mêmes colonnes
  // que la ligne de la liste, plus l'état (pointée/rapprochée) qui n'y est qu'en icône.
  _downloadTxCsv() {
    const items = this._txVisibleItems();
    const all = !!this._txAllAccounts;
    const headers = [
      ...(all ? [t("Compte")] : []),
      t("Date"), t("Libellé"), t("Tiers"), t("Rubrique"), t("Mode de règlement"),
      t("Montant"), t("Solde"), t("Pointée"), t("Rapprochée"), t("Date limite de paiement"),
    ];
    const rows = items.map((tx) => {
      const method = this._lookups.method.get(tx.payment_method_id);
      return [
        ...(all ? [(this._lookups.account.get(tx.account_id) || {}).name || ""] : []),
        frDate(tx.date),
        this._txTitle(tx),
        this._txCounterpart(tx),
        this._categoryLabel(tx),
        method ? method.name : "",
        csvNumber(tx.amount),
        csvNumber(tx.balance_after),
        tx.state >= 1 ? t("Oui") : t("Non"),
        tx.state === 2 ? t("Oui") : t("Non"),
        tx.due_date ? frDate(tx.due_date) : "",
      ];
    });
    const dates = items.map((tx) => tx.date).sort();
    const span = dates.length
      ? dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]}_${dates[dates.length - 1]}`
      : isoDate(new Date());
    const account = all ? null : this._lookups.account.get(this._txAccountId);
    const name = (all ? t("tous-les-comptes") : account ? account.name : "compte").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
    downloadCsv(`operations-${name}-${span}.csv`, headers, rows);
  }

  // Opérations affichées compte tenu des critères actifs (liste complète sinon) : ce que « Tout
  // sélectionner » doit cocher, et ce que la liste doit peindre.
  _txVisibleItems() {
    const f = this._txFilters;
    return this._txFilterCount() ? this._txAll.filter((tx) => this._txMatches(tx, f)) : this._txAll;
  }

  _paintTxList() {
    const f = this._txFilters;
    const items = this._txVisibleItems();
    const active = this._txFilterCount();
    // Avec un filtre de rubrique, le total ne compte que les lignes de ventilation de la rubrique
    // (comme le réalisé d'un budget) : une opération ventilée n'y entre que pour sa part.
    const cat = f.category ? this._lookups.category.get(Number(f.category)) : null;
    const catIds = cat
      ? new Set(this._lookups.categories.filter((c) => c.id === cat.id || (f.sub && c.path.startsWith(cat.path + " > "))).map((c) => c.id))
      : null;
    const part = (tx) => (catIds ? tx.splits.filter((x) => catIds.has(x.category_id)).reduce((a, x) => a + Number(x.amount), 0) : Number(tx.amount));
    const rule = this._rule(this._txAllAccounts ? null : this._txAccountId);
    let lastMonth = null;
    let rank = 0; // alternance repartie de zéro à chaque mois : la 1re ligne sous un séparateur est toujours claire
    const rowsHtml = items
      .map((tx) => {
        const month = periodMonth(rule, tx.date);
        let sep = "";
        if (month !== lastMonth) {
          lastMonth = month;
          rank = 0;
          sep = `<div class="month-sep">${esc(periodLabel(rule, month, "long"))}</div>`;
        }
        return sep + this._txRowHtml(tx, rank++ % 2 === 1, catIds ? part(tx) : null);
      })
      .join("");
    const empty = active ? t("Aucune opération ne correspond aux critères.") : t("Aucune opération sur cette période.");
    this._bodyEl.querySelector(".tx-list").innerHTML = rowsHtml || `<div class="empty">${empty}</div>`;
    this._bodyEl.querySelector(".tx-filter-btn").textContent = active ? t("Critères ({n})", { n: active }) : t("Critères");
    const total = items.reduce((acc, tx) => acc + part(tx), 0);
    // Toujours affiché, sous les soldes : période et critères compris ; avec des critères, le total en plus.
    const shown = items.length === 1
      ? t("{n} opération affichée selon les critères", { n: 1 })
      : t("{n} opérations affichées selon les critères", { n: items.length });
    this._bodyEl.querySelector(".tx-count").textContent = shown + (active
      ? ` · ${t("sur {all} · total {total}", { all: this._txAll.length, total: fmtMoney(total, this._currency(this._txAllAccounts && items.length ? items[0].account_id : this._txAccountId)) })}`
        + (catIds ? ` ${t("(part de la rubrique)")}` : "")
      : "");
    if (this._txRecon) this._paintRecon(); // la liste vient d'être redessinée : la mise en évidence doit l'être aussi
    this._paintTxSelectionBar(); // ids sélectionnés filtrés hors liste visible : le compteur en tient compte
  }

  // Sélection multiple : synchronise les cases et le surlignage des lignes avec `_txSelected`
  // (après une case cochée/décochée, une plage Maj+clic, ou « tout sélectionner »/« tout désélectionner »).
  _paintTxSelection() {
    const list = this._bodyEl.querySelector(".tx-list");
    if (list) {
      list.querySelectorAll(".tx-row[data-id]").forEach((row) => {
        const id = Number(row.dataset.id);
        const checked = this._txSelected.has(id);
        row.classList.toggle("selected", checked);
        const cb = row.querySelector(".tx-select");
        if (cb) cb.checked = checked;
      });
    }
    this._paintTxSelectionBar();
  }

  _paintTxSelectionBar() {
    const bar = this._bodyEl.querySelector(".tx-summary");
    if (!bar) return;
    const n = this._txSelected.size;
    bar.querySelector(".tx-select-count").textContent = n === 1 ? t("1 opération sélectionnée") : t("{n} opérations sélectionnées", { n });
    bar.querySelector(".tx-bulk-edit").disabled = n === 0;
  }

  // Rapprochement : écart entre le solde saisi (site bancaire) et le solde banque (pointé) de l'intégration ;
  // l'opération visible dont le montant (en valeur absolue) comble cet écart est mise en évidence. Une opération
  // pointée saisie dans le mauvais sens (recette au lieu de dépense ou l'inverse) fausse le solde pointé du double
  // de son montant : celle dont le double, retourné, donne exactement l'écart est signalée à part (« sens inversé ? »).
  _paintRecon() {
    const box = this._bodyEl.querySelector(".tx-recon");
    if (!box) return;
    const list = this._bodyEl.querySelector(".tx-list");
    list.querySelectorAll(".tx-row.recon-match, .tx-row.recon-sign").forEach((el) => {
      el.classList.remove("recon-match", "recon-sign");
      el.removeAttribute("title");
    });
    const diffEl = box.querySelector(".recon-diff");
    const account = this._lookups.account.get(this._txAccountId);
    const raw = box.querySelector('[name="reconBalance"]').value;
    const entered = toNumber(raw);
    if (!account || raw.trim() === "" || !Number.isFinite(entered)) {
      diffEl.textContent = "";
      return;
    }
    const diffCents = Math.round(entered * 100) - Math.round(Number(account.balances.pointed) * 100);
    if (diffCents === 0) {
      diffEl.innerHTML = `<span class="recon-ok">${t("Écart nul : tout est rapproché.")}</span>`;
      return;
    }
    const diff = diffCents / 100;
    let signCount = 0;
    list.querySelectorAll(".tx-row[data-id]").forEach((row) => {
      const tx = this._txItems.get(Number(row.dataset.id));
      if (!tx) return;
      const cents = Math.round(Number(tx.amount) * 100);
      if (Math.abs(cents) === Math.abs(diffCents)) row.classList.add("recon-match");
      // pointée (donc dans le solde banque) et de sens contraire à l'écart : la retourner le comble exactement
      else if (tx.state >= 1 && cents !== 0 && -2 * cents === diffCents) {
        row.classList.add("recon-sign");
        row.title = t("Saisie dans le mauvais sens ? La retourner comblerait l'écart.");
        signCount += 1;
      }
    });
    const text = t("Écart : {diff}", { diff: (diff > 0 ? "+" : "") + fmtMoney(diff, account.currency) });
    diffEl.innerHTML = esc(text) + (signCount
      ? ` <span class="recon-sign-hint">${esc(t("— {n} opération(s) peut-être saisie(s) dans le mauvais sens (en rouge)", { n: signCount }))}</span>`
      : "") + ` <button type="button" class="secondary recon-adjust" title="${esc(t("Crée une opération de l'écart (frais, intérêts, carte sans relevé…) pour que le solde pointé égale le solde saisi"))}">${t("Ajuster le solde")}</button>`;
  }

  _paintSummary(account) {
    const el = this._bodyEl.querySelector(".tx-summary");
    if (!el || (!account && !this._txAllAccounts)) return;
    const adj = account && this._txAdj && this._txAdj.accountId === account.id ? this._txAdj : null;
    const values = account ? balanceValues(account, adj) : {};
    // Tous les comptes : pas de solde commun (le solde après chaque ligne reste celui de son compte).
    const items = this._txAllAccounts
      ? [`<span>${t("Tous les comptes ({n}) · solde après chaque ligne : celui de son compte", { n: this._lookups.accounts.length })}</span>`]
      : balanceLayout(this._config, SUMMARY_BALANCES).map(({ def, emphasis }) => {
      const v = values[def.key];
      // budget inclus : rien tant qu'il n'est pas calculé, ni sans budget en cours sur le compte
      if (def.key === "with_budget" && v == null) return "";
      const title = def.key === "with_budget" ? ` title="${esc(t(WITH_BUDGET_HELP))}"` : "";
      return `<span class="${emphasis ? "emph" : ""}"${title}>${def.summary} <strong>${v == null ? "…" : fmtMoney(v, account.currency)}</strong></span>`;
    });
    const n = this._txSelected.size;
    el.innerHTML = `${items.join("")}
      <span class="tx-summary-right">
        <span class="tx-select-inline">
          <span class="tx-select-count">${n === 1 ? t("1 opération sélectionnée") : t("{n} opérations sélectionnées", { n })}</span>
          <button type="button" class="tx-select-all">${t("Tout sélectionner")}</button>
          <button type="button" class="tx-select-none">${t("Tout désélectionner")}</button>
          <button type="button" class="tx-bulk-edit" ${n ? "" : "disabled"}>${t("Modifier la sélection…")}</button>
        </span>
        <button type="button" class="tx-download" title="${esc(t("Télécharger la liste affichée au format CSV"))}">⬇</button>
        <button type="button" class="tx-refresh" title="${t("Rafraîchir la liste selon les critères sélectionnés")}">↻</button>
      </span>`;
  }

  // Soldes calculés par la carte, seulement si l'un d'eux est affiché (`keys`). afterCents : total des opérations
  // datées après le dernier jour du mois (fin de mois = total − afterCents). remainingCents : ce qui reste à réaliser
  // du budget du mois en cours (budget inclus = fin de mois + remainingCents), null sans budget en cours.
  async _balanceAdjustments(accountId, keys) {
    const out = { accountId, afterCents: null, remainingCents: null };
    if (!keys.has("month_end") && !keys.has("with_budget")) return out;
    const month = this._currentMonth(accountId);
    const [later, budgets] = await Promise.all([
      this._items("list_account_transactions", { account_id: accountId, start: periodStart(this._rule(accountId), addMonths(month, 1)) }),
      keys.has("with_budget") ? this._items("list_budgets").catch(() => []) : [],
    ]);
    out.afterCents = later.reduce((acc, tx) => acc + Math.round(Number(tx.amount) * 100), 0);
    // Une dépense prévue non encore faite diminue le solde, une recette prévue non encore reçue l'augmente ; un
    // dépassement ne compte pas (ses opérations sont déjà dans le solde). Le reste se calcule par enveloppe : la
    // rubrique la plus haute qui a un montant prévu en propre, sous-rubriques comprises, au minimum zéro (un
    // dépassement ailleurs ne libère rien ici).
    const budget = budgets.find((b) => b.account_id === accountId && !b.archived && budgetCovers(b, month));
    if (budget) {
      const r = await this._call("get_budget_report", { budget_id: budget.id }, true).catch(() => null);
      const i = r ? r.months.indexOf(month) : -1;
      if (i >= 0) {
        const cents = (v) => Math.round(Number(v) * 100);
        const children = new Map();
        r.rows.forEach((x) => children.set(x.parent_id ?? null, [...(children.get(x.parent_id ?? null) || []), x]));
        // planned/actual : montants de la rubrique et de ses sous-rubriques, dans le sens du type (positifs) ; direction : signe du flux.
        const left = (x) => (cents(x.own_planned[i])
          ? x.direction * Math.max(0, cents(x.planned[i]) - cents(x.actual[i]))
          : (children.get(x.category_id) || []).reduce((acc, c) => acc + left(c), 0));
        out.remainingCents = (children.get(null) || []).reduce((acc, x) => acc + left(x), 0);
      }
    }
    return out;
  }

  // Re-reads only the balances above the list (after a state change or a delete).
  async _refreshSummary() {
    const accountId = this._txAccountId;
    const keys = this._txAllAccounts ? new Set() : new Set(balanceLayout(this._config, SUMMARY_BALANCES).map((x) => x.def.key));
    const [accounts, adj] = await Promise.all([
      this._items("list_accounts"),
      this._balanceAdjustments(accountId, keys),
    ]);
    this._lookups.accounts = accounts;
    this._lookups.account = new Map(accounts.map((a) => [a.id, a]));
    this._txAdj = adj;
    this._paintSummary(this._txAllAccounts ? null : this._lookups.account.get(this._txAccountId));
    if (this._txRecon) this._paintRecon(); // le solde banque (pointé) vient de changer (pointage, rapprochement, suppression)
  }

  // Badge et couleur « Impayée » / « À payer » d'une ligne, d'après son état actuel et les opérations à payer lues.
  _paintRowDue(row, tx) {
    const due = dueStatus(tx, this._due);
    row.classList.remove("due-overdue", "due-soon");
    if (due) row.classList.add(`due-${due}`);
    const desc = row.querySelector(".tx-desc");
    const old = desc && desc.querySelector(".due-badge");
    if (old) old.remove();
    if (desc && due) desc.insertAdjacentHTML("beforeend", dueBadgeHtml(due));
  }

  // Opérations à payer relues après un pointage : bandeau du haut de la liste redessiné.
  async _refreshDue() {
    this._due = await myBankDue(this._hass);
    const banner = this._bodyEl && this._bodyEl.querySelector(".tx-due");
    if (banner) banner.innerHTML = this._dueBannerHtml(this._txAllAccounts ? null : this._txAccountId);
  }

  // Pointage et rapprochement : deux boutons distincts (une rapprochée est forcément pointée).
  _stateButtonsHtml(state) {
    return `<button class="tx-state tx-point ${state >= 1 ? "on" : ""}" title="${state >= 1 ? t("Pointée") : t("Non pointée")}">${state >= 1 ? "☑" : "☐"}</button>
      <button class="tx-state tx-reco ${state === 2 ? "on" : ""}" title="${state === 2 ? t("Rapprochée") : t("Non rapprochée")}">${state === 2 ? "🔒" : "🔓"}</button>`;
  }

  // Optimistic: the buttons change at once; reverted with a message if the API refuses.
  async _toggleState(row, tx, which) {
    const previous = tx.state;
    let next;
    if (which === "point") {
      if (previous === 2 && !confirm(t("Dé-rapprocher et dé-pointer cette opération ?"))) return;
      next = previous === 0 ? 1 : 0;
    } else {
      if (previous === 2 && !confirm(t("Dé-rapprocher cette opération (elle reste pointée) ?"))) return;
      next = previous === 2 ? 1 : 2;
    }
    const box = row.querySelector(".tx-actions");
    const attSlot = box.querySelector(".att-slot");
    const paint = (s) => {
      box.querySelectorAll(".tx-state").forEach((el) => el.remove());
      attSlot.insertAdjacentHTML("afterend", this._stateButtonsHtml(s));
    };
    tx.state = next;
    paint(next);
    this._paintRowDue(row, tx);
    box.querySelectorAll(".tx-state").forEach((el) => (el.disabled = true));
    try {
      await this._call("set_transaction_state", { transaction_id: tx.id, state: next }, false);
      await Promise.all([this._refreshSummary(), this._refreshDue()]);
      this._paintRowDue(row, tx);
    } catch (err) {
      tx.state = previous;
      paint(previous);
      this._paintRowDue(row, tx);
      alert(errMsg(err));
    } finally {
      box.querySelectorAll(".tx-state").forEach((el) => (el.disabled = false));
    }
  }

  async _deleteTransaction(row, btn, tx) {
    const question = tx.transfer_account_id ? t("Supprimer ce virement (les deux opérations) ?") : t("Supprimer cette opération ?");
    if (!confirm(question)) return;
    row.style.opacity = "0.4";
    btn.disabled = true;
    try {
      await this._call("delete_transaction", { transaction_id: tx.id }, false);
      row.remove();
      if (this._txSelected) this._txSelected.delete(tx.id);
      // Liste relue sur place : soldes après chaque ligne, nombre, total, export et opérations à payer à jour
      // (l'opération supprimée — et l'autre jambe d'un virement — ne doivent plus réapparaître au filtrage).
      await this._renderActive(true);
    } catch (err) {
      row.style.opacity = "";
      btn.disabled = false;
      alert(errMsg(err));
    }
  }

  _options(list, selected, labelOf, emptyLabel) {
    const empty = emptyLabel === undefined ? "" : `<option value="">${esc(emptyLabel)}</option>`;
    return empty + list
      .map((x) => `<option value="${x.id}" ${x.id === selected ? "selected" : ""}>${esc(labelOf(x))}</option>`)
      .join("");
  }

  _categoryOptions(selected) {
    const active = this._lookups.categories.filter((c) => c.active || c.id === selected);
    return this._options(active, selected, (c) => `${"  ".repeat(c.depth)}${c.name}`, "—");
  }

  _classOptions(selected) {
    const active = this._lookups.classes.filter((c) => c.active || c.id === selected);
    return this._options(active, selected, (c) => `${"  ".repeat(c.depth)}${c.name}`, "—");
  }

  _splitRowHtml(split) {
    return `<div class="split-row">
      <select class="s-category">${this._categoryOptions(split.category_id ?? null)}</select>
      <select class="s-class">${this._classOptions(split.class_id ?? null)}</select>
      <input class="s-amount" type="text" inputmode="decimal" placeholder="${t("Montant")}" value="${esc(inputAmount(split.amount))}">
      <input class="s-label" type="text" placeholder="${t("Libellé")}" value="${esc(split.label || "")}">
      <button type="button" class="remove" title="${t("Retirer la ligne")}">✕</button>
    </div>`;
  }

  // onClose : fermeture du formulaire affiché à la place de la ligne (Annuler).
  // opts (carte de saisie rapide) : chooseAccount (compte modifiable), hidden (Set de clés ENTRY_FIELDS masquées :
  // les champs restent dans le formulaire, pré-remplis depuis le tiers et envoyés), showHidden + onToggleHidden(on) (bouton
  // qui affiche / masque les champs masqués), cancelLabel, autofocus (défaut : oui), onSaved({ service, payload, accountId }) à la place du rafraîchissement du volet Opérations.
  _showTransactionForm(container, tx, onClose, opts = {}) {
    const L = this._lookups;
    let accountId = tx ? tx.account_id : this._txAccountId;
    const account = L.account.get(accountId);
    const hidden = opts.hidden || new Set();
    const isTransfer = tx ? !!tx.transfer_account_id : false;
    const types = tx
      ? isTransfer ? ["transfer_out", "transfer_in"] : ["expense", "income"]
      : ["expense", "income", "transfer_out", "transfer_in"];
    const typeLabels = { expense: t("Dépense"), income: t("Recette"), transfer_out: t("Virement vers…"), transfer_in: t("Virement depuis…") };
    const currentType = tx
      ? (isTransfer ? (Number(tx.amount) < 0 ? "transfer_out" : "transfer_in") : (Number(tx.amount) < 0 ? "expense" : "income"))
      : "expense";
    const split = tx && tx.splits.length === 1 ? tx.splits[0] : null;
    const payee = tx ? L.payee.get(tx.payee_id) : null;
    const others = () => L.accounts.filter((a) => a.id !== accountId && !a.closed);
    const accountField = opts.chooseAccount
      ? `<select name="account_id">${this._options(L.accounts.filter((a) => !a.closed), accountId, (a) => a.name)}</select>`
      : `<input type="text" value="${esc(account ? account.name : "")}" disabled>`;

    // Enchaîner la saisie (bouton « Créer et enchaîner ») n'a de sens qu'à la création, et seulement quand
    // personne d'autre (la carte de saisie rapide, `onSaved`) ne gère déjà elle-même la suite après l'ajout.
    const canChain = !tx && !opts.onSaved;
    container.innerHTML = `
      <form class="entity-form tx-form">
        <span class="panel-title">${tx ? t("Modifier l'opération") : t("Nouvelle opération")}</span>
        <label data-f="account">${t("Compte")}${accountField}</label>
        <label data-f="type">${t("Type")}<select name="type">${types.map((ty) => `<option value="${ty}" ${ty === currentType ? "selected" : ""}>${typeLabels[ty]}</option>`).join("")}</select></label>
        <label data-f="date">${t("Date")}<input type="date" name="date" value="${esc(tx ? tx.date : isoDate(new Date()))}" required></label>
        <label data-f="due_date">${t("Date limite de paiement")}<input type="date" name="due_date" value="${esc(tx ? tx.due_date || "" : "")}"></label>
        <label class="tiers-field f-payee" data-f="payee">${t("Tiers|champ")}
          <input type="text" name="payee" value="${esc(payee ? payee.name : "")}" autocomplete="off">
          <div class="tiers-suggestions" style="display: none;"></div>
        </label>
        <label class="f-transfer">${t("Autre compte")}<select name="other_account" ${tx ? "disabled" : ""}>${this._options(others(), tx ? tx.transfer_account_id : null, (a) => a.name)}</select></label>
        <label>${t("Montant")}<input type="text" name="amount" inputmode="decimal" value="${esc(tx ? inputAmount(tx.amount) : "")}" required></label>
        <label data-f="payment_method">${t("Mode de règlement")}<select name="payment_method_id">${this._options(L.methods.filter((m) => m.active || (tx && m.id === tx.payment_method_id)), tx ? tx.payment_method_id : null, (m) => m.name, "—")}</select></label>
        <label data-f="number">${t("N° de chèque")}<input type="text" name="number" value="${esc(tx ? tx.number || "" : "")}"></label>
        <label class="full" data-f="label">${t("Libellé")}<input type="text" name="label" value="${esc(tx ? tx.label || "" : "")}"></label>
        <label class="f-single" data-f="category">${t("Rubrique")}<select name="category_id">${this._categoryOptions(split ? split.category_id : null)}</select></label>
        <label class="f-single" data-f="class">${t("Classe")}<select name="class_id">${this._classOptions(split ? split.class_id : null)}</select></label>
        <div class="splits" style="display: none;">
          <div class="split-lines"></div>
          <div class="form-actions"><button type="button" class="secondary add-split">+ ${t("Ligne")}</button><span class="split-rest"></span></div>
        </div>
        <label class="check check-aligned" data-f="state"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="pointed" ${tx && tx.state >= 1 ? "checked" : ""}>${t("Pointée")}</span></label>
        <label class="check check-aligned" data-f="state"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="reconciled" ${tx && tx.state === 2 ? "checked" : ""}>${t("Rapprochée")}</span></label>
        <div class="notes-field ${tx && tx.notes ? "expanded" : ""}" data-f="notes">
          <span class="field-label">${t("Notes")}<button type="button" class="notes-toggle" aria-label="${esc(t("Ajouter une note"))}" title="${esc(t("Ajouter une note"))}">${tx && tx.notes ? "−" : "+"}</button></span>
          <textarea name="notes" rows="2" ${tx && tx.notes ? "" : "hidden"}>${esc(tx ? tx.notes || "" : "")}</textarea>
        </div>
        <div class="full att-field" data-f="attachment">
          <label>${t("Justificatif")}
            <select name="att_kind">
              <option value="" ${!tx || !tx.attachment ? "selected" : ""}>${t("Aucun")}</option>
              <option value="link" ${tx && tx.attachment && tx.attachment.kind === "link" ? "selected" : ""}>${t("Lien")}</option>
              <option value="file" ${tx && tx.attachment && tx.attachment.kind === "file" ? "selected" : ""}>${t("Fichier")}</option>
            </select>
          </label>
          <input type="url" name="att_url" class="att-url" placeholder="https://…" style="display: none" value="${esc(tx && tx.attachment && tx.attachment.kind === "link" ? tx.attachment.url : "")}">
          <div class="att-file-box" style="display: none">
            <input type="file" name="att_file" class="att-file">
            ${tx && tx.attachment && tx.attachment.kind === "file" ? `<span class="att-current">${t("Fichier actuel : {name} (choisir un autre fichier le remplace)", { name: esc(tx.attachment.filename) })}</span>` : ""}
          </div>
        </div>
        <div class="form-actions">
          ${tx || !canChain
            ? `<button type="submit">${tx ? t("Enregistrer") : t("Créer")}</button>`
            : `<button type="submit" class="tx-create-close">${t("Créer et fermer")}</button>
               <button type="submit" class="tx-create-chain">${t("Créer et enchaîner")}</button>`}
          <button type="button" class="secondary toggle-split" data-f="split">${t("Ventiler")}</button>
          ${hidden.size ? `<button type="button" class="secondary toggle-hidden"></button>` : ""}
          <button type="button" class="cancel">${esc(opts.cancelLabel || t("Annuler"))}</button>
        </div>
      </form>
    `;
    const form = container.querySelector("form");
    const $ = (sel) => form.querySelector(sel);
    let showHidden = !!opts.showHidden;
    const applyHidden = () => {
      form.querySelectorAll("[data-f]").forEach((el) => el.classList.toggle("f-off", !showHidden && hidden.has(el.dataset.f)));
      if (hidden.size) $(".toggle-hidden").textContent = showHidden ? t("Moins de champs") : t("Tous les champs");
    };
    applyHidden();
    if (hidden.size) {
      $(".toggle-hidden").addEventListener("click", () => {
        showHidden = !showHidden;
        applyHidden();
        if (opts.onToggleHidden) opts.onToggleHidden(showHidden);
      });
    }
    const splitsBox = $(".splits");
    const lines = $(".split-lines");
    let splitMode = false;

    const sign = () => (["expense", "transfer_out"].includes($('[name="type"]').value) ? -1 : 1);
    const updateRest = () => {
      const total = toNumber($('[name="amount"]').value);
      const used = [...lines.querySelectorAll(".s-amount")].reduce((acc, el) => acc + (toNumber(el.value) || 0), 0);
      const rest = Math.round(((Number.isFinite(total) ? total : 0) - used) * 100) / 100;
      const restEl = $(".split-rest");
      restEl.textContent = rest === 0 ? t("Ventilation complète") : t("Reste à ventiler : {n}", { n: NUMBER.format(rest) });
      restEl.classList.toggle("bad", rest !== 0);
    };
    const setSplitMode = (on, initial) => {
      splitMode = on;
      splitsBox.style.display = on ? "flex" : "none";
      form.querySelectorAll(".f-single").forEach((el) => (el.style.display = on ? "none" : ""));
      $(".toggle-split").textContent = on ? t("Sans ventilation") : t("Ventiler");
      if (on && !lines.children.length) {
        const seed = initial || [{ category_id: $('[name="category_id"]').value ? Number($('[name="category_id"]').value) : null, class_id: $('[name="class_id"]').value ? Number($('[name="class_id"]').value) : null, amount: $('[name="amount"]').value ? -toNumber($('[name="amount"]').value) : "" }];
        lines.innerHTML = seed.map((s) => this._splitRowHtml(s)).join("");
      }
      updateRest();
    };
    const syncType = () => {
      const transfer = $('[name="type"]').value.startsWith("transfer");
      $(".f-payee").style.display = transfer ? "none" : "";
      $(".f-transfer").style.display = transfer ? "" : "none";
    };
    syncType();
    const syncAttachment = () => {
      const kind = $('[name="att_kind"]').value;
      $(".att-url").style.display = kind === "link" ? "" : "none";
      $(".att-file-box").style.display = kind === "file" ? "" : "none";
    };
    syncAttachment();
    $('[name="att_kind"]').addEventListener("change", syncAttachment);
    if (tx && tx.splits.length > 1) setSplitMode(true, tx.splits);

    // Notes : repliées par défaut (juste le libellé et un "+"), pour ne pas occuper une cellule
    // entière la plupart du temps ; le "+" déplie une zone de texte sur toute la largeur du formulaire.
    const notesField = $(".notes-field");
    const notesArea = $('[name="notes"]');
    $(".notes-toggle").addEventListener("click", () => {
      const expand = notesArea.hidden;
      notesArea.hidden = !expand;
      notesField.classList.toggle("expanded", expand);
      $(".notes-toggle").textContent = expand ? "−" : "+";
      if (expand) notesArea.focus();
    });

    $('[name="type"]').addEventListener("change", syncType);
    if (opts.chooseAccount) {
      // l'autre compte d'un virement ne peut pas être le compte choisi
      $('[name="account_id"]').addEventListener("change", (ev) => {
        accountId = Number(ev.target.value);
        $('[name="other_account"]').innerHTML = this._options(others(), null, (a) => a.name);
      });
    }
    $('[name="amount"]').addEventListener("input", updateRest);
    lines.addEventListener("input", updateRest);
    lines.addEventListener("click", (ev) => {
      if (ev.target.closest("button.remove")) {
        ev.target.closest(".split-row").remove();
        updateRest();
      }
    });
    $(".add-split").addEventListener("click", () => {
      lines.insertAdjacentHTML("beforeend", this._splitRowHtml({}));
      updateRest();
    });
    $(".toggle-split").addEventListener("click", () => {
      if (splitMode) {
        lines.innerHTML = "";
        setSplitMode(false);
      } else {
        setSplitMode(true);
      }
    });
    $(".cancel").addEventListener("click", () => (onClose ? onClose() : (container.innerHTML = "")));
    // Rapprochée implique pointée ; dé-pointer dé-rapproche.
    const pointedEl = $('[name="pointed"]');
    const reconciledEl = $('[name="reconciled"]');
    reconciledEl.addEventListener("change", () => { if (reconciledEl.checked) pointedEl.checked = true; });
    pointedEl.addEventListener("change", () => { if (!pointedEl.checked) reconciledEl.checked = false; });

    const payeeInput = $('[name="payee"]');
    // Pré-remplissage depuis la dernière opération du tiers, refait à chaque changement de tiers
    // (les champs pré-remplis sont alors remplacés, y compris vidés si la dernière opération ne les avait pas).
    let filledFor = null;
    const autofill = async (name) => {
      if (tx || !name) return;
      const p = L.payees.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!p || filledFor === p.id) return;
      filledFor = p.id;
      const set = (field, value) => ($(`[name="${field}"]`).value = value == null ? "" : String(value));
      set("category_id", p.default_category_id);
      try {
        const res = await this._call("search_transactions", { payee_id: p.id, limit: 1, order: "desc" }, true);
        const last = res && res.items && res.items[0];
        if (!last || filledFor !== p.id) return; // aucun historique, ou un autre tiers choisi entre-temps
        const one = last.splits.length === 1 ? last.splits[0] : null;
        set("category_id", (one && one.category_id) || p.default_category_id);
        set("class_id", one && one.class_id);
        set("payment_method_id", last.payment_method_id);
        set("label", last.label);
        if (!last.transfer_account_id) set("type", Number(last.amount) < 0 ? "expense" : "income");
      } catch (err) {
        // pré-remplissage best-effort : ne jamais bloquer la saisie
      }
    };
    this._payeeAutocomplete(payeeInput, $(".tiers-suggestions"), autofill, $('[name="amount"]'));
    if (!tx && opts.autofocus !== false) (hidden.has("payee") && !showHidden ? $('[name="amount"]') : payeeInput).focus();

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const type = $('[name="type"]').value;
      const amount = toNumber($('[name="amount"]').value);
      if (!Number.isFinite(amount) || amount <= 0) {
        alert(t("Montant invalide (saisir un montant positif ; le type indique le sens)."));
        return;
      }
      // Justificatif : action à appliquer après l'enregistrement de l'opération (null = rien à changer).
      const attKind = $('[name="att_kind"]').value;
      let attachmentAction = null;
      if (attKind === "") {
        if (tx && tx.attachment) attachmentAction = { action: "remove" };
      } else if (attKind === "link") {
        const url = $('[name="att_url"]').value.trim();
        if (!url) {
          alert(t("Indiquer un lien pour le justificatif, ou choisir « Aucun »."));
          return;
        }
        if (!tx || !tx.attachment || tx.attachment.kind !== "link" || tx.attachment.url !== url) {
          attachmentAction = { action: "set", kind: "link", url };
        }
      } else {
        const file = $('[name="att_file"]').files[0];
        if (file) {
          if (file.size > MAX_ATTACHMENT_BYTES) {
            alert(t("Le fichier dépasse {n} Mio.", { n: Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024) }));
            return;
          }
          attachmentAction = { action: "set", kind: "file", file };
        } else if (!tx || !tx.attachment || tx.attachment.kind !== "file") {
          alert(t("Choisir un fichier pour le justificatif, ou choisir « Aucun »."));
          return;
        }
      }
      const signed = (sign() * amount).toFixed(2);
      const optId = (name) => ($(`[name="${name}"]`).value ? Number($(`[name="${name}"]`).value) : null);
      const text = (name) => $(`[name="${name}"]`).value.trim() || null;
      const common = {
        date: $('[name="date"]').value,
        payment_method_id: optId("payment_method_id"),
        number: text("number"),
        label: text("label"),
        notes: text("notes"),
      };
      let analytic;
      if (splitMode) {
        const splits = [...lines.querySelectorAll(".split-row")].map((row) => ({
          category_id: row.querySelector(".s-category").value ? Number(row.querySelector(".s-category").value) : null,
          class_id: row.querySelector(".s-class").value ? Number(row.querySelector(".s-class").value) : null,
          amount: (sign() * toNumber(row.querySelector(".s-amount").value)).toFixed(2),
          label: row.querySelector(".s-label").value.trim() || null,
        }));
        if (!splits.length || splits.some((s) => s.amount === "NaN")) {
          alert(t("Ventilation incomplète : chaque ligne doit avoir un montant."));
          return;
        }
        analytic = { splits };
      } else {
        analytic = { category_id: optId("category_id"), class_id: optId("class_id") };
      }
      const state = reconciledEl.checked ? 2 : pointedEl.checked ? 1 : 0;
      const dueDate = $('[name="due_date"]').value || null;
      let service;
      let payload;
      if (tx) {
        // Une opération rapprochée reste modifiable (API 0.13.0+) ; changer ce qui compte dans les soldes
        // (montant, date, répartition d'une ventilation) déplace son solde rapproché : on le dit avant.
        const amountsOf = (splits) => splits.map((s) => Number(s.amount).toFixed(2)).join("|");
        const balanceChange = Number(signed) !== Number(tx.amount) || common.date !== tx.date
          || (analytic.splits && amountsOf(analytic.splits) !== amountsOf(tx.splits));
        if (tx.state === 2 && state === 2 && balanceChange
          && !confirm(t("Opération rapprochée : modifier son montant ou sa date change le solde rapproché. Continuer ?"))) return;
        service = "update_transaction";
        payload = { transaction_id: tx.id, amount: signed, state, due_date: dueDate, ...common, ...analytic };
        if (!isTransfer) {
          const name = payeeInput.value.trim();
          if (name) payload.payee_name = name;
          else payload.payee_id = null;
        }
      } else if (type.startsWith("transfer")) {
        const other = optId("other_account");
        if (!other) {
          alert(t("Choisir l'autre compte du virement."));
          return;
        }
        if (splitMode) {
          alert(t("Un virement ne se ventile pas : choisir une seule rubrique."));
          return;
        }
        const out = type === "transfer_out";
        service = "create_transfer";
        payload = {
          from_account_id: out ? accountId : other,
          to_account_id: out ? other : accountId,
          amount: amount.toFixed(2),
          [out ? "from_state" : "to_state"]: state,
          ...common,
          ...analytic,
        };
        delete payload.number;
      } else {
        service = "create_transaction";
        payload = { account_id: accountId, amount: signed, state, due_date: dueDate, ...common, ...analytic };
        const name = payeeInput.value.trim();
        if (name) payload.payee_name = name;
      }
      for (const key of Object.keys(payload)) if (payload[key] === null && !tx) delete payload[key];
      // Deux boutons « submit » à la création (créer et fermer / créer et enchaîner) : les désactiver
      // tous les deux pendant l'enregistrement, pas seulement celui qui a déclenché l'envoi.
      const submitButtons = [...form.querySelectorAll('button[type="submit"]')];
      submitButtons.forEach((b) => (b.disabled = true));
      try {
        // Virement créé : la jambe sur le compte choisi est celle qui porte le justificatif et la date limite.
        const transferDue = service === "create_transfer" && dueDate;
        const needsResult = !tx && (!!attachmentAction || !!transferDue);
        const result = await this._call(service, payload, needsResult);
        // result n'a la forme de la réponse API que si needsResult est vrai (sinon _call renvoie l'enveloppe
        // websocket brute, sans "source"/"destination"/"id" : txId n'est alors pas utilisé plus bas).
        const txId = tx ? tx.id : !needsResult ? undefined : service === "create_transfer" ? result[type === "transfer_out" ? "source" : "destination"].id : result.id;
        if (transferDue) await this._call("update_transaction", { transaction_id: txId, due_date: dueDate }, false);
        if (attachmentAction) {
          if (attachmentAction.action === "remove") {
            await this._call("delete_transaction_attachment", { transaction_id: txId }, false);
          } else if (attachmentAction.kind === "link") {
            await this._call("set_transaction_attachment_link", { transaction_id: txId, url: attachmentAction.url }, false);
          } else {
            await this._call("set_transaction_attachment_file", {
              transaction_id: txId,
              filename: attachmentAction.file.name,
              content_base64: await fileToBase64(attachmentAction.file),
              mime_type: attachmentAction.file.type || undefined,
            }, false);
          }
        }
        if (opts.onSaved) {
          opts.onSaved({ service, payload, accountId });
          return;
        }
        // « Créer et enchaîner » : encart gardé ouvert pour saisir la suivante, seuls les champs qui changent
        // vraiment d'une opération à l'autre repartent à vide (compte/type/date/mode de règlement/rubrique/
        // classe/date limite restent, c'est souvent la même série). Liste et soldes sont quand même
        // rafraîchis (sans passer par `_renderActive`, qui reconstruirait aussi l'encart).
        if (canChain && ev.submitter && ev.submitter.classList.contains("tx-create-chain")) {
          this._paintTxList();
          this._refreshSummary().catch(() => {}); // best-effort, comme ailleurs : l'encart reste utilisable sans
          filledFor = null; // sinon un même tiers resaisi d'affilée ne redéclenche pas le pré-remplissage
          payeeInput.value = "";
          $('[name="amount"]').value = "";
          $('[name="label"]').value = "";
          notesArea.value = "";
          notesArea.hidden = true;
          notesField.classList.remove("expanded");
          $(".notes-toggle").textContent = "+";
          if (splitMode) { lines.innerHTML = ""; setSplitMode(false); }
          // Tiers saisi absent des listes : il vient d'être créé. Relire les listes et les recopier dans `L`
          // (encart resté ouvert) pour que les suggestions et le pré-remplissage le connaissent dès la suivante.
          const newName = (payload.payee_name || "").toLowerCase();
          if (newName && !L.payees.some((p) => p.name.toLowerCase() === newName)) {
            try {
              Object.assign(L, await this._ensureLookups(true));
            } catch (_) { /* best-effort : la liste sera relue au prochain affichage */ }
          }
          submitButtons.forEach((b) => (b.disabled = false));
          payeeInput.focus();
          return;
        }
        container.innerHTML = "";
        this._lookups = null; // un tiers a pu être créé
        this._renderActive(true); // sur place : la liste ne remonte pas en haut
      } catch (err) {
        submitButtons.forEach((b) => (b.disabled = false));
        alert(errMsg(err));
      }
    });
  }

  // Panneau de modification en masse (décision 026) : rubrique, classe et tiers seulement — les seuls
  // champs qu'une opération rapprochée n'interdit pas de changer, puisqu'aucun des trois n'affecte un
  // solde. Rubrique et classe ont un état « ne pas modifier » distinct de « vider » (les opérations
  // sélectionnées n'ont pas forcément la même valeur au départ) ; le tiers se laisse vide pour ne pas
  // le toucher, avec une case à part pour le vider explicitement.
  _showBulkEditForm(container, ids, onClose) {
    const L = this._lookups;
    const KEEP = "__keep__";
    const treeSelect = (name, list) => {
      const options = [[KEEP, t("Ne pas modifier")], ["", t("— Aucune —")], ...list.filter((c) => c.active).map((c) => [c.id, `${"  ".repeat(c.depth)}${c.name}`])];
      return `<select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>`;
    };
    container.innerHTML = `
      <form class="entity-form tx-bulk-form">
        <label>${t("Rubrique")}${treeSelect("category_id", L.categories)}</label>
        <label>${t("Classe")}${treeSelect("class_id", L.classes)}</label>
        <label>${t("État")}<select name="state">${[[KEEP, t("Ne pas modifier")], ["0", t("Non pointée")], ["1", t("Pointée")], ["2", t("Rapprochée")]].map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>
        <label class="tiers-field f-payee full">${t("Tiers|champ")}
          <input type="text" name="payee" placeholder="${t("Ne pas modifier")}" autocomplete="off">
          <div class="tiers-suggestions" style="display: none;"></div>
        </label>
        <label class="check full"><input type="checkbox" name="clear_payee">${t("Vider le tiers (laisser le champ ci-dessus vide)")}</label>
        <div class="form-actions">
          <button type="submit">${t("Appliquer à {n} opération(s)", { n: ids.length })}</button>
          <button type="button" class="cancel">${t("Annuler")}</button>
        </div>
      </form>
    `;
    const form = container.querySelector("form");
    const $ = (sel) => form.querySelector(sel);
    this._payeeAutocomplete($('[name="payee"]'), $(".tiers-suggestions"), () => {});
    $(".cancel").addEventListener("click", () => (onClose ? onClose() : (container.innerHTML = "")));
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const payload = { ids };
      const catVal = $('[name="category_id"]').value;
      if (catVal !== KEEP) payload.category_id = catVal ? Number(catVal) : null;
      const clsVal = $('[name="class_id"]').value;
      if (clsVal !== KEEP) payload.class_id = clsVal ? Number(clsVal) : null;
      const payeeName = $('[name="payee"]').value.trim();
      if (payeeName) payload.payee_name = payeeName;
      else if ($('[name="clear_payee"]').checked) payload.payee_id = null;
      const stateVal = $('[name="state"]').value;
      const state = stateVal === KEEP ? null : Number(stateVal);
      const categorize = Object.keys(payload).length > 1;
      if (!categorize && state === null) {
        alert(t("Choisir au moins un champ à modifier (rubrique, classe, tiers ou état)."));
        return;
      }
      // Comme pour une seule opération : dé-rapprocher demande confirmation.
      const unreconciled = state !== null && state < 2
        ? ids.filter((id) => { const tx = this._txItems && this._txItems.get(id); return tx && tx.state === 2; }).length
        : 0;
      if (unreconciled && !confirm(t("{n} opération(s) rapprochée(s) dans la sélection : les dé-rapprocher ?", { n: unreconciled }))) return;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        const res = categorize ? await this._call("categorize_transactions", payload, true) : null;
        if (state !== null) await this._call("set_transactions_state", { ids, state }, false);
        const skipped = (res && res.skipped_split_ids) || [];
        this._txSelected.clear();
        if (onClose) onClose();
        await this._renderActive(true);
        if (skipped.length) {
          alert(t("{n} opération(s) ventilée(s) ignorée(s) pour la rubrique/classe (le tiers a quand même été appliqué).", { n: skipped.length }));
        }
      } catch (err) {
        submit.disabled = false;
        alert(errMsg(err));
      }
    });
  }

  // --- Import de relevé (décision 030) ------------------------------------------------------------
  // État gardé dans `this._import` tant que le volet affiche le même compte (rouvert à chaque rendu) :
  // accountId, file { name, base64 }, format, matchDays, csv (correspondance choisie à la main), preview
  // (réponse de l'aperçu), choices (Map index → { action, payee, category }), showDuplicates, result
  // (dernier import, pour l'annuler), batches (historique du compte).
  async _showImportPanel(container) {
    const imp = this._import;
    const L = this._lookups;
    const account = L.account.get(imp.accountId);
    if (!account) return;
    if (imp.matchDays == null) {
      try {
        imp.matchDays = (await this._call("get_import_settings", {}, true)).match_days;
      } catch (_) {
        imp.matchDays = 7;
      }
    }
    if (!imp.batches) {
      try {
        imp.batches = await this._items("list_import_batches", { account_id: imp.accountId, limit: 10 });
      } catch (_) {
        imp.batches = [];
      }
    }
    if (this._import !== imp || !container.isConnected) return; // fermé ou autre compte pendant le chargement
    const formats = [["auto", t("Automatique")], ["csv", "CSV"], ["ofx", "OFX / QFX"], ["camt053", "CAMT.053 (ISO 20022)"], ["mt940", "MT940"], ["qif", "QIF"]];
    container.innerHTML = `
      <div class="imp-panel">
        <span class="panel-title">${esc(t("Importer un relevé dans « {account} »", { account: account.name }))}</span>
        <p class="hint muted">${esc(t("Relevé téléchargé sur le site de la banque : CSV, OFX/QFX, CAMT.053, MT940 ou QIF. Rien n'est enregistré avant « Importer ». Une ligne déjà importée est ignorée ; une ligne de même montant qu'une opération saisie à la main, à quelques jours près, la complète au lieu de créer un doublon."))}</p>
        <form class="entity-form imp-form">
          <label class="full">${t("Fichier du relevé")}
            <input type="file" name="file" accept=".csv,.txt,.ofx,.qfx,.xml,.sta,.940,.mt940,.qif">
            ${imp.file ? `<span class="hint muted imp-current">${esc(t("Fichier lu : {name} (en choisir un autre pour le remplacer)", { name: imp.file.name }))}</span>` : ""}
          </label>
          <label>${t("Format")}<select name="format">${formats.map(([v, l]) => `<option value="${v}" ${v === (imp.format || "auto") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
          <label><span class="field-label">${t("Écart de dates toléré (jours)")}${fieldHelpButtonHtml(IMPORT_DAYS_HELP())}</span>
            <input type="number" name="match_days" min="0" max="60" value="${esc(imp.matchDays)}">
            ${fieldHintHtml(IMPORT_DAYS_HELP())}
          </label>
          <label class="check check-aligned"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="save_days">${t("Mémoriser")}${fieldHelpButtonHtml(t("Retenir cet écart pour les prochains imports"))}</span>${fieldHintHtml(t("Retenir cet écart pour les prochains imports"))}</label>
          <div class="form-actions">
            <button type="submit">${t("Analyser le fichier")}</button>
            <button type="button" class="cancel">${t("Fermer")}</button>
          </div>
        </form>
        <div class="imp-result"></div>
        <div class="imp-csv"></div>
        <div class="imp-preview"></div>
        <div class="imp-history"></div>
      </div>`;
    const panel = container.querySelector(".imp-panel");
    const form = panel.querySelector(".imp-form");
    const $ = (sel) => panel.querySelector(sel);
    const currency = account.currency;
    const close = () => {
      this._import = null;
      container.innerHTML = "";
    };
    $(".cancel").addEventListener("click", close);
    form.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".field-help");
      if (!btn) return;
      ev.preventDefault(); // dans un <label> : ne pas cocher la case
      toggleFieldHint(btn);
    });

    const paintResult = () => {
      const r = imp.result;
      $(".imp-result").innerHTML = !r ? "" : `
        <div class="imp-done">
          <span>✓ ${esc(t("Import terminé : {created} opération(s) créée(s), {matched} complétée(s), {skipped} ignorée(s).", r))}</span>
          <button type="button" class="secondary imp-undo" data-batch="${r.id}">${t("Annuler cet import")}</button>
        </div>`;
    };

    const paintHistory = () => {
      const batches = imp.batches || [];
      $(".imp-history").innerHTML = !batches.length ? "" : `
        <details class="imp-history-box">
          <summary>${esc(t("Imports précédents de ce compte ({n})", { n: batches.length }))}</summary>
          <div class="table-wrap"><table>
            <thead><tr><th>${t("Importé le")}</th><th>${t("Fichier")}</th><th>${t("Période")}</th><th class="num">${t("Créées")}</th><th class="num">${t("Complétées")}</th><th></th></tr></thead>
            <tbody>${batches.map((b) => `<tr>
              <td>${esc(frDate(String(b.created_at).slice(0, 10)))}</td>
              <td>${esc(b.filename || b.format)}</td>
              <td>${b.first_date ? esc(`${frDate(b.first_date)} → ${frDate(b.last_date)}`) : ""}</td>
              <td class="num">${b.created}</td><td class="num">${b.matched}</td>
              <td class="actions"><button type="button" class="imp-undo" data-batch="${b.id}" title="${esc(t("Annuler cet import"))}">↶</button></td>
            </tr>`).join("")}</tbody>
          </table></div>
        </details>`;
    };

    // Correspondance des colonnes d'un CSV : affichée dès qu'un CSV est lu, ouverte si elle pose problème.
    const DATE_FORMATS = ["%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%Y%m%d", "%d/%m/%y", "%d-%m-%y", "%d.%m.%y", "%m/%d/%Y", "%m/%d/%y"];
    const dateExample = (fmt) => fmt.replace("%d", "31").replace("%m", "12").replace("%Y", "2026").replace("%y", "26");
    const paintCsv = () => {
      const p = imp.preview;
      const box = $(".imp-csv");
      if (!p || !p.csv) {
        box.innerHTML = "";
        return;
      }
      const m = p.csv.mapping || {};
      const cols = p.csv.columns || [];
      const colSelect = (name, value, none = true) => `<select name="${name}">${none ? `<option value="">${t("— Aucune —")}</option>` : ""}${cols
        .map((c, i) => `<option value="${i}" ${value === i ? "selected" : ""}>${esc(`${i + 1}. ${c}`)}</option>`).join("")}</select>`;
      const formats = DATE_FORMATS.includes(m.date_format) || !m.date_format ? DATE_FORMATS : [m.date_format, ...DATE_FORMATS];
      const delimiters = [[";", ";"], [",", ","], ["\t", t("Tabulation")], ["|", "|"]];
      box.innerHTML = `
        <details class="imp-csv-box" ${p.error ? "open" : ""}>
          <summary>${t("Colonnes du fichier CSV")}</summary>
          <form class="entity-form imp-csv-form">
            <label>${t("Séparateur")}<select name="delimiter">${delimiters.map(([v, l]) => `<option value="${esc(v)}" ${m.delimiter === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
            <label>${t("Lignes à sauter avant le tableau")}<input type="number" name="skip_lines" min="0" max="100" value="${esc(m.skip_lines ?? 0)}"></label>
            <label class="check"><input type="checkbox" name="header" ${m.header ? "checked" : ""}>${t("Première ligne = noms des colonnes")}</label>
            <label>${t("Date")}${colSelect("date_column", m.date_column)}</label>
            <label>${t("Format de la date")}<select name="date_format">${formats.map((f) => `<option value="${esc(f)}" ${f === m.date_format ? "selected" : ""}>${esc(dateExample(f))}</option>`).join("")}</select></label>
            <label>${t("Montant (signé)")}${colSelect("amount_column", m.amount_column)}</label>
            <label>${t("Sens (débit / crédit)")}${colSelect("sign_column", m.sign_column)}</label>
            <label>${t("Débit")}${colSelect("debit_column", m.debit_column)}</label>
            <label>${t("Crédit")}${colSelect("credit_column", m.credit_column)}</label>
            <label>${t("Séparateur décimal")}<select name="decimal">${[[",", t("virgule (12,50)")], [".", t("point (12.50)")]].map(([v, l]) => `<option value="${v}" ${m.decimal === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
            <label>${t("Tiers|champ")}${colSelect("payee_column", m.payee_column)}</label>
            <label>${t("Référence de la banque")}${colSelect("reference_column", m.reference_column)}</label>
            <fieldset class="full imp-labels"><legend>${t("Libellé (colonnes réunies)")}</legend>${cols
              .map((c, i) => `<label class="check-inline"><input type="checkbox" name="label_columns" value="${i}" ${(m.label_columns || []).includes(i) ? "checked" : ""}>${esc(`${i + 1}. ${c}`)}</label>`).join("")}</fieldset>
            <p class="hint muted full">${esc(t("Montant : une colonne signée, ou une colonne Débit et une colonne Crédit. Une colonne « Sens » (D/C, Af/Bij…) rend négatif un montant toujours positif."))}</p>
            <div class="form-actions full"><button type="submit">${t("Relire avec ces colonnes")}</button></div>
          </form>
          ${(p.csv.sample || []).length ? `<div class="table-wrap imp-sample"><table>
            <thead><tr>${cols.map((c, i) => `<th>${esc(`${i + 1}. ${c}`)}</th>`).join("")}</tr></thead>
            <tbody>${p.csv.sample.map((row) => `<tr>${cols.map((_, i) => `<td>${esc(row[i] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>
          </table></div>` : ""}
        </details>`;
      const csvForm = box.querySelector("form");
      // Format de date et séparateur décimal : envoyés seulement s'ils ont été changés à la main ; sinon l'API les
      // devine de nouveau d'après les colonnes choisies (deviner sans colonne de montant donnait un mauvais séparateur).
      const touched = new Set();
      csvForm.addEventListener("change", (ev) => { if (ev.target.name) touched.add(ev.target.name); });
      csvForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const get = (name) => csvForm.querySelector(`[name="${name}"]`);
        const col = (name) => (get(name).value === "" ? null : Number(get(name).value));
        imp.csv = {
          delimiter: get("delimiter").value,
          skip_lines: Number(get("skip_lines").value) || 0,
          header: get("header").checked,
          date_column: col("date_column"),
          date_format: touched.has("date_format") ? get("date_format").value || null : null,
          amount_column: col("amount_column"),
          sign_column: col("sign_column"),
          debit_column: col("debit_column"),
          credit_column: col("credit_column"),
          decimal: touched.has("decimal") ? get("decimal").value : null,
          payee_column: col("payee_column"),
          reference_column: col("reference_column"),
          label_columns: [...csvForm.querySelectorAll('[name="label_columns"]:checked')].map((el) => Number(el.value)),
        };
        analyse();
      });
    };

    const categoryOptions = (selected) => `<option value="">${t("— Aucune —")}</option>${L.categories
      .filter((c) => c.active || String(c.id) === String(selected))
      .map((c) => `<option value="${c.id}" ${String(c.id) === String(selected) ? "selected" : ""}>${esc(`${"  ".repeat(c.depth)}${c.name}`)}</option>`).join("")}`;
    const SOURCES = {
      label: t("d'après un libellé de banque identique déjà importé"),
      similar: t("d'après un libellé de banque proche déjà importé"),
      payee: t("d'après un tiers existant"),
      file: t("nom donné par la banque (nouveau tiers)"),
    };
    // Colonnes « Opération dans My Bank » d'une opération existante : libellé saisi, tiers, rubrique (lecture seule).
    const existingCells = (m) => {
      const category = m.split ? t("Ventilée") : m.category_id != null && L.category.has(m.category_id) ? this._catPath(m.category_id) : "";
      return {
        labelCell: `<span>${esc(m.label || "—")}</span>`,
        payeeCell: `<span class="muted">${esc(m.payee_name || "")}</span>`,
        categoryCell: `<span class="muted">${esc(category)}</span>`,
      };
    };
    const rowHtml = (item) => {
      const c = imp.choices.get(item.index);
      const amount = Number(item.amount);
      let action = "";
      let labelCell = "";
      let payeeCell = "";
      let categoryCell = "";
      if (item.status === "duplicate" && !item.probable) {
        action = `<span class="badge">${t("Déjà importée")}</span>`;
        if (item.match) ({ labelCell, payeeCell, categoryCell } = existingCells(item.match)); // l'opération déjà importée
      } else if (item.status === "duplicate") {
        // même opération déjà importée depuis un autre fichier (autre format) : ignorée sauf choix contraire
        const m = item.match || {};
        action = `<select class="imp-action">${[["skip", t("Ignorer (déjà importée)")], ["create", t("Créer quand même")]]
          .map(([v, l]) => `<option value="${v}" ${v === c.action ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`
          // ignorée : l'opération déjà importée est dans les colonnes de droite ; créée quand même : ces colonnes
          // deviennent des champs, la ligne de détail reste le seul rappel de l'opération existante
          + (c.action === "create" ? `<div class="imp-source muted">${esc(t("Déjà importée depuis un autre fichier : {date} · {label}", { date: frDate(m.date), label: m.label || m.payee_name || "—" }))}</div>` : "");
        if (c.action !== "create") ({ labelCell, payeeCell, categoryCell } = existingCells(m));
        if (c.action === "create") {
          payeeCell = `<input type="text" class="imp-payee" list="imp-payees" value="${esc(c.payee)}" placeholder="${esc(t("Tiers|champ"))}">`;
          categoryCell = `<select class="imp-cat">${categoryOptions(c.category)}</select>`;
        }
      } else {
        const options = item.candidates.map((cand) => [
          `match:${cand.transaction_id}`,
          t("Compléter l'opération du {date} : {label} ({gap})", {
            date: frDate(cand.date),
            label: cand.label || cand.payee_name || "—",
            gap: cand.day_gap === 0 ? t("même jour") : t("{n} j d'écart", { n: cand.day_gap }),
          }),
        ]);
        options.push(["create", t("Créer une opération")], ["skip", t("Ignorer cette ligne")]);
        action = `<select class="imp-action">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === c.action ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
        if (c.action === "create") {
          const source = item.suggestion && SOURCES[item.suggestion.source];
          payeeCell = `<input type="text" class="imp-payee" list="imp-payees" value="${esc(c.payee)}" placeholder="${esc(t("Tiers|champ"))}">`
            + (source ? `<div class="imp-source muted">${esc(source)}</div>` : "");
          categoryCell = `<select class="imp-cat">${categoryOptions(c.category)}</select>`;
        } else if (c.action.startsWith("match:")) {
          const cand = item.candidates.find((x) => `match:${x.transaction_id}` === c.action);
          if (cand) ({ labelCell, payeeCell, categoryCell } = existingCells(cand));
        }
      }
      return `<tr data-index="${item.index}" class="imp-${item.status} ${c && c.action === "skip" ? "imp-skipped" : ""}">
        <td>${esc(frDate(item.date))}</td>
        <td class="imp-label">${esc(item.label)}</td>
        <td class="num ${amount < 0 ? "neg" : "pos"}">${fmtMoney(amount, currency)}</td>
        <td class="imp-action-cell">${action}</td>
        <td class="g-start imp-label">${labelCell}</td><td>${payeeCell}</td><td>${categoryCell}</td>
      </tr>`;
    };
    const counts = () => {
      let create = 0;
      let match = 0;
      for (const item of imp.preview.items) {
        if (item.status === "duplicate" && !item.probable) continue;
        const a = imp.choices.get(item.index).action;
        if (a === "create") create += 1;
        else if (a.startsWith("match:")) match += 1;
      }
      return { create, match };
    };
    const paintButton = () => {
      const btn = $(".imp-go");
      if (!btn) return;
      const n = counts();
      btn.textContent = t("Importer : {create} à créer, {match} à compléter", n);
      btn.disabled = !n.create && !n.match;
    };
    // Opérations du compte sur la période du relevé qu'aucune ligne ne reconnaît, selon les choix en cours : l'API
    // les donne pour la proposition par défaut (`unmatched`) ; relier une ligne à une autre opération libère celle
    // proposée d'abord, qui rejoint la liste (et celle choisie la quitte).
    const unmatched = () => {
      const p = imp.preview;
      const known = new Map((p.unmatched || []).map((u) => [u.transaction_id, u]));
      const used = new Set();
      const add = (s, imported) => {
        if (s && !known.has(s.transaction_id) && s.date >= p.first_date && s.date <= p.last_date) {
          known.set(s.transaction_id, { ...s, imported });
        }
      };
      for (const item of p.items) {
        if (item.status === "duplicate" && !item.probable) {
          if (item.match) used.add(item.match.transaction_id);
          continue;
        }
        const action = imp.choices.get(item.index).action;
        if (item.status === "duplicate") { // déjà importée depuis un autre fichier : la même, sauf « créer quand même »
          if (item.match && action === "skip") used.add(item.match.transaction_id);
          else add(item.match, true);
          continue;
        }
        for (const cand of [item.match, ...item.candidates]) add(cand, false);
        if (action.startsWith("match:")) used.add(Number(action.slice(6)));
      }
      return [...known.values()].filter((u) => !used.has(u.transaction_id))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.transaction_id - b.transaction_id));
    };
    const paintUnmatched = () => {
      const box = $(".imp-unmatched");
      const p = imp.preview;
      // API avant 0.15.0 : pas de `unmatched`, la liste serait fausse (« aucune absente ») → section masquée
      if (!box || !p || p.error || !p.items.length || !Array.isArray(p.unmatched)) return;
      const list = unmatched();
      const cents = (rows) => rows.reduce((sum, u) => sum + Math.round(Number(u.amount) * 100), 0) / 100;
      const pointed = list.filter((u) => u.state >= 1);
      const stateLabel = (st) => (st === 2 ? t("Rapprochée") : st === 1 ? t("Pointée") : t("Non pointée"));
      box.innerHTML = list.length ? `
        <div class="imp-summary ${pointed.length ? "warn" : ""}">${esc(t("Dans My Bank, absentes du relevé : {n} opération(s), total {total} (dont pointées ou rapprochées : {pointed})", {
          n: list.length, total: fmtMoney(cents(list), currency), pointed: fmtMoney(cents(pointed), currency),
        }))}</div>
        <div class="hint muted">${esc(t("Opérations du compte du {first} au {last} qu'aucune ligne du fichier ne reconnaît : doublon saisi à la main, opération pointée avant son passage à la banque, montant mal saisi… Quand tout le relevé est déjà dans le compte, un écart de solde vient de là.", {
          first: frDate(p.first_date), last: frDate(p.last_date),
        }))}</div>
        <div class="table-wrap"><table class="imp-unmatched-table">
          <thead><tr><th>${t("Date")}</th><th>${t("Libellé saisi")}</th><th>${t("Tiers|champ")}</th><th class="num">${t("Montant")}</th><th>${t("État")}</th></tr></thead>
          <tbody>${list.map((u) => `<tr>
            <td>${esc(frDate(u.date))}</td>
            <td class="imp-label">${esc(u.label || "—")}${u.imported ? `<div class="imp-source muted">${esc(t("importée depuis un autre relevé"))}</div>` : ""}</td>
            <td class="muted">${esc(u.payee_name || "")}</td>
            <td class="num ${Number(u.amount) < 0 ? "neg" : "pos"}">${fmtMoney(Number(u.amount), currency)}</td>
            <td>${esc(stateLabel(u.state))}</td>
          </tr>`).join("")}</tbody>
        </table></div>`
        : `<div class="hint muted">${esc(t("Aucune opération du compte entre le {first} et le {last} n'est absente du relevé.", {
          first: frDate(p.first_date), last: frDate(p.last_date),
        }))}</div>`;
    };
    const paintPreview = () => {
      const p = imp.preview;
      const box = $(".imp-preview");
      if (!p) {
        box.innerHTML = "";
        return;
      }
      if (p.error) {
        box.innerHTML = `<div class="error">${esc(p.error)}</div>`;
        return;
      }
      const sb = p.statement_balance;
      const balance = sb ? `<div class="imp-balance ${Number(sb.difference) === 0 ? "ok" : ""}">${esc(t(
        "Solde du relevé au {date} : {statement} · solde pointé du compte après import : {after} · écart : {diff}",
        { date: frDate(sb.date), statement: fmtMoney(sb.statement, currency), after: fmtMoney(sb.pointed_after_import, currency), diff: fmtMoney(sb.difference, currency) },
      ))}</div>` : "";
      const visible = p.items.filter((i) => imp.showDuplicates || i.status !== "duplicate");
      box.innerHTML = `
        <div class="imp-summary">${esc(t("{total} ligne(s) du {first} au {last} : {new} nouvelle(s), {match} déjà saisie(s) à la main, {duplicate} déjà importée(s).", {
          ...p.counts, first: frDate(p.first_date), last: frDate(p.last_date), new: p.counts.new,
        }))}</div>
        ${p.counts.probable ? `<div class="hint muted">${esc(t("Dont {n} déjà importée(s) depuis un autre fichier (même montant, date proche) : ignorée(s) sauf choix contraire.", { n: p.counts.probable }))}</div>` : ""}
        ${balance}
        ${(p.warnings || []).map((w) => `<div class="hint imp-warning">⚠ ${esc(w)}</div>`).join("")}
        ${p.counts.duplicate ? `<label class="check-inline"><input type="checkbox" class="imp-show-dup" ${imp.showDuplicates ? "checked" : ""}>${t("Afficher les lignes déjà importées")}</label>` : ""}
        <datalist id="imp-payees">${L.payees.filter((x) => x.active).map((x) => `<option value="${esc(x.name)}"></option>`).join("")}</datalist>
        ${visible.length ? `<div class="table-wrap"><table class="imp-table">
          <thead>
            <tr class="imp-groups"><th colspan="3" class="g-file">${t("Fichier importé")}</th><th rowspan="2" class="imp-action-cell">${t("Action")}</th><th colspan="3" class="g-start g-ops">${t("Opération dans My Bank")}</th></tr>
            <tr><th>${t("Date")}</th><th>${t("Libellé de la banque")}</th><th class="num">${t("Montant")}</th><th class="g-start">${t("Libellé saisi")}</th><th>${t("Tiers|champ")}</th><th>${t("Rubrique")}</th></tr>
          </thead>
          <tbody>${visible.map(rowHtml).join("")}</tbody>
        </table></div>` : `<div class="empty">${t("Tout ce relevé est déjà importé.")}</div>`}
        <div class="imp-unmatched"></div>
        <div class="form-actions"><button type="button" class="imp-go"></button></div>`;
      paintButton();
      paintUnmatched();
    };

    const fail = (err) => {
      imp.preview = { error: errMsg(err), items: [], counts: {} };
      paintCsv();
      paintPreview();
    };
    const analyse = async () => {
      const fileInput = form.querySelector('[name="file"]');
      const file = fileInput.files && fileInput.files[0];
      imp.format = form.querySelector('[name="format"]').value;
      const days = Number(form.querySelector('[name="match_days"]').value);
      if (!Number.isInteger(days) || days < 0 || days > 60) {
        alert(t("Écart de dates : un nombre de jours entre 0 et 60."));
        return;
      }
      imp.matchDays = days;
      if (file && file !== imp.fileObj) { // le même objet File : déjà lu (le champ n'est pas toujours vidé)
        if (file.size > MAX_IMPORT_BYTES) {
          alert(t("Le fichier dépasse {n} Mio.", { n: Math.round(MAX_IMPORT_BYTES / 1024 / 1024) }));
          return;
        }
        imp.file = { name: file.name, base64: await fileToBase64(file) };
        imp.fileObj = file;
        imp.csv = null; // autre fichier : correspondance des colonnes à revoir (celle retenue pour le compte d'abord)
        fileInput.value = "";
        const current = panel.querySelector(".imp-current");
        if (current) current.remove();
      }
      if (!imp.file) {
        alert(t("Choisir le fichier du relevé."));
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      $(".imp-preview").innerHTML = `<div class="loading">${t("Analyse du fichier…")}</div>`;
      try {
        if (form.querySelector('[name="save_days"]').checked) {
          await this._call("update_import_settings", { match_days: days }, false);
          form.querySelector('[name="save_days"]').checked = false;
        }
        const payload = { account_id: imp.accountId, content_base64: imp.file.base64, filename: imp.file.name, format: imp.format, match_days: days };
        if (imp.csv) payload.csv = imp.csv;
        imp.preview = await this._call("preview_bank_import", payload, true);
        imp.choices = new Map();
        for (const item of imp.preview.items) {
          const sug = item.suggestion || {};
          imp.choices.set(item.index, {
            action: item.status === "match" ? `match:${item.match.transaction_id}` : item.status === "duplicate" ? "skip" : "create",
            payee: sug.payee_name || "",
            category: sug.category_id || "",
          });
        }
        imp.result = null;
        paintResult();
        paintCsv();
        paintPreview();
      } catch (err) {
        fail(err);
      } finally {
        submit.disabled = false;
      }
    };
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      analyse();
    });

    const previewBox = $(".imp-preview");
    previewBox.addEventListener("change", (ev) => {
      if (ev.target.matches(".imp-show-dup")) {
        imp.showDuplicates = ev.target.checked;
        paintPreview();
        return;
      }
      const tr = ev.target.closest("tr[data-index]");
      if (!tr) return;
      const c = imp.choices.get(Number(tr.dataset.index));
      if (ev.target.matches(".imp-action")) {
        c.action = ev.target.value;
        const item = imp.preview.items.find((i) => i.index === Number(tr.dataset.index));
        tr.outerHTML = rowHtml(item);
        paintButton();
        paintUnmatched();
      } else if (ev.target.matches(".imp-cat")) {
        c.category = ev.target.value;
      }
    });
    previewBox.addEventListener("input", (ev) => {
      if (!ev.target.matches(".imp-payee")) return;
      imp.choices.get(Number(ev.target.closest("tr").dataset.index)).payee = ev.target.value;
    });
    previewBox.addEventListener("click", async (ev) => {
      const go = ev.target.closest(".imp-go");
      if (!go) return;
      const decisions = [];
      for (const item of imp.preview.items) {
        if (item.status === "duplicate" && !item.probable) continue;
        const c = imp.choices.get(item.index);
        if (c.action === "skip") {
          decisions.push({ index: item.index, action: "skip" });
        } else if (c.action.startsWith("match:")) {
          decisions.push({ index: item.index, action: "match", transaction_id: Number(c.action.slice(6)) });
        } else {
          const d = { index: item.index, action: "create", category_id: c.category ? Number(c.category) : null };
          const name = c.payee.trim();
          const sug = item.suggestion || {};
          if (!name) d.payee_id = null;
          else if (sug.payee_id && name === sug.payee_name) d.payee_id = sug.payee_id;
          else d.payee_name = name;
          decisions.push(d);
        }
      }
      go.disabled = true;
      try {
        const payload = {
          account_id: imp.accountId, content_base64: imp.file.base64, filename: imp.file.name, format: imp.format,
          match_days: imp.matchDays, decisions,
        };
        if (imp.csv) payload.csv = imp.csv;
        imp.result = await this._call("import_bank_statement", payload, true);
        imp.preview = null;
        imp.file = null;
        imp.csv = null;
        imp.batches = null; // relu avec le nouveau lot
        this._lookups = null; // tiers créés par l'import
        this._renderActive(true); // liste et soldes à jour ; le panneau est rouvert avec le résultat
      } catch (err) {
        go.disabled = false;
        alert(errMsg(err));
      }
    });
    panel.addEventListener("click", async (ev) => {
      const undo = ev.target.closest(".imp-undo");
      if (!undo) return;
      if (!confirm(t("Annuler cet import ? Les opérations qu'il a créées sont supprimées, celles qu'il a complétées retrouvent leur état d'avant."))) return;
      undo.disabled = true;
      try {
        const res = await this._call("delete_import_batch", { batch_id: Number(undo.dataset.batch) }, true);
        imp.result = null;
        imp.batches = null;
        this._lookups = null;
        await this._renderActive(true);
        alert(t("Import annulé : {deleted} opération(s) supprimée(s), {restored} remise(s) dans leur état d'avant.", res || { deleted: 0, restored: 0 }));
      } catch (err) {
        undo.disabled = false;
        alert(errMsg(err));
      }
    });

    paintResult();
    paintCsv();
    paintPreview();
    paintHistory();
  }

  // --- Échéancier --------------------------------------------------------------------------------

  async _renderSchedules() {
    await this._ensureLookups();
    const [schedules, upcoming, settings] = await Promise.all([
      this._items("list_schedules"),
      this._items("list_upcoming_occurrences", { days: TERM_DAYS }),
      this._call("get_schedule_settings", {}, true),
    ]);
    this._schedItems = new Map(schedules.map((s) => [s.id, s]));
    this._refreshAlerts([schedules, upcoming]);
    const endDate = new Map(endingSchedules(schedules, upcoming).map((e) => [e.schedule.id, e.last.date]));
    const upcomingHtml = upcoming
      .map((o) => {
        const s = this._schedItems.get(o.schedule_id);
        const entry = autoEntryDate(o.date, s, settings);
        return `<div class="tx-row ${o.overdue ? "overdue" : ""}" data-schedule="${o.schedule_id}" data-rank="${o.rank}">
          <div class="tx-main">
            <div class="tx-info">
              <div class="tx-desc">${esc(o.label)}</div>
              <div class="tx-sub">${esc([
                frDate(o.date),
                o.overdue ? t("en retard") : "",
                entry ? t("inscription auto le {date}", { date: frDate(entry) }) : "",
                this._schedAccounts(s),
                o.auto ? "" : t("saisie manuelle"),
              ].filter(Boolean).join(" · "))}</div>
            </div>
            <div class="tx-right">
              <div class="tx-amounts"><div class="tx-amount ${Number(o.amount) > 0 ? "credit" : Number(o.amount) < 0 ? "debit" : ""}">${Number(o.amount) > 0 ? "+" : ""}${fmtMoney(o.amount, this._currency(o.account_id))}</div></div>
              <div class="tx-actions">
                <button class="occ-generate" title="${t("Saisir l'opération maintenant")}"><ha-icon icon="mdi:check-circle-outline"></ha-icon></button>
                <button class="occ-skip" title="${t("Sauter cette échéance")}"><ha-icon icon="mdi:skip-next-outline"></ha-icon></button>
              </div>
            </div>
          </div>
        </div>`;
      })
      .join("");
    const rowHtml = (s) => {
        const globalEntry = s.auto && s.use_global_lead_days && s.next_date ? autoEntryDate(s.next_date, s, settings) : null;
        const sub = [
          this._schedAccounts(s),
          freqLabel(s),
          s.next_date ? t("prochaine : {date}", { date: frDate(s.next_date) }) : t("terminée"),
          s.total_occurrences ? t("{done}/{total} générées", { done: s.generated, total: s.total_occurrences }) : "",
          s.active ? "" : t("inactive"),
          s.auto ? "" : t("saisie manuelle"),
          s.auto && s.use_global_lead_days
            ? (globalEntry ? t("réglage global ({date})", { date: frDate(globalEntry) }) : t("réglage global"))
            : "",
        ].filter(Boolean);
        const amount = s.next_amount ?? s.amount;
        return `<div class="tx-row ${s.active ? "" : "future"}" data-id="${s.id}">
          <div class="tx-main">
            <div class="tx-info">
              <div class="tx-desc">${esc(s.label)}${s.mode === "installments" ? ` <span class="badge">${t("échéancier")}</span>` : ""}${endDate.has(s.id) ? ` <span class="badge warn" title="${t("Dernière échéance dans les {n} jours", { n: TERM_DAYS })}">${t("fin le {date}", { date: esc(frDate(endDate.get(s.id))) })}</span>` : ""}</div>
              <div class="tx-sub">${esc(sub.join(" · "))}</div>
            </div>
            <div class="tx-right">
              <div class="tx-amounts"><div class="tx-amount ${Number(amount) > 0 ? "credit" : Number(amount) < 0 ? "debit" : ""}">${Number(amount) > 0 ? "+" : ""}${fmtMoney(amount, this._currency(s.account_id))}</div></div>
              <div class="tx-actions">
                <button class="grid" title="${t("Échéances")}">📅</button>
                <button class="edit" title="${t("Modifier")}">✎</button>
                <button class="del" title="${t("Supprimer")}">✕</button>
              </div>
            </div>
          </div>
        </div>`;
    };
    // Filtres (compte, rubrique sous-rubriques comprises, tiers, libellé) et regroupement par rubrique :
    // tout se fait dans la carte, sur la liste déjà lue ; l'état est gardé le temps de la session.
    const f = this._schedFilters || (this._schedFilters = { account: "", category: "", payee: "", text: "", group: this._schedGroupPref() });
    const usedAccounts = new Set(schedules.flatMap((x) => [x.account_id, x.transfer_account_id]).filter((id) => id != null));
    const usedPayees = new Set(schedules.map((x) => x.payee_id).filter((id) => id != null));
    const usedCats = new Set(schedules.map((x) => x.category_id).filter((id) => id != null));
    const catsShown = this._lookups.categories.filter((c) => usedCats.has(c.id) || this._lookups.categories.some((d) => usedCats.has(d.id) && this._catAncestors(d.id).includes(c.id)));
    const filterHtml = `
      <div class="tx-toolbar sched-filters">
        <select class="sf-account" title="${t("Compte")}"><option value="">${t("Tous les comptes")}</option>${this._lookups.accounts.filter((a) => usedAccounts.has(a.id)).map((a) => `<option value="${a.id}" ${String(a.id) === f.account ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <select class="sf-category" title="${t("Rubrique")}"><option value="">${t("Toutes les rubriques")}</option><option value="none" ${f.category === "none" ? "selected" : ""}>${t("Sans rubrique")}</option>${catsShown.map((c) => `<option value="${c.id}" ${String(c.id) === f.category ? "selected" : ""}>${esc("\u00a0\u00a0".repeat(c.depth) + c.name)}</option>`).join("")}</select>
        <select class="sf-payee" title="${t("Tiers|champ")}"><option value="">${t("Tous les tiers")}</option>${this._lookups.payees.filter((x) => usedPayees.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, LOCALE, { sensitivity: "base" })).map((x) => `<option value="${x.id}" ${String(x.id) === f.payee ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <input type="search" class="sf-text" placeholder="${t("Libellé ou notes")}" value="${esc(f.text)}">
        <label class="check-inline"><input type="checkbox" class="sf-group" ${f.group ? "checked" : ""}> ${t("Regrouper par rubrique")}</label>
        <button type="button" class="secondary sf-reset">${t("Réinitialiser")}</button>
      </div>
      <div class="tx-count sf-count"></div>`;
    const matches = (x) => {
      if (f.account && x.account_id !== Number(f.account) && x.transfer_account_id !== Number(f.account)) return false;
      if (f.category === "none" && x.category_id != null) return false;
      if (f.category && f.category !== "none" && (x.category_id == null || !(x.category_id === Number(f.category) || this._catAncestors(x.category_id).includes(Number(f.category))))) return false;
      if (f.payee && x.payee_id !== Number(f.payee)) return false;
      if (f.text) {
        const needle = f.text.toLocaleLowerCase(LOCALE);
        const payee = x.payee_id != null ? (this._lookups.payee.get(x.payee_id) || {}).name || "" : "";
        if (![x.label, x.notes || "", payee].some((v) => v.toLocaleLowerCase(LOCALE).includes(needle))) return false;
      }
      return true;
    };
    const catRank = new Map(this._lookups.categories.map((c, i) => [c.id, i]));
    const listHtmlOf = () => {
      const kept = schedules.filter(matches);
      if (!kept.length) return { html: "", count: 0 };
      if (!f.group) return { html: kept.map(rowHtml).join(""), count: kept.length };
      const groups = new Map();
      for (const x of kept) {
        const key = x.category_id != null && this._lookups.category.has(x.category_id) ? x.category_id : null;
        groups.set(key, [...(groups.get(key) || []), x]);
      }
      const keys = [...groups.keys()].sort((a, b) => (a === null) - (b === null) || (catRank.get(a) ?? 0) - (catRank.get(b) ?? 0));
      const html = keys.map((key) => {
        const rows = groups.get(key);
        const title = key === null ? t("Sans rubrique") : this._catPath(key);
        return `<div class="sched-group"><div class="sched-group-head"><span>${esc(title)}</span><span class="muted">${rows.length}</span></div>${rows.map(rowHtml).join("")}</div>`;
      }).join("");
      return { html, count: kept.length };
    };
    this._bodyEl.innerHTML = `
      <div class="toolbar sched-toolbar">
        <label class="check-inline"><input type="checkbox" class="g-auto-enabled" ${settings.auto_entry_enabled ? "checked" : ""}>${t("Saisie automatique de toutes les opérations")}</label>
        <label class="check-inline g-auto-days" ${settings.auto_entry_enabled ? "" : "hidden"}><input type="number" class="g-auto-days-input" min="0" max="90" value="${settings.auto_entry_days_before_month_start}">${t("jours avant le 1er du mois")}</label>
        <button class="add">+ ${t("Opération planifiée")}</button>
      </div>
      <div class="form-container"></div>
      <div class="month-sep">${t("Opérations planifiées")}</div>
      ${schedules.length ? filterHtml : ""}
      <div class="sched-list">${schedules.length ? "" : `<div class="empty">${t("Aucune opération planifiée.")}</div>`}</div>
      <div class="month-sep">${t("À venir (30 jours)")}</div>
      <div class="upcoming-list">${upcomingHtml || `<div class="empty">${t("Aucune échéance dans les 30 prochains jours.")}</div>`}</div>
    `;
    const formContainer = this._bodyEl.querySelector(".form-container");
    this._bodyEl.querySelector(".add").addEventListener("click", () => this._showScheduleForm(formContainer, null));
    const schedList = this._bodyEl.querySelector(".sched-list");
    const paintList = () => {
      if (!schedules.length) return;
      const { html, count } = listHtmlOf();
      schedList.innerHTML = html || `<div class="empty">${t("Aucune opération planifiée ne correspond aux filtres.")}</div>`;
      const filtered = f.account || f.category || f.payee || f.text;
      this._bodyEl.querySelector(".sf-count").textContent = filtered ? t("{n} planification(s) sur {total}", { n: count, total: schedules.length }) : "";
    };
    if (schedules.length) {
      const bar = this._bodyEl.querySelector(".sched-filters");
      const sync = () => {
        f.account = bar.querySelector(".sf-account").value;
        f.category = bar.querySelector(".sf-category").value;
        f.payee = bar.querySelector(".sf-payee").value;
        f.text = bar.querySelector(".sf-text").value.trim();
        if (f.group !== bar.querySelector(".sf-group").checked) {
          f.group = bar.querySelector(".sf-group").checked;
          try { window.localStorage.setItem(SCHED_GROUP_KEY, f.group ? "1" : "0"); } catch (e) { /* stockage indisponible */ }
        }
        paintList();
      };
      bar.addEventListener("change", sync);
      bar.querySelector(".sf-text").addEventListener("input", sync);
      bar.querySelector(".sf-reset").addEventListener("click", () => {
        Object.assign(f, { account: "", category: "", payee: "", text: "" });
        for (const sel of [".sf-account", ".sf-category", ".sf-payee", ".sf-text"]) bar.querySelector(sel).value = "";
        paintList();
      });
      paintList();
    }
    const gEnabled = this._bodyEl.querySelector(".g-auto-enabled");
    const gDays = this._bodyEl.querySelector(".g-auto-days");
    const gDaysInput = this._bodyEl.querySelector(".g-auto-days-input");
    gEnabled.addEventListener("change", async () => {
      gDays.hidden = !gEnabled.checked;
      try {
        await this._call("update_schedule_settings", { auto_entry_enabled: gEnabled.checked }, false);
        this._renderActive();
      } catch (err) {
        alert(errMsg(err));
      }
    });
    gDaysInput.addEventListener("change", async () => {
      try {
        await this._call("update_schedule_settings", { auto_entry_days_before_month_start: Number(gDaysInput.value) || 0 }, false);
        this._renderActive();
      } catch (err) {
        alert(errMsg(err));
      }
    });
    this._bodyEl.querySelector(".upcoming-list").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("button");
      const row = ev.target.closest("[data-schedule]");
      if (!btn || !row) return;
      const data = { schedule_id: Number(row.dataset.schedule), rank: Number(row.dataset.rank) };
      const service = btn.classList.contains("occ-generate") ? "generate_occurrence" : "skip_occurrence";
      if (service === "generate_occurrence" && !confirm(t("Saisir cette opération maintenant ?"))) return;
      if (service === "skip_occurrence" && !confirm(t("Sauter cette échéance (elle ne sera pas saisie) ?"))) return;
      btn.disabled = true;
      try {
        await this._call(service, data, false);
        this._renderActive();
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    });
    schedList.addEventListener("click", async (ev) => {
      const btn = ev.target.closest("button");
      const row = ev.target.closest(".tx-row[data-id]");
      if (!btn || !row) return;
      const s = this._schedItems.get(Number(row.dataset.id));
      if (btn.classList.contains("edit")) {
        this._showScheduleForm(formContainer, s);
      } else if (btn.classList.contains("grid")) {
        this._showOccurrences(formContainer, s);
      } else if (btn.classList.contains("del")) {
        if (!confirm(t("Supprimer « {label} » ? Les opérations déjà saisies restent.", { label: s.label }))) return;
        try {
          await this._call("delete_schedule", { schedule_id: s.id }, false);
          this._renderActive();
        } catch (err) {
          alert(errMsg(err));
        }
      }
    });
    // « Voir » du bandeau : panneau des échéances de la planification
    const open = this._openSchedule && this._schedItems.get(this._openSchedule);
    this._openSchedule = null;
    if (open) await this._showOccurrences(formContainer, open);
  }

  // Identifiants des rubriques ancêtres (parent, grand-parent…), du plus proche au plus lointain.
  _catAncestors(id) {
    const out = [];
    let c = this._lookups.category.get(id);
    while (c && c.parent_id != null && !out.includes(c.parent_id)) {
      out.push(c.parent_id);
      c = this._lookups.category.get(c.parent_id);
    }
    return out;
  }

  // « Logement › Électricité » : nom complet d'une rubrique, pour un titre de groupe.
  _catPath(id) {
    const c = this._lookups.category.get(id);
    if (!c) return "";
    return [...this._catAncestors(id).reverse().map((a) => (this._lookups.category.get(a) || {}).name), c.name].filter(Boolean).join(" › ");
  }

  _schedGroupPref() {
    try { return window.localStorage.getItem(SCHED_GROUP_KEY) !== "0"; } catch (e) { return true; }
  }

  _schedAccounts(s) {
    if (!s) return "";
    const name = (id) => (this._lookups.account.get(id) || {}).name || t("compte {id}", { id });
    if (!s.transfer_account_id) return name(s.account_id);
    return Number(s.amount) <= 0
      ? `${name(s.account_id)} → ${name(s.transfer_account_id)}`
      : `${name(s.transfer_account_id)} → ${name(s.account_id)}`;
  }

  // Tiers : autocomplétion maison (le <datalist> natif est peu fiable sur mobile), dès 3 caractères.
  // Clavier : ↓ / ↑ parcourent les suggestions, Entrée ou Tab valident celle en surbrillance ;
  // Entrée passe ensuite au champ `next` (Tab y va de lui-même).
  _payeeAutocomplete(input, box, onPick, next) {
    let active = -1;
    const items = () => [...box.querySelectorAll("[data-name]")];
    const open = () => box.style.display !== "none" && items().length > 0;
    const highlight = (i) => {
      active = i;
      items().forEach((el, j) => el.classList.toggle("active", j === i));
      if (i >= 0) items()[i].scrollIntoView({ block: "nearest" });
    };
    const pick = (name) => {
      input.value = name;
      box.style.display = "none";
      active = -1;
      onPick(name);
    };
    const suggest = () => {
      const value = input.value.trim().toLowerCase();
      const payees = this._lookups ? this._lookups.payees : [];
      const matches = value.length < 3 ? [] : payees.filter((p) => p.active && p.name.toLowerCase().includes(value)).slice(0, 8);
      box.innerHTML = matches.map((p) => `<div data-name="${esc(p.name)}">${esc(p.name)}</div>`).join("");
      box.style.display = matches.length ? "block" : "none";
      active = -1;
    };
    input.addEventListener("input", () => {
      suggest();
      // Liste périmée (tiers créé depuis par cette carte ou une autre) : relue en arrière-plan, puis suggestions refaites.
      if (this._lookupsStale || !this._lookups) {
        // champ toujours en cours de saisie (dans le shadow DOM de la carte : activeElement de sa racine)
        this._ensureLookups().then(() => input.getRootNode().activeElement === input && suggest()).catch(() => {});
      }
    });
    input.addEventListener("keydown", (ev) => {
      if (!open()) return;
      const n = items().length;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        highlight((active + 1) % n);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        highlight(active <= 0 ? n - 1 : active - 1);
      } else if (ev.key === "Escape") {
        box.style.display = "none";
      } else if ((ev.key === "Enter" || ev.key === "Tab") && active >= 0) {
        if (ev.key === "Enter") ev.preventDefault(); // ne pas valider le formulaire
        pick(items()[active].dataset.name);
        if (ev.key === "Enter" && next) next.focus();
      }
    });
    box.addEventListener("mousedown", (ev) => {
      const item = ev.target.closest("[data-name]");
      if (!item) return;
      ev.preventDefault();
      pick(item.dataset.name);
    });
    input.addEventListener("blur", () => {
      setTimeout(() => (box.style.display = "none"), 150);
      onPick(input.value.trim());
    });
  }

  _showScheduleForm(container, s) {
    const L = this._lookups;
    const accounts = L.accounts.filter((a) => !a.closed || (s && (a.id === s.account_id || a.id === s.transfer_account_id)));
    const accountId = s ? s.account_id : (this._txAccountId || this._pickAccountId(accounts));
    const type = s
      ? (s.transfer_account_id ? (Number(s.amount) <= 0 ? "transfer_out" : "transfer_in") : (Number(s.amount) < 0 ? "expense" : "income"))
      : "expense";
    const typeLabels = { expense: t("Dépense"), income: t("Recette"), transfer_out: t("Virement vers…"), transfer_in: t("Virement depuis…") };
    const payee = s ? L.payee.get(s.payee_id) : null;
    const unitOptions = Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === (s ? s.unit : "month") ? "selected" : ""}>${u.plural}</option>`).join("");
    const endMode = s ? s.end_mode : "never";
    container.innerHTML = `
      <form class="entity-form sched-form">
        <label>${t("Compte")}<select name="account_id">${this._options(accounts, accountId, (a) => a.name)}</select></label>
        <label>${t("Type")}<select name="type">${Object.entries(typeLabels).map(([k, v]) => `<option value="${k}" ${k === type ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="f-amount">${t("Montant")}<input type="text" name="amount" inputmode="decimal" value="${esc(s ? inputAmount(s.amount) : "")}" required></label>
        <label class="tiers-field f-payee">${t("Tiers|champ")}
          <input type="text" name="payee" value="${esc(payee ? payee.name : "")}" autocomplete="off">
          <div class="tiers-suggestions" style="display: none;"></div>
        </label>
        <label class="f-transfer">${t("Autre compte")}<select name="transfer_account_id">${this._options(accounts, s ? s.transfer_account_id : null, (a) => a.name, "—")}</select></label>
        <label class="full">${t("Libellé")}<input type="text" name="label" value="${esc(s ? s.label : "")}" placeholder="${t("Par défaut : le tiers")}"></label>
        <label>${t("Mode de règlement")}<select name="payment_method_id">${this._options(L.methods.filter((m) => m.active || (s && m.id === s.payment_method_id)), s ? s.payment_method_id : null, (m) => m.name, "—")}</select></label>
        <label>${t("Rubrique")}<select name="category_id">${this._categoryOptions(s ? s.category_id : null)}</select></label>
        <label>${t("Classe")}<select name="class_id">${this._classOptions(s ? s.class_id : null)}</select></label>
        <label>${t("Mode")}<select name="mode">
          <option value="periodic" ${!s || s.mode === "periodic" ? "selected" : ""}>${t("Périodique (montant fixe)")}</option>
          <option value="installments" ${s && s.mode === "installments" ? "selected" : ""}>${t("Échéancier (montant par échéance)")}</option>
        </select></label>
        <label>${t("Première échéance")}<input type="date" name="start_date" value="${esc(s ? s.start_date : isoDate(new Date()))}" required></label>
        <label>${t("Tous les")}<input type="number" name="every" min="1" value="${s ? s.every : 1}"></label>
        <label>${t("Unité")}<select name="unit">${unitOptions}</select></label>
        <label>${t("Fin")}<select name="end_mode">
          <option value="never" ${endMode === "never" ? "selected" : ""}>${t("Jamais")}</option>
          <option value="count" ${endMode === "count" ? "selected" : ""}>${t("Après N échéances")}</option>
          <option value="date" ${endMode === "date" ? "selected" : ""}>${t("À une date")}</option>
        </select></label>
        <label class="f-count">${t("Nombre d'échéances")}<input type="number" name="count" min="1" value="${s && s.count ? s.count : 12}"></label>
        <label class="f-end-date">${t("Dernière échéance au plus tard le")}<input type="date" name="end_date" value="${esc(s && s.end_date ? s.end_date : "")}"></label>
        <label>${t("À partir du")}<input type="date" name="generate_from" value="${esc(s ? s.generate_from : isoDate(new Date()))}"></label>
        <label title="${esc(t("Vide : pas de date limite. 0 : le jour de l'opération."))}">${t("Délai de paiement (jours)")}<input type="number" name="due_days" min="0" max="365" placeholder="${esc(t("aucune"))}" value="${s && s.due_days != null ? s.due_days : ""}"></label>
        <div class="full lead-group">
          <label class="check"><input type="checkbox" name="auto" ${!s || s.auto ? "checked" : ""}>${t("Saisir automatiquement")}</label>
          <label class="check"><input type="checkbox" name="use_global_lead_days" ${s && !s.use_global_lead_days ? "" : "checked"}>${t("Utiliser le réglage global")}</label>
          <label class="lead-days-field">${t("Jours d'anticipation")}<input type="number" name="lead_days" min="0" max="90" value="${s ? s.lead_days : 0}"></label>
        </div>
        <label class="check check-aligned"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="active" ${!s || s.active ? "checked" : ""}>${t("Active")}</span></label>
        <label class="full">${t("Notes")}<input type="text" name="notes" value="${esc(s ? s.notes || "" : "")}"></label>
        <div class="full muted f-lead-info"></div>
        <div class="full inst-box" hidden>
          <div class="inst-head">
            <strong>${t("Montants et dates par échéance")}</strong><span class="muted inst-info"></span>
            <button type="button" class="secondary inst-dates">${t("Dates de la règle")}</button>
            <label class="check"><input type="checkbox" class="inst-shift" checked>${t("Changer une date décale les suivantes")}</label>
          </div>
          <div class="table-wrap inst-wrap"><table>
            <thead><tr><th class="num">${t("N°")}</th><th>${t("Date")}</th><th class="num">${t("Montant")}</th><th></th></tr></thead>
            <tbody></tbody>
          </table></div>
          <div class="muted hint">${t("Montants positifs (le type donne le sens) ; ⇓ recopie un montant sur les échéances suivantes. Une date changée (trou dans l'échéancier, report) ne suit plus la règle ; « Dates de la règle » les rétablit toutes. Les échéances déjà saisies ne se modifient pas ici.")}</div>
        </div>
        <div class="form-actions">
          <button type="submit">${s ? t("Enregistrer") : t("Créer")}</button>
          <button type="button" class="cancel">${t("Annuler")}</button>
        </div>
      </form>
    `;
    const form = container.querySelector("form");
    const $ = (sel) => form.querySelector(sel);
    const sync = () => {
      const transfer = $('[name="type"]').value.startsWith("transfer");
      $(".f-payee").style.display = transfer ? "none" : "";
      $(".f-transfer").style.display = transfer ? "" : "none";
      const end = $('[name="end_mode"]');
      if ($('[name="mode"]').value === "installments" && end.value === "never") end.value = "count";
      end.querySelector('option[value="never"]').disabled = $('[name="mode"]').value === "installments";
      $(".f-count").style.display = end.value === "count" ? "" : "none";
      $(".f-end-date").style.display = end.value === "date" ? "" : "none";
      const installments = $('[name="mode"]').value === "installments";
      // Échéancier : les montants se saisissent dans la grille, le champ Montant est grisé. Ce qu'il contenait
      // pré-remplit la grille ; au retour en périodique, il reprend le montant de la première échéance.
      const amountInput = $('[name="amount"]');
      if (installments && lastMode !== "installments") {
        base = amountInput.value;
        amountInput.value = "";
      } else if (!installments && lastMode === "installments") {
        const first = (ranks() || []).find((r) => !frozen.has(r.rank));
        amountInput.value = (first && valueOf(first.rank)) || base;
      }
      lastMode = installments ? "installments" : "periodic";
      amountInput.readOnly = installments;
      amountInput.required = !installments;
      amountInput.placeholder = installments ? t("Saisi dans la grille") : "";
      if (installments) $('[name="count"]').max = String(MAX_INSTALLMENTS);
      else $('[name="count"]').removeAttribute("max");
      renderGrid();
    };

    // Échéancier : un montant par échéance, saisi dès le choix du mode (dates calculées comme l'API).
    const box = $(".inst-box");
    const gridBody = box.querySelector("tbody");
    let base = ""; // montant (texte) des échéances non saisies : celui de la planification, ou le champ Montant avant l'échéancier
    let lastMode = null;
    const custom = new Map(); // rang → montant saisi (texte)
    const customDate = new Map(); // rang → date propre (AAAA-MM-JJ), différente de celle de la règle
    const frozen = new Map(); // rang → { amount, date } d'une échéance déjà saisie (non modifiable)
    let gridRanks = []; // [{ rank, date }] ; null si la durée dépasse la limite
    const ranks = () => {
      const start = $('[name="start_date"]').value;
      if (!start) return [];
      const unit = $('[name="unit"]').value;
      const every = Number($('[name="every"]').value) || 1;
      const endMode = $('[name="end_mode"]').value;
      const list = [];
      if (endMode === "count") {
        const n = Number($('[name="count"]').value) || 0;
        if (n > MAX_INSTALLMENTS) return null;
        for (let r = 1; r <= n; r++) list.push({ rank: r, date: occurrenceDate(start, unit, every, r) });
      } else if (endMode === "date") {
        const end = $('[name="end_date"]').value;
        if (!end) return [];
        for (let r = 1; ; r++) {
          const date = occurrenceDate(start, unit, every, r);
          if (date > end) break;
          if (r > MAX_INSTALLMENTS) return null;
          list.push({ rank: r, date });
        }
      }
      return list;
    };
    const valueOf = (rank) => (frozen.has(rank) ? inputAmount(frozen.get(rank).amount) : custom.has(rank) ? custom.get(rank) : base);
    const dateOf = ({ rank, date }) => (frozen.has(rank) ? frozen.get(rank).date : customDate.get(rank) || date);
    const setDate = (r, value) => (value === r.date ? customDate.delete(r.rank) : customDate.set(r.rank, value));
    const paintInfo = () => {
      const info = box.querySelector(".inst-info");
      if (gridRanks === null) {
        info.textContent = t("{n} échéances au maximum : réduire la durée", { n: MAX_INSTALLMENTS });
        info.classList.add("bad");
        return;
      }
      const total = gridRanks.reduce((acc, r) => acc + (toNumber(valueOf(r.rank)) || 0), 0);
      info.textContent = gridRanks.length
        ? t("{n} échéance(s) · total {total}", { n: gridRanks.length, total: fmtMoney(total, this._currency(Number($('[name="account_id"]').value))) })
        : t("Indiquer la première échéance et la fin");
      info.classList.remove("bad");
    };
    // Sous Notes : résumé en une phrase de ce que fera la planification (date de départ, montant,
    // fréquence, fin), à la place d'un détail technique sur la date d'inscription automatique.
    // Dernière échéance d'une planification qui finit (count : rang N ; date : dernière occurrence de la
    // règle qui ne dépasse pas la borne saisie, pas forcément la borne elle-même) ; null si elle ne finit pas.
    const lastOccurrenceDate = (start, unit, every, endMode, count, endDate) => {
      if (endMode === "count") return count > 0 ? occurrenceDate(start, unit, every, count) : null;
      if (endMode === "date") {
        if (!endDate) return null;
        let last = null;
        for (let r = 1; r <= 1200; r++) {
          const d = occurrenceDate(start, unit, every, r);
          if (d > endDate) break;
          last = d;
        }
        return last;
      }
      return null;
    };
    const paintLead = () => {
      const info = $(".f-lead-info");
      if (!$('[name="active"]').checked) return void (info.textContent = t("Inactive : rien ne sera inscrit"));
      const start = $('[name="start_date"]').value;
      if (!start) return void (info.textContent = "");
      const installments = $('[name="mode"]').value === "installments";
      const unit = $('[name="unit"]').value;
      const every = Number($('[name="every"]').value) || 1;
      const endMode = $('[name="end_mode"]').value;
      const count = Number($('[name="count"]').value) || 0;
      const endDate = $('[name="end_date"]').value;
      const freq = freqLabel({ unit, every, end_mode: endMode, count, end_date: endDate });
      const base = installments
        ? t("Première échéance le {date} (montant variable, voir la grille), {freq}", { date: frDate(start), freq })
        : t("Première échéance le {date} d'un montant de {amount}, {freq}", {
          date: frDate(start),
          amount: fmtMoney(toNumber($('[name="amount"]').value) || 0, this._currency(Number($('[name="account_id"]').value))),
          freq,
        });
      const last = lastOccurrenceDate(start, unit, every, endMode, count, endDate);
      info.textContent = last ? t("{base}, dernière échéance le {date}", { base, date: frDate(last) }) : base;
    };
    const renderGrid = () => {
      paintLead();
      box.hidden = $('[name="mode"]').value !== "installments";
      if (box.hidden) return;
      gridRanks = ranks();
      const currency = this._currency(Number($('[name="account_id"]').value));
      gridBody.innerHTML = (gridRanks || []).map((r) => {
        const { rank } = r;
        return frozen.has(rank)
        ? `<tr class="muted" data-rank="${rank}"><td class="num">${rank}</td><td>${frDate(dateOf(r))}</td><td class="num">${fmtMoney(Math.abs(Number(frozen.get(rank).amount)), currency)}</td><td>${t("Saisie")}</td></tr>`
        : `<tr data-rank="${rank}"><td class="num">${rank}</td>
            <td><input class="i-date ${customDate.has(rank) ? "custom" : ""}" type="date" value="${esc(dateOf(r))}"></td>
            <td class="num"><input class="i-amount ${custom.has(rank) ? "custom" : ""}" type="text" inputmode="decimal" value="${esc(valueOf(rank))}"></td>
            <td class="actions"><button type="button" class="i-down" title="${t("Recopier ce montant sur les échéances suivantes")}">⇓</button></td></tr>`;
      }).join("");
      paintInfo();
    };
    gridBody.addEventListener("change", (ev) => {
      if (!ev.target.classList.contains("i-date")) return;
      const i = gridRanks.findIndex((r) => r.rank === Number(ev.target.closest("tr[data-rank]").dataset.rank));
      const before = dateOf(gridRanks[i]);
      const value = ev.target.value;
      if (!value) {
        ev.target.value = before;
        return;
      }
      setDate(gridRanks[i], value);
      if (box.querySelector(".inst-shift").checked) {
        for (const r of gridRanks.slice(i + 1)) if (!frozen.has(r.rank)) setDate(r, shiftDate(dateOf(r), before, value));
      }
      const scroll = box.querySelector(".inst-wrap").scrollTop;
      renderGrid();
      box.querySelector(".inst-wrap").scrollTop = scroll;
    });
    gridBody.addEventListener("input", (ev) => {
      if (!ev.target.classList.contains("i-amount")) return;
      const tr = ev.target.closest("tr[data-rank]");
      custom.set(Number(tr.dataset.rank), ev.target.value);
      ev.target.classList.add("custom");
      paintInfo();
    });
    gridBody.addEventListener("click", (ev) => {
      if (!ev.target.closest(".i-down")) return;
      const tr = ev.target.closest("tr[data-rank]");
      const value = tr.querySelector(".i-amount").value;
      let after = false;
      for (const row of gridBody.querySelectorAll("tr[data-rank]")) {
        const input = row.querySelector(".i-amount");
        if (after && input) {
          input.value = value;
          input.classList.add("custom");
          custom.set(Number(row.dataset.rank), value);
        }
        if (row === tr) after = true;
      }
      paintInfo();
    });
    box.querySelector(".inst-dates").addEventListener("click", () => {
      customDate.clear();
      renderGrid();
    });
    // Planification existante : montants et dates propres, échéances déjà saisies.
    if (s) {
      this._call("list_schedule_occurrences", { schedule_id: s.id, upcoming: 240 }, true)
        .then((data) => {
          for (const o of (data && data.items) || []) {
            if (o.status === "generated") {
              frozen.set(o.rank, { amount: o.amount, date: o.date });
              continue;
            }
            if (o.own_amount) custom.set(o.rank, inputAmount(o.amount));
            if (o.own_date) customDate.set(o.rank, o.date);
          }
          renderGrid();
        })
        .catch(() => {});
    }
    sync();
    form.addEventListener("input", paintLead);
    form.addEventListener("change", paintLead);
    // Saisir automatiquement → possibilité d'utiliser le réglage global ou des jours d'anticipation propres ;
    // utiliser le réglage global → jours d'anticipation sans objet (grisés).
    const syncLead = () => {
      const autoOn = $('[name="auto"]').checked;
      $('[name="use_global_lead_days"]').disabled = !autoOn;
      $('[name="lead_days"]').disabled = !autoOn || $('[name="use_global_lead_days"]').checked;
    };
    $('[name="auto"]').addEventListener("change", () => {
      if ($('[name="auto"]').checked) $('[name="use_global_lead_days"]').checked = true;
      syncLead();
    });
    $('[name="use_global_lead_days"]').addEventListener("change", syncLead);
    syncLead();
    ["type", "mode", "end_mode", "unit"].forEach((n) => $(`[name="${n}"]`).addEventListener("change", sync));
    ["start_date", "every", "count", "end_date"].forEach((n) => $(`[name="${n}"]`).addEventListener("input", renderGrid));
    $(".cancel").addEventListener("click", () => (container.innerHTML = ""));
    this._payeeAutocomplete($('[name="payee"]'), $(".tiers-suggestions"), (name) => {
      const p = L.payees.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (p && !$('[name="category_id"]').value && p.default_category_id) $('[name="category_id"]').value = String(p.default_category_id);
    }, $('[name="amount"]'));

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const kind = $('[name="type"]').value;
      const installments = $('[name="mode"]').value === "installments";
      // Échéancier : le montant de la planification est celui de la première échéance modifiable (la grille fait foi).
      const firstEditable = installments ? (ranks() || []).find((r) => !frozen.has(r.rank)) : null;
      const amount = installments ? gridNumber(firstEditable ? valueOf(firstEditable.rank) : base) : toNumber($('[name="amount"]').value);
      if (!installments && (!Number.isFinite(amount) || amount < 0)) {
        alert(t("Montant invalide (saisir un montant positif ; le type indique le sens)."));
        return;
      }
      const transfer = kind.startsWith("transfer");
      const optId = (name) => ($(`[name="${name}"]`).value ? Number($(`[name="${name}"]`).value) : null);
      const payeeName = $('[name="payee"]').value.trim();
      const payload = {
        account_id: optId("account_id"),
        amount: ((["expense", "transfer_out"].includes(kind) ? -1 : 1) * amount).toFixed(2),
        label: $('[name="label"]').value.trim() || (!transfer && payeeName) || t("Opération planifiée"),
        payment_method_id: optId("payment_method_id"),
        category_id: optId("category_id"),
        class_id: optId("class_id"),
        transfer_account_id: transfer ? optId("transfer_account_id") : null,
        mode: $('[name="mode"]').value,
        start_date: $('[name="start_date"]').value,
        every: Number($('[name="every"]').value) || 1,
        unit: $('[name="unit"]').value,
        end_mode: $('[name="end_mode"]').value,
        count: $('[name="end_mode"]').value === "count" ? Number($('[name="count"]').value) : null,
        end_date: $('[name="end_mode"]').value === "date" ? $('[name="end_date"]').value || null : null,
        lead_days: Number($('[name="lead_days"]').value) || 0,
        use_global_lead_days: $('[name="use_global_lead_days"]').checked,
        due_days: $('[name="due_days"]').value === "" ? null : Number($('[name="due_days"]').value),
        auto: $('[name="auto"]').checked,
        active: $('[name="active"]').checked,
        notes: $('[name="notes"]').value.trim() || null,
      };
      if ($('[name="generate_from"]').value) payload.generate_from = $('[name="generate_from"]').value;
      if (transfer && !payload.transfer_account_id) {
        alert(t("Choisir l'autre compte du virement."));
        return;
      }
      if (!transfer) {
        if (payeeName) payload.payee_name = payeeName;
        else payload.payee_id = null;
      }
      if (s) payload.schedule_id = s.id;
      else for (const key of Object.keys(payload)) if (payload[key] === null) delete payload[key];
      // Échéancier : la grille est enregistrée juste après la planification. Pour qu'aucune échéance due ne soit
      // saisie entre-temps au montant de base, la planification reste inactive le temps d'enregistrer la grille.
      let items = null;
      if (payload.mode === "installments") {
        gridRanks = ranks();
        if (gridRanks === null) {
          alert(t("Un échéancier compte au plus {n} échéances : réduire la durée.", { n: MAX_INSTALLMENTS }));
          return;
        }
        const sign = ["expense", "transfer_out"].includes(kind) ? -1 : 1;
        const editable = gridRanks.filter((r) => !frozen.has(r.rank));
        const values = editable.map((r) => ({ rank: r.rank, value: gridNumber(valueOf(r.rank)) }));
        const bad = values.find((v) => !Number.isFinite(v.value) || v.value < 0);
        if (bad || !Number.isFinite(amount) || amount < 0) {
          alert(t("Échéance {n} : montant invalide (saisir un montant positif ; le type indique le sens).", { n: bad ? bad.rank : 1 }));
          return;
        }
        const late = misorderedDate(gridRanks.map((r) => ({ rank: r.rank, date: dateOf(r) })));
        if (late) {
          alert(t("Échéance {n} : sa date ({date}) précède celle de l'échéance {prev}.", { n: late.rank, date: frDate(late.date), prev: late.rank - 1 }));
          return;
        }
        items = values.map((v) => {
          const item = { rank: v.rank, amount: (sign * v.value).toFixed(2) };
          if (customDate.has(v.rank)) item.date = customDate.get(v.rank);
          return item;
        });
      }
      const reactivate = items !== null && payload.active && payload.auto;
      if (reactivate) payload.active = false;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      let saved = null;
      try {
        saved = await this._call(s ? "update_schedule" : "create_schedule", payload, true);
        const id = s ? s.id : saved.id;
        if (items) await this._call("set_schedule_occurrences", { schedule_id: id, items }, false);
        if (reactivate) await this._call("update_schedule", { schedule_id: id, active: true }, false);
        container.innerHTML = "";
        this._lookups = null; // un tiers a pu être créé
        this._renderActive();
      } catch (err) {
        if (!saved) {
          submit.disabled = false;
          alert(errMsg(err));
          return;
        }
        // la planification est enregistrée, mais pas la suite : le dire clairement et montrer l'état réel
        const next = reactivate
          ? t("La planification a été enregistrée mais laissée inactive : vérifier ses montants (Échéances) puis la réactiver.")
          : t("La planification a été enregistrée : vérifier ses montants (Échéances).");
        alert(`${errMsg(err)}\n\n${next}`);
        container.innerHTML = "";
        this._lookups = null;
        this._renderActive();
      }
    });
    container.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async _showOccurrences(container, s) {
    container.innerHTML = `<div class="loading">${t("Chargement…")}</div>`;
    const data = await this._call("list_schedule_occurrences", { schedule_id: s.id }, true);
    const items = (data && data.items) || [];
    const editable = s.mode === "installments";
    const sign = Number(s.amount) < 0 ? -1 : 1;
    const statusLabel = { pending: t("À venir"), generated: t("Saisie"), skipped: t("Sautée"), ignored: t("Antérieure") };
    const currency = this._currency(s.account_id);
    const rowHtml = (o) => {
      const frozen = o.status === "generated";
      const amount = editable && !frozen
        ? `<input class="o-amount" type="text" inputmode="decimal" value="${esc(inputAmount(o.amount))}">`
        : fmtMoney(o.amount, currency);
      const date = editable && !frozen
        ? `<input class="o-date ${o.own_date ? "custom" : ""}" type="date" value="${esc(o.date)}">`
        : frDate(o.date);
      const actions = [];
      if (editable && !frozen) actions.push(`<button type="button" class="o-down" title="${t("Recopier ce montant sur les échéances suivantes")}">⇓</button>`);
      if (o.status === "pending" || o.status === "ignored") {
        actions.push(`<button type="button" class="o-generate" title="${t("Saisir l'opération maintenant")}">✓</button>`);
        actions.push(`<button type="button" class="o-skip" title="${t("Sauter")}">⏭</button>`);
      }
      if (o.status === "skipped") actions.push(`<button type="button" class="o-restore" title="${t("Rétablir")}">↺</button>`);
      return `<tr data-rank="${o.rank}" class="${frozen ? "muted" : ""}">
        <td class="num">${o.rank}</td><td>${date}</td>
        <td class="num">${amount}</td><td>${statusLabel[o.status] || o.status}</td>
        <td class="actions">${actions.join("")}</td></tr>`;
    };
    container.innerHTML = `
      <div class="entity-form occ-panel">
        <div class="full"><strong>${esc(s.label)}</strong> — ${esc(freqLabel(s))}${s.total_occurrences ? t(", {n} échéances", { n: s.total_occurrences }) : ` ${t("(sans fin : prochaines échéances)")}`}</div>
        <div class="full table-wrap"><table>
          <thead><tr><th class="num">${t("N°")}</th><th>${t("Date")}</th><th class="num">${t("Montant")}</th><th>${t("État")}</th><th></th></tr></thead>
          <tbody>${items.map(rowHtml).join("")}</tbody>
        </table></div>
        <div class="form-actions">
          ${editable ? `<button type="button" class="o-save">${t("Enregistrer la grille")}</button><label class="check"><input type="checkbox" class="o-shift" checked>${t("Changer une date décale les suivantes")}</label>` : ""}
          <button type="button" class="cancel">${t("Fermer")}</button>
        </div>
      </div>`;
    const panel = container.querySelector(".occ-panel");
    const inputs = () => [...panel.querySelectorAll("tr[data-rank]")].filter((tr) => tr.querySelector(".o-amount"));
    panel.querySelector(".cancel").addEventListener("click", () => (container.innerHTML = ""));
    if (editable) {
      panel.querySelector("tbody").addEventListener("focusin", (ev) => {
        if (ev.target.classList.contains("o-date")) ev.target.dataset.before = ev.target.value;
      });
      panel.querySelector("tbody").addEventListener("change", (ev) => {
        if (!ev.target.classList.contains("o-date")) return;
        const before = ev.target.dataset.before;
        const value = ev.target.value;
        if (!value) {
          ev.target.value = before;
          return;
        }
        ev.target.classList.add("custom");
        ev.target.dataset.before = value;
        if (!before || !panel.querySelector(".o-shift").checked) return;
        let after = false;
        inputs().forEach((row) => {
          const input = row.querySelector(".o-date");
          if (after) {
            input.value = shiftDate(input.value, before, value);
            input.classList.add("custom");
          }
          if (row === ev.target.closest("tr")) after = true;
        });
      });
      panel.querySelector(".o-save").addEventListener("click", async (ev) => {
        const values = inputs().map((tr) => ({
          rank: Number(tr.dataset.rank),
          value: gridNumber(tr.querySelector(".o-amount").value),
          date: tr.querySelector(".o-date").value,
        }));
        if (values.some((v) => !Number.isFinite(v.value) || v.value < 0)) {
          alert(t("Chaque échéance doit avoir un montant positif (le sens est celui de l'opération planifiée)."));
          return;
        }
        const late = misorderedDate(items.map((o) => values.find((v) => v.rank === o.rank) || o));
        if (late) {
          alert(t("Échéance {n} : sa date ({date}) précède celle de l'échéance {prev}.", { n: late.rank, date: frDate(late.date), prev: late.rank - 1 }));
          return;
        }
        ev.target.disabled = true;
        try {
          // Date envoyée telle quelle : l'API ne garde comme date propre que celle qui diffère de la règle.
          const grid = values.map((v) => ({ rank: v.rank, amount: (sign * v.value).toFixed(2), date: v.date }));
          await this._call("set_schedule_occurrences", { schedule_id: s.id, items: grid }, false);
          this._renderActive();
        } catch (err) {
          ev.target.disabled = false;
          alert(errMsg(err));
        }
      });
    }
    panel.querySelector("tbody").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("button");
      const tr = ev.target.closest("tr[data-rank]");
      if (!btn || !tr) return;
      if (btn.classList.contains("o-down")) {
        const value = tr.querySelector(".o-amount").value;
        let after = false;
        inputs().forEach((row) => {
          if (after) row.querySelector(".o-amount").value = value;
          if (row === tr) after = true;
        });
        return;
      }
      const service = btn.classList.contains("o-generate") ? "generate_occurrence"
        : btn.classList.contains("o-skip") ? "skip_occurrence" : "restore_occurrence";
      btn.disabled = true;
      try {
        await this._call(service, { schedule_id: s.id, rank: Number(tr.dataset.rank) }, false);
        const fresh = await this._items("list_schedules");
        this._schedItems = new Map(fresh.map((x) => [x.id, x]));
        await this._showOccurrences(container, this._schedItems.get(s.id) || s);
      } catch (err) {
        btn.disabled = false;
        alert(errMsg(err));
      }
    });
    container.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // --- Budgets -----------------------------------------------------------------------------------

  async _renderBudgets() {
    await this._ensureLookups();
    const budgets = await this._items("list_budgets");
    const accountName = (id) => (this._lookups.account.get(id) || {}).name || t("compte {id}", { id });
    if (!budgets.some((b) => b.id === this._budgetId)) {
      const current = budgets.find((b) => !b.archived && budgetCovers(b, this._currentMonth(b.account_id)));
      this._budgetId = (current || budgets.find((b) => !b.archived) || budgets[0] || {}).id;
    }
    this._budgetView = this._budgetView || "report";
    const budget = budgets.find((b) => b.id === this._budgetId);
    const view = this._budgetView;
    this._bodyEl.innerHTML = `
      <div class="tx-toolbar b-bar">
        ${budgets.length ? `<label class="check-inline b-pick">${t("Budget")} <select class="b-select">${budgets.map((b) => `<option value="${b.id}" ${b.id === this._budgetId ? "selected" : ""}>${esc(b.name)} — ${esc(accountName(b.account_id))}${b.archived ? ` ${t("(archivé)")}` : ""}</option>`).join("")}</select></label>` : ""}
        ${budget ? `<button class="secondary b-edit">${t("Modifier")}</button><button class="secondary b-copy">${t("Copier")}</button><button class="secondary b-del">${t("Supprimer")}</button>` : ""}
        <button class="secondary periods-btn" title="${esc(t("Faire commencer les mois un autre jour que le 1er (jour de paie)"))}">${t("Début des mois")}</button>
        <button class="b-add">+ ${t("Nouveau budget")}</button>
      </div>
      <div class="periods-box"></div>
      <div class="form-container b-form"></div>
      ${budget ? `<div class="b-viewbar" role="tablist">
        <button type="button" class="b-view-btn ${view === "report" ? "active" : ""}" data-view="report">${t("Suivi")}</button>
        <button type="button" class="b-view-btn ${view === "grid" ? "active" : ""}" data-view="grid">${t("Saisie des montants")}</button>
      </div>` : ""}
      <div class="b-content">${budget ? `<div class="loading">${t("Chargement…")}</div>` : `<div class="empty">${t("Aucun budget. Un budget suit un compte : montants prévus par rubrique et par mois, puis réalisé et écarts.")}</div>`}</div>
    `;
    this._wirePeriods();
    const formContainer = this._bodyEl.querySelector(".form-container");
    const on = (sel, evt, fn) => { const el = this._bodyEl.querySelector(sel); if (el) el.addEventListener(evt, fn); };
    // Création ou copie : seul le formulaire reste affiché (le suivi d'un autre budget en dessous prêtait à confusion).
    const isolate = (hide) => {
      for (const sel of [".b-bar", ".periods-box", ".b-viewbar", ".b-content"]) {
        const el = this._bodyEl.querySelector(sel);
        if (el) el.hidden = hide;
      }
    };
    const openAlone = (cfg) => {
      isolate(true);
      this._showForm(formContainer, cfg, null, null, () => {
        formContainer.innerHTML = "";
        isolate(false);
      });
    };
    on(".b-select", "change", (ev) => { this._budgetId = Number(ev.target.value); this._renderActive(); });
    this._bodyEl.querySelectorAll(".b-view-btn").forEach((btn) => btn.addEventListener("click", () => {
      if (btn.dataset.view === this._budgetView) return;
      this._budgetView = btn.dataset.view;
      this._renderActive();
    }));
    on(".b-add", "click", () => openAlone(this._budgetConfig(t("Nouveau budget"))));
    // Modifier un budget = aussi saisir ses montants : on passe en vue saisie sous le formulaire.
    on(".b-edit", "click", async () => {
      if (this._budgetView !== "grid") {
        this._budgetView = "grid";
        await this._renderActive();
      }
      this._showForm(this._bodyEl.querySelector(".form-container"), this._budgetConfig(t("Paramètres du budget « {name} »", { name: budget.name })), { ...budget, start_month: budget.start_month.slice(0, 7) });
    });
    on(".b-copy", "click", () => openAlone(this._budgetCopyConfig(budget)));
    on(".b-del", "click", async () => {
      if (!confirm(t("Supprimer le budget « {name} » et tous ses montants ?", { name: budget.name }))) return;
      try {
        await this._call("delete_budget", { budget_id: budget.id }, false);
        this._budgetId = null;
        this._renderActive();
      } catch (err) {
        alert(errMsg(err));
      }
    });
    if (!budget) return;
    const content = this._bodyEl.querySelector(".b-content");
    if (this._budgetView === "grid") await this._renderBudgetGrid(content, budget);
    else await this._renderBudgetReport(content, budget);
  }

  _budgetConfig(title) {
    return {
      title,
      intro: t("Un budget suit un compte : après la création, la saisie des montants prévus par rubrique et par mois s'ouvre."),
      idField: "budget_id",
      services: ["create_budget", "update_budget"],
      afterSave: (res) => {
        if (res && res.id) this._budgetId = res.id;
        this._budgetView = "grid"; // budget créé ou modifié : on enchaîne sur la saisie des montants
      },
      fields: [
        { key: "name", label: t("Nom"), required: true },
        { key: "account_id", label: t("Compte"), type: "select",
          options: () => this._lookups.accounts.filter((a) => !a.closed).map((a) => ({ id: a.id, name: a.name })),
          default: this._pickAccountId(this._lookups.accounts.filter((a) => !a.closed)) },
        { key: "start_month", label: t("Premier mois"), type: "month", required: true, default: `${new Date().getFullYear()}-01` },
        { key: "months", label: t("Nombre de mois"), type: "number", default: 12 },
        { key: "notes", label: t("Notes") },
        { key: "archived", label: t("Archivé"), type: "checkbox" },
      ],
    };
  }

  _budgetCopyConfig(source) {
    const [y, m] = source.end_month.split("-").map(Number);
    const next = isoDate(new Date(y, m, 1)).slice(0, 7); // mois suivant la fin du budget copié
    return {
      services: ["copy_budget"],
      title: t("Copier le budget « {name} »", { name: source.name }),
      intro: t("Le nouveau budget reprend le compte et les montants prévus de « {name} », décalés sur ses propres mois.", { name: source.name }),
      submitLabel: t("Copier"),
      afterSave: (res) => { if (res && res.id) this._budgetId = res.id; },
      beforeSave: (payload) => ({ ...payload, budget_id: source.id }),
      fields: [
        { key: "name", label: t("Nom du nouveau budget"), required: true, default: t("{name} (copie)", { name: source.name }) },
        { key: "start_month", label: t("Premier mois"), type: "month", required: true, default: next },
        { key: "months", label: t("Nombre de mois"), type: "number", default: source.months },
      ],
    };
  }

  // Rubriques dans l'ordre de l'arbre, regroupées par type (recettes, dépenses, épargne).
  _byKind(rows) {
    return ["income", "expense", "savings"].map((kind) => ({ kind, rows: rows.filter((r) => r.kind === kind) }));
  }

  // Rubriques repliées (suivi et saisie partagent l'état), mémorisées dans le navigateur.
  _collapsedCats() {
    if (!this._budgetCollapsed) {
      let ids = [];
      try { ids = JSON.parse(window.localStorage.getItem(COLLAPSE_KEY) || "[]"); } catch (e) { /* stockage indisponible */ }
      this._budgetCollapsed = new Set(ids);
    }
    return this._budgetCollapsed;
  }

  _toggleCollapsed(id) {
    const set = this._collapsedCats();
    if (set.has(id)) set.delete(id);
    else set.add(id);
    try { window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])); } catch (e) { /* idem */ }
  }

  // Lignes `tr[data-cat][data-parent]` : masque celles dont un ancêtre affiché est replié, met à jour les flèches.
  _applyCollapse(tbody) {
    const collapsed = this._collapsedCats();
    const rows = [...tbody.querySelectorAll("tr[data-cat]")];
    const parentOf = new Map(rows.map((tr) => [tr.dataset.cat, tr.dataset.parent]));
    for (const tr of rows) {
      let p = tr.dataset.parent;
      let hidden = false;
      while (p && parentOf.has(p) && !hidden) {
        hidden = collapsed.has(Number(p));
        p = parentOf.get(p);
      }
      tr.hidden = hidden;
      const btn = tr.querySelector(".tree-toggle");
      const isCollapsed = !!btn && collapsed.has(Number(tr.dataset.cat));
      tr.classList.toggle("collapsed", isCollapsed);
      if (btn) {
        btn.textContent = isCollapsed ? "▸" : "▾";
        btn.title = isCollapsed ? t("Déplier (montants sous-rubriques comprises)") : t("Replier");
      }
    }
  }

  // Flèches ▾ / ▸ et boutons « Tout replier / Tout déplier » d'un tableau de budget.
  _wireCollapse(content, onChange) {
    const tbody = content.querySelector("tbody");
    const apply = () => {
      this._applyCollapse(tbody);
      if (onChange) onChange();
    };
    tbody.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".tree-toggle");
      if (!btn) return;
      this._toggleCollapsed(Number(btn.closest("tr").dataset.cat));
      apply();
    });
    const all = (fold) => {
      const set = this._collapsedCats();
      for (const btn of tbody.querySelectorAll(".tree-toggle")) {
        const id = Number(btn.closest("tr").dataset.cat);
        if (fold !== set.has(id)) this._toggleCollapsed(id);
      }
      apply();
    };
    content.querySelector(".b-fold").addEventListener("click", () => all(true));
    content.querySelector(".b-unfold").addEventListener("click", () => all(false));
    apply();
  }

  _treeLabel(name, depth, toggle, info) {
    return `<span style="display: inline-block; padding-left: ${depth * 20}px">${toggle ? '<button type="button" class="tree-toggle"></button>' : '<span class="tree-spacer"></span>'}${esc(name)}${info || ""}</span>`;
  }

  // Période du suivi : toute la période, jusqu'à la fin du mois précédent, un mois, ou une plage de mois.
  // Le rapport de l'API donne chaque montant mois par mois : les périodes se calculent ici.
  _budgetPeriodIndexes(months, accountId) {
    const current = this._currentMonth(accountId);
    const p = this._budgetMonth;
    if (p === "all") return months.map((_, i) => i);
    if (p === "todate") return months.map((m, i) => (m < current ? i : -1)).filter((i) => i >= 0);
    if (p === "range") {
      const from = this._budgetFrom || months[0];
      const to = this._budgetTo || months[months.length - 1];
      return months.map((m, i) => (m >= from && m <= to ? i : -1)).filter((i) => i >= 0);
    }
    return [months.indexOf(p)];
  }

  // Barre de réalisation : réalisé / prévu. Dépense au-delà du prévu en rouge, recette ou épargne atteinte en vert.
  // "over" (dépense qui dépasse le prévu), "good" (recette/épargne qui atteint l'objectif) ou "" (en cours,
  // rien à signaler) : utilisé pour la couleur de la barre, et pour le liseré des rubriques (tr.tree-branch).
  _progressClass(kind, planned, actual) {
    const p = Number(planned);
    if (!p) return "";
    const pct = Math.round((Number(actual) / p) * 100);
    return kind === "expense" ? (pct > 100 ? "over" : "") : pct >= 100 ? "good" : "";
  }

  _progressHtml(kind, planned, actual) {
    const p = Number(planned);
    const a = Number(actual);
    if (!p) return a ? `<span class="muted">${t("hors budget")}</span>` : "";
    const pct = Math.round((a / p) * 100);
    const cls = this._progressClass(kind, planned, actual);
    return `<div class="pbar ${cls}" title="${esc(t("{actual} réalisés sur {planned} prévus", { actual: fmtAmount(actual), planned: fmtAmount(planned) }))}"><div style="width: ${Math.max(0, Math.min(pct, 100))}%"></div><span>${pct} %</span></div>`;
  }

  async _renderBudgetReport(content, budget) {
    const r = await this._call("get_budget_report", { budget_id: budget.id }, true);
    const months = r.months;
    if (!["all", "todate", "range"].includes(this._budgetMonth) && !months.includes(this._budgetMonth)) {
      const current = this._currentMonth(budget.account_id);
      this._budgetMonth = months.includes(current) ? current : "all";
    }
    const idx = this._budgetPeriodIndexes(months, budget.account_id);
    // ⓘ : opérations du compte du budget sur la période affichée
    const ctx = { account: budget.account_id, ...(idx.length ? this._monthBounds(months[idx[0]], months[idx[idx.length - 1]], budget.account_id) : {}) };
    const pick = (arr) => idx.reduce((acc, i) => acc + Number(arr[i]), 0).toFixed(2);
    const hasValues = new Set(r.rows.filter((x) => Number(x.planned_total) || Number(x.actual_total)).map((x) => x.category_id));
    const showAll = !!this._budgetShowAll;
    const variance = (v) => `<td class="num ${Number(v) < 0 ? "neg" : Number(v) > 0 ? "pos" : ""}">${Number(v) > 0 ? "+" : ""}${fmtAmount(v)}</td>`;
    const groups = this._byKind(r.rows)
      .map(({ kind, rows }) => {
        const visible = rows.filter((x) => showAll || hasValues.has(x.category_id));
        if (!visible.length) return "";
        const branches = new Set(visible.map((x) => x.parent_id));
        const tot = r.totals[kind];
        const tp = pick(tot.planned);
        const ta = pick(tot.actual);
        const tv = kind === "expense" ? Number(tp) - Number(ta) : Number(ta) - Number(tp);
        return `<tr class="kind-row"><td>${esc(KIND_TITLES[kind])}</td><td>${this._progressHtml(kind, tp, ta)}</td><td class="num">${fmtAmount(tp)}</td><td class="num">${fmtAmount(ta)}</td>${variance(tv.toFixed(2))}</tr>`
          + visible.map((x) => {
            const xp = pick(x.planned);
            const xa = pick(x.actual);
            const cls = x.has_children ? `tree-branch b-${this._progressClass(kind, xp, xa) || "none"}` : "";
            return `<tr data-cat="${x.category_id}" data-parent="${x.parent_id ?? ""}" class="${cls}">
              <td>${this._treeLabel(x.name, x.depth, branches.has(x.category_id), this._catInfoHtml(x.category_id, ctx))}</td>
              <td>${this._progressHtml(kind, xp, xa)}</td>
              <td class="num">${fmtAmount(xp)}</td>
              <td class="num">${fmtAmount(xa)}</td>
              ${variance(pick(x.variance))}
            </tr>`;
          }).join("");
      })
      .join("");
    const net = r.totals.net;
    const uncategorized = pick(r.uncategorized);
    const monthOpts = (selected) => months.map((m) => `<option value="${m}" ${m === selected ? "selected" : ""}>${esc(periodLabel(this._rule(budget.account_id), m, "long"))}</option>`).join("");
    const period = this._budgetMonth;
    content.innerHTML = `
      <div class="tx-toolbar">
        <select class="b-month">
          <option value="all" ${period === "all" ? "selected" : ""}>${t("Toute la période")}</option>
          <option value="todate" ${period === "todate" ? "selected" : ""}>${t("Jusqu'à la fin du mois précédent")}</option>
          <option value="range" ${period === "range" ? "selected" : ""}>${t("Plage de mois…")}</option>
          ${monthOpts(period)}
        </select>
        ${period === "range" ? `<label class="check-inline">${t("de")} <select class="b-from">${monthOpts(this._budgetFrom || months[0])}</select></label>
          <label class="check-inline">${t("à")} <select class="b-to">${monthOpts(this._budgetTo || months[months.length - 1])}</select></label>` : ""}
        <label class="check-inline"><input type="checkbox" class="b-all" ${showAll ? "checked" : ""}> ${t("Toutes les rubriques")}</label>
        <button type="button" class="secondary b-fold">${t("Tout replier")}</button><button type="button" class="secondary b-unfold">${t("Tout déplier")}</button>
      </div>
      <div class="table-wrap"><table class="budget-report">
        <thead><tr><th>${t("Rubrique")}</th><th>${t("Réalisation")}</th><th class="num">${t("Prévu")}</th><th class="num">${t("Réalisé")}</th><th class="num">${t("Écart")}</th></tr></thead>
        <tbody>${groups || `<tr><td colspan="5" class="muted">${t("Aucun montant prévu ni réalisé.")}</td></tr>`}</tbody>
        <tfoot>
          ${Number(uncategorized) ? `<tr><td>${t("Sans rubrique")}</td><td></td><td></td><td class="num">${fmtAmount(uncategorized)}</td><td></td></tr>` : ""}
          <tr class="kind-row"><td>${t("Solde du compte sur la période")}</td><td></td><td class="num">${fmtAmount(pick(net.planned))}</td><td class="num">${fmtAmount(pick(net.actual))}</td>${variance((Number(pick(net.actual)) - Number(pick(net.planned))).toFixed(2))}</tr>
        </tfoot>
      </table></div>
      <div class="muted hint">${idx.length ? "" : `${t("Aucun mois du budget dans cette période.")} `}${t("Écart positif = favorable (moins dépensé, plus reçu ou épargné). Montants des rubriques parentes, sous-rubriques comprises. ▾ / ▸ replie ou déplie une rubrique.")}</div>
    `;
    this._wireCollapse(content);
    const rerender = () => this._renderBudgetReport(content, budget);
    content.querySelector(".b-month").addEventListener("change", (ev) => { this._budgetMonth = ev.target.value; rerender(); });
    content.querySelector(".b-all").addEventListener("change", (ev) => { this._budgetShowAll = ev.target.checked; rerender(); });
    const from = content.querySelector(".b-from");
    const to = content.querySelector(".b-to");
    if (from) {
      from.addEventListener("change", () => {
        this._budgetFrom = from.value;
        if ((this._budgetTo || months[months.length - 1]) < from.value) this._budgetTo = from.value;
        rerender();
      });
      to.addEventListener("change", () => {
        this._budgetTo = to.value;
        if ((this._budgetFrom || months[0]) > to.value) this._budgetFrom = to.value;
        rerender();
      });
    }
  }

  async _renderBudgetGrid(content, budget) {
    const [data, schedules] = await Promise.all([
      this._call("get_budget_lines", { budget_id: budget.id }, true),
      this._items("list_schedules", { account_id: budget.account_id, active: true }).catch(() => []),
    ]);
    const months = data.months;
    const rule = this._rule(budget.account_id);
    // Planifications actives du compte du budget, par rubrique : bouton « Auto » sur ces rubriques.
    const schedulesOf = new Map();
    for (const sc of schedules) {
      if (sc.account_id !== budget.account_id || sc.category_id == null) continue;
      schedulesOf.set(sc.category_id, [...(schedulesOf.get(sc.category_id) || []), sc]);
    }
    const cell = new Map(data.lines.map((l) => [`${l.category_id}|${l.month}`, l.amount]));
    const used = new Set(data.lines.map((l) => l.category_id));
    const cats = this._lookups.categories.filter((c) => c.active || used.has(c.id));
    const parents = new Set(this._lookups.categories.map((c) => c.parent_id).filter((id) => id !== null));
    const shown = new Set(cats.map((c) => c.parent_id));
    const account = this._lookups.account.get(budget.account_id);
    // Sens d'une rubrique dans le solde du compte (même règle que le suivi de l'API).
    const direction = (kind) => (kind === "income" || (kind === "savings" && account && account.kind === "savings") ? 1 : -1);
    const valueCells = (cls) => months.map((m) => `<td class="${cls}" data-month="${m}"></td>`).join("") + `<td class="num row-total"></td>`;
    const rowHtml = (c) => `<tr data-cat="${c.id}" data-parent="${c.parent_id ?? ""}" data-kind="${c.kind}" class="${parents.has(c.id) ? "tree-branch" : ""}">
        <td class="sticky">${this._treeLabel(c.name, c.depth, shown.has(c.id), this._catInfoHtml(c.id, { account: budget.account_id }))}
          <button type="button" class="b-right" title="${t("Recopier le dernier montant saisi sur les mois suivants")}">⇉</button>${schedulesOf.has(c.id) ? `<button type="button" class="secondary b-auto" title="${esc(t("Remplir la ligne avec les montants des opérations planifiées de cette rubrique, mois par mois ({labels})", { labels: schedulesOf.get(c.id).map((sc) => sc.label).join(", ") }))}">${t("Auto")}</button>` : ""}</td>
        ${months.map((m) => `<td><input type="text" inputmode="decimal" data-month="${m}" value="${esc(cell.has(`${c.id}|${m}`) ? inputAmount(cell.get(`${c.id}|${m}`)) : "")}"><span class="agg"></span></td>`).join("")}
        <td class="num row-total"></td>
      </tr>`;
    // Ligne « Total <rubrique mère> » (sous-rubriques comprises), après le dernier de ses descendants.
    const sumHtml = (c) => `<tr class="sum-row" data-sum="${c.id}">
        <td class="sticky"><span style="display: inline-block; padding-left: ${c.depth * 20 + 28}px">${t("Total {name}", { name: esc(c.name) })}</span></td>${valueCells("v")}
      </tr>`;
    const groupHtml = (rows) => {
      let html = "";
      const open = []; // rubriques mères dont le sous-arbre est en cours
      for (const c of rows) {
        while (open.length && open[open.length - 1].depth >= c.depth) html += sumHtml(open.pop());
        html += rowHtml(c);
        if (shown.has(c.id)) open.push(c);
      }
      while (open.length) html += sumHtml(open.pop());
      return html;
    };
    const body = this._byKind(cats)
      .filter((g) => g.rows.length)
      .map((g) => `<tr class="kind-row" data-kind-total="${g.kind}"><td class="sticky">${esc(KIND_TITLES[g.kind])}</td>${valueCells("v")}</tr>${groupHtml(g.rows)}`)
      .join("");
    content.innerHTML = `
      <div class="tx-toolbar"><button type="button" class="secondary b-fold">${t("Tout replier")}</button><button type="button" class="secondary b-unfold">${t("Tout déplier")}</button></div>
      <div class="muted hint">${t("Montants positifs, dans le sens de la rubrique (300 = 300 € de dépense prévus). ⇉ recopie le dernier montant saisi de la ligne sur les mois suivants. Une rubrique repliée (▸) affiche ses montants sous-rubriques comprises. Les lignes en majuscules totalisent chaque type ; « Total … » totalise une rubrique mère et ses sous-rubriques.")}</div>
      <div class="table-wrap"><table class="budget-grid">
        <thead><tr><th class="sticky">${t("Rubrique")}</th>${months.map((m) => `<th title="${esc(periodLabel(rule, m, "long"))}">${esc(monthLabel(m, "short"))}</th>`).join("")}<th>${t("Total")}</th></tr></thead>
        <tbody>${body}</tbody>
        <tfoot>
          <tr class="net-total"><td class="sticky">${account && account.kind === "savings" ? t("Solde prévu (recettes − dépenses + épargne)") : t("Solde prévu (recettes − dépenses − épargne)")}</td>${valueCells("v")}</tr>
        </tfoot>
      </table></div>
      <div class="form-actions"><button type="button" class="b-save">${t("Enregistrer")}</button><button type="button" class="cancel b-reset">${t("Annuler")}</button></div>
    `;
    const table = content.querySelector("table");
    const tbody = content.querySelector("tbody");
    const lastFocus = new Map();
    let dirty = false;
    const rows = [...tbody.querySelectorAll("tr[data-cat]")];
    const rowOf = new Map(rows.map((tr) => [tr.dataset.cat, tr]));
    const childrenOf = new Map();
    for (const tr of rows) if (tr.dataset.parent) childrenOf.set(tr.dataset.parent, [...(childrenOf.get(tr.dataset.parent) || []), tr]);
    const own = (tr) => [...tr.querySelectorAll("input")].map((el) => toNumber(el.value) || 0);
    const subtree = (tr) => {
      const v = own(tr);
      for (const child of childrenOf.get(tr.dataset.cat) || []) subtree(child).forEach((x, i) => (v[i] += x));
      return v;
    };
    const fmt = (x) => (Math.round(x * 100) ? NUMBER.format(x) : "");
    const paint = (tr, v) => {
      tr.querySelectorAll("td.v").forEach((td, i) => (td.textContent = fmt(v[i])));
      tr.querySelector(".row-total").textContent = fmt(v.reduce((a, b) => a + b, 0));
    };
    // Totaux : chaque montant saisi compte une fois (lignes « propres »), quelle que soit l'arborescence.
    const refresh = () => {
      const byKind = {};
      const net = months.map(() => 0);
      for (const tr of rows) {
        const mine = own(tr);
        const collapsed = tr.classList.contains("collapsed");
        const v = collapsed ? subtree(tr) : mine;
        if (collapsed) tr.querySelectorAll(".agg").forEach((el, i) => (el.textContent = v[i] ? NUMBER.format(v[i]) : ""));
        tr.querySelector(".row-total").textContent = fmt(v.reduce((a, b) => a + b, 0));
        const kind = tr.dataset.kind;
        byKind[kind] = byKind[kind] || months.map(() => 0);
        mine.forEach((x, i) => {
          byKind[kind][i] += x;
          net[i] += direction(kind) * x;
        });
      }
      for (const tr of tbody.querySelectorAll("tr[data-kind-total]")) paint(tr, byKind[tr.dataset.kindTotal] || months.map(() => 0));
      for (const tr of tbody.querySelectorAll("tr.sum-row")) {
        const parent = rowOf.get(tr.dataset.sum);
        // inutile quand la rubrique mère est repliée (elle affiche déjà le cumul) ou masquée
        tr.hidden = !parent || parent.hidden || parent.classList.contains("collapsed");
        if (parent) paint(tr, subtree(parent));
      }
      paint(table.querySelector("tr.net-total"), net);
    };
    this._wireCollapse(content, refresh);
    tbody.addEventListener("input", () => {
      dirty = true;
      refresh();
    });
    // Repère de la cellule en cours : ligne et colonne légèrement teintées.
    const clearCross = () => table.querySelectorAll(".cur-row, .cur-col").forEach((el) => el.classList.remove("cur-row", "cur-col"));
    tbody.addEventListener("focusin", (ev) => {
      if (!ev.target.matches("input")) return;
      const td = ev.target.closest("td");
      const tr = td.closest("tr");
      lastFocus.set(tr, ev.target);
      clearCross();
      tr.classList.add("cur-row");
      for (const row of table.rows) if (row.cells.length > td.cellIndex) row.cells[td.cellIndex].classList.add("cur-col");
    });
    tbody.addEventListener("focusout", (ev) => {
      if (!ev.relatedTarget || !tbody.contains(ev.relatedTarget)) clearCross();
    });
    // « Auto » : montants de l'échéancier (montant de base ou montant propre de chaque échéance), additionnés
    // par mois du budget ; les échéances sautées ne comptent pas. Les mois sans échéance sont vidés.
    tbody.addEventListener("click", async (ev) => {
      const btn = ev.target.closest(".b-auto");
      if (!btn) return;
      const tr = btn.closest("tr");
      const catId = Number(tr.dataset.cat);
      const sign = direction(tr.dataset.kind);
      btn.disabled = true;
      try {
        const sums = new Map(months.map((m) => [m, 0]));
        const lastMonth = months[months.length - 1];
        for (const sc of schedulesOf.get(catId) || []) {
          const occ = await this._call("list_schedule_occurrences", { schedule_id: sc.id, upcoming: 240 }, true);
          let items = occ.items;
          // Sans fin : l'API omet les échéances antérieures à la création (« ignored ») et s'arrête après
          // 240 échéances à venir ; les dates suivent alors la règle (pas de date propre hors échéancier), et
          // chaque échéance vaut le montant de base sauf montant propre ou saut lus dans la grille de l'API.
          if (sc.total_occurrences == null) {
            const byRank = new Map(items.map((o) => [o.rank, o]));
            items = [];
            for (let rank = 1; rank <= 5000; rank++) {
              const known = byRank.get(rank);
              const date = known ? known.date : occurrenceDate(sc.start_date, sc.unit, sc.every, rank);
              if (periodMonth(rule, date) > lastMonth) break;
              items.push(known || { rank, date, amount: sc.amount, status: "pending" });
            }
          }
          for (const o of items) {
            const m = periodMonth(rule, o.date);
            if (o.status === "skipped" || !sums.has(m)) continue;
            sums.set(m, sums.get(m) + sign * Number(o.amount));
          }
        }
        const inputs = [...tr.querySelectorAll("input")];
        const filled = inputs.some((el) => el.value.trim());
        const values = inputs.map((el) => {
          const v = Math.round(sums.get(el.dataset.month) * 100) / 100;
          return v ? (v < 0 ? "-" : "") + inputAmount(v.toFixed(2)) : "";
        });
        if (filled && inputs.some((el, i) => el.value.trim() !== values[i])
          && !confirm(t("Remplacer les montants saisis de « {name} » par ceux de l'échéancier ?", { name: (this._lookups.category.get(catId) || {}).name || "" }))) return;
        inputs.forEach((el, i) => (el.value = values[i]));
        dirty = true;
        refresh();
      } catch (err) {
        alert(errMsg(err));
      } finally {
        btn.disabled = false;
      }
    });
    tbody.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".b-right");
      if (!btn) return;
      const tr = btn.closest("tr");
      const inputs = [...tr.querySelectorAll("input")];
      const from = lastFocus.get(tr) || inputs.find((el) => el.value.trim()) || inputs[0];
      const start = inputs.indexOf(from);
      inputs.slice(start + 1).forEach((el) => (el.value = from.value));
      dirty = true;
      refresh();
    });
    // Annuler : abandonne les saisies et revient au suivi.
    content.querySelector(".b-reset").addEventListener("click", () => {
      if (dirty && !confirm(t("Abandonner les montants saisis non enregistrés ?"))) return;
      this._budgetView = "report";
      this._renderActive();
    });
    content.querySelector(".b-save").addEventListener("click", async (ev) => {
      const lines = [];
      for (const tr of tbody.querySelectorAll("tr[data-cat]")) {
        for (const el of tr.querySelectorAll("input")) {
          if (!el.value.trim()) continue;
          const n = toNumber(el.value);
          if (!Number.isFinite(n)) {
            alert(t("Montant invalide : « {value} »", { value: el.value }));
            el.focus();
            return;
          }
          if (n) lines.push({ category_id: Number(tr.dataset.cat), month: el.dataset.month, amount: n.toFixed(2) });
        }
      }
      ev.target.disabled = true;
      try {
        await this._call("set_budget_lines", { budget_id: budget.id, lines }, false);
        this._budgetView = "report";
        this._renderActive();
      } catch (err) {
        ev.target.disabled = false;
        alert(errMsg(err));
      }
    });
  }

  // --- Listes avec formulaire (comptes, rubriques, classes, tiers) ------------------------------

  // --- Comptes partagés (décision 019) : dépenses communes d'un groupe, sans lien avec les comptes bancaires ---
  // Liste des comptes partagés, puis un écran par compte (this._shareId). Tout le calcul (parts, prochain payeur,
  // remboursements) vient de l'API.

  async _renderShares() {
    if (this._shareId) return this._renderShareDetail();
    const items = await this._items("list_shared_accounts");
    const row = (a) => {
      const names = a.participants.map((p) => p.name).join(", ");
      const next = a.participants.find((p) => p.id === a.next_participant_id);
      const sub = [
        names,
        t("{n} dépense(s)", { n: a.expense_count }),
        a.closed ? t("clôturé le {date}", { date: frDate(a.closed_on) }) : next ? t("prochain : {name}", { name: next.name }) : "",
      ];
      return `<div class="tx-row share-row" data-share="${a.id}">
        <div class="tx-main">
          <div class="tx-info">
            <div class="tx-desc">${esc(a.name)}</div>
            <div class="tx-sub">${esc(sub.filter(Boolean).join(" · "))}</div>
          </div>
          <div class="tx-right"><div class="tx-amounts"><div class="tx-amount">${fmtMoney(a.total, this._currency())}</div></div><span class="share-go">›</span></div>
        </div>
      </div>`;
    };
    const open = items.filter((a) => !a.closed);
    const closed = items.filter((a) => a.closed);
    this._bodyEl.innerHTML = `
      <div class="toolbar"><button class="add">+ ${t("Compte partagé")}</button></div>
      <div class="form-container"></div>
      <div class="month-sep">${t("En cours")}</div>
      <div class="share-list">${open.map(row).join("") || `<div class="empty">${t("Aucun compte partagé en cours. Un compte partagé réunit les dépenses communes d'un groupe (vacances…) pour les équilibrer.")}</div>`}</div>
      ${closed.length ? `<div class="month-sep">${t("Clôturés")}</div><div class="share-list">${closed.map(row).join("")}</div>` : ""}`;
    this._bodyEl.querySelectorAll(".share-row").forEach((el) => el.addEventListener("click", () => {
      this._shareId = Number(el.dataset.share);
      this._renderActive();
    }));
    this._bodyEl.querySelector(".add").addEventListener("click", () => this._showShareForm(this._bodyEl.querySelector(".form-container"), null));
  }

  // Création (account = null) ou modification : nom, notes, participants (renommer, retirer, ajouter).
  _showShareForm(container, account) {
    const people = account ? account.participants : [{ name: "" }, { name: "" }];
    const personHtml = (p) => `<div class="share-person" data-id="${p.id || ""}">
        <input type="text" class="p-name" value="${esc(p.name)}" placeholder="${t("Prénom")}">
        ${account && p.id ? `<button type="button" class="p-del" title="${p.expense_count ? t("A payé des dépenses : ne peut pas être retiré") : t("Retirer")}" ${p.expense_count ? "disabled" : ""}>✕</button>` : ""}
      </div>`;
    container.innerHTML = `
      <form class="entity-form share-form">
        <label class="full">${t("Nom")}<input type="text" name="name" value="${esc(account ? account.name : "")}" placeholder="${t("Week-end à la mer")}" required></label>
        <div class="full share-people"><div class="muted">${t("Participants (toi compris), au moins deux")}</div>${people.map(personHtml).join("")}</div>
        <div class="full"><button type="button" class="secondary p-add">+ ${t("Participant")}</button></div>
        <label class="full">${t("Notes")}<input type="text" name="notes" value="${esc(account ? account.notes || "" : "")}"></label>
        <div class="form-actions">
          <button type="submit">${account ? t("Enregistrer") : t("Créer")}</button>
          <button type="button" class="cancel">${t("Annuler")}</button>
        </div>
      </form>`;
    const form = container.querySelector("form");
    const list = form.querySelector(".share-people");
    const removed = [];
    form.querySelector(".p-add").addEventListener("click", () => {
      list.insertAdjacentHTML("beforeend", personHtml({ name: "" }));
      list.lastElementChild.querySelector("input").focus();
    });
    list.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".p-del");
      if (!btn) return;
      const row = btn.closest(".share-person");
      removed.push(Number(row.dataset.id));
      row.remove();
    });
    form.querySelector(".cancel").addEventListener("click", () => (container.innerHTML = ""));
    form.querySelector('[name="name"]').focus();
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = form.querySelector('[name="name"]').value.trim();
      const notes = form.querySelector('[name="notes"]').value.trim() || null;
      const rows = [...list.querySelectorAll(".share-person")]
        .map((el) => ({ id: el.dataset.id ? Number(el.dataset.id) : null, name: el.querySelector(".p-name").value.trim() }))
        .filter((p) => p.id || p.name);
      if (rows.some((p) => !p.name)) return alert(t("Chaque participant doit avoir un nom."));
      if (rows.length < 2) return alert(t("Il faut au moins deux participants."));
      const folded = rows.map((p) => p.name.toLowerCase());
      if (new Set(folded).size !== folded.length) return alert(t("Deux participants portent le même nom."));
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        if (!account) {
          const res = await this._call("create_shared_account", { name, participants: rows.map((p) => p.name), ...(notes ? { notes } : {}) }, true);
          this._shareId = res.id;
        } else {
          const id = account.id;
          await this._call("update_shared_account", { shared_account_id: id, name, notes }, false);
          // ajouts d'abord : on ne descend jamais sous deux participants en cours de route
          for (const p of rows.filter((x) => !x.id)) await this._call("add_shared_participant", { shared_account_id: id, name: p.name }, false);
          for (const p of rows.filter((x) => x.id && x.name !== account.participants.find((o) => o.id === x.id).name)) {
            await this._call("rename_shared_participant", { shared_account_id: id, participant_id: p.id, name: p.name }, false);
          }
          for (const pid of removed) await this._call("remove_shared_participant", { shared_account_id: id, participant_id: pid }, false);
        }
        this._renderActive();
      } catch (err) {
        submit.disabled = false;
        alert(errMsg(err));
        if (account) this._renderActive(true); // une partie a pu être enregistrée : montrer l'état réel
      }
    });
  }

  async _renderShareDetail() {
    let a;
    try {
      a = await this._call("get_shared_account", { shared_account_id: this._shareId }, true);
    } catch (err) {
      this._shareId = null; // supprimé entre-temps
      return this._renderShares();
    }
    const name = new Map(a.participants.map((p) => [p.id, p.name]));
    const next = a.participants.find((p) => p.id === a.next_participant_id);
    const share = a.participants.length ? a.participants[0].share : "0";
    const currency = this._currency();
    const signed = (v) => `${Number(v) > 0 ? "+" : ""}${fmtMoney(v, currency)}`;
    const people = `<div class="table-wrap"><table class="share-table">
        <thead><tr><th>${t("Participant")}</th><th class="num">${t("Payé")}</th><th class="num">${t("Part")}</th><th class="num">${t("Solde")}</th></tr></thead>
        <tbody>${a.participants.map((p) => `<tr class="${p.id === a.next_participant_id ? "share-next" : ""}">
          <td>${esc(p.name)}${p.id === a.next_participant_id ? ` <span class="badge warn">${t("prochain")}</span>` : ""}</td>
          <td class="num">${fmtMoney(p.paid, currency)}</td><td class="num">${fmtMoney(p.share, currency)}</td>
          <td class="num ${Number(p.balance) < 0 ? "neg" : Number(p.balance) > 0 ? "pos" : ""}">${signed(p.balance)}</td></tr>`).join("")}</tbody>
      </table></div>
      <div class="muted hint">${t("Solde = payé − part : positif, la personne doit recevoir ; négatif, elle doit verser.")}</div>`;
    const transfers = a.settlement.length
      ? a.settlement.map((x) => `<div class="share-transfer"><span>${t("{from} verse à {to}", { from: `<strong>${esc(x.from_name)}</strong>`, to: `<strong>${esc(x.to_name)}</strong>` })}</span><strong>${fmtMoney(x.amount, currency)}</strong></div>`).join("")
      : `<div class="empty">${t("Personne ne doit rien : chacun a payé sa part.")}</div>`;
    const expenses = a.expenses.map((e) => `<div class="tx-row" data-expense="${e.id}">
        <div class="tx-main">
          <div class="tx-info">
            <div class="tx-desc">${esc(e.label || t("Dépense"))}</div>
            <div class="tx-sub">${esc(`${frDate(e.date)} · ${t("payé par {name}", { name: name.get(e.participant_id) || "?" })}`)}</div>
          </div>
          <div class="tx-right">
            <div class="tx-amounts"><div class="tx-amount">${fmtMoney(e.amount, currency)}</div></div>
            ${a.closed ? "" : `<div class="tx-actions"><button class="edit" title="${t("Modifier")}">✎</button><button class="del" title="${t("Supprimer")}">✕</button></div>`}
          </div>
        </div>
      </div>`).join("") || `<div class="empty">${t("Aucune dépense pour l'instant.")}</div>`;
    const head = `<div class="tx-toolbar"><button class="secondary tx-back sh-back">← ${t("Comptes partagés")}</button></div>
      <div class="share-head"><div class="share-name">${esc(a.name)}</div>
        <div class="muted">${t("Total {total} · part de chacun {share}", { total: fmtMoney(a.total, currency), share: fmtMoney(share, currency) })}${a.participants.length && a.participants.some((p) => p.share !== share) ? ` ${t("(à un centime près)")}` : ""}${a.notes ? ` · ${esc(a.notes)}` : ""}</div></div>
      <div class="ok-msg" hidden></div>
      <div class="form-container"></div>`;
    const actions = a.closed
      ? `<div class="form-actions share-actions"><button class="secondary sh-reopen">${t("Rouvrir")}</button><button class="secondary sh-del">${t("Supprimer")}</button></div>`
      : `<div class="form-actions share-actions"><button class="sh-close">${t("Clôturer et équilibrer")}</button><button class="secondary sh-edit">${t("Modifier")}</button><button class="secondary sh-del">${t("Supprimer")}</button></div>`;
    if (a.closed) {
      this._bodyEl.innerHTML = `${head}
        <div class="share-closed">${t("Clôturé le {date}", { date: esc(frDate(a.closed_on)) })}</div>
        <div class="month-sep">${t("Remboursements à faire")}</div><div class="share-transfers">${transfers}</div>
        <div class="month-sep">${t("Participants")}</div>${people}
        <div class="month-sep">${t("Dépenses ({n})", { n: a.expenses.length })}</div><div class="share-expenses">${expenses}</div>
        ${actions}`;
    } else {
      const options = a.participants.map((p) => `<option value="${p.id}" ${p.id === a.next_participant_id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
      this._bodyEl.innerHTML = `${head}
        <div class="share-nextpayer">${t("Prochaine dépense :")} <strong>${esc(next ? next.name : "")}</strong>${next && a.total !== "0.00" ? ` <span class="muted">${t("(a payé {paid}, le moins du groupe)", { paid: fmtMoney(next.paid, currency) })}</span>` : ""}</div>
        <form class="entity-form sh-add">
          <label>${t("Payé par")}<select name="participant_id">${options}</select></label>
          <label>${t("Montant")}<input type="text" name="amount" inputmode="decimal" required></label>
          <label>${t("Libellé")}<input type="text" name="label" placeholder="${t("Courses, restaurant…")}"></label>
          <label>${t("Date")}<input type="date" name="date" value="${isoDate(new Date())}" required></label>
          <div class="form-actions"><button type="submit">${t("Ajouter la dépense")}</button></div>
        </form>
        <div class="month-sep">${t("Participants")}</div>${people}
        <div class="month-sep">${t("Pour équilibrer si l'on clôturait maintenant")}</div><div class="share-transfers">${transfers}</div>
        <div class="month-sep">${t("Dépenses ({n})", { n: a.expenses.length })}</div><div class="share-expenses">${expenses}</div>
        ${actions}`;
    }
    const $ = (sel) => this._bodyEl.querySelector(sel);
    const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener("click", fn); };
    const id = a.id;
    const run = async (service, data, after) => {
      try {
        await this._call(service, { shared_account_id: id, ...data }, false);
        if (after) after();
        await this._renderActive(true);
      } catch (err) {
        alert(errMsg(err));
      }
    };
    on(".sh-back", () => {
      this._shareId = null;
      this._renderActive();
    });
    on(".sh-edit", () => this._showShareForm($(".form-container"), a));
    on(".sh-close", () => {
      if (!confirm(t("Clôturer « {name} » ? Les dépenses seront figées et les remboursements définitifs (le compte pourra être rouvert).", { name: a.name }))) return;
      run("update_shared_account", { closed: true });
    });
    on(".sh-reopen", () => run("update_shared_account", { closed: false }));
    on(".sh-del", () => {
      if (!confirm(t("Supprimer « {name} », ses participants et ses {n} dépense(s) ?", { name: a.name, n: a.expenses.length }))) return;
      run("delete_shared_account", {}, () => (this._shareId = null));
    });
    const add = $(".sh-add");
    if (add) {
      add.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const amount = toNumber(add.querySelector('[name="amount"]').value);
        if (!Number.isFinite(amount) || amount <= 0) return alert(t("Montant invalide (saisir un montant positif)."));
        const pid = Number(add.querySelector('[name="participant_id"]').value);
        const label = add.querySelector('[name="label"]').value.trim();
        const btn = add.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await this._call("add_shared_expense", {
            shared_account_id: id, participant_id: pid, amount: amount.toFixed(2), date: add.querySelector('[name="date"]').value, ...(label ? { label } : {}),
          }, true);
          await this._renderActive(true);
          const after = res && res.participants && res.participants.find((p) => p.id === res.next_participant_id);
          const msg = $(".ok-msg");
          msg.textContent = `✓ ${t("{amount} payés par {name}.", { amount: fmtMoney(amount, currency), name: name.get(pid) })}${after ? ` ${t("Prochaine dépense : {name}.", { name: after.name })}` : ""}`;
          msg.hidden = false;
          clearTimeout(this._msgTimer);
          this._msgTimer = setTimeout(() => (msg.hidden = true), 8000);
        } catch (err) {
          btn.disabled = false;
          alert(errMsg(err));
        }
      });
    }
    $(".share-expenses").addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      const row = ev.target.closest("[data-expense]");
      if (!btn || !row) return;
      const e = a.expenses.find((x) => x.id === Number(row.dataset.expense));
      if (btn.classList.contains("del")) {
        if (!confirm(t("Supprimer la dépense « {label} » de {amount} ?", { label: e.label || t("Dépense"), amount: fmtMoney(e.amount, currency) }))) return;
        run("delete_shared_expense", { expense_id: e.id });
      } else if (btn.classList.contains("edit")) {
        this._bodyEl.querySelectorAll(".tx-edit").forEach((el) => el.remove());
        this._bodyEl.querySelectorAll(".tx-row.editing").forEach((el) => el.classList.remove("editing"));
        row.classList.add("editing");
        row.insertAdjacentHTML("afterend", `<div class="tx-edit"><form class="entity-form">
            <label>${t("Payé par")}<select name="participant_id">${a.participants.map((p) => `<option value="${p.id}" ${p.id === e.participant_id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
            <label>${t("Montant")}<input type="text" name="amount" inputmode="decimal" value="${esc(inputAmount(e.amount))}" required></label>
            <label>${t("Libellé")}<input type="text" name="label" value="${esc(e.label || "")}"></label>
            <label>${t("Date")}<input type="date" name="date" value="${esc(e.date)}" required></label>
            <div class="form-actions"><button type="submit">${t("Enregistrer")}</button><button type="button" class="cancel">${t("Annuler")}</button></div>
          </form></div>`);
        const box = row.nextElementSibling;
        const f = box.querySelector("form");
        f.querySelector(".cancel").addEventListener("click", () => { box.remove(); row.classList.remove("editing"); });
        f.addEventListener("submit", (ev2) => {
          ev2.preventDefault();
          const amount = toNumber(f.querySelector('[name="amount"]').value);
          if (!Number.isFinite(amount) || amount <= 0) return alert(t("Montant invalide (saisir un montant positif)."));
          run("update_shared_expense", {
            expense_id: e.id, participant_id: Number(f.querySelector('[name="participant_id"]').value), amount: amount.toFixed(2),
            date: f.querySelector('[name="date"]').value, label: f.querySelector('[name="label"]').value.trim() || null,
          });
        });
      }
    });
  }

  // Colonne « Opérations » des listes : nombre d'opérations rattachées, fourni par l'API (transaction_count).
  _countColumn() {
    return {
      label: t("Opérations"),
      num: true,
      html: (n) => (n.transaction_count ? n.transaction_count.toLocaleString(LOCALE) : '<span class="muted">0</span>'),
    };
  }

  // --- Aide : sous-menu de fiches courtes, indépendantes des données (pas d'appel API) ------------

  _helpTopics() {
    return [
      { key: "start", label: t("Pour commencer"), html: this._helpStartHtml() },
      { key: "concepts", label: t("Concepts"), html: this._helpConceptsHtml() },
      { key: "ops", label: t("Opérations"), html: this._helpOpsHtml() },
      { key: "import", label: t("Importer un relevé"), html: this._helpImportHtml() },
      { key: "recon", label: t("Pointage & rapprochement"), html: this._helpReconHtml() },
      { key: "accounts", label: t("Comptes & soldes"), html: this._helpAccountsHtml() },
      { key: "catclass", label: t("Rubriques vs Classes"), html: this._helpCatClassHtml() },
      { key: "schedules", label: t("Échéancier"), html: this._helpSchedulesHtml() },
      { key: "budgets", label: t("Budgets"), html: this._helpBudgetsHtml() },
      { key: "periods", label: t("Début des mois"), html: this._helpPeriodsHtml() },
      { key: "shares", label: t("Partages"), html: this._helpSharesHtml() },
      { key: "profiles", label: t("Profils"), html: this._helpProfilesHtml() },
      { key: "cards", label: t("Petites cartes"), html: this._helpCardsHtml() },
      { key: "access", label: t("Accès & capteurs"), html: this._helpAccessHtml() },
    ];
  }

  async _renderHelp() {
    const topics = this._helpTopics();
    if (!topics.some((x) => x.key === this._helpTopic)) this._helpTopic = topics[0].key;
    this._bodyEl.innerHTML = `
      <div class="help-layout">
        <div class="help-menu">
          ${topics.map((x) => `<button type="button" data-topic="${x.key}" class="${x.key === this._helpTopic ? "active" : ""}">${esc(x.label)}</button>`).join("")}
        </div>
        <div class="help-content">${topics.find((x) => x.key === this._helpTopic).html}</div>
      </div>
    `;
    this._bodyEl.querySelector(".help-menu").addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      if (!btn) return;
      this._helpTopic = btn.dataset.topic;
      this._renderActive(true);
    });
  }

  _helpStartHtml() {
    return `
      <h3>${t("Pour commencer")}</h3>
      <p>${t("Trois étapes avant ta première saisie, pas plus.")}</p>
      <ol>
        <li>${t("Crée tes comptes (onglet Comptes) : compte courant, livret, carte…")}</li>
        <li>${t("Crée quelques rubriques (onglet Rubriques) : Alimentation, Logement, Salaire… Pas besoin d'être exhaustif, tu complèteras plus tard.")}</li>
        <li>${t("Saisis tes opérations (onglet Opérations) : choisis le compte, puis « + Ajouter ». Pense à sélectionner la rubrique correspondant à l'opération.")}</li>
      </ol>
      <p>${t("Une rubrique mal choisie ne bloque rien : elle se change à tout moment, même après coup.")}</p>
      <p>${t("Pour aller plus vite, tu peux aussi importer le relevé de ta banque (voir « Importer un relevé »).")}</p>
    `;
  }

  // ☑/☐ (pointée) et 🔒/🔓 (rapprochée) : mêmes glyphes et même grisé/coloré qu'en vrai dans la liste des opérations.
  _helpMockState(pointed, reconciled) {
    return `<span class="help-mock-point ${pointed ? "on" : ""}">${pointed ? "☑" : "☐"}</span>`
      + `<span class="help-mock-reco ${reconciled ? "on" : ""}">${reconciled ? "🔒" : "🔓"}</span>`;
  }

  _helpReconHtml() {
    return `
      <h3>${t("Pointage & rapprochement")}</h3>
      <p>${t("Deux niveaux de vérification, à ne pas confondre.")}</p>
      <ul>
        <li>${t("Pointée : tu as vérifié que l'opération existe bien sur le site de ta banque. C'est ton suivi personnel, au jour le jour.")}</li>
        <li>${t("Rapprochée : l'opération correspond définitivement au relevé bancaire officiel. Une fois rapprochée, elle ne doit plus bouger.")}</li>
      </ul>
      <p>${t("En pratique : pointe au fil de l'eau, rapproche à la réception de chaque relevé.")}</p>
      <h3>${t("Le module d'aide au rapprochement")}</h3>
      <p>${t("Un écart entre ton solde et celui de la banque ? Le bouton « Rapprochement » (onglet Opérations) t'aide à le retrouver :")}</p>
      <ol>
        <li>${t("Il montre toutes les opérations pas encore rapprochées, quelle que soit leur date.")}</li>
        <li>${t("Tu saisis le solde affiché sur le site de ta banque.")}</li>
        <li>${t("L'écart avec ton solde pointé (banque) s'affiche aussitôt.")}</li>
        <li>${t("S'il correspond exactement au montant d'une opération visible, elle est surlignée : doublon ou oubli probable.")}</li>
        <li>${t("Une ligne en rouge a sans doute été saisie dans le mauvais sens : une recette à la place d'une dépense, ou l'inverse.")}</li>
        <li>${t("L'écart reste inexpliqué (frais, intérêts…) ? « Ajuster le solde » crée une opération de ce montant.")}</li>
      </ol>
      <p>${t("Pointe ou rapproche les opérations une à une : l'écart se recalcule automatiquement à chaque fois.")}</p>
      <h3>${t("Cas pratique")}</h3>
      <p>${t("Rapprochée veut dire confirmée des deux côtés : rapprochée dans My Bank, et cochée sur le site de ta banque (beaucoup de banques affichent une icône ✓ sur chaque opération confirmée, comme dans l'exemple ci-dessous).")}</p>
      <div class="help-mock">
        <div class="help-mock-col">
          <div class="help-mock-title">${t("Dans My Bank")}</div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#c9a24a">BL</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("Boulangerie")}</span><span class="help-mock-sub">${t("Alimentation")}</span></span>
            <span class="help-mock-amount">− 4,50 €</span>
            <span class="help-mock-state">${this._helpMockState(false, false)}</span>
          </div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#9aa5b1">CC</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("Café du Coin")}</span><span class="help-mock-sub">${t("Restaurants")}</span></span>
            <span class="help-mock-amount">− 3,80 €</span>
            <span class="help-mock-state">${this._helpMockState(false, false)}</span>
          </div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#4caf7d">PL</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("Pharmacie Lenoir")}</span><span class="help-mock-sub">${t("Santé")}</span></span>
            <span class="help-mock-amount">− 9,40 €</span>
            <span class="help-mock-state">${this._helpMockState(true, false)}</span>
          </div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#3b82c4">SA</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("Salaire")}</span><span class="help-mock-sub">${t("Salaire")}</span></span>
            <span class="help-mock-amount">+ 1 780,00 €</span>
            <span class="help-mock-state">${this._helpMockState(true, true)}</span>
          </div>
        </div>
        <div class="help-mock-col">
          <div class="help-mock-title">${t("Sur le site de ta banque (exemple)")}</div>
          <div class="help-mock-row ghost">${t("Pas encore sur le relevé")}</div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#9aa5b1">CC</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("CAFE DU COIN FR")}</span><span class="help-mock-sub">${t("Restaurants")}</span></span>
            <span class="help-mock-amount">− 3,80 €</span>
            <span class="help-mock-tick"></span>
          </div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#4caf7d">PL</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("PHARMACIE LENOIR")}</span><span class="help-mock-sub">${t("Santé")}</span></span>
            <span class="help-mock-amount">− 9,40 €</span>
            <span class="help-mock-state-empty">—</span>
          </div>
          <div class="help-mock-row">
            <span class="help-mock-icon" style="background:#3b82c4">SA</span>
            <span class="help-mock-info"><span class="help-mock-label">${t("VIREMENT SALAIRE")}</span><span class="help-mock-sub">${t("Virements reçus")}</span></span>
            <span class="help-mock-amount">+ 1 780,00 €</span>
            <span class="help-mock-check">✓</span>
          </div>
        </div>
      </div>
      <ul>
        <li>${t("L'opération Salaire est pointée car elle apparaît sur le site de la banque et compte dans le solde ; elle est rapprochée parce qu'elle y a été cochée comme telle.")}</li>
        <li>${t("L'opération Pharmacie Lenoir est seulement pointée : elle apparaît sur le site de la banque, mais la coche de rapprochement n'y est pas encore disponible.")}</li>
        <li>${t("L'opération Café du Coin est à pointer puisqu'elle apparaît sur le site de la banque. Elle pourra aussi être rapprochée dans My Bank dès qu'elle sera cochée sur le site, la coche y étant disponible.")}</li>
        <li>${t("L'opération Boulangerie n'est ni à pointer ni à rapprocher : elle ne figure pas encore sur le site de la banque, donc pas dans le solde banque — mais elle compte déjà dans le solde prévisionnel.")}</li>
      </ul>
      <h3>${t("Date limite de paiement")}</h3>
      <p>${t("Une opération peut avoir une date limite de paiement (facultative ; une planification peut la poser sur les opérations qu'elle génère, en jours après leur date). Tant qu'elle n'est pas pointée, elle est signalée en orange quelques jours avant (délai réglé dans les options de l'intégration), puis en rouge comme impayée une fois la date limite dépassée. La pointer fait disparaître l'alerte.")}</p>
    `;
  }

  _helpConceptsHtml() {
    return `
      <h3>${t("Concepts")}</h3>
      <ul>
        <li><strong>${t("Compte")}</strong> — ${t("où vit l'argent : banque, livret, carte…")}</li>
        <li><strong>${t("Opération")}</strong> — ${t("un mouvement d'argent : dépense, recette ou virement.")}</li>
        <li><strong>${t("Rubrique")}</strong> — ${t("à quoi sert l'argent : Alimentation, Loisirs… Utilisée par le budget et les graphiques. Son type (dépense ou recette) n'est qu'indicatif : rien n'empêche d'y rattacher une opération dans l'autre sens si besoin (un remboursement sur une rubrique de dépense, par exemple).")}</li>
        <li><strong>${t("Classe")}</strong> — ${t("une étiquette facultative, transversale aux rubriques (ex. « Vacances 2026 »).")}</li>
        <li><strong>${t("Tiers")}</strong> — ${t("qui reçoit ou envoie l'argent : un magasin, une personne…")}</li>
        <li><strong>${t("Ventilation")}</strong> — ${t("répartir une seule opération entre plusieurs rubriques (un ticket de supermarché, par exemple, pour séparer alimentation et petit électroménager).")}</li>
        <li><strong>${t("Virement")}</strong> — ${t("de l'argent qui change de compte sans être ni dépense ni recette.")}</li>
      </ul>
    `;
  }

  _helpCatClassHtml() {
    return `
      <h3>${t("Rubriques vs Classes")}</h3>
      <p>${t("La rubrique est obligatoire et structurante : elle alimente le budget, le tableau de bord et les graphiques. Chaque opération doit en avoir une.")}</p>
      <p>${t("La classe est facultative et purement analytique : une étiquette pour regrouper des opérations qui traversent plusieurs rubriques (un voyage avec transport, hôtel et restos, par exemple). Elle n'a aucun impact sur le budget ni sur les totaux.")}</p>
      <p>${t("En résumé : la rubrique est indispensable, la classe est un confort pour filtrer et analyser après coup.")}</p>
    `;
  }

  _helpSchedulesHtml() {
    return `
      <h3>${t("Échéancier")}</h3>
      <p>${t("Pour les opérations qui reviennent : salaire, loyer, abonnements, crédits…")}</p>
      <ul>
        <li>${t("Mode périodique : même montant, à intervalle régulier (ex. un abonnement mensuel).")}</li>
        <li>${t("Mode échéancier : un nombre fixe d'échéances comptées, comme un crédit (fin automatique à la dernière mensualité). Le montant peut varier d'une échéance à l'autre.")}</li>
        <li>${t("« Saisie automatique » inscrit les opérations à l'avance, un nombre de jours avant le 1er du mois que tu choisis.")}</li>
        <li>${t("La liste se regroupe par rubrique et se filtre par compte, rubrique, tiers ou texte.")}</li>
      </ul>
      <p>${t("Les échéances à venir s'affichent sur le tableau de bord, et peuvent s'inscrire automatiquement ou être saisies à la main le jour venu. Une planification qui arrive à sa fin te prévient par une alerte.")}</p>
    `;
  }

  _helpBudgetsHtml() {
    return `
      <h3>${t("Budgets")}</h3>
      <p>${t("Compare ce que tu comptes dépenser ou recevoir par rubrique (le prévu) à ce qui s'est vraiment passé (le réalisé).")}</p>
      <ul>
        <li>${t("Se règle mois par mois, rubrique par rubrique.")}</li>
        <li>${t("⇉ recopie un montant sur les mois suivants ; « Auto » remplit la ligne d'après ton échéancier.")}</li>
        <li>${t("Barres de progression et tableau de bord pour repérer les dérives en un coup d'œil.")}</li>
        <li>${t("Suis un mois, une plage de mois ou tout le budget ; le « i » d'une rubrique montre ses opérations.")}</li>
        <li>${t("« Copier » reprend un budget pour l'année suivante.")}</li>
        <li>${t("Tes mois ne commencent pas le 1er ? Voir « Début des mois ».")}</li>
      </ul>
    `;
  }

  _helpSharesHtml() {
    return `
      <h3>${t("Partages")}</h3>
      <p>${t("Pour suivre des dépenses communes, indépendamment des comptes bancaires : colocation, voyage entre amis, dépenses de couple…")}</p>
      <ul>
        <li>${t("Chaque participant enregistre ce qu'il a payé.")}</li>
        <li>${t("L'appli calcule qui doit combien à qui pour équilibrer.")}</li>
        <li>${t("Totalement indépendant de tes comptes et opérations bancaires : ça ne touche pas tes soldes.")}</li>
      </ul>
    `;
  }

  _helpProfilesHtml() {
    return `
      <h3>${t("Profils")}</h3>
      <p>${t("Un profil regroupe ses propres comptes, rubriques, classes et tiers : par exemple un par personne du foyer. Ce n'est pas une protection : toute personne qui a accès à My Bank peut passer d'un profil à l'autre.")}</p>
      <ul>
        <li>${t("Créer ou renommer un profil : Paramètres → Appareils et services → My Bank → Configurer.")}</li>
        <li>${t("Dès deux profils, les boutons en haut de cette carte changent le profil affiché ; ce navigateur retient le choix.")}</li>
        <li>${t("Ce que tu crées ici (compte, rubrique, classe, tiers) va dans le profil affiché ; opérations, planifications et budgets suivent leur compte.")}</li>
        <li>${t("Un virement ne relie que deux comptes du même profil. Modes de règlement et partages sont communs à tous les profils.")}</li>
        <li>${t("Petites cartes : réglées sur un compte ou un profil, elles le gardent ; sinon elles suivent le profil affiché ici.")}</li>
        <li>${t("Supprimer un profil et toutes ses données : même écran Configurer, « Supprimer un profil », avec deux confirmations.")}</li>
      </ul>
    `;
  }

  _helpOpsHtml() {
    return `
      <h3>${t("Opérations")}</h3>
      <p>${t("Tout ce qui se passe sur un compte, avec le solde après chaque ligne.")}</p>
      <ul>
        <li>${t("Choisis la période en haut : mois en cours, mois précédent, année, toutes les dates ou une plage de ton choix.")}</li>
        <li>${t("« Critères » filtre par tiers, rubrique, montant, texte… « Enregistrer par défaut » garde tes critères pour la prochaine fois.")}</li>
        <li>${t("« Rechercher dans tous les comptes » retrouve une opération sans savoir où elle est.")}</li>
        <li>${t("Coche plusieurs lignes (Maj+clic pour une plage), puis « Modifier la sélection… » : rubrique, classe, tiers ou état changent d'un coup.")}</li>
        <li>${t("Justificatif : ajoute un lien ou un fichier en modifiant l'opération, il s'ouvre ensuite avec 📎.")}</li>
        <li>${t("⬇ télécharge la liste affichée, pour un tableur.")}</li>
      </ul>
    `;
  }

  _helpImportHtml() {
    return `
      <h3>${t("Importer un relevé")}</h3>
      <p>${t("Plutôt que tout saisir à la main : télécharge le relevé sur le site de ta banque (CSV, OFX, CAMT.053, MT940 ou QIF), puis « Importer » dans l'onglet Opérations.")}</p>
      <ol>
        <li>${t("Un aperçu s'affiche d'abord : rien n'est enregistré tant que tu n'as pas validé.")}</li>
        <li>${t("Une opération déjà saisie à la main est reconnue et pointée, pas créée en double.")}</li>
        <li>${t("Tiers et rubrique sont proposés d'après tes imports précédents. Corrige si besoin : la carte s'en souviendra.")}</li>
      </ol>
      <p>${t("Réimporter un relevé ne crée pas de doublon, et un import s'annule depuis le même panneau. L'aperçu liste aussi les opérations absentes du relevé, pratique pour trouver un écart.")}</p>
    `;
  }

  _helpAccountsHtml() {
    return `
      <h3>${t("Comptes & soldes")}</h3>
      <p>${t("Un compte a plusieurs soldes, selon ce que tu veux savoir :")}</p>
      <ul>
        <li><strong>${t("Solde prévisionnel")}</strong> — ${t("tout ce que tu as saisi, opérations à venir comprises.")}</li>
        <li><strong>${t("Solde prévisionnel fin de mois")}</strong> — ${t("ce qu'il restera au dernier jour du mois.")}</li>
        <li><strong>${t("Solde (budget inclus)")}</strong> — ${t("pareil, en retirant ce qu'il reste à dépenser de ton budget et en ajoutant ce qu'il reste à recevoir.")}</li>
        <li><strong>${t("Solde banque (pointé)")}</strong> — ${t("ce que doit afficher le site de ta banque.")}</li>
        <li><strong>${t("Rapproché")}</strong> — ${t("ce que confirment tes relevés.")}</li>
      </ul>
      <p>${t("Les soldes affichés, leur ordre et celui mis en grand se choisissent en modifiant la carte dans le tableau de bord.")}</p>
      <p>${t("Dans l'onglet Comptes : ▲ / ▼ range les comptes, et le compte par défaut est présélectionné partout.")}</p>
    `;
  }

  _helpPeriodsHtml() {
    return `
      <h3>${t("Début des mois")}</h3>
      <p>${t("Ta paie n'arrive pas le 1er ? Tes mois peuvent commencer le jour où elle tombe.")}</p>
      <ul>
        <li>${t("Toujours le même jour : bouton « Début des mois » (onglets Opérations et Budgets), puis choisis le jour. Avec le 25 du mois précédent, janvier va du 25 décembre au 24 janvier.")}</li>
        <li>${t("Un mois différent des autres : change sa date dans le même panneau, ou modifie l'opération de ta paie et clique sur « Faire commencer … à cette date ».")}</li>
        <li>${t("Retour en arrière : ↺ annule la date d'un mois, et le jour 1 remet les mois du calendrier.")}</li>
      </ul>
      <p>${t("Budgets, soldes de fin de mois, listes et graphiques suivent aussitôt. Tes opérations ne changent pas, et l'échéancier garde ses dates. Le réglage vaut pour le profil affiché.")}</p>
    `;
  }

  _helpCardsHtml() {
    return `
      <h3>${t("Petites cartes")}</h3>
      <p>${t("En plus de cette carte, d'autres plus petites se posent où tu veux : modifie ton tableau de bord, « Ajouter une carte », puis cherche « My Bank ».")}</p>
      <ul>
        <li><strong>${t("Saisie rapide")}</strong> — ${t("ajouter une opération en quelques secondes, depuis le téléphone.")}</li>
        <li><strong>${t("Soldes d'un compte")}</strong> — ${t("les soldes de ton choix, avec les alertes d'opérations à payer.")}</li>
        <li><strong>${t("Budget et respect du budget")}</strong> — ${t("où tu en es ce mois-ci ou le mois précédent, et la tendance mois par mois.")}</li>
        <li><strong>${t("Dépenses par rubrique")}</strong> — ${t("où part l'argent, en barres ou en camembert : mois en cours, mois précédent ou plus long.")}</li>
        <li><strong>${t("Évolution du solde et échéances à venir")}</strong> — ${t("le passé en courbe, les semaines ou mois qui viennent en barres.")}</li>
      </ul>
      <p>${t("Chacune se règle dans son éditeur : compte, période, champs affichés…")}</p>
    `;
  }

  _helpAccessHtml() {
    return `
      <h3>${t("Accès & capteurs")}</h3>
      <p>${t("Dans Paramètres → Appareils et services → My Bank → Configurer (réservé aux administrateurs) :")}</p>
      <ul>
        <li>${t("Choisis qui voit tes comptes : aucun accès, lecture seule, ou lecture et écriture, utilisateur par utilisateur.")}</li>
        <li>${t("Publie le solde d'un compte comme capteur si tu en as besoin dans une automatisation. Attention : un capteur est visible par tous les utilisateurs de Home Assistant.")}</li>
        <li>${t("Règle combien de jours avant une date limite de paiement tu veux être prévenu.")}</li>
      </ul>
    `;
  }

  _accountsConfig() {
    return {
      deleteQuestion: t("Supprimer ce compte ?"),
      load: async () => (await this._ensureLookups(true)).accounts,
      idField: "account_id",
      services: ["create_account", "update_account", "delete_account"],
      // Ordre personnalisé : ▲ / ▼ sur chaque ligne ; « Ordre alphabétique » remet toutes les positions à 0.
      reorder: {
        service: "update_account",
        custom: (items) => accountsCustomOrdered(items),
      },
      // Un compte créé alors qu'un ordre personnalisé existe se range à la fin, pas en tête (position 0).
      beforeSave: (payload) => {
        const list = (this._lookups && this._lookups.accounts) || [];
        if (payload.account_id != null || !accountsCustomOrdered(list)) return payload;
        return { ...payload, position: Math.max(0, ...list.map((a) => Number(a.position) || 0)) + 1 };
      },
      move: {
        service: "move_account",
        account: true,
        hint: t("(le solde initial reste sur ce compte)"),
        targets: (item) => this._lookups.accounts.filter((a) => a.id !== item.id).map((a) => ({ id: a.id, name: `${a.name}${a.closed ? ` ${t("(clos)")}` : ""}` })),
      },
      columns: [
        { label: t("Nom"), html: (a) => `${esc(a.name)}${a.is_default ? ` <span class="muted" title="${t("Compte par défaut")}">★</span>` : ""}${a.closed ? ` <span class="muted">${t("(clos)")}</span>` : ""}` },
        { label: t("Type"), html: (a) => esc(ACCOUNT_KINDS[a.kind] || a.kind) },
        { label: t("Devise"), html: (a) => esc(a.currency) },
        { label: t("Solde"), num: true, html: (a) => fmtMoney(a.balances.total, a.currency) },
        this._countColumn(), // chaque jambe d'un virement compte sur son compte
      ],
      fields: [
        { key: "name", label: t("Nom"), required: true },
        { key: "kind", label: t("Type"), type: "select", options: () => Object.entries(ACCOUNT_KINDS).map(([id, name]) => ({ id, name })), default: "checking" },
        { key: "number", label: t("Numéro") },
        { key: "iban", label: "IBAN" },
        { key: "currency", label: t("Devise"), default: this._hass.config.currency,
          help: t("Code ISO 4217 sur 3 lettres (EUR, USD, GBP…). Celle de Home Assistant par défaut pour un nouveau compte.") },
        { key: "opening_balance", label: t("Solde initial"), type: "amount", default: "0" },
        { key: "opening_date", label: t("Date du solde initial"), type: "date" },
        { key: "notes", label: t("Notes") },
        { key: "closed", label: t("Compte clos"), type: "checkbox" },
        { key: "is_default", label: t("Compte par défaut"), type: "checkbox",
          help: t("Préselectionné partout où un compte se choisit. Un seul compte à la fois ; le cocher ici décoche l'ancien.") },
      ],
    };
  }

  _treeConfig(kind) {
    const isCategory = kind === "category";
    const listKey = isCategory ? "categories" : "classes";
    // Parents possibles : ni lui-même ni un de ses descendants ; pour une rubrique, seulement le type choisi
    // (et, pour une rubrique existante, seulement son propre type : l'API refuse un déplacement qui le changerait).
    const parentChoices = (item, kind) => this._lookups[listKey]
      .filter((n) => !item || (n.id !== item.id && !n.path.startsWith(item.path + " > ")))
      .filter((n) => !isCategory || !kind || (n.kind === kind && (!item || item.kind === kind)));
    const fields = [
      { key: "name", label: t("Nom"), required: true },
      {
        key: "parent_id",
        label: t("Parent"),
        type: "select",
        empty: t("— (racine)"),
        options: (item) => parentChoices(item, item && item.kind)
          .map((n) => ({ id: n.id, name: `${"  ".repeat(n.depth)}${n.name}` })),
      },
    ];
    if (isCategory) {
      fields.push({
        key: "kind",
        label: t("Type"),
        help: t("Rubrique racine ; hérité sinon."),
        type: "select",
        options: () => Object.entries(CATEGORY_KINDS).map(([id, name]) => ({ id, name })),
        default: "expense",
      });
    }
    fields.push({ key: "active", label: isCategory ? t("Active|rubrique") : t("Active|classe"), type: "checkbox", default: true });
    const columns = [
      { label: t("Nom"), html: (n) => `<span style="display: inline-block; padding-left: ${n.depth * 20}px">${esc(n.name)}</span>${n.active ? "" : ` <span class="muted">${isCategory ? t("(inactive)|rubrique") : t("(inactive)|classe")}</span>`}${isCategory ? this._catInfoHtml(n.id) : ""}` },
    ];
    if (isCategory) columns.push({ label: t("Type"), html: (n) => esc(CATEGORY_KINDS[n.kind] || n.kind) });
    // opérations rattachées directement (les sous-éléments ne sont pas cumulés)
    columns.push(this._countColumn());
    return {
      deleteQuestion: isCategory ? t("Supprimer cette rubrique ?") : t("Supprimer cette classe ?"),
      load: async () => (await this._ensureLookups(true))[listKey],
      idField: isCategory ? "category_id" : "class_id",
      services: isCategory
        ? ["create_category", "update_category", "delete_category"]
        : ["create_class", "update_class", "delete_class"],
      columns,
      fields,
      childAction: true,
      // ⇄ : opérations rattachées directement (les sous-éléments gardent les leurs)
      move: {
        service: isCategory ? "move_category" : "move_class",
        hint: t("(rattachées directement, pas celles des sous-éléments)"),
        targets: (item) => this._lookups[listKey].filter((n) => n.id !== item.id)
          .map((n) => ({ id: n.id, name: `${"  ".repeat(n.depth)}${n.name}${isCategory && n.kind !== item.kind ? ` (${CATEGORY_KINDS[n.kind].toLowerCase()})` : ""}` })),
        warn: (item, target) => {
          const tgt = this._lookups.category.get(target);
          return isCategory && tgt && tgt.kind !== item.kind
            ? t("Attention : « {target} » est de type {targetKind}, « {name} » de type {kind} (les suivis de budget changent).", {
              target: tgt.name, targetKind: CATEGORY_KINDS[tgt.kind].toLowerCase(), name: item.name, kind: CATEGORY_KINDS[item.kind].toLowerCase(),
            })
            : "";
        },
      },
      // Branche (a au moins un enfant) : ligne mise en avant ; feuille : ligne simple.
      rowClass: (n, items) => (items.some((c) => c.parent_id === n.id) ? "tree-branch" : ""),
      // Type et parent liés : un parent impose son type (champ verrouillé) ; changer le type d'une racine
      // recharge la liste « Parent » avec les rubriques de ce type.
      onFormReady: isCategory
        ? (form, item) => {
            const parentEl = form.querySelector('[name="parent_id"]');
            const kindEl = form.querySelector('[name="kind"]');
            const sync = () => {
              const parent = this._lookups.category.get(Number(parentEl.value));
              if (parent) kindEl.value = parent.kind;
              kindEl.disabled = !!parent;
              const keep = parentEl.value;
              const choices = parentChoices(item, kindEl.value);
              parentEl.innerHTML = `<option value="">${t("— (racine)")}</option>` + choices
                .map((n) => `<option value="${n.id}">${esc(`${"  ".repeat(n.depth)}${n.name}`)}</option>`)
                .join("");
              parentEl.value = choices.some((n) => String(n.id) === keep) ? keep : "";
            };
            parentEl.addEventListener("change", sync);
            kindEl.addEventListener("change", sync);
            sync();
          }
        : null,
      // Le type d'une sous-rubrique est hérité : on ne l'envoie que pour une racine.
      beforeSave: (payload) => {
        if (isCategory && payload.parent_id) delete payload.kind;
        return payload;
      },
    };
  }

  _payeesConfig() {
    return {
      deleteQuestion: t("Supprimer ce tiers ?"),
      search: true,
      load: async () => (await this._ensureLookups(true)).payees,
      idField: "payee_id",
      services: ["create_payee", "update_payee", "delete_payee"],
      move: {
        service: "move_payee",
        targets: (item) => this._lookups.payees.filter((p) => p.id !== item.id).map((p) => ({ id: p.id, name: `${p.name}${p.active ? "" : ` ${t("(inactif)")}`}` })),
      },
      columns: [
        { label: t("Nom"), html: (p) => `${esc(p.name)}${p.active ? "" : ` <span class="muted">${t("(inactif)")}</span>`}` },
        { label: t("Rubrique par défaut"), html: (p) => esc((this._lookups.category.get(p.default_category_id) || {}).path || "") },
        this._countColumn(),
      ],
      fields: [
        { key: "name", label: t("Nom"), required: true },
        { key: "short_name", label: t("Nom abrégé") },
        {
          key: "default_category_id",
          label: t("Rubrique par défaut"),
          type: "select",
          empty: "—",
          options: () => this._lookups.categories.map((c) => ({ id: c.id, name: `${"  ".repeat(c.depth)}${c.name}` })),
        },
        { key: "phone", label: t("Téléphone") },
        { key: "mobile", label: t("Mobile") },
        { key: "email", label: t("E-mail") },
        { key: "address1", label: t("Adresse") },
        { key: "postal_code", label: t("Code postal") },
        { key: "city", label: t("Ville") },
        { key: "iban", label: "IBAN" },
        { key: "swift", label: "BIC / SWIFT" },
        { key: "notes", label: t("Remarque") },
        { key: "active", label: t("Actif"), type: "checkbox", default: true },
      ],
    };
  }

  async _renderCrud(cfg) {
    const items = await cfg.load();
    const header = cfg.columns.map((c) => `<th class="${c.num ? "num" : ""}">${esc(c.label)}</th>`).join("");
    const rowHtml = (it) => `<tr class="${cfg.rowClass ? cfg.rowClass(it, items) : ""}" data-id="${it.id}" data-text="${esc(String(it.name || "").toLowerCase())}">
        ${cfg.columns.map((c) => `<td class="${c.num ? "num" : ""}">${c.html(it)}</td>`).join("")}
        <td class="actions">
          ${cfg.childAction ? `<button class="child" title="${t("Ajouter un sous-élément")}">＋</button>` : ""}
          ${cfg.reorder ? `<button class="up" title="${t("Monter")}" ${items.indexOf(it) === 0 ? "disabled" : ""}>▲</button><button class="down" title="${t("Descendre")}" ${items.indexOf(it) === items.length - 1 ? "disabled" : ""}>▼</button>` : ""}
          ${cfg.move && it.transaction_count ? `<button class="move" title="${t("Déplacer ses opérations vers…")}">⇄</button>` : ""}
          <button class="edit" title="${t("Modifier")}">✎</button>
          <button class="del" title="${t("Supprimer")}">✕</button>
        </td>
      </tr>`;
    this._bodyEl.innerHTML = `
      <div class="toolbar">
        ${cfg.search ? `<input type="search" class="filter" placeholder="${t("Rechercher…")}">` : ""}
        <button class="add">+ ${t("Ajouter")}</button>
        ${cfg.reorder && items.length > 1 ? `<span class="muted reorder-hint">${cfg.reorder.custom(items) ? t("Ordre personnalisé (▲ / ▼), repris dans toutes les listes de comptes.") : t("Ordre alphabétique ; ▲ / ▼ pour choisir un autre ordre, repris dans toutes les listes de comptes.")}</span>
          ${cfg.reorder.custom(items) ? `<button class="secondary reorder-alpha">${t("Ordonner par ordre alphabétique")}</button>` : ""}` : ""}
      </div>
      <div class="ok-msg" ${this._flashMsg ? "" : "hidden"}>${esc(this._flashMsg || "")}</div>
      <div class="form-container"></div>
      <div class="table-wrap"><table><thead><tr>${header}<th></th></tr></thead>
      <tbody>${items.map(rowHtml).join("") || `<tr><td colspan="${cfg.columns.length + 1}">${t("Aucun élément.")}</td></tr>`}</tbody></table></div>
    `;
    this._flashMsg = null;
    const formContainer = this._bodyEl.querySelector(".form-container");
    // Un seul formulaire ouvert à la fois : en haut (ajout) ou dans le tableau (modification, sous-élément).
    const closeForms = () => {
      formContainer.innerHTML = "";
      this._bodyEl.querySelectorAll("tbody tr.form-row").forEach((r) => r.remove());
      this._bodyEl.querySelectorAll("tbody tr.editing").forEach((r) => r.classList.remove("editing"));
    };
    // Modification : le formulaire remplace la ligne ; sous-élément : il s'insère juste sous le parent.
    const inlineForm = (tr, item, preset) => {
      closeForms();
      const formRow = document.createElement("tr");
      formRow.className = "form-row";
      formRow.innerHTML = `<td colspan="${cfg.columns.length + 1}"></td>`;
      tr.after(formRow);
      if (item) tr.classList.add("editing");
      this._showForm(formRow.firstElementChild, cfg, item, preset, closeForms);
    };
    this._bodyEl.querySelector(".add").addEventListener("click", () => {
      closeForms();
      this._showForm(formContainer, cfg, null);
    });
    // Positions écrites seulement là où elles changent ; toutes les lignes reçoivent 1..N (ordre complet et stable).
    const savePositions = async (positions, focusId) => {
      const changes = items.filter((it) => Number(it.position) !== positions.get(it.id));
      this._bodyEl.querySelectorAll(".actions button, .reorder-alpha").forEach((b) => (b.disabled = true));
      try {
        for (const it of changes) await this._call(cfg.reorder.service, { [cfg.idField]: it.id, position: positions.get(it.id) }, false);
      } catch (err) {
        alert(errMsg(err));
      }
      this._lookups = null;
      this._focusId = focusId;
      this._renderActive(true);
    };
    const alphaBtn = this._bodyEl.querySelector(".reorder-alpha");
    if (alphaBtn) alphaBtn.addEventListener("click", () => {
      if (!confirm(t("Remettre les comptes dans l'ordre alphabétique ?"))) return;
      savePositions(new Map(items.map((it) => [it.id, 0])), null);
    });
    if (this._focusId != null) {
      const tr = this._bodyEl.querySelector(`tbody tr[data-id="${this._focusId}"]`);
      this._focusId = null;
      if (tr) tr.classList.add("flash"); // mise en évidence sans défilement : la liste reste où elle était
    }
    const filter = this._bodyEl.querySelector(".filter");
    if (filter) {
      filter.addEventListener("input", () => {
        const q = filter.value.trim().toLowerCase();
        this._bodyEl.querySelectorAll("tbody tr[data-id]").forEach((tr) => {
          tr.style.display = !q || tr.dataset.text.includes(q) ? "" : "none";
        });
      });
    }
    this._bodyEl.querySelector("tbody").addEventListener("click", async (ev) => {
      const btn = ev.target.closest("button");
      const tr = ev.target.closest("tr[data-id]");
      if (!btn || !tr) return;
      const item = items.find((it) => it.id === Number(tr.dataset.id));
      if (btn.classList.contains("up") || btn.classList.contains("down")) {
        const order = [...items];
        const i = order.indexOf(item);
        const j = btn.classList.contains("up") ? i - 1 : i + 1;
        if (j < 0 || j >= order.length) return;
        [order[i], order[j]] = [order[j], order[i]];
        savePositions(new Map(order.map((it, k) => [it.id, k + 1])), item.id);
      } else if (btn.classList.contains("edit")) {
        inlineForm(tr, item);
      } else if (btn.classList.contains("child")) {
        inlineForm(tr, null, { parent_id: item.id });
      } else if (btn.classList.contains("move")) {
        closeForms();
        const formRow = document.createElement("tr");
        formRow.className = "form-row";
        formRow.innerHTML = `<td colspan="${cfg.columns.length + 1}"></td>`;
        tr.after(formRow);
        this._showMoveForm(formRow.firstElementChild, cfg, item, closeForms);
      } else if (btn.classList.contains("del")) {
        if (!confirm(cfg.deleteQuestion)) return;
        try {
          await this._call(cfg.services[2], { [cfg.idField]: item.id }, false);
          this._lookups = null;
          this._renderActive(true);
        } catch (err) {
          alert(errMsg(err));
        }
      }
    });
  }

  // Déplacement en masse (décision 020) : toutes les opérations (et planifications) de `item` vers un autre élément,
  // puis, si demandé, suppression de `item` devenu inutilisé.
  _showMoveForm(container, cfg, item, onClose) {
    const m = cfg.move;
    const count = item.transaction_count.toLocaleString(LOCALE);
    container.innerHTML = `
      <form class="entity-form move-form">
        <div class="full">${t("Déplacer les {count} opération(s) de « {name} »{hint}, et ses planifications, vers :", { count: `<strong>${count}</strong>`, name: esc(item.name), hint: m.hint ? ` ${esc(m.hint)}` : "" })}</div>
        <label class="full">${t("Vers")}<select name="target" required><option value="">${t("— choisir —")}</option>${m.targets(item).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label>
        ${m.account ? `<label class="check full"><input type="checkbox" name="reconciled">${t("Inclure les opérations rapprochées (les soldes rapprochés des deux comptes changent)")}</label>` : ""}
        <label class="check full"><input type="checkbox" name="delete">${t("Supprimer « {name} » ensuite", { name: esc(item.name) })}</label>
        <div class="form-actions"><button type="submit">${t("Déplacer")}</button><button type="button" class="cancel">${t("Annuler")}</button></div>
      </form>`;
    const form = container.querySelector("form");
    form.querySelector(".cancel").addEventListener("click", onClose);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const select = form.querySelector('[name="target"]');
      if (!select.value) return alert(t("Choisir l'élément qui reçoit les opérations."));
      const target = Number(select.value);
      const targetName = m.targets(item).find((x) => x.id === target).name.trim();
      const warning = m.warn ? m.warn(item, target) : "";
      const question = t("Déplacer les {count} opération(s) de « {name} » vers « {target} » ?", { count, name: item.name, target: targetName });
      if (!confirm(`${question}${warning ? `\n\n${warning}` : ""}`)) return;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      let res;
      try {
        const data = { [cfg.idField]: item.id, target_id: target };
        if (m.account && form.querySelector('[name="reconciled"]').checked) data.include_reconciled = true;
        res = await this._call(m.service, data, true);
      } catch (err) {
        submit.disabled = false;
        return alert(errMsg(err));
      }
      const vars = { n: res.transactions, s: res.schedules, name: item.name, target: targetName };
      let msg = `✓ ${res.schedules
        ? t("{n} opération(s) et {s} planification(s) déplacée(s) de « {name} » vers « {target} ».", vars)
        : t("{n} opération(s) déplacée(s) de « {name} » vers « {target} ».", vars)}`;
      if (form.querySelector('[name="delete"]').checked) {
        try {
          await this._call(cfg.services[2], { [cfg.idField]: item.id }, false);
          msg += ` ${t("« {name} » a été supprimé.", vars)}`;
        } catch (err) {
          msg += ` ${t("« {name} » n'a pas pu être supprimé : {error}", { ...vars, error: errMsg(err) })}`;
        }
      }
      this._flashMsg = msg;
      this._focusId = target;
      this._lookups = null;
      this._renderActive(true);
    });
  }

  _fieldHtml(f, item, preset) {
    const value = item ? item[f.key] : preset && f.key in preset ? preset[f.key] : f.default;
    const name = esc(f.key);
    if (f.type === "select") {
      const empty = f.empty !== undefined ? `<option value="">${esc(f.empty)}</option>` : "";
      const opts = f.options(item)
        .map((o) => `<option value="${esc(o.id)}" ${String(o.id) === String(value ?? "") ? "selected" : ""}>${esc(o.name)}</option>`)
        .join("");
      return `<label><span class="field-label">${esc(f.label)}${fieldHelpButtonHtml(f.help)}</span><select name="${name}">${empty}${opts}</select>${fieldHintHtml(f.help)}</label>`;
    }
    if (f.type === "checkbox") {
      // Espaceur invisible de la même hauteur que la ligne de libellé des autres champs (texte
      // 12px + l'espacement de `label`), pour que la case à cocher démarre au même niveau que
      // les champs de saisie voisins au lieu de flotter plus haut dans sa cellule de la grille.
      return `<label class="check check-aligned"><span class="check-spacer" aria-hidden="true">&nbsp;</span><span class="check-row"><input type="checkbox" name="${name}" ${value ? "checked" : ""}>${esc(f.label)}${fieldHelpButtonHtml(f.help)}</span>${fieldHintHtml(f.help)}</label>`;
    }
    if (f.type === "date" || f.type === "month" || f.type === "number") {
      return `<label>${esc(f.label)}<input type="${f.type}" name="${name}" value="${esc(value ?? "")}" ${f.required ? "required" : ""}></label>`;
    }
    const shown = f.type === "amount" && (LANG === "fr" || LANG === "de") ? String(value ?? "").replace(".", ",") : value ?? "";
    // Le libellé et le bouton d'aide doivent être sur la même ligne : dans un `label` en colonne,
    // un texte brut suivi d'un élément devient deux lignes distinctes sans ce conteneur commun.
    return `<label><span class="field-label">${esc(f.label)}${fieldHelpButtonHtml(f.help)}</span><input type="text" name="${name}" ${f.type === "amount" ? 'inputmode="decimal"' : ""} value="${esc(shown)}" ${f.required ? "required" : ""}>${fieldHintHtml(f.help)}</label>`;
  }

  _showForm(container, cfg, item, preset, onClose) {
    container.innerHTML = `
      <form class="entity-form">
        ${cfg.title ? `<span class="panel-title">${esc(cfg.title)}</span>` : ""}
        ${cfg.intro && !item ? `<div class="muted hint form-intro">${esc(cfg.intro)}</div>` : ""}
        ${cfg.fields.map((f) => this._fieldHtml(f, item, preset)).join("")}
        <div class="form-actions">
          <button type="submit">${cfg.submitLabel || (item ? t("Enregistrer") : t("Créer"))}</button>
          <button type="button" class="cancel">${t("Annuler")}</button>
        </div>
      </form>
    `;
    const form = container.querySelector("form");
    if (cfg.onFormReady) cfg.onFormReady(form, item, preset);
    form.querySelector(".cancel").addEventListener("click", () => (onClose ? onClose() : (container.innerHTML = "")));
    form.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".field-help");
      if (!btn) return;
      ev.preventDefault(); // dans un <label> : ne pas cocher / décocher la case
      toggleFieldHint(btn);
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      let payload = {};
      for (const f of cfg.fields) {
        const el = form.querySelector(`[name="${f.key}"]`);
        if (f.type === "checkbox") payload[f.key] = el.checked;
        else if (f.type === "select") payload[f.key] = el.value === "" ? null : (/^\d+$/.test(el.value) ? Number(el.value) : el.value);
        else if (f.type === "number") payload[f.key] = el.value === "" ? null : Number(el.value);
        else payload[f.key] = el.value.trim() === "" ? null : el.value.trim();
      }
      if (!item) for (const key of Object.keys(payload)) if (payload[key] === null) delete payload[key];
      if (item) payload[cfg.idField] = item.id;
      if (cfg.beforeSave) payload = cfg.beforeSave(payload);
      try {
        const res = await this._call(item ? cfg.services[1] : cfg.services[0], payload, true);
        if (cfg.afterSave) cfg.afterSave(res);
        container.innerHTML = "";
        this._lookups = null;
        // rafraîchissement sur place, l'élément enregistré est brièvement surligné
        this._focusId = item ? item.id : res && res.id;
        this._renderActive(true);
      } catch (err) {
        alert(errMsg(err));
      }
    });
    container.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

class MyBankCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    setLanguage(hass);
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const selected = new Set(
      Array.isArray(this._config.sections) && this._config.sections.length
        ? this._config.sections
        : SECTION_DEFS.map((s) => s.key)
    );
    this.shadowRoot.innerHTML = `
      <style>
        .row { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
        p { color: var(--secondary-text-color); font-size: 13px; }
      </style>
      <p>${t("Volets affichés par cette carte (décoche ceux dont tu n'as pas besoin sur ce dashboard) :")}</p>
      ${SECTION_DEFS.map(
        (s) => `<div class="row"><input type="checkbox" id="s-${s.key}" ${selected.has(s.key) ? "checked" : ""}><label for="s-${s.key}">${esc(s.label)}</label></div>`
      ).join("")}
      <p>${t("Soldes du bandeau du volet « Opérations » (coche ceux à afficher, range-les avec les flèches, mets-en un ou plusieurs en emphase) :")}</p>
      ${balancesEditorHtml(this._config, SUMMARY_BALANCES)}
    `;
    SECTION_DEFS.forEach((s) => {
      this.shadowRoot.getElementById(`s-${s.key}`).addEventListener("change", () => this._emit());
    });
    wireBalancesEditor(this.shadowRoot, () => this._emit());
    this.shadowRoot.querySelectorAll(".bal-row input").forEach((el) => el.addEventListener("change", () => this._emit()));
  }

  _emit() {
    const sections = SECTION_DEFS.filter((s) => this.shadowRoot.getElementById(`s-${s.key}`).checked).map((s) => s.key);
    this._config = { ...this._config, sections };
    readBalancesEditor(this.shadowRoot, this._config, SUMMARY_BALANCES);
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config } }));
  }
}

// --- Cartes simples (tableau de bord smartphone) ---------------------------------------------------
// Saisie rapide, soldes d'un compte, suivi d'un budget. Elles réutilisent les appels de service et les briques
// de MyBankCard (formulaire de saisie, barres de réalisation) ; ni onglets, ni bandeau, ni historique.

// Champs masquables de la carte de saisie ; le montant est toujours affiché.
const ENTRY_FIELDS = [
  ["account", "Compte"],
  ["type", "Type (dépense, recette, virement)"],
  ["date", "Date"],
  ["due_date", "Date limite de paiement"],
  ["payee", "Tiers|champ"],
  ["payment_method", "Mode de règlement"],
  ["number", "N° de chèque"],
  ["label", "Libellé"],
  ["category", "Rubrique"],
  ["class", "Classe"],
  ["split", "Ventilation"],
  ["state", "Pointée / rapprochée"],
  ["notes", "Notes"],
  ["attachment", "Justificatif"],
].map(([key, label]) => ({ key, get label() { return t(label); } }));
const BUDGET_PERIODS = translated({ month: "Mois en cours", previous: "Mois précédent", cumul: "Du début du budget au mois en cours", all: "Toute la période" });
const SIMPLE_REFRESH_MS = 5 * 60 * 1000;

// Cartes graphiques : période passée (solde, dépenses par rubrique) et horizon à venir (échéances).
const TREND_PERIODS = translated({ month: "Mois en cours", "3months": "3 derniers mois", "6months": "6 derniers mois", "12months": "12 derniers mois", year: "Année en cours" });
// Dépenses par rubrique : les mêmes, plus le mois précédent (une courbe de solde, elle, va toujours jusqu'à aujourd'hui).
const SPENDING_PERIODS = translated({ month: "Mois en cours", previous: "Mois précédent", "3months": "3 derniers mois", "6months": "6 derniers mois", "12months": "12 derniers mois", year: "Année en cours" });
const SPENDING_DISPLAYS = translated({ bars: "Barres", pie: "Camembert" });
const PIE_OTHER_PERCENT = 3; // camembert : part (en %) sous laquelle une rubrique rejoint « Autres », sauf réglage de la carte
const UPCOMING_HORIZONS = translated({ "2weeks": "2 prochaines semaines", "4weeks": "4 prochaines semaines", "8weeks": "8 prochaines semaines", "3months": "3 prochains mois", "6months": "6 prochains mois", "12months": "12 prochains mois" });
const HORIZON_DAYS = { "2weeks": 14, "4weeks": 28, "8weeks": 56, "3months": 92, "6months": 183, "12months": 366 };
const HORIZON_BUCKET = { "2weeks": "week", "4weeks": "week", "8weeks": "week", "3months": "month", "6months": "month", "12months": "month" };
// Palette catégorielle fixe (une couleur par compte, jamais recalculée au gré des filtres) ; variante sombre
// choisie sur le mode sombre de hass, pas sur prefers-color-scheme (HA peut différer de l'OS).
const SERIES_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"];
const SERIES_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];

function seriesColors(hass) {
  return hass && hass.themes && hass.themes.darkMode ? SERIES_DARK : SERIES_LIGHT;
}

// Ordre des comptes partout dans les cartes : alphabétique par défaut ; dès qu'un ordre personnalisé a été
// fait dans l'onglet Comptes (une position non nulle dans le profil), cet ordre-là, puis le nom.
function accountsCustomOrdered(list) {
  return list.some((a) => Number(a.position) !== 0);
}

function sortAccounts(list) {
  const custom = new Set(list.filter((a) => Number(a.position) !== 0).map((a) => a.profile_id));
  return [...list].sort((a, b) => (a.profile_id ?? 0) - (b.profile_id ?? 0)
    || (custom.has(a.profile_id) ? Number(a.position) - Number(b.position) : 0)
    || String(a.name).localeCompare(String(b.name), LOCALE, { sensitivity: "base", numeric: true })
    || a.id - b.id);
}

function svgEl(tag, attrs) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

// Comptes à retenir pour une carte graphique : ceux cochés dans account_ids (stockés en chaînes par l'éditeur
// générique), ou tous les comptes ouverts si le réglage est absent (cases toutes cochées = valeur par défaut).
function selectedAccountIds(config, accounts) {
  const raw = Array.isArray(config.account_ids) ? config.account_ids.map(Number) : null;
  return raw && raw.length ? accounts.filter((a) => raw.includes(a.id)).map((a) => a.id) : accounts.map((a) => a.id);
}

// Date courte pour un axe de graphique : jour + mois abrégé (dans la langue), année en plus si demandée.
// Jamais tout en chiffres (jj/mm vs mm/jj) : l'ordre numérique dépend de la locale (ex. « en » générique
// rend les dates en m/j/a) alors que le mois en lettres lève l'ambiguïté quelle que soit la langue.
function axisDate(iso, withYear) {
  const [y, m, d] = iso.split("-").map(Number);
  const opts = { day: "numeric", month: "short" };
  if (withYear) opts.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE, opts);
}

// Graduations régulières et « rondes » (pas de 1, 2 ou 5 × 10^n) couvrant [lo, hi], environ `count` intervalles.
function niceTicks(lo, hi, count) {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => st >= raw) || 10 * mag;
  const first = Math.floor(lo / step) * step, last = Math.ceil(hi / step) * step;
  const out = [];
  for (let v = first; v <= last + step / 2; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : Number(v.toPrecision(12)));
  return out;
}

// Montant abrégé pour un axe (« 1,2 k€ », « -500 € ») : discret, toujours dans la devise du compte.
const COMPACT_FORMATTERS = new Map();
function compactMoneyFormatter(currency) {
  const key = `${LOCALE}|${currency}`;
  if (!COMPACT_FORMATTERS.has(key)) {
    let f;
    try {
      f = new Intl.NumberFormat(LOCALE, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 });
    } catch (e) {
      f = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 });
    }
    COMPACT_FORMATTERS.set(key, f);
  }
  return COMPACT_FORMATTERS.get(key);
}

const SIMPLE_STYLE = `
  .card-title { font-size: 18px; font-weight: 500; margin: 0 0 8px; }
  .entry-msg { margin-bottom: 8px; padding: 10px 12px; border-radius: 4px; font-size: 14px;
    border-left: 4px solid var(--success-color, #43a047); background: rgba(var(--rgb-success-color, 67, 160, 71), 0.15); }
  .entry-card form.entity-form { margin-top: 0; }
  .bal-name { font-size: 15px; font-weight: 500; margin-bottom: 6px; }
  .bal-main { font-size: 26px; font-weight: 600; margin-bottom: 6px; }
  .bal-emph-label { font-size: 13px; color: var(--secondary-text-color); }
  .neg { color: var(--error-color, #db4437); }
  .bl { padding: 6px 0; border-bottom: 1px solid var(--divider-color); }
  .bl-head { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; margin-bottom: 4px; }
  .bl-amt { white-space: nowrap; color: var(--secondary-text-color); font-size: 13px; }
  .bl.branch .bl-name { font-weight: 600; }
  .bl.kind .bl-name { font-weight: 600; text-transform: uppercase; font-size: 12px; letter-spacing: 0.04em; color: var(--primary-color); }
  .bl .pbar { width: 100%; }
  .bc-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .bc-tools { display: flex; gap: 4px; margin-left: auto; }
  .bc-tools button { min-width: 32px; min-height: 28px; padding: 0 8px; font-size: 16px; line-height: 1; }
  table.budget-card { width: 100%; }
  table.budget-card td.num { color: var(--primary-text-color); }
  .bc-wrap { container-type: inline-size; }
  table.budget-card td:first-child { white-space: nowrap; }
  table.budget-card td { padding: 4px 6px; }
  table.budget-card td.bar { width: 100%; min-width: 60px; }
  /* carte étroite (smartphone) : le prévu passe sous le réalisé plutôt que de faire défiler le tableau */
  @container (max-width: 420px) { table.budget-card td.num { white-space: normal; } table.budget-card td.num span { white-space: nowrap; } table.budget-card td.bar { min-width: 44px; } }
  table.budget-card .pbar { width: 100%; }
  table.budget-card tr.tree-branch td { font-size: 14px; }
  table.budget-card button.tree-toggle { min-height: 24px; }
  .amt-good { color: var(--success-color, #43a047); }
  .amt-bad { color: var(--error-color, #db4437); }
  .chart-wrap svg { display: block; width: 100%; height: auto; overflow: visible; }
  .chart-grid { stroke: var(--divider-color); stroke-width: 1; }
  .chart-zero { stroke: var(--secondary-text-color); stroke-width: 1.5; opacity: 0.8; }
  .chart-tick { fill: var(--secondary-text-color); font-size: 10px; }
  .chart-label { fill: var(--primary-text-color); font-size: 11px; font-weight: 600; }
  .chart-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--secondary-text-color); margin-top: 8px; }
  .chart-legend .dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
  .chart-legend .dot.hollow { border-radius: 50%; border: 2px solid var(--secondary-text-color); width: 5px; height: 5px; }
  .chart-wrap { position: relative; }
  .chart-target { stroke: var(--secondary-text-color); stroke-width: 1; stroke-dasharray: 4 4; opacity: 0.7; }
  .chart-cross { stroke: var(--secondary-text-color); stroke-width: 1; opacity: 0.4; }
  .chart-hit { cursor: crosshair; touch-action: pan-y; }
  .chart-marker { pointer-events: none; }
  .chart-legend .chart-end-value { color: var(--primary-text-color); font-weight: 600; }
  .chart-legend .chart-end-value.neg, .chart-tip strong.neg { color: var(--error-color, #db4437); }
  .chart-hover { fill: var(--secondary-text-color); opacity: 0.08; }
  .chart-tip { position: absolute; top: 0; z-index: 1; pointer-events: none; background: var(--card-background-color, #fff);
    border: 1px solid var(--divider-color); border-radius: 6px; padding: 6px 8px; font-size: 12px; line-height: 1.6;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15); white-space: nowrap; }
  .chart-tip .tt-title { font-weight: 600; }
  .chart-tip .dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
  .pie-wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px 20px; }
  ha-card:has(.pie-wrap.active) { overflow: visible; } /* une longue liste « Autres » peut dépasser de la carte */
  .pie-wrap svg { flex: 0 1 220px; width: 220px; max-width: 100%; overflow: visible; }
  .pie-slice { stroke: var(--card-background-color, #fff); stroke-width: 2; stroke-linejoin: round; cursor: pointer; outline: none; transition: opacity 0.15s; }
  .pie-wrap.active .pie-slice:not(.on) { opacity: 0.45; }
  .pie-legend { flex: 1 1 190px; min-width: 0; font-size: 13px; }
  .pie-legend > div { display: flex; align-items: center; gap: 8px; padding: 3px 6px; border-radius: 4px; }
  .pie-legend > .pie-item { cursor: pointer; }
  .pie-legend > .pie-item.on { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .pie-legend .dot { flex: none; width: 10px; height: 10px; border-radius: 2px; }
  .pie-legend .pie-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .pie-legend .pie-pct { color: var(--secondary-text-color); white-space: nowrap; }
  .pie-legend .pie-total { border-top: 1px solid var(--divider-color); border-radius: 0; margin-top: 4px; font-weight: 600; }
  .pie-wrap .chart-tip { box-sizing: border-box; max-width: min(100%, 340px); white-space: normal; z-index: 2; }
  .pie-tip-row { display: flex; justify-content: space-between; gap: 14px; }
  .pie-tip-row span:first-child { min-width: 0; overflow-wrap: anywhere; }
  .pie-tip-row span:last-child { white-space: nowrap; font-weight: 600; }
  .chart-note { font-size: 11px; color: var(--secondary-text-color); margin-top: 4px; }
`;

class MyBankSimpleCard extends MyBankCard {
  setConfig(config) {
    this._config = config || {};
    this._loadedAt = 0;
    this._txAccountId = undefined; // carte de saisie : repartir du compte par défaut configuré
    this._render();
  }

  // Pas d'historique de navigation : seulement le changement de profil affiché (voir _syncProfiles).
  connectedCallback() {
    if (!this._onProfile) this._onProfile = () => this._renderActive();
    PROFILE_CHANGES.addEventListener("changed", this._onProfile);
    if (!this._onProfilesStale) this._onProfilesStale = () => refreshProfilesOnReturn(this);
    PROFILES_STALE.addEventListener("stale", this._onProfilesStale);
    if (!this._onLookupsStale) this._onLookupsStale = () => (this._lookupsStale = true);
    CHANGES.addEventListener("changed", this._onLookupsStale);
    this._watchPeriods(true);
    refreshProfilesOnReturn(this);
  }

  disconnectedCallback() {
    this._watchPeriods(false);
    if (this._onProfile) PROFILE_CHANGES.removeEventListener("changed", this._onProfile);
    if (this._onProfilesStale) PROFILES_STALE.removeEventListener("stale", this._onProfilesStale);
    if (this._onLookupsStale) CHANGES.removeEventListener("changed", this._onLookupsStale);
  }

  set hass(hass) {
    this._hass = hass;
    setLanguage(hass);
    if (this._needsInitialRender) {
      this._needsInitialRender = false;
      this._renderActive();
    }
  }

  getCardSize() {
    return 3;
  }

  // Profil d'une carte simple (pas de sélecteur) : celui réglé dans la carte (cartes graphiques), sinon celui du ou
  // des comptes choisis, sinon celui affiché par la carte principale. Un budget choisi se retrouve parmi tous les
  // budgets : aucun filtre. Des comptes de plusieurs profils (carte réglée avant les profils) : _profileMix.
  async _syncProfiles() {
    const previous = this._profileScope;
    const c = this._config;
    const profiles = await myBankProfiles(this._hass);
    this._profilesSig = profilesSignature(profiles);
    this._profileMix = false;
    let scope = activeProfileId(profiles);
    const pinned = c.account_id ? [Number(c.account_id)] : Array.isArray(c.account_ids) ? c.account_ids.map(Number) : [];
    if (scope != null && c.budget_id) {
      scope = null;
    } else if (scope != null && profiles.some((p) => p.id === Number(c.profile_id))) {
      scope = Number(c.profile_id);
    } else if (scope != null && pinned.length) {
      this._profileScope = null; // tous les comptes, pour trouver le profil de celui choisi
      const own = new Set((await this._items("list_accounts")).filter((a) => pinned.includes(a.id)).map((a) => a.profile_id));
      if (own.size) scope = [...own][0];
      this._profileMix = own.size > 1;
    }
    this._profileScope = scope;
    if (scope !== previous && previous !== undefined) {
      this._lookups = null;
      this._txAccountId = undefined;
    }
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const title = this._config.title ? `<h1 class="card-title">${esc(this._config.title)}</h1>` : "";
    this.shadowRoot.innerHTML = `<style>${STYLE}${SIMPLE_STYLE}</style><ha-card>${title}<div class="body"><div class="loading">${t("Chargement…")}</div></div></ha-card>`;
    this._bodyEl = this.shadowRoot.querySelector(".body");
    this._needsInitialRender = !this._hass;
    this._renderActive();
  }

  async _renderActive() {
    if (!this._hass) return;
    this._loadedAt = Date.now();
    if ((await myBankAccess(this._hass)) === "none") {
      this._bodyEl.innerHTML = `<div class="empty">${t("Votre compte Home Assistant n'a pas accès à My Bank.")}</div>`;
      return;
    }
    try {
      await this._syncProfiles();
      this._periodRules = await myBankPeriods(this._hass);
      if (this._profileMix) {
        this._bodyEl.innerHTML = `<div class="empty">${t("Les comptes choisis appartiennent à plusieurs profils : modifier la carte pour choisir un seul profil.")}</div>`;
        return;
      }
      await this._renderCard();
    } catch (err) {
      this._bodyEl.innerHTML = `<div class="error">${esc(errMsg(err))}</div>`;
    }
  }
}

// Saisie rapide d'opérations : compte par défaut et champs affichés réglables. Après l'enregistrement, un message
// confirme l'opération et un formulaire vierge (date du jour) est prêt pour la suivante.
class MyBankEntryCard extends MyBankSimpleCard {
  constructor() {
    super();
    this._noPeriods = true; // rien n'y dépend des mois : ne pas vider la saisie quand un début de mois change
  }

  static getStubConfig() {
    return {};
  }

  static getConfigElement() {
    return document.createElement("my-bank-entry-card-editor");
  }

  getCardSize() {
    return 5;
  }

  async _renderCard() {
    await this._ensureLookups();
    const accounts = this._lookups.accounts.filter((a) => !a.closed);
    if (!accounts.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte.")}</div>`;
      return;
    }
    if (!accounts.some((a) => a.id === this._txAccountId)) {
      this._txAccountId = this._pickAccountId(accounts, Number(this._config.account_id));
    }
    const shown = Array.isArray(this._config.fields) ? new Set(this._config.fields) : null;
    const hidden = new Set(ENTRY_FIELDS.map((f) => f.key).filter((k) => shown && !shown.has(k)));
    this._bodyEl.innerHTML = `<div class="entry-card"><div class="entry-msg" hidden></div><div class="form-container"></div></div>`;
    const msg = this._bodyEl.querySelector(".entry-msg");
    const container = this._bodyEl.querySelector(".form-container");
    const show = (autofocus) => this._showTransactionForm(container, null, () => show(true), {
      chooseAccount: true,
      hidden,
      showHidden: this._showHidden, // choix gardé d'une opération à l'autre
      onToggleHidden: (on) => (this._showHidden = on),
      cancelLabel: t("Effacer"),
      autofocus, // pas au chargement du tableau de bord (clavier du téléphone)
      onSaved: async ({ service, payload, accountId }) => {
        msg.textContent = this._savedMessage(service, payload, accountId);
        msg.hidden = false;
        clearTimeout(this._msgTimer);
        this._msgTimer = setTimeout(() => (msg.hidden = true), 8000);
        this._txAccountId = accountId; // le compte choisi reste proposé pour la suivante
        this._lookups = null; // un tiers a pu être créé
        await this._ensureLookups();
        show(true);
      },
    });
    show(false);
  }

  _savedMessage(service, payload, accountId) {
    const L = this._lookups;
    const name = (id) => (L.account.get(id) || {}).name || "";
    if (service === "create_transfer") {
      const amount = fmtMoney(Math.abs(Number(payload.amount)), this._currency(payload.from_account_id));
      return `✓ ${t("Virement de {amount} enregistré : {from} → {to}.", { amount, from: name(payload.from_account_id), to: name(payload.to_account_id) })}`;
    }
    const amount = fmtMoney(Math.abs(Number(payload.amount)), this._currency(accountId));
    const vars = { amount, who: payload.payee_name ? ` — ${payload.payee_name}` : "", account: name(accountId), date: frDate(payload.date) };
    return `✓ ${Number(payload.amount) < 0
      ? t("Dépense de {amount} enregistrée{who} ({account}, {date}).", vars)
      : t("Recette de {amount} enregistrée{who} ({account}, {date}).", vars)}`;
  }
}

// Les trois soldes d'un compte, lus par le service list_accounts (aucun capteur nécessaire).
class MyBankBalanceCard extends MyBankSimpleCard {
  static getStubConfig() {
    return {};
  }

  static getConfigElement() {
    return document.createElement("my-bank-balance-card-editor");
  }

  // Soldes lus par le service (droits de l'utilisateur appliqués), pas sur un capteur : les capteurs ne sont
  // publiés qu'à la demande. Relus après une saisie dans une autre carte My Bank de la page, sinon toutes les 5 minutes.
  connectedCallback() {
    super.connectedCallback();
    if (!this._onChange) this._onChange = () => this._renderActive();
    CHANGES.addEventListener("changed", this._onChange);
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._onChange) CHANGES.removeEventListener("changed", this._onChange);
  }

  set hass(hass) {
    super.hass = hass;
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    const accounts = await this._items("list_accounts");
    // Compte choisi ; sinon le compte par défaut de l'intégration, sinon le premier.
    const a = this._config.account_id
      ? accounts.find((x) => x.id === Number(this._config.account_id))
      : accounts.find((x) => x.is_default) || accounts[0];
    if (!a) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Compte introuvable.")}</div>`;
      return;
    }
    const layout = balanceLayout(this._config, CARD_BALANCES);
    const [adj, due] = await Promise.all([this._balanceAdjustments(a.id, new Set(layout.map((x) => x.def.key))), myBankDue(this._hass)]);
    const values = balanceValues(a, adj);
    const currency = a.currency || this._currency();
    const rows = layout.map(({ def, emphasis }) => {
      const v = values[def.key];
      // budget inclus sans budget en cours sur le compte : tiret plutôt qu'un montant trompeur
      const amount = v == null ? "—" : fmtMoney(v, currency);
      const neg = v != null && Number(v) < 0 ? "neg" : "";
      const title = def.key === "with_budget" ? ` title="${esc(v == null ? t("Aucun budget en cours sur ce compte.") : t(WITH_BUDGET_HELP))}"` : "";
      return emphasis
        ? `<div class="bal-emph"${title}><div class="bal-emph-label">${esc(def.label)}</div><div class="bal-main ${neg}">${amount}</div></div>`
        : `<div class="balance-line ${neg}"${title}><span>${esc(def.label)}</span><strong>${amount}</strong></div>`;
    });
    this._bodyEl.innerHTML = `<div class="bal-name">${esc(a.name || "")}</div>${rows.join("")}${dueSummaryHtml(due, a.id, currency)}`;
  }
}

// Suivi d'un budget : barres de réalisation et réalisé / prévu par type et par rubrique, jusqu'au niveau choisi.
class MyBankBudgetCard extends MyBankSimpleCard {
  static getStubConfig() {
    return { levels: 2, period: "month" };
  }

  static getConfigElement() {
    return document.createElement("my-bank-budget-card-editor");
  }

  setConfig(config) {
    this._budgetCollapsed = null; // repli recalculé d'après la nouvelle configuration
    super.setConfig(config);
  }

  getCardSize() {
    return 6;
  }

  set hass(hass) {
    super.hass = hass;
    // les opérations saisies ailleurs font bouger le réalisé : relecture au plus toutes les 5 minutes
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    await this._ensureLookups();
    const period = BUDGET_PERIODS[this._config.period] ? this._config.period : "month";
    const monthOf = (b) => addMonths(this._currentMonth(b.account_id), period === "previous" ? -1 : 0);
    const budgets = await this._items("list_budgets");
    const wanted = Number(this._config.budget_id);
    const budget = budgets.find((b) => b.id === wanted)
      || (this._config.budget_id ? null : budgets.find((b) => !b.archived && budgetCovers(b, monthOf(b))));
    if (!budget) {
      this._bodyEl.innerHTML = `<div class="empty">${this._config.budget_id ? t("Budget introuvable.") : period === "previous" ? t("Aucun budget ne couvre le mois précédent.") : t("Aucun budget ne couvre le mois en cours.")}</div>`;
      return;
    }
    const month = monthOf(budget);
    const currency = this._currency(budget.account_id);
    const r = await this._call("get_budget_report", { budget_id: budget.id }, true);
    const current = r.months.indexOf(month);
    let idx;
    if (period === "all") idx = r.months.map((_, i) => i);
    else if (current < 0) idx = period === "cumul" && month > r.months[r.months.length - 1] ? r.months.map((_, i) => i) : [];
    else idx = period === "cumul" ? r.months.slice(0, current + 1).map((_, i) => i) : [current];
    const pick = (arr) => idx.reduce((acc, i) => acc + Number(arr[i]), 0).toFixed(2);
    const levels = Math.max(1, Number(this._config.levels) || 2);
    const row = (attrs, label, kind, planned, actual) => `<tr ${attrs}>
        <td>${label}</td>
        <td class="bar">${this._progressHtml(kind, planned, actual)}</td>
        <td class="num">${this._amountsHtml(kind, planned, actual, currency)}</td>
      </tr>`;
    let toggles = 0;
    const groups = this._byKind(r.rows)
      .map(({ kind, rows }) => {
        const visible = rows.filter((x) => x.depth < levels && (Number(pick(x.planned)) || (this._config.show_unbudgeted && Number(pick(x.actual)))));
        if (!visible.length) return "";
        const parents = new Set(visible.map((x) => x.parent_id)); // chevron seulement si une sous-rubrique est affichée
        const tot = r.totals[kind];
        return row('class="kind-row"', esc(KIND_TITLES[kind]), kind, pick(tot.planned), pick(tot.actual))
          + visible.map((x) => {
            const toggle = parents.has(x.category_id);
            if (toggle) toggles++;
            return row(`data-cat="${x.category_id}" data-parent="${x.parent_id ?? ""}" class="${toggle ? "tree-branch" : ""}"`,
              this._treeLabel(x.name, x.depth, toggle), kind, pick(x.planned), pick(x.actual));
          }).join("");
      })
      .join("");
    const when = period === "month" || period === "previous" ? periodLabel(this._rule(budget.account_id), month, "long") : BUDGET_PERIODS[period].toLowerCase();
    const heading = this._config.title ? "" : `<div class="bal-name">${t("Budget « {name} »", { name: esc(budget.name) })} — ${esc(when)}</div>`;
    const tools = toggles ? `<div class="bc-tools"><button type="button" class="secondary b-unfold" title="${esc(t("Tout déplier"))}">+</button><button type="button" class="secondary b-fold" title="${esc(t("Tout replier"))}">−</button></div>` : "";
    if (!groups) {
      this._bodyEl.innerHTML = `${heading}<div class="empty">${idx.length ? t("Rien de prévu sur la période.") : period === "previous" ? t("Le mois précédent est hors du budget.") : t("Le mois en cours est hors du budget.")}</div>`;
      return;
    }
    this._bodyEl.innerHTML = `<div class="bc-head">${heading}${tools}</div><div class="bc-wrap"><div class="table-wrap"><table class="dash-budget budget-card"><tbody>${groups}</tbody></table></div></div>`;
    // collapse_level = N : à l'affichage, seules les rubriques des N premiers niveaux sont visibles (rubriques de
    // niveau N et plus repliées). Le choix fait ensuite à la main tient jusqu'au rechargement de la page.
    const foldAt = Number(this._config.collapse_level);
    if (foldAt >= 1 && !this._budgetCollapsed) {
      this._budgetCollapsed = new Set(r.rows.filter((x) => x.has_children && x.depth >= foldAt - 1).map((x) => x.category_id));
    }
    if (toggles) this._wireCollapse(this._bodyEl);
  }

  // Réalisé / prévu colorés : réalisé en vert s'il respecte le prévu, en rouge sinon ; prévu en vert aussi
  // quand le réalisé l'égale exactement, sinon couleur du texte. Respecter = ne pas dépasser pour une dépense,
  // l'atteindre pour une recette ou une épargne (même sens que les barres).
  _amountsHtml(kind, planned, actual, currency) {
    const p = Math.round(Number(planned) * 100);
    const a = Math.round(Number(actual) * 100);
    const ok = a === p || (kind === "expense" ? a < p : a > p);
    return `<span class="${ok ? "amt-good" : "amt-bad"}">${fmtAmount(actual)}</span> / <span class="${a === p ? "amt-good" : ""}">${fmtMoney(planned, currency)}</span>`;
  }

  // État replié propre à cette carte (pas partagé avec le suivi de la carte principale), mémorisé dans le navigateur.
  _collapsedCats() {
    if (!this._budgetCollapsed) {
      let ids = [];
      try { ids = JSON.parse(window.localStorage.getItem(BUDGET_CARD_COLLAPSE_KEY) || "[]"); } catch (e) { /* stockage indisponible */ }
      this._budgetCollapsed = new Set(ids);
    }
    return this._budgetCollapsed;
  }

  _toggleCollapsed(id) {
    const set = this._collapsedCats();
    if (set.has(id)) set.delete(id);
    else set.add(id);
    if (Number(this._config.collapse_level) >= 1) return; // état initial donné par la carte : rien à mémoriser
    try { window.localStorage.setItem(BUDGET_CARD_COLLAPSE_KEY, JSON.stringify([...set])); } catch (e) { /* idem */ }
  }
}

// Évolution du solde d'un ou plusieurs comptes (ligne), sur une période réglable. Une carte = un graphique :
// pour comparer des comptes d'échelles très différentes (courant vs épargne), composer plusieurs cartes plutôt
// que de les forcer sur un même axe ici.
class MyBankBalanceHistoryCard extends MyBankSimpleCard {
  static getStubConfig() {
    return { period: "12months" };
  }

  static getConfigElement() {
    return document.createElement("my-bank-balance-history-card-editor");
  }

  getCardSize() {
    return 4;
  }

  set hass(hass) {
    super.hass = hass;
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    await this._ensureLookups();
    const accounts = this._lookups.accounts.filter((a) => !a.closed);
    if (!accounts.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte.")}</div>`;
      return;
    }
    const ids = selectedAccountIds(this._config, accounts);
    const chosen = accounts.filter((a) => ids.includes(a.id));
    if (!chosen.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte sélectionné.")}</div>`;
      return;
    }
    if (new Set(chosen.map((a) => a.currency)).size > 1) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.")}</div>`;
      return;
    }
    const currency = chosen[0].currency;
    const period = TREND_PERIODS[this._config.period] ? this._config.period : "12months";
    const { start } = this._rangeBounds(period, ids[0]);
    const today = isoDate(new Date());
    const series = await Promise.all(chosen.map(async (a) => {
      const items = await this._items("list_account_transactions", { account_id: a.id, start, order: "asc" });
      const points = items.map((tx) => ({ date: tx.date, value: Number(tx.balance_after) }));
      if (points.length) {
        if (points[0].date > start) points.unshift({ date: start, value: Number(items[0].balance_after) - Number(items[0].amount) });
        if (points[points.length - 1].date < today) points.push({ date: today, value: points[points.length - 1].value });
      } else {
        points.push({ date: start, value: Number(a.balances.total) }, { date: today, value: Number(a.balances.total) });
      }
      return { name: a.name, points };
    }));
    const heading = this._config.title ? "" : `<div class="bal-name">${t("Évolution du solde")} — ${esc(TREND_PERIODS[period])}</div>`;
    this._bodyEl.innerHTML = `${heading}<div class="chart-wrap"></div>`;
    this._paintLineChart(this._bodyEl.querySelector(".chart-wrap"), series, start, today, currency);
  }

  _paintLineChart(host, series, start, end, currency) {
    const colors = seriesColors(this._hass);
    // Opérations déjà saisies datées dans le futur : l'axe va jusqu'à la dernière, sinon la ligne sortirait du cadre.
    end = series.reduce((m, s) => (s.points[s.points.length - 1].date > m ? s.points[s.points.length - 1].date : m), end);
    const W = 560, H = 200, pad = { l: 50, r: 10, t: 10, b: 20 };
    const t0 = new Date(start).getTime(), t1 = Math.max(new Date(end).getTime(), t0 + 1);
    const all = series.flatMap((s) => s.points.map((p) => p.value));
    const yMin = Math.min(...all), yMax = Math.max(...all);
    const padY = (yMax - yMin) * 0.08 || Math.max(1, Math.abs(yMax) * 0.05);
    // Graduations « rondes » (1, 2 ou 5 × 10^n) qui couvrent la plage ; elles fixent l'échelle verticale.
    const ticks = niceTicks(yMin - padY, yMax + padY, 4);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const x = (d) => pad.l + ((new Date(d).getTime() - t0) / (t1 - t0)) * (W - pad.l - pad.r);
    const y = (v) => H - pad.b - ((v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
    const compact = compactMoneyFormatter(currency);
    ticks.forEach((v) => {
      const gy = y(v);
      // Ligne du zéro plus marquée que les autres : un solde négatif se lit d'un coup d'œil.
      svg.appendChild(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: gy, y2: gy, class: v === 0 ? "chart-zero" : "chart-grid" }));
      const lbl = svgEl("text", { x: pad.l - 6, y: gy + 3, class: "chart-tick", "text-anchor": "end" });
      lbl.textContent = compact.format(v);
      svg.appendChild(lbl);
    });
    const mid = isoDate(new Date((t0 + t1) / 2));
    [[start, "start"], [mid, "middle"], [end, "end"]].forEach(([d, anchor]) => {
      const lbl = svgEl("text", { x: x(d), y: H - 6, class: "chart-tick", "text-anchor": anchor });
      lbl.textContent = axisDate(d, true);
      svg.appendChild(lbl);
    });
    series.forEach((s, i) => {
      const color = colors[i % colors.length];
      const d = s.points.map((p, j) => (j === 0 ? "M" : "L") + x(p.date) + "," + y(p.value)).join(" ");
      svg.appendChild(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round" }));
      s.points.forEach((p) => svg.appendChild(svgEl("circle", { cx: x(p.date), cy: y(p.value), r: 2.5, fill: color })));
    });
    // Survol (souris) ou toucher : repère vertical, un point sur chaque courbe et une infobulle avec le solde
    // de chaque compte en fin de journée à la date pointée (dernière opération du jour comprise).
    const cross = svgEl("line", { x1: 0, x2: 0, y1: pad.t, y2: H - pad.b, class: "chart-cross", visibility: "hidden" });
    svg.appendChild(cross);
    const markers = series.map((s, i) => {
      const m = svgEl("circle", { r: 4.5, fill: colors[i % colors.length], stroke: "var(--card-background-color, #fff)", "stroke-width": 2, visibility: "hidden", class: "chart-marker" });
      svg.appendChild(m);
      return m;
    });
    const hit = svgEl("rect", { x: pad.l, y: 0, width: W - pad.l - pad.r, height: H, fill: "transparent", class: "chart-hit" });
    svg.appendChild(hit);
    host.innerHTML = "";
    host.appendChild(svg);
    const tip = document.createElement("div");
    tip.className = "chart-tip";
    tip.hidden = true;
    host.appendChild(tip);
    const valueAt = (s, day) => {
      let v = s.points[0].value;
      for (const p of s.points) {
        if (p.date > day) break;
        v = p.value;
      }
      return v;
    };
    const show = (day) => {
      const cx = x(day);
      cross.setAttribute("x1", cx);
      cross.setAttribute("x2", cx);
      cross.setAttribute("visibility", "visible");
      const rows = series.map((s, i) => {
        const v = valueAt(s, day);
        markers[i].setAttribute("cx", cx);
        markers[i].setAttribute("cy", y(v));
        markers[i].setAttribute("visibility", "visible");
        return `<div><span class="dot" style="background:${colors[i % colors.length]}"></span>${esc(s.name)} : <strong class="${v < 0 ? "neg" : ""}">${fmtMoney(v, currency)}</strong></div>`;
      }).join("");
      tip.innerHTML = `<div class="tt-title">${esc(frDate(day))}</div>${rows}`;
      const left = (cx / W) * 100;
      tip.style.left = left > 55 ? "" : `calc(${left}% + 10px)`;
      tip.style.right = left > 55 ? `calc(${100 - left}% + 10px)` : "";
      tip.hidden = false;
    };
    const hide = () => {
      tip.hidden = true;
      cross.setAttribute("visibility", "hidden");
      markers.forEach((m) => m.setAttribute("visibility", "hidden"));
    };
    const pointTo = (ev) => {
      const box = svg.getBoundingClientRect();
      if (!box.width) return;
      const sx = ((ev.clientX - box.left) / box.width) * W;
      const f = Math.min(1, Math.max(0, (sx - pad.l) / (W - pad.l - pad.r)));
      show(isoDate(new Date(t0 + f * (t1 - t0) + 12 * 3600 * 1000))); // midi : jamais de recul d'un jour au changement d'heure
    };
    hit.addEventListener("pointermove", pointTo);
    hit.addEventListener("pointerdown", pointTo);
    svg.addEventListener("pointerleave", hide);
    // Légende : nom du compte et solde de fin (dernière opération saisie, futures comprises) entre parenthèses.
    const legend = document.createElement("div");
    legend.className = "chart-legend";
    legend.innerHTML = series.map((s, i) => {
      const last = s.points[s.points.length - 1].value;
      return `<span><span class="dot" style="background:${colors[i % colors.length]}"></span>${esc(s.name)} <span class="chart-end-value ${last < 0 ? "neg" : ""}">(${fmtMoney(last, currency)})</span></span>`;
    }).join("");
    host.appendChild(legend);
  }
}

// À venir (barres), par semaine ou par mois selon l'horizon choisi : opérations déjà saisies datées après
// aujourd'hui (teinte pleine), et échéances des planifications pas encore saisies (même teinte, plus claire). Recettes au-dessus de
// l'axe, dépenses en dessous : chaque segment a la longueur de son montant, et l'étiquette donne le solde de
// la période. Un virement entre deux comptes tous deux sélectionnés n'est compté qu'une fois (côté débit).
class MyBankUpcomingChargeCard extends MyBankSimpleCard {
  static getStubConfig() {
    return { horizon: "8weeks" };
  }

  static getConfigElement() {
    return document.createElement("my-bank-upcoming-charge-card-editor");
  }

  getCardSize() {
    return 4;
  }

  set hass(hass) {
    super.hass = hass;
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    await this._ensureLookups();
    const accounts = this._lookups.accounts.filter((a) => !a.closed);
    if (!accounts.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte.")}</div>`;
      return;
    }
    const ids = selectedAccountIds(this._config, accounts);
    if (!ids.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte sélectionné.")}</div>`;
      return;
    }
    const chosen = accounts.filter((a) => ids.includes(a.id));
    if (new Set(chosen.map((a) => a.currency)).size > 1) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.")}</div>`;
      return;
    }
    const currency = chosen[0].currency;
    const horizon = HORIZON_DAYS[this._config.horizon] ? this._config.horizon : "8weeks";
    const days = HORIZON_DAYS[horizon];
    const all = ids.length === accounts.length;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
    const last = new Date(today); last.setDate(last.getDate() + days);
    const [lists, txLists] = await Promise.all([
      Promise.all((all ? [null] : ids).map((id) => this._items("list_upcoming_occurrences", id ? { days, account_id: id } : { days }))),
      Promise.all((all ? [null] : ids).map((id) => this._futureTransactions(id, isoDate(tomorrow), isoDate(last)))),
    ]);
    const entries = [];
    const seen = new Set();
    for (const list of lists) for (const o of list) {
      const key = `${o.schedule_id}:${o.rank}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // Montant vu du compte source : un virement reçu par un compte sélectionné depuis un compte qui ne l'est pas
      // est une rentrée.
      const amount = ids.includes(o.account_id) ? Number(o.amount) : -Number(o.amount);
      entries.push({ type: "occ", date: o.date, amount });
    }
    for (const list of txLists) for (const tx of list) {
      if (tx.transfer_account_id != null && ids.includes(tx.transfer_account_id) && Number(tx.amount) > 0) continue; // l'autre jambe est comptée
      entries.push({ type: "ops", date: tx.date, amount: Number(tx.amount) });
    }
    const buckets = this._buildBuckets(HORIZON_BUCKET[horizon], days, entries, this._rule(ids[0]));
    const heading = this._config.title ? "" : `<div class="bal-name">${t("Opérations et échéances à venir")} — ${esc(UPCOMING_HORIZONS[horizon])}</div>`;
    this._bodyEl.innerHTML = `${heading}<div class="chart-wrap"></div>`;
    this._paintBarChart(this._bodyEl.querySelector(".chart-wrap"), buckets, currency);
  }

  // Opérations datées entre start et end (comprises) d'un compte, ou de tous (accountId null), page par page.
  async _futureTransactions(accountId, start, end) {
    const out = [];
    for (let offset = 0; ;) {
      const query = { start, end, order: "asc", limit: 1000, offset };
      if (accountId) query.account_id = accountId;
      const res = await this._call("search_transactions", query, true);
      const items = (res && res.items) || [];
      out.push(...items);
      offset += items.length;
      if (items.length < 1000 || offset >= ((res && res.total) || 0)) return out;
    }
  }

  _buildBuckets(unit, days, entries, rule = CALENDAR_RULE) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const buckets = [];
    const empty = () => ({ ops: { pos: 0, neg: 0 }, occ: { pos: 0, neg: 0 } });
    if (unit === "week") {
      for (let i = 0; i < Math.ceil(days / 7); i++) {
        const from = new Date(today); from.setDate(from.getDate() + i * 7);
        const to = new Date(today); to.setDate(to.getDate() + i * 7 + 6);
        buckets.push({ label: axisDate(isoDate(from)), from: isoDate(from), to: isoDate(to), ...empty() });
      }
    } else {
      for (let i = 0; i < Math.ceil(days / 30.4); i++) {
        const ym = addMonths(periodMonth(rule, isoDate(today)), i);
        buckets.push({ label: monthLabel(ym, "short"), title: periodLabel(rule, ym, "long"), from: periodStart(rule, ym), to: periodEnd(rule, ym), ...empty() });
      }
    }
    // Échéances en retard (avant aujourd'hui) : hors des barres, comme avant.
    entries.forEach((e) => {
      const b = buckets.find((x) => e.date >= x.from && e.date <= x.to);
      if (!b) return;
      if (e.amount >= 0) b[e.type].pos += e.amount;
      else b[e.type].neg -= e.amount;
    });
    buckets.forEach((b) => (b.total = b.ops.pos + b.occ.pos - b.ops.neg - b.occ.neg));
    return buckets;
  }

  _paintBarChart(host, buckets, currency) {
    // Recette en vert, dépense en rouge ; une échéance pas encore saisie prend la même couleur, en plus clair.
    const FILL = { pos: "var(--success-color, #43a047)", neg: "var(--error-color, #db4437)" };
    const OPACITY = { ops: 1, occ: 0.4 };
    const swatch = (type) => ["pos", "neg"].map((sign) => `<span class="dot" style="background:${FILL[sign]};opacity:${OPACITY[type]}"></span>`).join("");
    const W = 560, H = 210, pad = { l: 8, r: 8, t: 22, b: 24 };
    const avail = H - pad.t - pad.b;
    const maxPos = Math.max(0, ...buckets.map((b) => b.ops.pos + b.occ.pos));
    const maxNeg = Math.max(0, ...buckets.map((b) => b.ops.neg + b.occ.neg));
    // Axe du zéro placé selon la part de recettes et de dépenses ; chaque sens garde une marge de 15 %
    // pour l'étiquette du solde.
    const span = (maxPos + maxNeg) * 1.15 || 1;
    const scale = avail / span;
    const zeroY = maxPos + maxNeg ? pad.t + avail * ((maxPos * (maxNeg ? 1.075 : 1.15)) / span) : H - pad.b;
    const slot = (W - pad.l - pad.r) / buckets.length;
    const bw = slot * 0.6;
    const x = (i) => pad.l + (i + 0.5) * slot;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
    svg.appendChild(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: zeroY, y2: zeroY, class: "chart-grid" }));
    const cross = svgEl("rect", { x: 0, y: pad.t - 18, width: slot, height: H - pad.t + 18, class: "chart-hover", visibility: "hidden" });
    svg.appendChild(cross);
    // Segments empilés depuis l'axe : opérations saisies contre l'axe, échéances au-delà, 2 px d'écart entre eux.
    const stack = (i, dir, parts) => {
      const sign = dir > 0 ? "pos" : "neg";
      let offset = 0;
      parts.forEach(([type, amount]) => {
        const h = amount * scale;
        if (h <= 0) return;
        const gap = offset ? 2 : 0;
        const len = Math.max(1, h - gap);
        const y = dir > 0 ? zeroY - offset - h : zeroY + offset + gap;
        svg.appendChild(svgEl("rect", { x: x(i) - bw / 2, y, width: bw, height: len, rx: 2, fill: FILL[sign], "fill-opacity": OPACITY[type] }));
        offset += h;
      });
      return offset;
    };
    buckets.forEach((b, i) => {
      const up = stack(i, 1, [["ops", b.ops.pos], ["occ", b.occ.pos]]);
      const down = stack(i, -1, [["ops", b.ops.neg], ["occ", b.occ.neg]]);
      const lbl = svgEl("text", { x: x(i), y: H - 8, class: "chart-tick", "text-anchor": "middle" });
      lbl.textContent = b.label;
      svg.appendChild(lbl);
      if (up || down) {
        // Solde de la période, toujours visible (tableau de bord tactile) : au-dessus des recettes s'il est positif,
        // sous les dépenses s'il est négatif.
        const amt = svgEl("text", {
          x: x(i),
          y: b.total >= 0 ? Math.max(zeroY - up - 4, pad.t - 6) : Math.min(zeroY + down + 12, H - pad.b + 6),
          class: "chart-label",
          "text-anchor": "middle",
        });
        amt.textContent = `${b.total > 0 ? "+" : ""}${fmtMoney(b.total, currency)}`;
        svg.appendChild(amt);
      }
    });
    host.innerHTML = "";
    host.appendChild(svg);
    const tip = document.createElement("div");
    tip.className = "chart-tip";
    tip.hidden = true;
    host.appendChild(tip);
    const money = (v) => fmtMoney(v, currency);
    const part = (p) => [p.pos ? `+${money(p.pos)}` : "", p.neg ? `−${money(p.neg)}` : ""].filter(Boolean).join(" · ") || "—";
    const show = (i) => {
      const b = buckets[i];
      cross.setAttribute("x", pad.l + i * slot);
      cross.setAttribute("visibility", "visible");
      const title = b.title || `${frDate(b.from)} – ${frDate(b.to)}`;
      tip.innerHTML = `<div class="tt-title">${esc(title)}</div>
        <div>${swatch("ops")}${t("Opérations saisies")} : ${part(b.ops)}</div>
        <div>${swatch("occ")}${t("Échéances pas encore saisies")} : ${part(b.occ)}</div>
        <div>${t("Solde de la période")} : <strong>${b.total > 0 ? "+" : ""}${money(b.total)}</strong></div>`;
      const left = (x(i) / W) * 100;
      tip.style.left = left > 50 ? "" : `calc(${left}% + ${bw / 2 / W * 100}% + 6px)`;
      tip.style.right = left > 50 ? `calc(${100 - left}% + ${bw / 2 / W * 100}% + 6px)` : "";
      tip.hidden = false;
    };
    buckets.forEach((_, i) => {
      const hit = svgEl("rect", { x: pad.l + i * slot, y: 0, width: slot, height: H, fill: "transparent" });
      hit.addEventListener("pointerenter", () => show(i));
      hit.addEventListener("click", () => show(i));
      svg.appendChild(hit);
    });
    svg.addEventListener("pointerleave", () => {
      tip.hidden = true;
      cross.setAttribute("visibility", "hidden");
    });
    const legend = document.createElement("div");
    legend.className = "chart-legend";
    legend.innerHTML = `<span>${swatch("ops")}${t("Opérations saisies")}</span><span>${swatch("occ")}${t("Échéances pas encore saisies")}</span>`;
    host.appendChild(legend);
    const note = document.createElement("div");
    note.className = "chart-note";
    note.textContent = t("Recettes (vert) au-dessus de l'axe, dépenses (rouge) en dessous ; teinte claire = échéance pas encore saisie. Le montant affiché est le solde de la période.");
    host.appendChild(note);
  }
}

// Sections du camembert, de la plus grande à la plus petite : les rubriques sous `percent` % du total rejoignent
// « Autres », toujours en dernier (une seule petite rubrique reste elle-même : il n'y a rien à regrouper).
// Couleur : liée à la rubrique (sa place dans la liste), pas à son rang, pour la retrouver d'un mois à l'autre ; si
// deux rubriques visent la même, la plus petite prend la suivante. Au-delà de huit sections, teintes atténuées.
function pieSlices(categories, sums, percent, colors, dark) {
  const items = categories.map((c, index) => ({ id: c.id, name: c.name, path: c.path || c.name, index, amount: sums.get(c.id) || 0 }))
    .filter((i) => i.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = items.reduce((n, i) => n + i.amount, 0);
  const small = items.filter((i) => (i.amount / total) * 100 < percent);
  const slices = small.length > 1 ? items.filter((i) => !small.includes(i)) : items;
  const names = new Map();
  slices.forEach((i) => names.set(i.name, (names.get(i.name) || 0) + 1));
  const palette = [...colors, ...colors.map((c) => mixColor(c, dark ? "#000000" : "#ffffff", 0.4))];
  const used = new Set();
  slices.forEach((i, rank) => {
    const from = rank < colors.length ? 0 : colors.length;
    let slot = i.index % colors.length;
    for (let n = 0; n < colors.length && used.has(from + slot); n++) slot = (slot + 1) % colors.length;
    used.add(from + slot);
    i.color = palette[from + slot];
    i.label = names.get(i.name) > 1 ? i.path : i.name;
  });
  if (small.length > 1) {
    slices.push({ label: t("Autres"), path: t("Autres"), color: dark ? "#7d7d7d" : "#9a9a9a", amount: small.reduce((n, i) => n + i.amount, 0), items: small });
  }
  slices.forEach((i) => (i.share = i.amount / total));
  return { slices, total };
}

function mixColor(hex, other, part) {
  const channel = (c, i) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(channel(hex, i) * (1 - part) + channel(other, i) * part).toString(16).padStart(2, "0")).join("")}`;
}

function fmtShare(share) {
  return share.toLocaleString(LOCALE, { style: "percent", maximumFractionDigits: share < 0.1 ? 1 : 0 });
}

// Dépenses par rubrique, en barres (proportionnelles, le montant maximum = 100 %) ou en camembert : reprend l'arbre des rubriques
// de dépenses ; une rubrique mère sans opération qui lui soit directement rattachée n'affiche pas de montant
// (seules ses sous-rubriques comptent), mais reste listée si l'une d'elles a un montant.
class MyBankCategorySpendingCard extends MyBankSimpleCard {
  static getStubConfig() {
    return { period: "month" };
  }

  static getConfigElement() {
    return document.createElement("my-bank-category-spending-card-editor");
  }

  getCardSize() {
    return 6;
  }

  set hass(hass) {
    super.hass = hass;
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    await this._ensureLookups();
    const accounts = this._lookups.accounts.filter((a) => !a.closed);
    if (!accounts.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte.")}</div>`;
      return;
    }
    const ids = selectedAccountIds(this._config, accounts);
    if (!ids.length) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Aucun compte sélectionné.")}</div>`;
      return;
    }
    const chosen = accounts.filter((a) => ids.includes(a.id));
    if (new Set(chosen.map((a) => a.currency)).size > 1) {
      this._bodyEl.innerHTML = `<div class="empty">${t("Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.")}</div>`;
      return;
    }
    const currency = chosen[0].currency;
    const period = SPENDING_PERIODS[this._config.period] ? this._config.period : "month";
    const { start, end } = this._rangeBounds(period, ids[0]);
    const single = period === "month" || period === "previous"; // un seul mois : nommé, avec ses dates s'il est hors calendrier
    const when = single ? periodLabel(this._rule(ids[0]), addMonths(this._currentMonth(ids[0]), period === "previous" ? -1 : 0), "long") : SPENDING_PERIODS[period];
    const all = ids.length === accounts.length;
    const sums = await this._categorySums(all ? [null] : ids, start, end);
    const categories = this._lookups.categories.filter((c) => c.kind === "expense");
    const byId = this._lookups.category;
    const hasChildren = new Set(categories.map((c) => c.parent_id).filter((id) => id != null));
    const keep = new Set();
    categories.forEach((c) => {
      if ((sums.get(c.id) || 0) > 0) {
        let cur = c;
        while (cur) { keep.add(cur.id); cur = cur.parent_id != null ? byId.get(cur.parent_id) : null; }
      }
    });
    const heading = this._config.title ? "" : `<div class="bal-name">${t("Dépenses par rubrique")} — ${esc(when)}</div>`;
    if (this._config.display === "pie" && keep.size) {
      this._bodyEl.innerHTML = `${heading}<div class="chart-wrap pie-wrap"></div>`;
      this._drawPie(this._bodyEl.querySelector(".pie-wrap"), categories, sums, currency);
      return;
    }
    const rows = categories.filter((c) => keep.has(c.id));
    const max = Math.max(1, ...rows.map((c) => sums.get(c.id) || 0));
    const lines = rows.map((c) => {
      const amount = sums.get(c.id) || 0;
      const pct = Math.round((amount / max) * 100);
      return `<div class="bl ${hasChildren.has(c.id) ? "branch" : ""}" style="padding-left: ${c.depth * 14}px">
        <div class="bl-head"><span class="bl-name">${esc(c.name)}</span>${amount > 0 ? `<span class="bl-amt">${fmtMoney(amount, currency)}</span>` : ""}</div>
        ${amount > 0 ? `<div class="pbar"><div style="width: ${pct}%"></div></div>` : ""}
      </div>`;
    }).join("");
    this._bodyEl.innerHTML = `${heading}${lines || `<div class="empty">${t("Aucune dépense sur cette période.")}</div>`}`;
  }

  // Camembert : survol, toucher ou focus clavier d'une section (ou de sa ligne de légende) → son montant ; pour
  // « Autres », la liste des rubriques regroupées avec le montant de chacune.
  _drawPie(host, categories, sums, currency) {
    const raw = this._config.other_percent;
    const percent = raw != null && raw !== "" && Number(raw) >= 0 ? Number(raw) : PIE_OTHER_PERCENT;
    const dark = !!(this._hass.themes && this._hass.themes.darkMode);
    const { slices, total } = pieSlices(categories, sums, percent, seriesColors(this._hass), dark);
    const C = 110, RADIUS = 106;
    const at = (f, r) => [C + r * Math.sin(2 * Math.PI * f), C - r * Math.cos(2 * Math.PI * f)];
    const svg = svgEl("svg", { viewBox: `0 0 ${2 * C} ${2 * C}`, role: "group", "aria-label": t("Dépenses par rubrique") });
    const legend = document.createElement("div");
    legend.className = "pie-legend";
    const tip = document.createElement("div");
    tip.className = "chart-tip";
    tip.hidden = true;
    const marks = [];
    const hide = () => {
      tip.hidden = true;
      host.classList.remove("active");
      marks.flat().forEach((el) => el.classList.remove("on"));
    };
    const show = (i, x, y) => {
      const s = slices[i];
      hide();
      host.classList.add("active");
      marks[i].forEach((el) => el.classList.add("on"));
      tip.innerHTML = `<div class="tt-title">${esc(s.path)}</div><div><strong>${fmtMoney(s.amount, currency)}</strong> (${fmtShare(s.share)})</div>${
        (s.items || []).map((o) => `<div class="pie-tip-row"><span>${esc(o.path)}</span><span>${fmtMoney(o.amount, currency)}</span></div>`).join("")}`;
      tip.hidden = false;
      // À côté du pointeur, sans sortir de la carte en largeur ni de la fenêtre en hauteur.
      const box = host.getBoundingClientRect(), size = tip.getBoundingClientRect();
      const left = x + 14 + size.width > box.right ? x - 14 - size.width : x + 14;
      const top = Math.max(8, Math.min(y + 14, window.innerHeight - size.height - 8));
      tip.style.left = `${Math.max(0, Math.min(left - box.left, box.width - size.width))}px`;
      tip.style.top = `${top - box.top}px`;
    };
    let start = 0;
    slices.forEach((s, i) => {
      const end = start + s.share, middle = (start + end) / 2;
      const [x0, y0] = at(start, RADIUS), [x1, y1] = at(end, RADIUS);
      const slice = slices.length === 1
        ? svgEl("circle", { cx: C, cy: C, r: RADIUS })
        : svgEl("path", { d: `M${C},${C}L${x0},${y0}A${RADIUS},${RADIUS} 0 ${s.share > 0.5 ? 1 : 0} 1 ${x1},${y1}Z` });
      start = end;
      slice.setAttribute("class", "pie-slice");
      slice.setAttribute("fill", s.color);
      slice.setAttribute("tabindex", "0");
      slice.setAttribute("role", "img");
      slice.setAttribute("aria-label", [`${s.path} : ${fmtMoney(s.amount, currency)} (${fmtShare(s.share)})`,
        ...(s.items || []).map((o) => `${o.path} : ${fmtMoney(o.amount, currency)}`)].join(", "));
      svg.appendChild(slice);
      const item = document.createElement("div");
      item.className = "pie-item";
      item.innerHTML = `<span class="dot" style="background:${s.color}"></span><span class="pie-name">${esc(s.label)}</span><span class="pie-pct">${fmtShare(s.share)}</span>`;
      legend.appendChild(item);
      marks.push([slice, item]);
      for (const el of [slice, item]) {
        el.addEventListener("pointermove", (ev) => { if (ev.pointerType !== "touch") show(i, ev.clientX, ev.clientY); });
        el.addEventListener("pointerleave", (ev) => { if (ev.pointerType !== "touch") hide(); });
        // Au doigt, l'infobulle reste jusqu'au toucher suivant, où qu'il soit.
        el.addEventListener("click", (ev) => {
          show(i, ev.clientX, ev.clientY);
          window.addEventListener("pointerdown", hide, { once: true, capture: true });
        });
      }
      slice.addEventListener("focus", () => {
        if (!slice.matches(":focus-visible")) return; // clic ou toucher : déjà traité ci-dessus
        const box = svg.getBoundingClientRect(), [x, y] = at(middle, RADIUS * 0.6);
        show(i, box.left + (x / (2 * C)) * box.width, box.top + (y / (2 * C)) * box.height);
      });
      slice.addEventListener("blur", hide);
    });
    const sum = document.createElement("div");
    sum.className = "pie-total";
    sum.innerHTML = `<span class="pie-name">${t("Total")}</span><span>${fmtMoney(total, currency)}</span>`;
    legend.appendChild(sum);
    host.append(svg, legend, tip);
  }

  // Somme des opérations rattachées directement à chaque rubrique (pas celles des sous-rubriques), sur la
  // période et les comptes choisis. Un appel par compte sélectionné (ou un seul, sans filtre, si tous choisis).
  async _categorySums(accountIds, start, end) {
    const sums = new Map();
    for (const accountId of accountIds) {
      let offset = 0;
      for (;;) {
        const query = { start, end, order: "asc", limit: 1000, offset };
        if (accountId) query.account_id = accountId;
        const res = await this._call("search_transactions", query, true);
        const items = (res && res.items) || [];
        for (const tx of items) {
          for (const s of tx.splits) {
            if (s.category_id == null) continue;
            const amount = -Number(s.amount); // dépense = montant négatif ; on affiche un montant positif
            sums.set(s.category_id, (sums.get(s.category_id) || 0) + amount);
          }
        }
        offset += items.length;
        if (items.length < 1000 || offset >= ((res && res.total) || 0)) break;
      }
    }
    return sums;
  }
}

// Respect d'un budget mois par mois (une ligne par type) : réalisé / prévu en %, ligne pointillée sur 100 %.
// Les mois que le budget suivi ne couvre pas sont pris dans un autre budget du même compte (archivé compris :
// budgets annuels successifs), sinon laissés vides. Le mois en cours, encore incomplet, a un point creux.
const TREND_KINDS = ["income", "expense", "savings"]; // ordre fixe : une couleur par type, quels que soient les types affichés
const BUDGET_TREND_PERIODS = translated({ "12months": "12 derniers mois", "6months": "6 derniers mois", year: "Année en cours", last_year: "Année précédente", budget: "Durée du budget (jusqu'au mois en cours)" });

function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  return isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

function monthRange(from, to) {
  const out = [];
  for (let m = from; m <= to && out.length < 120; m = addMonths(m, 1)) out.push(m);
  return out;
}

class MyBankBudgetTrendCard extends MyBankSimpleCard {
  static getStubConfig() {
    return { period: "12months" };
  }

  static getConfigElement() {
    return document.createElement("my-bank-budget-trend-card-editor");
  }

  getCardSize() {
    return 5;
  }

  set hass(hass) {
    super.hass = hass;
    if (this._loadedAt && Date.now() - this._loadedAt > SIMPLE_REFRESH_MS) this._renderActive();
  }

  async _renderCard() {
    await this._ensureLookups();
    const budgets = await this._items("list_budgets");
    const wanted = Number(this._config.budget_id);
    const budget = budgets.find((b) => b.id === wanted)
      || (this._config.budget_id ? null : budgets.find((b) => !b.archived && budgetCovers(b, this._currentMonth(b.account_id))));
    if (!budget) {
      this._bodyEl.innerHTML = `<div class="empty">${this._config.budget_id ? t("Budget introuvable.") : t("Aucun budget ne couvre le mois en cours.")}</div>`;
      return;
    }
    const current = this._currentMonth(budget.account_id);
    this._chartRule = this._rule(budget.account_id);
    const period = BUDGET_TREND_PERIODS[this._config.period] ? this._config.period : "12months";
    const months = this._trendMonths(period, budget, current);
    // Budget suivi d'abord, puis les autres budgets du compte : non archivés, puis du plus récent au plus ancien.
    const others = budgets
      .filter((b) => b.id !== budget.id && b.account_id === budget.account_id)
      .sort((a, b) => Number(a.archived) - Number(b.archived) || b.start_month.localeCompare(a.start_month));
    const owners = months.map((m) => [budget, ...others].find((b) => budgetCovers(b, m)) || null);
    const needed = [...new Set(owners.filter(Boolean))];
    const reports = new Map(await Promise.all(needed.map(async (b) => [b.id, await this._call("get_budget_report", { budget_id: b.id }, true)])));
    const wantedKinds = Array.isArray(this._config.kinds) && this._config.kinds.length ? this._config.kinds : TREND_KINDS;
    const series = TREND_KINDS.filter((k) => wantedKinds.includes(k)).map((kind) => ({
      kind,
      name: KIND_TITLES[kind],
      points: months.map((m, i) => {
        const r = owners[i] && reports.get(owners[i].id);
        const j = r ? r.months.indexOf(m) : -1;
        if (j < 0) return null;
        const planned = Number(r.totals[kind].planned[j]);
        const actual = Number(r.totals[kind].actual[j]);
        return { planned, actual, pct: planned ? (actual / planned) * 100 : null };
      }),
    }));
    const heading = this._config.title ? "" : `<div class="bal-name">${t("Respect du budget « {name} »", { name: esc(budget.name) })} — ${esc(BUDGET_TREND_PERIODS[period])}</div>`;
    if (!series.some((s) => s.points.some((p) => p && p.pct != null))) {
      this._bodyEl.innerHTML = `${heading}<div class="empty">${t("Rien de prévu sur la période.")}</div>`;
      return;
    }
    this._bodyEl.innerHTML = `${heading}<div class="chart-wrap"></div>`;
    this._paintTrendChart(this._bodyEl.querySelector(".chart-wrap"), months, series, current, this._currency(budget.account_id));
  }

  _trendMonths(period, budget, current) {
    const year = Number(current.slice(0, 4));
    if (period === "6months") return monthRange(addMonths(current, -5), current);
    if (period === "year") return monthRange(`${year}-01`, current);
    if (period === "last_year") return monthRange(`${year - 1}-01`, `${year - 1}-12`);
    if (period === "budget") {
      const start = budget.start_month.slice(0, 7), end = budget.end_month.slice(0, 7);
      // budget pas encore commencé : tous ses mois (vides), plutôt qu'aucun
      return monthRange(start, start > current || end < current ? end : current);
    }
    return monthRange(addMonths(current, -11), current);
  }

  _paintTrendChart(host, months, series, current, currency) {
    const colors = seriesColors(this._hass);
    const color = (s) => colors[TREND_KINDS.indexOf(s.kind)];
    const W = 560, H = 250, pad = { l: 38, r: 44, t: 10, b: 22 };
    const n = months.length;
    const values = series.flatMap((s) => s.points.filter((p) => p && p.pct != null).map((p) => p.pct));
    // Échelle symétrique autour de 100 % (la neutralité, donc centrée verticalement), étendue aux
    // valeurs réelles, bornée à [-100 %, 300 %] : un mois à 900 % écraserait tous les autres ; il
    // est dessiné en butée, sa vraie valeur dans l'infobulle.
    const rawSpread = Math.max(50, Math.max(...values, 150) - 100, 100 - Math.min(...values, 0));
    const spread = Math.min(200, rawSpread);
    const step = spread > 125 ? 100 : 50;
    const spreadRounded = Math.ceil(spread / step) * step;
    const hi = 100 + spreadRounded, lo = 100 - spreadRounded;
    const x = (i) => pad.l + (n === 1 ? 0.5 : i / (n - 1)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + ((hi - Math.max(lo, Math.min(hi, v))) / (hi - lo)) * (H - pad.t - pad.b);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
    for (let v = lo; v <= hi; v += step) {
      svg.appendChild(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: v === 100 ? "chart-target" : "chart-grid" }));
      const tick = svgEl("text", { x: pad.l - 6, y: y(v) + 3, class: "chart-tick", "text-anchor": "end" });
      tick.textContent = `${v} %`;
      svg.appendChild(tick);
    }
    const thin = n > 12; // au-delà d'un an, un mois sur deux étiqueté
    months.forEach((m, i) => {
      if (thin && i % 2) return;
      const lbl = svgEl("text", { x: x(i), y: H - 6, class: "chart-tick", "text-anchor": "middle" });
      const [yy, mm] = m.split("-").map(Number);
      lbl.textContent = i === 0 || mm === 1 ? monthLabel(m, "short") : new Date(yy, mm - 1, 1).toLocaleDateString(LOCALE, { month: "short" });
      svg.appendChild(lbl);
    });
    const cross = svgEl("line", { x1: 0, x2: 0, y1: pad.t, y2: H - pad.b, class: "chart-cross", visibility: "hidden" });
    svg.appendChild(cross);
    const ends = [];
    series.forEach((s) => {
      const c = color(s);
      // Ligne coupée sur les mois sans prévu ou sans budget.
      let d = "", open = false;
      s.points.forEach((p, i) => {
        if (!p || p.pct == null) { open = false; return; }
        d += `${open ? "L" : "M"}${x(i)},${y(p.pct)} `;
        open = true;
      });
      svg.appendChild(svgEl("path", { d, fill: "none", stroke: c, "stroke-width": 2, "stroke-linejoin": "round" }));
      s.points.forEach((p, i) => {
        if (!p || p.pct == null) return;
        const inProgress = months[i] === current;
        svg.appendChild(svgEl("circle", {
          cx: x(i), cy: y(p.pct), r: 4,
          fill: inProgress ? "var(--card-background-color, #fff)" : c,
          stroke: inProgress ? c : "var(--card-background-color, #fff)",
          "stroke-width": inProgress ? 2 : 1.5,
        }));
      });
      const last = s.points.reduce((acc, p, i) => (p && p.pct != null ? i : acc), -1);
      if (last >= 0) ends.push({ x: x(last), y: y(s.points[last].pct), text: `${Math.round(s.points[last].pct)} %` });
    });
    // Étiquettes de fin de ligne écartées verticalement quand deux valeurs finales sont proches.
    ends.sort((a, b) => a.y - b.y).reduce((prevY, e) => {
      const ly = Math.max(e.y, prevY);
      const lbl = svgEl("text", { x: e.x + 8, y: ly + 3, class: "chart-label" });
      lbl.textContent = e.text;
      svg.appendChild(lbl);
      return ly + 13;
    }, -Infinity);
    host.innerHTML = "";
    host.appendChild(svg);
    const tip = document.createElement("div");
    tip.className = "chart-tip";
    tip.hidden = true;
    host.appendChild(tip);
    // Survol (ou toucher) d'une colonne de mois : repère vertical et détail des trois types.
    const show = (i) => {
      cross.setAttribute("x1", x(i));
      cross.setAttribute("x2", x(i));
      cross.setAttribute("visibility", "visible");
      const rows = series.map((s) => {
        const p = s.points[i];
        const value = !p ? `<span class="muted">${t("aucun budget")}</span>`
          : p.pct == null ? `<span class="muted">${t("rien de prévu")}</span>`
          : `<strong>${Math.round(p.pct)} %</strong> <span class="muted">${fmtAmount(p.actual)} / ${fmtMoney(p.planned, currency)}</span>`;
        return `<div><span class="dot" style="background:${color(s)}"></span>${esc(s.name)} : ${value}</div>`;
      }).join("");
      tip.innerHTML = `<div class="tt-title">${esc(periodLabel(this._chartRule || CALENDAR_RULE, months[i], "long"))}${months[i] === current ? ` (${t("en cours")})` : ""}</div>${rows}`;
      const left = (x(i) / W) * 100;
      tip.style.left = left > 55 ? "" : `calc(${left}% + 10px)`;
      tip.style.right = left > 55 ? `calc(${100 - left}% + 10px)` : "";
      tip.hidden = false;
    };
    const hide = () => {
      tip.hidden = true;
      cross.setAttribute("visibility", "hidden");
    };
    const colW = n === 1 ? W - pad.l - pad.r : (W - pad.l - pad.r) / (n - 1);
    months.forEach((_, i) => {
      const hit = svgEl("rect", { x: x(i) - colW / 2, y: 0, width: colW, height: H, fill: "transparent" });
      hit.addEventListener("pointerenter", () => show(i));
      hit.addEventListener("click", () => show(i));
      svg.appendChild(hit);
    });
    svg.addEventListener("pointerleave", hide);
    const legend = document.createElement("div");
    legend.className = "chart-legend";
    legend.innerHTML = series.map((s) => `<span><span class="dot" style="background:${color(s)}"></span>${esc(s.name)}</span>`).join("")
      + (months.includes(current) ? `<span><span class="dot hollow"></span>${t("mois en cours")}</span>` : "");
    host.appendChild(legend);
    const note = document.createElement("div");
    note.className = "chart-note";
    note.textContent = t("Dépenses : sous 100 %, le budget est tenu. Recettes et épargne : à 100 % ou plus, l'objectif est atteint.");
    host.appendChild(note);
  }
}

// Comptes partagés seuls (tableau de bord smartphone) : la carte principale réduite au volet « Partages »,
// avec le bouton Retour entre la liste et un compte ; sans le bandeau des planifications.
class MyBankShareCard extends MyBankCard {
  setConfig(config) {
    this._noAlerts = true;
    this._noProfiles = true; // comptes partagés : communs à tous les profils
    super.setConfig({ ...(config || {}), sections: ["shares"] });
  }

  static getStubConfig() {
    return {};
  }

  static getConfigElement() {
    return document.createElement("my-bank-share-card-editor");
  }
}

// Opérations seules : la carte principale réduite au volet « Opérations » (même code, aucune copie : toute
// évolution du volet vaut pour les deux cartes) ; sans onglets ni bandeau des planifications.
class MyBankTransactionsCard extends MyBankCard {
  setConfig(config) {
    this._noAlerts = true;
    super.setConfig({ ...(config || {}), sections: ["transactions"] });
  }

  static getStubConfig() {
    return {};
  }

  static getConfigElement() {
    return document.createElement("my-bank-transactions-card-editor");
  }
}

// Éditeur commun des cartes simples : une liste de champs décrits par la carte.
class MyBankSimpleEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    setLanguage(hass);
    if (first) this._load();
  }

  // plain : noms des comptes tels quels (le profil est choisi à part).
  async _items(service, { plain } = {}) {
    const res = await this._hass.connection.sendMessagePromise({
      type: "call_service", domain: "my_bank", service, service_data: {}, return_response: true,
    });
    let items = (res && res.response && res.response.items) || [];
    if (service === "list_accounts") items = sortAccounts(items);
    if (service !== "list_accounts" || plain) return items;
    // Comptes de tous les profils : « Profil · Compte » dès deux profils (deux comptes peuvent porter le même nom).
    const profiles = await myBankProfiles(this._hass);
    if (profiles.length < 2) return items;
    const names = new Map(profiles.map((p) => [p.id, p.name]));
    return items.map((a) => (names.has(a.profile_id) ? { ...a, name: `${names.get(a.profile_id)} · ${a.name}` } : a));
  }

  async _load() {
    try {
      this._options = await this._loadOptions();
    } catch (err) {
      this._options = {};
    }
    this._render();
  }

  async _loadOptions() {
    return {};
  }

  _fields() {
    return [];
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    if (!this._config) return;
    const c = this._config;
    const opts = this._options || {};
    const html = this._fields().map((f) => {
      if (f.type === "select") {
        const list = f.options || opts[f.key] || [];
        const empty = f.empty ? `<option value="">${esc(f.empty)}</option>` : "";
        return `<label>${esc(f.label)}<select data-key="${f.key}" data-num="${f.number ? 1 : ""}">${empty}${list.map((o) => `<option value="${esc(o.id)}" ${String(c[f.key] ?? "") === String(o.id) ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></label>`;
      }
      if (f.type === "checks") {
        let options = f.options;
        let profileSelect = "";
        const profiles = f.byProfile ? (opts.profiles || []) : [];
        if (profiles.length > 1) {
          const pid = this._checksProfile(c, f);
          profileSelect = `<label>${t("Profil")}<select data-profile-of="${f.key}"><option value="">${esc(t("Celui affiché dans la carte principale"))}</option>${profiles.map((p) => `<option value="${p.id}" ${p.id === pid ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`;
          if (pid == null) return `<div class="group">${profileSelect}<p>${esc(t("Tous les comptes du profil affiché dans la carte principale."))}</p></div>`;
          options = options.filter((o) => o.profileId === pid);
        }
        const on = Array.isArray(c[f.key]) ? new Set(c[f.key].map(String)) : new Set(options.map((o) => o.key));
        return `<div class="group">${profileSelect}<div>${esc(f.label)}</div>${options.map((o) => `<label class="row"><input type="checkbox" data-check="${f.key}" value="${o.key}" ${on.has(o.key) ? "checked" : ""}>${esc(o.label)}</label>`).join("")}<p>${esc(f.help || "")}</p></div>`;
      }
      if (f.type === "bool") return `<label class="row"><input type="checkbox" data-bool="${f.key}" ${c[f.key] ? "checked" : ""}>${esc(f.label)}</label>`;
      if (f.type === "balances") return `<div class="group"><div>${esc(f.label)}</div>${balancesEditorHtml(c, f.defaults)}<p>${esc(f.help || "")}</p></div>`;
      return `<label>${esc(f.label)}<input type="${f.type || "text"}" data-key="${f.key}" data-num="${f.type === "number" ? 1 : ""}" ${f.min ? `min="${f.min}"` : ""} ${f.max ? `max="${f.max}"` : ""} ${f.step ? `step="${f.step}"` : ""} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""} value="${esc(c[f.key] ?? "")}"></label>${f.help ? `<p>${esc(f.help)}</p>` : ""}`;
    }).join("");
    this.shadowRoot.innerHTML = `
      <style>
        label { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; font-size: 13px; color: var(--secondary-text-color); }
        label.row { flex-direction: row; align-items: center; gap: 8px; margin: 2px 0; color: var(--primary-text-color); font-size: 14px; }
        input:not([type="checkbox"]), select { font-size: 14px; padding: 6px; min-height: 36px; }
        .group { margin: 12px 0; font-size: 13px; color: var(--secondary-text-color); }
        p { color: var(--secondary-text-color); font-size: 12px; margin: 4px 0; }
      </style>${html}`;
    this.shadowRoot.querySelectorAll("input, select").forEach((el) => el.addEventListener("change", () => this._emit()));
    wireBalancesEditor(this.shadowRoot, () => this._emit());
  }

  // Profil des comptes à cocher : celui réglé, sinon celui du premier compte coché (carte réglée avant les profils).
  _checksProfile(config, f) {
    if (config.profile_id != null) return Number(config.profile_id);
    const checked = Array.isArray(config[f.key]) ? config[f.key].map(String) : [];
    const first = f.options.find((o) => checked.includes(o.key));
    return first ? first.profileId : null;
  }

  _emit() {
    const config = { ...this._config };
    // Autre profil choisi : les comptes cochés (d'un autre profil) sont oubliés, tous ceux du nouveau sont pris.
    for (const el of this.shadowRoot.querySelectorAll("[data-profile-of]")) {
      const f = this._fields().find((x) => x.key === el.dataset.profileOf);
      const before = this._checksProfile(config, f);
      if (el.value === String(before ?? "")) continue;
      if (el.value) config.profile_id = Number(el.value);
      else delete config.profile_id;
      delete config[f.key];
      this._config = config;
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config } }));
      this._render();
      return;
    }
    const balances = this._fields().find((f) => f.type === "balances");
    if (balances) readBalancesEditor(this.shadowRoot, config, balances.defaults);
    this.shadowRoot.querySelectorAll("[data-key]").forEach((el) => {
      const v = el.value.trim();
      if (v === "") delete config[el.dataset.key];
      else config[el.dataset.key] = el.dataset.num ? Number(v) : v;
    });
    this.shadowRoot.querySelectorAll("[data-bool]").forEach((el) => {
      if (el.checked) config[el.dataset.bool] = true;
      else delete config[el.dataset.bool];
    });
    const fields = this._fields();
    const groups = new Set([...this.shadowRoot.querySelectorAll("[data-check]")].map((el) => el.dataset.check));
    for (const key of groups) {
      const boxes = [...this.shadowRoot.querySelectorAll(`[data-check="${key}"]`)];
      const allChecked = boxes.every((el) => el.checked);
      const checked = boxes.filter((el) => el.checked).map((el) => el.value);
      // Sous-ensemble choisi (pas « tous », qui reste permis même mélangé : la carte avertit alors elle-même) :
      // pas de sens d'additionner des comptes de devises différentes.
      const field = fields.find((f) => f.key === key);
      if (field && field.sameCurrency && !allChecked && checked.length > 1) {
        const currencyOf = new Map(field.options.map((o) => [String(o.key), o.currency]));
        if (new Set(checked.map((k) => currencyOf.get(k))).size > 1) {
          alert(t("Choisis des comptes dans une seule devise : des comptes de devises différentes ne peuvent pas être additionnés sur cette carte."));
          this._render();
          return;
        }
      }
      if (allChecked) delete config[key]; // tout coché = valeur par défaut (tous les comptes du profil réglé)
      else config[key] = checked;
      const field2 = fields.find((f) => f.key === key);
      if (field2 && field2.byProfile && config.profile_id == null && boxes.length) {
        const pid = this._checksProfile({ ...config, [key]: boxes.map((el) => el.value) }, field2);
        if (pid != null && (this._options.profiles || []).length > 1) config.profile_id = pid; // fige le profil affiché
      }
    }
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config } }));
  }
}

class MyBankEntryCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    return { account_id: (await this._items("list_accounts")).filter((a) => !a.closed) };
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      { key: "account_id", label: t("Compte"), type: "select", number: true, empty: t("Compte par défaut") },
      { key: "fields", label: t("Champs affichés (le montant l'est toujours) :"), type: "checks", options: ENTRY_FIELDS,
        help: t("Un champ masqué reste pré-rempli depuis la dernière opération du tiers et enregistré ; la date est celle du jour.") },
    ];
  }
}

class MyBankBalanceCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    return { account_id: (await this._items("list_accounts")).filter((a) => !a.closed) };
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      { key: "account_id", label: t("Compte"), type: "select", number: true, empty: t("Compte par défaut") },
      { key: "balances", label: t("Soldes affichés :"), type: "balances", defaults: CARD_BALANCES,
        help: t("Range les soldes avec les flèches ; un solde en emphase s'affiche en grand.") },
    ];
  }
}

class MyBankShareCardEditor extends MyBankSimpleEditor {
  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<p style="color: var(--secondary-text-color); font-size: 13px;">${t("Aucun réglage : la carte affiche tous les comptes partagés.")}</p>`;
  }
}

class MyBankTransactionsCardEditor extends MyBankSimpleEditor {
  _fields() {
    return [
      { key: "balances", label: t("Soldes du bandeau au-dessus de la liste :"), type: "balances", defaults: SUMMARY_BALANCES,
        help: t("Range les soldes avec les flèches ; un solde en emphase s'affiche en plus grand.") },
    ];
  }
}

class MyBankBudgetCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    const budgets = await this._items("list_budgets");
    return { budget_id: budgets.map((b) => ({ id: b.id, name: `${b.name}${b.archived ? ` ${t("(archivé)")}` : ""}` })) };
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      { key: "budget_id", label: t("Budget"), type: "select", number: true, empty: t("Celui qui couvre le mois en cours") },
      { key: "period", label: t("Période"), type: "select", options: Object.entries(BUDGET_PERIODS).map(([id, name]) => ({ id, name })) },
      { key: "levels", label: t("Niveaux de rubriques affichés (1 = rubriques racines)"), type: "number", min: 1 },
      { key: "collapse_level", label: t("Replié à l'affichage au niveau (1 = rubriques racines seules ; vide = dernier état choisi)"), type: "number", min: 1 },
      { key: "show_unbudgeted", label: t("Afficher aussi les rubriques hors budget (réalisé sans prévu)"), type: "bool" },
    ];
  }
}

// Même liste de budgets que la carte Budget ; période propre au suivi mois par mois, types à cocher.
class MyBankBudgetTrendCardEditor extends MyBankBudgetCardEditor {
  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      { key: "budget_id", label: t("Budget"), type: "select", number: true, empty: t("Celui qui couvre le mois en cours") },
      { key: "period", label: t("Période"), type: "select", options: Object.entries(BUDGET_TREND_PERIODS).map(([id, name]) => ({ id, name })) },
      { key: "kinds", label: t("Types affichés"), type: "checks", options: TREND_KINDS.map((k) => ({ key: k, label: KIND_TITLES[k] })),
        help: t("Tous cochés par défaut. Les mois hors du budget choisi sont pris dans un autre budget du même compte, s'il y en a un.") },
    ];
  }
}

// Comptes à cocher, partagé par les trois éditeurs de cartes graphiques ci-dessous. La devise accolée au nom
// prévient avant de cocher un mélange que la carte refusera (sommes ou axe communs à plusieurs comptes).
// Dès deux profils, un profil se choisit d'abord et seuls ses comptes se cochent : aucun mélange possible.
async function loadAccountChecks(editor) {
  const accounts = (await editor._items("list_accounts", { plain: true })).filter((a) => !a.closed);
  const profiles = await myBankProfiles(editor._hass);
  return {
    profiles,
    account_ids: accounts.map((a) => ({ key: String(a.id), label: `${a.name} (${a.currency})`, currency: a.currency, profileId: a.profile_id })),
  };
}

class MyBankBalanceHistoryCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    return loadAccountChecks(this);
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      {
        key: "account_ids", label: t("Comptes affichés"), type: "checks", sameCurrency: true, byProfile: true,
        options: this._options ? this._options.account_ids : [],
        help: t("Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes). Une seule devise à la fois."),
      },
      { key: "period", label: t("Période"), type: "select", options: Object.entries(TREND_PERIODS).map(([id, name]) => ({ id, name })) },
    ];
  }
}

class MyBankUpcomingChargeCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    return loadAccountChecks(this);
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      {
        key: "account_ids", label: t("Comptes pris en compte"), type: "checks", sameCurrency: true, byProfile: true,
        options: this._options ? this._options.account_ids : [],
        help: t("Tous cochés par défaut. Une seule devise à la fois."),
      },
      { key: "horizon", label: t("Horizon"), type: "select", options: Object.entries(UPCOMING_HORIZONS).map(([id, name]) => ({ id, name })) },
    ];
  }
}

class MyBankCategorySpendingCardEditor extends MyBankSimpleEditor {
  async _loadOptions() {
    return loadAccountChecks(this);
  }

  _fields() {
    return [
      { key: "title", label: t("Titre (facultatif)") },
      {
        key: "account_ids", label: t("Comptes pris en compte"), type: "checks", sameCurrency: true, byProfile: true,
        options: this._options ? this._options.account_ids : [],
        help: t("Tous cochés par défaut. Une seule devise à la fois."),
      },
      { key: "period", label: t("Période"), type: "select", options: Object.entries(SPENDING_PERIODS).map(([id, name]) => ({ id, name })) },
      { key: "display", label: t("Affichage"), type: "select", options: Object.entries(SPENDING_DISPLAYS).map(([id, name]) => ({ id, name })) },
      ...(this._config.display === "pie" ? [{
        key: "other_percent", label: t("Regrouper dans « Autres » les rubriques sous (% du total)"), type: "number", min: "0", max: "100", step: "0.5", placeholder: String(PIE_OTHER_PERCENT),
        help: t("{n} % si le champ est vide ; 0 pour ne rien regrouper. Le détail s'affiche au survol de la section « Autres ».", { n: PIE_OTHER_PERCENT }),
      }] : []),
    ];
  }

  _emit() {
    const before = this._config.display;
    super._emit();
    if (this._config.display !== before) this._render(); // le seuil n'apparaît que pour le camembert
  }
}

// @@I18N-BEGIN@@ — généré par i18n/gen.py depuis i18n/dict.json (clé : texte français de la carte)
const I18N = {
  en: {
    "Aucune opération planifiée ne correspond aux filtres.": "No scheduled transaction matches the filters.",
    "Auto": "Auto",
    "Copier le budget « {name} »": "Copy the budget “{name}”",
    "Le nouveau budget reprend le compte et les montants prévus de « {name} », décalés sur ses propres mois.": "The new budget takes the account and planned amounts of “{name}”, shifted onto its own months.",
    "Le rapprochement se fait compte par compte : choisir un compte": "Reconciliation is done one account at a time: choose an account",
    "Libellé ou notes": "Description or notes",
    "Nouveau budget": "New budget",
    "Ordonner par ordre alphabétique": "Sort alphabetically",
    "Ordre alphabétique ; ▲ / ▼ pour choisir un autre ordre, repris dans toutes les listes de comptes.": "Alphabetical order; ▲ / ▼ to choose another order, used in every account list.",
    "Ordre personnalisé (▲ / ▼), repris dans toutes les listes de comptes.": "Custom order (▲ / ▼), used in every account list.",
    "Paramètres du budget « {name} »": "Settings of the budget “{name}”",
    "Rechercher dans tous les comptes": "Search all accounts",
    "Regrouper par rubrique": "Group by category",
    "Remettre les comptes dans l'ordre alphabétique ?": "Put the accounts back in alphabetical order?",
    "Remplacer les montants saisis de « {name} » par ceux de l'échéancier ?": "Replace the amounts entered for “{name}” with those of the scheduled transactions?",
    "Remplir la ligne avec les montants des opérations planifiées de cette rubrique, mois par mois ({labels})": "Fill the row with the amounts of this category's scheduled transactions, month by month ({labels})",
    "Réinitialiser": "Reset",
    "Saisie des montants": "Amounts entry",
    "Tous les comptes": "All accounts",
    "Tous les comptes ({n}) · solde après chaque ligne : celui de son compte": "All accounts ({n}) · balance after each line: that of its own account",
    "Tous les tiers": "All payees",
    "Un budget suit un compte : après la création, la saisie des montants prévus par rubrique et par mois s'ouvre.": "A budget follows an account: once it is created, the entry of planned amounts per category and per month opens.",
    "tous-les-comptes": "all-accounts",
    "{n} planification(s) sur {total}": "{n} scheduled transaction(s) out of {total}",
    "Profil": "Profile",
    "Profils": "Profiles",
    "Celui affiché dans la carte principale": "The one shown in the main card",
    "Tous les comptes du profil affiché dans la carte principale.": "All the accounts of the profile shown in the main card.",
    "Les comptes choisis appartiennent à plusieurs profils : modifier la carte pour choisir un seul profil.": "The chosen accounts belong to several profiles: edit the card to choose a single profile.",
    "Un profil regroupe ses propres comptes, rubriques, classes et tiers : par exemple un par personne du foyer. Ce n'est pas une protection : toute personne qui a accès à My Bank peut passer d'un profil à l'autre.": "A profile groups its own accounts, categories, classes and payees: for example one per person of the household. It is not a protection: anyone with access to My Bank can switch from one profile to another.",
    "Créer ou renommer un profil : Paramètres → Appareils et services → My Bank → Configurer.": "Create or rename a profile: Settings → Devices & services → My Bank → Configure.",
    "Dès deux profils, les boutons en haut de cette carte changent le profil affiché ; ce navigateur retient le choix.": "From two profiles on, the buttons at the top of this card change the profile shown; this browser remembers the choice.",
    "Ce que tu crées ici (compte, rubrique, classe, tiers) va dans le profil affiché ; opérations, planifications et budgets suivent leur compte.": "What you create here (account, category, class, payee) goes to the profile shown; transactions, scheduled transactions and budgets follow their account.",
    "Un virement ne relie que deux comptes du même profil. Modes de règlement et partages sont communs à tous les profils.": "A transfer only links two accounts of the same profile. Payment methods and sharing are common to all profiles.",
    "Petites cartes : réglées sur un compte ou un profil, elles le gardent ; sinon elles suivent le profil affiché ici.": "Small cards: set to an account or a profile, they keep it; otherwise they follow the profile shown here.",
    "Supprimer un profil et toutes ses données : même écran Configurer, « Supprimer un profil », avec deux confirmations.": "Delete a profile and all its data: same Configure screen, “Delete a profile”, with two confirmations.",
    "Mois en cours et à venir": "Current month and upcoming",
    "Mois en cours strict": "Current month only",
    "Solde prévisionnel total :": "Total projected balance:",
    "Solde prévisionnel fin de mois :": "Projected end-of-month balance:",
    "Solde prévisionnel fin de mois": "Projected end-of-month balance",
    "Solde (budget inclus)": "Balance (budget included)",
    "Aucun budget en cours sur ce compte.": "No current budget on this account.",
    "Mettre ce solde en avant (plus grand)": "Highlight this balance (larger)",
    "Emphase": "Highlight",
    "Monter": "Move up",
    "Descendre": "Move down",
    "Soldes du bandeau du volet « Opérations » (coche ceux à afficher, range-les avec les flèches, mets-en un ou plusieurs en emphase) :": "Balances in the “Transactions” tab banner (tick those to show, order them with the arrows, highlight one or more):",
    "Soldes affichés :": "Balances shown:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en grand.": "Order the balances with the arrows; a highlighted balance is shown large.",
    "Soldes du bandeau au-dessus de la liste :": "Balances in the banner above the list:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en plus grand.": "Order the balances with the arrows; a highlighted balance is shown larger.",
    "Solde (budget inclus) :": "Balance (budget included):",
    "Solde prévisionnel fin de mois, plus ce qui reste à réaliser du budget du mois en cours (prévu non encore réalisé, rubrique par rubrique ; les dépassements sont déjà dans le solde)": "Projected end-of-month balance, plus what remains to be realised in the current month's budget (planned but not yet realised, category by category; overruns are already in the balance)",
    "Sous-rubriques": "Subcategories",
    "Avec une rubrique choisie : cochée, la liste montre aussi les opérations de ses sous-rubriques, à tous les niveaux ; décochée, seulement celles rattachées directement à la rubrique. Le total ne compte que la part de ces rubriques dans les opérations ventilées.": "With a category selected: checked, the list also shows the transactions of its subcategories, at every level; unchecked, only those attached directly to the category. The total only counts the share of these categories in split transactions.",
    "My Bank — opérations": "My Bank — transactions",
    "Le volet Opérations de la carte principale seul : liste, critères, pointage, rapprochement, saisie.": "The main card's Transactions tab on its own: list, filters, clearing, reconciliation, entry.",
    "Opérations et échéances à venir": "Upcoming transactions and occurrences",
    "Opérations saisies": "Entered transactions",
    "Échéances pas encore saisies": "Occurrences not yet entered",
    "Solde de la période": "Balance for the period",
    "Recettes (vert) au-dessus de l'axe, dépenses (rouge) en dessous ; teinte claire = échéance pas encore saisie. Le montant affiché est le solde de la période.": "Income (green) above the axis, expenses (red) below; light shade = occurrence not yet entered. The amount shown is the balance for the period.",
    "Opérations déjà saisies et échéances pas encore saisies à venir, par semaine ou par mois, comptes et horizon réglables.": "Upcoming entered transactions and not-yet-entered occurrences, by week or by month; accounts and horizon configurable.",
    "Replié à l'affichage au niveau (1 = rubriques racines seules ; vide = dernier état choisi)": "Collapsed on display at level (1 = root categories only; empty = last state chosen)",
    " · encore {n} échéances": " · {n} left",
    "(a payé {paid}, le moins du groupe)": "(paid {paid}, the least in the group)",
    "(archivé)": "(archived)",
    "(clos)": "(closed)",
    "(inactif)": "(inactive)",
    "(inactive)|classe": "(inactive)",
    "(inactive)|rubrique": "(inactive)",
    "(le solde initial reste sur ce compte)": "(the opening balance stays on this account)",
    "(part de la rubrique)": "(category's share)",
    "(rattachées directement, pas celles des sous-éléments)": "(directly attached, not those of sub-items)",
    "(sans fin : prochaines échéances)": "(no end: next occurrences)",
    "(à un centime près)": "(to the nearest cent)",
    ", {n} échéances": ", {n} occurrences",
    "12 derniers mois": "Last 12 months",
    "12 prochains mois": "Next 12 months",
    "2 prochaines semaines": "Next 2 weeks",
    "3 derniers mois": "Last 3 months",
    "3 prochains mois": "Next 3 months",
    "4 prochaines semaines": "Next 4 weeks",
    "6 derniers mois": "Last 6 months",
    "6 prochains mois": "Next 6 months",
    "8 prochaines semaines": "Next 8 weeks",
    "A payé des dépenses : ne peut pas être retiré": "Has paid expenses: cannot be removed",
    "Abandonner la saisie en cours ?": "Discard the current entry?",
    "Abandonner les montants saisis non enregistrés ?": "Discard the unsaved amounts?",
    "Actif": "Active",
    "Active": "Active",
    "À partir du": "From",
    "Active|classe": "Active",
    "Active|rubrique": "Active",
    "Adresse": "Address",
    "Afficher aussi les rubriques hors budget (réalisé sans prévu)": "Also show unbudgeted categories (actual without plan)",
    "Ajouter": "Add",
    "Ajouter la dépense": "Add the expense",
    "Ajouter un sous-élément": "Add a sub-item",
    "Ajouter une note": "Add a note",
    "Annuler": "Cancel",
    "Année en cours": "Current year",
    "Antérieure": "Before start",
    "Après N échéances": "After N occurrences",
    "Archivé": "Archived",
    "Attention : « {target} » est de type {targetKind}, « {name} » de type {kind} (les suivis de budget changent).": "Warning: “{target}” is of type {targetKind}, “{name}” of type {kind} (budget tracking will change).",
    "Au": "To",
    "Aucun": "None",
    "Aucun budget ne couvre le mois en cours.": "No budget covers the current month.",
    "Aucun budget. Un budget suit un compte : montants prévus par rubrique et par mois, puis réalisé et écarts.": "No budget. A budget follows one account: planned amounts per category and month, then actuals and variances.",
    "Aucun compte partagé en cours. Un compte partagé réunit les dépenses communes d'un groupe (vacances…) pour les équilibrer.": "No open shared account. A shared account gathers a group's common expenses (holidays…) to settle them.",
    "Aucun compte sélectionné.": "No account selected.",
    "Aucun compte.": "No account.",
    "Aucun compte. Crée d'abord un compte dans l'onglet « Comptes ».": "No account. First create an account in the “Accounts” tab.",
    "Aucun mois du budget dans cette période.": "No month of the budget in this period.",
    "Aucun montant prévu ni réalisé.": "No planned or actual amount.",
    "Aucun réglage : la carte affiche tous les comptes partagés.": "No settings: the card shows all shared accounts.",
    "Aucun élément.": "No item.",
    "Aucune dépense pour l'instant.": "No expense yet.",
    "Aucune dépense sur cette période.": "No expense in this period.",
    "Aucune opération ne correspond aux critères.": "No transaction matches the filters.",
    "Aucune opération planifiée.": "No scheduled transaction.",
    "Aucune opération sur cette période.": "No transaction in this period.",
    "Aucune échéance dans les 30 prochains jours.": "Nothing due in the next 30 days.",
    "Autre": "Other",
    "Autre compte": "Other account",
    "Dépenses de la période choisie, rubrique par rubrique, en barres ou en camembert.": "Spending over the chosen period, category by category, as bars or a pie chart.",
    "Budget": "Budget",
    "Budget introuvable.": "Budget not found.",
    "Budget « {name} »": "Budget “{name}”",
    "Budgets": "Budgets",
    "Carte": "Card",
    "Celui qui couvre le mois en cours": "The one covering the current month",
    "Champs affichés (le montant l'est toujours) :": "Fields shown (the amount always is):",
    "Changer une date décale les suivantes": "Changing a date moves the following ones",
    "Chaque participant doit avoir un nom.": "Every participant needs a name.",
    "Chaque échéance doit avoir un montant positif (le sens est celui de l'opération planifiée).": "Every occurrence needs a positive amount (the direction is that of the scheduled transaction).",
    "Chargement…": "Loading…",
    "Choisir l'autre compte du virement.": "Choose the other account of the transfer.",
    "Choisir l'élément qui reçoit les opérations.": "Choose the item that receives the transactions.",
    "Choisir un fichier pour le justificatif, ou choisir « Aucun ».": "Choose a file for the attachment, or choose “None”.",
    "Classe": "Class",
    "Classes": "Classes",
    "Clôturer et équilibrer": "Close and settle",
    "Clôturer « {name} » ? Les dépenses seront figées et les remboursements définitifs (le compte pourra être rouvert).": "Close “{name}”? Expenses will be frozen and repayments final (the account can be reopened).",
    "Clôturé le {date}": "Closed on {date}",
    "Clôturés": "Closed",
    "Code postal": "Postcode",
    "Compte": "Account",
    "Compte clos": "Account closed",
    "Votre compte Home Assistant n'a pas accès à My Bank.": "Your Home Assistant account has no access to My Bank.",
    "Action refusée : votre compte Home Assistant n'a pas les droits nécessaires sur My Bank.": "Action refused: your Home Assistant account does not have the required rights on My Bank.",
    "Compte introuvable.": "Account not found.",
    "Compte par défaut": "Default account",
    "Devise": "Currency",
    "Code ISO 4217 sur 3 lettres (EUR, USD, GBP…). Celle de Home Assistant par défaut pour un nouveau compte.": "ISO 4217 code, 3 letters (EUR, USD, GBP…). Home Assistant's own currency by default for a new account.",
    "Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.": "The selected accounts don't all share the same currency: choose accounts in a single currency for this card.",
    "Choisis des comptes dans une seule devise : des comptes de devises différentes ne peuvent pas être additionnés sur cette carte.": "Choose accounts in a single currency: accounts in different currencies cannot be added together on this card.",
    "Préselectionné partout où un compte se choisit. Un seul compte à la fois ; le cocher ici décoche l'ancien.": "Preselected wherever an account is chosen. Only one at a time; checking this one unchecks the previous one.",
    "Compte partagé": "Shared account",
    "Comptes": "Accounts",
    "Comptes affichés": "Accounts shown",
    "Comptes partagés": "Shared accounts",
    "Comptes pris en compte": "Accounts included",
    "Comptes, opérations (pointage, ventilation, virements), échéancier, budgets, rubriques, classes et tiers — via My Bank API.": "Accounts, transactions (clearing, splits, transfers), scheduled transactions, budgets, categories, classes and payees — through My Bank API.",
    "Copier": "Copy",
    "Courant": "Checking",
    "Courses, restaurant…": "Groceries, restaurant…",
    "Critères": "Filters",
    "Critères ({n})": "Filters ({n})",
    "Critères de recherche": "Search filters",
    "Créer": "Create",
    "Créer et enchaîner": "Create and continue",
    "Créer et fermer": "Create and close",
    "Date": "Date",
    "Date du solde initial": "Opening balance date",
    "Dates de la règle": "Dates from the rule",
    "Dernière échéance au plus tard le": "Last occurrence no later than",
    "Dernière échéance dans les {n} jours": "Last occurrence within {n} days",
    "Deux participants portent le même nom.": "Two participants have the same name.",
    "Du": "From",
    "Du début du budget au mois en cours": "From the start of the budget to the current month",
    "Dé-rapprocher cette opération (elle reste pointée) ?": "Un-reconcile this transaction (it stays cleared)?",
    "Dé-rapprocher et dé-pointer cette opération ?": "Un-reconcile and un-clear this transaction?",
    "Dépense": "Expense",
    "Dépense de {amount} enregistrée{who} ({account}, {date}).": "Expense of {amount} saved{who} ({account}, {date}).",
    "Dépenses": "Expenses",
    "Dépenses ({n})": "Expenses ({n})",
    "Dépenses communes d'un groupe : qui paie la prochaine, qui doit combien à qui à la clôture.": "A group's shared expenses: who pays next, who owes how much to whom when closing.",
    "Dépenses par rubrique": "Expenses by category",
    "Déplacer": "Move",
    "Déplacer les {count} opération(s) de « {name} » vers « {target} » ?": "Move the {count} transaction(s) of “{name}” to “{target}”?",
    "Déplacer les {count} opération(s) de « {name} »{hint}, et ses planifications, vers :": "Move the {count} transaction(s) of “{name}”{hint}, and its scheduled transactions, to:",
    "Déplacer ses opérations vers…": "Move its transactions to…",
    "Déplier (montants sous-rubriques comprises)": "Expand (amounts include subcategories)",
    "E-mail": "Email",
    "Effacer": "Clear",
    "En cours": "Open",
    "Enregistrer": "Save",
    "Enregistrer la grille": "Save the grid",
    "Enregistrer par défaut": "Save as default",
    "Espèces": "Cash",
    "Fermer": "Close",
    "Fichier": "File",
    "Fichier actuel : {name} (choisir un autre fichier le remplace)": "Current file: {name} (choosing another file replaces it)",
    "Fin": "End",
    "Historique du solde d'un ou plusieurs comptes (ligne), période réglable.": "History of one or more accounts' balance (line chart), adjustable period.",
    "Horizon": "Horizon",
    "Il faut au moins deux participants.": "At least two participants are needed.",
    "Inactive : rien ne sera inscrit": "Inactive: nothing will be entered",
    "Inclure les opérations rapprochées (les soldes rapprochés des deux comptes changent)": "Include reconciled transactions (the reconciled balances of both accounts change)",
    "Indifférent": "Any",
    "Indiquer la première échéance et la fin": "Enter the first occurrence and the end",
    "Indiquer un lien pour le justificatif, ou choisir « Aucun ».": "Enter a link for the attachment, or choose “None”.",
    "Jamais": "Never",
    "Jours d'anticipation": "Days in advance",
    "Jusqu'à la fin du mois précédent": "Up to the end of last month",
    "Justificatif": "Attachment",
    "L'échéancier « {label} » arrive à terme : dernière échéance le {date} ({when})": "The instalment plan “{label}” is ending: last instalment on {date} ({when})",
    "La planification a été enregistrée : vérifier ses montants (Échéances).": "The scheduled transaction was saved: check its amounts (Occurrences).",
    "La planification a été enregistrée mais laissée inactive : vérifier ses montants (Échéances) puis la réactiver.": "The scheduled transaction was saved but left inactive: check its amounts (Occurrences), then reactivate it.",
    "La planification « {label} » arrive à terme : dernière échéance le {date} ({when})": "The scheduled transaction “{label}” is ending: last occurrence on {date} ({when})",
    "Le fichier dépasse {n} Mio.": "The file is over {n} MiB.",
    "Le mois en cours est hors du budget.": "The current month is outside the budget.",
    "Libellé": "Description",
    "Libellé / notes": "Description / notes",
    "Lien": "Link",
    "Ligne": "Line",
    "Masquer cette alerte": "Hide this alert",
    "Mobile": "Mobile",
    "Mode": "Mode",
    "Mode de règlement": "Payment method",
    "Modifier": "Edit",
    "Modifier l'opération": "Edit the transaction",
    "Moins de champs": "Fewer fields",
    "Mois en cours": "Current month",
    "Montant": "Amount",
    "Montant invalide (saisir un montant positif ; le type indique le sens).": "Invalid amount (enter a positive amount; the type gives the direction).",
    "Montant invalide (saisir un montant positif).": "Invalid amount (enter a positive amount).",
    "Montant invalide : « {value} »": "Invalid amount: “{value}”",
    "Montant max.": "Max. amount",
    "Montant min.": "Min. amount",
    "Montants et dates par échéance": "Amounts and dates per occurrence",
    "Montants positifs (le type donne le sens) ; ⇓ recopie un montant sur les échéances suivantes. Une date changée (trou dans l'échéancier, report) ne suit plus la règle ; « Dates de la règle » les rétablit toutes. Les échéances déjà saisies ne se modifient pas ici.": "Positive amounts (the type gives the direction); ⇓ copies an amount to the following occurrences. A changed date (gap in the plan, postponement) no longer follows the rule; “Dates from the rule” restores them all. Occurrences already entered cannot be changed here.",
    "Montants positifs, dans le sens de la rubrique (300 = 300 € de dépense prévus). ⇉ recopie le dernier montant saisi de la ligne sur les mois suivants. Une rubrique repliée (▸) affiche ses montants sous-rubriques comprises. Les lignes en majuscules totalisent chaque type ; « Total … » totalise une rubrique mère et ses sous-rubriques.": "Positive amounts, in the category's direction (300 = 300 € of planned spending). ⇉ copies the line's last amount to the following months. A collapsed category (▸) shows its amounts including subcategories. Upper-case lines total each type; “Total …” totals a parent category and its subcategories.",
    "My Bank": "My Bank",
    "My Bank — budget": "My Bank — budget",
    "My Bank — comptes partagés": "My Bank — shared accounts",
    "My Bank — dépenses par rubrique": "My Bank — expenses by category",
    "My Bank — saisie rapide": "My Bank — quick entry",
    "My Bank — soldes d'un compte": "My Bank — account balances",
    "My Bank — échéances à venir": "My Bank — upcoming occurrences",
    "My Bank — évolution du solde": "My Bank — balance history",
    "Ne rien saisir d'office avant le": "Do not enter anything automatically before",
    "Niveaux de rubriques affichés (1 = rubriques racines)": "Category levels shown (1 = top-level categories)",
    "Nom": "Name",
    "Nom abrégé": "Short name",
    "Nom du nouveau budget": "Name of the new budget",
    "Nombre d'échéances": "Number of occurrences",
    "Nombre de mois": "Number of months",
    "Non": "No",
    "Non pointée": "Not cleared",
    "Non rapprochée": "Not reconciled",
    "Notes": "Notes",
    "Nouvelle opération": "New transaction",
    "Numéro": "Number",
    "N°": "No.",
    "N° de chèque": "Cheque number",
    "Opération": "Transaction",
    "Opération planifiée": "Scheduled transaction",
    "Opérations": "Transactions",
    "Opérations planifiées": "Scheduled transactions",
    "Oui": "Yes",
    "Ouvrir le justificatif": "Open the attachment",
    "Par défaut : le tiers": "Default: the payee",
    "Parent": "Parent",
    "Part": "Share",
    "Partages": "Sharing",
    "Participant": "Participant",
    "Participants": "Participants",
    "Participants (toi compris), au moins deux": "Participants (including you), at least two",
    "Payé": "Paid",
    "Payé par": "Paid by",
    "Personne ne doit rien : chacun a payé sa part.": "Nobody owes anything: everyone paid their share.",
    "Plage de dates…": "Date range…",
    "Plage de mois…": "Month range…",
    "Pointé": "Cleared",
    "Pointée": "Cleared",
    "Pointée / rapprochée": "Cleared / reconciled",
    "Pour équilibrer si l'on clôturait maintenant": "To settle if closed now",
    "Premier compte": "First account",
    "Premier mois": "First month",
    "Première échéance": "First occurrence",
    "Première échéance le {date} (montant variable, voir la grille), {freq}": "First occurrence on {date} (variable amount, see the grid), {freq}",
    "{base}, dernière échéance le {date}": "{base}, last occurrence on {date}",
    "Première échéance le {date} d'un montant de {amount}, {freq}": "First occurrence on {date} for {amount}, {freq}",
    "Prochaine dépense :": "Next expense:",
    "Prochaine dépense : {name}.": "Next expense: {name}.",
    "Prénom": "First name",
    "Prévu": "Planned",
    "Période": "Period",
    "Périodique (montant fixe)": "Periodic (fixed amount)",
    "Rafraîchir la liste selon les critères sélectionnés": "Refresh the list according to the selected filters",
    "Rapprochement": "Reconciliation",
    "Rapproché": "Reconciled",
    "Rapproché :": "Reconciled:",
    "Rapprochée": "Reconciled",
    "Sélection multiple": "Multi-select",
    "Tout sélectionner": "Select all",
    "Tout désélectionner": "Deselect all",
    "Modifier la sélection…": "Edit selection…",
    "1 opération sélectionnée": "1 transaction selected",
    "{n} opérations sélectionnées": "{n} transactions selected",
    "Ne pas modifier": "Leave unchanged",
    "— Aucune —": "— None —",
    "Vider le tiers (laisser le champ ci-dessus vide)": "Clear the payee (leave the field above empty)",
    "Appliquer à {n} opération(s)": "Apply to {n} transaction(s)",
    "Choisir au moins un champ à modifier (rubrique, classe, tiers ou état).": "Choose at least one field to change (category, class, payee, or status).",
    "{n} opération(s) rapprochée(s) dans la sélection : les dé-rapprocher ?": "{n} reconciled transaction(s) in the selection: un-reconcile them?",
    "La date « Du » doit être antérieure ou égale à la date « Au ».": "The “From” date must be on or before the “To” date.",
    "{n} opération(s) ventilée(s) ignorée(s) pour la rubrique/classe (le tiers a quand même été appliqué).": "{n} split transaction(s) skipped for category/class (the payee was still applied).",
    "Recette": "Income",
    "Recette de {amount} enregistrée{who} ({account}, {date}).": "Income of {amount} saved{who} ({account}, {date}).",
    "Recettes": "Income",
    "Rechercher…": "Search…",
    "Recopier ce montant sur les échéances suivantes": "Copy this amount to the following occurrences",
    "Recopier le dernier montant saisi sur les mois suivants": "Copy the last amount entered to the following months",
    "Remarque": "Notes",
    "Remboursements à faire": "Repayments to make",
    "Replier": "Collapse",
    "Reste à ventiler : {n}": "Left to split: {n}",
    "Retirer": "Remove",
    "Retirer la ligne": "Remove line",
    "Retour": "Back",
    "Rien de prévu ce mois-ci.": "Nothing planned this month.",
    "Rien de prévu sur la période.": "Nothing planned for the period.",
    "Rouvrir": "Reopen",
    "Rubrique": "Category",
    "Rubrique par défaut": "Default category",
    "Rubrique racine ; hérité sinon.": "Top-level category; inherited otherwise.",
    "Rubriques": "Categories",
    "Réalisation": "Progress",
    "Réalisé": "Actual",
    "Réalisé / prévu et barres de réalisation par rubrique, niveaux réglables.": "Actual / planned and progress bars per category, adjustable levels.",
    "Réinitialiser les critères": "Reset filters",
    "Réinitialiser vue par défaut": "Reset default view",
    "Rétablir": "Restore",
    "Saisi dans la grille": "Entered in the grid",
    "Saisie": "Entered",
    "Saisie d'opérations : compte par défaut et champs affichés réglables, pré-remplissage par le tiers.": "Transaction entry: default account and visible fields can be set, pre-filled from the payee.",
    "Saisie|vue": "Planning",
    "Saisir l'opération maintenant": "Enter the transaction now",
    "Saisir automatiquement": "Enter automatically",
    "Saisie automatique de toutes les opérations": "Automatic entry for all scheduled transactions",
    "jours avant le 1er du mois": "days before the 1st of the month",
    "Utiliser le réglage global": "Use global setting",
    "réglage global": "global setting",
    "réglage global ({date})": "global setting ({date})",
    "Sans rubrique": "Uncategorized",
    "Sans ventilation": "No split",
    "Sauter": "Skip",
    "Sauter cette échéance": "Skip this occurrence",
    "Sauter cette échéance (elle ne sera pas saisie) ?": "Skip this occurrence (it will not be entered)?",
    "Saisir cette opération maintenant ?": "Enter this transaction now?",
    "Sautée": "Skipped",
    "Section inconnue.": "Unknown section.",
    "Solde": "Balance",
    "Solde :": "Balance:",
    "Solde = payé − part : positif, la personne doit recevoir ; négatif, elle doit verser.": "Balance = paid − share: positive, the person gets money back; negative, they must pay.",
    "Solde banque (pointé)": "Bank balance (cleared)",
    "Solde banque :": "Bank balance:",
    "Solde du compte sur la période": "Account balance over the period",
    "Solde du site bancaire": "Bank website balance",
    "Solde initial": "Opening balance",
    "Solde prévisionnel": "Projected balance",
    "Solde prévisionnel, solde banque (pointé) et rapproché d'un compte.": "Projected, bank (cleared) and reconciled balance of an account.",
    "Solde prévu (recettes − dépenses + épargne)": "Planned balance (income − expenses + savings)",
    "Solde prévu (recettes − dépenses − épargne)": "Planned balance (income − expenses − savings)",
    "Suivi": "Tracking",
    "Supprimer": "Delete",
    "Supprimer ce compte ?": "Delete this account?",
    "Supprimer ce tiers ?": "Delete this payee?",
    "Supprimer ce virement (les deux opérations) ?": "Delete this transfer (both transactions)?",
    "Supprimer cette classe ?": "Delete this class?",
    "Supprimer cette opération ?": "Delete this transaction?",
    "Supprimer cette rubrique ?": "Delete this category?",
    "Supprimer la dépense « {label} » de {amount} ?": "Delete the expense “{label}” of {amount}?",
    "Supprimer le budget « {name} » et tous ses montants ?": "Delete the budget “{name}” and all its amounts?",
    "Supprimer « {label} » ? Les opérations déjà saisies restent.": "Delete “{label}”? Transactions already entered are kept.",
    "Supprimer « {name} » ensuite": "Then delete “{name}”",
    "Supprimer « {name} », ses participants et ses {n} dépense(s) ?": "Delete “{name}”, its participants and its {n} expense(s)?",
    "Tableau de bord": "Dashboard",
    "Télécharger": "Download",
    "Télécharger la liste affichée au format CSV": "Download the displayed list as CSV",
    "Tiers": "Payees",
    "Tiers / autre compte": "Payee / other account",
    "Tiers|champ": "Payee",
    "Titre (facultatif)": "Title (optional)",
    "Total": "Total",
    "Total {name}": "Total {name}",
    "Total {total} · part de chacun {share}": "Total {total} · each person's share {share}",
    "Tous": "All",
    "Tous cochés par défaut.": "All checked by default.",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes).": "All checked by default. To compare accounts of very different scale, prefer one card per account (or group of accounts).",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes). Une seule devise à la fois.": "All checked by default. To compare accounts of very different scale, prefer one card per account (or group of accounts). One currency at a time.",
    "Tous cochés par défaut. Une seule devise à la fois.": "All checked by default. One currency at a time.",
    "Tous les": "Every",
    "Tous les ans": "Every year",
    "Tous les champs": "All fields",
    "Tous les jours": "Every day",
    "Tous les mois": "Every month",
    "Tous les trimestres": "Every quarter",
    "Tous les {n} ans": "Every {n} years",
    "Tous les {n} jours": "Every {n} days",
    "Tous les {n} mois": "Every {n} months",
    "Tous les {n} trimestres": "Every {n} quarters",
    "Tout déplier": "Expand all",
    "Tout replier": "Collapse all",
    "Toute la période": "Whole period",
    "Toutes": "All",
    "Toutes les rubriques": "All categories",
    "Toutes les semaines": "Every week",
    "Toutes les {n} semaines": "Every {n} weeks",
    "Type": "Type",
    "Type (dépense, recette, virement)": "Type (expense, income, transfer)",
    "Téléphone": "Phone",
    "Un champ masqué reste pré-rempli depuis la dernière opération du tiers et enregistré ; la date est celle du jour.": "A hidden field is still pre-filled from the payee's last transaction and saved; the date is today's.",
    "Un virement ne se ventile pas : choisir une seule rubrique.": "A transfer cannot be split: choose a single category.",
    "Un échéancier compte au plus {n} échéances : réduire la durée.": "An instalment plan has at most {n} occurrences: shorten the duration.",
    "Unité": "Unit",
    "Ventilation": "Split",
    "Ventilation complète": "Split complete",
    "Ventilation incomplète : chaque ligne doit avoir un montant.": "Incomplete split: every line needs an amount.",
    "Ventiler": "Split",
    "Ventilée ({n})": "Split ({n})",
    "Vers": "To",
    "Ville": "City",
    "Virement": "Transfer",
    "Virement de {amount} enregistré : {from} → {to}.": "Transfer of {amount} saved: {from} → {to}.",
    "Virement depuis…": "Transfer from…",
    "Virement vers…": "Transfer to…",
    "Virements": "Transfers",
    "Voir": "Show",
    "Voir les opérations de la rubrique (sous-rubriques comprises)": "Show the category's transactions (including subcategories)",
    "Voir ses échéances": "Show its occurrences",
    "Volets affichés par cette carte (décoche ceux dont tu n'as pas besoin sur ce dashboard) :": "Tabs shown by this card (untick those you don't need on this dashboard):",
    "Week-end à la mer": "Weekend at the seaside",
    "an(s)": "year(s)",
    "aujourd'hui": "today",
    "clôturé le {date}": "closed on {date}",
    "compte {id}": "account {id}",
    "dans {n} jours": "in {n} days",
    "de": "from",
    "demain": "tomorrow",
    "en retard": "overdue",
    "fin le {date}": "ends {date}",
    "hors budget": "not budgeted",
    "inactive": "inactive",
    "inscription auto le {date}": "auto entry on {date}",
    "jour(s)": "day(s)",
    "mois": "month(s)",
    "payé par {name}": "paid by {name}",
    "prochain": "next",
    "prochain : {name}": "next: {name}",
    "prochaine : {date}": "next: {date}",
    "saisie manuelle": "manual entry",
    "semaine(s)": "week(s)",
    "terminée": "finished",
    "trimestre(s)": "quarter(s)",
    "{actual} réalisés sur {planned} prévus": "{actual} actual of {planned} planned",
    "{amount} payés par {name}.": "{amount} paid by {name}.",
    "{base}, jusqu'au {date}": "{base}, until {date}",
    "{base}, {n} fois": "{base}, {n} times",
    "{done}/{total} générées": "{done}/{total} generated",
    "{from} verse à {to}": "{from} pays {to}",
    "{name} (copie)": "{name} (copy)",
    "{n} dépense(s)": "{n} expense(s)",
    "{n} opération(s) déplacée(s) de « {name} » vers « {target} ».": "{n} transaction(s) moved from “{name}” to “{target}”.",
    "{n} opération(s) et {s} planification(s) déplacée(s) de « {name} » vers « {target} ».": "{n} transaction(s) and {s} scheduled transaction(s) moved from “{name}” to “{target}”.",
    "{n} opération affichée selon les critères": "{n} transaction shown for the criteria",
    "{n} opérations affichées selon les critères": "{n} transactions shown for the criteria",
    "sur {all} · total {total}": "of {all} · total {total}",
    "{n} planification(s) arrivant à terme dans les {days} jours": "{n} scheduled transaction(s) ending within {days} days",
    "{n} échéance(s) · total {total}": "{n} occurrence(s) · total {total}",
    "{n} échéances au maximum : réduire la durée": "{n} occurrences at most: shorten the duration",
    "« {name} » a été supprimé.": "“{name}” was deleted.",
    "« {name} » n'a pas pu être supprimé : {error}": "“{name}” could not be deleted: {error}",
    "À une date": "On a date",
    "À venir": "Upcoming",
    "À venir (30 jours)": "Upcoming (30 days)",
    "Écart": "Variance",
    "Écart : {diff}": "Difference: {diff}",
    "Écart nul : tout est rapproché.": "No difference: everything is reconciled.",
    "Toutes les dates": "All dates",
    "Saisie dans le mauvais sens ? La retourner comblerait l'écart.": "Entered the wrong way round? Flipping it would close the gap.",
    "— {n} opération(s) peut-être saisie(s) dans le mauvais sens (en rouge)": "— {n} transaction(s) possibly entered the wrong way round (in red)",
    "Opération rapprochée : modifier son montant ou sa date change le solde rapproché. Continuer ?": "Reconciled transaction: changing its amount or date changes the reconciled balance. Continue?",
    "Écart positif = favorable (moins dépensé, plus reçu ou épargné). Montants des rubriques parentes, sous-rubriques comprises. ▾ / ▸ replie ou déplie une rubrique.": "Positive variance = favourable (less spent, more received or saved). Parent category amounts include their subcategories. ▾ / ▸ collapses or expands a category.",
    "Échéance {n} : montant invalide (saisir un montant positif ; le type indique le sens).": "Occurrence {n}: invalid amount (enter a positive amount; the type gives the direction).",
    "Échéance {n} : sa date ({date}) précède celle de l'échéance {prev}.": "Occurrence {n}: its date ({date}) is before that of occurrence {prev}.",
    "Échéances": "Occurrences",
    "Échéances des 7 prochains jours": "Due in the next 7 days",
    "Échéances à venir": "Upcoming occurrences",
    "Échéancier": "Schedule",
    "Échéancier (montant par échéance)": "Instalment plan (amount per occurrence)",
    "Épargne": "Savings",
    "État": "Status",
    "Évolution du solde": "Balance history",
    "à": "to",
    "échéancier": "instalment plan",
    "— (racine)": "— (top level)",
    "— choisir —": "— choose —",
    "Aide": "Help",
    "Pour commencer": "Getting started",
    "Trois étapes avant ta première saisie, pas plus.": "Three steps before your first entry, no more.",
    "Crée tes comptes (onglet Comptes) : compte courant, livret, carte…": "Create your accounts (Accounts tab): checking, savings, card…",
    "Crée quelques rubriques (onglet Rubriques) : Alimentation, Logement, Salaire… Pas besoin d'être exhaustif, tu complèteras plus tard.": "Create a few categories (Categories tab): Groceries, Housing, Salary… No need to be exhaustive, you can add more later.",
    "Saisis tes opérations (onglet Opérations) : choisis le compte, puis « + Ajouter ». Pense à sélectionner la rubrique correspondant à l'opération.": "Enter your transactions (Operations tab): pick the account, then “+ Add”. Remember to pick the category that matches the transaction.",
    "Une rubrique mal choisie ne bloque rien : elle se change à tout moment, même après coup.": "Picking the wrong category is never a dead end: you can change it any time, even afterwards.",
    "Pointage & rapprochement": "Clearing & reconciliation",
    "Deux niveaux de vérification, à ne pas confondre.": "Two levels of checking — don't mix them up.",
    "Pointée : tu as vérifié que l'opération existe bien sur le site de ta banque. C'est ton suivi personnel, au jour le jour.": "Cleared: you've checked the transaction really is on your bank's website. This is your own day-to-day tracking.",
    "Rapprochée : l'opération correspond définitivement au relevé bancaire officiel. Une fois rapprochée, elle ne doit plus bouger.": "Reconciled: the transaction definitively matches the official bank statement. Once reconciled, it shouldn't change again.",
    "En pratique : pointe au fil de l'eau, rapproche à la réception de chaque relevé.": "In practice: clear transactions as you go, reconcile when each statement arrives.",
    "Le module d'aide au rapprochement": "The reconciliation helper",
    "Un écart entre ton solde et celui de la banque ? Le bouton « Rapprochement » (onglet Opérations) t'aide à le retrouver :": "A gap between your balance and the bank's? The “Reconciliation” button (Operations tab) helps you track it down:",
    "Tu saisis le solde affiché sur le site de ta banque.": "You enter the balance shown on your bank's website.",
    "L'écart avec ton solde pointé (banque) s'affiche aussitôt.": "The gap with your cleared (bank) balance shows right away.",
    "S'il correspond exactement au montant d'une opération visible, elle est surlignée : doublon ou oubli probable.": "If it exactly matches the amount of a visible transaction, that row is highlighted: a likely duplicate or a missing entry.",
    "Pointe ou rapproche les opérations une à une : l'écart se recalcule automatiquement à chaque fois.": "Clear or reconcile transactions one by one: the gap recalculates automatically each time.",
    "Concepts": "Concepts",
    "où vit l'argent : banque, livret, carte…": "where the money lives: checking, savings, card…",
    "un mouvement d'argent : dépense, recette ou virement.": "a movement of money: an expense, income, or transfer.",
    "à quoi sert l'argent : Alimentation, Loisirs… Utilisée par le budget et les graphiques. Son type (dépense ou recette) n'est qu'indicatif : rien n'empêche d'y rattacher une opération dans l'autre sens si besoin (un remboursement sur une rubrique de dépense, par exemple).": "what the money is for: Groceries, Leisure… Used by the budget and the charts. Its type (expense or income) is only a hint for the budget: nothing stops you attaching a transaction the other way round if needed (a refund on an expense category, for example).",
    "une étiquette facultative, transversale aux rubriques (ex. « Vacances 2026 »).": "an optional tag that cuts across categories (e.g. “Holiday 2026”).",
    "qui reçoit ou envoie l'argent : un magasin, une personne…": "who receives or sends the money: a shop, a person…",
    "répartir une seule opération entre plusieurs rubriques (un ticket de supermarché, par exemple, pour séparer alimentation et petit électroménager).": "splitting a single transaction across several categories (a supermarket receipt, for example, to separate groceries from small appliances).",
    "de l'argent qui change de compte sans être ni dépense ni recette.": "money moving between accounts, neither an expense nor income.",
    "Rubriques vs Classes": "Categories vs Tags",
    "La rubrique est obligatoire et structurante : elle alimente le budget, le tableau de bord et les graphiques. Chaque opération doit en avoir une.": "A category is mandatory and structural: it feeds the budget, the dashboard and the charts. Every transaction needs one.",
    "La classe est facultative et purement analytique : une étiquette pour regrouper des opérations qui traversent plusieurs rubriques (un voyage avec transport, hôtel et restos, par exemple). Elle n'a aucun impact sur le budget ni sur les totaux.": "A tag is optional and purely for analysis: a label grouping transactions that span several categories (a trip with transport, hotel and restaurants, for example). It has no impact on the budget or the totals.",
    "En résumé : la rubrique est indispensable, la classe est un confort pour filtrer et analyser après coup.": "In short: the category is essential, the tag is a convenience for filtering and analysing afterwards.",
    "Pour les opérations qui reviennent : salaire, loyer, abonnements, crédits…": "For transactions that recur: salary, rent, subscriptions, loans…",
    "Mode périodique : même montant, à intervalle régulier (ex. un abonnement mensuel).": "Periodic mode: same amount, at a regular interval (e.g. a monthly subscription).",
    "Mode échéancier : un nombre fixe d'échéances comptées, comme un crédit (fin automatique à la dernière mensualité). Le montant peut varier d'une échéance à l'autre.": "Instalment plan mode: a fixed, counted number of occurrences, like a loan (ends automatically at the last instalment). The amount can vary from one instalment to the next.",
    "Les échéances à venir s'affichent sur le tableau de bord, et peuvent s'inscrire automatiquement ou être saisies à la main le jour venu. Une planification qui arrive à sa fin te prévient par une alerte.": "Upcoming occurrences show on the dashboard, and can be entered automatically or by hand when due. A schedule nearing its end warns you with an alert.",
    "Compare ce que tu comptes dépenser ou recevoir par rubrique (le prévu) à ce qui s'est vraiment passé (le réalisé).": "Compares what you plan to spend or receive per category (planned) against what actually happened (actual).",
    "Se règle mois par mois, rubrique par rubrique.": "Set month by month, category by category.",
    "Barres de progression et tableau de bord pour repérer les dérives en un coup d'œil.": "Progress bars and the dashboard to spot overruns at a glance.",
    "Pour suivre des dépenses communes, indépendamment des comptes bancaires : colocation, voyage entre amis, dépenses de couple…": "For tracking shared expenses, independent of bank accounts: flatmates, a trip with friends, a couple's expenses…",
    "Chaque participant enregistre ce qu'il a payé.": "Each participant logs what they paid.",
    "L'appli calcule qui doit combien à qui pour équilibrer.": "The app works out who owes what to whom to balance things out.",
    "Totalement indépendant de tes comptes et opérations bancaires : ça ne touche pas tes soldes.": "Completely independent from your bank accounts and transactions: it never touches your balances.",
    "Rapprochée veut dire confirmée des deux côtés : rapprochée dans My Bank, et cochée sur le site de ta banque (beaucoup de banques affichent une icône ✓ sur chaque opération confirmée, comme dans l'exemple ci-dessous).": "Reconciled means confirmed on both sides: reconciled in My Bank, and ticked on your bank's website (many banks show a ✓ icon on every confirmed transaction, as in the example below).",
    "Dans My Bank": "In My Bank",
    "Sur le site de ta banque (exemple)": "On your bank's website (example)",
    "Café du Coin": "Corner Café",
    "Restaurants": "Restaurants",
    "Pharmacie Lenoir": "Lenoir Pharmacy",
    "Santé": "Health",
    "Salaire": "Salary",
    "Boulangerie": "Bakery",
    "Alimentation": "Groceries",
    "CAFE DU COIN FR": "CORNER CAFE FR",
    "PHARMACIE LENOIR": "LENOIR PHARMACY",
    "VIREMENT SALAIRE": "SALARY TRANSFER",
    "Virements reçus": "Incoming transfers",
    "Pas encore sur le relevé": "Not on the statement yet",
    "Cas pratique": "Worked example",
    "L'opération Salaire est pointée car elle apparaît sur le site de la banque et compte dans le solde ; elle est rapprochée parce qu'elle y a été cochée comme telle.": "The Salary transaction is cleared because it appears on the bank's website and counts in the balance; it's reconciled because it's been ticked as such there.",
    "L'opération Pharmacie Lenoir est seulement pointée : elle apparaît sur le site de la banque, mais la coche de rapprochement n'y est pas encore disponible.": "The Lenoir Pharmacy transaction is only cleared: it appears on the bank's website, but the reconciliation tick isn't available there yet.",
    "L'opération Café du Coin est à pointer puisqu'elle apparaît sur le site de la banque. Elle pourra aussi être rapprochée dans My Bank dès qu'elle sera cochée sur le site, la coche y étant disponible.": "The Corner Café transaction needs clearing since it appears on the bank's website. It can also be reconciled in My Bank once it's ticked on the website, as the tick is available there.",
    "L'opération Boulangerie n'est ni à pointer ni à rapprocher : elle ne figure pas encore sur le site de la banque, donc pas dans le solde banque — mais elle compte déjà dans le solde prévisionnel.": "The Bakery transaction needs neither clearing nor reconciling: it isn't on the bank's website yet, so it's not in the bank balance — but it already counts in the projected balance.",
    "Année précédente": "Previous year",
    "Durée du budget (jusqu'au mois en cours)": "Budget duration (up to the current month)",
    "Respect du budget « {name} »": "Budget adherence “{name}”",
    "aucun budget": "no budget",
    "rien de prévu": "nothing planned",
    "en cours": "in progress",
    "mois en cours": "current month",
    "Dépenses : sous 100 %, le budget est tenu. Recettes et épargne : à 100 % ou plus, l'objectif est atteint.": "Expenses: below 100 %, the budget is kept. Income and savings: at 100 % or more, the target is reached.",
    "Types affichés": "Types shown",
    "Tous cochés par défaut. Les mois hors du budget choisi sont pris dans un autre budget du même compte, s'il y en a un.": "All checked by default. Months outside the chosen budget are taken from another budget of the same account, if there is one.",
    "My Bank — respect du budget": "My Bank — budget adherence",
    "Réalisé / prévu en %, mois par mois, des recettes, dépenses et épargne d'un budget, avec le 100 % en pointillés.": "Actual / planned in %, month by month, for a budget's income, expenses and savings, with 100 % as a dashed line.",
    "Date limite de paiement": "Payment due date",
    "Délai de paiement (jours)": "Payment deadline (days)",
    "Vide : pas de date limite. 0 : le jour de l'opération.": "Empty: no due date. 0: the day of the transaction.",
    "aucune": "none",
    "limite le {date}": "due {date}",
    "Impayée": "Unpaid",
    "À payer": "Due soon",
    "Impayée : « {label} » ({amount}), date limite le {date} ({when})": "Unpaid: “{label}” ({amount}), due {date} ({when})",
    "À payer : « {label} » ({amount}), date limite le {date} ({when})": "To pay: “{label}” ({amount}), due {date} ({when})",
    "Marquer l'opération comme pointée (payée)": "Mark the transaction as cleared (paid)",
    "Pointer": "Clear",
    "… et {n} autre(s)": "… and {n} more",
    "{n} opération(s) impayée(s), date limite dépassée : {amount}": "{n} unpaid transaction(s), past due date: {amount}",
    "{n} opération(s) à payer aujourd'hui : {amount}": "{n} transaction(s) to pay today: {amount}",
    "{n} opération(s) à payer dans les {days} jours : {amount}": "{n} transaction(s) to pay within {days} days: {amount}",
    "Une opération peut avoir une date limite de paiement (facultative ; une planification peut la poser sur les opérations qu'elle génère, en jours après leur date). Tant qu'elle n'est pas pointée, elle est signalée en orange quelques jours avant (délai réglé dans les options de l'intégration), puis en rouge comme impayée une fois la date limite dépassée. La pointer fait disparaître l'alerte.": "A transaction can have a payment due date (optional; a scheduled transaction can set it on the transactions it generates, as a number of days after their date). Until it is cleared, it is flagged in orange a few days before (delay set in the integration options), then in red as unpaid once the due date has passed. Clearing it removes the warning.",
    "Action": "Action",
    "Afficher les lignes déjà importées": "Show lines already imported",
    "Ajustement de solde": "Balance adjustment",
    "Ajuster le solde": "Adjust balance",
    "Analyse du fichier…": "Reading the file…",
    "Analyser le fichier": "Read the file",
    "Annuler cet import": "Undo this import",
    "Annuler cet import ? Les opérations qu'il a créées sont supprimées, celles qu'il a complétées retrouvent leur état d'avant.": "Undo this import? The transactions it created are deleted, the ones it completed go back to how they were.",
    "Automatique": "Automatic",
    "Choisir le fichier du relevé.": "Choose the statement file.",
    "Colonnes du fichier CSV": "CSV file columns",
    "Compléter l'opération du {date} : {label} ({gap})": "Complete the transaction of {date}: {label} ({gap})",
    "Complétées": "Completed",
    "Crédit": "Credit",
    "Crée une opération de l'écart (frais, intérêts, carte sans relevé…) pour que le solde pointé égale le solde saisi": "Creates a transaction for the difference (fees, interest, card without a statement…) so the cleared balance equals the balance entered",
    "Créer une opération": "Create a transaction",
    "Créer une opération « Ajustement de solde » de {amount}, pointée et datée d'aujourd'hui, pour que le solde pointé égale le solde saisi ?": "Create a “Balance adjustment” transaction of {amount}, cleared and dated today, so the cleared balance equals the balance entered?",
    "Créées": "Created",
    "Débit": "Debit",
    "Déjà importée": "Already imported",
    "Fichier du relevé": "Statement file",
    "Fichier lu : {name} (en choisir un autre pour le remplacer)": "File read: {name} (choose another one to replace it)",
    "Format": "Format",
    "Format de la date": "Date format",
    "Ignorer cette ligne": "Skip this line",
    "Import annulé : {deleted} opération(s) supprimée(s), {restored} remise(s) dans leur état d'avant.": "Import undone: {deleted} transaction(s) deleted, {restored} put back as they were.",
    "Import terminé : {created} opération(s) créée(s), {matched} complétée(s), {skipped} ignorée(s).": "Import done: {created} transaction(s) created, {matched} completed, {skipped} skipped.",
    "Importer": "Import",
    "Importer : {create} à créer, {match} à compléter": "Import: {create} to create, {match} to complete",
    "Importer un relevé dans « {account} »": "Import a statement into “{account}”",
    "Importer un relevé de la banque (CSV, OFX, CAMT.053, MT940, QIF)": "Import a bank statement (CSV, OFX, CAMT.053, MT940, QIF)",
    "Imports précédents de ce compte ({n})": "Previous imports into this account ({n})",
    "Importé le": "Imported on",
    "L'import se fait compte par compte : choisir un compte": "Imports are done one account at a time: choose an account",
    "Libellé (colonnes réunies)": "Description (columns joined)",
    "Libellé de la banque": "Bank description",
    "Libellé de la banque : {label}": "Bank description: {label}",
    "Lignes à sauter avant le tableau": "Lines to skip before the table",
    "Montant (signé)": "Amount (signed)",
    "Montant : une colonne signée, ou une colonne Débit et une colonne Crédit. Une colonne « Sens » (D/C, Af/Bij…) rend négatif un montant toujours positif.": "Amount: one signed column, or a Debit column and a Credit column. A “Direction” column (D/C, Af/Bij…) turns an always-positive amount negative.",
    "Première ligne = noms des colonnes": "First line = column names",
    "Relevé téléchargé sur le site de la banque : CSV, OFX/QFX, CAMT.053, MT940 ou QIF. Rien n'est enregistré avant « Importer ». Une ligne déjà importée est ignorée ; une ligne de même montant qu'une opération saisie à la main, à quelques jours près, la complète au lieu de créer un doublon.": "Statement downloaded from the bank's website: CSV, OFX/QFX, CAMT.053, MT940 or QIF. Nothing is saved before “Import”. A line already imported is skipped; a line with the same amount as a transaction entered by hand, a few days apart at most, completes it instead of creating a duplicate.",
    "Relire avec ces colonnes": "Read again with these columns",
    "Retenir cet écart pour les prochains imports": "Keep this window for the next imports",
    "Référence de la banque": "Bank reference",
    "Sens (débit / crédit)": "Direction (debit / credit)",
    "Solde du relevé au {date} : {statement} · solde pointé du compte après import : {after} · écart : {diff}": "Statement balance on {date}: {statement} · cleared balance of the account after import: {after} · difference: {diff}",
    "Séparateur": "Delimiter",
    "Séparateur décimal": "Decimal separator",
    "Tabulation": "Tab",
    "Tout ce relevé est déjà importé.": "This whole statement is already imported.",
    "Dans My Bank, absentes du relevé : {n} opération(s), total {total} (dont pointées ou rapprochées : {pointed})": "In My Bank, not in the statement: {n} transaction(s), total {total} (cleared or reconciled: {pointed})",
    "Opérations du compte du {first} au {last} qu'aucune ligne du fichier ne reconnaît : doublon saisi à la main, opération pointée avant son passage à la banque, montant mal saisi… Quand tout le relevé est déjà dans le compte, un écart de solde vient de là.": "Account transactions from {first} to {last} that no line of the file matches: a duplicate entered by hand, a transaction cleared before the bank posted it, a mistyped amount… When the whole statement is already in the account, a balance difference comes from here.",
    "importée depuis un autre relevé": "imported from another statement",
    "Aucune opération du compte entre le {first} et le {last} n'est absente du relevé.": "No account transaction between {first} and {last} is missing from the statement.",
    "Une opération saisie à la main de même montant, jusqu'à ce nombre de jours avant ou après la date de la banque, est prise pour la même opération.": "A transaction entered by hand with the same amount, up to this many days before or after the bank's date, is taken as the same transaction.",
    "d'après un libellé de banque identique déjà importé": "from an identical bank description already imported",
    "d'après un libellé de banque proche déjà importé": "from a similar bank description already imported",
    "d'après un tiers existant": "from an existing payee",
    "même jour": "same day",
    "nom donné par la banque (nouveau tiers)": "name given by the bank (new payee)",
    "point (12.50)": "dot (12.50)",
    "virgule (12,50)": "comma (12,50)",
    "{n} j d'écart": "{n} days apart",
    "{total} ligne(s) du {first} au {last} : {new} nouvelle(s), {match} déjà saisie(s) à la main, {duplicate} déjà importée(s).": "{total} line(s) from {first} to {last}: {new} new, {match} already entered by hand, {duplicate} already imported.",
    "Écart de dates : un nombre de jours entre 0 et 60.": "Date window: a number of days between 0 and 60.",
    "Écart de dates toléré (jours)": "Date window (days)",
    "Mémoriser": "Remember",
    "Ignorer (déjà importée)": "Skip (already imported)",
    "Créer quand même": "Create anyway",
    "Déjà importée depuis un autre fichier : {date} · {label}": "Already imported from another file: {date} · {label}",
    "Dont {n} déjà importée(s) depuis un autre fichier (même montant, date proche) : ignorée(s) sauf choix contraire.": "Including {n} already imported from another file (same amount, close date): skipped unless you choose otherwise.",
    "Fichier importé": "Imported file",
    "Opération dans My Bank": "Transaction in My Bank",
    "Libellé saisi": "Description entered",
    "Ventilée": "Split",
    "Mois précédent": "Previous month",
    "Commence le": "Starts on",
    "Finit le": "Ends on",
    "Mois": "Month",
    "Début des mois": "Month start",
    "Revenir à la règle générale pour ce mois": "Go back to the general rule for this month",
    "Fais commencer tes mois le jour de ta paie plutôt que le 1er. Budgets, soldes de fin de mois, listes et graphiques suivent.": "Start your months on payday instead of the 1st. Budgets, end-of-month balances, lists and charts follow.",
    "Chaque mois commence le": "Each month starts on day",
    "du mois précédent": "of the previous month",
    "du mois même": "of the month itself",
    "Paie en avance ou en retard ? Change la date de ce mois seulement :": "Paid early or late? Change the date of that month only:",
    "Changer une date redécoupe aussi le réalisé des budgets, mois passés compris. Aucune opération n'est modifiée.": "Changing a date also re-splits the actual amounts of budgets, past months included. No transaction is changed.",
    "Cette opération ouvre {month}.": "This transaction opens {month}.",
    "Faire commencer {month} à cette date": "Start {month} on this date",
    "Faire commencer {month} le {date} ? Le mois d'avant finira la veille. Budgets et totaux suivent ; aucune opération n'est modifiée.": "Start {month} on {date}? The month before will end the previous day. Budgets and totals follow; no transaction is changed.",
    "Faire commencer les mois un autre jour que le 1er (jour de paie)": "Start months on a day other than the 1st (payday)",
    "Aucun budget ne couvre le mois précédent.": "No budget covers the previous month.",
    "Le mois précédent est hors du budget.": "The previous month is outside the budget.",
    "Tout ce qui se passe sur un compte, avec le solde après chaque ligne.": "Everything that happens on an account, with the balance after each line.",
    "Choisis la période en haut : mois en cours, mois précédent, année, toutes les dates ou une plage de ton choix.": "Pick the period at the top: current month, previous month, year, all dates or a range of your choice.",
    "« Critères » filtre par tiers, rubrique, montant, texte… « Enregistrer par défaut » garde tes critères pour la prochaine fois.": "“Filters” narrows the list by payee, category, amount, text… “Save as default” keeps your filters for next time.",
    "« Rechercher dans tous les comptes » retrouve une opération sans savoir où elle est.": "“Search all accounts” finds a transaction when you don't know where it is.",
    "Coche plusieurs lignes (Maj+clic pour une plage), puis « Modifier la sélection… » : rubrique, classe, tiers ou état changent d'un coup.": "Tick several lines (Shift+click for a range), then “Edit selection…”: category, class, payee or status change in one go.",
    "Justificatif : ajoute un lien ou un fichier en modifiant l'opération, il s'ouvre ensuite avec 📎.": "Attachment: add a link or a file when editing the transaction, then open it with 📎.",
    "⬇ télécharge la liste affichée, pour un tableur.": "⬇ downloads the displayed list, for a spreadsheet.",
    "Importer un relevé": "Importing a statement",
    "Plutôt que tout saisir à la main : télécharge le relevé sur le site de ta banque (CSV, OFX, CAMT.053, MT940 ou QIF), puis « Importer » dans l'onglet Opérations.": "Instead of typing everything in: download the statement from your bank's website (CSV, OFX, CAMT.053, MT940 or QIF), then use “Import” in the Transactions tab.",
    "Un aperçu s'affiche d'abord : rien n'est enregistré tant que tu n'as pas validé.": "A preview comes first: nothing is saved until you confirm.",
    "Une opération déjà saisie à la main est reconnue et pointée, pas créée en double.": "A transaction you already entered by hand is recognised and cleared, not duplicated.",
    "Tiers et rubrique sont proposés d'après tes imports précédents. Corrige si besoin : la carte s'en souviendra.": "Payee and category are suggested from your previous imports. Correct them if needed: the card will remember.",
    "Réimporter un relevé ne crée pas de doublon, et un import s'annule depuis le même panneau. L'aperçu liste aussi les opérations absentes du relevé, pratique pour trouver un écart.": "Importing a statement again creates no duplicates, and an import can be undone from the same panel. The preview also lists transactions missing from the statement, handy for tracking down a gap.",
    "Comptes & soldes": "Accounts & balances",
    "Un compte a plusieurs soldes, selon ce que tu veux savoir :": "An account has several balances, depending on what you want to know:",
    "tout ce que tu as saisi, opérations à venir comprises.": "everything you entered, upcoming transactions included.",
    "ce qu'il restera au dernier jour du mois.": "what will be left on the last day of the month.",
    "pareil, en retirant ce qu'il reste à dépenser de ton budget et en ajoutant ce qu'il reste à recevoir.": "the same, minus what is left to spend in your budget and plus what is left to receive.",
    "ce que doit afficher le site de ta banque.": "what your bank's website should show.",
    "ce que confirment tes relevés.": "what your statements confirm.",
    "Les soldes affichés, leur ordre et celui mis en grand se choisissent en modifiant la carte dans le tableau de bord.": "Which balances are shown, their order and which one stands out are chosen by editing the card in the dashboard.",
    "Dans l'onglet Comptes : ▲ / ▼ range les comptes, et le compte par défaut est présélectionné partout.": "In the Accounts tab: ▲ / ▼ reorders the accounts, and the default account is preselected everywhere.",
    "Ta paie n'arrive pas le 1er ? Tes mois peuvent commencer le jour où elle tombe.": "Not paid on the 1st? Your months can start on the day you get paid.",
    "Toujours le même jour : bouton « Début des mois » (onglets Opérations et Budgets), puis choisis le jour. Avec le 25 du mois précédent, janvier va du 25 décembre au 24 janvier.": "Always the same day: “Month start” button (Transactions and Budgets tabs), then pick the day. With the 25th of the previous month, January runs from 25 December to 24 January.",
    "Un mois différent des autres : change sa date dans le même panneau, ou modifie l'opération de ta paie et clique sur « Faire commencer … à cette date ».": "One month unlike the others: change its date in the same panel, or edit your salary transaction and click “Start … on this date”.",
    "Retour en arrière : ↺ annule la date d'un mois, et le jour 1 remet les mois du calendrier.": "Going back: ↺ clears the date of a month, and day 1 restores calendar months.",
    "Budgets, soldes de fin de mois, listes et graphiques suivent aussitôt. Tes opérations ne changent pas, et l'échéancier garde ses dates. Le réglage vaut pour le profil affiché.": "Budgets, end-of-month balances, lists and charts follow at once. Your transactions don't change, and the schedule keeps its dates. The setting applies to the displayed profile.",
    "Saisie rapide": "Quick entry",
    "ajouter une opération en quelques secondes, depuis le téléphone.": "add a transaction in seconds, from your phone.",
    "Soldes d'un compte": "Account balances",
    "les soldes de ton choix, avec les alertes d'opérations à payer.": "the balances of your choice, with alerts for transactions to pay.",
    "Budget et respect du budget": "Budget and budget adherence",
    "où tu en es ce mois-ci ou le mois précédent, et la tendance mois par mois.": "where you stand this month or the previous one, and the month-by-month trend.",
    "où part l'argent, en barres ou en camembert : mois en cours, mois précédent ou plus long.": "where the money goes, as bars or a pie chart: current month, previous month or longer.",
    "Évolution du solde et échéances à venir": "Balance history and upcoming transactions",
    "le passé en courbe, les semaines ou mois qui viennent en barres.": "the past as a line, the coming weeks or months as bars.",
    "Petites cartes": "Small cards",
    "En plus de cette carte, d'autres plus petites se posent où tu veux : modifie ton tableau de bord, « Ajouter une carte », puis cherche « My Bank ».": "Besides this card, smaller ones can go wherever you like: edit your dashboard, “Add card”, then search for “My Bank”.",
    "Chacune se règle dans son éditeur : compte, période, champs affichés…": "Each one is set up in its editor: account, period, displayed fields…",
    "Accès & capteurs": "Access & sensors",
    "Dans Paramètres → Appareils et services → My Bank → Configurer (réservé aux administrateurs) :": "In Settings → Devices & services → My Bank → Configure (administrators only):",
    "Choisis qui voit tes comptes : aucun accès, lecture seule, ou lecture et écriture, utilisateur par utilisateur.": "Choose who sees your accounts: no access, read only, or read and write, user by user.",
    "Publie le solde d'un compte comme capteur si tu en as besoin dans une automatisation. Attention : un capteur est visible par tous les utilisateurs de Home Assistant.": "Publish an account's balance as a sensor if you need it in an automation. Careful: a sensor is visible to every Home Assistant user.",
    "Règle combien de jours avant une date limite de paiement tu veux être prévenu.": "Set how many days before a payment due date you want to be warned.",
    "Pour aller plus vite, tu peux aussi importer le relevé de ta banque (voir « Importer un relevé »).": "To go faster, you can also import your bank statement (see “Importing a statement”).",
    "Il montre toutes les opérations pas encore rapprochées, quelle que soit leur date.": "It shows every transaction not yet reconciled, whatever its date.",
    "Une ligne en rouge a sans doute été saisie dans le mauvais sens : une recette à la place d'une dépense, ou l'inverse.": "A line in red was probably entered the wrong way round: income instead of an expense, or the reverse.",
    "L'écart reste inexpliqué (frais, intérêts…) ? « Ajuster le solde » crée une opération de ce montant.": "Gap still unexplained (fees, interest…)? “Adjust balance” creates a transaction for that amount.",
    "« Saisie automatique » inscrit les opérations à l'avance, un nombre de jours avant le 1er du mois que tu choisis.": "“Automatic entry” enters transactions ahead of time, a number of days before the 1st of the month that you choose.",
    "La liste se regroupe par rubrique et se filtre par compte, rubrique, tiers ou texte.": "The list can be grouped by category and filtered by account, category, payee or text.",
    "⇉ recopie un montant sur les mois suivants ; « Auto » remplit la ligne d'après ton échéancier.": "⇉ copies an amount to the following months; “Auto” fills the line from your schedule.",
    "Suis un mois, une plage de mois ou tout le budget ; le « i » d'une rubrique montre ses opérations.": "Track one month, a range of months or the whole budget; the “i” next to a category shows its transactions.",
    "« Copier » reprend un budget pour l'année suivante.": "“Copy” carries a budget over to the next year.",
    "Tes mois ne commencent pas le 1er ? Voir « Début des mois ».": "Your months don't start on the 1st? See “Month start”.",
    "Affichage": "Display",
    "Barres": "Bars",
    "Camembert": "Pie chart",
    "Autres": "Others",
    "Regrouper dans « Autres » les rubriques sous (% du total)": "Group into “Others” the categories below (% of total)",
    "{n} % si le champ est vide ; 0 pour ne rien regrouper. Le détail s'affiche au survol de la section « Autres ».": "{n}% if left empty; 0 to group nothing. Hover over the “Others” slice to see the details.",
  },
  de: {
    "Aucune opération planifiée ne correspond aux filtres.": "Keine geplante Buchung entspricht den Filtern.",
    "Auto": "Auto",
    "Copier le budget « {name} »": "Budget „{name}“ kopieren",
    "Le nouveau budget reprend le compte et les montants prévus de « {name} », décalés sur ses propres mois.": "Das neue Budget übernimmt Konto und geplante Beträge von „{name}“, verschoben auf seine eigenen Monate.",
    "Le rapprochement se fait compte par compte : choisir un compte": "Der Abgleich erfolgt Konto für Konto: ein Konto wählen",
    "Libellé ou notes": "Bezeichnung oder Notizen",
    "Nouveau budget": "Neues Budget",
    "Ordonner par ordre alphabétique": "Alphabetisch sortieren",
    "Ordre alphabétique ; ▲ / ▼ pour choisir un autre ordre, repris dans toutes les listes de comptes.": "Alphabetische Reihenfolge; ▲ / ▼ für eine andere Reihenfolge, die in allen Kontolisten gilt.",
    "Ordre personnalisé (▲ / ▼), repris dans toutes les listes de comptes.": "Eigene Reihenfolge (▲ / ▼), gilt in allen Kontolisten.",
    "Paramètres du budget « {name} »": "Einstellungen des Budgets „{name}“",
    "Rechercher dans tous les comptes": "In allen Konten suchen",
    "Regrouper par rubrique": "Nach Kategorie gruppieren",
    "Remettre les comptes dans l'ordre alphabétique ?": "Konten wieder alphabetisch sortieren?",
    "Remplacer les montants saisis de « {name} » par ceux de l'échéancier ?": "Die eingegebenen Beträge von „{name}“ durch die der geplanten Buchungen ersetzen?",
    "Remplir la ligne avec les montants des opérations planifiées de cette rubrique, mois par mois ({labels})": "Die Zeile Monat für Monat mit den Beträgen der geplanten Buchungen dieser Kategorie füllen ({labels})",
    "Réinitialiser": "Zurücksetzen",
    "Saisie des montants": "Beträge erfassen",
    "Tous les comptes": "Alle Konten",
    "Tous les comptes ({n}) · solde après chaque ligne : celui de son compte": "Alle Konten ({n}) · Saldo nach jeder Zeile: der ihres eigenen Kontos",
    "Tous les tiers": "Alle Empfänger",
    "Un budget suit un compte : après la création, la saisie des montants prévus par rubrique et par mois s'ouvre.": "Ein Budget gehört zu einem Konto: nach dem Anlegen öffnet sich die Erfassung der geplanten Beträge pro Kategorie und Monat.",
    "tous-les-comptes": "alle-konten",
    "{n} planification(s) sur {total}": "{n} geplante Buchung(en) von {total}",
    "Profil": "Profil",
    "Profils": "Profile",
    "Celui affiché dans la carte principale": "Das in der Hauptkarte angezeigte",
    "Tous les comptes du profil affiché dans la carte principale.": "Alle Konten des in der Hauptkarte angezeigten Profils.",
    "Les comptes choisis appartiennent à plusieurs profils : modifier la carte pour choisir un seul profil.": "Die gewählten Konten gehören zu mehreren Profilen: die Karte bearbeiten und ein einziges Profil wählen.",
    "Un profil regroupe ses propres comptes, rubriques, classes et tiers : par exemple un par personne du foyer. Ce n'est pas une protection : toute personne qui a accès à My Bank peut passer d'un profil à l'autre.": "Ein Profil fasst eigene Konten, Kategorien, Klassen und Empfänger zusammen: zum Beispiel eines pro Person im Haushalt. Es ist kein Schutz: Wer Zugriff auf My Bank hat, kann zwischen den Profilen wechseln.",
    "Créer ou renommer un profil : Paramètres → Appareils et services → My Bank → Configurer.": "Ein Profil erstellen oder umbenennen: Einstellungen → Geräte & Dienste → My Bank → Konfigurieren.",
    "Dès deux profils, les boutons en haut de cette carte changent le profil affiché ; ce navigateur retient le choix.": "Ab zwei Profilen wechseln die Schaltflächen oben in dieser Karte das angezeigte Profil; dieser Browser merkt sich die Wahl.",
    "Ce que tu crées ici (compte, rubrique, classe, tiers) va dans le profil affiché ; opérations, planifications et budgets suivent leur compte.": "Was du hier anlegst (Konto, Kategorie, Klasse, Empfänger), gehört zum angezeigten Profil; Buchungen, Daueraufträge und Budgets folgen ihrem Konto.",
    "Un virement ne relie que deux comptes du même profil. Modes de règlement et partages sont communs à tous les profils.": "Eine Überweisung verbindet nur zwei Konten desselben Profils. Zahlungsarten und geteilte Ausgaben gelten für alle Profile.",
    "Petites cartes : réglées sur un compte ou un profil, elles le gardent ; sinon elles suivent le profil affiché ici.": "Kleine Karten: auf ein Konto oder ein Profil eingestellt, behalten sie es; sonst folgen sie dem hier angezeigten Profil.",
    "Supprimer un profil et toutes ses données : même écran Configurer, « Supprimer un profil », avec deux confirmations.": "Ein Profil mit allen Daten löschen: gleicher Bildschirm Konfigurieren, „Ein Profil löschen“, mit zwei Bestätigungen.",
    "Mois en cours et à venir": "Aktueller Monat und künftige",
    "Mois en cours strict": "Nur aktueller Monat",
    "Solde prévisionnel total :": "Voraussichtlicher Gesamtsaldo:",
    "Solde prévisionnel fin de mois :": "Voraussichtlicher Saldo zum Monatsende:",
    "Solde prévisionnel fin de mois": "Voraussichtlicher Saldo zum Monatsende",
    "Solde (budget inclus)": "Saldo (inkl. Budget)",
    "Aucun budget en cours sur ce compte.": "Kein laufendes Budget für dieses Konto.",
    "Mettre ce solde en avant (plus grand)": "Diesen Saldo hervorheben (größer)",
    "Emphase": "Hervorheben",
    "Monter": "Nach oben",
    "Descendre": "Nach unten",
    "Soldes du bandeau du volet « Opérations » (coche ceux à afficher, range-les avec les flèches, mets-en un ou plusieurs en emphase) :": "Salden im Banner des Bereichs „Buchungen“ (anzuzeigende anhaken, mit den Pfeilen ordnen, einen oder mehrere hervorheben):",
    "Soldes affichés :": "Angezeigte Salden:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en grand.": "Ordne die Salden mit den Pfeilen; ein hervorgehobener Saldo wird groß angezeigt.",
    "Soldes du bandeau au-dessus de la liste :": "Salden im Banner über der Liste:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en plus grand.": "Ordne die Salden mit den Pfeilen; ein hervorgehobener Saldo wird größer angezeigt.",
    "Solde (budget inclus) :": "Saldo (inkl. Budget):",
    "Solde prévisionnel fin de mois, plus ce qui reste à réaliser du budget du mois en cours (prévu non encore réalisé, rubrique par rubrique ; les dépassements sont déjà dans le solde)": "Voraussichtlicher Saldo zum Monatsende, zuzüglich des noch offenen Budgets des laufenden Monats (geplant, aber noch nicht angefallen, je Kategorie; Überschreitungen sind bereits im Saldo)",
    "Sous-rubriques": "Unterkategorien",
    "Avec une rubrique choisie : cochée, la liste montre aussi les opérations de ses sous-rubriques, à tous les niveaux ; décochée, seulement celles rattachées directement à la rubrique. Le total ne compte que la part de ces rubriques dans les opérations ventilées.": "Bei gewählter Kategorie: angehakt zeigt die Liste auch die Buchungen ihrer Unterkategorien auf allen Ebenen; nicht angehakt nur die direkt der Kategorie zugeordneten. Die Summe zählt bei aufgeteilten Buchungen nur den Anteil dieser Kategorien.",
    "My Bank — opérations": "My Bank — Buchungen",
    "Le volet Opérations de la carte principale seul : liste, critères, pointage, rapprochement, saisie.": "Nur der Bereich Buchungen der Hauptkarte: Liste, Filter, Abhaken, Abstimmung, Erfassung.",
    "Opérations et échéances à venir": "Anstehende Buchungen und Ausführungen",
    "Opérations saisies": "Erfasste Buchungen",
    "Échéances pas encore saisies": "Noch nicht erfasste Ausführungen",
    "Solde de la période": "Saldo des Zeitraums",
    "Recettes (vert) au-dessus de l'axe, dépenses (rouge) en dessous ; teinte claire = échéance pas encore saisie. Le montant affiché est le solde de la période.": "Einnahmen (grün) über der Achse, Ausgaben (rot) darunter; heller Farbton = noch nicht erfasste Ausführung. Der angezeigte Betrag ist der Saldo des Zeitraums.",
    "Opérations déjà saisies et échéances pas encore saisies à venir, par semaine ou par mois, comptes et horizon réglables.": "Anstehende erfasste Buchungen und noch nicht erfasste Ausführungen, pro Woche oder Monat; Konten und Zeitraum einstellbar.",
    "Replié à l'affichage au niveau (1 = rubriques racines seules ; vide = dernier état choisi)": "Beim Anzeigen eingeklappt auf Ebene (1 = nur Hauptkategorien; leer = zuletzt gewählter Zustand)",
    " · encore {n} échéances": " · noch {n}",
    "(a payé {paid}, le moins du groupe)": "(hat {paid} bezahlt, am wenigsten in der Gruppe)",
    "(archivé)": "(archiviert)",
    "(clos)": "(geschlossen)",
    "(inactif)": "(inaktiv)",
    "(inactive)|classe": "(inaktiv)",
    "(inactive)|rubrique": "(inaktiv)",
    "(le solde initial reste sur ce compte)": "(der Anfangssaldo bleibt auf diesem Konto)",
    "(part de la rubrique)": "(Anteil der Kategorie)",
    "(rattachées directement, pas celles des sous-éléments)": "(direkt zugeordnet, nicht die der Unterelemente)",
    "(sans fin : prochaines échéances)": "(ohne Ende: nächste Ausführungen)",
    "(à un centime près)": "(auf den Cent genau)",
    ", {n} échéances": ", {n} Ausführungen",
    "12 derniers mois": "Letzte 12 Monate",
    "12 prochains mois": "Nächste 12 Monate",
    "2 prochaines semaines": "Nächste 2 Wochen",
    "3 derniers mois": "Letzte 3 Monate",
    "3 prochains mois": "Nächste 3 Monate",
    "4 prochaines semaines": "Nächste 4 Wochen",
    "6 derniers mois": "Letzte 6 Monate",
    "6 prochains mois": "Nächste 6 Monate",
    "8 prochaines semaines": "Nächste 8 Wochen",
    "A payé des dépenses : ne peut pas être retiré": "Hat Ausgaben bezahlt: kann nicht entfernt werden",
    "Abandonner la saisie en cours ?": "Aktuelle Eingabe verwerfen?",
    "Abandonner les montants saisis non enregistrés ?": "Nicht gespeicherte Beträge verwerfen?",
    "Actif": "Aktiv",
    "Active": "Aktiv",
    "À partir du": "Ab dem",
    "Active|classe": "Aktiv",
    "Active|rubrique": "Aktiv",
    "Adresse": "Adresse",
    "Afficher aussi les rubriques hors budget (réalisé sans prévu)": "Auch nicht budgetierte Kategorien anzeigen (Ist ohne Plan)",
    "Ajouter": "Hinzufügen",
    "Ajouter la dépense": "Ausgabe hinzufügen",
    "Ajouter un sous-élément": "Unterelement hinzufügen",
    "Ajouter une note": "Notiz hinzufügen",
    "Annuler": "Abbrechen",
    "Année en cours": "Aktuelles Jahr",
    "Antérieure": "Vor Beginn",
    "Après N échéances": "Nach N Ausführungen",
    "Archivé": "Archiviert",
    "Attention : « {target} » est de type {targetKind}, « {name} » de type {kind} (les suivis de budget changent).": "Achtung: „{target}“ ist vom Typ {targetKind}, „{name}“ vom Typ {kind} (die Budgetauswertung ändert sich).",
    "Au": "Bis",
    "Aucun": "Keiner",
    "Aucun budget ne couvre le mois en cours.": "Kein Budget deckt den aktuellen Monat ab.",
    "Aucun budget. Un budget suit un compte : montants prévus par rubrique et par mois, puis réalisé et écarts.": "Kein Budget. Ein Budget gehört zu einem Konto: geplante Beträge je Kategorie und Monat, dann Ist-Werte und Abweichungen.",
    "Aucun compte partagé en cours. Un compte partagé réunit les dépenses communes d'un groupe (vacances…) pour les équilibrer.": "Kein offenes geteiltes Konto. Ein geteiltes Konto sammelt die gemeinsamen Ausgaben einer Gruppe (Urlaub…), um sie auszugleichen.",
    "Aucun compte sélectionné.": "Kein Konto ausgewählt.",
    "Aucun compte.": "Kein Konto.",
    "Aucun compte. Crée d'abord un compte dans l'onglet « Comptes ».": "Kein Konto. Lege zuerst ein Konto im Reiter „Konten“ an.",
    "Aucun mois du budget dans cette période.": "Kein Budgetmonat in diesem Zeitraum.",
    "Aucun montant prévu ni réalisé.": "Keine geplanten oder tatsächlichen Beträge.",
    "Aucun réglage : la carte affiche tous les comptes partagés.": "Keine Einstellungen: Die Karte zeigt alle geteilten Konten.",
    "Aucun élément.": "Keine Einträge.",
    "Aucune dépense pour l'instant.": "Noch keine Ausgaben.",
    "Aucune dépense sur cette période.": "Keine Ausgabe in diesem Zeitraum.",
    "Aucune opération ne correspond aux critères.": "Keine Buchung entspricht den Filtern.",
    "Aucune opération planifiée.": "Kein Dauerauftrag.",
    "Aucune opération sur cette période.": "Keine Buchungen in diesem Zeitraum.",
    "Aucune échéance dans les 30 prochains jours.": "In den nächsten 30 Tagen ist nichts fällig.",
    "Autre": "Sonstiges",
    "Autre compte": "Anderes Konto",
    "Dépenses de la période choisie, rubrique par rubrique, en barres ou en camembert.": "Ausgaben im gewählten Zeitraum, Kategorie für Kategorie, als Balken oder Kreisdiagramm.",
    "Budget": "Budget",
    "Budget introuvable.": "Budget nicht gefunden.",
    "Budget « {name} »": "Budget „{name}“",
    "Budgets": "Budgets",
    "Carte": "Karte",
    "Celui qui couvre le mois en cours": "Das für den aktuellen Monat",
    "Champs affichés (le montant l'est toujours) :": "Angezeigte Felder (der Betrag immer):",
    "Changer une date décale les suivantes": "Datumsänderung verschiebt die folgenden",
    "Chaque participant doit avoir un nom.": "Jeder Teilnehmer braucht einen Namen.",
    "Chaque échéance doit avoir un montant positif (le sens est celui de l'opération planifiée).": "Jede Ausführung braucht einen positiven Betrag (die Richtung ist die des Dauerauftrags).",
    "Chargement…": "Wird geladen…",
    "Choisir l'autre compte du virement.": "Das andere Konto der Umbuchung auswählen.",
    "Choisir l'élément qui reçoit les opérations.": "Das Ziel für die Buchungen auswählen.",
    "Choisir un fichier pour le justificatif, ou choisir « Aucun ».": "Eine Datei für den Beleg wählen, oder „Keiner“ wählen.",
    "Classe": "Klasse",
    "Classes": "Klassen",
    "Clôturer et équilibrer": "Abschließen und ausgleichen",
    "Clôturer « {name} » ? Les dépenses seront figées et les remboursements définitifs (le compte pourra être rouvert).": "„{name}“ abschließen? Die Ausgaben werden eingefroren und die Rückzahlungen endgültig (das Konto kann wieder geöffnet werden).",
    "Clôturé le {date}": "Abgeschlossen am {date}",
    "Clôturés": "Abgeschlossen",
    "Code postal": "Postleitzahl",
    "Compte": "Konto",
    "Compte clos": "Konto geschlossen",
    "Votre compte Home Assistant n'a pas accès à My Bank.": "Ihr Home-Assistant-Konto hat keinen Zugriff auf My Bank.",
    "Action refusée : votre compte Home Assistant n'a pas les droits nécessaires sur My Bank.": "Aktion verweigert: Ihr Home-Assistant-Konto hat nicht die nötigen Rechte für My Bank.",
    "Compte introuvable.": "Konto nicht gefunden.",
    "Compte par défaut": "Standardkonto",
    "Devise": "Währung",
    "Code ISO 4217 sur 3 lettres (EUR, USD, GBP…). Celle de Home Assistant par défaut pour un nouveau compte.": "ISO-4217-Code, 3 Buchstaben (EUR, USD, GBP…). Standardmäßig die Währung von Home Assistant für ein neues Konto.",
    "Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.": "Die ausgewählten Konten haben nicht alle dieselbe Währung: für diese Karte Konten in nur einer Währung wählen.",
    "Choisis des comptes dans une seule devise : des comptes de devises différentes ne peuvent pas être additionnés sur cette carte.": "Wähle Konten in nur einer Währung: Konten mit unterschiedlichen Währungen können auf dieser Karte nicht addiert werden.",
    "Préselectionné partout où un compte se choisit. Un seul compte à la fois ; le cocher ici décoche l'ancien.": "Wird überall vorausgewählt, wo ein Konto gewählt wird. Nur eines gleichzeitig; dieses hier ankreuzen hebt das vorherige auf.",
    "Compte partagé": "Geteiltes Konto",
    "Comptes": "Konten",
    "Comptes affichés": "Angezeigte Konten",
    "Comptes partagés": "Geteilte Konten",
    "Comptes pris en compte": "Berücksichtigte Konten",
    "Comptes, opérations (pointage, ventilation, virements), échéancier, budgets, rubriques, classes et tiers — via My Bank API.": "Konten, Buchungen (Abgleich, Aufteilung, Umbuchungen), Daueraufträge, Budgets, Kategorien, Klassen und Empfänger — über My Bank API.",
    "Copier": "Kopieren",
    "Courant": "Girokonto",
    "Courses, restaurant…": "Einkäufe, Restaurant…",
    "Critères": "Filter",
    "Critères ({n})": "Filter ({n})",
    "Critères de recherche": "Suchkriterien",
    "Créer": "Anlegen",
    "Créer et enchaîner": "Anlegen und weiter",
    "Créer et fermer": "Anlegen und schließen",
    "Date": "Datum",
    "Date du solde initial": "Datum des Anfangssaldos",
    "Dates de la règle": "Daten laut Regel",
    "Dernière échéance au plus tard le": "Letzte Ausführung spätestens am",
    "Dernière échéance dans les {n} jours": "Letzte Ausführung innerhalb von {n} Tagen",
    "Deux participants portent le même nom.": "Zwei Teilnehmer haben denselben Namen.",
    "Du": "Von",
    "Du début du budget au mois en cours": "Vom Budgetbeginn bis zum aktuellen Monat",
    "Dé-rapprocher cette opération (elle reste pointée) ?": "Abstimmung dieser Buchung aufheben (sie bleibt abgeglichen)?",
    "Dé-rapprocher et dé-pointer cette opération ?": "Abstimmung und Abgleich dieser Buchung aufheben?",
    "Dépense": "Ausgabe",
    "Dépense de {amount} enregistrée{who} ({account}, {date}).": "Ausgabe über {amount} gespeichert{who} ({account}, {date}).",
    "Dépenses": "Ausgaben",
    "Dépenses ({n})": "Ausgaben ({n})",
    "Dépenses communes d'un groupe : qui paie la prochaine, qui doit combien à qui à la clôture.": "Gemeinsame Ausgaben einer Gruppe: wer als Nächstes zahlt, wer wem beim Abschluss wie viel schuldet.",
    "Dépenses par rubrique": "Ausgaben nach Kategorie",
    "Déplacer": "Verschieben",
    "Déplacer les {count} opération(s) de « {name} » vers « {target} » ?": "Die {count} Buchung(en) von „{name}“ nach „{target}“ verschieben?",
    "Déplacer les {count} opération(s) de « {name} »{hint}, et ses planifications, vers :": "Die {count} Buchung(en) von „{name}“{hint} und die zugehörigen Daueraufträge verschieben nach:",
    "Déplacer ses opérations vers…": "Buchungen verschieben nach…",
    "Déplier (montants sous-rubriques comprises)": "Aufklappen (Beträge inkl. Unterkategorien)",
    "E-mail": "E-Mail",
    "Effacer": "Leeren",
    "En cours": "Offen",
    "Enregistrer": "Speichern",
    "Enregistrer la grille": "Tabelle speichern",
    "Enregistrer par défaut": "Als Standard speichern",
    "Espèces": "Bargeld",
    "Fermer": "Schließen",
    "Fichier": "Datei",
    "Fichier actuel : {name} (choisir un autre fichier le remplace)": "Aktuelle Datei: {name} (eine andere Datei wählen ersetzt sie)",
    "Fin": "Ende",
    "Historique du solde d'un ou plusieurs comptes (ligne), période réglable.": "Verlauf des Kontostands eines oder mehrerer Konten (Liniendiagramm), einstellbarer Zeitraum.",
    "Horizon": "Zeithorizont",
    "Il faut au moins deux participants.": "Es braucht mindestens zwei Teilnehmer.",
    "Inactive : rien ne sera inscrit": "Inaktiv: es wird nichts gebucht",
    "Inclure les opérations rapprochées (les soldes rapprochés des deux comptes changent)": "Abgestimmte Buchungen einschließen (die abgestimmten Salden beider Konten ändern sich)",
    "Indifférent": "Egal",
    "Indiquer la première échéance et la fin": "Erste Ausführung und Ende angeben",
    "Indiquer un lien pour le justificatif, ou choisir « Aucun ».": "Einen Link für den Beleg angeben, oder „Keiner“ wählen.",
    "Jamais": "Nie",
    "Jours d'anticipation": "Tage im Voraus",
    "Jusqu'à la fin du mois précédent": "Bis Ende des Vormonats",
    "Justificatif": "Beleg",
    "L'échéancier « {label} » arrive à terme : dernière échéance le {date} ({when})": "Der Ratenplan „{label}“ läuft aus: letzte Rate am {date} ({when})",
    "La planification a été enregistrée : vérifier ses montants (Échéances).": "Der Dauerauftrag wurde gespeichert: Beträge prüfen (Ausführungen).",
    "La planification a été enregistrée mais laissée inactive : vérifier ses montants (Échéances) puis la réactiver.": "Der Dauerauftrag wurde gespeichert, bleibt aber inaktiv: Beträge prüfen (Ausführungen) und ihn wieder aktivieren.",
    "La planification « {label} » arrive à terme : dernière échéance le {date} ({when})": "Der Dauerauftrag „{label}“ läuft aus: letzte Ausführung am {date} ({when})",
    "Le fichier dépasse {n} Mio.": "Die Datei überschreitet {n} MiB.",
    "Le mois en cours est hors du budget.": "Der aktuelle Monat liegt außerhalb des Budgets.",
    "Libellé": "Buchungstext",
    "Libellé / notes": "Text / Notizen",
    "Lien": "Link",
    "Ligne": "Zeile",
    "Masquer cette alerte": "Diesen Hinweis ausblenden",
    "Mobile": "Mobil",
    "Mode": "Modus",
    "Mode de règlement": "Zahlungsart",
    "Modifier": "Bearbeiten",
    "Modifier l'opération": "Buchung bearbeiten",
    "Moins de champs": "Weniger Felder",
    "Mois en cours": "Aktueller Monat",
    "Montant": "Betrag",
    "Montant invalide (saisir un montant positif ; le type indique le sens).": "Ungültiger Betrag (positiven Betrag eingeben; die Art bestimmt die Richtung).",
    "Montant invalide (saisir un montant positif).": "Ungültiger Betrag (positiven Betrag eingeben).",
    "Montant invalide : « {value} »": "Ungültiger Betrag: „{value}“",
    "Montant max.": "Höchstbetrag",
    "Montant min.": "Mindestbetrag",
    "Montants et dates par échéance": "Beträge und Daten je Ausführung",
    "Montants positifs (le type donne le sens) ; ⇓ recopie un montant sur les échéances suivantes. Une date changée (trou dans l'échéancier, report) ne suit plus la règle ; « Dates de la règle » les rétablit toutes. Les échéances déjà saisies ne se modifient pas ici.": "Positive Beträge (die Art bestimmt die Richtung); ⇓ überträgt einen Betrag auf die folgenden Ausführungen. Ein geändertes Datum (Lücke im Plan, Verschiebung) folgt nicht mehr der Regel; „Daten laut Regel“ stellt alle wieder her. Bereits gebuchte Ausführungen lassen sich hier nicht ändern.",
    "Montants positifs, dans le sens de la rubrique (300 = 300 € de dépense prévus). ⇉ recopie le dernier montant saisi de la ligne sur les mois suivants. Une rubrique repliée (▸) affiche ses montants sous-rubriques comprises. Les lignes en majuscules totalisent chaque type ; « Total … » totalise une rubrique mère et ses sous-rubriques.": "Positive Beträge in Richtung der Kategorie (300 = 300 € geplante Ausgaben). ⇉ überträgt den letzten Betrag der Zeile auf die folgenden Monate. Eine zugeklappte Kategorie (▸) zeigt ihre Beträge inkl. Unterkategorien. Zeilen in Großbuchstaben summieren je Art; „Summe …“ summiert eine übergeordnete Kategorie mit ihren Unterkategorien.",
    "My Bank": "My Bank",
    "My Bank — budget": "My Bank — Budget",
    "My Bank — comptes partagés": "My Bank — geteilte Konten",
    "My Bank — dépenses par rubrique": "My Bank — Ausgaben nach Kategorie",
    "My Bank — saisie rapide": "My Bank — Schnellerfassung",
    "My Bank — soldes d'un compte": "My Bank — Kontosalden",
    "My Bank — échéances à venir": "My Bank — anstehende Ausführungen",
    "My Bank — évolution du solde": "My Bank — Kontostandsverlauf",
    "Ne rien saisir d'office avant le": "Vor diesem Datum nichts automatisch buchen",
    "Niveaux de rubriques affichés (1 = rubriques racines)": "Angezeigte Kategorieebenen (1 = oberste Kategorien)",
    "Nom": "Name",
    "Nom abrégé": "Kurzname",
    "Nom du nouveau budget": "Name des neuen Budgets",
    "Nombre d'échéances": "Anzahl der Ausführungen",
    "Nombre de mois": "Anzahl Monate",
    "Non": "Nein",
    "Non pointée": "Nicht abgeglichen",
    "Non rapprochée": "Nicht abgestimmt",
    "Notes": "Notizen",
    "Nouvelle opération": "Neue Buchung",
    "Numéro": "Nummer",
    "N°": "Nr.",
    "N° de chèque": "Schecknummer",
    "Opération": "Buchung",
    "Opération planifiée": "Dauerauftrag",
    "Opérations": "Buchungen",
    "Opérations planifiées": "Daueraufträge",
    "Oui": "Ja",
    "Ouvrir le justificatif": "Beleg öffnen",
    "Par défaut : le tiers": "Standard: der Empfänger",
    "Parent": "Übergeordnet",
    "Part": "Anteil",
    "Partages": "Geteilte Ausgaben",
    "Participant": "Teilnehmer",
    "Participants": "Teilnehmer",
    "Participants (toi compris), au moins deux": "Teilnehmer (du eingeschlossen), mindestens zwei",
    "Payé": "Bezahlt",
    "Payé par": "Bezahlt von",
    "Personne ne doit rien : chacun a payé sa part.": "Niemand schuldet etwas: Jeder hat seinen Anteil bezahlt.",
    "Plage de dates…": "Zeitraum…",
    "Plage de mois…": "Monatsbereich…",
    "Pointé": "Abgeglichen",
    "Pointée": "Abgeglichen",
    "Pointée / rapprochée": "Abgeglichen / abgestimmt",
    "Pour équilibrer si l'on clôturait maintenant": "Ausgleich bei sofortigem Abschluss",
    "Premier compte": "Erstes Konto",
    "Premier mois": "Erster Monat",
    "Première échéance": "Erste Ausführung",
    "Première échéance le {date} (montant variable, voir la grille), {freq}": "Erste Ausführung am {date} (variabler Betrag, siehe Tabelle), {freq}",
    "{base}, dernière échéance le {date}": "{base}, letzte Ausführung am {date}",
    "Première échéance le {date} d'un montant de {amount}, {freq}": "Erste Ausführung am {date} über {amount}, {freq}",
    "Prochaine dépense :": "Nächste Ausgabe:",
    "Prochaine dépense : {name}.": "Nächste Ausgabe: {name}.",
    "Prénom": "Vorname",
    "Prévu": "Geplant",
    "Période": "Zeitraum",
    "Périodique (montant fixe)": "Periodisch (fester Betrag)",
    "Rafraîchir la liste selon les critères sélectionnés": "Liste gemäß den gewählten Filtern aktualisieren",
    "Rapprochement": "Abstimmung",
    "Rapproché": "Abgestimmt",
    "Rapproché :": "Abgestimmt:",
    "Rapprochée": "Abgestimmt",
    "Sélection multiple": "Mehrfachauswahl",
    "Tout sélectionner": "Alle auswählen",
    "Tout désélectionner": "Alle abwählen",
    "Modifier la sélection…": "Auswahl bearbeiten…",
    "1 opération sélectionnée": "1 Buchung ausgewählt",
    "{n} opérations sélectionnées": "{n} Buchungen ausgewählt",
    "Ne pas modifier": "Nicht ändern",
    "— Aucune —": "— Keine —",
    "Vider le tiers (laisser le champ ci-dessus vide)": "Zahlungsempfänger leeren (das Feld oben leer lassen)",
    "Appliquer à {n} opération(s)": "Auf {n} Buchung(en) anwenden",
    "Choisir au moins un champ à modifier (rubrique, classe, tiers ou état).": "Mindestens ein zu änderndes Feld wählen (Rubrik, Klasse, Zahlungsempfänger oder Status).",
    "{n} opération(s) rapprochée(s) dans la sélection : les dé-rapprocher ?": "{n} abgestimmte Buchung(en) in der Auswahl: Abstimmung aufheben?",
    "La date « Du » doit être antérieure ou égale à la date « Au ».": "Das Datum „Von“ muss vor dem oder am Datum „Bis“ liegen.",
    "{n} opération(s) ventilée(s) ignorée(s) pour la rubrique/classe (le tiers a quand même été appliqué).": "{n} aufgeteilte Buchung(en) für Rubrik/Klasse übersprungen (der Zahlungsempfänger wurde trotzdem angewendet).",
    "Recette": "Einnahme",
    "Recette de {amount} enregistrée{who} ({account}, {date}).": "Einnahme über {amount} gespeichert{who} ({account}, {date}).",
    "Recettes": "Einnahmen",
    "Rechercher…": "Suchen…",
    "Recopier ce montant sur les échéances suivantes": "Diesen Betrag auf die folgenden Ausführungen übertragen",
    "Recopier le dernier montant saisi sur les mois suivants": "Den zuletzt eingegebenen Betrag auf die folgenden Monate übertragen",
    "Remarque": "Bemerkung",
    "Remboursements à faire": "Fällige Rückzahlungen",
    "Replier": "Zuklappen",
    "Reste à ventiler : {n}": "Noch aufzuteilen: {n}",
    "Retirer": "Entfernen",
    "Retirer la ligne": "Zeile entfernen",
    "Retour": "Zurück",
    "Rien de prévu ce mois-ci.": "Für diesen Monat ist nichts geplant.",
    "Rien de prévu sur la période.": "Für den Zeitraum ist nichts geplant.",
    "Rouvrir": "Wieder öffnen",
    "Rubrique": "Kategorie",
    "Rubrique par défaut": "Standardkategorie",
    "Rubrique racine ; hérité sinon.": "Oberste Kategorie; sonst geerbt.",
    "Rubriques": "Kategorien",
    "Réalisation": "Fortschritt",
    "Réalisé": "Ist",
    "Réalisé / prévu et barres de réalisation par rubrique, niveaux réglables.": "Ist / Plan und Fortschrittsbalken je Kategorie, einstellbare Ebenen.",
    "Réinitialiser les critères": "Filter zurücksetzen",
    "Réinitialiser vue par défaut": "Standardansicht zurücksetzen",
    "Rétablir": "Wiederherstellen",
    "Saisi dans la grille": "In der Tabelle erfasst",
    "Saisie": "Gebucht",
    "Saisie d'opérations : compte par défaut et champs affichés réglables, pré-remplissage par le tiers.": "Buchungserfassung: Standardkonto und sichtbare Felder einstellbar, Vorbelegung anhand des Empfängers.",
    "Saisie|vue": "Planung",
    "Saisir l'opération maintenant": "Buchung jetzt erfassen",
    "Saisir automatiquement": "Automatisch buchen",
    "Saisie automatique de toutes les opérations": "Automatische Buchung für alle Planbuchungen",
    "jours avant le 1er du mois": "Tage vor dem 1. des Monats",
    "Utiliser le réglage global": "Globale Einstellung verwenden",
    "réglage global": "globale Einstellung",
    "réglage global ({date})": "globale Einstellung ({date})",
    "Sans rubrique": "Ohne Kategorie",
    "Sans ventilation": "Ohne Aufteilung",
    "Sauter": "Überspringen",
    "Sauter cette échéance": "Diese Ausführung überspringen",
    "Sauter cette échéance (elle ne sera pas saisie) ?": "Diese Ausführung überspringen (sie wird nicht gebucht)?",
    "Saisir cette opération maintenant ?": "Diese Buchung jetzt erfassen?",
    "Sautée": "Übersprungen",
    "Section inconnue.": "Unbekannter Bereich.",
    "Solde": "Saldo",
    "Solde :": "Saldo:",
    "Solde = payé − part : positif, la personne doit recevoir ; négatif, elle doit verser.": "Saldo = bezahlt − Anteil: positiv, die Person bekommt Geld; negativ, sie muss zahlen.",
    "Solde banque (pointé)": "Banksaldo (abgeglichen)",
    "Solde banque :": "Banksaldo:",
    "Solde du compte sur la période": "Kontosaldo im Zeitraum",
    "Solde du site bancaire": "Saldo der Bank-Website",
    "Solde initial": "Anfangssaldo",
    "Solde prévisionnel": "Voraussichtlicher Saldo",
    "Solde prévisionnel, solde banque (pointé) et rapproché d'un compte.": "Voraussichtlicher Saldo, Banksaldo (abgeglichen) und abgestimmter Saldo eines Kontos.",
    "Solde prévu (recettes − dépenses + épargne)": "Geplanter Saldo (Einnahmen − Ausgaben + Sparen)",
    "Solde prévu (recettes − dépenses − épargne)": "Geplanter Saldo (Einnahmen − Ausgaben − Sparen)",
    "Suivi": "Auswertung",
    "Supprimer": "Löschen",
    "Supprimer ce compte ?": "Dieses Konto löschen?",
    "Supprimer ce tiers ?": "Diesen Empfänger löschen?",
    "Supprimer ce virement (les deux opérations) ?": "Diese Umbuchung löschen (beide Buchungen)?",
    "Supprimer cette classe ?": "Diese Klasse löschen?",
    "Supprimer cette opération ?": "Diese Buchung löschen?",
    "Supprimer cette rubrique ?": "Diese Kategorie löschen?",
    "Supprimer la dépense « {label} » de {amount} ?": "Die Ausgabe „{label}“ über {amount} löschen?",
    "Supprimer le budget « {name} » et tous ses montants ?": "Das Budget „{name}“ mit allen Beträgen löschen?",
    "Supprimer « {label} » ? Les opérations déjà saisies restent.": "„{label}“ löschen? Bereits erfasste Buchungen bleiben erhalten.",
    "Supprimer « {name} » ensuite": "„{name}“ danach löschen",
    "Supprimer « {name} », ses participants et ses {n} dépense(s) ?": "„{name}“ mit seinen Teilnehmern und {n} Ausgabe(n) löschen?",
    "Tableau de bord": "Übersicht",
    "Télécharger": "Herunterladen",
    "Télécharger la liste affichée au format CSV": "Angezeigte Liste als CSV herunterladen",
    "Tiers": "Empfänger",
    "Tiers / autre compte": "Empfänger / anderes Konto",
    "Tiers|champ": "Empfänger",
    "Titre (facultatif)": "Titel (optional)",
    "Total": "Summe",
    "Total {name}": "Summe {name}",
    "Total {total} · part de chacun {share}": "Summe {total} · Anteil pro Person {share}",
    "Tous": "Alle",
    "Tous cochés par défaut.": "Standardmäßig alle ausgewählt.",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes).": "Standardmäßig alle ausgewählt. Um Konten sehr unterschiedlicher Größenordnung zu vergleichen, lieber eine Karte pro Konto (oder Kontogruppe) verwenden.",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes). Une seule devise à la fois.": "Standardmäßig alle ausgewählt. Um Konten sehr unterschiedlicher Größenordnung zu vergleichen, lieber eine Karte pro Konto (oder Kontogruppe) verwenden. Nur eine Währung gleichzeitig.",
    "Tous cochés par défaut. Une seule devise à la fois.": "Standardmäßig alle ausgewählt. Nur eine Währung gleichzeitig.",
    "Tous les": "Alle",
    "Tous les ans": "Jährlich",
    "Tous les champs": "Alle Felder",
    "Tous les jours": "Täglich",
    "Tous les mois": "Monatlich",
    "Tous les trimestres": "Vierteljährlich",
    "Tous les {n} ans": "Alle {n} Jahre",
    "Tous les {n} jours": "Alle {n} Tage",
    "Tous les {n} mois": "Alle {n} Monate",
    "Tous les {n} trimestres": "Alle {n} Quartale",
    "Tout déplier": "Alle aufklappen",
    "Tout replier": "Alle zuklappen",
    "Toute la période": "Gesamter Zeitraum",
    "Toutes": "Alle",
    "Toutes les rubriques": "Alle Kategorien",
    "Toutes les semaines": "Wöchentlich",
    "Toutes les {n} semaines": "Alle {n} Wochen",
    "Type": "Art",
    "Type (dépense, recette, virement)": "Art (Ausgabe, Einnahme, Umbuchung)",
    "Téléphone": "Telefon",
    "Un champ masqué reste pré-rempli depuis la dernière opération du tiers et enregistré ; la date est celle du jour.": "Ein ausgeblendetes Feld wird weiterhin aus der letzten Buchung des Empfängers vorausgefüllt und gespeichert; das Datum ist das heutige.",
    "Un virement ne se ventile pas : choisir une seule rubrique.": "Eine Umbuchung kann nicht aufgeteilt werden: eine einzige Kategorie wählen.",
    "Un échéancier compte au plus {n} échéances : réduire la durée.": "Ein Ratenplan hat höchstens {n} Ausführungen: Laufzeit verkürzen.",
    "Unité": "Einheit",
    "Ventilation": "Aufteilung",
    "Ventilation complète": "Aufteilung vollständig",
    "Ventilation incomplète : chaque ligne doit avoir un montant.": "Unvollständige Aufteilung: Jede Zeile braucht einen Betrag.",
    "Ventiler": "Aufteilen",
    "Ventilée ({n})": "Aufgeteilt ({n})",
    "Vers": "Nach",
    "Ville": "Ort",
    "Virement": "Umbuchung",
    "Virement de {amount} enregistré : {from} → {to}.": "Umbuchung über {amount} gespeichert: {from} → {to}.",
    "Virement depuis…": "Umbuchung von…",
    "Virement vers…": "Umbuchung auf…",
    "Virements": "Umbuchungen",
    "Voir": "Anzeigen",
    "Voir les opérations de la rubrique (sous-rubriques comprises)": "Buchungen der Kategorie anzeigen (inkl. Unterkategorien)",
    "Voir ses échéances": "Ausführungen anzeigen",
    "Volets affichés par cette carte (décoche ceux dont tu n'as pas besoin sur ce dashboard) :": "Von dieser Karte angezeigte Reiter (abwählen, was auf diesem Dashboard nicht gebraucht wird):",
    "Week-end à la mer": "Wochenende am Meer",
    "an(s)": "Jahr(e)",
    "aujourd'hui": "heute",
    "clôturé le {date}": "abgeschlossen am {date}",
    "compte {id}": "Konto {id}",
    "dans {n} jours": "in {n} Tagen",
    "de": "von",
    "demain": "morgen",
    "en retard": "überfällig",
    "fin le {date}": "endet am {date}",
    "hors budget": "nicht budgetiert",
    "inactive": "inaktiv",
    "inscription auto le {date}": "automatische Buchung am {date}",
    "jour(s)": "Tag(e)",
    "mois": "Monat(e)",
    "payé par {name}": "bezahlt von {name}",
    "prochain": "als Nächstes",
    "prochain : {name}": "als Nächstes: {name}",
    "prochaine : {date}": "nächste: {date}",
    "saisie manuelle": "manuelle Buchung",
    "semaine(s)": "Woche(n)",
    "terminée": "beendet",
    "trimestre(s)": "Quartal(e)",
    "{actual} réalisés sur {planned} prévus": "{actual} Ist von {planned} geplant",
    "{amount} payés par {name}.": "{amount} bezahlt von {name}.",
    "{base}, jusqu'au {date}": "{base}, bis {date}",
    "{base}, {n} fois": "{base}, {n}-mal",
    "{done}/{total} générées": "{done}/{total} erzeugt",
    "{from} verse à {to}": "{from} zahlt an {to}",
    "{name} (copie)": "{name} (Kopie)",
    "{n} dépense(s)": "{n} Ausgabe(n)",
    "{n} opération(s) déplacée(s) de « {name} » vers « {target} ».": "{n} Buchung(en) von „{name}“ nach „{target}“ verschoben.",
    "{n} opération(s) et {s} planification(s) déplacée(s) de « {name} » vers « {target} ».": "{n} Buchung(en) und {s} Dauerauftrag/-aufträge von „{name}“ nach „{target}“ verschoben.",
    "{n} opération affichée selon les critères": "{n} Buchung gemäß den Kriterien angezeigt",
    "{n} opérations affichées selon les critères": "{n} Buchungen gemäß den Kriterien angezeigt",
    "sur {all} · total {total}": "von {all} · Summe {total}",
    "{n} planification(s) arrivant à terme dans les {days} jours": "{n} Dauerauftrag/-aufträge endet/enden innerhalb von {days} Tagen",
    "{n} échéance(s) · total {total}": "{n} Ausführung(en) · Summe {total}",
    "{n} échéances au maximum : réduire la durée": "Höchstens {n} Ausführungen: Laufzeit verkürzen",
    "« {name} » a été supprimé.": "„{name}“ wurde gelöscht.",
    "« {name} » n'a pas pu être supprimé : {error}": "„{name}“ konnte nicht gelöscht werden: {error}",
    "À une date": "An einem Datum",
    "À venir": "Ausstehend",
    "À venir (30 jours)": "Demnächst (30 Tage)",
    "Écart": "Abweichung",
    "Écart : {diff}": "Differenz: {diff}",
    "Écart nul : tout est rapproché.": "Keine Differenz: alles ist abgestimmt.",
    "Toutes les dates": "Alle Daten",
    "Saisie dans le mauvais sens ? La retourner comblerait l'écart.": "Mit falschem Vorzeichen erfasst? Umkehren würde die Differenz ausgleichen.",
    "— {n} opération(s) peut-être saisie(s) dans le mauvais sens (en rouge)": "— {n} Buchung(en) möglicherweise mit falschem Vorzeichen erfasst (rot)",
    "Opération rapprochée : modifier son montant ou sa date change le solde rapproché. Continuer ?": "Abgestimmte Buchung: Betrag oder Datum zu ändern ändert den abgestimmten Saldo. Fortfahren?",
    "Écart positif = favorable (moins dépensé, plus reçu ou épargné). Montants des rubriques parentes, sous-rubriques comprises. ▾ / ▸ replie ou déplie une rubrique.": "Positive Abweichung = günstig (weniger ausgegeben, mehr erhalten oder gespart). Beträge übergeordneter Kategorien enthalten die Unterkategorien. ▾ / ▸ klappt eine Kategorie zu oder auf.",
    "Échéance {n} : montant invalide (saisir un montant positif ; le type indique le sens).": "Ausführung {n}: ungültiger Betrag (positiven Betrag eingeben; die Art bestimmt die Richtung).",
    "Échéance {n} : sa date ({date}) précède celle de l'échéance {prev}.": "Ausführung {n}: ihr Datum ({date}) liegt vor dem von Ausführung {prev}.",
    "Échéances": "Ausführungen",
    "Échéances des 7 prochains jours": "Fällig in den nächsten 7 Tagen",
    "Échéances à venir": "Anstehende Ausführungen",
    "Échéancier": "Daueraufträge",
    "Échéancier (montant par échéance)": "Ratenplan (Betrag je Rate)",
    "Épargne": "Sparen",
    "État": "Status",
    "Évolution du solde": "Kontostandsverlauf",
    "à": "bis",
    "échéancier": "Ratenplan",
    "— (racine)": "— (oberste Ebene)",
    "— choisir —": "— auswählen —",
    "Aide": "Hilfe",
    "Pour commencer": "Erste Schritte",
    "Trois étapes avant ta première saisie, pas plus.": "Drei Schritte vor deiner ersten Buchung, nicht mehr.",
    "Crée tes comptes (onglet Comptes) : compte courant, livret, carte…": "Lege deine Konten an (Reiter Konten): Girokonto, Sparkonto, Karte…",
    "Crée quelques rubriques (onglet Rubriques) : Alimentation, Logement, Salaire… Pas besoin d'être exhaustif, tu complèteras plus tard.": "Lege ein paar Kategorien an (Reiter Kategorien): Lebensmittel, Wohnen, Gehalt… Muss nicht vollständig sein, du ergänzt später.",
    "Saisis tes opérations (onglet Opérations) : choisis le compte, puis « + Ajouter ». Pense à sélectionner la rubrique correspondant à l'opération.": "Buche deine Vorgänge (Reiter Buchungen): Konto wählen, dann „+ Hinzufügen“. Denk daran, die passende Kategorie für die Buchung auszuwählen.",
    "Une rubrique mal choisie ne bloque rien : elle se change à tout moment, même après coup.": "Eine falsch gewählte Kategorie ist kein Problem: sie lässt sich jederzeit ändern, auch nachträglich.",
    "Pointage & rapprochement": "Abgleich & Abstimmung",
    "Deux niveaux de vérification, à ne pas confondre.": "Zwei Prüfstufen, die man nicht verwechseln sollte.",
    "Pointée : tu as vérifié que l'opération existe bien sur le site de ta banque. C'est ton suivi personnel, au jour le jour.": "Abgeglichen: du hast geprüft, dass die Buchung tatsächlich auf der Website deiner Bank existiert. Das ist deine eigene, laufende Kontrolle.",
    "Rapprochée : l'opération correspond définitivement au relevé bancaire officiel. Une fois rapprochée, elle ne doit plus bouger.": "Abgestimmt: die Buchung entspricht endgültig dem offiziellen Kontoauszug. Einmal abgestimmt, sollte sie sich nicht mehr ändern.",
    "En pratique : pointe au fil de l'eau, rapproche à la réception de chaque relevé.": "In der Praxis: laufend abgleichen, bei jedem Kontoauszug abstimmen.",
    "Le module d'aide au rapprochement": "Der Abstimmungs-Helfer",
    "Un écart entre ton solde et celui de la banque ? Le bouton « Rapprochement » (onglet Opérations) t'aide à le retrouver :": "Eine Differenz zwischen deinem Saldo und dem der Bank? Die Schaltfläche „Abstimmung“ (Reiter Buchungen) hilft dir, sie zu finden:",
    "Tu saisis le solde affiché sur le site de ta banque.": "Du gibst den auf der Bank-Website angezeigten Saldo ein.",
    "L'écart avec ton solde pointé (banque) s'affiche aussitôt.": "Die Differenz zu deinem abgeglichenen (Bank-)Saldo wird sofort angezeigt.",
    "S'il correspond exactement au montant d'une opération visible, elle est surlignée : doublon ou oubli probable.": "Entspricht sie genau dem Betrag einer sichtbaren Buchung, wird diese Zeile hervorgehoben: wahrscheinlich doppelt erfasst oder vergessen.",
    "Pointe ou rapproche les opérations une à une : l'écart se recalcule automatiquement à chaque fois.": "Buchungen einzeln abgleichen oder abstimmen: die Differenz wird jedes Mal automatisch neu berechnet.",
    "Concepts": "Konzepte",
    "où vit l'argent : banque, livret, carte…": "wo das Geld liegt: Girokonto, Sparkonto, Karte…",
    "un mouvement d'argent : dépense, recette ou virement.": "eine Geldbewegung: Ausgabe, Einnahme oder Umbuchung.",
    "à quoi sert l'argent : Alimentation, Loisirs… Utilisée par le budget et les graphiques. Son type (dépense ou recette) n'est qu'indicatif : rien n'empêche d'y rattacher une opération dans l'autre sens si besoin (un remboursement sur une rubrique de dépense, par exemple).": "wofür das Geld ausgegeben wird: Lebensmittel, Freizeit… Wird vom Budget und den Diagrammen genutzt. Der Typ (Ausgabe oder Einnahme) ist nur ein Hinweis für das Budget: nichts hindert dich daran, bei Bedarf eine Buchung in die andere Richtung zuzuordnen (z. B. eine Rückerstattung auf eine Ausgabenkategorie).",
    "une étiquette facultative, transversale aux rubriques (ex. « Vacances 2026 »).": "ein optionales Schlagwort quer zu den Kategorien (z. B. „Urlaub 2026“).",
    "qui reçoit ou envoie l'argent : un magasin, une personne…": "wer das Geld empfängt oder sendet: ein Geschäft, eine Person…",
    "répartir une seule opération entre plusieurs rubriques (un ticket de supermarché, par exemple, pour séparer alimentation et petit électroménager).": "eine einzige Buchung auf mehrere Kategorien aufteilen (zum Beispiel ein Supermarktbon, um Lebensmittel von Kleingeräten zu trennen).",
    "de l'argent qui change de compte sans être ni dépense ni recette.": "Geld, das zwischen Konten wechselt, ohne Ausgabe oder Einnahme zu sein.",
    "Rubriques vs Classes": "Kategorien vs. Klassen",
    "La rubrique est obligatoire et structurante : elle alimente le budget, le tableau de bord et les graphiques. Chaque opération doit en avoir une.": "Die Kategorie ist verpflichtend und strukturgebend: sie speist das Budget, das Dashboard und die Diagramme. Jede Buchung braucht eine.",
    "La classe est facultative et purement analytique : une étiquette pour regrouper des opérations qui traversent plusieurs rubriques (un voyage avec transport, hôtel et restos, par exemple). Elle n'a aucun impact sur le budget ni sur les totaux.": "Die Klasse ist optional und rein analytisch: ein Schlagwort, um Buchungen über mehrere Kategorien hinweg zu gruppieren (z. B. eine Reise mit Fahrt, Hotel und Restaurants). Sie hat keinen Einfluss auf Budget oder Summen.",
    "En résumé : la rubrique est indispensable, la classe est un confort pour filtrer et analyser après coup.": "Kurz gesagt: die Kategorie ist unverzichtbar, die Klasse ist ein Komfort zum nachträglichen Filtern und Auswerten.",
    "Pour les opérations qui reviennent : salaire, loyer, abonnements, crédits…": "Für wiederkehrende Buchungen: Gehalt, Miete, Abonnements, Kredite…",
    "Mode périodique : même montant, à intervalle régulier (ex. un abonnement mensuel).": "Periodischer Modus: gleicher Betrag, in regelmäßigem Abstand (z. B. ein monatliches Abo).",
    "Mode échéancier : un nombre fixe d'échéances comptées, comme un crédit (fin automatique à la dernière mensualité). Le montant peut varier d'une échéance à l'autre.": "Ratenplan-Modus: eine feste, gezählte Anzahl Ausführungen, wie bei einem Kredit (endet automatisch mit der letzten Rate). Der Betrag kann von Rate zu Rate variieren.",
    "Les échéances à venir s'affichent sur le tableau de bord, et peuvent s'inscrire automatiquement ou être saisies à la main le jour venu. Une planification qui arrive à sa fin te prévient par une alerte.": "Anstehende Ausführungen erscheinen auf dem Dashboard und werden automatisch oder am Fälligkeitstag manuell gebucht. Ein Plan, der zu Ende geht, warnt dich mit einem Hinweis.",
    "Compare ce que tu comptes dépenser ou recevoir par rubrique (le prévu) à ce qui s'est vraiment passé (le réalisé).": "Vergleicht, was du je Kategorie ausgeben oder einnehmen willst (geplant), mit dem, was tatsächlich passiert ist (Ist).",
    "Se règle mois par mois, rubrique par rubrique.": "Wird Monat für Monat, Kategorie für Kategorie eingestellt.",
    "Barres de progression et tableau de bord pour repérer les dérives en un coup d'œil.": "Fortschrittsbalken und Dashboard, um Abweichungen auf einen Blick zu erkennen.",
    "Pour suivre des dépenses communes, indépendamment des comptes bancaires : colocation, voyage entre amis, dépenses de couple…": "Zum Verfolgen gemeinsamer Ausgaben, unabhängig von den Bankkonten: Wohngemeinschaft, Reise mit Freunden, Ausgaben als Paar…",
    "Chaque participant enregistre ce qu'il a payé.": "Jeder Teilnehmer erfasst, was er bezahlt hat.",
    "L'appli calcule qui doit combien à qui pour équilibrer.": "Die App berechnet, wer wem wie viel schuldet, um auszugleichen.",
    "Totalement indépendant de tes comptes et opérations bancaires : ça ne touche pas tes soldes.": "Vollständig unabhängig von deinen Bankkonten und -buchungen: deine Salden bleiben unberührt.",
    "Rapprochée veut dire confirmée des deux côtés : rapprochée dans My Bank, et cochée sur le site de ta banque (beaucoup de banques affichent une icône ✓ sur chaque opération confirmée, comme dans l'exemple ci-dessous).": "Abgestimmt bedeutet auf beiden Seiten bestätigt: abgestimmt in My Bank, und auf der Website deiner Bank abgehakt (viele Banken zeigen ein ✓-Symbol bei jeder bestätigten Buchung, wie im Beispiel unten).",
    "Dans My Bank": "In My Bank",
    "Sur le site de ta banque (exemple)": "Auf der Website deiner Bank (Beispiel)",
    "Café du Coin": "Eck-Café",
    "Restaurants": "Restaurants",
    "Pharmacie Lenoir": "Apotheke Lenoir",
    "Santé": "Gesundheit",
    "Salaire": "Gehalt",
    "Boulangerie": "Bäckerei",
    "Alimentation": "Lebensmittel",
    "CAFE DU COIN FR": "ECK-CAFE FR",
    "PHARMACIE LENOIR": "APOTHEKE LENOIR",
    "VIREMENT SALAIRE": "GEHALTSÜBERWEISUNG",
    "Virements reçus": "Eingehende Überweisungen",
    "Pas encore sur le relevé": "Noch nicht im Kontoauszug",
    "Cas pratique": "Praxisbeispiel",
    "L'opération Salaire est pointée car elle apparaît sur le site de la banque et compte dans le solde ; elle est rapprochée parce qu'elle y a été cochée comme telle.": "Die Buchung Gehalt ist abgeglichen, weil sie auf der Website der Bank erscheint und im Saldo zählt; sie ist abgestimmt, weil sie dort entsprechend abgehakt wurde.",
    "L'opération Pharmacie Lenoir est seulement pointée : elle apparaît sur le site de la banque, mais la coche de rapprochement n'y est pas encore disponible.": "Die Buchung Apotheke Lenoir ist nur abgeglichen: sie erscheint auf der Website der Bank, aber das Abstimmungshäkchen ist dort noch nicht verfügbar.",
    "L'opération Café du Coin est à pointer puisqu'elle apparaît sur le site de la banque. Elle pourra aussi être rapprochée dans My Bank dès qu'elle sera cochée sur le site, la coche y étant disponible.": "Die Buchung Eck-Café muss abgeglichen werden, da sie auf der Website der Bank erscheint. Sie kann in My Bank auch abgestimmt werden, sobald sie auf der Website abgehakt wird, da das Häkchen dort verfügbar ist.",
    "L'opération Boulangerie n'est ni à pointer ni à rapprocher : elle ne figure pas encore sur le site de la banque, donc pas dans le solde banque — mais elle compte déjà dans le solde prévisionnel.": "Die Buchung Bäckerei muss weder abgeglichen noch abgestimmt werden: sie steht noch nicht auf der Website der Bank, also nicht im Banksaldo — zählt aber schon im voraussichtlichen Saldo.",
    "Année précédente": "Vorjahr",
    "Durée du budget (jusqu'au mois en cours)": "Budgetlaufzeit (bis zum aktuellen Monat)",
    "Respect du budget « {name} »": "Budgeteinhaltung „{name}“",
    "aucun budget": "kein Budget",
    "rien de prévu": "nichts geplant",
    "en cours": "laufend",
    "mois en cours": "aktueller Monat",
    "Dépenses : sous 100 %, le budget est tenu. Recettes et épargne : à 100 % ou plus, l'objectif est atteint.": "Ausgaben: unter 100 % ist das Budget eingehalten. Einnahmen und Sparen: ab 100 % ist das Ziel erreicht.",
    "Types affichés": "Angezeigte Arten",
    "Tous cochés par défaut. Les mois hors du budget choisi sont pris dans un autre budget du même compte, s'il y en a un.": "Standardmäßig alle ausgewählt. Monate außerhalb des gewählten Budgets werden aus einem anderen Budget desselben Kontos übernommen, falls vorhanden.",
    "My Bank — respect du budget": "My Bank — Budgeteinhaltung",
    "Réalisé / prévu en %, mois par mois, des recettes, dépenses et épargne d'un budget, avec le 100 % en pointillés.": "Ist / Plan in %, Monat für Monat, für Einnahmen, Ausgaben und Sparen eines Budgets, 100 % gestrichelt.",
    "Date limite de paiement": "Zahlungsfrist",
    "Délai de paiement (jours)": "Zahlungsfrist (Tage)",
    "Vide : pas de date limite. 0 : le jour de l'opération.": "Leer: keine Zahlungsfrist. 0: am Tag der Buchung.",
    "aucune": "keine",
    "limite le {date}": "fällig am {date}",
    "Impayée": "Unbezahlt",
    "À payer": "Bald fällig",
    "Impayée : « {label} » ({amount}), date limite le {date} ({when})": "Unbezahlt: „{label}“ ({amount}), fällig am {date} ({when})",
    "À payer : « {label} » ({amount}), date limite le {date} ({when})": "Zu zahlen: „{label}“ ({amount}), fällig am {date} ({when})",
    "Marquer l'opération comme pointée (payée)": "Buchung als abgeglichen (bezahlt) markieren",
    "Pointer": "Abgleichen",
    "… et {n} autre(s)": "… und {n} weitere",
    "{n} opération(s) impayée(s), date limite dépassée : {amount}": "{n} unbezahlte Buchung(en), Zahlungsfrist abgelaufen: {amount}",
    "{n} opération(s) à payer aujourd'hui : {amount}": "{n} Buchung(en) heute zu zahlen: {amount}",
    "{n} opération(s) à payer dans les {days} jours : {amount}": "{n} Buchung(en) innerhalb von {days} Tagen zu zahlen: {amount}",
    "Une opération peut avoir une date limite de paiement (facultative ; une planification peut la poser sur les opérations qu'elle génère, en jours après leur date). Tant qu'elle n'est pas pointée, elle est signalée en orange quelques jours avant (délai réglé dans les options de l'intégration), puis en rouge comme impayée une fois la date limite dépassée. La pointer fait disparaître l'alerte.": "Eine Buchung kann eine Zahlungsfrist haben (optional; eine geplante Buchung kann sie bei den von ihr erzeugten Buchungen setzen, in Tagen nach deren Datum). Solange sie nicht abgeglichen ist, wird sie einige Tage vorher orange markiert (Frist in den Optionen der Integration einstellbar), nach Ablauf der Zahlungsfrist dann rot als unbezahlt. Durch Abgleichen verschwindet die Warnung.",
    "Action": "Aktion",
    "Afficher les lignes déjà importées": "Bereits importierte Zeilen anzeigen",
    "Ajustement de solde": "Saldoanpassung",
    "Ajuster le solde": "Saldo anpassen",
    "Analyse du fichier…": "Datei wird gelesen…",
    "Analyser le fichier": "Datei lesen",
    "Annuler cet import": "Diesen Import rückgängig machen",
    "Annuler cet import ? Les opérations qu'il a créées sont supprimées, celles qu'il a complétées retrouvent leur état d'avant.": "Diesen Import rückgängig machen? Die angelegten Buchungen werden gelöscht, die ergänzten erhalten ihren vorherigen Stand.",
    "Automatique": "Automatisch",
    "Choisir le fichier du relevé.": "Kontoauszugsdatei auswählen.",
    "Colonnes du fichier CSV": "Spalten der CSV-Datei",
    "Compléter l'opération du {date} : {label} ({gap})": "Buchung vom {date} ergänzen: {label} ({gap})",
    "Complétées": "Ergänzt",
    "Crédit": "Haben",
    "Crée une opération de l'écart (frais, intérêts, carte sans relevé…) pour que le solde pointé égale le solde saisi": "Legt eine Buchung über die Differenz an (Gebühren, Zinsen, Karte ohne Auszug…), damit der abgeglichene Saldo dem eingegebenen entspricht",
    "Créer une opération": "Buchung anlegen",
    "Créer une opération « Ajustement de solde » de {amount}, pointée et datée d'aujourd'hui, pour que le solde pointé égale le solde saisi ?": "Eine Buchung „Saldoanpassung“ über {amount} anlegen, abgeglichen und mit heutigem Datum, damit der abgeglichene Saldo dem eingegebenen entspricht?",
    "Créées": "Angelegt",
    "Débit": "Soll",
    "Déjà importée": "Bereits importiert",
    "Fichier du relevé": "Kontoauszugsdatei",
    "Fichier lu : {name} (en choisir un autre pour le remplacer)": "Gelesene Datei: {name} (eine andere wählen, um sie zu ersetzen)",
    "Format": "Format",
    "Format de la date": "Datumsformat",
    "Ignorer cette ligne": "Diese Zeile überspringen",
    "Import annulé : {deleted} opération(s) supprimée(s), {restored} remise(s) dans leur état d'avant.": "Import rückgängig gemacht: {deleted} Buchung(en) gelöscht, {restored} in den vorherigen Stand zurückversetzt.",
    "Import terminé : {created} opération(s) créée(s), {matched} complétée(s), {skipped} ignorée(s).": "Import abgeschlossen: {created} Buchung(en) angelegt, {matched} ergänzt, {skipped} übersprungen.",
    "Importer": "Importieren",
    "Importer : {create} à créer, {match} à compléter": "Importieren: {create} anzulegen, {match} zu ergänzen",
    "Importer un relevé dans « {account} »": "Kontoauszug in „{account}“ importieren",
    "Importer un relevé de la banque (CSV, OFX, CAMT.053, MT940, QIF)": "Kontoauszug der Bank importieren (CSV, OFX, CAMT.053, MT940, QIF)",
    "Imports précédents de ce compte ({n})": "Frühere Importe dieses Kontos ({n})",
    "Importé le": "Importiert am",
    "L'import se fait compte par compte : choisir un compte": "Importiert wird Konto für Konto: ein Konto auswählen",
    "Libellé (colonnes réunies)": "Buchungstext (Spalten zusammengefügt)",
    "Libellé de la banque": "Buchungstext der Bank",
    "Libellé de la banque : {label}": "Buchungstext der Bank: {label}",
    "Lignes à sauter avant le tableau": "Zeilen vor der Tabelle überspringen",
    "Montant (signé)": "Betrag (mit Vorzeichen)",
    "Montant : une colonne signée, ou une colonne Débit et une colonne Crédit. Une colonne « Sens » (D/C, Af/Bij…) rend négatif un montant toujours positif.": "Betrag: eine Spalte mit Vorzeichen oder eine Soll- und eine Haben-Spalte. Eine Spalte „Richtung“ (S/H, D/C…) macht einen immer positiven Betrag negativ.",
    "Première ligne = noms des colonnes": "Erste Zeile = Spaltennamen",
    "Relevé téléchargé sur le site de la banque : CSV, OFX/QFX, CAMT.053, MT940 ou QIF. Rien n'est enregistré avant « Importer ». Une ligne déjà importée est ignorée ; une ligne de même montant qu'une opération saisie à la main, à quelques jours près, la complète au lieu de créer un doublon.": "Von der Website der Bank heruntergeladener Kontoauszug: CSV, OFX/QFX, CAMT.053, MT940 oder QIF. Vor „Importieren“ wird nichts gespeichert. Eine bereits importierte Zeile wird übersprungen; eine Zeile mit demselben Betrag wie eine manuell erfasste Buchung, höchstens wenige Tage entfernt, ergänzt diese, statt ein Duplikat anzulegen.",
    "Relire avec ces colonnes": "Mit diesen Spalten neu lesen",
    "Retenir cet écart pour les prochains imports": "Diesen Abstand für künftige Importe übernehmen",
    "Référence de la banque": "Referenz der Bank",
    "Sens (débit / crédit)": "Richtung (Soll / Haben)",
    "Solde du relevé au {date} : {statement} · solde pointé du compte après import : {after} · écart : {diff}": "Saldo laut Auszug am {date}: {statement} · abgeglichener Kontosaldo nach dem Import: {after} · Differenz: {diff}",
    "Séparateur": "Trennzeichen",
    "Séparateur décimal": "Dezimaltrennzeichen",
    "Tabulation": "Tabulator",
    "Tout ce relevé est déjà importé.": "Dieser Kontoauszug ist bereits vollständig importiert.",
    "Dans My Bank, absentes du relevé : {n} opération(s), total {total} (dont pointées ou rapprochées : {pointed})": "In My Bank, nicht im Kontoauszug: {n} Buchung(en), Summe {total} (davon abgeglichen oder abgestimmt: {pointed})",
    "Opérations du compte du {first} au {last} qu'aucune ligne du fichier ne reconnaît : doublon saisi à la main, opération pointée avant son passage à la banque, montant mal saisi… Quand tout le relevé est déjà dans le compte, un écart de solde vient de là.": "Buchungen des Kontos vom {first} bis {last}, die keiner Zeile der Datei entsprechen: von Hand doppelt erfasst, abgeglichen bevor die Bank sie gebucht hat, falsch eingegebener Betrag… Ist der ganze Kontoauszug schon im Konto, kommt eine Saldodifferenz von hier.",
    "importée depuis un autre relevé": "aus einem anderen Kontoauszug importiert",
    "Aucune opération du compte entre le {first} et le {last} n'est absente du relevé.": "Keine Buchung des Kontos zwischen {first} und {last} fehlt im Kontoauszug.",
    "Une opération saisie à la main de même montant, jusqu'à ce nombre de jours avant ou après la date de la banque, est prise pour la même opération.": "Eine manuell erfasste Buchung mit gleichem Betrag, bis zu so vielen Tagen vor oder nach dem Datum der Bank, gilt als dieselbe Buchung.",
    "d'après un libellé de banque identique déjà importé": "nach einem bereits importierten identischen Buchungstext",
    "d'après un libellé de banque proche déjà importé": "nach einem bereits importierten ähnlichen Buchungstext",
    "d'après un tiers existant": "nach einem vorhandenen Empfänger",
    "même jour": "gleicher Tag",
    "nom donné par la banque (nouveau tiers)": "von der Bank angegebener Name (neuer Empfänger)",
    "point (12.50)": "Punkt (12.50)",
    "virgule (12,50)": "Komma (12,50)",
    "{n} j d'écart": "{n} Tage Abstand",
    "{total} ligne(s) du {first} au {last} : {new} nouvelle(s), {match} déjà saisie(s) à la main, {duplicate} déjà importée(s).": "{total} Zeile(n) vom {first} bis {last}: {new} neu, {match} bereits manuell erfasst, {duplicate} bereits importiert.",
    "Écart de dates : un nombre de jours entre 0 et 60.": "Datumsabstand: eine Anzahl Tage zwischen 0 und 60.",
    "Écart de dates toléré (jours)": "Erlaubter Datumsabstand (Tage)",
    "Mémoriser": "Merken",
    "Ignorer (déjà importée)": "Überspringen (bereits importiert)",
    "Créer quand même": "Trotzdem anlegen",
    "Déjà importée depuis un autre fichier : {date} · {label}": "Bereits aus einer anderen Datei importiert: {date} · {label}",
    "Dont {n} déjà importée(s) depuis un autre fichier (même montant, date proche) : ignorée(s) sauf choix contraire.": "Davon {n} bereits aus einer anderen Datei importiert (gleicher Betrag, nahes Datum): übersprungen, sofern nicht anders gewählt.",
    "Fichier importé": "Importierte Datei",
    "Opération dans My Bank": "Buchung in My Bank",
    "Libellé saisi": "Erfasster Buchungstext",
    "Ventilée": "Aufgeteilt",
    "Mois précédent": "Vorheriger Monat",
    "Commence le": "Beginnt am",
    "Finit le": "Endet am",
    "Mois": "Monat",
    "Début des mois": "Monatsbeginn",
    "Revenir à la règle générale pour ce mois": "Für diesen Monat zur allgemeinen Regel zurückkehren",
    "Fais commencer tes mois le jour de ta paie plutôt que le 1er. Budgets, soldes de fin de mois, listes et graphiques suivent.": "Lass deine Monate am Zahltag statt am 1. beginnen. Budgets, Salden zum Monatsende, Listen und Diagramme richten sich danach.",
    "Chaque mois commence le": "Jeder Monat beginnt am Tag",
    "du mois précédent": "des Vormonats",
    "du mois même": "des Monats selbst",
    "Paie en avance ou en retard ? Change la date de ce mois seulement :": "Gehalt früher oder später? Ändere nur das Datum dieses Monats:",
    "Changer une date redécoupe aussi le réalisé des budgets, mois passés compris. Aucune opération n'est modifiée.": "Eine Datumsänderung teilt auch die Ist-Beträge der Budgets neu auf, vergangene Monate eingeschlossen. Keine Buchung wird geändert.",
    "Cette opération ouvre {month}.": "Diese Buchung eröffnet {month}.",
    "Faire commencer {month} à cette date": "{month} an diesem Datum beginnen lassen",
    "Faire commencer {month} le {date} ? Le mois d'avant finira la veille. Budgets et totaux suivent ; aucune opération n'est modifiée.": "{month} am {date} beginnen lassen? Der Monat davor endet am Vortag. Budgets und Summen richten sich danach; keine Buchung wird geändert.",
    "Faire commencer les mois un autre jour que le 1er (jour de paie)": "Monate an einem anderen Tag als dem 1. beginnen lassen (Zahltag)",
    "Aucun budget ne couvre le mois précédent.": "Kein Budget deckt den vorherigen Monat ab.",
    "Le mois précédent est hors du budget.": "Der vorherige Monat liegt außerhalb des Budgets.",
    "Tout ce qui se passe sur un compte, avec le solde après chaque ligne.": "Alles, was auf einem Konto passiert, mit dem Saldo nach jeder Zeile.",
    "Choisis la période en haut : mois en cours, mois précédent, année, toutes les dates ou une plage de ton choix.": "Wähle oben den Zeitraum: aktueller Monat, vorheriger Monat, Jahr, alle Daten oder ein eigener Zeitraum.",
    "« Critères » filtre par tiers, rubrique, montant, texte… « Enregistrer par défaut » garde tes critères pour la prochaine fois.": "„Filter“ schränkt nach Empfänger, Kategorie, Betrag, Text … ein. „Als Standard speichern“ merkt sich deine Filter fürs nächste Mal.",
    "« Rechercher dans tous les comptes » retrouve une opération sans savoir où elle est.": "„In allen Konten suchen“ findet eine Buchung, auch wenn du nicht weißt, wo sie ist.",
    "Coche plusieurs lignes (Maj+clic pour une plage), puis « Modifier la sélection… » : rubrique, classe, tiers ou état changent d'un coup.": "Hake mehrere Zeilen an (Umschalt+Klick für einen Bereich), dann „Auswahl bearbeiten…“: Kategorie, Klasse, Empfänger oder Status ändern sich auf einmal.",
    "Justificatif : ajoute un lien ou un fichier en modifiant l'opération, il s'ouvre ensuite avec 📎.": "Beleg: Füge beim Bearbeiten der Buchung einen Link oder eine Datei hinzu und öffne ihn dann mit 📎.",
    "⬇ télécharge la liste affichée, pour un tableur.": "⬇ lädt die angezeigte Liste für eine Tabellenkalkulation herunter.",
    "Importer un relevé": "Kontoauszug importieren",
    "Plutôt que tout saisir à la main : télécharge le relevé sur le site de ta banque (CSV, OFX, CAMT.053, MT940 ou QIF), puis « Importer » dans l'onglet Opérations.": "Statt alles von Hand einzugeben: Lade den Kontoauszug von der Website deiner Bank herunter (CSV, OFX, CAMT.053, MT940 oder QIF) und wähle dann „Importieren“ im Tab Buchungen.",
    "Un aperçu s'affiche d'abord : rien n'est enregistré tant que tu n'as pas validé.": "Zuerst erscheint eine Vorschau: Nichts wird gespeichert, bevor du bestätigst.",
    "Une opération déjà saisie à la main est reconnue et pointée, pas créée en double.": "Eine bereits von Hand erfasste Buchung wird erkannt und abgeglichen, nicht doppelt angelegt.",
    "Tiers et rubrique sont proposés d'après tes imports précédents. Corrige si besoin : la carte s'en souviendra.": "Empfänger und Kategorie werden anhand deiner früheren Importe vorgeschlagen. Korrigiere sie bei Bedarf: Die Karte merkt es sich.",
    "Réimporter un relevé ne crée pas de doublon, et un import s'annule depuis le même panneau. L'aperçu liste aussi les opérations absentes du relevé, pratique pour trouver un écart.": "Ein erneuter Import erzeugt keine Duplikate, und ein Import lässt sich im selben Bereich rückgängig machen. Die Vorschau zeigt auch Buchungen, die im Kontoauszug fehlen – praktisch, um eine Differenz zu finden.",
    "Comptes & soldes": "Konten & Salden",
    "Un compte a plusieurs soldes, selon ce que tu veux savoir :": "Ein Konto hat mehrere Salden, je nachdem, was du wissen möchtest:",
    "tout ce que tu as saisi, opérations à venir comprises.": "alles, was du erfasst hast, einschließlich künftiger Buchungen.",
    "ce qu'il restera au dernier jour du mois.": "was am letzten Tag des Monats übrig bleibt.",
    "pareil, en retirant ce qu'il reste à dépenser de ton budget et en ajoutant ce qu'il reste à recevoir.": "dasselbe, abzüglich der noch geplanten Ausgaben und zuzüglich der noch erwarteten Einnahmen deines Budgets.",
    "ce que doit afficher le site de ta banque.": "was die Website deiner Bank anzeigen sollte.",
    "ce que confirment tes relevés.": "was deine Kontoauszüge bestätigen.",
    "Les soldes affichés, leur ordre et celui mis en grand se choisissent en modifiant la carte dans le tableau de bord.": "Welche Salden angezeigt werden, ihre Reihenfolge und welcher hervorgehoben wird, stellst du beim Bearbeiten der Karte im Dashboard ein.",
    "Dans l'onglet Comptes : ▲ / ▼ range les comptes, et le compte par défaut est présélectionné partout.": "Im Tab Konten: ▲ / ▼ ordnet die Konten, und das Standardkonto ist überall vorausgewählt.",
    "Ta paie n'arrive pas le 1er ? Tes mois peuvent commencer le jour où elle tombe.": "Dein Gehalt kommt nicht am 1.? Deine Monate können an dem Tag beginnen, an dem es eingeht.",
    "Toujours le même jour : bouton « Début des mois » (onglets Opérations et Budgets), puis choisis le jour. Avec le 25 du mois précédent, janvier va du 25 décembre au 24 janvier.": "Immer am selben Tag: Schaltfläche „Monatsbeginn“ (Tabs Buchungen und Budgets), dann den Tag wählen. Mit dem 25. des Vormonats geht der Januar vom 25. Dezember bis zum 24. Januar.",
    "Un mois différent des autres : change sa date dans le même panneau, ou modifie l'opération de ta paie et clique sur « Faire commencer … à cette date ».": "Ein Monat weicht ab: Ändere sein Datum im selben Bereich, oder bearbeite deine Gehaltsbuchung und klicke auf „… an diesem Datum beginnen lassen“.",
    "Retour en arrière : ↺ annule la date d'un mois, et le jour 1 remet les mois du calendrier.": "Zurück: ↺ entfernt das Datum eines Monats, und Tag 1 stellt die Kalendermonate wieder her.",
    "Budgets, soldes de fin de mois, listes et graphiques suivent aussitôt. Tes opérations ne changent pas, et l'échéancier garde ses dates. Le réglage vaut pour le profil affiché.": "Budgets, Salden zum Monatsende, Listen und Diagramme richten sich sofort danach. Deine Buchungen ändern sich nicht, und die Daueraufträge behalten ihre Daten. Die Einstellung gilt für das angezeigte Profil.",
    "Saisie rapide": "Schnelleingabe",
    "ajouter une opération en quelques secondes, depuis le téléphone.": "eine Buchung in Sekunden hinzufügen, direkt vom Handy.",
    "Soldes d'un compte": "Salden eines Kontos",
    "les soldes de ton choix, avec les alertes d'opérations à payer.": "die Salden deiner Wahl, mit Hinweisen auf fällige Buchungen.",
    "Budget et respect du budget": "Budget und Budgeteinhaltung",
    "où tu en es ce mois-ci ou le mois précédent, et la tendance mois par mois.": "wo du in diesem oder im vorherigen Monat stehst, und die Entwicklung Monat für Monat.",
    "où part l'argent, en barres ou en camembert : mois en cours, mois précédent ou plus long.": "wohin das Geld fließt, als Balken oder Kreisdiagramm: aktueller Monat, vorheriger Monat oder länger.",
    "Évolution du solde et échéances à venir": "Saldoverlauf und anstehende Buchungen",
    "le passé en courbe, les semaines ou mois qui viennent en barres.": "die Vergangenheit als Linie, die kommenden Wochen oder Monate als Balken.",
    "Petites cartes": "Kleine Karten",
    "En plus de cette carte, d'autres plus petites se posent où tu veux : modifie ton tableau de bord, « Ajouter une carte », puis cherche « My Bank ».": "Neben dieser Karte gibt es kleinere, die du überall platzieren kannst: Bearbeite dein Dashboard, „Karte hinzufügen“, und suche nach „My Bank“.",
    "Chacune se règle dans son éditeur : compte, période, champs affichés…": "Jede wird in ihrem Editor eingestellt: Konto, Zeitraum, angezeigte Felder …",
    "Accès & capteurs": "Zugriff & Sensoren",
    "Dans Paramètres → Appareils et services → My Bank → Configurer (réservé aux administrateurs) :": "Unter Einstellungen → Geräte & Dienste → My Bank → Konfigurieren (nur für Administratoren):",
    "Choisis qui voit tes comptes : aucun accès, lecture seule, ou lecture et écriture, utilisateur par utilisateur.": "Lege für jeden Benutzer fest, wer deine Konten sieht: kein Zugriff, nur lesen oder lesen und schreiben.",
    "Publie le solde d'un compte comme capteur si tu en as besoin dans une automatisation. Attention : un capteur est visible par tous les utilisateurs de Home Assistant.": "Veröffentliche den Saldo eines Kontos als Sensor, wenn du ihn in einer Automatisierung brauchst. Achtung: Ein Sensor ist für alle Benutzer von Home Assistant sichtbar.",
    "Règle combien de jours avant une date limite de paiement tu veux être prévenu.": "Stelle ein, wie viele Tage vor einem Zahlungstermin du gewarnt werden möchtest.",
    "Pour aller plus vite, tu peux aussi importer le relevé de ta banque (voir « Importer un relevé »).": "Schneller geht es, wenn du den Kontoauszug deiner Bank importierst (siehe „Kontoauszug importieren“).",
    "Il montre toutes les opérations pas encore rapprochées, quelle que soit leur date.": "Es zeigt alle noch nicht abgestimmten Buchungen, unabhängig vom Datum.",
    "Une ligne en rouge a sans doute été saisie dans le mauvais sens : une recette à la place d'une dépense, ou l'inverse.": "Eine rote Zeile wurde wahrscheinlich falsch herum erfasst: als Einnahme statt als Ausgabe oder umgekehrt.",
    "L'écart reste inexpliqué (frais, intérêts…) ? « Ajuster le solde » crée une opération de ce montant.": "Die Differenz bleibt ungeklärt (Gebühren, Zinsen …)? „Saldo anpassen“ legt eine Buchung über diesen Betrag an.",
    "« Saisie automatique » inscrit les opérations à l'avance, un nombre de jours avant le 1er du mois que tu choisis.": "„Automatische Buchung“ trägt die Buchungen im Voraus ein, eine von dir gewählte Anzahl von Tagen vor dem 1. des Monats.",
    "La liste se regroupe par rubrique et se filtre par compte, rubrique, tiers ou texte.": "Die Liste lässt sich nach Kategorie gruppieren und nach Konto, Kategorie, Empfänger oder Text filtern.",
    "⇉ recopie un montant sur les mois suivants ; « Auto » remplit la ligne d'après ton échéancier.": "⇉ überträgt einen Betrag auf die folgenden Monate; „Auto“ füllt die Zeile anhand deiner Daueraufträge.",
    "Suis un mois, une plage de mois ou tout le budget ; le « i » d'une rubrique montre ses opérations.": "Verfolge einen Monat, mehrere Monate oder das ganze Budget; das „i“ einer Kategorie zeigt ihre Buchungen.",
    "« Copier » reprend un budget pour l'année suivante.": "„Kopieren“ übernimmt ein Budget für das nächste Jahr.",
    "Tes mois ne commencent pas le 1er ? Voir « Début des mois ».": "Deine Monate beginnen nicht am 1.? Siehe „Monatsbeginn“.",
    "Affichage": "Darstellung",
    "Barres": "Balken",
    "Camembert": "Kreisdiagramm",
    "Autres": "Übrige",
    "Regrouper dans « Autres » les rubriques sous (% du total)": "Unter „Übrige“ zusammenfassen: Kategorien unter (% der Summe)",
    "{n} % si le champ est vide ; 0 pour ne rien regrouper. Le détail s'affiche au survol de la section « Autres ».": "{n} %, wenn das Feld leer ist; 0, um nichts zusammenzufassen. Die Einzelheiten erscheinen beim Überfahren des Abschnitts „Übrige“.",
  },
  es: {
    "Aucune opération planifiée ne correspond aux filtres.": "Ninguna operación programada coincide con los filtros.",
    "Auto": "Auto",
    "Copier le budget « {name} »": "Copiar el presupuesto «{name}»",
    "Le nouveau budget reprend le compte et les montants prévus de « {name} », décalés sur ses propres mois.": "El nuevo presupuesto toma la cuenta y los importes previstos de «{name}», desplazados a sus propios meses.",
    "Le rapprochement se fait compte par compte : choisir un compte": "La conciliación se hace cuenta por cuenta: elige una cuenta",
    "Libellé ou notes": "Concepto o notas",
    "Nouveau budget": "Nuevo presupuesto",
    "Ordonner par ordre alphabétique": "Ordenar alfabéticamente",
    "Ordre alphabétique ; ▲ / ▼ pour choisir un autre ordre, repris dans toutes les listes de comptes.": "Orden alfabético; ▲ / ▼ para elegir otro orden, usado en todas las listas de cuentas.",
    "Ordre personnalisé (▲ / ▼), repris dans toutes les listes de comptes.": "Orden personalizado (▲ / ▼), usado en todas las listas de cuentas.",
    "Paramètres du budget « {name} »": "Ajustes del presupuesto «{name}»",
    "Rechercher dans tous les comptes": "Buscar en todas las cuentas",
    "Regrouper par rubrique": "Agrupar por categoría",
    "Remettre les comptes dans l'ordre alphabétique ?": "¿Volver a ordenar las cuentas alfabéticamente?",
    "Remplacer les montants saisis de « {name} » par ceux de l'échéancier ?": "¿Reemplazar los importes introducidos de «{name}» por los de las operaciones programadas?",
    "Remplir la ligne avec les montants des opérations planifiées de cette rubrique, mois par mois ({labels})": "Rellenar la fila con los importes de las operaciones programadas de esta categoría, mes a mes ({labels})",
    "Réinitialiser": "Restablecer",
    "Saisie des montants": "Introducción de importes",
    "Tous les comptes": "Todas las cuentas",
    "Tous les comptes ({n}) · solde après chaque ligne : celui de son compte": "Todas las cuentas ({n}) · saldo tras cada línea: el de su propia cuenta",
    "Tous les tiers": "Todos los beneficiarios",
    "Un budget suit un compte : après la création, la saisie des montants prévus par rubrique et par mois s'ouvre.": "Un presupuesto sigue una cuenta: tras crearlo, se abre la introducción de importes previstos por categoría y por mes.",
    "tous-les-comptes": "todas-las-cuentas",
    "{n} planification(s) sur {total}": "{n} operación(es) programada(s) de {total}",
    "Profil": "Perfil",
    "Profils": "Perfiles",
    "Celui affiché dans la carte principale": "El que se muestra en la tarjeta principal",
    "Tous les comptes du profil affiché dans la carte principale.": "Todas las cuentas del perfil que se muestra en la tarjeta principal.",
    "Les comptes choisis appartiennent à plusieurs profils : modifier la carte pour choisir un seul profil.": "Las cuentas elegidas pertenecen a varios perfiles: edita la tarjeta para elegir un solo perfil.",
    "Un profil regroupe ses propres comptes, rubriques, classes et tiers : par exemple un par personne du foyer. Ce n'est pas une protection : toute personne qui a accès à My Bank peut passer d'un profil à l'autre.": "Un perfil agrupa sus propias cuentas, categorías, clases y beneficiarios: por ejemplo uno por persona del hogar. No es una protección: cualquiera con acceso a My Bank puede pasar de un perfil a otro.",
    "Créer ou renommer un profil : Paramètres → Appareils et services → My Bank → Configurer.": "Crear o cambiar el nombre de un perfil: Ajustes → Dispositivos y servicios → My Bank → Configurar.",
    "Dès deux profils, les boutons en haut de cette carte changent le profil affiché ; ce navigateur retient le choix.": "A partir de dos perfiles, los botones de la parte superior de esta tarjeta cambian el perfil mostrado; este navegador recuerda la elección.",
    "Ce que tu crées ici (compte, rubrique, classe, tiers) va dans le profil affiché ; opérations, planifications et budgets suivent leur compte.": "Lo que creas aquí (cuenta, categoría, clase, beneficiario) va al perfil mostrado; los movimientos, las operaciones programadas y los presupuestos siguen a su cuenta.",
    "Un virement ne relie que deux comptes du même profil. Modes de règlement et partages sont communs à tous les profils.": "Una transferencia solo une dos cuentas del mismo perfil. Los medios de pago y los gastos compartidos son comunes a todos los perfiles.",
    "Petites cartes : réglées sur un compte ou un profil, elles le gardent ; sinon elles suivent le profil affiché ici.": "Tarjetas pequeñas: configuradas con una cuenta o un perfil, lo conservan; si no, siguen el perfil mostrado aquí.",
    "Supprimer un profil et toutes ses données : même écran Configurer, « Supprimer un profil », avec deux confirmations.": "Eliminar un perfil y todos sus datos: misma pantalla Configurar, «Eliminar un perfil», con dos confirmaciones.",
    "Mois en cours et à venir": "Mes actual y próximos",
    "Mois en cours strict": "Solo mes actual",
    "Solde prévisionnel total :": "Saldo previsto total:",
    "Solde prévisionnel fin de mois :": "Saldo previsto a fin de mes:",
    "Solde prévisionnel fin de mois": "Saldo previsto a fin de mes",
    "Solde (budget inclus)": "Saldo (presupuesto incluido)",
    "Aucun budget en cours sur ce compte.": "Ningún presupuesto en curso en esta cuenta.",
    "Mettre ce solde en avant (plus grand)": "Destacar este saldo (más grande)",
    "Emphase": "Destacar",
    "Monter": "Subir",
    "Descendre": "Bajar",
    "Soldes du bandeau du volet « Opérations » (coche ceux à afficher, range-les avec les flèches, mets-en un ou plusieurs en emphase) :": "Saldos del banner de la pestaña «Operaciones» (marca los que quieras mostrar, ordénalos con las flechas, destaca uno o varios):",
    "Soldes affichés :": "Saldos mostrados:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en grand.": "Ordena los saldos con las flechas; un saldo destacado se muestra en grande.",
    "Soldes du bandeau au-dessus de la liste :": "Saldos del banner encima de la lista:",
    "Range les soldes avec les flèches ; un solde en emphase s'affiche en plus grand.": "Ordena los saldos con las flechas; un saldo destacado se muestra más grande.",
    "Solde (budget inclus) :": "Saldo (presupuesto incluido):",
    "Solde prévisionnel fin de mois, plus ce qui reste à réaliser du budget du mois en cours (prévu non encore réalisé, rubrique par rubrique ; les dépassements sont déjà dans le solde)": "Saldo previsto a fin de mes, más lo que queda por realizar del presupuesto del mes en curso (previsto aún no realizado, categoría por categoría; los excesos ya están en el saldo)",
    "Sous-rubriques": "Subcategorías",
    "Avec une rubrique choisie : cochée, la liste montre aussi les opérations de ses sous-rubriques, à tous les niveaux ; décochée, seulement celles rattachées directement à la rubrique. Le total ne compte que la part de ces rubriques dans les opérations ventilées.": "Con una categoría elegida: marcada, la lista muestra también las operaciones de sus subcategorías, en todos los niveles; sin marcar, solo las asignadas directamente a la categoría. El total solo cuenta la parte de estas categorías en las operaciones desglosadas.",
    "My Bank — opérations": "My Bank — operaciones",
    "Le volet Opérations de la carte principale seul : liste, critères, pointage, rapprochement, saisie.": "Solo la pestaña Operaciones de la tarjeta principal: lista, criterios, marcado, conciliación, registro.",
    "Opérations et échéances à venir": "Operaciones y vencimientos próximos",
    "Opérations saisies": "Operaciones registradas",
    "Échéances pas encore saisies": "Vencimientos aún no registrados",
    "Solde de la période": "Saldo del periodo",
    "Recettes (vert) au-dessus de l'axe, dépenses (rouge) en dessous ; teinte claire = échéance pas encore saisie. Le montant affiché est le solde de la période.": "Ingresos (verde) por encima del eje, gastos (rojo) por debajo; tono claro = vencimiento aún no registrado. El importe mostrado es el saldo del periodo.",
    "Opérations déjà saisies et échéances pas encore saisies à venir, par semaine ou par mois, comptes et horizon réglables.": "Operaciones ya registradas y vencimientos aún no registrados próximos, por semana o por mes; cuentas y horizonte configurables.",
    "Replié à l'affichage au niveau (1 = rubriques racines seules ; vide = dernier état choisi)": "Contraído al mostrar en el nivel (1 = solo categorías raíz; vacío = último estado elegido)",
    " · encore {n} échéances": "· {n} pendientes",
    "(a payé {paid}, le moins du groupe)": "(quien menos ha pagado: {paid})",
    "(archivé)": "(archivado)",
    "(clos)": "(cerrado)",
    "(inactif)": "(inactivo)",
    "(inactive)|classe": "(inactiva)",
    "(inactive)|rubrique": "(inactiva)",
    "(le solde initial reste sur ce compte)": "(el saldo inicial permanece en esta cuenta)",
    "(part de la rubrique)": "(parte de la categoría)",
    "(rattachées directement, pas celles des sous-éléments)": "(asignados directamente, no los de los subelementos)",
    "(sans fin : prochaines échéances)": "(sin fecha de fin: próximos vencimientos)",
    "(à un centime près)": "(al céntimo más cercano)",
    ", {n} échéances": ", {n} vencimientos",
    "12 derniers mois": "Últimos 12 meses",
    "12 prochains mois": "Próximos 12 meses",
    "2 prochaines semaines": "Próximas 2 semanas",
    "3 derniers mois": "Últimos 3 meses",
    "3 prochains mois": "Próximos 3 meses",
    "4 prochaines semaines": "Próximas 4 semanas",
    "6 derniers mois": "Últimos 6 meses",
    "6 prochains mois": "Próximos 6 meses",
    "8 prochaines semaines": "Próximas 8 semanas",
    "A payé des dépenses : ne peut pas être retiré": "Ha pagado gastos: no se puede eliminar",
    "Abandonner la saisie en cours ?": "¿Descartar la entrada actual?",
    "Abandonner les montants saisis non enregistrés ?": "¿Descartar los importes sin guardar?",
    "Actif": "Activo",
    "Active": "Activo",
    "À partir du": "Desde el",
    "Active|classe": "Activa",
    "Active|rubrique": "Activa",
    "Adresse": "Dirección",
    "Afficher aussi les rubriques hors budget (réalisé sans prévu)": "Mostrar también las categorías sin presupuestar (realizado sin previsión)",
    "Ajouter": "Añadir",
    "Ajouter la dépense": "Añadir el gasto",
    "Ajouter un sous-élément": "Añadir un subelemento",
    "Ajouter une note": "Añadir una nota",
    "Annuler": "Cancelar",
    "Année en cours": "Año actual",
    "Antérieure": "Anterior al inicio",
    "Après N échéances": "Después de N vencimientos",
    "Archivé": "Archivado",
    "Attention : « {target} » est de type {targetKind}, « {name} » de type {kind} (les suivis de budget changent).": "Atención: «{target}» es de tipo {targetKind}, «{name}» de tipo {kind} (cambiará el seguimiento del presupuesto).",
    "Au": "Hasta",
    "Aucun": "Ninguno",
    "Aucun budget ne couvre le mois en cours.": "Ningún presupuesto cubre el mes actual.",
    "Aucun budget. Un budget suit un compte : montants prévus par rubrique et par mois, puis réalisé et écarts.": "No hay ningún presupuesto. Cada presupuesto está asociado a una cuenta: importes previstos por categoría y mes, y después importes reales y desviaciones.",
    "Aucun compte partagé en cours. Un compte partagé réunit les dépenses communes d'un groupe (vacances…) pour les équilibrer.": "No hay ninguna cuenta compartida abierta. Una cuenta compartida reúne los gastos comunes de un grupo (vacaciones…) para saldarlos.",
    "Aucun compte sélectionné.": "Ninguna cuenta seleccionada.",
    "Aucun compte.": "Ninguna cuenta.",
    "Aucun compte. Crée d'abord un compte dans l'onglet « Comptes ».": "No hay ninguna cuenta. Crea primero una en la pestaña «Cuentas».",
    "Aucun mois du budget dans cette période.": "Ningún mes del presupuesto en este periodo.",
    "Aucun montant prévu ni réalisé.": "No hay importes previstos ni reales.",
    "Aucun réglage : la carte affiche tous les comptes partagés.": "Sin ajustes: la tarjeta muestra todas las cuentas compartidas.",
    "Aucun élément.": "Ningún elemento.",
    "Aucune dépense pour l'instant.": "Todavía no hay gastos.",
    "Aucune dépense sur cette période.": "No hay gastos en este periodo.",
    "Aucune opération ne correspond aux critères.": "Ninguna operación coincide con los filtros.",
    "Aucune opération planifiée.": "No hay ninguna operación programada.",
    "Aucune opération sur cette période.": "No hay operaciones en este periodo.",
    "Aucune échéance dans les 30 prochains jours.": "No hay nada que venza en los próximos 30 días.",
    "Autre": "Otro",
    "Autre compte": "Otra cuenta",
    "Dépenses de la période choisie, rubrique par rubrique, en barres ou en camembert.": "Gastos del periodo elegido, categoría por categoría, en barras o en gráfico circular.",
    "Budget": "Presupuesto",
    "Budget introuvable.": "No se ha encontrado el presupuesto.",
    "Budget « {name} »": "Presupuesto «{name}»",
    "Budgets": "Presupuestos",
    "Carte": "Tarjeta",
    "Celui qui couvre le mois en cours": "El que cubre el mes actual",
    "Champs affichés (le montant l'est toujours) :": "Campos visibles (el importe siempre se muestra):",
    "Changer une date décale les suivantes": "Al cambiar una fecha, se desplazan las siguientes",
    "Chaque participant doit avoir un nom.": "Cada participante debe tener un nombre.",
    "Chaque échéance doit avoir un montant positif (le sens est celui de l'opération planifiée).": "Cada vencimiento debe tener un importe positivo (el sentido es el de la operación programada).",
    "Chargement…": "Cargando…",
    "Choisir l'autre compte du virement.": "Elige la otra cuenta de la transferencia.",
    "Choisir l'élément qui reçoit les opérations.": "Elige el elemento que recibirá las operaciones.",
    "Choisir un fichier pour le justificatif, ou choisir « Aucun ».": "Elige un archivo para el justificante, o elige «Ninguno».",
    "Classe": "Clase",
    "Classes": "Clases",
    "Clôturer et équilibrer": "Cerrar y saldar",
    "Clôturer « {name} » ? Les dépenses seront figées et les remboursements définitifs (le compte pourra être rouvert).": "¿Cerrar «{name}»? Los gastos quedarán bloqueados y los reembolsos serán definitivos (se podrá volver a abrir la cuenta).",
    "Clôturé le {date}": "Cerrado el {date}",
    "Clôturés": "Cerrados",
    "Code postal": "Código postal",
    "Compte": "Cuenta",
    "Compte clos": "Cuenta cerrada",
    "Votre compte Home Assistant n'a pas accès à My Bank.": "Tu cuenta de Home Assistant no tiene acceso a My Bank.",
    "Action refusée : votre compte Home Assistant n'a pas les droits nécessaires sur My Bank.": "Acción rechazada: tu cuenta de Home Assistant no tiene los permisos necesarios en My Bank.",
    "Compte introuvable.": "No se ha encontrado la cuenta.",
    "Compte par défaut": "Cuenta predeterminada",
    "Devise": "Divisa",
    "Code ISO 4217 sur 3 lettres (EUR, USD, GBP…). Celle de Home Assistant par défaut pour un nouveau compte.": "Código ISO 4217 de 3 letras (EUR, USD, GBP…). Por defecto, la divisa de Home Assistant para una cuenta nueva.",
    "Les comptes sélectionnés n'ont pas tous la même devise : choisir des comptes dans une seule devise pour cette carte.": "Las cuentas seleccionadas no tienen todas la misma divisa: elige cuentas de una sola divisa para esta tarjeta.",
    "Choisis des comptes dans une seule devise : des comptes de devises différentes ne peuvent pas être additionnés sur cette carte.": "Elige cuentas de una sola divisa: no se pueden sumar cuentas de divisas distintas en esta tarjeta.",
    "Préselectionné partout où un compte se choisit. Un seul compte à la fois ; le cocher ici décoche l'ancien.": "Preseleccionada en todos los sitios donde se elige una cuenta. Solo una a la vez; marcar esta desmarca la anterior.",
    "Compte partagé": "Cuenta compartida",
    "Comptes": "Cuentas",
    "Comptes affichés": "Cuentas visibles",
    "Comptes partagés": "Cuentas compartidas",
    "Comptes pris en compte": "Cuentas incluidas",
    "Comptes, opérations (pointage, ventilation, virements), échéancier, budgets, rubriques, classes et tiers — via My Bank API.": "Cuentas, operaciones (liquidación, desglose y transferencias), operaciones programadas, presupuestos, categorías, clases y beneficiarios — mediante My Bank API.",
    "Copier": "Copiar",
    "Courant": "Cuenta corriente",
    "Courses, restaurant…": "Compra, restaurante…",
    "Critères": "Filtros",
    "Critères ({n})": "Filtros ({n})",
    "Critères de recherche": "Criterios de búsqueda",
    "Créer": "Crear",
    "Créer et enchaîner": "Crear y continuar",
    "Créer et fermer": "Crear y cerrar",
    "Date": "Fecha",
    "Date du solde initial": "Fecha del saldo inicial",
    "Dates de la règle": "Fechas según la regla",
    "Dernière échéance au plus tard le": "Último vencimiento como máximo el",
    "Dernière échéance dans les {n} jours": "Último vencimiento dentro de {n} días",
    "Deux participants portent le même nom.": "Dos participantes tienen el mismo nombre.",
    "Du": "Desde",
    "Du début du budget au mois en cours": "Desde el inicio del presupuesto hasta el mes actual",
    "Dé-rapprocher cette opération (elle reste pointée) ?": "¿Deshacer la conciliación de esta operación (seguirá marcada)?",
    "Dé-rapprocher et dé-pointer cette opération ?": "¿Deshacer la conciliación y desmarcar esta operación?",
    "Dépense": "Gasto",
    "Dépense de {amount} enregistrée{who} ({account}, {date}).": "Gasto de {amount} guardado{who} ({account}, {date}).",
    "Dépenses": "Gastos",
    "Dépenses ({n})": "Gastos ({n})",
    "Dépenses communes d'un groupe : qui paie la prochaine, qui doit combien à qui à la clôture.": "Gastos compartidos de un grupo: quién paga la próxima vez y quién debe cuánto a quién al cerrar.",
    "Dépenses par rubrique": "Gastos por categoría",
    "Déplacer": "Mover",
    "Déplacer les {count} opération(s) de « {name} » vers « {target} » ?": "¿Mover las {count} operaciones de «{name}» a «{target}»?",
    "Déplacer les {count} opération(s) de « {name} »{hint}, et ses planifications, vers :": "¿Mover las {count} operaciones de «{name}»{hint}, y sus operaciones programadas, a:",
    "Déplacer ses opérations vers…": "Mover sus operaciones a…",
    "Déplier (montants sous-rubriques comprises)": "Desplegar (incluye los importes de las subcategorías)",
    "E-mail": "Correo electrónico",
    "Effacer": "Borrar",
    "En cours": "Abierta",
    "Enregistrer": "Guardar",
    "Enregistrer la grille": "Guardar la tabla",
    "Enregistrer par défaut": "Guardar como predeterminado",
    "Espèces": "Efectivo",
    "Fermer": "Cerrar",
    "Fichier": "Archivo",
    "Fichier actuel : {name} (choisir un autre fichier le remplace)": "Archivo actual: {name} (elegir otro archivo lo sustituye)",
    "Fin": "Fin",
    "Historique du solde d'un ou plusieurs comptes (ligne), période réglable.": "Historial del saldo de una o varias cuentas (gráfico de líneas), con periodo configurable.",
    "Horizon": "Horizonte",
    "Il faut au moins deux participants.": "Se necesitan al menos dos participantes.",
    "Inactive : rien ne sera inscrit": "Inactiva: no se registrará nada",
    "Inclure les opérations rapprochées (les soldes rapprochés des deux comptes changent)": "Incluir las operaciones conciliadas (cambiarán los saldos conciliados de ambas cuentas)",
    "Indifférent": "Cualquiera",
    "Indiquer la première échéance et la fin": "Indicar el primer vencimiento y el final",
    "Indiquer un lien pour le justificatif, ou choisir « Aucun ».": "Indica un enlace para el justificante, o elige «Ninguno».",
    "Jamais": "Nunca",
    "Jours d'anticipation": "Días de antelación",
    "Jusqu'à la fin du mois précédent": "Hasta el final del mes anterior",
    "Justificatif": "Justificante",
    "L'échéancier « {label} » arrive à terme : dernière échéance le {date} ({when})": "El plan de pagos «{label}» está a punto de terminar: último vencimiento el {date} ({when})",
    "La planification a été enregistrée : vérifier ses montants (Échéances).": "La operación programada se ha guardado: revisa sus importes (Vencimientos).",
    "La planification a été enregistrée mais laissée inactive : vérifier ses montants (Échéances) puis la réactiver.": "La operación programada se ha guardado, pero está inactiva: revisa sus importes (Vencimientos) y vuelve a activarla.",
    "La planification « {label} » arrive à terme : dernière échéance le {date} ({when})": "La operación programada «{label}» está a punto de terminar: último vencimiento el {date} ({when})",
    "Le fichier dépasse {n} Mio.": "El archivo supera los {n} MiB.",
    "Le mois en cours est hors du budget.": "El mes actual queda fuera del presupuesto.",
    "Libellé": "Descripción",
    "Libellé / notes": "Descripción / notas",
    "Lien": "Enlace",
    "Ligne": "Línea",
    "Masquer cette alerte": "Ocultar esta alerta",
    "Mobile": "Móvil",
    "Mode": "Modo",
    "Mode de règlement": "Método de pago",
    "Modifier": "Editar",
    "Modifier l'opération": "Editar la operación",
    "Moins de champs": "Menos campos",
    "Mois en cours": "Mes actual",
    "Montant": "Importe",
    "Montant invalide (saisir un montant positif ; le type indique le sens).": "Importe no válido (introduce un importe positivo; el tipo indica el sentido).",
    "Montant invalide (saisir un montant positif).": "Importe no válido (introduce un importe positivo).",
    "Montant invalide : « {value} »": "Importe no válido: «{value}»",
    "Montant max.": "Importe máximo",
    "Montant min.": "Importe mínimo",
    "Montants et dates par échéance": "Importes y fechas de cada vencimiento",
    "Montants positifs (le type donne le sens) ; ⇓ recopie un montant sur les échéances suivantes. Une date changée (trou dans l'échéancier, report) ne suit plus la règle ; « Dates de la règle » les rétablit toutes. Les échéances déjà saisies ne se modifient pas ici.": "Importes positivos (el tipo indica el sentido); ⇓ copia un importe a los siguientes vencimientos. Si se cambia una fecha (hueco en el plan de pagos, aplazamiento), deja de seguir la regla; «Fechas según la regla» las restablece todas. Aquí no se pueden modificar los vencimientos ya registrados.",
    "Montants positifs, dans le sens de la rubrique (300 = 300 € de dépense prévus). ⇉ recopie le dernier montant saisi de la ligne sur les mois suivants. Une rubrique repliée (▸) affiche ses montants sous-rubriques comprises. Les lignes en majuscules totalisent chaque type ; « Total … » totalise une rubrique mère et ses sous-rubriques.": "Importes positivos según el sentido de la categoría (300 = 300 € de gasto previsto). ⇉ copia el último importe introducido de la fila a los meses siguientes. Una categoría contraída (▸) muestra sus importes, incluidas las subcategorías. Las filas en mayúsculas suman cada tipo; «Total …» suma una categoría superior y sus subcategorías.",
    "My Bank": "My Bank",
    "My Bank — budget": "My Bank — presupuesto",
    "My Bank — comptes partagés": "My Bank — cuentas compartidas",
    "My Bank — dépenses par rubrique": "My Bank — gastos por categoría",
    "My Bank — saisie rapide": "My Bank — entrada rápida",
    "My Bank — soldes d'un compte": "My Bank — saldos de una cuenta",
    "My Bank — échéances à venir": "My Bank — próximos vencimientos",
    "My Bank — évolution du solde": "My Bank — evolución del saldo",
    "Ne rien saisir d'office avant le": "No registrar nada automáticamente antes del",
    "Niveaux de rubriques affichés (1 = rubriques racines)": "Niveles de categorías visibles (1 = categorías principales)",
    "Nom": "Nombre",
    "Nom abrégé": "Nombre abreviado",
    "Nom du nouveau budget": "Nombre del nuevo presupuesto",
    "Nombre d'échéances": "Número de vencimientos",
    "Nombre de mois": "Número de meses",
    "Non": "No",
    "Non pointée": "Sin liquidar",
    "Non rapprochée": "No conciliada",
    "Notes": "Notas",
    "Nouvelle opération": "Nueva operación",
    "Numéro": "Número",
    "N°": "N.º",
    "N° de chèque": "Número de cheque",
    "Opération": "Operación",
    "Opération planifiée": "Operación programada",
    "Opérations": "Operaciones",
    "Opérations planifiées": "Operaciones programadas",
    "Oui": "Sí",
    "Ouvrir le justificatif": "Abrir el justificante",
    "Par défaut : le tiers": "Predeterminado: el beneficiario",
    "Parent": "Superior",
    "Part": "Parte",
    "Partages": "Repartir gastos",
    "Participant": "Participante",
    "Participants": "Participantes",
    "Participants (toi compris), au moins deux": "Participantes (incluido tú), al menos dos",
    "Payé": "Pagado",
    "Payé par": "Pagado por",
    "Personne ne doit rien : chacun a payé sa part.": "Nadie debe nada: cada persona ha pagado su parte.",
    "Plage de dates…": "Intervalo de fechas…",
    "Plage de mois…": "Intervalo de meses…",
    "Pointé": "Liquidado",
    "Pointée": "Liquidada",
    "Pointée / rapprochée": "Liquidada / conciliada",
    "Pour équilibrer si l'on clôturait maintenant": "Para saldar si se cerrara ahora",
    "Premier compte": "Primera cuenta",
    "Premier mois": "Primer mes",
    "Première échéance": "Primer vencimiento",
    "Première échéance le {date} (montant variable, voir la grille), {freq}": "Primer vencimiento el {date} (importe variable, ver la tabla), {freq}",
    "{base}, dernière échéance le {date}": "{base}, último vencimiento el {date}",
    "Première échéance le {date} d'un montant de {amount}, {freq}": "Primer vencimiento el {date} por {amount}, {freq}",
    "Prochaine dépense :": "Próximo gasto:",
    "Prochaine dépense : {name}.": "Próximo gasto: {name}.",
    "Prénom": "Nombre",
    "Prévu": "Previsto",
    "Période": "Periodo",
    "Périodique (montant fixe)": "Periódico (importe fijo)",
    "Rafraîchir la liste selon les critères sélectionnés": "Actualizar la lista según los filtros seleccionados",
    "Rapprochement": "Conciliación",
    "Rapproché": "Conciliado",
    "Rapproché :": "Conciliado:",
    "Rapprochée": "Conciliada",
    "Sélection multiple": "Selección múltiple",
    "Tout sélectionner": "Seleccionar todo",
    "Tout désélectionner": "Deseleccionar todo",
    "Modifier la sélection…": "Modificar la selección…",
    "1 opération sélectionnée": "1 movimiento seleccionado",
    "{n} opérations sélectionnées": "{n} movimientos seleccionados",
    "Ne pas modifier": "No modificar",
    "— Aucune —": "— Ninguna —",
    "Vider le tiers (laisser le champ ci-dessus vide)": "Vaciar el beneficiario (dejar el campo anterior vacío)",
    "Appliquer à {n} opération(s)": "Aplicar a {n} movimiento(s)",
    "Choisir au moins un champ à modifier (rubrique, classe, tiers ou état).": "Elegir al menos un campo a modificar (categoría, clase, beneficiario o estado).",
    "{n} opération(s) rapprochée(s) dans la sélection : les dé-rapprocher ?": "{n} operación(es) conciliada(s) en la selección: ¿deshacer la conciliación?",
    "La date « Du » doit être antérieure ou égale à la date « Au ».": "La fecha «Desde» debe ser anterior o igual a la fecha «Hasta».",
    "{n} opération(s) ventilée(s) ignorée(s) pour la rubrique/classe (le tiers a quand même été appliqué).": "{n} movimiento(s) con desglose omitido(s) para categoría/clase (el beneficiario se aplicó de todos modos).",
    "Recette": "Ingreso",
    "Recette de {amount} enregistrée{who} ({account}, {date}).": "Ingreso de {amount} guardado{who} ({account}, {date}).",
    "Recettes": "Ingreso",
    "Rechercher…": "Buscar…",
    "Recopier ce montant sur les échéances suivantes": "Copiar este importe a los siguientes vencimientos",
    "Recopier le dernier montant saisi sur les mois suivants": "Copiar el último importe introducido a los meses siguientes",
    "Remarque": "Notas",
    "Remboursements à faire": "Reembolsos pendientes",
    "Replier": "Contraer",
    "Reste à ventiler : {n}": "Pendiente de distribuir: {n}",
    "Retirer": "Quitar",
    "Retirer la ligne": "Quitar la línea",
    "Retour": "Volver",
    "Rien de prévu ce mois-ci.": "No hay nada previsto para este mes.",
    "Rien de prévu sur la période.": "No hay nada previsto en este periodo.",
    "Rouvrir": "Volver a abrir",
    "Rubrique": "Categoría",
    "Rubrique par défaut": "Categoría predeterminada",
    "Rubrique racine ; hérité sinon.": "Categoría principal; heredado en los demás casos.",
    "Rubriques": "Categorías",
    "Réalisation": "Progreso",
    "Réalisé": "Realizado",
    "Réalisé / prévu et barres de réalisation par rubrique, niveaux réglables.": "Importes reales y previstos, y barras de progreso por categoría; niveles configurables.",
    "Réinitialiser les critères": "Restablecer filtros",
    "Réinitialiser vue par défaut": "Restablecer la vista predeterminada",
    "Rétablir": "Restaurar",
    "Saisi dans la grille": "Introducido en la tabla",
    "Saisie": "Registrado",
    "Saisie d'opérations : compte par défaut et champs affichés réglables, pré-remplissage par le tiers.": "Registro de operaciones: cuenta predeterminada y campos visibles configurables; autocompletado a partir del beneficiario.",
    "Saisie|vue": "Planificación",
    "Saisir l'opération maintenant": "Registrar la operación ahora",
    "Saisir automatiquement": "Registrar automáticamente",
    "Saisie automatique de toutes les opérations": "Registro automático de todas las operaciones",
    "jours avant le 1er du mois": "días antes del día 1 del mes",
    "Utiliser le réglage global": "Usar el ajuste global",
    "réglage global": "ajuste global",
    "réglage global ({date})": "ajuste global ({date})",
    "Sans rubrique": "Sin categoría",
    "Sans ventilation": "Sin desglose",
    "Sauter": "Omitir",
    "Sauter cette échéance": "Omitir este vencimiento",
    "Sauter cette échéance (elle ne sera pas saisie) ?": "¿Omitir este vencimiento (no se registrará)?",
    "Saisir cette opération maintenant ?": "¿Registrar este movimiento ahora?",
    "Sautée": "Omitida",
    "Section inconnue.": "Sección desconocida.",
    "Solde": "Saldo",
    "Solde :": "Saldo:",
    "Solde = payé − part : positif, la personne doit recevoir ; négatif, elle doit verser.": "Saldo = pagado − parte: si es positivo, la persona debe recibir; si es negativo, debe pagar.",
    "Solde banque (pointé)": "Saldo bancario (liquidado)",
    "Solde banque :": "Saldo bancario:",
    "Solde du compte sur la période": "Saldo de la cuenta durante el periodo",
    "Solde du site bancaire": "Saldo del sitio web del banco",
    "Solde initial": "Saldo inicial",
    "Solde prévisionnel": "Saldo previsto",
    "Solde prévisionnel, solde banque (pointé) et rapproché d'un compte.": "Saldo previsto, saldo bancario liquidado y saldo conciliado de una cuenta.",
    "Solde prévu (recettes − dépenses + épargne)": "Saldo previsto (ingresos − gastos + ahorro)",
    "Solde prévu (recettes − dépenses − épargne)": "Saldo previsto (ingresos − gastos − ahorro)",
    "Suivi": "Seguimiento",
    "Supprimer": "Eliminar",
    "Supprimer ce compte ?": "¿Eliminar esta cuenta?",
    "Supprimer ce tiers ?": "¿Eliminar este beneficiario?",
    "Supprimer ce virement (les deux opérations) ?": "¿Eliminar esta transferencia (ambas operaciones)?",
    "Supprimer cette classe ?": "¿Eliminar esta clase?",
    "Supprimer cette opération ?": "¿Eliminar esta operación?",
    "Supprimer cette rubrique ?": "¿Eliminar esta categoría?",
    "Supprimer la dépense « {label} » de {amount} ?": "¿Eliminar el gasto «{label}» de {amount}?",
    "Supprimer le budget « {name} » et tous ses montants ?": "¿Eliminar el presupuesto «{name}» y todos sus importes?",
    "Supprimer « {label} » ? Les opérations déjà saisies restent.": "¿Eliminar «{label}»? Se conservarán las operaciones ya registradas.",
    "Supprimer « {name} » ensuite": "Eliminar después «{name}»",
    "Supprimer « {name} », ses participants et ses {n} dépense(s) ?": "¿Eliminar «{name}», a sus participantes y sus {n} gastos?",
    "Tableau de bord": "Panel",
    "Télécharger": "Descargar",
    "Télécharger la liste affichée au format CSV": "Descargar la lista mostrada en formato CSV",
    "Tiers": "Beneficiarios",
    "Tiers / autre compte": "Beneficiario / otra cuenta",
    "Tiers|champ": "Beneficiario",
    "Titre (facultatif)": "Título (opcional)",
    "Total": "Total",
    "Total {name}": "Total de {name}",
    "Total {total} · part de chacun {share}": "Total: {total} · parte de cada persona: {share}",
    "Tous": "Todas",
    "Tous cochés par défaut.": "Todas seleccionadas de forma predeterminada.",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes).": "Todas seleccionadas de forma predeterminada. Para comparar cuentas de escalas muy distintas, es preferible usar una tarjeta por cuenta (o grupo de cuentas).",
    "Tous cochés par défaut. Pour comparer des comptes d'échelles très différentes, préférer une carte par compte (ou groupe de comptes). Une seule devise à la fois.": "Todas seleccionadas de forma predeterminada. Para comparar cuentas de escalas muy distintas, es preferible usar una tarjeta por cuenta (o grupo de cuentas). Solo una divisa a la vez.",
    "Tous cochés par défaut. Une seule devise à la fois.": "Todas seleccionadas de forma predeterminada. Solo una divisa a la vez.",
    "Tous les": "Cada",
    "Tous les ans": "Cada año",
    "Tous les champs": "Todos los campos",
    "Tous les jours": "Cada día",
    "Tous les mois": "Cada mes",
    "Tous les trimestres": "Cada trimestre",
    "Tous les {n} ans": "Cada {n} años",
    "Tous les {n} jours": "Cada {n} días",
    "Tous les {n} mois": "Cada {n} meses",
    "Tous les {n} trimestres": "Cada {n} trimestres",
    "Tout déplier": "Desplegar todo",
    "Tout replier": "Contraer todo",
    "Toute la période": "Todo el periodo",
    "Toutes": "Todas",
    "Toutes les rubriques": "Todas las categorías",
    "Toutes les semaines": "Cada semana",
    "Toutes les {n} semaines": "Cada {n} semanas",
    "Type": "Tipo",
    "Type (dépense, recette, virement)": "Tipo (gasto, ingreso, transferencia)",
    "Téléphone": "Teléfono",
    "Un champ masqué reste pré-rempli depuis la dernière opération du tiers et enregistré ; la date est celle du jour.": "Un campo oculto se sigue rellenando automáticamente con los datos de la última operación del beneficiario y se guarda; la fecha es la de hoy.",
    "Un virement ne se ventile pas : choisir une seule rubrique.": "Una transferencia no se puede desglosar: elige una sola categoría.",
    "Un échéancier compte au plus {n} échéances : réduire la durée.": "Un plan de cuotas admite como máximo {n} vencimientos: reduce la duración.",
    "Unité": "Unidad",
    "Ventilation": "Desglose",
    "Ventilation complète": "Desglose completo",
    "Ventilation incomplète : chaque ligne doit avoir un montant.": "Desglose incompleto: cada línea debe tener un importe.",
    "Ventiler": "Desglose",
    "Ventilée ({n})": "Desglosada ({n})",
    "Vers": "Hasta",
    "Ville": "Ciudad",
    "Virement": "Transferencia",
    "Virement de {amount} enregistré : {from} → {to}.": "Transferencia de {amount} registrada: {from} → {to}.",
    "Virement depuis…": "Transferencia desde…",
    "Virement vers…": "Transferencia a…",
    "Virements": "Transferencias",
    "Voir": "Mostrar",
    "Voir les opérations de la rubrique (sous-rubriques comprises)": "Mostrar las operaciones de la categoría (incluidas las subcategorías)",
    "Voir ses échéances": "Mostrar sus vencimientos",
    "Volets affichés par cette carte (décoche ceux dont tu n'as pas besoin sur ce dashboard) :": "Pestañas visibles en esta tarjeta (desmarca las que no necesites en este panel):",
    "Week-end à la mer": "Fin de semana en la costa",
    "an(s)": "año(s)",
    "aujourd'hui": "hoy",
    "clôturé le {date}": "cerrado el {date}",
    "compte {id}": "cuenta {id}",
    "dans {n} jours": "dentro de {n} días",
    "de": "de",
    "demain": "mañana",
    "en retard": "vencida",
    "fin le {date}": "termina el {date}",
    "hors budget": "fuera del presupuesto",
    "inactive": "inactiva",
    "inscription auto le {date}": "registro automático el {date}",
    "jour(s)": "día(s)",
    "mois": "mes(es)",
    "payé par {name}": "pagado por {name}",
    "prochain": "siguiente",
    "prochain : {name}": "siguiente: {name}",
    "prochaine : {date}": "siguiente: {date}",
    "saisie manuelle": "registro manual",
    "semaine(s)": "semana(s)",
    "terminée": "finalizada",
    "trimestre(s)": "trimestre(s)",
    "{actual} réalisés sur {planned} prévus": "{actual} realizados de {planned} previstos",
    "{amount} payés par {name}.": "{amount} pagados por {name}.",
    "{base}, jusqu'au {date}": "{base}, hasta el {date}",
    "{base}, {n} fois": "{base}, {n} veces",
    "{done}/{total} générées": "{done}/{total} registradas",
    "{from} verse à {to}": "{from} paga a {to}",
    "{name} (copie)": "{name} (copia)",
    "{n} dépense(s)": "{n} gasto(s)",
    "{n} opération(s) déplacée(s) de « {name} » vers « {target} ».": "Se han movido {n} operaciones de «{name}» a «{target}».",
    "{n} opération(s) et {s} planification(s) déplacée(s) de « {name} » vers « {target} ».": "Se han movido {n} operaciones y {s} operaciones programadas de «{name}» a «{target}».",
    "{n} opération affichée selon les critères": "{n} movimiento mostrado según los criterios",
    "{n} opérations affichées selon les critères": "{n} movimientos mostrados según los criterios",
    "sur {all} · total {total}": "de {all} · total {total}",
    "{n} planification(s) arrivant à terme dans les {days} jours": "{n} operaciones programadas que terminan en los próximos {days} días",
    "{n} échéance(s) · total {total}": "{n} vencimiento(s) · total {total}",
    "{n} échéances au maximum : réduire la durée": "Como máximo {n} vencimientos: reduce la duración",
    "« {name} » a été supprimé.": "Se ha eliminado «{name}».",
    "« {name} » n'a pas pu être supprimé : {error}": "No se ha podido eliminar «{name}»: {error}",
    "À une date": "En una fecha",
    "À venir": "Próximos",
    "À venir (30 jours)": "Próximos (30 días)",
    "Écart": "Desviación",
    "Écart : {diff}": "Diferencia: {diff}",
    "Écart nul : tout est rapproché.": "Diferencia cero: todo está conciliado.",
    "Toutes les dates": "Todas las fechas",
    "Saisie dans le mauvais sens ? La retourner comblerait l'écart.": "¿Registrada con el signo contrario? Invertirla cerraría la diferencia.",
    "— {n} opération(s) peut-être saisie(s) dans le mauvais sens (en rouge)": "— {n} operación(es) posiblemente registrada(s) con el signo contrario (en rojo)",
    "Opération rapprochée : modifier son montant ou sa date change le solde rapproché. Continuer ?": "Operación conciliada: cambiar su importe o su fecha cambia el saldo conciliado. ¿Continuar?",
    "Écart positif = favorable (moins dépensé, plus reçu ou épargné). Montants des rubriques parentes, sous-rubriques comprises. ▾ / ▸ replie ou déplie une rubrique.": "Una desviación positiva es favorable (menos gastos, más ingresos o más ahorro). Los importes de las categorías principales incluyen sus subcategorías. ▾ / ▸ contrae o despliega una categoría.",
    "Échéance {n} : montant invalide (saisir un montant positif ; le type indique le sens).": "Vencimiento {n}: importe no válido (introduce un importe positivo; el tipo indica el sentido).",
    "Échéance {n} : sa date ({date}) précède celle de l'échéance {prev}.": "Vencimiento {n}: su fecha ({date}) es anterior a la del vencimiento {prev}.",
    "Échéances": "Vencimientos",
    "Échéances des 7 prochains jours": "Vencen en los próximos 7 días",
    "Échéances à venir": "Próximos vencimientos",
    "Échéancier": "Planificación",
    "Échéancier (montant par échéance)": "Plan de pagos (importe por vencimiento)",
    "Épargne": "Ahorro",
    "État": "Estado",
    "Évolution du solde": "Evolución del saldo",
    "à": "a",
    "échéancier": "plan de pagos",
    "— (racine)": "— (nivel superior)",
    "— choisir —": "— elegir —",
    "Aide": "Ayuda",
    "Pour commencer": "Primeros pasos",
    "Trois étapes avant ta première saisie, pas plus.": "Tres pasos antes de registrar la primera operación. Nada más.",
    "Crée tes comptes (onglet Comptes) : compte courant, livret, carte…": "Crea tus cuentas (pestaña Cuentas): cuenta corriente, cuenta de ahorro, tarjeta…",
    "Crée quelques rubriques (onglet Rubriques) : Alimentation, Logement, Salaire… Pas besoin d'être exhaustif, tu complèteras plus tard.": "Crea algunas categorías (pestaña Categorías): Alimentación, Vivienda, Sueldo… No hace falta incluirlo todo; podrás completar la lista más adelante.",
    "Saisis tes opérations (onglet Opérations) : choisis le compte, puis « + Ajouter ». Pense à sélectionner la rubrique correspondant à l'opération.": "Registra tus operaciones (pestaña Operaciones): elige la cuenta y pulsa «+ Añadir». Recuerda seleccionar la categoría correspondiente a la operación.",
    "Une rubrique mal choisie ne bloque rien : elle se change à tout moment, même après coup.": "Elegir mal una categoría no es un problema: puedes cambiarla cuando quieras, incluso después.",
    "Pointage & rapprochement": "Liquidación y conciliación",
    "Deux niveaux de vérification, à ne pas confondre.": "Dos niveles de comprobación que no debes confundir.",
    "Pointée : tu as vérifié que l'opération existe bien sur le site de ta banque. C'est ton suivi personnel, au jour le jour.": "Liquidada: has comprobado que la operación aparece en el sitio web de tu banco. Es tu seguimiento personal del día a día.",
    "Rapprochée : l'opération correspond définitivement au relevé bancaire officiel. Une fois rapprochée, elle ne doit plus bouger.": "Conciliada: la operación coincide definitivamente con el extracto bancario oficial. Una vez conciliada, no debería volver a cambiar.",
    "En pratique : pointe au fil de l'eau, rapproche à la réception de chaque relevé.": "En la práctica: marca las operaciones sobre la marcha y concílialas al recibir cada extracto.",
    "Le module d'aide au rapprochement": "El asistente de conciliación",
    "Un écart entre ton solde et celui de la banque ? Le bouton « Rapprochement » (onglet Opérations) t'aide à le retrouver :": "¿Hay una diferencia entre tu saldo y el del banco? El botón «Conciliación» (pestaña Operaciones) te ayuda a encontrarla:",
    "Tu saisis le solde affiché sur le site de ta banque.": "Introduce el saldo que aparece en el sitio web de tu banco.",
    "L'écart avec ton solde pointé (banque) s'affiche aussitôt.": "La diferencia con el saldo bancario de las operaciones liquidadas aparece al instante.",
    "S'il correspond exactement au montant d'une opération visible, elle est surlignée : doublon ou oubli probable.": "Si coincide exactamente con el importe de una operación visible, se resalta esa fila: probablemente hay un duplicado o falta una operación.",
    "Pointe ou rapproche les opérations une à une : l'écart se recalcule automatiquement à chaque fois.": "Marca o concilia las operaciones una a una: la diferencia se recalcula automáticamente cada vez.",
    "Concepts": "Conceptos",
    "où vit l'argent : banque, livret, carte…": "Dónde está el dinero: cuenta bancaria, cuenta de ahorro, tarjeta…",
    "un mouvement d'argent : dépense, recette ou virement.": "Un movimiento de dinero: un gasto, un ingreso o una transferencia.",
    "à quoi sert l'argent : Alimentation, Loisirs… Utilisée par le budget et les graphiques. Son type (dépense ou recette) n'est qu'indicatif : rien n'empêche d'y rattacher une opération dans l'autre sens si besoin (un remboursement sur une rubrique de dépense, par exemple).": "Para qué sirve el dinero: Alimentación, Ocio… Lo utilizan el presupuesto y los gráficos. Su tipo (gasto o ingreso) solo orienta el presupuesto: si hace falta, se puede asociar una operación de sentido contrario (por ejemplo, un reembolso a una categoría de gastos).",
    "une étiquette facultative, transversale aux rubriques (ex. « Vacances 2026 »).": "Una clase opcional que agrupa operaciones de distintas categorías (p. ej., «Vacaciones 2026»).",
    "qui reçoit ou envoie l'argent : un magasin, une personne…": "Quién recibe o envía el dinero: una tienda, una persona…",
    "répartir une seule opération entre plusieurs rubriques (un ticket de supermarché, par exemple, pour séparer alimentation et petit électroménager).": "Distribuir una sola operación entre varias categorías (por ejemplo, un ticket de supermercado para separar alimentación y pequeños electrodomésticos).",
    "de l'argent qui change de compte sans être ni dépense ni recette.": "Dinero que pasa de una cuenta a otra sin ser un gasto ni un ingreso.",
    "Rubriques vs Classes": "Categorías y clases",
    "La rubrique est obligatoire et structurante : elle alimente le budget, le tableau de bord et les graphiques. Chaque opération doit en avoir une.": "La categoría es obligatoria y estructural: nutre el presupuesto, el panel y los gráficos. Todas las operaciones deben tener una.",
    "La classe est facultative et purement analytique : une étiquette pour regrouper des opérations qui traversent plusieurs rubriques (un voyage avec transport, hôtel et restos, par exemple). Elle n'a aucun impact sur le budget ni sur les totaux.": "Una clase es opcional y puramente analítica: agrupa operaciones de varias categorías (por ejemplo, un viaje con transporte, hotel y restaurantes). No afecta al presupuesto ni a los totales.",
    "En résumé : la rubrique est indispensable, la classe est un confort pour filtrer et analyser après coup.": "En resumen: la categoría es imprescindible; la clase facilita el filtrado y el análisis posterior.",
    "Pour les opérations qui reviennent : salaire, loyer, abonnements, crédits…": "Para las operaciones recurrentes: sueldo, alquiler, suscripciones, préstamos…",
    "Mode périodique : même montant, à intervalle régulier (ex. un abonnement mensuel).": "Modo periódico: mismo importe a intervalos regulares (p. ej., una suscripción mensual).",
    "Mode échéancier : un nombre fixe d'échéances comptées, comme un crédit (fin automatique à la dernière mensualité). Le montant peut varier d'une échéance à l'autre.": "Modo de plan de pagos: un número fijo de vencimientos, como un préstamo (termina automáticamente con la última cuota). El importe puede variar en cada vencimiento.",
    "Les échéances à venir s'affichent sur le tableau de bord, et peuvent s'inscrire automatiquement ou être saisies à la main le jour venu. Une planification qui arrive à sa fin te prévient par une alerte.": "Los próximos vencimientos aparecen en el panel y se pueden registrar automáticamente o a mano cuando llegue el momento. Una operación programada que esté a punto de terminar te avisará con una alerta.",
    "Compare ce que tu comptes dépenser ou recevoir par rubrique (le prévu) à ce qui s'est vraiment passé (le réalisé).": "Compara lo que prevés gastar o ingresar por categoría (previsto) con lo que ha ocurrido realmente (realizado).",
    "Se règle mois par mois, rubrique par rubrique.": "Se configura mes a mes y categoría por categoría.",
    "Barres de progression et tableau de bord pour repérer les dérives en un coup d'œil.": "Las barras de progreso y el panel permiten detectar desviaciones de un vistazo.",
    "Pour suivre des dépenses communes, indépendamment des comptes bancaires : colocation, voyage entre amis, dépenses de couple…": "Para controlar gastos compartidos, independientemente de las cuentas bancarias: compañeros de piso, viajes con amigos, gastos en pareja…",
    "Chaque participant enregistre ce qu'il a payé.": "Cada participante registra lo que ha pagado.",
    "L'appli calcule qui doit combien à qui pour équilibrer.": "La aplicación calcula quién debe cuánto a quién para saldar las cuentas.",
    "Totalement indépendant de tes comptes et opérations bancaires : ça ne touche pas tes soldes.": "Totalmente independiente de tus cuentas y operaciones bancarias: no afecta a tus saldos.",
    "Rapprochée veut dire confirmée des deux côtés : rapprochée dans My Bank, et cochée sur le site de ta banque (beaucoup de banques affichent une icône ✓ sur chaque opération confirmée, comme dans l'exemple ci-dessous).": "«Conciliada» significa que está confirmada por ambas partes: en My Bank y en el sitio web de tu banco (muchos bancos muestran un icono ✓ en cada operación confirmada, como en el ejemplo siguiente).",
    "Dans My Bank": "En My Bank",
    "Sur le site de ta banque (exemple)": "En el sitio web de tu banco (ejemplo)",
    "Café du Coin": "Café de la Esquina",
    "Restaurants": "Restaurantes",
    "Pharmacie Lenoir": "Farmacia Lenoir",
    "Santé": "Salud",
    "Salaire": "Sueldo",
    "Boulangerie": "Panadería",
    "Alimentation": "Alimentación",
    "CAFE DU COIN FR": "CAFÉ DE LA ESQUINA FR",
    "PHARMACIE LENOIR": "FARMACIA LENOIR",
    "VIREMENT SALAIRE": "TRANSFERENCIA SUELDO",
    "Virements reçus": "Transferencias recibidas",
    "Pas encore sur le relevé": "Aún no aparece en el extracto",
    "Cas pratique": "Ejemplo práctico",
    "L'opération Salaire est pointée car elle apparaît sur le site de la banque et compte dans le solde ; elle est rapprochée parce qu'elle y a été cochée comme telle.": "La operación Sueldo está liquidada porque aparece en el sitio web del banco y cuenta para el saldo; está conciliada porque allí también se ha marcado como tal.",
    "L'opération Pharmacie Lenoir est seulement pointée : elle apparaît sur le site de la banque, mais la coche de rapprochement n'y est pas encore disponible.": "La operación Farmacia Lenoir solo está liquidada: aparece en el sitio web del banco, pero la opción para conciliarla aún no está disponible.",
    "L'opération Café du Coin est à pointer puisqu'elle apparaît sur le site de la banque. Elle pourra aussi être rapprochée dans My Bank dès qu'elle sera cochée sur le site, la coche y étant disponible.": "La operación Café de la Esquina debe marcarse como liquidada porque aparece en el sitio web del banco. También se podrá conciliar en My Bank en cuanto se marque en la web, donde esa opción está disponible.",
    "L'opération Boulangerie n'est ni à pointer ni à rapprocher : elle ne figure pas encore sur le site de la banque, donc pas dans le solde banque — mais elle compte déjà dans le solde prévisionnel.": "La operación Panadería no debe marcarse como liquidada ni conciliarse: todavía no aparece en el sitio web del banco, así que no figura en el saldo bancario, aunque ya cuenta para el saldo previsto.",
    "Année précédente": "Año anterior",
    "Durée du budget (jusqu'au mois en cours)": "Duración del presupuesto (hasta el mes actual)",
    "Respect du budget « {name} »": "Cumplimiento del presupuesto «{name}»",
    "aucun budget": "sin presupuesto",
    "rien de prévu": "nada previsto",
    "en cours": "en curso",
    "mois en cours": "mes actual",
    "Dépenses : sous 100 %, le budget est tenu. Recettes et épargne : à 100 % ou plus, l'objectif est atteint.": "Gastos: por debajo del 100 %, se cumple el presupuesto. Ingresos y ahorro: al 100 % o más, se alcanza el objetivo.",
    "Types affichés": "Tipos mostrados",
    "Tous cochés par défaut. Les mois hors du budget choisi sont pris dans un autre budget du même compte, s'il y en a un.": "Todos marcados por defecto. Los meses fuera del presupuesto elegido se toman de otro presupuesto de la misma cuenta, si lo hay.",
    "My Bank — respect du budget": "My Bank — cumplimiento del presupuesto",
    "Réalisé / prévu en %, mois par mois, des recettes, dépenses et épargne d'un budget, avec le 100 % en pointillés.": "Real / previsto en %, mes a mes, de los ingresos, gastos y ahorro de un presupuesto, con el 100 % en línea discontinua.",
    "Date limite de paiement": "Fecha límite de pago",
    "Délai de paiement (jours)": "Plazo de pago (días)",
    "Vide : pas de date limite. 0 : le jour de l'opération.": "Vacío: sin fecha límite. 0: el día del movimiento.",
    "aucune": "ninguna",
    "limite le {date}": "vence el {date}",
    "Impayée": "Impagada",
    "À payer": "Por pagar",
    "Impayée : « {label} » ({amount}), date limite le {date} ({when})": "Impagada: «{label}» ({amount}), vence el {date} ({when})",
    "À payer : « {label} » ({amount}), date limite le {date} ({when})": "Por pagar: «{label}» ({amount}), vence el {date} ({when})",
    "Marquer l'opération comme pointée (payée)": "Marcar el movimiento como liquidado (pagado)",
    "Pointer": "Liquidar",
    "… et {n} autre(s)": "… y {n} más",
    "{n} opération(s) impayée(s), date limite dépassée : {amount}": "{n} movimiento(s) impagado(s), fecha límite vencida: {amount}",
    "{n} opération(s) à payer aujourd'hui : {amount}": "{n} movimiento(s) por pagar hoy: {amount}",
    "{n} opération(s) à payer dans les {days} jours : {amount}": "{n} movimiento(s) por pagar en {days} días: {amount}",
    "Une opération peut avoir une date limite de paiement (facultative ; une planification peut la poser sur les opérations qu'elle génère, en jours après leur date). Tant qu'elle n'est pas pointée, elle est signalée en orange quelques jours avant (délai réglé dans les options de l'intégration), puis en rouge comme impayée une fois la date limite dépassée. La pointer fait disparaître l'alerte.": "Un movimiento puede tener una fecha límite de pago (opcional; un movimiento programado puede fijarla en los movimientos que genera, en días después de su fecha). Mientras no esté liquidado, se marca en naranja unos días antes (plazo fijado en las opciones de la integración) y luego en rojo como impagado una vez pasada la fecha límite. Al liquidarlo desaparece el aviso.",
    "Action": "Acción",
    "Afficher les lignes déjà importées": "Mostrar las líneas ya importadas",
    "Ajustement de solde": "Ajuste de saldo",
    "Ajuster le solde": "Ajustar saldo",
    "Analyse du fichier…": "Leyendo el archivo…",
    "Analyser le fichier": "Leer el archivo",
    "Annuler cet import": "Deshacer esta importación",
    "Annuler cet import ? Les opérations qu'il a créées sont supprimées, celles qu'il a complétées retrouvent leur état d'avant.": "¿Deshacer esta importación? Los movimientos que creó se eliminan y los que completó vuelven a su estado anterior.",
    "Automatique": "Automático",
    "Choisir le fichier du relevé.": "Elige el archivo del extracto.",
    "Colonnes du fichier CSV": "Columnas del archivo CSV",
    "Compléter l'opération du {date} : {label} ({gap})": "Completar el movimiento del {date}: {label} ({gap})",
    "Complétées": "Completados",
    "Crédit": "Abono",
    "Crée une opération de l'écart (frais, intérêts, carte sans relevé…) pour que le solde pointé égale le solde saisi": "Crea un movimiento por la diferencia (comisiones, intereses, tarjeta sin extracto…) para que el saldo punteado sea igual al introducido",
    "Créer une opération": "Crear un movimiento",
    "Créer une opération « Ajustement de solde » de {amount}, pointée et datée d'aujourd'hui, pour que le solde pointé égale le solde saisi ?": "¿Crear un movimiento «Ajuste de saldo» de {amount}, punteado y con fecha de hoy, para que el saldo punteado sea igual al introducido?",
    "Créées": "Creados",
    "Débit": "Cargo",
    "Déjà importée": "Ya importado",
    "Fichier du relevé": "Archivo del extracto",
    "Fichier lu : {name} (en choisir un autre pour le remplacer)": "Archivo leído: {name} (elige otro para sustituirlo)",
    "Format": "Formato",
    "Format de la date": "Formato de fecha",
    "Ignorer cette ligne": "Omitir esta línea",
    "Import annulé : {deleted} opération(s) supprimée(s), {restored} remise(s) dans leur état d'avant.": "Importación deshecha: {deleted} movimiento(s) eliminado(s), {restored} devuelto(s) a su estado anterior.",
    "Import terminé : {created} opération(s) créée(s), {matched} complétée(s), {skipped} ignorée(s).": "Importación terminada: {created} movimiento(s) creado(s), {matched} completado(s), {skipped} omitido(s).",
    "Importer": "Importar",
    "Importer : {create} à créer, {match} à compléter": "Importar: {create} por crear, {match} por completar",
    "Importer un relevé dans « {account} »": "Importar un extracto en «{account}»",
    "Importer un relevé de la banque (CSV, OFX, CAMT.053, MT940, QIF)": "Importar un extracto bancario (CSV, OFX, CAMT.053, MT940, QIF)",
    "Imports précédents de ce compte ({n})": "Importaciones anteriores de esta cuenta ({n})",
    "Importé le": "Importado el",
    "L'import se fait compte par compte : choisir un compte": "Se importa cuenta por cuenta: elige una cuenta",
    "Libellé (colonnes réunies)": "Concepto (columnas unidas)",
    "Libellé de la banque": "Concepto del banco",
    "Libellé de la banque : {label}": "Concepto del banco: {label}",
    "Lignes à sauter avant le tableau": "Líneas que omitir antes de la tabla",
    "Montant (signé)": "Importe (con signo)",
    "Montant : une colonne signée, ou une colonne Débit et une colonne Crédit. Une colonne « Sens » (D/C, Af/Bij…) rend négatif un montant toujours positif.": "Importe: una columna con signo, o una columna Cargo y una columna Abono. Una columna «Sentido» (D/C, Af/Bij…) vuelve negativo un importe siempre positivo.",
    "Première ligne = noms des colonnes": "Primera línea = nombres de columna",
    "Relevé téléchargé sur le site de la banque : CSV, OFX/QFX, CAMT.053, MT940 ou QIF. Rien n'est enregistré avant « Importer ». Une ligne déjà importée est ignorée ; une ligne de même montant qu'une opération saisie à la main, à quelques jours près, la complète au lieu de créer un doublon.": "Extracto descargado de la web del banco: CSV, OFX/QFX, CAMT.053, MT940 o QIF. No se guarda nada antes de «Importar». Una línea ya importada se omite; una línea con el mismo importe que un movimiento introducido a mano, con pocos días de diferencia, lo completa en lugar de crear un duplicado.",
    "Relire avec ces colonnes": "Volver a leer con estas columnas",
    "Retenir cet écart pour les prochains imports": "Recordar este margen para las próximas importaciones",
    "Référence de la banque": "Referencia del banco",
    "Sens (débit / crédit)": "Sentido (cargo / abono)",
    "Solde du relevé au {date} : {statement} · solde pointé du compte après import : {after} · écart : {diff}": "Saldo del extracto el {date}: {statement} · saldo punteado de la cuenta tras la importación: {after} · diferencia: {diff}",
    "Séparateur": "Separador",
    "Séparateur décimal": "Separador decimal",
    "Tabulation": "Tabulación",
    "Tout ce relevé est déjà importé.": "Todo este extracto ya está importado.",
    "Dans My Bank, absentes du relevé : {n} opération(s), total {total} (dont pointées ou rapprochées : {pointed})": "En My Bank, ausentes del extracto: {n} operación(es), total {total} (liquidadas o conciliadas: {pointed})",
    "Opérations du compte du {first} au {last} qu'aucune ligne du fichier ne reconnaît : doublon saisi à la main, opération pointée avant son passage à la banque, montant mal saisi… Quand tout le relevé est déjà dans le compte, un écart de solde vient de là.": "Operaciones de la cuenta del {first} al {last} que ninguna línea del archivo reconoce: duplicado introducido a mano, operación liquidada antes de pasar por el banco, importe mal introducido… Cuando todo el extracto ya está en la cuenta, una diferencia de saldo viene de aquí.",
    "importée depuis un autre relevé": "importada desde otro extracto",
    "Aucune opération du compte entre le {first} et le {last} n'est absente du relevé.": "Ninguna operación de la cuenta entre el {first} y el {last} falta en el extracto.",
    "Une opération saisie à la main de même montant, jusqu'à ce nombre de jours avant ou après la date de la banque, est prise pour la même opération.": "Un movimiento introducido a mano con el mismo importe, hasta este número de días antes o después de la fecha del banco, se considera el mismo.",
    "d'après un libellé de banque identique déjà importé": "según un concepto bancario idéntico ya importado",
    "d'après un libellé de banque proche déjà importé": "según un concepto bancario parecido ya importado",
    "d'après un tiers existant": "según un beneficiario existente",
    "même jour": "mismo día",
    "nom donné par la banque (nouveau tiers)": "nombre dado por el banco (nuevo beneficiario)",
    "point (12.50)": "punto (12.50)",
    "virgule (12,50)": "coma (12,50)",
    "{n} j d'écart": "{n} días de diferencia",
    "{total} ligne(s) du {first} au {last} : {new} nouvelle(s), {match} déjà saisie(s) à la main, {duplicate} déjà importée(s).": "{total} línea(s) del {first} al {last}: {new} nueva(s), {match} ya introducida(s) a mano, {duplicate} ya importada(s).",
    "Écart de dates : un nombre de jours entre 0 et 60.": "Margen de fechas: un número de días entre 0 y 60.",
    "Écart de dates toléré (jours)": "Margen de fechas (días)",
    "Mémoriser": "Recordar",
    "Ignorer (déjà importée)": "Omitir (ya importado)",
    "Créer quand même": "Crear de todos modos",
    "Déjà importée depuis un autre fichier : {date} · {label}": "Ya importado desde otro archivo: {date} · {label}",
    "Dont {n} déjà importée(s) depuis un autre fichier (même montant, date proche) : ignorée(s) sauf choix contraire.": "De ellos, {n} ya importado(s) desde otro archivo (mismo importe, fecha cercana): se omiten salvo que elijas otra cosa.",
    "Fichier importé": "Archivo importado",
    "Opération dans My Bank": "Movimiento en My Bank",
    "Libellé saisi": "Concepto introducido",
    "Ventilée": "Desglosado",
    "Mois précédent": "Mes anterior",
    "Commence le": "Empieza el",
    "Finit le": "Termina el",
    "Mois": "Mes",
    "Début des mois": "Inicio de mes",
    "Revenir à la règle générale pour ce mois": "Volver a la regla general para este mes",
    "Fais commencer tes mois le jour de ta paie plutôt que le 1er. Budgets, soldes de fin de mois, listes et graphiques suivent.": "Haz que tus meses empiecen el día de cobro en lugar del día 1. Presupuestos, saldos a fin de mes, listas y gráficos se adaptan.",
    "Chaque mois commence le": "Cada mes empieza el día",
    "du mois précédent": "del mes anterior",
    "du mois même": "del propio mes",
    "Paie en avance ou en retard ? Change la date de ce mois seulement :": "¿Cobro adelantado o atrasado? Cambia solo la fecha de ese mes:",
    "Changer une date redécoupe aussi le réalisé des budgets, mois passés compris. Aucune opération n'est modifiée.": "Cambiar una fecha también redistribuye lo real de los presupuestos, incluidos los meses pasados. No se modifica ninguna operación.",
    "Cette opération ouvre {month}.": "Esta operación abre {month}.",
    "Faire commencer {month} à cette date": "Hacer que {month} empiece en esta fecha",
    "Faire commencer {month} le {date} ? Le mois d'avant finira la veille. Budgets et totaux suivent ; aucune opération n'est modifiée.": "¿Hacer que {month} empiece el {date}? El mes anterior terminará la víspera. Presupuestos y totales se adaptan; no se modifica ninguna operación.",
    "Faire commencer les mois un autre jour que le 1er (jour de paie)": "Hacer que los meses empiecen otro día que el 1 (día de cobro)",
    "Aucun budget ne couvre le mois précédent.": "Ningún presupuesto cubre el mes anterior.",
    "Le mois précédent est hors du budget.": "El mes anterior queda fuera del presupuesto.",
    "Tout ce qui se passe sur un compte, avec le solde après chaque ligne.": "Todo lo que ocurre en una cuenta, con el saldo después de cada línea.",
    "Choisis la période en haut : mois en cours, mois précédent, année, toutes les dates ou une plage de ton choix.": "Elige el período arriba: mes actual, mes anterior, año, todas las fechas o un intervalo a tu gusto.",
    "« Critères » filtre par tiers, rubrique, montant, texte… « Enregistrer par défaut » garde tes critères pour la prochaine fois.": "«Filtros» filtra por beneficiario, categoría, importe, texto… «Guardar como predeterminado» conserva tus filtros para la próxima vez.",
    "« Rechercher dans tous les comptes » retrouve une opération sans savoir où elle est.": "«Buscar en todas las cuentas» encuentra una operación aunque no sepas dónde está.",
    "Coche plusieurs lignes (Maj+clic pour une plage), puis « Modifier la sélection… » : rubrique, classe, tiers ou état changent d'un coup.": "Marca varias líneas (Mayús+clic para un intervalo) y luego «Modificar la selección…»: categoría, clase, beneficiario o estado cambian de una vez.",
    "Justificatif : ajoute un lien ou un fichier en modifiant l'opération, il s'ouvre ensuite avec 📎.": "Justificante: añade un enlace o un archivo al modificar la operación; después se abre con 📎.",
    "⬇ télécharge la liste affichée, pour un tableur.": "⬇ descarga la lista mostrada, para una hoja de cálculo.",
    "Importer un relevé": "Importar un extracto",
    "Plutôt que tout saisir à la main : télécharge le relevé sur le site de ta banque (CSV, OFX, CAMT.053, MT940 ou QIF), puis « Importer » dans l'onglet Opérations.": "En vez de introducirlo todo a mano: descarga el extracto del sitio web de tu banco (CSV, OFX, CAMT.053, MT940 o QIF) y usa «Importar» en la pestaña Operaciones.",
    "Un aperçu s'affiche d'abord : rien n'est enregistré tant que tu n'as pas validé.": "Primero aparece una vista previa: no se guarda nada hasta que confirmes.",
    "Une opération déjà saisie à la main est reconnue et pointée, pas créée en double.": "Una operación ya introducida a mano se reconoce y se marca como liquidada, sin duplicarla.",
    "Tiers et rubrique sont proposés d'après tes imports précédents. Corrige si besoin : la carte s'en souviendra.": "El beneficiario y la categoría se proponen según tus importaciones anteriores. Corrígelos si hace falta: la tarjeta lo recordará.",
    "Réimporter un relevé ne crée pas de doublon, et un import s'annule depuis le même panneau. L'aperçu liste aussi les opérations absentes du relevé, pratique pour trouver un écart.": "Volver a importar un extracto no crea duplicados, y una importación se puede deshacer desde el mismo panel. La vista previa también muestra las operaciones ausentes del extracto, útil para encontrar una diferencia.",
    "Comptes & soldes": "Cuentas y saldos",
    "Un compte a plusieurs soldes, selon ce que tu veux savoir :": "Una cuenta tiene varios saldos, según lo que quieras saber:",
    "tout ce que tu as saisi, opérations à venir comprises.": "todo lo que has introducido, incluidas las operaciones futuras.",
    "ce qu'il restera au dernier jour du mois.": "lo que quedará el último día del mes.",
    "pareil, en retirant ce qu'il reste à dépenser de ton budget et en ajoutant ce qu'il reste à recevoir.": "lo mismo, restando lo que queda por gastar de tu presupuesto y sumando lo que queda por recibir.",
    "ce que doit afficher le site de ta banque.": "lo que debe mostrar el sitio web de tu banco.",
    "ce que confirment tes relevés.": "lo que confirman tus extractos.",
    "Les soldes affichés, leur ordre et celui mis en grand se choisissent en modifiant la carte dans le tableau de bord.": "Los saldos mostrados, su orden y el que se destaca se eligen al modificar la tarjeta en el panel.",
    "Dans l'onglet Comptes : ▲ / ▼ range les comptes, et le compte par défaut est présélectionné partout.": "En la pestaña Cuentas: ▲ / ▼ ordena las cuentas, y la cuenta predeterminada aparece preseleccionada en todas partes.",
    "Ta paie n'arrive pas le 1er ? Tes mois peuvent commencer le jour où elle tombe.": "¿No cobras el día 1? Tus meses pueden empezar el día en que cobras.",
    "Toujours le même jour : bouton « Début des mois » (onglets Opérations et Budgets), puis choisis le jour. Avec le 25 du mois précédent, janvier va du 25 décembre au 24 janvier.": "Siempre el mismo día: botón «Inicio de mes» (pestañas Operaciones y Presupuestos) y elige el día. Con el 25 del mes anterior, enero va del 25 de diciembre al 24 de enero.",
    "Un mois différent des autres : change sa date dans le même panneau, ou modifie l'opération de ta paie et clique sur « Faire commencer … à cette date ».": "Un mes distinto de los demás: cambia su fecha en el mismo panel, o modifica la operación de tu nómina y pulsa «Hacer que … empiece en esta fecha».",
    "Retour en arrière : ↺ annule la date d'un mois, et le jour 1 remet les mois du calendrier.": "Volver atrás: ↺ quita la fecha de un mes, y el día 1 restablece los meses del calendario.",
    "Budgets, soldes de fin de mois, listes et graphiques suivent aussitôt. Tes opérations ne changent pas, et l'échéancier garde ses dates. Le réglage vaut pour le profil affiché.": "Presupuestos, saldos a fin de mes, listas y gráficos se adaptan al momento. Tus operaciones no cambian y la planificación conserva sus fechas. El ajuste se aplica al perfil mostrado.",
    "Saisie rapide": "Registro rápido",
    "ajouter une opération en quelques secondes, depuis le téléphone.": "añadir una operación en segundos, desde el móvil.",
    "Soldes d'un compte": "Saldos de una cuenta",
    "les soldes de ton choix, avec les alertes d'opérations à payer.": "los saldos que elijas, con avisos de operaciones por pagar.",
    "Budget et respect du budget": "Presupuesto y cumplimiento",
    "où tu en es ce mois-ci ou le mois précédent, et la tendance mois par mois.": "cómo vas este mes o el anterior, y la tendencia mes a mes.",
    "où part l'argent, en barres ou en camembert : mois en cours, mois précédent ou plus long.": "adónde va el dinero, en barras o en gráfico circular: mes actual, mes anterior o más.",
    "Évolution du solde et échéances à venir": "Evolución del saldo y próximos vencimientos",
    "le passé en courbe, les semaines ou mois qui viennent en barres.": "el pasado en una curva, las próximas semanas o meses en barras.",
    "Petites cartes": "Tarjetas pequeñas",
    "En plus de cette carte, d'autres plus petites se posent où tu veux : modifie ton tableau de bord, « Ajouter une carte », puis cherche « My Bank ».": "Además de esta tarjeta, hay otras más pequeñas que puedes poner donde quieras: edita tu panel, «Añadir tarjeta» y busca «My Bank».",
    "Chacune se règle dans son éditeur : compte, période, champs affichés…": "Cada una se configura en su editor: cuenta, período, campos mostrados…",
    "Accès & capteurs": "Acceso y sensores",
    "Dans Paramètres → Appareils et services → My Bank → Configurer (réservé aux administrateurs) :": "En Ajustes → Dispositivos y servicios → My Bank → Configurar (solo administradores):",
    "Choisis qui voit tes comptes : aucun accès, lecture seule, ou lecture et écriture, utilisateur par utilisateur.": "Elige quién ve tus cuentas: sin acceso, solo lectura, o lectura y escritura, usuario por usuario.",
    "Publie le solde d'un compte comme capteur si tu en as besoin dans une automatisation. Attention : un capteur est visible par tous les utilisateurs de Home Assistant.": "Publica el saldo de una cuenta como sensor si lo necesitas en una automatización. Atención: un sensor es visible para todos los usuarios de Home Assistant.",
    "Règle combien de jours avant une date limite de paiement tu veux être prévenu.": "Ajusta con cuántos días de antelación quieres que te avise una fecha límite de pago.",
    "Pour aller plus vite, tu peux aussi importer le relevé de ta banque (voir « Importer un relevé »).": "Para ir más rápido, también puedes importar el extracto de tu banco (véase «Importar un extracto»).",
    "Il montre toutes les opérations pas encore rapprochées, quelle que soit leur date.": "Muestra todas las operaciones aún no conciliadas, sea cual sea su fecha.",
    "Une ligne en rouge a sans doute été saisie dans le mauvais sens : une recette à la place d'une dépense, ou l'inverse.": "Una línea en rojo probablemente se introdujo al revés: un ingreso en lugar de un gasto, o al contrario.",
    "L'écart reste inexpliqué (frais, intérêts…) ? « Ajuster le solde » crée une opération de ce montant.": "¿La diferencia sigue sin explicación (comisiones, intereses…)? «Ajustar saldo» crea una operación por ese importe.",
    "« Saisie automatique » inscrit les opérations à l'avance, un nombre de jours avant le 1er du mois que tu choisis.": "«Registro automático» anota las operaciones por adelantado, el número de días antes del día 1 del mes que elijas.",
    "La liste se regroupe par rubrique et se filtre par compte, rubrique, tiers ou texte.": "La lista se agrupa por categoría y se filtra por cuenta, categoría, beneficiario o texto.",
    "⇉ recopie un montant sur les mois suivants ; « Auto » remplit la ligne d'après ton échéancier.": "⇉ copia un importe a los meses siguientes; «Auto» rellena la línea según tu planificación.",
    "Suis un mois, une plage de mois ou tout le budget ; le « i » d'une rubrique montre ses opérations.": "Sigue un mes, un intervalo de meses o todo el presupuesto; la «i» de una categoría muestra sus operaciones.",
    "« Copier » reprend un budget pour l'année suivante.": "«Copiar» retoma un presupuesto para el año siguiente.",
    "Tes mois ne commencent pas le 1er ? Voir « Début des mois ».": "¿Tus meses no empiezan el día 1? Véase «Inicio de mes».",
    "Affichage": "Visualización",
    "Barres": "Barras",
    "Camembert": "Gráfico circular",
    "Autres": "Otros",
    "Regrouper dans « Autres » les rubriques sous (% du total)": "Agrupar en «Otros» las categorías por debajo de (% del total)",
    "{n} % si le champ est vide ; 0 pour ne rien regrouper. Le détail s'affiche au survol de la section « Autres ».": "{n} % si el campo está vacío; 0 para no agrupar nada. El detalle aparece al pasar el ratón por la sección «Otros».",
  },
};
// @@I18N-END@@
customElements.define("my-bank-card", MyBankCard);
customElements.define("my-bank-card-editor", MyBankCardEditor);
customElements.define("my-bank-share-card", MyBankShareCard);
customElements.define("my-bank-share-card-editor", MyBankShareCardEditor);
customElements.define("my-bank-transactions-card", MyBankTransactionsCard);
customElements.define("my-bank-transactions-card-editor", MyBankTransactionsCardEditor);
customElements.define("my-bank-entry-card", MyBankEntryCard);
customElements.define("my-bank-entry-card-editor", MyBankEntryCardEditor);
customElements.define("my-bank-balance-card", MyBankBalanceCard);
customElements.define("my-bank-balance-card-editor", MyBankBalanceCardEditor);
customElements.define("my-bank-budget-card", MyBankBudgetCard);
customElements.define("my-bank-budget-card-editor", MyBankBudgetCardEditor);
customElements.define("my-bank-balance-history-card", MyBankBalanceHistoryCard);
customElements.define("my-bank-balance-history-card-editor", MyBankBalanceHistoryCardEditor);
customElements.define("my-bank-upcoming-charge-card", MyBankUpcomingChargeCard);
customElements.define("my-bank-upcoming-charge-card-editor", MyBankUpcomingChargeCardEditor);
customElements.define("my-bank-category-spending-card", MyBankCategorySpendingCard);
customElements.define("my-bank-category-spending-card-editor", MyBankCategorySpendingCardEditor);
customElements.define("my-bank-budget-trend-card", MyBankBudgetTrendCard);
customElements.define("my-bank-budget-trend-card-editor", MyBankBudgetTrendCardEditor);

window.customCards = window.customCards || [];
// Sélecteur de cartes : textes traduits à l'affichage du sélecteur (getters).
const pickerCard = (type, name, description) => ({ type, get name() { return t(name); }, get description() { return t(description); } });
window.customCards.push(
  pickerCard("my-bank-card", "My Bank", "Comptes, opérations (pointage, ventilation, virements), échéancier, budgets, rubriques, classes et tiers — via My Bank API."),
  pickerCard("my-bank-transactions-card", "My Bank — opérations", "Le volet Opérations de la carte principale seul : liste, critères, pointage, rapprochement, saisie."),
  pickerCard("my-bank-entry-card", "My Bank — saisie rapide", "Saisie d'opérations : compte par défaut et champs affichés réglables, pré-remplissage par le tiers."),
  pickerCard("my-bank-balance-card", "My Bank — soldes d'un compte", "Solde prévisionnel, solde banque (pointé) et rapproché d'un compte."),
  pickerCard("my-bank-share-card", "My Bank — comptes partagés", "Dépenses communes d'un groupe : qui paie la prochaine, qui doit combien à qui à la clôture."),
  pickerCard("my-bank-budget-card", "My Bank — budget", "Réalisé / prévu et barres de réalisation par rubrique, niveaux réglables."),
  pickerCard("my-bank-balance-history-card", "My Bank — évolution du solde", "Historique du solde d'un ou plusieurs comptes (ligne), période réglable."),
  pickerCard("my-bank-upcoming-charge-card", "My Bank — échéances à venir", "Opérations déjà saisies et échéances pas encore saisies à venir, par semaine ou par mois, comptes et horizon réglables."),
  pickerCard("my-bank-category-spending-card", "My Bank — dépenses par rubrique", "Dépenses de la période choisie, rubrique par rubrique, en barres ou en camembert."),
  pickerCard("my-bank-budget-trend-card", "My Bank — respect du budget", "Réalisé / prévu en %, mois par mois, des recettes, dépenses et épargne d'un budget, avec le 100 % en pointillés."),
);
