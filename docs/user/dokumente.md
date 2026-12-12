# Vom eigenen Dokument zur Bewerbung

Du kannst bei der Einrichtung einen Lebenslauf und ein Anschreiben importieren. Das ist freiwillig. Später findest du den Import in jeder Bewerbung unter **Lebenslauf** und **Anschreiben**. Ohne Bewerbung stehen beide Importe auf der Startseite zur Verfügung.

## Vorlage und Profil anlegen

1. Wähle eine Word-Datei (`.docx`), eine LibreOffice-Writer-Datei (`.odt`) oder ein LaTeX-Projekt (`.zip`) bis 5 MiB. Auch eine eigenständige LaTeX-Datei (`.tex`, UTF-8) bis 300 kB ist möglich. Prüfe die Vorschau und gib der Vorlage einen Namen.
2. **Felder mit Codex erkennen** schickt den ausgelesenen Text zur Analyse an Codex. Dabei können Kosten entstehen. Wenn du das vermeiden möchtest, nutze **Alle Textstellen anzeigen** und das Plus neben einer Textstelle. Paperkite erkennt auch einfache Platzhalter wie `{{Firma}}` lokal.
3. Bestimme für jedes Feld, welchen Text Paperkite ersetzen soll. Bei „Bewerbung bei Nordlicht GmbH“ kannst du beispielsweise nur „Nordlicht GmbH“ auswählen und dem Feld **Unternehmen** zuordnen. Der Wortlaut muss in dieser Textstelle genau einmal vorkommen. Für unabhängige Freitexte vergib unterschiedliche Feldnamen.
4. Ordne jeder beruflichen Station die Quelle **Berufserfahrung** zu. So entsteht eine Liste. **Ausbildung** und **Kenntnisse** funktionieren genauso. Bei mehrteiligen Tabellen oder komplexen LaTeX-Befehlen prüfe die Zuordnung besonders sorgfältig.
5. Prüfe das Profil. Schon vorhandene Angaben haben Vorrang. Ergänze fehlende Werte und ersetze noch leere Platzhalter durch deine Daten. **Vorlage und Profil speichern** übernimmt beides zusammen.

Das Profil gilt für den gesamten Paperkite-Server. Wer Zugang hat, kann auf die gespeicherten Angaben und Dokumente zugreifen. Auch das Original bleibt auf dem Server. Importiere nur Dateien, die du dort ablegen möchtest.

## Profil bearbeiten

Unter **Einstellungen → Mein Profil** kannst du deine persönlichen Daten, Berufserfahrung, Ausbildung und Kenntnisse auch ohne geöffnete Bewerbung bearbeiten. Hier siehst du die Angaben, die du beim Import ins Profil übernommen hast. Du kannst dein Profil auch von Hand anlegen.

Wähle **Profil speichern**, bevor du die Seite verlässt. In den Reitern **Lebenslauf** und **Anschreiben** öffnet **Mein Profil** dieselben Angaben. Neue Dokumente verwenden den gespeicherten Stand. Vorhandene Bewerbungsfassungen bleiben unverändert.

## Vorlagen aus LibreOffice Writer

Lade die ODT-Datei direkt hoch. Paperkite befüllt eine Kopie im selben Format und erstellt die PDF auf dem Server. Auf deinem Gerät brauchst du dafür kein LibreOffice. Wenn dein Name etwa im Briefkopf und in der Grußzeile vorkommt, ordne beide Stellen demselben Profilfeld zu.

Verwende ein unverschlüsseltes Textdokument. Bilder kannst du zum Beispiel als PNG oder JPEG einbetten. Makros, eingebettete Objekte wie Tabellenkalkulationen, verknüpfte Bilder und signierte Dokumente werden beim Import abgewiesen. Speichere bei Bedarf eine separate Kopie ohne diese Bestandteile.

## LaTeX-Projekte als ZIP importieren

