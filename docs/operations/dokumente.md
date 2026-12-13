# Isolierte PDF-Erzeugung

Paperkite verwendet auf Linux `/usr/bin/prlimit` und `/usr/bin/bwrap`. Der Dienstbenutzer muss ohne erhöhte Rechte eigene Benutzer-, Prozess- und Netzwerk-Namespaces erzeugen und weitere Benutzer-Namespaces darin sperren können. Der Renderer bricht bei fehlender Isolation ab. Es gibt keinen Rückfall auf direkt gestartete Office- oder TeX-Programme.

## Dateisystem für den Renderer

Unter `<Paperkite-Root>/.local/t3/document-renderer` muss ein eigenständiges, vertrauenswürdiges Linux-Root-Dateisystem für die Hostarchitektur liegen. Der Pfad darf auf ein separat gepflegtes Verzeichnis mit diesem Inhalt zeigen. Bei einer Dev-Vorschau ist der Root das an den Server übergebene Laufzeitverzeichnis. Niemals das Host-Dateisystem, Benutzerverzeichnisse oder ein Datenverzeichnis als Renderer verwenden.

Für die Einrichtung ein minimales Distributionsabbild ohne Zugangsdaten, Anwendungsdaten oder Netzwerkdienste verwenden. Im Abbild werden folgende Komponenten benötigt.

- `/bin/sh`, `cat`, `sed`, `grep`, `head` und die Laufzeitbibliotheken der Programme
- LibreOffice Writer einschließlich Registry und `/usr/lib/libreoffice/program/soffice`
- pdfLaTeX mit vorbereiteten Formatdateien, Schriftzuordnungen und Sprachpaketen. Für Unterschriften in LaTeX-Dateien werden auch `graphicx` und `unzip` benötigt.
- Für LaTeX-Projekte im ZIP zusätzlich `unzip`, XeLaTeX mit vorbereitetem Format und `xdvipdfmx`. Für das unterstützte CV-Layout werden Source Sans 3 und Latin Modern benötigt.
- Poppler mit `pdftocairo`, Fontconfig mit `fc-list` und passenden Schriften

Auf Beast wurden dafür Ubuntu-Pakete in einem eigenen Verzeichnis entpackt, darunter `libreoffice-writer`, `poppler-utils`, `texlive-latex-extra`, `texlive-lang-german`, `texlive-fonts-recommended` und Liberation-Schriften. Die Dateidatenbank, Schriftzuordnungen, Formate und Fontconfig-Caches wurden innerhalb des isolierten Abbilds vorbereitet. Das Abbild gehört nicht zum Git-Checkout oder zum Release-Build. Paket- und Sicherheitsaktualisierungen des Hosts aktualisieren diese Kopie nicht. Beim Austausch mit synthetischen Beispielen für DOCX, ODT und LaTeX Import, Vorschau und Texterhalt im PDF prüfen.

## Betrieb

Das Abbild wird für jeden Aufruf schreibgeschützt eingehängt. Ein befristetes Arbeitsverzeichnis im Speicher nimmt Eingabe, Hilfsdateien und Ausgabe auf. Das Dokument wird über Standardeingabe übertragen. Der Prozess erhält keine Benutzerumgebung, Provider-Home-Verzeichnisse oder Netzwerkverbindung. Shell-Escape ist in beiden pdfLaTeX-Durchläufen deaktiviert. Poppler erzeugt aus den gerenderten Seiten ein neues PDF. Der Browser zeigt es über die integrierte PDF-Ansicht an.

Der Browser schneidet die Unterschrift zu und überträgt ein PNG mit maximal 720 × 240 Pixeln und 256 KiB. Der Server prüft das Bild vor der Übernahme. Gespeicherte Profil-, Entwurfs-, Bewerbungs- und Vorlagenstände können eigene Kopien enthalten. Diese bei Sicherung und Zugriff wie die Originaldokumente behandeln. Für einzelne TEX-Dateien mit Unterschriftsfeld übergibt Paperkite dem isolierten Renderer eine temporäre Projektkopie mit der Grafik.

