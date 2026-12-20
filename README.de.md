# My Bank für Home Assistant

🇬🇧 [Read in English](https://github.com/Patafoin/ha-my-bank/blob/main/README.md) · 🇫🇷 [Lire en français](https://github.com/Patafoin/ha-my-bank/blob/main/README.fr.md) · 🇪🇸 [Leer en español](https://github.com/Patafoin/ha-my-bank/blob/main/README.es.md)

[![Marketplace (HACS)](https://img.shields.io/badge/Marketplace%20%28HACS%29-default-41BDF5.svg)](https://hacs.xyz/)
[![Validate](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml)
[![Tests](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml)

Persönliche Finanzverwaltung in Home Assistant, so wie Haushaltsbuch-Programme am Computer: Konten mit drei Kontoständen, abgeglichene und abgestimmte Buchungen, Aufteilungen, Umbuchungen, hierarchische Kategorien, Daueraufträge, Budgets und geteilte Ausgaben unter Freunden — über eine Dashboard-Karte, auf dem Handy, überall.

![Übersicht](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/card-dashboard.png)

💬 Fragen, Rückmeldungen, Ideen: [Diskussion im Home Assistant Community-Forum](https://community.home-assistant.io/t/my-bank-personal-bookkeeping-in-home-assistant-accounts-budgets-charts-scheduled-shared-expenses-100-local/1029114) (auf Englisch).

> Die Integration und die Karten sind auf **Englisch, Französisch, Deutsch und Spanisch** verfügbar und richten sich nach der Home-Assistant-Sprache. Meldungen der My-Bank-API werden separat in deren Repository übersetzt; spanische Servermeldungen sind hier nicht enthalten.

## Funktionsweise

My Bank besteht aus zwei Teilen:

| Teil | Was es ist | Installation |
|---|---|---|
| **My Bank API** | Der Server: speichert Ihre Daten in einer lokalen SQLite-Datenbank, berechnet Kontostände und Budgets, erzeugt die Daueraufträge, sichert sich jede Nacht selbst | Home Assistant **App** (früher *Add-on*; Home Assistant OS / Supervised) oder **Docker**-Container |
| **My Bank** (dieses Repository) | Die Integration und ihre Lovelace-Karten: Sensoren, Dienste und Benutzeroberfläche | **Marketplace (HACS)** |

Die Integration ist ein schlanker Client: Alle Regeln (Kontostände, Gegenbuchungen von Umbuchungen, Budgetberechnungen…) liegen im Server. Ihre Daten verlassen nie Ihr Netzwerk.

## Voraussetzungen

- Home Assistant **2026.2 oder neuer** und [Marketplace (HACS)](https://hacs.xyz/) zur Installation der Integration. Getestet mit 2026.2.3 und 2026.10.0.
- Für den Server, wahlweise:
  - **Home Assistant OS** oder eine **Supervised**-Installation auf einem 64-Bit-System (amd64 oder aarch64, z. B. Raspberry Pi 4/5 mit dem 64-Bit-Image), um die App zu nutzen — getestet mit Home Assistant OS 18.3;
  - oder **Docker** auf einem beliebigen 64-Bit-Rechner in Ihrem Netzwerk (amd64 oder arm64), für Installationen von Home Assistant Container / Core.

## Installation

### 1. Der Server

**Home Assistant OS / Supervised — App (empfohlen)**

[![App-Repository zu Ihrem Home Assistant hinzufügen.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FPatafoin%2Fha-addons)

Oder von Hand: Einstellungen → **Apps** → **App installieren** → ⋮ → **Repositories**, `https://github.com/Patafoin/ha-addons` hinzufügen. Danach **My Bank API** installieren und starten. Das ist alles: Die App erstellt ein Zugriffstoken für Home Assistant und meldet sich von selbst.

> Home Assistant-Versionen vor der Umbenennung nennen Apps **Add-ons** (Einstellungen → Add-ons → Add-on Store).

**Home Assistant Container / Core — Docker**

Erzeugen Sie zuerst das Zugriffstoken, eine lange Zufallszeichenkette, mit der Home Assistant mit dem Server spricht:

```bash
openssl rand -hex 32
# oder: python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Tragen Sie es unten in `MYBANK_API_TOKEN` ein und bewahren Sie es auf: Sie geben es in Schritt 3 in Home Assistant ein.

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
      TZ: Europe/Berlin
      MYBANK_API_TOKEN: "hier-das-erzeugte-token-einfuegen"
```

```bash
docker compose up -d
curl http://localhost:9931/api/v1/health   # der Server antwortet
```

Das Token wird gehasht in der Datenbank gespeichert. Ändern Sie die Variable und starten Sie neu, um es zu ersetzen; entfernen Sie sie, um es zu widerrufen. Wenn Sie das Token nicht in `compose.yaml` aufbewahren möchten, lassen Sie `MYBANK_API_TOKEN` weg und erstellen Sie stattdessen eines im Container: `docker exec my-bank-api my-bank token create ha` (wird nur einmal angezeigt).

Läuft Home Assistant auf demselben Rechner mit `network_mode: host`, veröffentlichen Sie den Port nur auf der Loopback-Schnittstelle (`"127.0.0.1:9931:8000"`) und geben Sie in Schritt 3 `http://127.0.0.1:9931` an: Der Server ist dann vom übrigen Netzwerk aus nicht erreichbar. Die interaktive API-Dokumentation (`/docs`) ist standardmäßig aus; fügen Sie `MYBANK_DOCS: "true"` hinzu, um sie aufzurufen.

Alle Einstellungen stehen im [README von My Bank API](https://github.com/Patafoin/my-bank-api) (auf Englisch).

### 2. Die Integration

[![Dieses Repository im Marketplace (HACS) öffnen.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Patafoin&repository=ha-my-bank&category=integration)

Einstellungen → **Marketplace**, nach **My Bank** suchen und **Installieren** wählen. Vor Home Assistant 2026.11 dieselbe Suche in **HACS** ausführen, **My Bank** herunterladen und Home Assistant neu starten.

Findet die Suche es nicht, das Repository über seinen Link hinzufügen: im Marketplace per Link hinzufügen → `https://github.com/Patafoin/ha-my-bank`; in HACS ⋮ → **Benutzerdefinierte Repositories** → dieselbe URL, Typ **Integration**.

### 3. Verbinden

- **Mit der App**: Einstellungen → Geräte & Dienste zeigt **My Bank** als entdeckt an. Auf **Konfigurieren** klicken und bestätigen.
- **Mit Docker**: Einstellungen → Geräte & Dienste → **Integration hinzufügen** → **My Bank**, dann die Server-URL (z. B. `http://192.168.1.10:9931`) und das in Schritt 1 erzeugte Token eingeben.

![Einrichtung](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/config-flow.png)

### 4. Die Karte hinzufügen

Die Karte wird automatisch registriert (keine Ressource hinzuzufügen). Ein Dashboard bearbeiten → **Karte hinzufügen** → **My Bank**.

Wenn die Karten nach einer Installation oder einem Update nicht in der Auswahl erscheinen, laden Sie die Seite ohne Cache neu (Strg+F5) oder leeren Sie den Cache der Companion-App. Die benutzerdefinierten Karten stehen unten in der Auswahl, oder suchen Sie nach „bank“.

## Die Karten

### `custom:my-bank-card` — alles, ein Reiter pro Thema

| Reiter (Schlüssel `sections`) | Inhalt |
|---|---|
| `dashboard` | Kontostände aller Konten, Budget des laufenden Monats |
| `transactions` | Buchungen eines Kontos mit laufendem Kontostand; Filter (als Standard speicherbar); Hinzufügen, Bearbeiten, Aufteilen, Umbuchen; Abgleichen (☐/☑) und Abstimmen (🔓/🔒) mit einem Klick; eine Abstimmungshilfe (alle Daten, nur nicht abgestimmte Buchungen) hebt die Buchung hervor, die eine Saldodifferenz erklärt, und rot eine abgeglichene Buchung, die wahrscheinlich mit falschem Vorzeichen erfasst wurde (Ausgabe als Einnahme oder umgekehrt); einen Beleg (Link oder vom Server gespeicherte Datei) mit einer Buchung verknüpfen, mit einem Klick zu öffnen (📎); eine optionale Zahlungsfrist, unbezahlte Buchungen rot und bald fällige orange markiert — siehe [Zahlungsfristen](#zahlungsfristen); mehrere Buchungen ankreuzen (Umschalt+Klick für einen Bereich), um Kategorie, Klasse, Empfänger oder Status (abgeglichen, abgestimmt) auf einmal zu ändern; angezeigte Liste als CSV herunterladen; Suche in allen Konten des Profils auf einmal |
| `accounts` | Konten (Girokonto, Sparkonto, Karte, Bargeld…), Währung, Anfangssaldo, Schließung, ein Standardkonto; standardmäßig alphabetisch oder in eigener Reihenfolge (▲/▼), die in allen Kontolisten gilt |
| `categories` / `tags` | Kategorienbaum (Einnahmen / Ausgaben / Sparen) und Klassen, eine zweite Achse für Auswertungen — siehe [Kategorien und Klassen](#kategorien-und-klassen) |
| `payees` | Empfänger mit Standardkategorie |
| `budgets` | Monatsbudget pro Konto: geplant / tatsächlich, Abweichung, Kopie eines früheren Budgets; eine **Auto**-Schaltfläche füllt die Monate einer Kategorie aus ihren geplanten Buchungen |
| `recurrences` | Daueraufträge (periodisch oder Ratenpläne), anstehende Ausführungen, automatische Erzeugung; nach Kategorie gruppiert, Filter nach Konto, Kategorie, Empfänger und Bezeichnung |
| `shares` | Geteilte Ausgaben einer Gruppe (Urlaub…): wer als Nächstes zahlt, wer wem am Ende wie viel schuldet |
| `help` | Integrierte Hilfe, ein kurzes Blatt pro Thema: erste Schritte, Konzepte, Buchungen, Kontoauszug importieren, Abgleich und Abstimmung, Konten und Salden, Kategorien vs. Klassen, Daueraufträge, Budgets, Monatsbeginn, geteilte Ausgaben, Profile, kleine Karten, Zugriff und Sensoren |

```yaml
type: custom:my-bank-card
sections:        # optional: ohne diesen Schlüssel werden alle Reiter angezeigt
  - dashboard
  - transactions
```

Geben Sie jeder Karteninstanz eigene `sections`, um eine Ansicht nur für die Erfassung, eine Ansicht für die Einstellungen usw. zusammenzustellen.

Die Salden im Banner des Bereichs Buchungen lassen sich auswählen, ordnen und hervorheben (visueller Editor oder `balances` / `balances_emphasis`). Schlüssel: `total` (voraussichtlich), `month_end` (voraussichtlich zum Monatsende), `with_budget` (Monatsende plus das noch offene Budget des laufenden Monats), `pointed` (Bank, abgeglichen), `reconciled` (abgestimmt).

```yaml
balances:            # optional: angezeigte Salden, in dieser Reihenfolge (Standard: alle fünf)
  - month_end
  - pointed
balances_emphasis:   # optional: hervorgehobene Salden
  - month_end
```

| Buchungen | Budgets |
|---|---|
| ![Buchungen](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/card-transactions.png) | ![Budgets](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/card-budgets.png) |

| Daueraufträge | Geteilte Ausgaben |
|---|---|
| ![Daueraufträge](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/card-schedules.png) | ![Geteilte Ausgaben](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/card-shares.png) |

### Kleine Karten für ein Handy-Dashboard

<img src="https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/de/mobile-cards.png" alt="Dashboard auf dem Handy" width="320" align="right">

| Karte | Optionen |
|---|---|
| `custom:my-bank-balance-card` | `account_id`, `balances`, `balances_emphasis` — die Salden eines Kontos (Standard: voraussichtlich groß, Bank, abgestimmt), gleiche Schlüssel wie die Hauptkarte |
| `custom:my-bank-entry-card` | `account_id`, `fields` — Schnellerfassung, vorausgefüllt anhand des Empfängers; die Schaltfläche „Alle Felder“ zeigt die ausgeblendeten Felder |
| `custom:my-bank-budget-card` | `budget_id`, `levels`, `period` (`month`, `previous`, `cumul`, `all`), `collapse_level` |
| `custom:my-bank-budget-trend-card` | `budget_id`, `period` (`12months`, `6months`, `year`, `last_year`, `budget`), `kinds` (`income`, `expense`, `savings`) — Budgeteinhaltung Monat für Monat (Ist / Plan in %, eine Linie pro Art, 100 % gestrichelt); Monate außerhalb des gewählten Budgets stammen aus einem anderen Budget desselben Kontos |
| `custom:my-bank-balance-history-card` | `account_ids`, `period` — Kontostandsverlauf (Linie) eines oder mehrerer Konten, gleiche Währung; eine Karte = ein Diagramm, mehrere Karten kombinieren, um Konten unterschiedlicher Größenordnung oder Währung zu trennen; Betragsachse mit hervorgehobener Nulllinie, Endsaldo in der Legende, Überfahren (oder Tippen) zeigt den Saldo jedes Kontos an diesem Tag |
| `custom:my-bank-upcoming-charge-card` | `account_ids`, `horizon` — bereits erfasste Buchungen (nach heute datiert) und noch nicht erfasste Ausführungen (gleiches Grün / Rot, heller), je nach Zeitraum pro Woche oder pro Monat; Einnahmen über der Achse, Ausgaben darunter, Beschriftung = Saldo des Zeitraums |
| `custom:my-bank-category-spending-card` | `account_ids`, `period` (`month`, `previous`, `3months`, `6months`, `12months`, `year`), `display` (`bars` oder `pie`), `other_percent` — Ausgaben nach Kategorie. Balken: der höchste Betrag entspricht 100 %. Kreisdiagramm: Kategorien unter `other_percent` % der Summe (Standard 3, 0 zum Abschalten) werden unter „Übrige“ zusammengefasst; Überfahren oder Antippen eines Abschnitts zeigt seinen Betrag, bei „Übrige“ die Liste der Kategorien |
| `custom:my-bank-share-card` | — geteilte Ausgaben |
| `custom:my-bank-transactions-card` | `balances`, `balances_emphasis` — nur der Bereich Buchungen der Hauptkarte (gleicher Code) |

Alle Karten haben einen visuellen Editor.

<br clear="right">

**Diagrammkarten** — Kontostandsverlauf, Budgeteinhaltung, anstehende Buchungen und Ausführungen, Ausgaben nach Kategorie:

![Diagrammkarten](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/chart-cards.png)

## Kategorien und Klassen

My Bank bietet zwei Möglichkeiten, eine Buchung einzuordnen: die **Kategorie** und die **Klasse**. Sie haben nicht dieselbe Aufgabe.

**Die Kategorie: wofür das Geld war — verwenden Sie sie vorrangig.** Sie beantwortet die Frage „wofür wurde das ausgegeben (oder eingenommen)?“: Lebensmittel, Wohnen, Kraftstoff… Alles ist um sie herum aufgebaut:
- die **Budgets** (geplant / tatsächlich pro Kategorie),
- die Karte **Ausgaben nach Kategorie**,
- der Baum Einnahmen / Ausgaben / Sparen mit seinen Unterkategorien,
- die **Standardkategorie** der Empfänger, die die Erfassung vorausfüllt.

Eine Buchung ohne Kategorie taucht in keiner dieser Auswertungen auf.

**Die Klasse: eine zusätzliche, optionale Achse für Auswertungen.** Sie beantwortet eine andere Frage: „für wen oder wofür genau?“. Sie dient der Analyse: Buchungen aus verschiedenen Kategorien zusammenfassen oder eine Kategorie aufteilen. Klassen haben kein Budget; man nutzt sie vor allem, um die Buchungsliste zu filtern, die dann die Summe anzeigt.

**Beispiel: zwei Fahrzeuge**

| Buchung | Kategorie | Klasse |
|---|---|---|
| Tanken, 60 € | Kraftstoff | Fahrzeug A |
| Tanken, 45 € | Kraftstoff | Fahrzeug B |
| Inspektion, 180 € | Fahrzeugwartung | Fahrzeug A |

- Die Kategorie **Kraftstoff** bringt die 105 € Kraftstoff ins Budget und in die Ausgabenkarte, egal welches Fahrzeug.
- Die Klasse **Fahrzeug A** zeigt, was dieses Fahrzeug kostet (240 €, Kraftstoff und Wartung zusammen): Filtern Sie die Buchungsliste nach dieser Klasse. Mit Kategorie = Kraftstoff und Klasse = Fahrzeug A erhalten Sie nur den Kraftstoff dieses Fahrzeugs.

Vermeiden Sie es, nur die Klasse ohne Kategorie zu setzen: Die Auswertung pro Fahrzeug würde weiterhin funktionieren, aber diese Ausgaben würden aus dem Budget und aus der Karte Ausgaben nach Kategorie verschwinden. Vermeiden Sie auch Kategorien wie „Kraftstoff Fahrzeug A“ und „Kraftstoff Fahrzeug B“: Das vervielfacht die Budgetzeilen für eine Information, die die Klasse bereits liefert.

**Kurz gesagt**: Setzen Sie immer die Kategorie. Fügen Sie eine Klasse hinzu, wenn Sie einen Gegenstand, ein Projekt oder eine Person über mehrere Kategorien hinweg verfolgen möchten. In einer aufgeteilten Buchung hat jede Zeile ihre eigene Kategorie und ihre eigene Klasse.

## Monate, die am Zahltag beginnen

Standardmäßig folgen die Monate dem Kalender. Wenn Sie an einem anderen Tag bezahlt werden, lässt **Monatsbeginn** (Tabs Buchungen und Budgets) Ihre Monate an diesem Tag beginnen:

- **eine allgemeine Regel**: der Tag, im Vormonat (25.: der Januar geht vom 25. Dezember bis zum 24. Januar) oder im Monat selbst;
- **ein eigenes Datum für einen Monat**, wenn das Gehalt früher oder später kommt: im selben Bereich oder beim Bearbeiten der Gehaltsbuchung, **… an diesem Datum beginnen lassen**. Bezahlt am 25. November, 18. Dezember und 25. Januar: Der Januar geht vom 18. Dezember bis zum 24. Januar, als ein einziger Monat.

Budgets, Salden zum Monatsende, die Buchungsliste und die Diagrammkarten richten sich danach; die Daten stehen neben dem Monatsnamen. Keine Buchung wird geändert. Eine Datumsänderung teilt auch die Ist-Beträge vergangener Budgets neu auf. Die automatische Buchung zählt weiterhin ab dem 1. des Kalendermonats. Die Einstellung gehört zum Profil. Tag 1 stellt die Kalendermonate wieder her.

Dienste: `my_bank.list_periods` (liefert auch die Daten des vorherigen, aktuellen und nächsten Monats), `update_period_settings`, `set_period_start`. Erfordert My Bank API 0.16.0.

## Profile

Ein Profil ist ein eigener Satz von Konten, Kategorien, Klassen und Empfängern — zum Beispiel eines pro Person im Haushalt. Es dient nur der Trennung, nicht der Zugriffskontrolle (der Zugriff bleibt pro Home-Assistant-Benutzer in den Optionen der Integration geregelt).

- Jede Installation beginnt mit einem Profil; vorhandene Daten gehören dazu. Mit einem einzigen Profil ändert sich an den Karten nichts.
- **Einstellungen → Geräte & Dienste → My Bank → Konfigurieren → Profile**: ein Profil umbenennen oder eines hinzufügen (es beginnt leer). Ab zwei Profilen öffnen sich diese Optionen mit einem Menü: **Ein Profil löschen** löscht ein Profil mit allen Daten (Konten, Buchungen, Daueraufträge, Budgets, Kategorien, Klassen, Empfänger) nach zwei Bestätigungen.
- Ab zwei Profilen wechseln Schaltflächen oben in `custom:my-bank-card` (und in der Buchungskarte) zwischen den Profilen. Die Wahl merkt sich der Browser. Alles, was die Karte dann zeigt und anlegt, gehört zum gewählten Profil.
- Kleine Karten, die auf ein Konto eingestellt sind, verwenden dessen Profil; die anderen folgen dem in der Hauptkarte gewählten Profil.
- Buchungen, Daueraufträge und Budgets folgen dem Profil ihres Kontos. Eine Überweisung verbindet nur zwei Konten desselben Profils. Zahlungsarten und geteilte Ausgaben gelten für alle Profile.
- Erfordert My Bank API 0.12.0 oder neuer.

## Zahlungsfristen

Eine Buchung kann eine optionale **Zahlungsfrist** haben (standardmäßig leer: dann ändert sich nichts). Eine geplante Buchung kann bei jeder erzeugten Buchung eine setzen, als Anzahl Tage nach dem Buchungsdatum (0 = am selben Tag; leer = keine Zahlungsfrist).

Solange sie nicht abgeglichen ist (☑), wird eine Buchung mit Zahlungsfrist markiert:

- **orange** einige Tage vor ihrer Zahlungsfrist — wie viele, legen die Optionen der Integration fest (Einstellungen → Geräte & Dienste → My Bank → Konfigurieren, **Zahlungsfristen**, standardmäßig 7 Tage);
- **rot**, als unbezahlt, sobald die Frist abgelaufen ist.

Die Warnungen erscheinen auf der Saldokarte und den Kacheln der Übersicht (Anzahl und Summe pro Konto) sowie im Tab Buchungen: ein Banner listet die zu zahlenden Buchungen des Kontos, auch außerhalb des angezeigten Zeitraums, jede mit einer Schaltfläche zum Abgleichen, und die Zeilen erhalten ein farbiges Abzeichen. `my_bank.list_due_transactions` liefert dieselbe Liste für Automatisierungen (z. B. eine Erinnerungsbenachrichtigung). Erfordert My Bank API 0.10.0.

## Kontoauszüge importieren

**Importieren** im Reiter Buchungen liest einen von der Website der Bank heruntergeladenen Kontoauszug — CSV, OFX/QFX, CAMT.053, MT940 oder QIF — in das angezeigte Konto, so oft man will:

- zuerst eine **Vorschau**, vor **Importieren** wird nichts gespeichert: jede Zeile ist neu, bereits importiert (übersprungen: ein überlappender Auszug erzeugt nie Duplikate) oder passt zu einer manuell erfassten Buchung — gleicher Betrag, höchstens wenige Tage Abstand (standardmäßig 7, im Import-Bereich einstellbar). Diese wird ergänzt und abgeglichen statt verdoppelt;
- neue Zeilen kommen mit vorgeschlagenem **Empfänger und Kategorie**, nach den bereits importierten Buchungstexten der Bank (Zahlen wie Daten oder Rechnungsnummern werden ignoriert: `LASTSCHRIFT ACME ENERGIE RG 12345` wird im nächsten Monat als `… RG 67890` erkannt), sonst nach einem vorhandenen Empfänger, dessen Name im Text vorkommt. Man ändert sie in der Vorschau; Korrekturen werden beim nächsten Mal wiederverwendet;
- derselbe Auszug, erneut in einem anderen Format importiert (erst OFX, dann CSV), wird ebenfalls erkannt: diese Zeilen erscheinen als bereits importiert und werden übersprungen, außer man wählt **Trotzdem anlegen**;
- die Vorschau gruppiert die Spalten der **importierten Datei** (Datum, Buchungstext der Bank, Betrag) und die der **Buchung in My Bank** (erfasster Buchungstext, Empfänger, Kategorie), mit der Aktion dazwischen;
- CSV-Spalten werden erraten (Datum, Betrag oder Soll/Haben, Text…) und können von Hand gewählt werden; die Wahl wird für das Konto gespeichert;
- gibt die Datei den Schlusssaldo an (OFX, CAMT.053, MT940), vergleicht die Vorschau ihn mit dem abgeglichenen Saldo nach dem Import;
- unter der Vorschau listet **In My Bank, nicht im Auszug** die Buchungen des Kontos im Zeitraum des Auszugs, zu denen keine Zeile der Datei passt (ein manuell erfasstes Duplikat, eine zu früh abgeglichene Buchung, ein falsch erfasster Betrag), mit ihrer Summe: ist der ganze Auszug schon im Konto, stimmt der Saldo aber nicht, liegt die Differenz dort (My Bank API 0.15.0);
- ein Import lässt sich **rückgängig machen** (sofort oder aus der Liste früherer Importe): Angelegtes wird gelöscht, Ergänztes erhält seinen vorherigen Stand.

Der Buchungstext der Bank bleibt an jeder importierten Buchung (Tooltip, und vom Textfilter durchsucht).

**Saldoanpassung**: in der Abstimmungshilfe bucht **Saldo anpassen** die verbleibende Differenz (Gebühren, Zinsen, Prepaid-Karte ohne importierbaren Auszug), damit der abgeglichene Saldo dem eingegebenen entspricht. Dienst: `my_bank.adjust_balance`. **Anfangssaldo** und Datum eines Kontos werden im Kontoformular gesetzt.

Benötigt My Bank API 0.14.0. Dienste: `my_bank.preview_bank_import`, `import_bank_statement`, `list_import_batches`, `delete_import_batch`, `get_import_settings`, `update_import_settings`.

## Entitäten

Bei einer neuen Installation wird kein Sensor angelegt: Wählen Sie die zu veröffentlichenden in den Optionen der Integration (Einstellungen → Geräte & Dienste → My Bank → Konfigurieren). Der Zustand eines Sensors ist für **jeden** Home-Assistant-Benutzer lesbar, unabhängig von seinem Zugriff auf My Bank: Veröffentlichen Sie nur, was Sie in Automatisierungen oder Dashboards nutzen; die Karten benötigen keinen Sensor. Ein später angelegtes Konto wird erst veröffentlicht, wenn Sie es wählen.

- **Ein Sensor pro Konto**: Zustand = Gesamtsaldo (einschließlich Buchungen mit künftigem Datum), in der Währung des Kontos; Attribute `solde_pointe` (abgeglichen), `solde_rapproche` (abgestimmt), `account_id`, `kind`, `closed`, `is_default`. Wird alle 5 Minuten und nach jeder Änderung aktualisiert.
- **Auslaufende Daueraufträge** (`sensor.auslaufende_dauerauftrage` auf einer deutschen Installation; die Entitäts-ID folgt der Sprache von Home Assistant beim Hinzufügen der Integration): Anzahl der Daueraufträge, deren letzte Ausführung in die nächsten 30 Tage fällt, mit der Liste als Attribute — praktisch für eine Benachrichtigungs-Automatisierung.

## Dienste

Jedes Objekt kann aus Automatisierungen und Skripten heraus erstellt, geändert oder gelöscht werden: `my_bank.create_transaction`, `create_transfer`, `set_transaction_state`, `create_schedule`, `set_budget_lines`, `add_shared_expense`… (über 50 Dienste, siehe **Entwicklerwerkzeuge → Aktionen**). Die Lesedienste (`list_accounts`, `search_transactions`, `list_due_transactions`, `get_budget_report`…) geben Daten über `response_variable` zurück.

```yaml
action: my_bank.create_transaction
data:
  account_id: 1
  date: "2026-10-09"
  amount: "-12.50"
  payee_name: Bäckerei
  category_id: 5
```

## Sprachen

Die Integrationsoberfläche (Einrichtung, Dienste und Reparaturen) und die Karten folgen der Home-Assistant-Sprache: Englisch, Französisch, Deutsch oder Spanisch (Englisch für andere Sprachen). Meldungen der My-Bank-API werden separat in deren Repository übersetzt; spanische Servermeldungen sind hier nicht enthalten. Bei einer Neuinstallation werden die vom Server standardmäßig angelegten Zahlungsarten entsprechend den von My Bank API unterstützten Sprachen umbenannt.

## Aktualisierung

Aktualisieren Sie die Integration mit dem Marketplace (HACS) und den Server unter Einstellungen → Apps (oder `docker compose pull`). Ist der Server zu alt für die Integration, meldet Home Assistant dies über eine Reparaturmeldung.

## Import aus MS Comptes Bancaires

Der Server importiert die QIF-Exporte und die Empfänger-CSV von MS Comptes Bancaires — siehe [README von My Bank API](https://github.com/Patafoin/my-bank-api).

## Sicherheit

Behalten Sie My Bank API in Ihrem lokalen Netzwerk. Stellen Sie sie nie ins Internet: Der Fernzugriff läuft über Home Assistant, das die Authentifizierung bereits übernimmt.

Der Zugriff auf My Bank wird **pro Home-Assistant-Benutzer** in den Optionen der Integration eingestellt (Einstellungen → Geräte & Dienste → My Bank → Konfigurieren): für jeden Benutzer, der kein Administrator ist, **Kein Zugriff**, **Nur lesen** oder **Lesen und schreiben**, dazu eine Stufe für später angelegte Benutzer. Ohne Zugriff zeigen die Karten statt der Daten einen Hinweis; Lesezugriff öffnet auch die Dateibelege. Bei einer neuen Installation haben Benutzer ohne Administratorrechte keinen Zugriff. Administratoren haben immer vollen Zugriff (sie können die Optionen ohnehin ändern), und von Home Assistant gestartete Automationen und Skripte sind nicht eingeschränkt.

Sensoren sind die Ausnahme: Home Assistant übermittelt den Zustand jeder Entität an jeden angemeldeten Benutzer. Siehe [Entitäten](#entitäten): Veröffentlichen Sie nur die nötigen Sensoren.

## Übersetzungen

Eine Sprache hinzuzufügen oder zu verbessern ist willkommen:

- Texte von Home Assistant (Einrichtung, Dienste, Reparaturen): `custom_components/my_bank/translations/<sprache>.json`, mit `strings.json` als englischer Quelle.
- Karten: das Wörterbuch `I18N` am Ende von `custom_components/my_bank/www/my-bank-card.js`, nach dem französischen Text der Karte indiziert.
- Servermeldungen: `src/my_bank_api/i18n_messages.py` in [my-bank-api](https://github.com/Patafoin/my-bank-api).

Die Tests prüfen alle Home-Assistant-Übersetzungsschlüssel und Platzhalter sowie vollständige englische, deutsche und spanische Kartendictionaries.

## Lizenz

MIT