Packe die Hauptdatei, die benötigten Quelldateien und die Bilder zusammen in eine ZIP-Datei. Behalte die Ordnerstruktur und die relativen Pfade bei. Lege die Hauptdatei direkt ins Archiv oder in einen gemeinsamen Projektordner. Wenn mehrere Hauptdokumente darin liegen, nenne das gewünschte Dokument `main.tex`. Verwende UTF-8 und halte jede Textdatei unter 300 kB.

**Das komplette Originalarchiv bleibt beim Speichern auf dem Server.** Entferne vorher private Dateien, alte Fassungen und nicht benötigte Profile. Paperkite erkennt Text aus der Hauptdatei und aus direkt angegebenen `\input{…}`- und `\include{…}`-Dateien. Dateien mit eigenen Build-Skripten, dynamischen Dateinamen oder zusätzlichen Programmen können in der Vorschau abweichen oder scheitern.

Für Lebensläufe im LaTeX-Format mit den Profiltabellen `profile/personal.lua`, `profile/education.lua` und `profiles/general.lua` unterstützt Paperkite das allgemeine Profil mit der zugehörigen Kopfzeile und den Abschnittsbefehlen. Es liest die Tabellen lokal als Daten. Lua- und Shell-Skripte werden nicht ausgeführt. Andere Profilvarianten sind nicht auswählbar.

Prüfe bei diesem Format **Vorname** und **Nachname** getrennt. Bei beruflichen Stationen stehen Zeitraum, Position und Arbeitgeber jeweils auf einer eigenen Zeile. Jede weitere Zeile ist ein Stichpunkt. Bei der Ausbildung ist die Reihenfolge Zeitraum, Abschluss, Zusatz, Note und Einrichtung. Behalte Leerzeilen für fehlende Angaben bei. Unter **Kenntnisse** steht die Gruppe vor dem Doppelpunkt. Geburtstag, Geburtsort und Engagement sind eigene Freitextfelder der Bewerbung.

## Eine Fassung für eine Stelle erstellen

Wähle die Vorlage im passenden Reiter. Paperkite setzt die Profildaten und die zugeordneten Angaben zu Unternehmen, Position und Kontakt ein. Du kannst Texte ändern und einzelne Stationen mit dem Augensymbol ausblenden. Bei einem Vorlagenwechsel werden Angaben mit derselben Datenquelle oder demselben Freitextnamen übernommen.

**Mit Codex anpassen** übermittelt die Stellenanzeige, Firma, Position und die sichtbaren Inhalte von Kurzprofil, Berufserfahrung, Kenntnissen und Freitexten an Codex. Prüfe den Vorschlag vor dem Speichern. Der normale Bewerbungs-Chat erhält durch den Import keinen automatischen Dokumentanhang.

Wähle vor dem Wechsel der Bewerbung oder des Reiters **Änderungen speichern**. Die gespeicherte Fassung bleibt auch nach Änderungen unter **Mein Profil** eigenständig. Mit **Aus Profil und Bewerbung neu befüllen** ersetzt du den Entwurf durch aktuelle Angaben und die Ausgangstexte der Vorlage.

## PDF erstellen

Die Vorschau aktualisiert sich nach Eingabepausen. **PDF erstellen** verwendet die gespeicherte Fassung. Über **PDF herunterladen** erhältst du die Datei. Änderungen an Feldern und PDF-Erzeugung funktionieren ohne KI.

Die Gestaltung kommt aus der Originaldatei. Prüfe insbesondere Seitenumbrüche, Schriften und Listen. Bei Lebensläufen mit Profiltabellen erhalten zusätzliche Stationen eigene Layoutblöcke. Bei anderen Vorlagen werden weitere Listeneinträge am letzten zugeordneten Platz mit Zeilenumbrüchen ergänzt. Freie Layoutbearbeitung, der Austausch von Bildern, alte DOC-Dateien und Office-Makros werden nicht unterstützt. Fehlende Schriftarten oder Pakete können die Darstellung verändern oder die PDF-Erzeugung verhindern.