LibreOffice Writer verarbeitet DOCX und ODT direkt. Beide Formate benötigen eine funktionierende Writer-Installation im Renderer. Eine Konvertierung zwischen den Formaten entfällt.

## Lebensläufe als Regressionstest

Nach `pnpm setup` startet `pnpm test:cv` im Projektroot die schnellen Tests mit den [versionierten Beispielen](../../integration/t3/server/testing/cv/README.md). Sie laufen auch in der Server-Suite der CI. Paperkite liest die Dokumente ein, ersetzt eine ausgewählte Textstelle und liest das Ergebnis erneut. Alle anderen Textstellen müssen erhalten bleiben. Die Tests verwenden keine Datenbank, keine bestehenden Profile und keinen Modellzugang.

Für den PDF-Durchlauf auf Linux benötigt das oben beschriebene Abbild zusätzlich `pdftotext`. Die vier externen deutschen Muster einmalig vom Projektroot aus herunterladen. Bei abweichenden Prüfsummen zuerst die geänderte Vorlage und ihre Herkunft prüfen. Bereits vorhandene lokale Kopien lassen sich ohne erneuten Download verwenden.

```sh
(
  set -eu
  samples="$PWD/integration/t3/server/testing/cv"
  mkdir -p .local/t3/cv-corpus/german
  cd .local/t3/cv-corpus/german
  curl --fail --location --proto '=https' --max-filesize 5242880 --config "$samples/german.curl"
  sha256sum --check "$samples/german.sha256"
)
```

`pnpm test:cv:pdf` prüft die lokalen Dateien anhand ihrer SHA-256-Werte und rendert die Vorschau und die befüllte Fassung im isolierten Abbild. Der Test vergleicht Seitenzahl und PDF-Text mit vereinheitlichten Leerzeichen. Schriftbild, Positionen und Umbrüche innerhalb einer Seite brauchen weiterhin eine Sichtprüfung.

Ein erfolgreicher Testlauf umfasst auch die bekannten Importgrenzen. Die Ausgabe benennt fehlende TeX-Dateien und Schriften, das abgewiesene ältere Writer-Archiv und eine leere Folgeseite bei der zweispaltigen Word-Vorlage. Bei Verbesserungen die Originale beibehalten, den Befund erneut prüfen und die Erwartungen in [CvSamples.test.ts](../../integration/t3/server/CvSamples.test.ts) aktualisieren. Die Kontrollkopien sind separat ausgewiesen.

## LaTeX-Projekte

Für die Dev-Vorschau auf Beast wurden `unzip`, `texlive-xetex` und `fonts-adobe-sourcesans3` in einer separaten Kopie des Abbilds ergänzt. Die XeTeX-Formateinträge müssen in der aktiven `fmtutil.cnf` enthalten sein. Vor dem schreibgeschützten Betrieb im isolierten Abbild `mktexlsr`, `fc-cache -f` und `fmtutil-sys --byfmt xelatex` ausführen und einen Probelauf mit beiden TeX-Engines prüfen.

Der Server prüft ZIP-Einträge im Speicher. Die Grenzen liegen bei 512 Einträgen, insgesamt 24 MiB entpackt, 8 MiB je Datei und 1 MiB Quelltext. Absolute Pfade, übergeordnete Verzeichnisse, doppelte Namen, symbolische Links und verschlüsselte Dateien werden abgewiesen. Nur das neu zusammengesetzte Archiv mit Layoutdateien und unterstützten Bildern wird im temporären Dateisystem des Renderers entpackt. Die hochgeladene ZIP wird dort nie direkt geöffnet.

Projekte mit `fontspec`, `unicode-math` oder `xeCJK` und das CV-Layout mit deklarativen Datentabellen verwenden XeLaTeX und anschließend `xdvipdfmx`. Die übrigen Projekte verwenden pdfLaTeX. Beide Durchläufe sperren Shell-Escape und die Formatwahl durch die erste Eingabezeile. Der CV-Adapter akzeptiert Zeichenketten und verschachtelte Tabellen. Die Skripte des Projekts werden weder ausgeführt noch in das Renderarchiv kopiert. Für die Funktionsprüfung keine persönlichen Vorlagen in Testdaten oder Protokolle übernehmen.

