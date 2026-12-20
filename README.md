# My Bank for Home Assistant

🇫🇷 [Lire en français](https://github.com/Patafoin/ha-my-bank/blob/main/README.fr.md) · 🇩🇪 [Auf Deutsch lesen](https://github.com/Patafoin/ha-my-bank/blob/main/README.de.md) · 🇪🇸 [Leer en español](https://github.com/Patafoin/ha-my-bank/blob/main/README.es.md)

[![Marketplace (HACS)](https://img.shields.io/badge/Marketplace%20%28HACS%29-default-41BDF5.svg)](https://hacs.xyz/)
[![Validate](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml)
[![Tests](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml)

Personal bookkeeping in Home Assistant, the way desktop money managers do it: accounts with three balances, cleared and reconciled transactions, splits, transfers, hierarchical categories, scheduled transactions, budgets, and shared expenses between friends — from a dashboard card, on your phone, anywhere.

![Dashboard](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-dashboard.png)

💬 Questions, feedback, ideas: [discussion on the Home Assistant Community forum](https://community.home-assistant.io/t/my-bank-personal-bookkeeping-in-home-assistant-accounts-budgets-charts-scheduled-shared-expenses-100-local/1029114).

> The integration and card UI are available in **English, French, German and Spanish**, following the Home Assistant language. My Bank API server messages are translated separately in its repository; Spanish server-message translations are not included here.

## How it works

My Bank comes in two parts:

| Part | What it is | How to install |
|---|---|---|
| **My Bank API** | The server: stores your data in a local SQLite database, computes balances and budgets, generates scheduled transactions, backs itself up every night | Home Assistant **app** (formerly *add-on*; Home Assistant OS / Supervised), or a **Docker** container |
| **My Bank** (this repository) | The integration and its Lovelace cards: sensors, services, and the user interface | **Marketplace (HACS)** |

The integration is a thin client: every rule (balances, transfer legs, budget computations…) lives in the server. Your data never leaves your network.

## Requirements

- Home Assistant **2026.2 or later**, and [Marketplace (HACS)](https://hacs.xyz/) to install the integration. Tested on 2026.2.3 and 2026.10.0.
- For the server, either:
  - **Home Assistant OS** or a **Supervised** installation, on a 64-bit system (amd64 or aarch64, e.g. Raspberry Pi 4/5 with the 64-bit image), to use the app — tested on Home Assistant OS 18.3;
  - or **Docker** on any 64-bit machine of your network (amd64 or arm64), for Home Assistant Container / Core installations.

## Installation

### 1. The server

**Home Assistant OS / Supervised — app (recommended)**

[![Add the app repository to your Home Assistant.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FPatafoin%2Fha-addons)

Or by hand: Settings → **Apps** → **Install app** → ⋮ → **Repositories**, add `https://github.com/Patafoin/ha-addons`. Then install **My Bank API** and start it. That's all: the app creates an access token for Home Assistant and announces itself.

> Home Assistant versions before the renaming call apps **add-ons** (Settings → Add-ons → Add-on store).

**Home Assistant Container / Core — Docker**

First generate the access token, a long random string Home Assistant will use to talk to the server:

```bash
openssl rand -hex 32
# or: python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Put it in `MYBANK_API_TOKEN` below, and keep it: you will enter it in Home Assistant at step 3.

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
      MYBANK_API_TOKEN: "paste-the-generated-token-here"
```

```bash
docker compose up -d
curl http://localhost:9931/api/v1/health   # the server answers
```

The token is stored hashed in the database. Change the variable and restart to replace it; remove it to revoke it. If you prefer not to keep the token in `compose.yaml`, leave `MYBANK_API_TOKEN` out and create one in the container instead: `docker exec my-bank-api my-bank token create ha` (shown only once).

If Home Assistant runs on the same host with `network_mode: host`, publish the port on the loopback interface only (`"127.0.0.1:9931:8000"`) and use `http://127.0.0.1:9931` at step 3: the server is then out of reach of the rest of your network. The interactive API documentation (`/docs`) is off by default; add `MYBANK_DOCS: "true"` to browse it.

See the [My Bank API README](https://github.com/Patafoin/my-bank-api) for all settings.

### 2. The integration

[![Open this repository in the Marketplace (HACS).](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Patafoin&repository=ha-my-bank&category=integration)

Settings → **Marketplace**, search for **My Bank** and select **Install**. Before Home Assistant 2026.11, do the same search in **HACS**, download **My Bank**, then restart Home Assistant.

If the search does not find it, add the repository by its link: in the Marketplace, **Add from link** → `https://github.com/Patafoin/ha-my-bank`; in HACS, ⋮ → **Custom repositories** → the same URL, type **Integration**.

### 3. Connect them

- **With the app**: Settings → Devices & services shows **My Bank** as discovered. Click **Configure** → **Submit**.
- **With Docker**: Settings → Devices & services → **Add integration** → **My Bank**, then enter the server URL (e.g. `http://192.168.1.10:9931`) and the token generated in step 1.

![Setup](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/config-flow.png)

### 4. Add the card

The card is registered automatically (no resource to add). Edit a dashboard → **Add card** → **My Bank**.

If the cards don't show up in the picker after installing or updating, force-reload the page (Ctrl+F5) or clear the cache of the Companion app. The custom cards are at the bottom of the picker, or search for "bank".

## The cards

### `custom:my-bank-card` — everything, one tab per subject

| Tab (`sections` key) | Content |
|---|---|
| `dashboard` | Balances of every account, budget of the current month |
| `transactions` | Transactions of an account with running balance; filters (savable as default); add, edit, split, transfer; clear (☐/☑) and reconcile (🔓/🔒) in one click; a reconciliation helper (all dates, unreconciled transactions only) highlights the transaction that explains a balance gap, and in red a cleared one probably entered the wrong way round (expense entered as income or vice versa); attach a receipt (a link, or a file kept by the server) to a transaction, opened in one click (📎); an optional payment due date, with unpaid transactions flagged in red and those due soon in orange — see [Payment due dates](#payment-due-dates); tick several transactions (Shift+click for a range) to change their category, class, payee or status (cleared, reconciled) at once; download the displayed list as CSV; search all accounts of the profile at once |
| `accounts` | Accounts (checking, savings, card, cash…), currency, opening balance, closing, one default account; alphabetical order by default, or your own order (▲/▼), used in every account list |
| `categories` / `tags` | Category tree (income / expense / savings) and classes, a second axis for analysis — see [Categories and classes](#categories-and-classes) |
| `payees` | Payees with default category |
| `budgets` | Monthly budget per account: planned vs actual, variance, copy from a previous budget; an **Auto** button fills a category's months from its scheduled transactions |
| `recurrences` | Scheduled transactions (periodic or instalment plans), upcoming occurrences, automatic generation; grouped by category, filters by account, category, payee and description |
| `shares` | Shared expenses of a group (holidays…): who pays next, who owes whom at the end |
| `help` | Built-in help, one short sheet per topic: getting started, concepts, transactions, statement import, clearing and reconciliation, accounts and balances, categories vs. classes, schedule, budgets, month start, shared expenses, profiles, small cards, access and sensors |

```yaml
type: custom:my-bank-card
sections:        # optional: omit to show every tab
  - dashboard
  - transactions
```

Give each card instance its own `sections` to build an operations-only view, a settings view, etc.

The balances in the banner of the Transactions tab can be chosen, ordered and highlighted (visual editor, or `balances` / `balances_emphasis`). Keys: `total` (projected), `month_end` (projected end of month), `with_budget` (end of month plus what remains of the current month's budget), `pointed` (bank, cleared), `reconciled`.

```yaml
balances:            # optional: shown balances, in this order (default: all five)
  - month_end
  - pointed
balances_emphasis:   # optional: highlighted balances
  - month_end
```

| Transactions | Budgets |
|---|---|
| ![Transactions](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-transactions.png) | ![Budgets](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-budgets.png) |

| Scheduled transactions | Shared expenses |
|---|---|
| ![Scheduled transactions](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-schedules.png) | ![Shared expenses](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-shares.png) |

### Small cards for a phone dashboard

<img src="https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/mobile-cards.png" alt="Phone dashboard" width="320" align="right">

| Card | Options |
|---|---|
| `custom:my-bank-balance-card` | `account_id`, `balances`, `balances_emphasis` — the balances of one account (default: projected in large, bank, reconciled), same keys as the main card |
| `custom:my-bank-entry-card` | `account_id`, `fields` — quick entry, pre-filled from the payee; an "All fields" button shows the hidden fields |
| `custom:my-bank-budget-card` | `budget_id`, `levels`, `period` (`month`, `previous`, `cumul`, `all`), `collapse_level` |
| `custom:my-bank-budget-trend-card` | `budget_id`, `period` (`12months`, `6months`, `year`, `last_year`, `budget`), `kinds` (`income`, `expense`, `savings`) — budget adherence month by month (actual / planned in %, one line per type, 100 % dashed); months outside the chosen budget come from another budget of the same account |
| `custom:my-bank-balance-history-card` | `account_ids`, `period` — balance history (line chart) of one or more accounts, same currency; one card = one chart, compose several cards to separate accounts of different scale or currency; value axis with an emphasised zero line, end balance in the legend, hover (or tap) to read every account's balance on that day |
| `custom:my-bank-upcoming-charge-card` | `account_ids`, `horizon` — upcoming entered transactions (dated after today) and occurrences not yet entered (same green / red, lighter), by week or by month depending on the horizon; income above the axis, expenses below, label = balance of the period |
| `custom:my-bank-category-spending-card` | `account_ids`, `period` (`month`, `previous`, `3months`, `6months`, `12months`, `year`), `display` (`bars` or `pie`), `other_percent` — spending by category. Bars: the highest amount is 100 %. Pie chart: categories below `other_percent` % of the total (3 by default, 0 to disable) are grouped into “Others”; hover over or tap a slice to see its amount, and the list of grouped categories for “Others” |
| `custom:my-bank-share-card` | — shared expenses |
| `custom:my-bank-transactions-card` | `balances`, `balances_emphasis` — the main card's Transactions tab on its own (same code) |

All cards have a visual editor.

<br clear="right">

**Chart cards** — balance history, budget adherence, upcoming transactions and occurrences, expenses by category:

![Chart cards](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/chart-cards.png)

## Categories and classes

My Bank offers two ways to classify a transaction: the **category** and the **class**. They do not play the same role.

**The category: what the money was for — use it first.** It answers "what was this spent on (or received for)?": Groceries, Housing, Fuel… Everything is built around it:
- **budgets** (planned vs actual per category),
- the **spending by category** card,
- the income / expense / savings tree, with its subcategories,
- the **default category** of payees, which pre-fills the entry form.

A transaction without a category shows up in none of these.

**The class: an optional extra axis, for analysis.** It answers another question: "for whom, or for what?". It is there for analytics: grouping transactions from different categories, or splitting one category. Classes have no budget; you mostly use them by filtering the transaction list, which then shows the total.

**Example: two cars**

| Transaction | Category | Class |
|---|---|---|
| Fill-up, 60 € | Fuel | Vehicle A |
| Fill-up, 45 € | Fuel | Vehicle B |
| Service, 180 € | Vehicle maintenance | Vehicle A |

- The **Fuel** category puts the 105 € of fuel in the budget and in the spending card, whichever the car.
- The **Vehicle A** class tells you what that car costs (240 €, fuel and maintenance included): filter the transaction list on this class. With Category = Fuel and Class = Vehicle A, you get the fuel of that car only.

Avoid setting only the class, without a category: the per-car analysis would still work, but these expenses would vanish from the budget and from the spending by category card. Avoid also creating "Fuel vehicle A" and "Fuel vehicle B" categories: that multiplies budget lines for information the class already gives.

**In short**: always set the category. Add a class when you want to follow an object, a project or a person across several categories. In a split transaction, each line has its own category and its own class.

## Months that start on payday

By default, months follow the calendar. If you are paid on another day, **Month start** (Transactions and Budgets tabs) makes your months start on that day:

- **a general rule**: the day of the month, in the previous month (25th: January runs from 25 December to 24 January) or in the month itself;
- **an own date for one month**, when the salary comes early or late: in the same panel, or by editing the salary transaction, **Start … on this date**. Paid on 25 November, 18 December and 25 January: January runs from 18 December to 24 January, as a single month.

Budgets, end-of-month balances, the transaction list and the chart cards follow, and the dates are shown next to the month name. No transaction is changed. Changing a date also re-splits the actual amounts of past budgets. Automatic entry of scheduled transactions still counts from the 1st of the calendar month. The setting belongs to the profile. Day 1 restores calendar months.

Services: `my_bank.list_periods` (also returns the dates of the previous, current and next month), `update_period_settings`, `set_period_start`. Requires My Bank API 0.16.0.

## Profiles

A profile is a separate set of accounts, categories, classes and payees — for example one per person of the household. It is only about keeping things apart, not about access control (access stays per Home Assistant user, see the integration options).

- Every installation starts with one profile; existing data belongs to it. With a single profile, nothing changes on the cards.
- **Settings → Devices & services → My Bank → Configure → Profiles**: rename a profile or add one (it starts empty). From two profiles on, these options open on a menu: **Delete a profile** removes a profile and all its data (accounts, transactions, schedules, budgets, categories, classes, payees) after two confirmations.
- From two profiles on, buttons at the top of `custom:my-bank-card` (and of the transactions card) switch from one profile to the other. The choice is remembered by the browser. Everything shown and created in the card then belongs to the selected profile.
- Small cards set to an account use that account's profile; the others follow the profile selected in the main card.
- Transactions, schedules and budgets follow the profile of their account. A transfer only links two accounts of the same profile. Payment methods and shared expenses are common to all profiles.
- Requires My Bank API 0.12.0 or later.

## Payment due dates

A transaction can have an optional **payment due date** (empty by default: nothing changes for it). A scheduled transaction can set one on every transaction it generates, as a number of days after the transaction date (0 = the same day; empty = no due date).

Until it is cleared (☑), a transaction with a due date is flagged:

- in **orange** from a few days before its due date — how many is set in the integration options (Settings → Devices & services → My Bank → Configure, **Payment due dates**, 7 days by default);
- in **red**, as unpaid, once the due date has passed.

The warnings show on the balance card and the dashboard tiles (count and total per account), and in the Transactions tab: a banner lists the account's transactions to pay, even outside the period shown, each with a button to clear it, and the rows get a coloured badge. `my_bank.list_due_transactions` returns the same list for automations (e.g. a reminder notification). Requires My Bank API 0.10.0.

## Importing bank statements

**Import** in the Transactions tab reads a statement downloaded from your bank's website — CSV, OFX/QFX, CAMT.053, MT940 or QIF — into the account shown, as often as you like:

- a **preview** comes first, nothing is saved before **Import**: each line is new, already imported (skipped: re-importing an overlapping statement never creates duplicates) or matches a transaction you entered by hand — same amount, date at most a few days apart (7 by default, set in the import panel). That one is completed and cleared instead of duplicated;
- new lines come with a suggested **payee and category**, taken from the bank descriptions already imported (numbers such as dates or invoice numbers are ignored, so `DIRECT DEBIT ACME ENERGY INV 12345` is recognised next month as `… INV 67890`), otherwise from an existing payee whose name appears in the description. Change them in the preview; what you correct is reused next time;
- the same statement imported again in another format (the OFX, then the CSV) is recognised too: those lines are shown as already imported and skipped, unless you choose **Create anyway**;
- the preview groups the columns from the **imported file** (date, bank description, amount) and those of the **transaction in My Bank** (description entered, payee, category), with the action in between;
- CSV columns are guessed (date, amount or debit/credit, description…) and can be chosen by hand; the choice is remembered for the account;
- when the file gives the closing balance (OFX, CAMT.053, MT940), the preview compares it with the cleared balance after the import;
- under the preview, **In My Bank, missing from the statement** lists the account's transactions over the statement's dates that no line of the file matches (a duplicate entered by hand, a transaction cleared too early, a mistyped amount), with their total: when the whole statement is already in the account but the balance does not match, the difference is there (My Bank API 0.15.0);
- an import can be **undone** (right after, or from the list of previous imports): what it created is deleted, what it completed goes back to how it was.

The bank's description stays on each imported transaction (tooltip, and searched by the text filter).

**Balance adjustment**: in the reconciliation helper, **Adjust balance** records a transaction for the remaining difference (fees, interest, a prepaid card with no statement to import) so that the cleared balance matches the balance entered. Service: `my_bank.adjust_balance`. An account's **opening balance** and its date are set in the account form.

Requires My Bank API 0.14.0. Services: `my_bank.preview_bank_import`, `import_bank_statement`, `list_import_batches`, `delete_import_batch`, `get_import_settings`, `update_import_settings`.

## Entities

No sensor is created on a new installation: choose the ones to publish in the integration options (Settings → Devices & services → My Bank → Configure). The state of a sensor can be read by **every** Home Assistant user, whatever their access to My Bank, so publish only what you use in automations or dashboards; the cards don't need any sensor. An account created later is not published until you choose it.

- **One sensor per account**: state = total balance (including future-dated transactions), in the account's own currency; attributes `solde_pointe` (cleared), `solde_rapproche` (reconciled), `account_id`, `kind`, `closed`, `is_default`. Refreshed every 5 minutes and after every change.
- **Scheduled transactions ending** (`sensor.scheduled_transactions_ending` on an English installation; the entity ID follows the language of Home Assistant when the integration is added): number of scheduled transactions whose last occurrence falls within 30 days, with the list in attributes — handy for a notification automation.

## Services

Every object can be created, modified or deleted from automations and scripts: `my_bank.create_transaction`, `create_transfer`, `set_transaction_state`, `create_schedule`, `set_budget_lines`, `add_shared_expense`… (50+ services, see **Developer tools → Actions**). Read services (`list_accounts`, `search_transactions`, `list_due_transactions`, `get_budget_report`…) return data with `response_variable`.

```yaml
action: my_bank.create_transaction
data:
  account_id: 1
  date: "2026-10-09"
  amount: "-12.50"
  payee_name: Bakery
  category_id: 5
```

## Languages

The integration UI (setup, services and repairs) and cards follow the Home Assistant language: English, French, German or Spanish (English for any other language). My Bank API server messages are translated separately in the server repository; Spanish server-message translations are not included here. On a fresh install, the server's default payment methods are renamed according to the languages supported by My Bank API.

## Updating

Update the integration with the Marketplace (HACS) and the server from Settings → Apps (or `docker compose pull`). If the server is older than the integration needs, Home Assistant raises a repair issue telling you so.

## Importing from MS Comptes Bancaires

The server imports the QIF and payee CSV exports of MS Comptes Bancaires — see the [My Bank API README](https://github.com/Patafoin/my-bank-api).

## Security

Keep My Bank API on your local network. Never expose it to the Internet: remote access goes through Home Assistant, which already handles authentication.

Access to My Bank is set **per Home Assistant user** in the integration options (Settings → Devices & services → My Bank → Configure): for each user who is not an administrator, **No access**, **Read only** or **Read and write**, plus a level for users created later. Without access, the cards show a message instead of the data; read access also opens file attachments. On a new installation, non-admin users have no access. Administrators always have full access (they can change the options anyway), and automations and scripts started by Home Assistant are not restricted.

Sensors are the exception: Home Assistant gives the state of every entity to every logged-in user. See [Entities](#entities): publish only the sensors you need.

## Translations

Adding or fixing a language is welcome:

- Home Assistant texts (setup, services, repairs): `custom_components/my_bank/translations/<lang>.json`, with `strings.json` as the English source.
- Cards: the `I18N` dictionary at the end of `custom_components/my_bank/www/my-bank-card.js`, keyed by the French text of the card.
- Server messages: `src/my_bank_api/i18n_messages.py` in [my-bank-api](https://github.com/Patafoin/my-bank-api).

Tests check the Home Assistant translations against every source key and placeholder, and verify complete English, German and Spanish card dictionaries.

## License

MIT
