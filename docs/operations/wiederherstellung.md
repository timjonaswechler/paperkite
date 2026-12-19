# Wiederherstellung und Mitnahme prüfen

[Auftrag #38](https://github.com/timjonaswechler/paperkite/issues/38) · [Abnahme der Web-App](abnahme-web.md) · [Dokumentwerkzeuge](dokumente.md)

**Eine erfolgreiche Wiederherstellung** bedeutet, dass die Person ihre Bewerbungen auf einem leeren Testsystem weiterbearbeiten kann. Auch frühere Fassungen und die Dateien in vorhandenen Chats müssen sich öffnen lassen. **Für die persönliche Mitnahme** muss die Person ihre Unterlagen nach dem Abschalten des Servers lesen können.

Die folgende Probe verwendet erfundene Daten. Paperkite prüft beim Start die Arbeitsordner. Bei einer mit Inventar vorbereiteten Wiederherstellung vergleicht es zusätzlich den gesicherten Bestand. Das Kopieren und die persönlich lesbare Mitnahme bleiben manuell. Für echte Daten bleiben [Zugriff und Ablage #37](https://github.com/timjonaswechler/paperkite/issues/37) und eine gesonderte Freigabe offen.

## Vor dem ersten Kopieren

Die [isolierte Instanz](abnahme-web.md#eine-prüfung-beginnen) mit `--profile proof` und dem kostenlosen Replay-Anbieter verwenden. Nur unter dem neu angelegten Testverzeichnis arbeiten. Den verwendeten Paperkite-Commit, T3-Pin, Stand der Datenbank, Dokumentwerkzeuge, Uhrzeit und Datenpfad im lokalen Prüfprotokoll festhalten. Keine Bestandsverzeichnisse öffnen.

1. [Zwei ähnliche Stellen A und B](abnahme-web.md#unterlagen-erstellen-und-wiederfinden) anlegen. Nur A erhält Dokumente und Anlagen. Zwei Gesamtfassungen mit demselben Namen und unterschiedlichem Lebenslauf sowie die zwei Portaldateien herunterladen. Ihre SHA-256 vor der Sicherung ermitteln. Die [Abgabe und eine Nachreichung](abnahme-web.md#abgabe-und-nachreichung-prüfen) mit einer älteren Fassung und einer einzelnen Portaldatei erfassen. Für B eine Abgabe ohne Datei hinterlegen.
2. Im Profil eine Testsignatur und eine Hintergrundnotiz ergänzen. Eine zweite Version einer Vorlage freigeben, die erste für das gespeicherte Dokument beibehalten. Eine weitere Bearbeitung mit Prüffassung offen lassen. Anschließend eine private PDF nur zu A hinzufügen. Die bisherigen Pakete dürfen diese Seite nicht enthalten.
3. Im Chat von A eine markierte Nachricht mit Textdatei senden und die Replay-Antwort abwarten. Einen zweiten Satz mit einer anderen Textdatei ungesendet lassen. Eine Datei mit einem dritten Prüftext im zugehörigen Arbeitsordner ablegen. Einen gültigen Paketplan umbenennen, ohne ihn zu erzeugen. Nach dem Neuladen die Ausgangslage im Browser kontrollieren.
4. Eine Referenzliste je Bewerbung mit IDs, Revisionen, Status, Zuordnungen, Vorlagenversionen, Seitenfolge und Chatnachrichten erstellen. Bei jeder gespeicherten Datei Name, Länge und SHA-256 der ursprünglichen Bytes aufnehmen. Für ein Paket bilden Paket-ID und Ausgabeposition den Schlüssel. Dateinamen können sich wiederholen. Die Referenz getrennt von den Kopien aufbewahren.

## Was gehört wohin?

`H` steht für das explizite [Datenhome](../../apps/server/src/paperkite/main.ts) aus `--home`, `U` für [`H/single-server-v2/userdata`](../../integration/t3/server/ProductStorage.test.ts). Die Datenbank ist `U/statev2.sqlite`. Der Dienst benötigt die gesamte konsistente Datenbank einschließlich Ereignissen und Projektionen. Die folgende Auswahl dient der Kontrolle.

| Inhalt                                                                                                                                             | Beim Sichern und Prüfen berücksichtigen                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Bewerbung](../../integration/t3/server/Applications.ts)                                                                                           | Stelle, Status, Notizen und Revision in `paperkite_applications`. Auch gespeicherte Anlegebestätigungen, Analysen, Einstellungen und Erststartentscheidung gehören zur Datenbank.                                                                                                                                        |
| [Profil und Dokumente](../../packages/paperkite-core/src/DocumentStore.ts)                                                                         | `paperkite_profile.fields` enthält auch Signatur und Hintergrundnotizen. Gespeicherte Dokumentfelder, Revision und Vorlagenbindung in `paperkite_documents` je Bewerbung prüfen.                                                                                                                                         |
| Vorlagen und offene Importe                                                                                                                        | Originale in `paperkite_originals` und `paperkite_import_files`. Zuordnungen, Versionen, Standards, Entwürfe und Prüffassungen in den zugehörigen Vorlagen- und Importtabellen erhalten. Bei Base64-Feldern die dekodierten Bytes vergleichen.                                                                           |
| [Anlagen](../../packages/paperkite-core/src/AttachmentStore.ts)                                                                                    | Die Bytes stehen in `paperkite_attachments.data`. Ein leerer Bezug (`applicationId IS NULL`) kennzeichnet die Bibliothek. Auswahl, Position und Seiten je Bewerbung in `paperkite_attachment_choices` prüfen.                                                                                                            |
| [Fertige Pakete](../../packages/paperkite-core/src/PackageStore.ts)                                                                                | `paperkite_packages.manifest` enthält Zusammenstellung und Quelldatenstände. `paperkite_package_pdfs.data` enthält die erzeugten Dateien. Die gespeicherten Bytes lesen. Erneutes Rendern kann eine andere Datei ergeben.                                                                                                |
| [Abgabe und Nachreichungen](../../packages/paperkite-core/src/SubmissionStore.ts)                                                                  | Die Einträge in `paperkite_submissions` gehören zur jeweiligen Bewerbung. Tag, Weg, Reihenfolge und Dateizuordnung vergleichen. Die Paket-ID und die Ausgabeposition identifizieren die verwendete PDF auch bei gleichen Dateinamen.                                                                                     |
| [Chat und Bewerbungskontext](../../integration/t3/server/ChatContext.ts)                                                                           | Die Datenbank enthält Verlauf, Projektbezug und Kontextstand. Die Nachrichten in `orchestration_v2_projection_messages` enthalten Verweise. Hochgeladene Chatdateien unter `U/attachments/` mit Änderungszeiten erhalten. Jede erwartete Datei öffnen.                                                                   |
| [Arbeitsordner](../../integration/t3/server/Isolation.ts)                                                                                          | `H/workspaces/` enthält Bewerbungs- und Suchprojekte. Allgemeine Chats verwenden `H/single-server-v2/scratch/` mit eigenen Unterordnern. Benannte Projekte können unter `H/single-server-v2/projects/` liegen. Leere Ordner erhalten.                                                                                    |
| Server und Werkzeuge                                                                                                                               | Nur für die Probe geprüfte Replay-Einstellungen, Tastenkürzel und deren Versionsstand einbeziehen. Weitere tatsächlich benutzte Verzeichnisse wie eigene Themes, Workflow-Dateien oder referenzierte Browserartefakte ausdrücklich erfassen. Versionen, Schriften und benötigte TeX-Pakete reproduzierbar bereitstellen. |
| [Chatentwurf](../../integration/t3/overrides/apps/web/src/composerDraftStore.ts)                                                                   | `paperkite:single-server-v2:composer-drafts:v1` liegt im Browserprofil je Webadresse. Bilder können dort als Daten-URL liegen. Für die Textdatei der Probe steht dort nur ein Verweis auf einen noch nicht gesendeten Serverupload.                                                                                      |
| [Paketentwurf](../../apps/web/src/paperkite/documents/ApplicationPackage.tsx) und [Auswahl](../../apps/web/src/paperkite/ApplicationWorkspace.tsx) | `paperkite:single-server-v2:package:<Bewerbungs-ID>` und `paperkite:selected-application` liegen ebenfalls im Browser. Der aktuelle Bereich gehört zum Verlauf des Tabs. Noch offene Formulare vor dem Wechsel speichern.                                                                                                |

Der Prüflauf verwendet keine echten Konten. Zugangsdaten, Anbietersitzungen, Schlüssel, Browserprofile, Protokolle und Laufzeitsperren gehören nicht in die persönliche Mitnahme. Für einen echten Betriebswechsel muss getrennt geklärt sein, welche geschützten Abhängigkeiten benötigt werden und wie sie neu eingerichtet werden. Das Kopieren der Testdateien allein belegt das nicht.

## Einspielen mit Abbruch vor dem Start

**Der absolute Pfad von `H` muss gleich bleiben.** Einen anderen Zielpfad, einen Link zurück zur Quelle oder eine manuelle Änderung der Projektpfade unterstützt dieses Verfahren nicht. Ein Chat kann einen eigenen Arbeitsordner haben. Auch eine laufende Sitzung kann noch im alten Ordner arbeiten.

### An der gestoppten Quelle

1. Alle Schreiber beenden und die eigene Testinstanz vollständig stoppen. Bei SQLite-Begleitdateien wie `-wal`, `-shm` oder `-journal` anhalten. Die Dateien stehen lassen und die Ursache prüfen. Die Quelle bis zum Ende der Sicherung unverändert lassen.
2. Im vorbereiteten Checkout mit dem getesteten Programmstand ein Inventar erzeugen. `H` ist das absolute Testdatenhome unter `.local/`. `inventar` bezeichnet eine **neue** Datei in einem privaten Ordner außerhalb von `H`. Dieser Aufruf endet ohne Serverstart.

```bash
node .build/t3/apps/server/src/paperkite/main.ts \
  --root "$(pwd -P)" --home "${H:?}" --profile proof \
  --static-dir .build/t3/apps/web/dist \
  --write-recovery-inventory "${inventar:?}"
```

3. Das Inventar getrennt und vertrauenswürdig verwahren. Es enthält die Formatversion und SHA-256-Prüfsummen für den absoluten Pfad und den Bestand. Die [festgelegten Einträge](../../integration/t3/server/RecoveryFiles.ts) werden nach relativem Namen, Typ und Dateiinhalt verglichen. Auch fehlende und leere Ordner sowie die Änderungszeiten der Chat-Uploads zählen. Ein nachträglich aus der Zielkopie erzeugtes Inventar ist wertlos als unabhängige Referenz.
4. Folgende Einträge, soweit vorhanden, mit beibehaltenen Unterordnern und Änderungszeiten in eine **neue private Sicherung** kopieren. Für den Test nur die geprüfte Replay-Konfiguration verwenden. Das Inventar mit den unabhängigen Nachweisen aus der Anwendung ergänzen. Bereits vor der Sicherung fehlende Inhalte lassen sich durch den Dateivergleich allein nicht erkennen.

| Ort                  | Einträge                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `H`                  | `workspaces/`                                                                                                                    |
| `H/single-server-v2` | `scratch/`, `projects/`, `workflows/`                                                                                            |
| `U`                  | `statev2.sqlite`, `settings.json`, `keybindings.json`, `keybindings-migrations`, `attachments/`, `themes/`, `browser-artifacts/` |

### Am leeren Ziel

1. Eine getrennte Umgebung am **gleichen absoluten Pfad** verwenden. Bei einer lokalen Probe die gestoppte Quelle zuvor separat verwahren. Das Ziel muss neu sein. Die Referenz als Erstes hinterlegen. Die folgenden Befehle in Bash verwenden. `sicherung` enthält genau die oben genannten Einträge ab `H`. Sie liegt außerhalb des Ziels.

```bash
(
  set -euo pipefail
  umask 077
  : "${H:?}" "${inventar:?}" "${sicherung:?}"
  test -s "$inventar" && test -d "$sicherung" || exit 1
  mkdir -m 700 -- "$H"
  install -m 600 -- "$inventar" "$H/paperkite-restore.json"
  cp -a --no-clobber -- "$sicherung/." "$H/"
)
```

2. Nur nach erfolgreichem Kopieren fortfahren. Ohne `paperkite-restore.json` behandelt Paperkite das Datenhome als normalen Start. Dabei werden die verwalteten Pfade geprüft. Eine gleichnamige Datei mit anderem Inhalt kann der Server nur mit der unabhängigen Referenz erkennen. Die Markierung deshalb bei Fehlern immer stehen lassen. Die Projekt-CLI bleibt während der Prüfung gesperrt.
3. Der [Startschutz](../../integration/t3/server/Recovery.ts) prüft vor der Serverkonfiguration SQLite-Integrität, Fremdschlüssel, [Projekt-, Chat-, Sitzungs- und Prüfpunktpfade](../../integration/t3/server/RecoveryBindings.ts) sowie das Inventar. Externe oder zusätzliche unbekannte Pfade, Links, unerwartete Einträge und Abweichungen halten die Wiederherstellung an. Für regulär genutzte externe Projektordner ist ein eigener Sicherungsweg zu klären. Bei Fehlern den Grund dokumentieren und aus der unabhängigen Sicherung in ein neues leeres Ziel zurückkehren.
4. Nach erfolgreicher Prüfung heißt die Markierung `paperkite-restore.verified.json`. Sie belegt den bestandenen Vergleich vor dem Start. Danach sind neue Änderungen und normale Neustarts möglich. Die Quellkopie bis zur fachlichen Abnahme behalten.

### Fachliche Kontrolle

Die folgenden Abfragen nur lesend auf der geschlossenen Testkopie ausführen. Die Integritätsprüfung muss `ok` liefern, die Fremdschlüsselprüfung keine Zeile. Die höchste Migration sowie alle Zuordnungen mit der Referenz vergleichen. Das lokale Prüfprotokoll kann persönliche Pfade enthalten.

```sql
PRAGMA integrity_check;
PRAGMA foreign_key_check;
SELECT max(migration_id) FROM effect_sql_migrations;
SELECT project_id, workspace_root FROM projection_projects ORDER BY project_id;
SELECT applicationId, kind, templateId, revision
FROM paperkite_documents ORDER BY applicationId, kind;
SELECT applicationId, fileId, position, pages
FROM paperkite_attachment_choices ORDER BY applicationId, position;
SELECT p.applicationId, p.id, f.position, length(f.data)
FROM paperkite_packages p LEFT JOIN paperkite_package_pdfs f ON f.packageId = p.id
ORDER BY p.applicationId, p.id, f.position;
```

## Akzeptanz und Gegenproben

- [ ] Erst jetzt die Testkopie starten. A und B getrennt öffnen. Ein frischer Browser muss den gespeicherten Chat, die Antwort, den Kontextstand und die gesendete Datei wiederfinden. Den Inhalt der Arbeitsdatei im Dateipanel öffnen. Die private Anlage und alte Pakete dürfen für B auch bei direkter Abfrage mit ihrer ID keine Daten zurückgeben.
- [ ] In der Übersicht von A die PDFs der Abgabe und der Nachreichung abrufen und jeweils mit der vorher erstellten Referenz vergleichen. Bei B muss die Abgabe ohne Datei erhalten bleiben.
- [ ] Dokumente, offene Importe, Signatur, Notizen und Vorlagenbindungen vergleichen. Alle früheren PDF-Dateien herunterladen, jede Seite öffnen und die Prüfsummen mit den zuvor unabhängigen Downloads vergleichen. Eine neue Fassung mit der privaten Anlage erzeugen. Alle bisherigen Dateien erneut vergleichen.
- [ ] Die bisherige Webadresse im selben Browserprofil mit einem leeren Profil vergleichen. Die ungesendete Eingabe und der Paketplan sind nur im bisherigen Profil zu erwarten. Ausschließlich in der isolierten Probe die drei erfassten Werte in einen leeren Testkontext übertragen. Danach die Datei des Entwurfs öffnen und den Paketnamen prüfen.
- [ ] Auf einer bereits erfolgreich geprüften und wieder gestoppten Testkopie die Änderungszeiten der Chatdateien um 25 Stunden zurücksetzen. Beim Start greift die [Bereinigung](../../vendor/t3/apps/server/src/attachmentStore.ts). Die gesendete Datei muss lesbar bleiben, der ungesendete Text erhalten sein und sein Anhang „erneut anhängen“ anzeigen.
- [ ] Je eine separate Kopie mit fehlender Chatdatei, fehlender Datenbank, gleich langer veränderter Arbeitsdatei, zusätzlicher WAL-Datei und einem symbolischen Link prüfen. Ein bereits belegtes Ziel gesondert ablehnen. Bei jedem Fehler vor dem Start abbrechen und den Grund festhalten. Die Markierung bleibt erhalten. Bei einem regulären Folgestart nach erfolgreicher Prüfung müssen neue Arbeitsdateien und neue Nachrichten bestehen bleiben.

### Update und Rückkehr

Für beide Versionen die passenden Builds bereithalten. Den älteren Stand sichern. Nur eine frische Kopie mit dem neueren Dienst öffnen. Migrationen, Dokumente, Chat, Dateien und frühere PDF prüfen. Eine zusätzliche Bewerbung speichern und ein weiteres Paket erzeugen. Den Dienst stoppen, den neueren Stand getrennt verwahren und in einem leeren Ziel die ursprüngliche Sicherung mit dem dazugehörigen älteren Build starten.

Die neue Bewerbung und das zusätzliche Paket müssen ausschließlich im neueren Stand existieren. Beim Rückweg gehen alle seit der Sicherung gespeicherten Änderungen für die aktive Instanz verloren. Vor einem echten Wechsel deshalb Schreibpause, Zeitpunkt, Verantwortliche und den Umgang mit zwischenzeitlichen Änderungen vereinbaren. Keine ältere Version gegen die bereits aktualisierte Datenbank starten.

## Persönliche Mitnahme und Betreiberwechsel

1. **Umfang festlegen.** Mit der Person klären, welche Unterlagen, privaten Notizen, Chattexte und Arbeitsdateien sie erhalten möchte. Originale, Anlagen und erstellte PDFs direkt übernehmen. Zuordnung, Layoutstände und Seitenreihenfolge lesbar beschreiben. Erstellungsdatum und „Beworben“ belegen allein keine tatsächliche Abgabe.
2. **Ohne Dienst lesen.** Dateien je Bewerbung und Paketstand in getrennten Ordnern ablegen. Texte als UTF-8, Zuordnungen zusätzlich als JSON, die Signatur als PNG, mehrteilige Vorlagen samt Nebendateien und Lizenzhinweisen mitgeben. Abgegebene und nur vorbereitete Fassungen unterscheiden, soweit bekannt. Prüfsummen beilegen. Nach dem Abschalten an einem zweiten Ort entpacken und alle Bestandteile öffnen. Die persönliche Kopie ist kein Importformat.
3. **Betrieb übergeben.** Gesondert festhalten, wer auf welcher Seite Zugang hat und ab wann die alte Instanz keine Änderungen mehr erlaubt. Den neuen Betreiber die Wiederherstellung in getrennter Umgebung nachweisen lassen. Erst nach Prüfung durch die Person über Freigabe und Abschalten entscheiden. Für den Wechsel der Webadresse lokale Entwürfe zuvor separat sichern oder fertigstellen. Bestehende Downloads auf den Geräten der Person verbleiben dort.

## Was eine Löschung erfasst

| Bereich           | Beobachtung und offene Entscheidung                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bewerbung und PDF | Das Entfernen einer privaten Anlage entfernt sie aus der aktuellen Auswahl und der aktiven Anlagentabelle. Schon erzeugte PDFs, frühere Sicherungen und Downloads behalten den Inhalt. Eine noch verwendete Bibliotheksdatei lässt sich nicht löschen.                                                                                                                                                                    |
| Chat              | Bei der Bereinigung verfallen ungesendete Serveruploads nach mehr als 24 Stunden, unvollständige Uploads nach mehr als einer Stunde. Maßgeblich ist die Änderungszeit. Die Prüfung läuft beim Start und bei [neuen Uploads](../../integration/t3/overrides/apps/server/src/assets/AttachmentUpload.ts) mit zeitlicher Begrenzung. Daraus folgt keine Löschfrist für gesendete Dateien, Chatverläufe oder Browserentwürfe. |
| Weitere Kopien    | Browserdaten, lokale Downloads, Arbeitsordner, Protokolle, Browserartefakte und Daten bei externen Anbietern getrennt erfassen. Die [Aufräumfunktion](../../integration/t3/overrides/apps/server/src/storageCleanup.ts) für rotierte Protokolle und Browserartefakte hat eigene, standardmäßig nicht gesetzte Fristen.                                                                                                    |
| Sicherungen       | Vor echten Daten festlegen, wer wie oft sichert, wie alt der letzte verwendbare Stand sein darf, wann jede Kopie ausläuft und wer die Löschung bestätigt. Beim Zurückspielen einer älteren Kopie müssen zwischenzeitliche Löschungen vor der Freigabe erneut berücksichtigt werden.                                                                                                                                       |

Eine vollständige Löschung über alle Speicherorte, ein echter Betreiberwechsel und der Betrieb mit echten Zugangsdaten sind durch diese Probe nicht nachgewiesen. Zum [Ergebnis in #38](https://github.com/timjonaswechler/paperkite/issues/38) gehören Commit, Soll und Ist, Abweichungen und nächste Entscheidung. Nur anonymisierte Angaben veröffentlichen.
