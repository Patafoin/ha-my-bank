# My Bank pour Home Assistant

🇬🇧 [Read in English](https://github.com/Patafoin/ha-my-bank/blob/main/README.md) · 🇩🇪 [Auf Deutsch lesen](https://github.com/Patafoin/ha-my-bank/blob/main/README.de.md) · 🇪🇸 [Leer en español](https://github.com/Patafoin/ha-my-bank/blob/main/README.es.md)

[![Marketplace (HACS)](https://img.shields.io/badge/Marketplace%20%28HACS%29-default-41BDF5.svg)](https://hacs.xyz/)
[![Validate](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml)
[![Tests](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml)

La gestion de vos comptes personnels dans Home Assistant, à la manière des logiciels de comptes sur ordinateur : comptes avec trois soldes, opérations pointées et rapprochées, ventilations, virements, catégories hiérarchiques, opérations planifiées, budgets et dépenses partagées entre amis — depuis une carte de tableau de bord, sur votre téléphone, partout.

![Tableau de bord](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/card-dashboard.png)

💬 Questions, retours, idées : [discussion sur le forum Home Assistant Community](https://community.home-assistant.io/t/my-bank-personal-bookkeeping-in-home-assistant-accounts-budgets-charts-scheduled-shared-expenses-100-local/1029114) (en anglais).

> L'intégration et les cartes sont disponibles en **anglais, français, allemand et espagnol**, selon la langue de Home Assistant. Les messages du serveur My Bank API sont traduits séparément dans son dépôt ; leur traduction espagnole n'est pas incluse ici.

## Fonctionnement

My Bank se compose de deux parties :

| Partie | Ce que c'est | Installation |
|---|---|---|
| **My Bank API** | Le serveur : stocke vos données dans une base SQLite locale, calcule les soldes et les budgets, génère les opérations planifiées, se sauvegarde chaque nuit | **Application** Home Assistant (anciennement *add-on* ou module complémentaire ; Home Assistant OS / Supervised), ou conteneur **Docker** |
| **My Bank** (ce dépôt) | L'intégration et ses cartes Lovelace : capteurs, services et interface utilisateur | **Marketplace (HACS)** |

L'intégration est un client léger : toutes les règles (soldes, jumelles des virements, calculs de budget…) sont dans le serveur. Vos données ne quittent jamais votre réseau.

## Prérequis

- Home Assistant **2026.2 ou plus récent**, et [Marketplace (HACS)](https://hacs.xyz/) pour installer l'intégration. Testé sur 2026.2.3 et 2026.10.0.
- Pour le serveur, au choix :
  - **Home Assistant OS** ou une installation **Supervised**, sur un système 64 bits (amd64 ou aarch64, par ex. Raspberry Pi 4/5 avec l'image 64 bits), pour utiliser l'application — testé sur Home Assistant OS 18.3 ;
  - ou **Docker** sur n'importe quelle machine 64 bits de votre réseau (amd64 ou arm64), pour les installations Home Assistant Container / Core.

## Installation

### 1. Le serveur

**Home Assistant OS / Supervised — application (recommandé)**

[![Ajouter le dépôt d'applications à votre Home Assistant.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FPatafoin%2Fha-addons)

Ou à la main : Paramètres → **Applications** → **Installer une application** → ⋮ → **Dépôts**, ajoutez `https://github.com/Patafoin/ha-addons`. Installez ensuite **My Bank API** et démarrez-la. C'est tout : l'application crée un jeton d'accès pour Home Assistant et s'annonce d'elle-même.

> Les versions de Home Assistant antérieures au changement de nom appellent les applications **modules complémentaires** (add-ons) : Paramètres → Modules complémentaires → Boutique.

**Home Assistant Container / Core — Docker**

Générez d'abord le jeton d'accès, une longue chaîne aléatoire que Home Assistant utilisera pour parler au serveur :

```bash
openssl rand -hex 32
# ou : python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Mettez-le dans `MYBANK_API_TOKEN` ci-dessous, et gardez-le : vous le saisirez dans Home Assistant à l'étape 3.

```yaml
# compose.yaml
services:
  my-bank-api:
    image: ghcr.io/patafoin/my-bank-api:latest
    container_name: my-bank-api
    restart: unless-stopped
    ports:
      - "9931:8000"
    volumes:
      - ./data:/data
      - ./backups:/backups
    environment:
      TZ: Europe/Paris
      MYBANK_API_TOKEN: "collez-ici-le-jeton-genere"
```

```bash
docker compose up -d
curl http://localhost:9931/api/v1/health   # le serveur répond
```

Le jeton est stocké haché dans la base. Modifiez la variable et redémarrez pour le remplacer ; retirez-la pour le révoquer. Si vous préférez ne pas garder le jeton dans `compose.yaml`, laissez `MYBANK_API_TOKEN` de côté et créez-en un dans le conteneur : `docker exec my-bank-api my-bank token create ha` (affiché une seule fois).

Si Home Assistant tourne sur la même machine en `network_mode: host`, publiez le port sur l'interface locale seulement (`"127.0.0.1:9931:8000"`) et indiquez `http://127.0.0.1:9931` à l'étape 3 : le serveur n'est alors plus joignable depuis le reste du réseau. La documentation interactive de l'API (`/docs`) est coupée par défaut ; ajoutez `MYBANK_DOCS: "true"` pour la consulter.

Tous les réglages sont décrits dans le [README de My Bank API](https://github.com/Patafoin/my-bank-api/blob/main/README.fr.md).

### 2. L'intégration

[![Ouvrir ce dépôt dans la Marketplace (HACS).](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Patafoin&repository=ha-my-bank&category=integration)

Paramètres → **Marketplace**, cherchez **My Bank** et sélectionnez **Installer**. Avant Home Assistant 2026.11, faites la même recherche dans **HACS**, téléchargez **My Bank**, puis redémarrez Home Assistant.

Si la recherche ne le trouve pas, ajoutez le dépôt par son lien : dans la Marketplace, ajout depuis un lien → `https://github.com/Patafoin/ha-my-bank` ; dans HACS, ⋮ → **Dépôts personnalisés** → la même URL, type **Intégration**.

### 3. Les relier

- **Avec l'application** : Paramètres → Appareils et services affiche **My Bank** comme découvert. Cliquez sur **Configurer** → **Valider**.
- **Avec Docker** : Paramètres → Appareils et services → **Ajouter une intégration** → **My Bank**, puis saisissez l'URL du serveur (par ex. `http://192.168.1.10:9931`) et le jeton généré à l'étape 1.

![Configuration](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/config-flow.png)

### 4. Ajouter la carte

La carte est enregistrée automatiquement (aucune ressource à ajouter). Modifiez un tableau de bord → **Ajouter une carte** → **My Bank**.

Si les cartes n'apparaissent pas dans le sélecteur après une installation ou une mise à jour, rechargez la page sans cache (Ctrl+F5) ou videz le cache de l'application Companion. Les cartes personnalisées sont en bas du sélecteur, ou cherchez « bank ».

## Les cartes

### `custom:my-bank-card` — tout, un onglet par sujet

| Onglet (clé `sections`) | Contenu |
|---|---|
| `dashboard` | Soldes de tous les comptes, budget du mois en cours |
| `transactions` | Opérations d'un compte avec solde progressif ; filtres (enregistrables par défaut) ; ajout, modification, ventilation, virement ; pointage (☐/☑) et rapprochement (🔓/🔒) en un clic ; une aide au rapprochement (toutes dates, opérations non rapprochées) surligne l'opération qui explique un écart de solde, et en rouge une opération pointée probablement saisie dans le mauvais sens (dépense saisie en recette ou l'inverse) ; lier un justificatif (lien ou fichier conservé par le serveur) à une opération, ouvert en un clic (📎) ; une date limite de paiement facultative, les opérations impayées signalées en rouge et celles à payer bientôt en orange — voir [Dates limites de paiement](#dates-limites-de-paiement) ; cocher plusieurs opérations (Maj+clic pour une plage) pour changer d'un coup leur rubrique, leur classe, leur tiers ou leur état (pointée, rapprochée) ; télécharger la liste affichée en CSV ; recherche dans tous les comptes du profil à la fois |
| `accounts` | Comptes (courant, épargne, carte, espèces…), devise, solde initial, clôture, un compte par défaut ; ordre alphabétique par défaut, ou ordre personnalisé (▲/▼), repris dans toutes les listes de comptes |
| `categories` / `tags` | Arborescence des rubriques (recettes / dépenses / épargne) et classes, un second axe d'analyse — voir [Rubriques et classes](#rubriques-et-classes) |
| `payees` | Tiers avec catégorie par défaut |
| `budgets` | Budget mensuel par compte : prévu / réalisé, écart, copie d'un budget précédent ; un bouton **Auto** remplit les mois d'une rubrique à partir de ses opérations planifiées |
| `recurrences` | Opérations planifiées (périodiques ou échéanciers), prochaines échéances, génération automatique ; regroupement par rubrique, filtres par compte, rubrique, tiers et libellé |
| `shares` | Dépenses partagées d'un groupe (vacances…) : qui paie la prochaine fois, qui doit combien à qui à la fin |
| `help` | Aide intégrée, une fiche courte par sujet : pour commencer, concepts, opérations, import de relevé, pointage et rapprochement, comptes et soldes, rubriques vs classes, échéancier, budgets, début des mois, partages, profils, petites cartes, accès et capteurs |

```yaml
type: custom:my-bank-card
sections:        # facultatif : sans cette clé, tous les onglets sont affichés
  - dashboard
  - transactions
```

Donnez à chaque instance de la carte ses propres `sections` pour composer une vue dédiée à la saisie, une vue de paramétrage, etc.

Les soldes du bandeau du volet Opérations se choisissent, se rangent et se mettent en emphase (éditeur visuel, ou `balances` / `balances_emphasis`). Clés : `total` (prévisionnel), `month_end` (prévisionnel fin de mois), `with_budget` (fin de mois plus ce qui reste du budget du mois en cours), `pointed` (banque, pointé), `reconciled` (rapproché).

```yaml
balances:            # facultatif : soldes affichés, dans cet ordre (par défaut : les cinq)
  - month_end
  - pointed
balances_emphasis:   # facultatif : soldes mis en emphase
  - month_end
```

| Opérations | Budgets |
|---|---|
| ![Opérations](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/card-transactions.png) | ![Budgets](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/card-budgets.png) |

| Opérations planifiées | Dépenses partagées |
|---|---|
| ![Opérations planifiées](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/card-schedules.png) | ![Dépenses partagées](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/card-shares.png) |

### Petites cartes pour un tableau de bord sur téléphone

<img src="https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/fr/mobile-cards.png" alt="Tableau de bord sur téléphone" width="320" align="right">

| Carte | Options |
|---|---|
| `custom:my-bank-balance-card` | `account_id`, `balances`, `balances_emphasis` — les soldes d'un compte (par défaut : prévisionnel en grand, banque, rapproché), mêmes clés que la carte principale |
| `custom:my-bank-entry-card` | `account_id`, `fields` — saisie rapide, pré-remplie à partir du tiers ; bouton « Tous les champs » pour afficher les champs masqués |
| `custom:my-bank-budget-card` | `budget_id`, `levels`, `period` (`month`, `previous`, `cumul`, `all`), `collapse_level` |
| `custom:my-bank-budget-trend-card` | `budget_id`, `period` (`12months`, `6months`, `year`, `last_year`, `budget`), `kinds` (`income`, `expense`, `savings`) — respect du budget mois par mois (réalisé / prévu en %, une ligne par type, 100 % en pointillés) ; les mois hors du budget choisi viennent d'un autre budget du même compte |
| `custom:my-bank-balance-history-card` | `account_ids`, `period` — évolution du solde (courbe) d'un ou plusieurs comptes, même devise ; une carte = un graphique, composer plusieurs cartes pour séparer des comptes d'échelles ou de devises différentes ; axe des montants avec la ligne du zéro accentuée, solde de fin dans la légende, survol (ou toucher) pour lire le solde de chaque compte à cette date |
| `custom:my-bank-upcoming-charge-card` | `account_ids`, `horizon` — opérations déjà saisies (datées après aujourd'hui) et échéances pas encore saisies (même vert / rouge, plus clair), par semaine ou par mois selon l'horizon ; recettes au-dessus de l'axe, dépenses en dessous, étiquette = solde de la période |
| `custom:my-bank-category-spending-card` | `account_ids`, `period` (`month`, `previous`, `3months`, `6months`, `12months`, `year`), `display` (`bars` ou `pie`), `other_percent` — dépenses par rubrique. Barres : le montant le plus élevé fait 100 %. Camembert : les rubriques sous `other_percent` % du total (3 par défaut, 0 pour désactiver) sont regroupées dans « Autres » ; survoler ou toucher une section affiche son montant, et la liste des rubriques regroupées pour « Autres » |
| `custom:my-bank-share-card` | — dépenses partagées |
| `custom:my-bank-transactions-card` | `balances`, `balances_emphasis` — le volet Opérations de la carte principale seul (même code) |

Toutes les cartes disposent d'un éditeur visuel.

<br clear="right">

**Cartes graphiques** — évolution du solde, respect du budget, opérations et échéances à venir, dépenses par rubrique :

![Cartes graphiques](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/chart-cards.png)

## Rubriques et classes

My Bank propose deux façons de classer une opération : la **rubrique** et la **classe**. Elles n'ont pas le même rôle.

**La rubrique : la nature de la dépense ou de la recette, à utiliser en priorité.** Elle répond à la question « à quoi a servi cet argent ? » : Alimentation, Logement, Essence… C'est autour d'elle que tout est construit :
- les **budgets** (prévu / réalisé par rubrique),
- la carte **dépenses par rubrique**,
- l'arborescence recettes / dépenses / épargne, avec ses sous-rubriques,
- la **rubrique par défaut** des tiers, qui pré-remplit la saisie.

Une opération sans rubrique n'apparaît dans aucun de ces suivis.

**La classe : un axe d'analyse en plus, facultatif.** Elle répond à une autre question : « pour qui ou pour quoi ? ». Elle sert à l'analytique : regrouper des opérations de rubriques différentes ou découper une même rubrique. Les classes n'ont pas de budget ; on s'en sert surtout pour filtrer la liste des opérations, qui affiche alors le total.

**Exemple : deux véhicules**

| Opération | Rubrique | Classe |
|---|---|---|
| Plein, 60 € | Essence | Véhicule A |
| Plein, 45 € | Essence | Véhicule B |
| Révision, 180 € | Entretien véhicule | Véhicule A |

- La rubrique **Essence** fait apparaître les 105 € de carburant dans le budget et la carte des dépenses, quel que soit le véhicule.
- La classe **Véhicule A** permet de voir ce que coûte ce véhicule-là (240 €, essence et entretien compris) : filtrez la liste des opérations sur cette classe. Avec le filtre Rubrique = Essence et Classe = Véhicule A, on obtient l'essence de ce véhicule seulement.

À éviter : ne mettre que la classe, sans rubrique. L'analyse par véhicule fonctionnerait toujours, mais ces dépenses disparaîtraient du budget et de la carte des dépenses par rubrique. À éviter aussi : créer des rubriques « Essence véhicule A » et « Essence véhicule B ». Ça multiplie les lignes de budget pour une information que la classe donne déjà.

**En résumé** : renseignez toujours la rubrique. Ajoutez une classe quand vous voulez suivre un objet, un projet ou une personne à travers plusieurs rubriques. Dans une opération ventilée, chaque ligne a sa propre rubrique et sa propre classe.

## Des mois qui commencent le jour de paie

Par défaut, les mois suivent le calendrier. Si vous êtes payé un autre jour, **Début des mois** (onglets Opérations et Budgets) fait commencer vos mois ce jour-là :

- **une règle générale** : le jour du mois, dans le mois précédent (le 25 : janvier va du 25 décembre au 24 janvier) ou dans le mois même ;
- **une date propre à un mois**, quand la paie arrive en avance ou en retard : dans le même panneau, ou en modifiant l'opération de la paie, **Faire commencer … à cette date**. Payé le 25 novembre, le 18 décembre puis le 25 janvier : janvier va du 18 décembre au 24 janvier, en un seul mois.

Les budgets, les soldes de fin de mois, la liste des opérations et les cartes graphiques suivent, et les dates s'affichent à côté du nom du mois. Aucune opération n'est modifiée. Changer une date redécoupe aussi le réalisé des budgets passés. La saisie automatique des planifications compte toujours à partir du 1er du mois du calendrier. Le réglage appartient au profil. Le jour 1 remet les mois du calendrier.

Services : `my_bank.list_periods` (renvoie aussi les dates du mois précédent, en cours et suivant), `update_period_settings`, `set_period_start`. Nécessite My Bank API 0.16.0.

## Profils

Un profil est un jeu séparé de comptes, rubriques, classes et tiers — par exemple un par personne du foyer. Il ne sert qu'à séparer, pas à restreindre l'accès (l'accès reste réglé par utilisateur Home Assistant, dans les options de l'intégration).

- Toute installation démarre avec un profil ; les données existantes lui appartiennent. Avec un seul profil, rien ne change sur les cartes.
- **Paramètres → Appareils et services → My Bank → Configurer → Profils** : renommer un profil ou en ajouter un (il démarre vide). Dès deux profils, ces options s'ouvrent sur un menu : **Supprimer un profil** supprime un profil et toutes ses données (comptes, opérations, planifications, budgets, rubriques, classes, tiers) après deux confirmations.
- Dès deux profils, des boutons en haut de `custom:my-bank-card` (et de la carte des opérations) passent d'un profil à l'autre. Le choix est mémorisé par le navigateur. Tout ce que la carte affiche et crée appartient alors au profil choisi.
- Les petites cartes réglées sur un compte utilisent le profil de ce compte ; les autres suivent le profil choisi dans la carte principale.
- Opérations, planifications et budgets suivent le profil de leur compte. Un virement ne relie que deux comptes d'un même profil. Les modes de règlement et les comptes partagés sont communs à tous les profils.
- Nécessite My Bank API 0.12.0 ou plus récente.

## Dates limites de paiement

Une opération peut avoir une **date limite de paiement** facultative (vide par défaut : rien ne change pour elle). Une planification peut en poser une sur chaque opération qu'elle génère, en nombre de jours après la date de l'opération (0 = le jour même ; vide = pas de date limite).

Tant qu'elle n'est pas pointée (☑), une opération avec une date limite est signalée :

- en **orange** quelques jours avant sa date limite — combien, c'est réglé dans les options de l'intégration (Paramètres → Appareils et services → My Bank → Configurer, **Dates limites de paiement**, 7 jours par défaut) ;
- en **rouge**, comme impayée, une fois la date limite dépassée.

Les alertes apparaissent sur la carte des soldes et les tuiles du tableau de bord (nombre et total par compte), et dans l'onglet Opérations : un bandeau liste les opérations à payer du compte, même hors de la période affichée, chacune avec un bouton pour la pointer, et les lignes portent un badge de couleur. `my_bank.list_due_transactions` renvoie la même liste aux automatisations (par exemple pour une notification de rappel). Nécessite My Bank API 0.10.0.

## Import de relevés bancaires

**Importer**, dans l'onglet Opérations, lit un relevé téléchargé sur le site de la banque — CSV, OFX/QFX, CAMT.053, MT940 ou QIF — dans le compte affiché, autant de fois qu'on veut :

- un **aperçu** d'abord, rien n'est enregistré avant **Importer** : chaque ligne est nouvelle, déjà importée (ignorée : réimporter un relevé qui chevauche le précédent ne crée jamais de doublon) ou correspond à une opération saisie à la main — même montant, dates écartées de quelques jours au plus (7 par défaut, réglable dans le panneau d'import). Celle-ci est complétée et pointée au lieu d'être dupliquée ;
- les nouvelles lignes arrivent avec un **tiers et une rubrique** proposés, d'après les libellés de banque déjà importés (les nombres comme les dates ou les numéros de facture sont ignorés : `PRLV SEPA ACME ENERGIE FAC 12345` est reconnu le mois suivant en `… FAC 67890`), sinon d'après un tiers existant dont le nom figure dans le libellé. On les change dans l'aperçu ; ce qu'on corrige resservira la fois suivante ;
- le même relevé réimporté dans un autre format (l'OFX, puis le CSV) est reconnu aussi : ces lignes apparaissent comme déjà importées et sont ignorées, sauf choix de **Créer quand même** ;
- l'aperçu regroupe les colonnes du **fichier importé** (date, libellé de la banque, montant) et celles de l'**opération dans My Bank** (libellé saisi, tiers, rubrique), l'action étant entre les deux ;
- les colonnes d'un CSV sont devinées (date, montant ou débit/crédit, libellé…) et peuvent être choisies à la main ; le choix est retenu pour le compte ;
- quand le fichier donne le solde de fin (OFX, CAMT.053, MT940), l'aperçu le compare au solde pointé après import ;
- sous l'aperçu, **Dans My Bank, absentes du relevé** liste les opérations du compte sur les dates du relevé qu'aucune ligne du fichier ne reconnaît (un doublon saisi à la main, une opération pointée trop tôt, un montant mal saisi), avec leur total : quand tout le relevé est déjà dans le compte mais que le solde ne correspond pas, l'écart est là (My Bank API 0.15.0) ;
- un import s'**annule** (tout de suite, ou depuis la liste des imports précédents) : ce qu'il a créé est supprimé, ce qu'il a complété retrouve son état d'avant.

Le libellé de la banque reste sur chaque opération importée (infobulle, et pris en compte par le filtre texte).

**Ajustement de solde** : dans l'aide au rapprochement, **Ajuster le solde** enregistre une opération de l'écart restant (frais, intérêts, carte prépayée sans relevé à importer) pour que le solde pointé égale le solde saisi. Service : `my_bank.adjust_balance`. Le **solde initial** d'un compte et sa date se règlent dans la fiche du compte.

Nécessite My Bank API 0.14.0. Services : `my_bank.preview_bank_import`, `import_bank_statement`, `list_import_batches`, `delete_import_batch`, `get_import_settings`, `update_import_settings`.

## Entités

Aucun capteur n'est créé sur une nouvelle installation : choisissez ceux à publier dans les options de l'intégration (Paramètres → Appareils et services → My Bank → Configurer). L'état d'un capteur est lisible par **tous** les utilisateurs de Home Assistant, quel que soit leur accès à My Bank : ne publiez que ce dont vous vous servez dans des automatisations ou des tableaux de bord ; les cartes n'ont besoin d'aucun capteur. Un compte créé plus tard n'est publié qu'une fois choisi.

- **Un capteur par compte** : état = solde total (y compris les opérations à date future), dans la devise propre au compte ; attributs `solde_pointe` (pointé), `solde_rapproche` (rapproché), `account_id`, `kind`, `closed`, `is_default`. Rafraîchi toutes les 5 minutes et après chaque modification.
- **Planifications arrivant à terme** (`sensor.planifications_arrivant_a_terme` sur une installation en français ; l'identifiant suit la langue de Home Assistant au moment de l'ajout de l'intégration) : nombre d'opérations planifiées dont la dernière échéance tombe dans les 30 jours, avec la liste en attributs — pratique pour une automatisation de notification.

## Services

Chaque objet peut être créé, modifié ou supprimé depuis les automatisations et les scripts : `my_bank.create_transaction`, `create_transfer`, `set_transaction_state`, `create_schedule`, `set_budget_lines`, `add_shared_expense`… (plus de 50 services, voir **Outils de développement → Actions**). Les services de lecture (`list_accounts`, `search_transactions`, `list_due_transactions`, `get_budget_report`…) renvoient des données via `response_variable`.

```yaml
action: my_bank.create_transaction
data:
  account_id: 1
  date: "2026-10-09"
  amount: "-12.50"
  payee_name: Boulangerie
  category_id: 5
```

## Langues

L'interface de l'intégration (configuration, services et réparations) et les cartes suivent la langue de Home Assistant : anglais, français, allemand ou espagnol (anglais pour toute autre langue). Les messages du serveur My Bank API sont traduits séparément dans son dépôt ; leur traduction espagnole n'est pas incluse ici. Sur une installation neuve, les moyens de paiement créés par défaut par le serveur sont renommés selon les langues prises en charge par My Bank API.

## Mise à jour

Mettez à jour l'intégration avec la Marketplace (HACS) et le serveur depuis Paramètres → Applications (ou `docker compose pull`). Si le serveur est trop ancien pour l'intégration, Home Assistant le signale par une notification de réparation.

## Import depuis MS Comptes Bancaires

Le serveur importe les exports QIF et le CSV des tiers de MS Comptes Bancaires — voir le [README de My Bank API](https://github.com/Patafoin/my-bank-api/blob/main/README.fr.md).

## Sécurité

Gardez My Bank API sur votre réseau local. Ne l'exposez jamais sur Internet : l'accès à distance passe par Home Assistant, qui gère déjà l'authentification.

L'accès à My Bank se règle **par utilisateur de Home Assistant** dans les options de l'intégration (Paramètres → Appareils et services → My Bank → Configurer) : pour chaque utilisateur qui n'est pas administrateur, **Aucun accès**, **Lecture seule** ou **Lecture et écriture**, plus un niveau pour les utilisateurs créés plus tard. Sans accès, les cartes affichent un message à la place des données ; la lecture ouvre aussi les justificatifs fichiers. Sur une nouvelle installation, les utilisateurs non administrateurs n'ont aucun accès. Les administrateurs ont toujours un accès complet (ils peuvent de toute façon changer les options), et les automatisations et scripts lancés par Home Assistant ne sont pas limités.

Les capteurs font exception : Home Assistant transmet l'état de toutes les entités à tout utilisateur connecté. Voir [Entités](#entités) : ne publiez que les capteurs utiles.

## Traductions

Ajouter ou corriger une langue est bienvenu :

- Textes de Home Assistant (configuration, services, réparations) : `custom_components/my_bank/translations/<langue>.json`, avec `strings.json` comme source anglaise.
- Cartes : le dictionnaire `I18N` à la fin de `custom_components/my_bank/www/my-bank-card.js`, indexé par le texte français de la carte.
- Messages du serveur : `src/my_bank_api/i18n_messages.py` dans [my-bank-api](https://github.com/Patafoin/my-bank-api).

Les tests vérifient les traductions Home Assistant pour chaque clé et paramètre source, ainsi que l'exhaustivité des dictionnaires de cartes en anglais, allemand et espagnol.

## Licence

MIT
