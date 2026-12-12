# Isolierte PDF-Erzeugung

Paperkite verwendet auf Linux `/usr/bin/prlimit` und `/usr/bin/bwrap`. Der Dienstbenutzer muss ohne erhöhte Rechte eigene Benutzer-, Prozess- und Netzwerk-Namespaces erzeugen und weitere Benutzer-Namespaces darin sperren können. Der Renderer bricht bei fehlender Isolation ab. Es gibt keinen Rückfall auf direkt gestartete Office- oder TeX-Programme.

## Dateisystem für den Renderer

Unter `<Paperkite-Root>/.local/t3/document-renderer` muss ein eigenständiges, vertrauenswürdiges Linux-Root-Dateisystem für die Hostarchitektur liegen. Der Pfad darf auf ein separat gepflegtes Verzeichnis mit diesem Inhalt zeigen. Bei einer Dev-Vorschau ist der Root das an den Server übergebene Laufzeitverzeichnis. Niemals das Host-Dateisystem, Benutzerverzeichnisse oder ein Datenverzeichnis als Renderer verwenden.

Für die Einrichtung ein minimales Distributionsabbild ohne Zugangsdaten, Anwendungsdaten oder Netzwerkdienste verwenden. Im Abbild werden folgende Komponenten benötigt.

- `/bin/sh`, `cat`, `sed`, `grep` und die Laufzeitbibliotheken der Programme
- LibreOffice Writer einschließlich Registry und `/usr/lib/libreoffice/program/soffice`
- pdfLaTeX mit vorbereiteten Formatdateien, Schriftzuordnungen und Sprachpaketen
- Poppler mit `pdftocairo`, Fontconfig und passenden Schriften

Auf Beast wurden dafür Ubuntu-Pakete in einem eigenen Verzeichnis entpackt, darunter `libreoffice-writer`, `poppler-utils`, `texlive-latex-extra`, `texlive-lang-german`, `texlive-fonts-recommended` und Liberation-Schriften. Die Dateidatenbank, Schriftzuordnungen, Formate und Fontconfig-Caches wurden innerhalb des isolierten Abbilds vorbereitet. Das Abbild gehört nicht zum Git-Checkout oder zum Release-Build. Paket- und Sicherheitsaktualisierungen des Hosts aktualisieren diese Kopie nicht. Beim Austausch mit synthetischen Beispielen für DOCX, ODT und LaTeX Import, Vorschau und Texterhalt im PDF prüfen.

## Betrieb

Das Abbild wird für jeden Aufruf schreibgeschützt eingehängt. Ein befristetes Arbeitsverzeichnis im Speicher nimmt Eingabe, Hilfsdateien und Ausgabe auf. Das Dokument wird über Standardeingabe übertragen. Der Prozess erhält keine Benutzerumgebung, Provider-Home-Verzeichnisse oder Netzwerkverbindung. Shell-Escape ist in beiden pdfLaTeX-Durchläufen deaktiviert. Poppler erzeugt aus den gerenderten Seiten ein neues PDF. Der Browser zeigt es über die integrierte PDF-Ansicht an.

LibreOffice Writer verarbeitet DOCX und ODT direkt. Beide Formate benötigen eine funktionierende Writer-Installation im Renderer. Eine Konvertierung zwischen den Formaten entfällt.

Die optionale Feldanalyse und Textanpassung erfordern das native Profil und die konfigurierte Codex-CLI. Sie laufen getrennt von der PDF-Erzeugung. Für Funktionstests im Proof-Profil die manuelle Zuordnung verwenden.