Die optionale Feldanalyse und Textanpassung erfordern das native Profil und die konfigurierte Codex-CLI. Sie laufen getrennt von der PDF-Erzeugung. Für Funktionstests im Proof-Profil die manuelle Zuordnung verwenden.

## Importentwürfe und Freigabe

Die Schemaerweiterung 114 legt neue Tabellen an. Bereits gespeicherte Vorlagen und Bewerbungsfassungen bleiben unverändert. `paperkite_imports` hält Zuordnung, Profilentwurf, Revision und bei erfolgreicher Prüfung die PDF. `paperkite_import_files` hält den Upload getrennt von laufenden Eingaben. Entwürfe haben keine automatische Ablaufzeit und sind für alle mit Serverzugang sichtbar. Beim Löschen eines Entwurfs wird der Upload mit entfernt.

Eine Änderung macht die bisherige Prüfung ungültig. Beim ersten Import prüft der Server die Entwurfs- und Profilrevision und übernimmt Original, Vorlage und Profil in einer Transaktion. `paperkite_template_checks` sichert unter der Vorlagen-ID die gewählte Hauptdatei, die geprüfte Revision, die eingesetzten Feldwerte ohne Hintergrundnotizen und die PDF. Bei der Speicherplanung und Sicherung die Originale und Prüf-PDFs jeder Version berücksichtigen.

Die Schemaerweiterung 115 ergänzt die Bezugsversion eines Entwurfs und die Zuordnung freigegebener Versionen. Bestehende Vorlagen gelten ohne Umschreiben als Version 1. Jede weitere Freigabe erhält eine eigene ID und eine fortlaufende Nummer innerhalb der Vorlagenreihe. Auch bei einer Überarbeitung einer älteren Version dient die ausdrücklich gewählte Fassung als Vergleichsgrundlage. Freigaben ändern weder Profil noch Bewerbungsdaten.

Der Webclient vergleicht die Prüf-PDFs seitenweise bei 144 dpi. Eine einzige Pixelabweichung markiert den betroffenen Bereich von 16 × 16 Pixeln. Auch Kantenglättung kann Markierungen erzeugen. Das ist eine Sichtprüfung mit Hervorhebungen, keine inhaltliche Bewertung. Der Vergleich unterstützt bis zu 100 Seiten pro PDF, maximal 8 Megapixel und 8192 Pixel Kantenlänge pro Seite sowie insgesamt 64 MiB PNG-Daten. Bei einem Abbruch bleibt die Freigabe in der Oberfläche gesperrt.

Die Abhängigkeitsprüfung erfasst direkt angegebene Quellen und Bilder. Bei TeX-Fehlern kann der Renderer zusätzlich den Namen eines fehlenden Pakets oder einer Schrift melden. Er gibt keine vollständigen Protokolle an den Browser weiter. Für Office-Dateien vergleicht Paperkite bis zu 64 direkt angegebene Schriftfamilien aus Word-Textläufen und ODT-Inhaltsformatierungen mit dem isolierten Fontconfig-Katalog. Vererbte Formatvorlagen, Designschriften und die Verfügbarkeit einzelner Zeichen sind damit nicht vollständig erfasst.

## Anlagen

Schemaerweiterung 116 legt Tabellen für die Originaldateien, die Revision jeder Anlagenliste und die geordneten Zuordnungen mit Seitenauswahl an. Schemaerweiterung 118 ergänzt Kategorie und Bearbeitungsrevision. Bestehende Dateien erhalten die Standardkategorie „Sonstiges“. Der Server zählt die aktuellen Zuordnungen je Datei über den vorhandenen Index. Dateien liegen als BLOBs in der Produktdatenbank. Listen enthalten nur Metadaten. Die Datenbank wächst mit den hochgeladenen Dateien. Das beim Serverzugriff geltende gemeinsame Zugriffsmodell gilt auch für Anlagen. Die Zuordnung zu einer Bewerbung ist keine zusätzliche Berechtigungsgrenze. Anlagen werden nicht in den Profilkontext für Modelle aufgenommen.

