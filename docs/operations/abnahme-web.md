# Die persönliche Web-App prüfen

**[Projektziel und Teilaufgaben in #33](https://github.com/timjonaswechler/paperkite/issues/33)** · [Arbeitsstand](../../current-work.md) · [Entwicklung](development.md) · [Dokumentwerkzeuge](dokumente.md)

Die wichtigste Frage stellt sich nach der Abgabe. Kann eine Person bei zwei ähnlichen Stellen sagen, welche Unterlagen sie wann und auf welchem Weg eingereicht hat und was als Nächstes ansteht? Diese Anleitung beschreibt die Sollfälle. Der jeweilige Nachweis gehört mit dem geprüften Commit ins verlinkte Issue.

## Eine Prüfung beginnen

Nur den zum Teil-Issue passenden Abschnitt ausführen. Fehler zunächst mit unveränderten Quellen nachstellen. Danach genau eine Bedingung ändern und denselben Ablauf wiederholen. Ein erfolgreicher Einzeltest belegt nur das Verhalten, das er auch beobachtet.

- **Paperkite** verantwortet Bewerbung, Dokumente, Zuordnung und verständliche Rückmeldungen.
- **Integration** prüft die Übergänge zu T3 Upstream, insbesondere zwischen Chat, Dokument und Speicher. [T3-Änderungen](upstream.md) am tatsächlich aufgerufenen Pfad prüfen.
- **Betrieb** stellt die isolierte Instanz, den Schutz der Daten und die Wiederherstellung sicher. Die Testperson beurteilt den Weg bis zur Rückmeldung.

Im [eingerichteten Checkout](development.md#einrichten-und-prüfen) vom Projektverzeichnis aus arbeiten. Die Befehle verwenden Bash. Für einen reinen Quelltest genügt `pnpm compose`. Ein Durchlauf mit ausgeliefertem Webclient braucht einen aktuellen Build.

```bash
git rev-parse HEAD
git status --short
git -C vendor/t3 rev-parse HEAD
export T3CODE_DEV_SEED=0 VP_REMOTE_CACHE=off
unset PAPERKITE_CV_DOWNLOAD PAPERKITE_CV_ROOT
pnpm upstream:check
pnpm build
```

Für die manuelle Probe unter Linux eine eigene Instanz auf dem Testrechner verwenden. Nur Beispieldaten, ein neues Browserprofil und den kostenlosen Replay-Anbieter verwenden. Die Adresse gibt der Prozess beim Start aus. Die Tests erfordern keine Weiterleitung, keine Anmeldung bei einem Anbieter und keinen Versand.

```bash
mkdir -p .local/t3
probe=$(mktemp -d "$PWD/.local/t3/webprobe-XXXXXXXX")
port=0
```

```bash
env -i PATH="$PATH" HOME="$probe" T3CODE_DEV_SEED=0 \
  PAPERKITE_ROOT="$PWD" PAPERKITE_NODE="$(command -v node)" \
  T3CODE_HOME="$probe/app" T3CODE_CLI_PATH="$PWD/tooling/paperkite" \
  node .build/t3/apps/server/src/paperkite/main.ts \
  --root "$PWD" --home "$probe/app" --port "$port" --profile proof \
  --static-dir "$PWD/.build/t3/apps/web/dist"
```

Mit Strg+C nur den eigenen Prozess beenden. Für einen Neustart in derselben Shell `port` auf die zuvor ausgegebene Portnummer setzen und nur den letzten Befehlsblock wiederholen. Gleiche Adresse und gleiches Browserprofil beibehalten, damit der Browserspeicher derselbe bleibt. Bei belegtem Port abbrechen. Für einen frischen Server ein neues Verzeichnis erzeugen. Das Profil `proof` stellt Replay bereit.

## Zur richtigen Bewerbung zurückkehren

[Zuordnung](../internals/chat-navigation.md) · [Arbeitsfläche #1](https://github.com/timjonaswechler/paperkite/issues/1) · [Bearbeitungsformular #35](https://github.com/timjonaswechler/paperkite/issues/35) · [Dokumenteingabe #46](https://github.com/timjonaswechler/paperkite/issues/46) · [Ungültiger Link #36](https://github.com/timjonaswechler/paperkite/issues/36)

Zwei Bewerbungen mit unterschiedlichen IDs anlegen. Für die Zuordnungsprobe heißen sie „Studio Anker“ (A) und „Studio Birke“ (B). Beide Chats erhalten je eine eigene Replay-Nachricht. Für jeden Wechsel die Adresse, das sichtbare Unternehmen, die Rubrik, den Text im Editor und die Zuordnung der gespeicherten Daten prüfen. Eine Überschrift allein genügt nicht.

| Versuch                                                                                                                                                                                                  | Erwartete Beobachtung                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In A den Lebenslauf öffnen und einen Satz ungesendet lassen. B über die Seitenleiste öffnen, dort das Anschreiben wählen und im Browser zurückgehen.                                                     | Lebenslauf und ungesendeter Satz von A erscheinen gemeinsam. B zeigt bei der Rückkehr sein Anschreiben. Kein zusätzlicher Versand.                                                                                                    |
| In einen allgemeinen Chat und über beide Direktlinks zurück wechseln. Browser neu laden.                                                                                                                 | Der allgemeine Chat darf die Mitte einnehmen. Jede Bewerbung behält ihren eigenen Assistenten. Beim Neuladen bleiben die gewählte Rubrik, die Chat-ID und die gespeicherten Inhalte erhalten.                                         |
| Vom Chat A über die Übersicht nach B wechseln, den Chat B öffnen und in der Übersicht B eine Notiz bearbeiten. „Abbrechen“ und „Weiter bearbeiten“ als Kontrolle nutzen. Zweimal im Browser zurückgehen. | Nie ein bedienbares Formular von B neben dem Chat A. Bei Abbruch bleibt die Eingabe B zugeordnet. Bei Verwerfen bleibt die gespeicherte Fassung unverändert. Beim Speichern nur B ändern. Mit ungespeicherten Dokumenten wiederholen. |
| Fehlenden Link bei leerer Liste, mit einem zweiten Chat und mit lokalem Entwurf aufrufen. Als Gegenprobe die Daten eines gültigen alten Chats verspätet liefern.                                         | Bei fehlendem Ziel einen verständlichen Rückweg anbieten. Kein fremdes Ziel als vermeintlichen Treffer anzeigen. Beim alten Chat die richtige Zuordnung abwarten.                                                                     |
| Den letzten Tab schließen, wieder öffnen, dann den letzten Chat bewusst löschen.                                                                                                                         | Schließen bewahrt den gespeicherten Verlauf. Löschen lässt die Bewerbung erhalten. In beiden Fällen entsteht kein Ersatzchat.                                                                                                         |

### Wechsel ohne geöffneten Assistenten

1. Mit A und B vor dem ersten Chat beginnen. Aus „Chats“ zu „Bewerbungen“ wechseln. Auf `/` über die Seitenleiste A öffnen und „Lebenslauf“ wählen. Verlaufslänge festhalten. In B „Anschreiben“ wählen, zurück zu A wechseln und A erneut anklicken. Erwartet sind zwei zusätzliche Einträge. Das Wechseln der Rubrik und der zweite Klick auf A fügen keinen hinzu.
2. „Zurück“ öffnet das Anschreiben von B, „Vorwärts“ den Lebenslauf von A. Beide Richtungen auch nach F5 prüfen. Bei 390 Pixel Breite die Rubrik mit der Tastatur auswählen. Nach dem Schließen der Einstellungen und dem Neuladen müssen Unternehmen und Rubrik weiterhin stimmen. Die IDs und Revisionen beider Bewerbungen bleiben gleich. Es entsteht kein Chat.
3. Im zweiten Tab desselben Browserprofils B mit dem Anschreiben öffnen. Erst den Tab mit A, dann den mit B neu laden. Im ersten bleibt der Lebenslauf von A, im zweiten das Anschreiben von B. Das Kopieren der Adresse in einen neuen Tab erzeugt einen neuen Verlauf und prüft einen anderen Fall.
4. Im [Chromium-Test](../../integration/t3/overrides/apps/web/src/components/ChatView.browser.test.tsx) für B einen prüfbaren Brief bereitstellen. Nachdem in B der Lebenslauf geöffnet war, von A über das Fertigsignal direkt zum Brief von B wechseln. Text ändern und zurückgehen. „Weiter bearbeiten“ behält die Eingabe in B, „Änderungen verwerfen“ führt zu A. Vorwärts erscheint wieder der gespeicherte Brief. Die [Probe mit gespeicherten Dokumenten](#gespeicherte-dokumente) auch auf `/` wiederholen.
5. Beim nächsten Laden B nur in der Testantwort auslassen. Auf dem Eintrag für B muss „Bewerbung nicht gefunden“ erscheinen. Weder der Inhalt von A noch ein Chat darf sich öffnen. Erst „Bewerbungen“ führt zur verbleibenden Bewerbung.

### Zweiter Chat und Neustart

In A den Lebenslauf öffnen und im ersten Chat eine Replay-Antwort abwarten. Modell und Berechtigung des ersten Chats festhalten. Im rechten Panel über „+“ einen zweiten Chat öffnen. Einen eindeutigen Satz ungesendet lassen, das Replay-Modell „Plan and reads“ und die Berechtigung „Supervised“ wählen. Die IDs beider Chats, das gemeinsame Projekt und die Nachrichtenanzahl je Chat festhalten.

1. Bei 390 Pixel Breite die Eingabe aufklappen. Modell, Satz und über die Tastatur geöffnete Berechtigungsauswahl prüfen. In der breiten Ansicht B öffnen. Dort darf der Text aus A nicht erscheinen. Per Tastatur zu A zurückkehren, dann den Tab neu laden.
2. Den Browserprozess beenden. Im selben Profil die Chatadresse von A erneut aufrufen. Eine frische Adresse darf mit der Übersicht beginnen. Anschließend den Lebenslauf wählen, nur die eigene Testinstanz am selben Port neu starten und den bestehenden Tab neu laden. Jetzt muss der Lebenslauf wieder sichtbar sein.
3. Nach jedem Schritt gehören die Modellauswahl, Berechtigung und der ungesendete Satz zum zweiten Chat. Abschließend den ersten Chat öffnen und seine ursprüngliche Unterhaltung, Modellauswahl und Berechtigung prüfen. Im zweiten muss der Satz noch genau einmal stehen. Es gibt weiterhin zwei Chats in A und keine zusätzliche Nachricht. Der lokale Entwurf ist an das Browserprofil gebunden.

### Fehlende Chatbestätigung

Für [#41](https://github.com/timjonaswechler/paperkite/issues/41) zuerst die [Tests mit kontrollierter Uhr](upstream.md#den-tatsächlich-verwendeten-pfad-nachweisen) ausführen. Anschließend die obige isolierte Instanz mit Replay verwenden. Jeweils eine erste Antwort abwarten. Unter „Chats“ und in einer Bewerbung mit `/side Probe-41` und demselben kleinen PNG einen zweiten Chat starten. Während des Versands im Ausgangschat „Noch nicht gesendet“ eingeben. Einen bestehenden Chat zusätzlich ohne `/side` prüfen.

Die Störung nur im Prüfprofil erzeugen, etwa über Playwright mit `page.addInitScript` vor dem Laden der Seite. Am WebSocket den ausgehenden `Request` für `orchestration.dispatchCommand` mit `type: "message.dispatch"` und dem Testtext markieren. Die Antwort `Exit` über `requestId` und denselben Socket zuordnen. Mehrteilige Antworten vor der Auswertung [zusammensetzen](../../vendor/t3/packages/shared/src/socketFrameParts.ts). Nur die markierte Nachricht stören. Für den ersten Versand eines neuen Chats zusätzlich `orchestration.launchThread` mit `initialMessage` prüfen.

1. **Vor der Annahme.** Den ersten markierten Aufruf zurückhalten und den Socket schließen. Bei neuer Sitzung muss derselbe Befehl mit unveränderter Chat-, Nachrichten- und Anhangs-ID ankommen. Die Antwort muss ohne Neuladen erscheinen.
2. **Nach der Annahme.** Dreimal die erfolgreiche Antwort abfangen und jeweils den Socket schließen. Alle drei Bestätigungen müssen auf dieselbe Annahme verweisen. Nach der dritten Unterbrechung den gespeicherten Stand über `orchestration.getThreadProjection` prüfen. Es gibt keinen vierten Sendeversuch.
3. **Nur eine Antwort fehlt.** Die Bestätigung zurückhalten und den Socket offen lassen. Die übrigen Nachrichten passieren lassen. Nach 55 Sekunden darf der Client den Verlauf prüfen. Bei passender Nachricht ist der Versand bestätigt. Ohne Zustellung wiederholen und auch eine ausbleibende Leseantwort mit der Testuhr prüfen. Spätestens nach 60 Sekunden ab Nachrichtenaufruf muss der nächste Befehl im Chat freikommen. Die Person sieht bei unklarem Ausgang einen Hinweis, vor erneutem Senden den Chat zu prüfen.
4. **Stumme Verbindung.** Ab dem markierten Aufruf auf diesem Socket alle Nachrichten in beide Richtungen zurückhalten, auch den Aufruf selbst. Keinen Verbindungswechsel auslösen. Automatische Erkennung, neue Sitzung und sichtbare Antwort getrennt protokollieren.
5. **Abbruch.** Wie in Schritt 1 alle drei Versuche vor der Annahme unterbrechen. Ohne weitere Eingabe müssen Text und Bild nach F5 wieder verfügbar sein. Prüfen, dass weder Nachricht noch Lauf angelegt wurden.
6. **Neuer Entwurf.** Schritt 5 in einem bestehenden Chat wiederholen und währenddessen weiterschreiben. „Prompt wiederherstellen“ muss den neuen Text schützen. Erst bei leerer Eingabe im ursprünglichen Chat dürfen Text und Bild zurückkehren. Die Wiederherstellung selbst löst keinen Versand aus.
7. **Bewusste Wiederholung.** Nach Schritt 5 die wiederhergestellte Nachricht einmal absenden und einen Lauf erwarten. Als Gegenprobe nach Schritt 2 denselben Text und dasselbe Bild bewusst erneut eingeben und absenden. Dieser neue Auftrag erhält eigene IDs und startet einen zweiten Lauf.

Im erfolgreichen Fall vor und nach F5 die Zuordnung im Browser und in der **eigenen Testdatenbank** vergleichen. Ein allgemeiner Nebenchat hat den Ausgangschat als Elternchat. Der zweite Bewerbungschat gehört als eigenständiger Chat zum selben Bewerbungsprojekt. Der neue Entwurf bleibt im Ausgangschat. Im Zielchat steht die gesendete Nachricht einmal, einschließlich des bytegleichen PNG.

In `orchestration_command_receipts` muss die Befehls-ID genau eine Annahme für den Zielchat ergeben. Ein bestehender Chat verwendet `message.dispatch`, ein neuer Chat hier `thread.create`. Die Bestätigungen derselben ID müssen dieselbe `result_sequence` liefern. Die Nachrichten-ID in `orchestration_v2_projection_messages` und `userMessageId` in `orchestration_v2_projection_runs` müssen denselben Lauf ergeben. Über die Lauf-ID in `orchestration_v2_projection_run_attempts` und die Versuchs-ID in `orchestration_v2_projection_provider_turns` genau einen abgeschlossenen Replay-Aufruf nachweisen. Bereits vorhandene Antworten des Ausgangschats getrennt zählen.

### Suche in der Chatliste

Für [#44](https://github.com/timjonaswechler/paperkite/issues/44) im isolierten Prüfprofil zuerst einen allgemeinen Chat und dann einen Bewerbungschat anlegen. Beide sollen dieselbe Zeichenfolge nur in der Antwort enthalten. Bei Replay eignet sich „replay“ aus „This turn is a replay.“.

1. Unter „Chats“ ohne Projektauswahl nach der Zeichenfolge suchen. In der Suchanfrage dürfen nur allgemeine Projekt-IDs stehen. Den einzigen Treffer öffnen und Adresse und Verlauf mit dem allgemeinen Chat vergleichen.
2. Unter „Bewerbungen“ die Stelle wieder öffnen. Dokument und Bewerbungschat müssen weiterhin zusammengehören.
3. Die folgenden Tests prüfen mit festen Daten 49, 50 und 51 neuere Treffer aus einem anderen Projekt. Ohne Filter verdrängt der 50. Treffer die ältere Antwort. Bei Auswahl des ersten Projekts bleibt sie erhalten. Titel, Nachrichten, ältere erledigte Chats, leere Auswahl, Trefferzahl und Seitenwechsel getrennt prüfen.

```bash
(cd .build/t3/apps/server && pnpm exec vp test run src/orchestration-v2/{ThreadSearch,ProjectionStore}.test.ts -t 'ThreadSearch|reserves the message limit|SQL list older settled')
(cd .build/t3/apps/web && pnpm exec vp test run --project browser src/components/ChatView.browser.test.tsx -t 'behind 50 newer')
```

Die Suche begrenzt den Aufwand weiterhin vorab auf die neuesten 10.000 Indexkandidaten oder beim direkten Lesen auf ein Fenster von 20.000 Nachrichtenzeilen über alle Projekte. Die Probe belegt keine vollständige Archivsuche.

### Lesestatus und letzte Öffnung

Für [#43](https://github.com/timjonaswechler/paperkite/issues/43) zwei Bewerbungen mit je einem Chat und einer abgeschlossenen Replay-Antwort vorbereiten. Nur das isolierte Prüfprofil verwenden. Die [automatischen Tests](upstream.md#den-tatsächlich-verwendeten-pfad-nachweisen) trennen die feste Testuhr, einen Verbindungswechsel und den gespeicherten Zustand.

1. Innerhalb von zehn Minuten A → B → A wählen und jeweils das Chatpanel öffnen. Die Bewerbungsübersicht allein ist kein Besuch. Im WebSocket je ein `thread.visit` mit `opened: true` erwarten. Laufende Antworten können zusätzlich reine Lesemeldungen auslösen.
2. Im Prüfprofil die Projektion in `orchestration_v2_projection_threads.payload_json` vor und nach jedem Wechsel vergleichen. Die Serverzeit `opens.openedAt` von A muss zuletzt neuer sein als die von B. Ohne neue Nachrichten bleibt die Lesemarke gleich. Bei beiden neu angelegten Chats bleibt `opens.score` bei 1.
3. Neuladen und A in einem zweiten Tab öffnen. Das erste für die Wertung verwendete Datum bleibt als `scoredAt` erhalten. Die zuletzt benutzten Chats von einer Ansicht ohne aktiven Chat aus prüfen, da die Befehlspalette den aktiven Chat ausblendet.
4. In `thread-visits.test.ts` die Bestätigung nach Annahme verlieren, den Lesestand zurücksetzen und die Verbindung erneuern. Die markierte Unterhaltung muss ungelesen bleiben. In der Gegenprobe ohne Serverannahme darf die fehlende Öffnung nachgeholt werden. Die Serverfälle unter `visited projection` prüfen das tatsächliche Zurücksetzen.

### Wartende Nachricht beim Stoppen

Für [#42](https://github.com/timjonaswechler/paperkite/issues/42) mit der [isolierten Instanz](#zweiter-chat-und-neustart) und einer erfundenen Bewerbung arbeiten. Die [automatisierten Prüfungen](#ausgewählte-automatisierte-prüfungen) testen Klick, Tastatur, abgewiesenen Stopp und Bearbeitung. Die [Serverfälle](upstream.md#den-tatsächlich-verwendeten-pfad-nachweisen) unterscheiden automatisches Einreihen und explizites Steuern.

Für die manuelle Gegenprobe im Prüfprofil eine eigene Kopie des Replay-Agenten als Testprogramm verwenden. Nur dort den ersten markierten `session/prompt` offen halten. Bei `session/cancel` den Eingang protokollieren und erst auf Freigabe mit `cancelled` antworten. Spätere Aufträge normal abspielen. Jeder Versuch beginnt mit einem leeren Testprofil.

1. Im Bewerbungschat den markierten Auftrag starten und während der Verarbeitung „A“ mit einem kleinen PNG einreihen. Ohne Stopp „Jetzt senden“ prüfen. Der Server muss `queued-message.promote-to-steer` annehmen.
2. Erneut aufbauen und stoppen. Nach Annahme von `thread.stop` bis zum Ende des aktiven Laufs darf „Jetzt senden“ bei A nicht angeboten werden. Im Eingabefeld „B“ tippen, Strg+Umschalt+Enter drücken (macOS ⌘+Umschalt+Enter) und weiter tippen. Kein Vorziehen, zusätzlicher Zeilenumbruch oder Verlust des Entwurfs.
3. Mit Enter absenden. Für B genau einmal `message.dispatch` mit `queue_after_active` erwarten. Im Zwischenstand bleibt der erste Lauf aktiv. A und B warten in dieser Reihenfolge. Nach Freigabe müssen A und B jeweils einmal verarbeitet werden. Erneut laden und die Anhangsbytes sowie die Reihenfolge prüfen.
4. Schritt 2 ohne B wiederholen. Die Bearbeitung von A abbrechen, erneut öffnen und mit geändertem Text und dem ursprünglichen Anhang speichern. Nur ein `queued-run.edit`. Nach Freigabe und F5 bleibt A angehalten. „Jetzt senden“ löst genau einen `queued-run.start` aus. Nach erneutem Laden darf kein weiterer Auftrag entstehen.

Dazu im jeweiligen Testprofil die Befehlsbelege, Nachrichten, Läufe und Anbieteraufrufe wie bei der [Chatbestätigung](#fehlende-chatbestätigung) vergleichen. Beim Zählen der sichtbaren Nachrichten durch den gesamten Verlauf scrollen oder das Fenster vergrößern. Der Chat rendert bei längerem Inhalt nur einen Ausschnitt.

### Gegenprobe mit einem Chatlink

1. Vor dem Anlegen des ersten Chats `/threads/00000000-0000-4000-8000-000000000036` aufrufen. Mit nur einem lokalen Entwurf und anschließend mit den beiden Chats A und B wiederholen. In B einen ungesendeten Satz lassen. Vor und nach jedem Aufruf die Bewerbungs- und Chat-IDs, die Nachrichtenanzahl je Chat und die lokalen Entwürfe vergleichen. Ein Durchgang enthält zusätzlich `?prompt=Testtext`.
2. Sobald die Einzelabfrage den fehlenden Chat mit HTTP 404 bestätigt, muss „Chat nicht gefunden“ erscheinen. Die Adresse bleibt stehen. Kein Editor, keine ausgewählte Bewerbung, kein neuer Entwurf und keine weitere Nachricht. Die beiden Rückwege „Bewerbungen“ und „Chats“ getrennt mit Maus und Tastatur prüfen.
3. Die Adresse von A kopieren und den letzten Chat von A über seine Aktionen löschen. Die Übersicht von A bleibt geöffnet. Erst der Aufruf der kopierten Adresse zeigt die Meldung. Für diesen Vergleich zählt der Zustand **nach** dem Löschen. In B muss der ungesendete Satz noch vorhanden sein.
4. Im [Chromium-Test](../../integration/t3/overrides/apps/web/src/components/ChatView.browser.test.tsx) bei einem gültigen älteren Chat die Detailantwort zurückhalten. Bis zur Freigabe weder die andere Bewerbung noch einen Entwurf aus dem Link anzeigen. Anschließend gehören Dokument, Assistent und verlinkter Text zu A. Bei fehlender Bewerbung stattdessen „Bewerbung nicht gefunden“ erwarten. Bei unterbrochener Verbindung muss „Erneut versuchen“ zum ursprünglichen Chat führen. Ausgeblendete Chats bleiben verborgen.
5. Den Chat von A in einem Browserprofil öffnen und das Profil schließen. Den Chat in einem zweiten Profil löschen. Im ersten Profil den alten Link mit `?prompt=Testtext` öffnen und die Verbindung zu `/ws` zunächst zurückhalten. Ein zwischengespeichertes Gespräch darf lesbar bleiben. Weder vor noch nach der Serverantwort darf der Text in einem Entwurf stehen. Ohne Löschung wiederholen. Erst bei bestätigtem Ziel erscheint der Text genau einmal im Editor von A und verschwindet aus der Adresse.
6. Die erste Antwort von `GET /api/paperkite/applications` im Testbrowser durch HTTP 503 ersetzen. „Bewerbungen konnten nicht geladen werden“ erwarten. „Erneut versuchen“ lädt die Zuordnung am selben Link. Ein Fehler der Einzelabfrage des Chats darf ebenfalls keine Löschmeldung auslösen. Dazu die ersten Antworten auf `/api/orchestration/threads/<ID>/bounded` durch 503 ersetzen und erst danach die echte 404 für die unbekannte ID durchlassen.

### Gespeicherte Dokumente

1. Die [Beispielvorlagen](#unterlagen-erstellen-und-wiederfinden) verwenden. In A und B je einen Lebenslauf und ein Anschreiben mit vier unterscheidbaren Namen speichern. IDs, Vorlagen und Revisionen festhalten. Vom Chat A über die Seitenleiste zur Übersicht von B und dann zum Chat B wechseln.
2. In einem Dokument von B den Namen ändern. Einmal direkt im Browser zurückgehen. In einem zweiten Durchgang zuvor den Reiter wechseln und „Weiter bearbeiten“ wählen. Bei der Rückfrage im Browserweg müssen Escape und „Weiter bearbeiten“ die Eingabe, den Chat und den ursprünglichen Verlaufseintrag erhalten. Ein zweiter Rücksprung während der Rückfrage darf keinen weiteren Dialog öffnen.
3. Einmal speichern. Bei der Notiz die Antwort testweise zurückhalten. Während das Formular noch offen ist, muss „Zurück“ die Eingabe bei B halten. Nach Freigabe der Antwort abwarten, bis das Eingabefeld verschwunden ist und die Notiz in der Übersicht steht. Dann `GET /api/paperkite/applications` erneut lesen. Bei Dokumenten `POST /api/paperkite/documents` mit der Aktion `library` für jede ID und Dokumentart wiederholen. Nur die gewählte Fassung von B darf sich um genau eine Revision ändern. Vorschauabrufe, Schreibvorgänge und Modellaufträge getrennt zählen.
4. Mit der gespeicherten Fassung und nach manuellem Zurücksetzen ohne Rückfrage zurückgehen. Einen neuen lokalen Wert eintragen und vorwärts erst abbrechen, dann verwerfen. Die letzte gespeicherte Fassung muss wieder erscheinen. Bis A zurück und bis B vorwärts gehen. Länge und Position im Verlauf vergleichen. Den Wechsel über die Seitenleiste und das Öffnen des Panels auf eine einzige Rückfrage prüfen.
5. Mit beiden Dokumentarten prüfen. Bei breitem Dokumentbereich die Reiter, bei schmalem die Auswahlliste benutzen. Als zusätzliche Kontrolle in einem neuen Chat derselben Bewerbung die erste Replay-Nachricht senden, während eine Dokumenteingabe offen ist. Der Wechsel von der Entwurfsadresse zur Chatadresse erhält den Text ohne Rückfrage.

Für die vollständige Prüfung von #1 allgemeine Chats, vorhandene Verwaltungsgespräche und automatische Ergebnisse mit gleichlautenden Titeln unterscheiden. Die Herkunft über IDs belegen. Eine kopierte Frage zur Vorlage ist kein Nachweis einer gespeicherten Importzuordnung. Dieselben Wege per Tastatur und in einer schmalen Ansicht wiederholen.

## Die erste Bewerbung speichern

[Erststart #9](https://github.com/timjonaswechler/paperkite/issues/9) · [Speicherbestätigung #34](https://github.com/timjonaswechler/paperkite/issues/34)

Auf `/` mit leerer Instanz beginnen. Die direkte Adresse `/welcome` umgeht die Startentscheidung. Der [Browsertest](../../apps/web/src/paperkite/FirstStart.browser.test.tsx) simuliert eine Installation ohne Anbieter, Projekte, Chats oder Bewerbungen. Beim echten Testserver das Profil `proof` mit Replay verwenden. In beiden Fällen beim Öffnen, Überspringen und Wiederaufnehmen keine Modellaufrufe, automatisch angelegten Projekte oder Chats zulassen.

| Ausgangslage                                             | Handlung und Sollzustand                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leer (`fresh`)                                           | „Erste Bewerbung anlegen“ per Tastatur öffnen. Fokus auf Unternehmen. Escape im leeren Dialog führt zur Hauptaktion zurück. Nur „Studio Anker“ und „UX Design“ eintragen und ohne Vorlagen oder Analyse speichern. Genau eine Bewerbung auf Revision 1 erscheint.                                                                     |
| Unterbrochen (`started`)                                 | „Mara Beispiel“, „Testweg 4a“ und eine erfundene Signatur ausdrücklich im Profil speichern. Browser und Server neu starten. Die Begrüßung zeigt die gespeicherten Schritte. Ein offener Vorlagenimport lässt sich mit derselben ID fortsetzen. Eine laufende oder zu prüfende Stellenanalyse bleibt über die Seitenleiste erreichbar. |
| Übersprungen oder abgeschlossen (`skipped`, `completed`) | Auf zwei frischen Installationen einmal direkt überspringen, einmal nach freiwilligen Schritten abschließen. Nach F5, Browserwechsel und Serverneustart direkt zur Arbeit. Über Einstellungen → Info → Willkommensseite zurück. Der erneute Aufruf ändert die Entscheidung nicht.                                                     |
| Bewerbung vorhanden (`existing`)                         | Auch ohne vorherige Entscheidung und ohne Chat öffnet ein neues Browserprofil direkt den Arbeitsbereich. Mit demselben Browser unter derselben Adresse auf eine neue leere Testinstanz wechseln. Die Begrüßung muss wieder erscheinen.                                                                                                |
| Ausfall                                                  | `GET /api/paperkite/setup` mit 503 beantworten. Die Arbeit bleibt erreichbar. In der manuell geöffneten Einrichtung „Wiederholen“ sowie „Zu den Bewerbungen“ prüfen. Ein gescheiterter POST zum Überspringen lässt die Entscheidung offen.                                                                                            |

Die [Statusabfrage](../../packages/paperkite-core/src/Setup.ts) leitet den Fortschritt aus vorhandenen Daten ab. In `paperkite_setup` stehen nur ausdrücklich bestätigte Entscheidungen. Den Anschreibenschalter im Einstieg einschalten und nach F5 unter Dokumentvorlagen wieder ausschalten. Nach Rückkehr müssen beide Ansichten denselben Wert zeigen. Für diese Probe keine Bewerbung mit aktiver Automatik speichern.

### Vom Import bis zur ersten PDF

1. Eine `.txt`-Datei im Lebenslauf abweisen lassen. Für Lebenslauf und Anschreiben jeweils eine TeX-Datei und ein ZIP mit `main.tex` und `parts/text.tex` verwenden. Im ZIP den Text per `\input{parts/text}` laden. Die vier Texte durch „Nord“, „West“, „Ost“ und „Sued“ unterscheidbar machen. Alle enthalten `{{Name}}`, beide Anschreiben zusätzlich `{{Firma}}`.
2. „Nord“ unterbrechen, die Seite erneut öffnen und den Import fortsetzen. Beim ersten Import mit leerem Profil darf `{{Name}}` kein Personenname werden. „Mara Beispiel“ einsetzen und die vier Vorlagen jeweils nach der PDF-Prüfung speichern. Vier Uploads, vier unveränderte Originale und je eine freigegebene Fassung mit passenden Feldzuordnungen erwarten.
3. „Nord“ und „Sued“ als Standards wählen. In der ersten Bewerbung die Vorbelegung samt Version prüfen. Danach die Standards wechseln. Die Unterlagen der ersten Bewerbung müssen „Nord“ und „Sued“ behalten. Die gespeicherten PDFs auf den Namen und das Anschreiben auf „Studio Anker“ prüfen.
4. Auf einer weiteren Testinstanz ein Anschreiben mit `{{Unterschrift}}` freigeben. Die Testsignatur anschließend aus dem Profil entfernen. Im neuen Dokument muss der fehlende Wert auffallen. Vor Ort eine Signatur zeichnen, speichern und ins Dokument übernehmen. Zuordnung, PDF und F5 ohne erneute Einrichtung prüfen.

Für die [Uploadprobe](../../apps/web/src/paperkite/documents/TemplateImport.browser.test.tsx) nur im Testbrowser `beginImport` an `/api/paperkite/documents` abfangen. Einmal vor der Zustellung mit 503 antworten. Ohne gespeicherten Entwurf muss sich die Datei erneut auswählen lassen. Dann die Anfrage zustellen und die erfolgreiche Antwort durch 504 ersetzen. Die Wiederaufnahme muss unter derselben ID genau den vorhandenen Entwurf öffnen. Fällt auch `resumeImport` aus, darf „Upload prüfen“ nur die Statusabfrage wiederholen. Nach F5 genau einen Entwurf erwarten.

Den manuellen Weg zusätzlich bei 360 CSS-Pixeln Breite und mit Tab, Umschalt+Tab, Eingabe und Escape prüfen. Für die Verständlichkeitsprobe der Testperson nur die Ziele nennen. Kann sie ohne Hilfe die erste Stelle speichern, die freiwilligen Schritte wiederfinden und nach einer unterbrochenen Speicherung die Zahl der Bewerbungen feststellen? Je Ziel „ohne Hilfe“, „mit Hilfe“ oder „abgebrochen“ samt Hindernis dokumentieren. Eine automatisierte Ausführung misst das Verständnis der Testperson nicht.

### Eine fehlende Speicherbestätigung nachstellen

Für die Fehlerprobe nur im Testbrowser die Antwort auf den ersten `POST /api/paperkite/applications` beeinflussen. Die Fälle mit jeweils einer neuen ID beginnen. Beim Wiederholen die Anfrage samt ID, Revision und Vorlagenauswahl unverändert lassen.

| Fall              | Eingriff                                                                                                                   | Kontrolle                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abgelehnt         | Vor Zustellung 503 zurückgeben.                                                                                            | Kein Datensatz. Eingaben bleiben erhalten. Wiederholen ergibt genau eine Bewerbung.                                                                  |
| Bestätigung fehlt | Anfrage einmal zum Testserver durchlassen. Antwort mit Revision 1 im Test festhalten, dem Browser stattdessen 504 liefern. | Bereits vor der Wiederholung existiert genau ein Datensatz. Danach dieselbe ID und Revision wiederfinden. Keine Vorlagenwarnung ohne Vorlagenfehler. |
| Widerspruch       | Im zweiten Fenster eine neue Revision speichern oder abweichende Vorlagen wählen.                                          | Kein stilles Überschreiben. Tatsächlicher Konflikt und ungültige Auswahl sind unterscheidbar.                                                        |

Für die Prüfung mit zwei Fenstern „Studio Anker / UX Design“ auf Revision 1 in beiden Fenstern bearbeiten. „Anmerkung im ersten Tab“ stehen lassen. Im zweiten „Bestätigte Fassung aus Fenster zwei“ speichern. Im ersten Fenster muss ein weiterer Speicherversuch den Konflikt zeigen und die lokale Eingabe erhalten. Nach bewusstem Verwerfen und F5 muss in beiden Fenstern die zweite Fassung auf Revision 2 stehen. Auch die ursprüngliche Anfrage zum Anlegen darf jetzt keine Bestätigung mehr erhalten.

Zur Kontrolle die Liste erneut vom Server laden und die Dokumentbindung gesondert prüfen. Der [Speichervertrag](../../integration/t3/overrides/packages/contracts/src/single-server/applications.ts) liefert beim Anlegen und beim unveränderten Wiederholen dieselbe Bewerbung auf Revision 1. Er unterscheidet `conflict`, `analysis` und `templates`. Für zwei neue IDs jeweils eine veraltete Analyseversion und eine unbekannte Vorlagen-ID senden. Beide Versuche müssen ohne Datenänderung scheitern.

Der [Server](../../integration/t3/server/Applications.ts) vergleicht alle Bewerbungsfelder und die ursprüngliche Auswahl. Ein zusätzlicher Eintrag enthält nur die ID, die Analyseversion und die Vorlagenauswahl. Keine Auswahl mitzugeben übernimmt die Standards. Zwei ausdrücklich leere Werte wählen beide Vorlagen ab. Bei Altbeständen ohne diesen Nachweis gibt es keine nachträgliche Bestätigung. Der [Diensttest](../../integration/t3/server/CoverLetters.test.ts) zählt Aufträge mit einem lokalen Modellersatz. Der [Browsertest](../../integration/t3/overrides/apps/web/src/components/ChatView.browser.test.tsx) prüft auch den Fall, dass die Analyse schon aus der Seitenleiste verschwunden ist.

Eine [fehlende Chatbestätigung](#fehlende-chatbestätigung) betrifft einen anderen Übertragungsweg.

## Unterlagen erstellen und wiederfinden

[Alltagsprobe #39](https://github.com/timjonaswechler/paperkite/issues/39) · [Vorlagen](../internals/lebenslauf-vorlagen.md) · [Dokumente und Versandpaket](../user/dokumente.md)

Für die Alltagsprobe zwei ähnliche Stellen **bei derselben Firma** wählen, etwa „UX Design“ und „UI Design“. Die zweite Auswahl soll auch ohne unterschiedlichen Firmennamen gelingen. Eine einseitige Office-Vorlage wie [classic.docx](../../integration/t3/server/testing/cv/classic.docx) und einen einseitigen Brief aus einem TeX-Projekt mit eingebundenen Dateien verwenden. Felder manuell zuordnen. Das dreiseitige Zeugnis trägt die Seitenmarker „Alpha“, „Mitte“ und „Gamma“.

Für das ZIP-Beispiel ein Verzeichnis `brief` mit der folgenden `main.tex` anlegen. Unter `brief/parts/` enthält `text.tex` nur `Bei {{Firma}}` und `person.tex` nur `{{Name}}`. Alle drei Dateien mit ihrer Ordnerstruktur zusammen packen. In der Vorschau müssen der Firmenname und der erfundene Profilname erscheinen. Im DOCX den Namen der Beispielperson durch dasselbe Profilfeld ersetzen.

```tex
\documentclass{article}
\pagestyle{empty}
\begin{document}
Bewerbung Demo\par
\input{parts/text}
\par
\input{parts/person}
\end{document}
```

Für das Zeugnis im selben TeX-Grundgerüst den Inhalt zwischen `\begin{document}` und `\end{document}` durch `Zeugnis Alpha\newpage Zeugnis Mitte\newpage Zeugnis Gamma` ersetzen. Die so erzeugte PDF in die Anlagenbibliothek hochladen.

- [ ] A bekommt aus der Bibliothek die Seiten 3 und 1. In B ist die Datei in der Bibliothek sichtbar, die Auswahl bleibt leer.
- [ ] Die Gesamtdatei enthält vier Seiten in der Reihenfolge Brief, Lebenslauf, Gamma, Alpha. Zwei separate Portaldateien enthalten je zwei Seiten in derselben Reihenfolge. „Mitte“ fehlt. Ein unerreichbares Größenlimit erzeugt keinen weiteren fertigen Eintrag.
- [ ] Die erste Gesamtdatei herunterladen. Dateiname, SHA-256, Abgabetag und Weg für die simulierte Abgabe getrennt von Paperkite aufbewahren. Später Profil und Lebenslauf ändern und mit demselben Namen neu exportieren. Für den erneuten Abruf der älteren Datei muss die Prüfsumme mit der ersten übereinstimmen. Für eine neu erzeugte PDF gelten Inhalt und Reihenfolge als Vergleich.

Die [Linux-Umgebung](dokumente.md) rendert Office und TeX. Auf dem MacBook Dateiauswahl, Anzeige, Download und erneutes Öffnen im Browser prüfen. Den Vergleich auf Windows zusammen mit der [Desktop-Probe in #47](https://github.com/timjonaswechler/paperkite/issues/47) durchführen. Browser mit Linux-Dienst und lokale App getrennt ausweisen. Umlaute und Leerzeichen im Dateinamen mitprüfen. Je System die Version und das Ergebnis festhalten. Getrennte Geräteversuche brauchen keine Synchronisation. Ein Diensttest oder eine simulierte Bildschirmbreite ersetzt keinen Gerätetest.

### Abgabe und Nachreichung prüfen

Für diese technischen Gegenproben eine eigene Kopie verwenden. Keine Bewerbung versenden und keine Eingaben der späteren Testperson vorwegnehmen.

- [ ] Eine PDF herunterladen. Den Status per Kontextmenü, durch Ziehen auf „Beworben“ und über das Bearbeitungsformular wechseln. Jeder Weg bietet die Erfassung an. Der Download und der Statuswechsel allein erzeugen keinen Eintrag. Nach „Überspringen“ zwischen beiden Stellen wechseln. Die Eingabe muss geschlossen bleiben.
- [ ] Für A die frühere der beiden gleichnamigen Fassungen mit abweichendem Abgabetag und dem festgelegten Weg erfassen. Auch dann prüfen, wenn die Fassung erst nach dem Nachladen älterer Pakete sichtbar wird. Die PDF aus der Übersicht abrufen und mit der gesicherten Prüfsumme vergleichen.
- [ ] Genau eine der beiden Portaldateien nachreichen. Einen Fehler in der Nachreichung korrigieren. Die ursprüngliche Abgabe und die übrigen PDFs müssen unverändert bleiben. Den Bewerbungsstatus weiterstellen, Browser und Dienst vollständig neu starten und beide Einträge samt zugeordneten Dateien prüfen.
- [ ] Für B eine noch offene Dateizuordnung speichern. Danach zu einer Formularabgabe ohne Datei korrigieren. Beide Fälle müssen unterscheidbar sein. Ein direkter Verweis von B auf eine Datei von A muss scheitern.
- [ ] Die erste Abgabe in zwei Tabs beginnen. In beiden speichern. Es darf nur eine Erstabgabe entstehen. Danach dieselbe Abgabe in beiden Tabs bearbeiten. Eine veraltete Korrektur darf die gespeicherte Änderung nicht überschreiben.
- [ ] Im Testbrowser die erste Bestätigung nach erfolgreichem Speichern unterbrechen. Die unveränderte Anfrage muss genau den bereits gespeicherten Eintrag bestätigen. Nach einer zwischenzeitlichen Korrektur darf die alte Anfrage diese nicht überschreiben.

### Rückmeldung ohne Hilfe zuordnen

Für die vorbereitete Rückmeldung drei Wochen später die Aufgabe und die Lösung getrennt aufbewahren. Eine unveränderte Kopie ohne Abgabeangaben dient als Ausgangsfall. Auf einer zweiten Kopie die simulierte Abgabe hinterlegen. Je Person festhalten, welchen Stand sie zuerst erhält. Die Aufgabe weder mit Bedienhinweisen noch mit der erwarteten Fassung ergänzen. Das selbstständige Erfassen einer Abgabe beim Einstieg getrennt vom Wiederfinden auf einer vorbereiteten Kopie beobachten.

Jede der fünf Antworten (Stelle, Fassung, Datum, Abgabeweg, nächste Aktion) getrennt als „selbst gefunden“, „mit Hilfe“, „falsch“ oder „nicht auffindbar“ protokollieren. Beim Beobachten auch eine Abgabe über ein Portal ohne hochgeladene Datei zulassen. Einen simulierten Zeitversatz und eine echte spätere Wiederholung getrennt kennzeichnen.

## Vor echten Daten

[Zugriff und Ablage #37](https://github.com/timjonaswechler/paperkite/issues/37) · [Wiederherstellung #38](https://github.com/timjonaswechler/paperkite/issues/38)

Für die [Zugriffsprobe](zugang.md) zwei getrennte Browserprofile und eine markierte PDF verwenden. Die Testinstanz hat keine eigene Benutzeranmeldung und bleibt auf die lokale Schnittstelle beschränkt. Der Betreiber muss mit der Person Speicherort, Einsicht, Mitnahme, Löschung und Wechsel des Betreibers klären. Die [geltende Zugangsregel](../internals/architecture.md) darf nur nach gesonderter Freigabe geändert werden.

Für die [Wiederherstellungsprobe](wiederherstellung.md) den Versuch mit den beiden ähnlichen Stellen um Chatdateien, Browserentwürfe und eine Arbeitsdatei ergänzen. Eine verschobene Kopie mit verwalteten Chatordnern muss vor dem Serverstart anhalten. Den vollständigen Dateivergleich mit einem unabhängigen Inventar am gleichen absoluten Pfad prüfen. Den Rückweg nach einem Update und das Öffnen der mitgenommenen Unterlagen bei gestopptem Server getrennt prüfen.

## Ausgewählte automatisierte Prüfungen

Im eingerichteten Checkout nach dem Build ausführen. Die Gruppen prüfen Teilaspekte. Die negativen Versuche oben und die Nutzungsbeobachtung bleiben eigenständige Nachweise. Browserläufe nacheinander starten.

Die Browsergruppe benötigt Playwright-Chromium und dessen Systembibliotheken. Falls der Browser fehlt und die Bibliotheken bereits installiert sind, im Projektverzeichnis einmal diesen Befehl ausführen. Die [CI](../../.github/workflows/ci.yml) zeigt die Einrichtung für einen leeren Linux-Runner.

```bash
(cd .build/t3/apps/web && pnpm --config.verify-deps-before-run=error exec playwright install chromium)
```

```bash
(
  set -e
  cd .build/t3
  pnpm --config.verify-deps-before-run=error --filter @t3tools/web exec vp test run \
    --project unit src/state/threads.test.ts src/onboarding/firstRun.logic.test.ts \
    src/threadRoutes.test.ts src/hooks/useThreadActions.undo.test.ts
  pnpm --config.verify-deps-before-run=error --filter @t3tools/web exec vp test run \
    --project browser --maxWorkers=1 src/components/ChatView.browser.test.tsx \
    src/components/chat/QueuedRunsControl.browser.test.tsx \
    src/components/chat/useQueuedRunEdit.browser.test.tsx \
    src/components/onboarding/WelcomePage.import.browser.test.tsx \
    src/paperkite/{FirstStart,NoAuthAccess}.browser.test.tsx \
    src/paperkite/documents/{TemplateImport,NewApplicationTemplates,Attachments,ApplicationPackage}.browser.test.tsx --reporter=verbose
  pnpm --config.verify-deps-before-run=error --filter t3 exec vp test run \
    src/paperkite/integration/{Attachments,CoverLetters,Documents,Packages,PostingAnalyses,ProductStorage,Recovery,ScheduleAvailability,Setup,TexProject}.test.ts \
    src/paperkite/integration/{PublicAccess,PublicPolicy,HttpSurface}.test.ts \
    src/mcp/McpHttpServer.test.ts src/assets/{AssetAccess,AttachmentUpload}.test.ts
)
```

Für den Chat-Unterbau die [zusätzlichen Prüfungen zum T3-Update](upstream.md#ausgelagerte-funktionen-prüfen) verwenden. Die Fälle `restores applications without a chat`, `keeps an edited application` und `protects a local` nutzen den Browserverlauf in einem eigenen Frame mit simulierten Serverantworten. Für den Reload wird dort die App mit demselben Verlauf neu aufgebaut. Echte Seitenwechsel, zwei Tabs, gespeicherte Revisionen und Neustarts getrennt mit der isolierten Instanz prüfen.

## Ergebnis festhalten

Im Teil-Issue mit dem aktuellen Stand verknüpfen. Nur anonymisierte Ergebnisse veröffentlichen. Keine echten Unterlagen, persönlichen Pfade, Adressen der Testinstanz oder unbearbeiteten Protokolle anhängen.

| Frage                             | Eintrag                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| Was wurde geprüft?                | Nutzeraufgabe, Commit, T3-Pin, Testumgebung und Ausgangszustand                                  |
| Was würde die Annahme widerlegen? | Erwartung, Gegenprobe und messbares Kriterium vor dem Lauf                                       |
| Was geschah?                      | Befehl oder Schritte, Beobachtung, ausgelassene Fälle, Link zum Test oder zur Änderung           |
| Was folgt daraus?                 | Bestätigt, widerlegt oder offen. Zuständige Rolle und genau eine nächste Prüfung bei einer Lücke |

Bei falscher Zuordnung, Verlust bestätigter Daten oder ungewollter Offenlegung die betroffene Probe stoppen und mit isolierten Daten auf das kleinste Beispiel eingrenzen. Ohne neue Beobachtung oder geänderte Bedingung bringt eine weitere identische Runde keinen Erkenntnisgewinn.
