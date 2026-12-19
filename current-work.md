# Paperkite · Auftrag und Arbeitsstand

**[Projektziel und aktuelle Aufgabe in #33](https://github.com/timjonaswechler/paperkite/issues/33)** · [Prüfanleitung](docs/operations/abnahme-web.md) · [Architektur](docs/internals/architecture.md) · [Entwicklung](docs/operations/development.md) · [T3 aktualisieren](docs/operations/upstream.md)

Eine Person soll eine Bewerbung ohne KI anlegen, ihre Unterlagen als PDF herunterladen und später auch bei zwei ähnlichen Stellen die richtige Fassung und den nächsten Schritt erkennen. Sie nutzt einen Browser auf ihrem eigenen Rechner. Im bisherigen Versuch betreut ein Betreiber den Linux-Server. Für den direkten Einstieg prüfen wir denselben Webclient mit einem einzelnen Server auf dem eigenen Rechner. Die Betriebsform für echte Daten ist noch offen.

## Wo weiterarbeiten?

Den Fortschritt, die Zuständigkeit und die nächste Prüfung im passenden Teil-Issue von [#33](https://github.com/timjonaswechler/paperkite/issues/33) führen. Vor einer Änderung den dort beschriebenen Fall am eigenen Stand prüfen. Danach den tatsächlich geprüften Commit, Beobachtung, Gegenprobe und offene Grenze im selben Issue festhalten. Die [Prüfanleitung](docs/operations/abnahme-web.md) bleibt auch ohne lokale Prüfdateien verwendbar.

Ein technischer Fund gehört zur [T3-Prüfung #40](https://github.com/timjonaswechler/paperkite/issues/40). Er ändert die Reihenfolge der Produktarbeit, wenn er den aktuellen Nutzerweg nachweislich behindert. Der Grad der Textähnlichkeit oder die Zahl der Konflikte entscheidet das nicht.

## Geprüfter Stand vom 19. Dezember 2026

**Arbeitsfläche.** Bei [#1](https://github.com/timjonaswechler/paperkite/issues/1) steuert Paperkite den Dokumentbereich und das rechte Panel. Allgemeine Chats nutzen unter `/chats` die Mitte. Die [Zuordnung](docs/internals/chat-navigation.md) verwendet auch lokale Entwürfe und ältere Chatdetails. Beim Neuladen im selben Tab bleiben Bewerbung und Rubrik erhalten. Für „Zurück“ erproben wir einen Schritt je Bewerbungswechsel. Der [Wechsel ohne Assistenten](docs/operations/abnahme-web.md#wechsel-ohne-geöffneten-assistenten) funktioniert auch bei zwei Tabs mit verschiedenen Bewerbungen.

**Rückweg im Browser.** Bei Änderungen am [Bewerbungsformular](https://github.com/timjonaswechler/paperkite/issues/35), [Lebenslauf oder Anschreiben](https://github.com/timjonaswechler/paperkite/issues/46) fragt Paperkite vor dem Verlassen nach. „Weiter bearbeiten“ erhält den Text und die Zuordnung zum Chat. Beim ersten Senden wechselt die Chatadresse, die Dokumenteingabe bleibt erhalten. Die [Gegenproben](docs/operations/abnahme-web.md#zur-richtigen-bewerbung-zurückkehren) verwenden zwei Bewerbungen und getrennte gespeicherte Fassungen.

**[Chatlinks](https://github.com/timjonaswechler/paperkite/issues/36).** Bei einem fehlenden Chat bleibt die Adresse stehen. „Bewerbungen“ und „Chats“ bieten einen Rückweg. Bei einem Verbindungsfehler öffnet „Erneut versuchen“ dieselbe Adresse. Erst wenn das Ziel feststeht, darf ein mitgegebener Text in den Entwurf gelangen.

**[Chatbestätigung #41](https://github.com/timjonaswechler/paperkite/issues/41).** Bei ausbleibender Antwort prüft Paperkite die gesendete Nachricht im gespeicherten Verlauf des Zielchats. Nur nach einem Verbindungswechsel sind bis zu zwei Wiederholungen mit denselben IDs möglich. Spätestens 60 Sekunden nach dem Sendeaufruf wird die Warteschlange wieder frei. Bleibt die Zustellung unklar, soll die Person vor erneutem Senden den Chat prüfen. Die [Replay-Probe](docs/operations/abnahme-web.md#fehlende-chatbestätigung) vergleicht Eingaben, Anhänge und tatsächlich ausgeführte Läufe.

**[Chatsuche #44](https://github.com/timjonaswechler/paperkite/issues/44).** Die Seitenleiste verwendet für Nachrichtensuche, Anzahl und weitere Seiten älterer Chats dieselbe Projektauswahl. Unter „Chats“ belegen ausgeblendete Bewerbungschats keine der 50 Trefferpositionen. Die [Gegenprobe](docs/operations/abnahme-web.md#suche-in-der-chatliste) vergleicht die eingeschränkte Suche mit der globalen Suche.

**[Lesestatus #43](https://github.com/timjonaswechler/paperkite/issues/43).** Die letzte Öffnung bestimmt die Reihenfolge der zuletzt genutzten Chats. Schnelle Wiederholungen zählen innerhalb von zehn Minuten nur einmal für das Suchgewicht. Die [Prüfung](docs/operations/abnahme-web.md#lesestatus-und-letzte-öffnung) trennt Chatwechsel, erneutes Öffnen und verlorene Bestätigungen.

**[Wartende Nachrichten #42](https://github.com/timjonaswechler/paperkite/issues/42).** Sobald der Stopp im Verlauf des aktiven Laufs steht, bleibt eine wartende Nachricht beim Bearbeiten in der Warteschlange. Eine neue Nachricht reiht sich dahinter ein. Ohne weitere Eingabe bleibt die Warteschlange nach dem Stopp angehalten, bis die Person sie fortsetzt. Die [Gegenprobe](docs/operations/abnahme-web.md#wartende-nachricht-beim-stoppen) prüft Reihenfolge, Bildanhang und Wiederaufnahme.

**Weiterer Umfang von #1.** Der [zweite Bewerbungschat](docs/operations/abnahme-web.md#zweiter-chat-und-neustart) behielt den ungesendeten Satz, das gewählte Replay-Modell und die Berechtigung nach getrennten Neustarts von Browser und Server. Offen ist, ob der bestehende Ordner je allgemeinem Gespräch genügt. Die Importhilfe kopiert eine Frage. Eine dauerhafte Zuordnung zu einem Gespräch fehlt. Geplante Nachrichten haben eine Auftrags-ID, eine eigene Ergebnisrubrik bleibt offen.

**[Erststart #9](https://github.com/timjonaswechler/paperkite/issues/9).** Unternehmen und Position genügen. Die Startentscheidung gilt je Installation. Profil, Unterschrift, Vorlagen und KI nutzen die bestehenden Einstellungen. Die [Erststartprobe](docs/operations/abnahme-web.md#die-erste-bewerbung-speichern) deckt zwei Browserprofile, einen Serverneustart, unterbrochene Importe, die Standards beider Dokumentarten, die spätere Unterschrift und die gemeinsame Anschreibenvorgabe ab. Der Weg ohne Anbieter ist in Chromium mit simuliertem Server geprüft. Die Verständlichkeit für eine Testperson bleibt gesondert abzunehmen.

**[Speicherbestätigung #34](https://github.com/timjonaswechler/paperkite/issues/34).** Eine unveränderte Wiederholung im selben Dialog bestätigt die bereits angelegte Bewerbung auf Revision 1. Eine abweichende Auswahl, veraltete Analyse oder zwischenzeitliche Bearbeitung kann die gespeicherte Fassung nicht überschreiben. Die [Gegenproben](docs/operations/abnahme-web.md#eine-fehlende-speicherbestätigung-nachstellen) führen die Anfrage einmal vor der Zustellung und einmal nach erfolgreichem Speichern zum Fehler.

**[Abgabe #39](https://github.com/timjonaswechler/paperkite/issues/39).** In der Übersicht lässt sich freiwillig festhalten, wann, auf welchem Weg und mit welchen PDFs eine Bewerbung eingereicht wurde. Eine Nachreichung bleibt ein eigener Eintrag. Der Status und Downloads erzeugen keine Abgabe. Paperkite verschickt nichts. Die [technische Probe](docs/operations/abnahme-web.md#abgabe-und-nachreichung-prüfen) auf Linux bestätigt den Abruf der ausgewählten Fassungen nach einem Neustart, die Trennung zweier Stellen sowie den Schutz bei einer verlorenen Bestätigung und konkurrierenden Eingaben. Für die Beobachtung ohne Hilfe sind zwei getrennte Kopien mit und ohne Abgabe vorbereitet. Die Verständlichkeit ist noch offen.

**[Zugang #37](https://github.com/timjonaswechler/paperkite/issues/37).** Im [isolierten Linux-Versuch](docs/operations/zugang.md) öffneten zwei Browserprofile dieselbe Bewerbung ohne Anmeldung, Gerätefreigabe oder Serverauswahl. Auch nach vollständigem Browserende blieb die Anlage bytegleich. Die lokale Adresse begrenzt den direkten Zugang auf den Rechner. Andere Programme auf diesem Rechner können den Dienst ebenfalls nutzen. Ein Ein-Klick-Start, die lokale Dokumenterzeugung auf weiteren Systemen und die Zuständigkeit für den Betrieb sind offen.

**[Wiederherstellung #38](https://github.com/timjonaswechler/paperkite/issues/38).** Bei identischem absolutem Datenhome blieben im [isolierten Versuch](docs/operations/wiederherstellung.md) Dokumente, frühere Pakete sowie beide Chatarten mit ihren Dateien erhalten. Paperkite prüft die verwalteten Arbeitsordner vor dem Start. Bei einer vorbereiteten Wiederherstellung vergleicht es zusätzlich den Bestand mit dem separat aufgenommenen Inventar. Browserentwürfe erfordern eine eigene Übernahme. Rückweg und offline lesbare Mitnahme sind mit Beispieldaten manuell geprüft. Für echte Daten bleiben die Betriebsentscheidungen aus [#37](https://github.com/timjonaswechler/paperkite/issues/37) und eine gesonderte Freigabe offen.

**Vor einer Freigabe.** [Zugriff und Datenablage](https://github.com/timjonaswechler/paperkite/issues/37), [Betreiberwechsel und Löschfristen](https://github.com/timjonaswechler/paperkite/issues/38) sowie [Alltagsprobe und Rückmeldung](https://github.com/timjonaswechler/paperkite/issues/39) erfordern eigene Nachweise. Wir verwenden erfundene Daten. Keine Übernahme von Bestandsdaten, Änderung der Zugangsregel oder produktive Umstellung ohne gesonderte Freigabe.

## Technische Grundlage

Die folgenden Abschnitte halten die Entscheidungen zum Aufbau im eigenen Branch und isolierten Checkout fest. Ältere Schrittzahlen, Arbeitsorte und Übergabehinweise beschreiben den damaligen Stand. Der aktuelle Auftrag steht oben. Bestehende Daten, fremde Änderungen und laufende Installationen bleiben geschützt. Grundlegende Architekturänderungen werden gemeinsam abgestimmt.

### Ziel und Architekturbegründung

**Upstream-first mit eigenständiger Produktschicht:** Paperkite nutzt T3 als technische Grundlage, ohne sich dauerhaft untrennbar daran zu binden. Nach einem bewusst gewählten T3-Update sollen dessen Verbesserungen möglichst ohne manuelle Übertragung wirksam werden. Eigene Anpassungen bleiben klein, abgegrenzt und überprüfbar.

**Updatefähigkeit und spätere Eigenständigkeit sind Architekturziele.** Die fachliche Paperkite-Logik soll nicht unnötig von T3-internen Datenmodellen abhängen. Langfristig müssen benötigte Teile weiterverwendet, eigenständig übernommen oder gezielt ersetzt werden können, sodass der Fork bei Bedarf archiviert werden kann. Reproduzierbarkeit, Herkunft und Lizenzhinweise bleiben dabei erhalten; die eigene Wartungsverantwortung entfällt dadurch nicht. Kein vorsorglicher Komplettnachbau von T3 und kein allgemeines Ersatzframework.

### Verantwortlichkeiten und festgelegte Struktur

- **T3-Kern:** unveränderte, fest gepinnte Grundlage für die benötigte native Chatengine, Provider, Zustandshaltung und wiederverwendbare Oberfläche.
- **Paperkite:** eigene Fachlogik für Bewerbungen, Dokumente, Vorlagen und Versandabläufe; deren Umsetzung folgt erst nach dem technischen Grundgerüst.
- **Integration:** wenige ausdrücklich erfasste Adapter, Einstiegspunkte und notwendige Overrides.

Die inzwischen festgelegte Architektur verwendet einen app-eigenen Serverprozess für Fachlogik und native Laufzeit sowie einen generierten Workspace mit Quell-Overlay. Das Overlay ist nicht mehr nur eine offene Option.

```text
vendor/t3/                         Unverändertes, gepinntes T3
apps/web/src/                     Eigene Oberfläche und Web-Einstiege
apps/server/src/paperkite/        Eigener Server-Einstieg und API-Anbindung
packages/paperkite-core/          Eigene Fachlogik
packages/paperkite-contracts/     Eigene Datenverträge
integration/t3/                   Adapter, Overrides und Kompositionsvertrag
tooling/                         Zusammensetzen und Prüfen
docs/{internals,operations,user}/ Architektur, Betrieb und Verwendung
.github/workflows/               Aktive Paperkite-Pipelines
.build/t3/                       Generierter, nicht maßgeblicher Workspace
.local/                          Getrennte lokale Entwicklungsdaten und Messungen
```

### Wiederverwendung und Updates

Unveränderte T3-Implementierungen nicht als zweiten gepflegten Quellbestand kopieren. Vor jeder Ersetzung prüfen: vorhandene Schnittstelle, Zusammensetzung von außen oder kleiner Adapter. Overrides bleiben begründete Ausnahmen mit dokumentierter Herkunft und Original-Hash. Reale Kopien im generierten Workspace sind Buildoutput, keine eigenen maßgeblichen Implementierungen.

Der Updatepfad lautet: konkreten T3-Stand auswählen, gepinnte Grundlage und zugehörige Metadaten bewusst aktualisieren, reproduzierbar zusammensetzen, Qualitäts- und Integrationsprüfungen ausführen und tatsächlich inkompatible Integrationsstellen anpassen. Bei Overrides altes Original, eigene Anpassung und neues Original vergleichen. Ein konfliktfreier Vorschlag ist keine automatische fachliche Freigabe; ein Update ist weder garantiert konfliktfrei noch eine Deployment-Freigabe.

### Qualitätsregeln, Pipelines und Dokumentation

T3s relevante Toolchain, Typprüfung, Linting, Tests, Entwicklungsabläufe und Dokumentationsregeln gelten auch für unsere Quellen. Architektur und Abhängigkeitsgrenzen müssen in Struktur und automatischen Prüfungen erkennbar sein.

Eigene Quellen **und das zusammengesetzte Produkt** prüfen; unsere Änderungen dürfen nicht durch upstreamspezifische Pfadfilter übersehen werden. Vendor-Pin, Original-Hashes und unzulässige Abhängigkeiten sichtbar prüfen. Workflows unter `vendor/t3/` laufen nicht automatisch für Paperkite: Die maßgeblichen Produktpipelines liegen am Projektroot. Root-Anweisungen verankern die Entwicklungs- und Agentenregeln.

Technische T3-Dokumentation referenzieren und Paperkite-Abweichungen eindeutig dokumentieren. T3-spezifische Veröffentlichungsinfrastruktur, fremde Secrets sowie Desktop-/Mobile-Releases nicht blind übernehmen. Ausgangspunkt ist das Webprodukt mit eigenem Server.

## Ursprüngliches Vorgehen und Entscheidungspunkte

1. **Isolierten Arbeitsstand schaffen — abgeschlossen.** Ausgangsstand erhalten, Branch und Entwicklungsdaten trennen; kein Reset, Stash oder ungefragtes Übernehmen fremder Änderungen. Weitergearbeitet wird im bestehenden MacBook-Checkout auf `architecture/upstream-core`, nicht in einem weiteren Checkout.
2. **Architektur untersuchen und verbindlich festlegen — abgeschlossen.** Zielarchitektur, Projektstruktur, Abhängigkeitsregeln, Update-/Ausstiegspfad und ausgeschlossene Ansätze sind gemeinsam festgelegt; siehe Architekturentscheidung.
3. **Kleines Grundgerüst beweisen — begonnen, noch nicht abgeschlossen.** Unverändertes T3, eigene Oberfläche, native Chats und Panels, tatsächliche Funktionssperren, isolierte Laufzeit, Produktionsbuild, relevante Produktprüfungen und kontrollierten T3-Pin-Wechsel nachweisen. Vorhandener Code allein gilt nicht als Abnahme. Bei untragbaren Kopplungen die Architekturfrage erneut vorlegen, nicht stillschweigend grundlegend umbauen.
4. **Paperkite schrittweise neu aufbauen — begonnen, derzeit pausiert.** Die Bewerbung und ihre Dokumente bilden die Hauptarbeitsfläche. Der Assistent und die Thread-Details sind in den Bewerbungsbereich integriert.
5. **Migration und Umstellung separat planen — noch nicht begonnen.** Keine produktiven Daten verändern oder laufenden Dienste ersetzen. Datenübernahme und Rollout benötigen einen eigenen überprüfbaren Plan und eine separate Freigabe.

Die untenstehenden Funktionsausschlüsse sind eine ausdrücklich vorgezogene Teilentscheidung aus Schritt 4 zur Begrenzung des Grundgerüsts. Sie bedeuten keine Freigabe für den übrigen fachlichen Neuaufbau, Migration oder Rollout.

## Bewerbungsbereich

Der erste freigegebene Bewerbungsablauf umfasst eine Bewerbung pro Stelle, die Auswahl in der Seitenleiste und eine Übersicht mit Status, Kontakt, Frist, Stellenanzeige und Notizen. Die technische Grundlage der früheren Webserver-Version bleibt auf `webserver-only` verfügbar. Die nachfolgenden historischen Schritte beschreiben die Grundlage.

- Die Produktdatenbank führt Bewerbungen unabhängig von Projekten und Threads. Eine Revision verhindert das Überschreiben neuerer Änderungen aus einem zweiten Fenster. Dies ist keine Dokumenthistorie.
- Beim Öffnen des Assistenten wird ein technischer Arbeitsordner als Projekt registriert. Die Bewerbung bleibt die Hauptansicht. Der erste Chat kann als lokaler Entwurf beginnen. Weitere Chats werden als eigenständige Threads im selben Projekt angelegt. Das Schließen eines Tabs lässt gespeicherte Verläufe, Entwürfe und laufende Aufgaben bestehen.
- Die Kontextübergabe gilt je Chat. Nach der ersten Übergabe erfordert eine Aktualisierung eine ausdrückliche Auswahl. Die Regeln zu gespeicherten Feldern, Notizen, freigegebenen Entwürfen und Änderungsvorschlägen im Chat stehen unter [Dokumente](docs/user/dokumente.md). Die Auswahl des Kontexts beschränkt keine Betriebssystemrechte oder anderen Agentenwerkzeuge.
- Dokumentversionen, eine Ereigniszeitleiste und eigene Bewerbungswerkzeuge sind noch offen. Es wurden keine vorhandenen Projekte oder Unterhaltungen in Bewerbungen überführt.

## Historischer Stand des Grundgerüsts

- Schritt 3 der neuen Paperkite-Grundlage ist noch nicht abgeschlossen. Vor der Fortsetzung auf `beast` wird die ausdrücklich freigegebene Knip-Bereinigung im bestehenden Checkout abgeschlossen und über den regulären eigenen Commit-Hook geprüft. Danach folgt der autorisierte WIP-Checkpoint mit getrennten Prüfunterlagen; ein Commit oder Rechnerwechsel ist keine Gesamtproduktabnahme.
- Die PR-Entkopplung ist implementiert: Beide Paperkite-Profile sperren PR-Operationen; der Server baut keine PR-Dienste oder Sync-/Watch-/Link-Worker auf. Die PR-Route, Navigation, Panels, Composer-Suche und PR-Drop-Einstiege sind entfernt. Generische Markdown-/Dokumentbausteine bleiben wiederverwendet, ohne PR-/Issue-Abfragen aufzubauen. Die lokalen Importgraphen beider Produkteinstiege erreichen keine PR-Implementierungen mehr. Git ist inzwischen einschließlich Dateisuche und CLI aus der aktiven Zusammensetzung entkoppelt. Pairing und zusätzliche Environments sind inzwischen an den operativen Grenzen und in den wesentlichen Web-Einstiegen gesperrt; eine vollständige statische Entkopplung ist damit nicht behauptet.
- Der Auftrag ist jetzt die vollständige Entfernung der Git-Funktionalität, nicht nur ihre Profilsperre. Git-/VCS-/Review-/Clone-/Worktree-/Repositorydienste sind aus der aktiven Server-, Orchestrierungs-, CLI-, MCP- und Web-Zusammensetzung entfernt. Der Produkt-RPC-Vertrag bietet diese Operationen nicht mehr an. Threads starten in vorhandenen Projektordnern oder Scratch; Delegation verwendet gemeinsame Ordner. Legacy-Worktree-Eingaben und Datei-Restore scheitern vor Nebenwirkungen. `missing`-Checkpoints erhalten IDs, Reihenfolge und Konversationsverknüpfungen. Gespeicherte Ordner, Checkouts, Refs und Snapshots bleiben unberührt.
- Sämtliche vereinbarten Git-Host-Integrationen und Linear sind aus dem Produkt entfernt. Laufzeittreiber und Link-/Accountdefinitionen sind leer; beide Profile melden Source Control und Issues als nicht verfügbar. Keine privaten Providerpakete oder Linear-Abhängigkeiten sind direkt oder transitiv von Server/Web erreichbar. Der Lockstand enthält nur entfernte Workspace-Kanten, keine Versionsänderungen; regulärer Locklauf und Frozen-Setup sind erfolgreich. Die Graphprüfung sperrt alle neun ausgeschlossenen Paketnamespaces einschließlich relativer Quellen sowie private PR-/Issue-/Accountimplementierungen. Fehlende Produktwurzeln oder erfolglose pnpm-Aufrufe bleiben Fehler. Cursor Origin als Repositorydienst ist entfernt, Cursor als Chat-/Modellprovider bleibt erhalten.
- Für entfernte Hosts existieren keine Account-/Credential-Eingaben, Issue-Suche, Linkübernahmen oder Panels mehr. Alte Bookmarks leiten ohne Seitenimports um; reine SDK-/Historientypen bleiben für unveränderte native Quellen erhalten. Die zugehörigen Produkt-RPCs sind entfernt, statt nur durch Nichtverfügbarkeits-Handler ersetzt. Nicht unterstützte Host-Zugangsdaten werden weder importiert, migriert, aufgelöst noch öffentlich ausgegeben; Schreibversuche scheitern vor Persistenz. Die generische Secret-Verarbeitung wird mit synthetischen Testkatalogen geprüft.
- Der Server konstruiert keine nativen Issue-/Tracker-/Linkdienste oder Hosting-/Repository-Discovery. MCP registriert keine Issue-Tools; Workflows überspringen Issue-Polling vor Cursoränderungen. Ein vorhandener Nichtverfügbarkeitsport darf die erfasste Profilgrenze nicht wieder öffnen; Issue-Operationen und issueverknüpfte Workflowstarts scheitern vor Projekt-/Threadänderungen. Provider-Anmeldung und Modellzugangsdaten, Chat, Side-Chats, Dateien, Anhänge, Dokumentvergleiche und Skripte bleiben erhalten.
- Frühere Build-/Browser-/Replaynachweise und die abgeschlossenen C01–C29-Quellpakete sind historische beziehungsweise scoped Nachweise, keine aktuelle Gesamtfreigabe. Die laufende Bereinigung prüft reale Aufrufkanten, entfernt exklusive Unterstützung entfallener Funktionen und erhält echte SDK-Defaults sowie unterstützte gemischte Garantien. Konversations-Rollback und Mehrmodell-Senden sind wieder mit den bestehenden gewöhnlichen Ordnerabläufen verbunden; Datei-Restore bleibt gesperrt. Aktuelle Build-, Typ-, Knip-, Lint- und Testresultate werden getrennt erfasst. Web-Typprüfung und vollständige Produkt-/CI-/Browserabnahme bleiben offen.
- Der einzelne Produktserver bietet bewusst keinen Benutzer-Login, Session-Bootstrap oder Server-/MCP-OAuth an. Wer den Listener erreicht, hat Operatorzugriff; fremde Browser-Origins, ungültige mitgelieferte Agent-Credentials, Modus-/Managed-Grenzen, Ressourcenbesitz und begrenzte signierte Assets bleiben unabhängig davon geschützt. Provider-Anmeldungen bleiben erhalten. Peer, Relay, Connect, Pairing und zusätzliche Serverkataloge werden nicht aufgebaut; vorhandene Grants, Sitzungen, Verbindungen und Geheimnisse werden weder importiert noch bereinigt.
- Unter **Einstellungen → Wartung → Externe Apps** lässt sich der externe MCP-Zugang für den gesamten Server ein- und ausschalten (`publicMcpEnabled`, standardmäßig aktiv). Ausgeschaltet lehnt `/mcp` auch weitere Anfragen bestehender externer Sitzungen ab. Gültige interne Agentenzugangsdaten bleiben nutzbar. Der Schalter beschränkt weder die Weboberfläche noch den Netzwerkzugriff auf den Server.
- Der freigegebene Suchbackend-Ersatz ist integriert: kein Git-Prozess, keine Git-Bibliothek, kein nativer Git-Finder. Nur ordnerlokale `.ignore`-Dateien steuern die Suche; Git-Index, Git-Konfiguration und `.gitignore` werden dafür nicht verwendet. Die Graphprüfung erfasst auch den eigenen CLI-Einstieg und direkte Git-Prozessanfragen; dadurch wurde ein zuvor übersehener CLI-Checkout-Probe entfernt. Git-Startoptionen und Triage fehlen im CLI. Metadatenfehler führen nicht zur Freigabe ausgeschlossener Dateien. Die expliziten Filter- und Suchgrenzen stehen in der [Architektur](docs/internals/architecture.md#9-arbeitsstand-von-schritt-3).
- Der Skripteditor wurde mit drei fokussierten Browsertests geprüft; die komplette native Browsersuite wurde nicht gestartet. Der reale Chromiumlauf verwendete die frisch gebündelten Dateien aus `apps/server/dist/client` und getrennte temporäre Datenhomes mit dem kostenlosen Replayprovider. Die eigenen Browser- und Serverprozesse wurden über ihre Scopes beendet; bestehende Anwendungen und Daten wurden nicht verwendet.
- Der Build-Speicherfehler ist behoben: Sampling und ein isolierter Scanner-Repro ordneten ihn Tailwinds automatischer Quellsuche zu. Explizite CSS-Quellausschlüsse verhindern das erneute Einlesen generierter Ausgaben und installierter Abhängigkeiten; alle Anwendungssourcen bleiben berücksichtigt. Web- und Serverbuild laufen jetzt innerhalb des unveränderten Speicherschutzes durch, ohne React Compiler oder Lizenzprüfung abzuschalten.
- Ausschlüsse können den Build verkleinern; eine Verringerung des Speicherbedarfs ist noch nicht nachgewiesen. Keine weiteren schweren Buildversuche auf Verdacht.

## Vereinbarte Funktionsausschlüsse

1. **Pairing:** Geräte koppeln und Kopplungslinks oder -codes erzeugen.
2. **Zusätzliche Environments:** weitere Rechner verbinden, verwalten, zwischen ihnen wechseln und Aufträge an verknüpfte Environments weiterleiten.
3. **Pull Requests vollständig:** Listen, Details, Reviews, Kommentare, Checks, Überwachung und Verknüpfungen. Ebenso PR-Suche und PR-Kontext im Chat: `#123`, Suchvorschläge, Kontextkarten und Drag-and-drop.
4. **Lokale Git-Integration entfernen:** Git-Status, Branches, Commits, Git-Diffs und Worktrees; Konversations-Checkpoints bleiben ohne Dateisnapshots erhalten.
5. **Git-Hosts und Issue-Tracker im Produkt:** GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo einschließlich Gitea/Codeberg, GitCafe, TanStack Source und Cursor Origin sowie Linear vollständig entfernen, einschließlich Accounts, Zugangsdaten, Issues und Linkintegration. Cursor-Chat und Modellzugangsdaten bleiben erhalten; Repository-Hosting und CI als Entwicklungsinfrastruktur bleiben unberührt.

Git als Entwicklungswerkzeug für dieses Repository, die Komposition und T3-Updates bleibt erhalten. Normale Datei-/Dokumentanhänge und fachliche Dokumentvergleiche werden nicht pauschal mit Git-Diffs gleichgesetzt oder entfernt.

## PR-Umsetzung und noch offener Nachweis

Die folgenden ursprünglichen Umsetzungspunkte begrenzen weiterhin die Ausschlüsse. Die Quellreviews sind abgeschlossen; aktuelle vollständige Qualitäts-, Browser- und Produktnachweise bleiben davon getrennt.

1. **Fähigkeiten und Aufrufgrenzen:** PR-Verfügbarkeit zentral im Paperkite-Profil festlegen, korrekt an den Client melden und gesperrte HTTP-, WebSocket- und MCP-Operationen vor Nebenwirkungen ausdrücklich ablehnen.
2. **Serverstart:** PR-Synchronisierung, Überwachung und zugehörige Hintergrundworker nicht mehr aufbauen. Verpflichtende Dienstabhängigkeiten im WebSocket-Aufbau und in der Chat-Laufzeit vorher entkoppeln.
3. **Weboberfläche und Composer:** PR-Seiten, Navigation, Dialoge, Suchhooks, Kontextkarten und Drop-Einstiege entfernen. Direkte PR-Imports aus verbleibenden Chat- und Panel-Komponenten lösen; nicht nur die Darstellung ausblenden.
4. **Buildgraph:** Ausgeschlossene Routen und Module tatsächlich aus dem Produktbuild heraushalten. Die vorhandene Router-Konfiguration unterstützt `tsr.config.json` und `routeFileIgnorePattern`; allein das Weglassen von Routen entfernt aber keine weiterhin direkt importierten PR-Komponenten.
5. **Abhängigkeiten:** Pakete erst entfernen, wenn keine verbleibenden Funktionen sie benötigen.
6. **Gezielter Nachweis:** Ablehnung direkter PR-Aufrufe, ausbleibende PR-Hintergrundarbeit und unveränderte Chat-/Panel-Grundfunktionen prüfen. Einen späteren Buildvergleich wieder mit RAM-/Footprint-/Swap-Erfassung und Abbruchgrenzen durchführen.

### Gewünschtes Verhalten im Chat

- `#123` bleibt gewöhnlicher Text: keine PR-Suche, API-Abfrage, Kontextkarte oder automatische Verknüpfung.
- PRs lassen sich auch nicht über alternative Menüs oder Drag-and-drop als Kontext einfügen.
- Normale Texteingabe, Datei-/Dokumentanhänge, native Chats, Side-Chats und benötigte Panels bleiben funktionsfähig.

## Grenzen und zu beachtende Kopplungen

- **Vendor bleibt unverändert.** Änderungen nur in eigenen Quellen, additiven Integrationen und begründeten Overrides mit Original-SHA-256. Keine pauschale Kopie der Chatengine und keine weitreichenden Resolver-Aliase als Ersatzarchitektur.
- **Keine bloße UI-Sperre.** Fähigkeitsmeldung, Serverstart, direkte Operationen und Buildgraph müssen zusammenpassen. Nicht verfügbare Funktionen dürfen keinen vorgetäuschten Erfolg liefern.
- **Keine Benutzer-Authentifizierung im Produkt.** Provider-Anmeldung, interne Agent-Credentials, Herkunft und Modus-/Managed-Grenzen nicht mit entferntem Server-Login verwechseln. Keine bestehenden Auth-Daten migrieren oder löschen.
- **ID-freie Produktverträge.** Keine feste Ersatz-EnvID oder erfundener Serverkatalog. Echte Native-SDK-Verträge außerhalb der Produktwurzeln dürfen ihre ursprünglichen Identitäten und Defaults behalten.
- **Git-Funktionen sind aus dem aktiven Produkt entfernt.** Ordnerlokale Dateifilter und benötigte reine SDK-/Historientypen bleiben erhalten, nicht die Git-Ausführung. Suchbudgets melden unvollständige Ergebnisse; nicht unterstützte relevante Metadaten scheitern typisiert. Bestehende Refs, Checkouts, Einstellungen und Daten werden weder restauriert, bereinigt noch migriert. Frühere Build-/Browsernachweise ersetzen keine aktuelle Gesamtprüfung.
- **Qualitätsregeln bleiben bestehen.** Keine abgeschaltete Abhängigkeitsvalidierung, kein Entfernen echter Prüfungen, kein Abschalten von React Compiler oder Lizenzprüfungen, um einen grünen Build zu erhalten. Bestehende CI-Gates nicht stillschweigend schwächen.
- **Arbeitsort ist der freigegebene Entwicklungscheckout.** MacBook und der gleich strukturierte Checkout auf `beast` sind im Entwicklungsablauf beschrieben; die aktuelle Bereinigung erfolgt vor dem Transfer. Keine Befehle, Änderungen, Synchronisierung, Tests, Builds oder Deployments auf `srv`. Dessen spätere Nutzung mit freigegebenen Linux-Artefakten bleibt eine separate Entscheidung.
- Bestehende Änderungen, relevante `.local`-Messungen, laufende installierte Anwendungen, Daten und Zugangsdaten erhalten. Der WIP-Checkpoint und genaue Transfer nach `beast` sind freigegeben, aber erst nach der aktuellen Bereinigung und ohne Hook-Bypass. Keine Migration, kein Rollout, keine bezahlten Provideraufrufe oder GitHub-Push ohne eigene Freigabe.