Der Endpunkt `/api/paperkite/attachments` nimmt pro Anfrage eine Datei von bis zu 10 MiB als Base64 in einem JSON-Body von höchstens 14 MiB an. Zur Prüfung benötigt das isolierte Abbild zusätzlich `awk`, `pdfinfo`, `pdfimages` und `pdfunite`. Paperkite prüft PDF-Seiten mit Poppler. PNG und JPEG werden in ein festes Testdokument mit `graphicx` eingebettet und im selben isolierten Prozess geprüft. Für eine Seitenauswahl rendert `pdftocairo` die gewünschten Abschnitte neu. Bei mehreren Abschnitten verbindet `pdfunite` die Ergebnisse in der angegebenen Reihenfolge. Für das Ergebnis gelten 16 MiB und für den isolierten Vorgang 25 Sekunden. Der Download des Originals gibt die unveränderten hochgeladenen Bytes zurück.

## Versandpakete

Der Endpunkt `/api/paperkite/packages` arbeitet mit den gespeicherten Dokumentfassungen und den explizit gewählten Anlagen einer Bewerbung. Schemaerweiterung 117 speichert abgeschlossene Pakete mit Quellenstand und Dateiaufteilung in `paperkite_packages` und die fertigen PDF-Bytes in `paperkite_package_pdfs`. Der Server prüft die Quellen vor der Verarbeitung und erneut beim Speichern in einer Transaktion. Wiederholungen mit derselben Auftrags-ID und demselben Plan liefern das gespeicherte Ergebnis. Listen liefern fünf Pakete pro Seite ohne PDF-Daten. Der Browser fordert für die Vorschau oder den einzelnen Download genau eine PDF an. Das ZIP wird beim Herunterladen aus den gespeicherten PDFs erzeugt.

Für das Zusammenstellen ein eigenes, schreibgeschützt eingehängtes Abbild unter `<Paperkite-Root>/.local/t3/package-renderer` bereitstellen. Auf Beast wurde eine separate Kopie des Dokumentenabbilds um die Ubuntu-Pakete `qpdf`, `ghostscript`, `libgs10`, `libgs10-common`, `libgs-common`, `fonts-urw-base35` und ihre Laufzeitabhängigkeiten ergänzt. Außerdem werden GNU `dd` mit `iflag=fullblock`, pdfLaTeX mit `graphicx` und `geometry` sowie Poppler benötigt. Sicherheitsupdates für dieses Abbild separat pflegen. Die isolierte Verarbeitung erhält ausschließlich die gewählten Dateien auf der Standardeingabe. Bildanlagen werden auf A4 eingepasst. qpdf ordnet die Seiten in einem leeren Dokument an. Poppler zeichnet die Seiten neu. Ghostscript optimiert bei Bedarf Bilder in der ursprünglichen Zusammenstellung mit Zielauflösungen von 200, 150, 120, 96 und 72 dpi. Pro Versuch wird nur ein kleineres Ergebnis mit gleicher Seitenzahl übernommen. Eine Größenangabe ist keine Garantie für Lesbarkeit.

Grenzen je Auftrag sind 52 Ausgabe-PDFs, 150 Dokumentverweise, 96 MiB eindeutige Eingaben und 128 MiB zusammengefügte Zwischenergebnisse, davon höchstens 96 MiB je Zwischen-PDF. Jede Ausgabe umfasst höchstens 500 Seiten und 24 MiB. Insgesamt sind 64 MiB fertige PDF-Dateien möglich. Der Server verarbeitet jeweils einen Auftrag mit bis zu 180 Sekunden Laufzeit. Pro isoliertem Aufruf gelten 45 Sekunden CPU-Zeit, 55 Sekunden Laufzeit, ein temporäres Dateisystem mit 512 MiB und 128 MiB pro temporärer Datei. Fehlende Werkzeuge, unerreichbare Limits und Konflikte führen zu keiner Speicherung. Erfolgreiche Fassungen bleiben unabhängig von den Quelldateien in der Datenbank. Das bei Speicherplanung und Sicherungen berücksichtigen.
