# Zielarchitektur: Upstream-first mit eigenständiger Produktschicht

**Status: gemeinsam festgelegt; Schritt 2 abgeschlossen.** Bestätigt sind das Quell-Overlay mit zunächst realen Kopien und Datei-Overrides sowie ein app-eigener Serverprozess für Fachlogik und native T3-Laufzeit. Dieses Dokument ist die maßgebliche Architekturentscheidung, keine Behauptung einer bereits implementierten oder funktionsfähig nachgewiesenen Zielarchitektur. Die [Quellbefunde](t3-integration.md) begründen die Entscheidung; Schritt 3 wurde separat freigegeben; sein aktueller Stand steht in Abschnitt 9.

## 1. Bereits festgelegter Auftrag

Paperkite wird im eigenen Branch und Worktree neu aufgebaut. Die bisherige Anwendung, ihre Daten und die installierten T3-Versionen bleiben unberührt.

- T3 bleibt eine unveränderte, versionierte Grundlage. Eigene Funktionen und notwendige Integrationsänderungen liegen in unseren Quellen.
- Nach einem bewussten T3-Update sollen unverändert verwendete Teile ohne manuelles Übertragen aktualisiert werden. Eigene Anpassungen bleiben klein und auffindbar.
- Paperkite soll später eigenständig weiterentwickelt werden können; der Fork muss dafür archiviert werden können, ohne Herkunft und reproduzierbare Quellen zu verlieren.
- T3s relevante Toolchain, Qualitätsregeln, Entwicklungsabläufe und Dokumentationskonventionen gelten auch für unsere Quellen.
- Nicht benötigte native Funktionen müssen gezielt nicht angeboten beziehungsweise tatsächlich deaktiviert werden können. Die Architektur muss dafür geeignete Grenzen besitzen.
- Die Auswahl und Ausgestaltung der Produktfunktionen erfolgt in Schritt 4 gemeinsam mit Bestand und aktuellem Issue-Stand. Schritt 2 entscheidet beispielsweise nicht, ob interne Git-Checkpoints zum späteren Produkt gehören.

Ausgangspunkt ist der beim Neuaufbau gewählte offizielle T3-Commit `43a0e74fb97672caed8b92fc38fc832bda4a5628`; Quelle und Pin stehen in [upstream.json](../../integration/t3/upstream.json). Ein beweglicher Branch ist keine Produktversion.

## 2. Festgelegte Architekturentscheidung

**Ein eigener Paperkite-Server und Webclient verwenden die benötigten nativen T3-Module. Ein deklaratives Quell-Overlay verbindet beide beim Aufbau eines generierten Workspace.** Es wird weder die installierte T3-Anwendung erweitert noch die Chatengine nachgebaut.

Gemeinsam bestätigt wurden zwei Entscheidungen:

1. Ein generierter Workspace mit eigenen Ergänzungen und ausdrücklich erfassten Datei-Overrides. Zunächst reale Kopien im Buildoutput, Symlinks nur als optionale spätere Optimierung.
2. Ein app-eigener Serverprozess für unsere Anwendungsdienste und die eingebundene native Laufzeit. Keine zusätzliche fachliche API-Serverinstanz als Ausgangsmodell.

Die Implementierung bleibt an den Nachweis aus Schritt 3 gebunden. Falls T3s konkrete Kopplungen eine dieser Entscheidungen untragbar machen, wird dieser Befund zur Architekturentscheidung zurückgebracht; er ist keine Erlaubnis für einen stillen grundlegenden Umbau.

## 3. Projektstruktur und Verantwortlichkeiten

Der Zielaufbau ist nach Zuständigkeit getrennt. Nicht benötigte Verzeichnisse werden nicht vorab als leere Pakete angelegt.

```text
vendor/t3/                         Unverändertes, gepinntes Git-Submodul
apps/
  web/src/                         Eigene Oberfläche und Web-Einstiege
  server/src/paperkite/             Eigener Server-Einstieg und API-Anbindung
packages/
  paperkite-core/                  Eigene Fachlogik und Persistenzdienste
  paperkite-contracts/             Eigene fachliche Datenverträge
integration/t3/                    Zuordnung zu T3, Adapter, Overlay-Vertrag
  overrides/                       Notwendige bearbeitete T3-Dateien
  product-lock.yaml                Gemeinsamer Abhängigkeitsstand
tooling/                           Aufbau und Prüf-Einstiege
docs/{internals,operations,user}/   Architektur, Entwicklung/Betrieb, Nutzung
.github/workflows/                 Aktive Paperkite-Pipelines
.build/t3/                         Generierter, verwerfbarer Workspace
.local/                            Getrennte lokale Entwicklungsdaten
```

Die eigenen Pakete tragen Paperkite-Namen, damit sie beim Zusammensetzen nicht mit T3s vorhandenen Paketen kollidieren.

**Abhängigkeitsregeln:** Unsere Fachlogik und fachlichen Verträge importieren keine T3-internen Threadmodelle, Stores oder Provideradapter. Die Integration darf native APIs und Typen verwenden und übersetzt sie in unsere Verträge. Die App-Einstiege setzen eigene Dienste und Integration zusammen. T3-Quellen importieren unsere Funktionen nur über die ausdrücklich erfassten Integrationsänderungen; der Vendor selbst bleibt unverändert.

Fachliche Identitäten und Speicherung gehören Paperkite. Native Chatpersistenz bleibt bei T3; die Integration verwaltet Referenzen auf native Projekte und Threads. Eigene Bewerbungsfelder werden nicht in T3-interne Tabellen eingebaut. Konkrete fachliche Schemas und Wiederverwendungsabläufe gehören in Schritt 4.

## 4. Quell-Overlay und Änderungen an T3

Eigene neue Dateien werden additiv eingebunden. Vor einer Ersetzung wird geprüft, ob vorhandene Exporte, Zusammensetzung von außen oder ein Adapter genügen. Erforderliche Ersatzdateien werden in unseren Quellen bearbeitet, nicht im Vendor und nicht direkt im Buildoutput.

Der Overlay-Vertrag erfasst Quell- und Zielpfad, Begründung sowie den ursprünglichen Upstream-Commit und Datei-Hash. Unbeabsichtigte Kollisionen werden abgewiesen. Der generierte Workspace ist niemals eine zweite maßgebliche Quelle.

**Ausgangsvariante: Kopien im Buildoutput.** Der Generator kopiert den gepinnten T3-Stand und legt unsere Ergänzungen und Ersatzdateien darüber. Das dupliziert Dateien auf dem Datenträger, aber nicht den von uns zu pflegenden Quellbestand. Generatoren und Installer können so nicht durch einen Link in den Vendor schreiben.

**Symlinks:** Unveränderte Quellen könnten stattdessen auf den Vendor zeigen. Das spart Speicher und Kopierarbeit, verbessert aber den Updateabgleich nicht. Schreibbare Metadaten und generierte Dateien müssen weiterhin reale Kopien sein. Modulauflösung und Modulidentität von Node, Vite und Typprüfer müssen dabei nachgewiesen werden. Symlinks sind deshalb keine Voraussetzung für den ersten Nachweis und kein offener Architekturblocker.

Patch-Dateien oder weitreichende Resolver-Aliase werden nicht zusätzlich als zweite Anpassungsstrategie eingeführt. Wenn sich Datei-Overrides in Schritt 3 als ungeeignet erweisen, wird eine begründete Alternative vorgelegt.

## 5. Start, Funktionsgrenzen und Isolation

Der eigene Server-Einstieg setzt die benötigten nativen Dienste zusammen, statt den vollständigen Standardserver unverändert als Blackbox zu starten. Die Quellprüfung zeigt dafür fest verdrahtete Worker und RPC-Abhängigkeiten; fertige Erweiterungsschnittstellen für alle Bereiche werden nicht vorausgesetzt.

Eine zentrale Produktkonfiguration steuert die Integration an vier Grenzen:

- **Start:** Welche Dienste und Worker werden aufgebaut?
- **Operationen:** Welche Befehle und Schnittstellen sind ausführbar? Eine erforderliche Sperre greift vor Zustandsänderungen, nicht nur in einem UI-Einstieg.
- **Auskunft:** Welche Fähigkeiten meldet der Server tatsächlich als verfügbar?
- **Oberfläche:** Welche Navigation, Einstellungen und sonstigen Einstiege bietet Paperkite an?

Der einzelne Paperkite-Webserver läuft nach ausdrücklicher Produktentscheidung ohne Benutzer-Authentifizierung. Wer den Listener erreicht, hat Operatorzugriff auf Chat, Dateien, Programme und die Konfiguration einschließlich Modellzugang. Fremde Browser-Origins werden weiterhin abgewiesen; das ersetzt weder eine Firewall noch eine vertrauenswürdige Netzgrenze. Administrative Managed-Policy-Grenzen, Agent-Kontexte und Dateisicherheit bleiben eigene Kontrollen. Eine vorhandene administrative Policy, die den offenen Betrieb verbietet, wird nicht umgangen.

Die Laufzeit muss gegenüber installierten T3-Builds getrennt sein:

- eigener absoluter Programmeinstieg, eigenes Datenhome, eigene Laufzeitdateien, Listener und Dienstverwaltung;
- kein Rückfall auf `~/.t3`, kein automatisches Seeding und keine Übernahme bestehender Sitzungen;
- kein versehentlicher Aufruf des globalen `t3` und kein Überschreiben installierter Binaries oder Dienste;
- native interne Hilfsaufrufe und Bridges bleiben an unseren Programmeinstieg gebunden;
- eigene Produktbeschränkungen verändern keine maschinenweite T3-Policy; bestehende administrative Beschränkungen werden nicht stillschweigend umgangen;
- Provider-Homes und Anmeldedaten werden ausdrücklich behandelt, nicht pauschal kopiert oder durch ein global umgeleitetes `HOME` vermeintlich isoliert.

Der gemeinsame Prozess spart zusätzliche Verbindungs- und Authentifizierungslogik. Er ist keine OS-Sandbox. Ein späterer separater Fachserver bleibt durch die Modulgrenzen möglich.

## 6. Abhängigkeiten, Entwicklungsregeln und Dokumentation

Der zusammengesetzte Workspace verwendet den versionierten Produkt-Lockstand unter `integration/t3/product-lock.yaml`. Er geht vom gepinnten T3-Stand aus und umfasst zusätzlich unsere Pakete. T3s Kataloge, Patches und Versionsvorgaben werden übernommen; das Original-Lockfile im Submodul wird nicht verändert. Der Installations-/Buildablauf löst keine neuen Versionen nebenbei auf.

Unsere Root-Regeln übernehmen die relevanten [T3-Entwicklungsregeln](../../vendor/t3/AGENTS.md), darunter Effect-Konventionen, native UI-Primitives, React Compiler und verhaltensorientierte Tests. Die Root-Pipeline prüft unsere Quellen und das tatsächlich zusammengesetzte Produkt. Sie umfasst Pin-/Vendor-Prüfung, Architekturgrenzen, Formatierung, Lint, Typprüfung, Tests, Generatoren, Kataloge, ungenutzten Code und den Produktionsbuild. Änderungen an unseren Quellen dürfen nicht durch upstreamspezifische Pfadfilter übersehen werden.

Upstreams Release-Infrastruktur, Secrets und Desktop-/Mobile-Veröffentlichungen werden nicht ungeprüft übernommen. Die technische T3-Dokumentation bleibt beim Original; unsere Dokumentation beschreibt eigene Architektur und Abweichungen. Tutorials und Betriebsanweisungen werden erst für tatsächlich verfügbare Abläufe geschrieben.

## 7. Aktualisieren und später unabhängig werden

Ein Update wählt einen neuen konkreten Commit. Daraus wird der Workspace mit unseren Quellen neu erzeugt. Unveränderte native Dateien stammen dadurch automatisch aus dem neuen Stand.

Für bearbeitete Ersatzdateien werden drei Fassungen verglichen: altes Upstream-Original, neues Upstream-Original und unsere Fassung. Eine konfliktfreie Zusammenführung kann als Vorschlag erzeugt werden; Konflikte verlangen Bearbeitung. Ein erfolgreicher Textmerge ersetzt keine Verhaltensprüfung. Produkt-Lockstand und Anpassungen werden zusammen mit dem neuen Pin versioniert und geprüft; kein automatisches Deployment folgt daraus.

Für ausgelagerte Funktionen kann ein Merge am ursprünglichen Pfad die tatsächlich verwendete Implementierung verfehlen. Deshalb ordnet die Komposition ausgewählten T3-Originalen die betroffenen Paperkite-Dateien und Prüffälle zu. Ihr eigener Prüfwert bleibt unabhängig von der Freigabe eines Overrides am alten Pfad. Das [Vorgehen bei Änderungen](../operations/upstream.md#ausgelagerte-funktionen-prüfen) gilt auch für direkt übernommene Originale.

Beim späteren Ausstieg werden die tatsächlich verwendeten T3-Teile einzeln weiterverwendet, übernommen oder ersetzt. Die Fachmodule benötigen dafür keine neue fachliche Identität oder von T3 abhängige Datenschemata. Gepinnte Quellen, Herkunft und Lizenzhinweise müssen weiterhin verfügbar bleiben. Das Archivieren eines Forks beendet nicht die Wartung übernommener Komponenten.

## 8. Abgrenzung und Abschluss von Schritt 2

Nicht beschlossen werden hier einzelne native Produktfunktionen, Bewerbungsabläufe, endgültige UI, Datenmigration oder Deployment. Aus einer technischen Kopplung folgt insbesondere keine Entscheidung, eine Funktion beizubehalten. Bestand und dann aktueller Issue-Stand werden in Schritt 4 gemeinsam behandelt.

Der vorhandene Code ist nicht allein durch seine Existenz eine Abnahme dieser Zielarchitektur. Für den nachfolgend freigegebenen Schritt 3 gelten weiterhin alle unten genannten Nachweise.

**Schritt 2 ist abgeschlossen.** Beide Entscheidungen aus Abschnitt 2 wurden bestätigt. Daraus folgt keine automatische Freigabe für Schritt 3, weitere Implementierung, Builds oder Produktentscheidungen aus Schritt 4.

Schritt 3 muss mit einem kleinen, isolierten Grundgerüst zeigen:

1. Eigene Oberfläche und ausgewählte native Chat-/Panelmechanismen funktionieren mit einem kostenlosen Test-/Replayprovider.
2. Der Integrationsmechanismus kann einen technischen Bereich tatsächlich sperren und korrekt als nicht verfügbar melden, einschließlich direkter Befehlswege. Das Testbeispiel ist keine endgültige Produktentscheidung.
3. Gleichzeitiger Betrieb berührt keine installierte T3-Laufzeit, deren Daten oder Dienstverwaltung.
4. Produktionsbuild und relevante Qualitätsprüfungen erfassen unser Produkt und lassen den Vendor unverändert.
5. Ein kontrollierter Wechsel zwischen zwei Upstream-Pins übernimmt unveränderte Quellen und behandelt eine eigene Anpassung nachvollziehbar.

Scheitert ein Nachweis, wird die Ursache eingegrenzt und eine erforderliche Architekturänderung ausdrücklich vorgelegt. Der Nachweis wird nicht durch veränderte Abnahmekriterien ersetzt.

## 9. Arbeitsstand von Schritt 3

Implementiert sind eigene Server- und Web-Einstiege, die Pakete `@paperkite/core` und `@paperkite/contracts` für Runtime-Policy und -Status, Integrationsadapter, ausdrücklich erfasste Datei-Overrides und der Produkt-Lockstand. Das Standardprofil `proof` richtet den kostenlosen nativen Replayprovider ein und beschränkt Provider-Treiber auf `acpRegistry`. Settlement bleibt in beiden Produktprofilen erhalten; die frühere Proof-Sperre war nur ein technisches Abschaltbeispiel und ist keine Produktanforderung. Der Prüfbefehl `pnpm proof` wählt ausdrücklich den Replayprovider; das Profil ist keine Sandbox für beliebige zusätzlich konfigurierte ACP-Programme.

`pnpm proof` prüft zwei getrennte Instanzen, offenen HTTP-/WebSocket-Zugang bei abgewiesenen fremden Browser-Origins, kostenlose Replayrunden ohne Dateisnapshots oder versteckte Git-Refs und eine Side-Chat-Verknüpfung. Settlement und Wiederaufnahme sind unterstützte Threadoperationen, unabhängig von Git. PR-Verknüpfungen werden vor Threadänderungen abgewiesen; entfernte Git-/Forge-/Issue-Methoden fehlen im Produkt-RPC-Vertrag. Frühere Build- und Browsernachweise ersetzen keine erneute Abnahme des geänderten Quellstands.

Paperkite startet ausschließlich als Webserver. Der integrierte Browser läuft in Chromium auf dem Server und streamt die Tabs an den Webclient. Der Webbuild greift nicht auf eine Electron-Bridge zu. Desktop-Startparameter, Update-RPC, Telemetriekanal und Vorschautunnel sind nicht Teil des Produktbetriebs. Native SDK-Verträge können weiterhin entsprechende Typen enthalten.

Das Web-/Einzelserverprodukt bietet keine verwalteten Geräte, Simulatoren, Emulatoren, SSH-Gerätehosts oder Simlock-Pools an. Geräte-RPCs, MCP-Werkzeuge, Hub-Proxy und Dienstakquisition sind aus der Produktzusammensetzung entfernt; entsprechende Settings-Eingaben werden vor Seiteneffekten abgewiesen. Administratives SSH, gewöhnliche Terminalbefehle, Browser-Preview, responsive Viewports und Audioeingaben bleiben davon unberührt. Native SDK-Schemas und Defaults bleiben erhalten; bestehende Konfigurationsdaten werden nicht migriert oder bereinigt. Die unabhängige Abnahme dieses Rückbaus steht noch aus.

Die Git-Funktionen sind aus der aktiven Produktzusammensetzung entfernt. Die aktive Server-/Orchestrierungszusammensetzung konstruiert keine Git-/VCS-/Review-/Clone-/Worktree-/Repositorydienste mehr. Produkt-RPC, MCP und Web bieten diese Funktionen nicht mehr an. Ordner-/Scratch-Starts, gemeinsame Delegation, Dateien, Skripte, Modellzugang und Konversations-Rollback bleiben erhalten. Datei-Restore und alte Git-Workspace-Eingaben scheitern vor Zustandsänderungen. `missing`-Checkpoints erhalten IDs, Reihenfolge und Konversationsverknüpfungen ohne Snapshotdienst. Bereinigung und Startup verändern keine vorhandenen Checkouts, Refs oder Snapshots.

**Paperkite behandelt Projekte als gewöhnliche Ordner.** Die [Dateipolitik](../../integration/t3/server/WorkspaceFilePolicy.ts) nutzt nur `.ignore`-Dateien innerhalb des geöffneten Ordners. `.gitignore`, Git-Index und Git-Konfiguration beeinflussen die Suche nicht. Der Zugriffsschutz für `.git` bleibt erhalten; bestehende Metadaten werden nicht umgeschrieben. Die Suche bleibt asynchron und begrenzt; unlesbare `.ignore`-Dateien führen zum Fehler statt zu ungefilterten Treffern.

Cursor-MCP und Claude-Projektkonfiguration verwenden den geöffneten Ordner. Die Product-Bindung des Cursor-SDK schaltet automatische Git-Erkennung auch bei Vorwärmung und Titelgenerierung ab; Datei-, Rules- und Skill-Funktionen bleiben erhalten. Repositorybezogene Provider-Policies, die ohne Git-Identität nicht durchsetzbar sind, führen zum Fehler statt zu einer Umgehung. Native SDK-Defaults bleiben unverändert. Der gepinnte Patch für das Claude Agent SDK verhindert Worktree-Suche in der lokalen Sitzungshistorie. Prozessstart und ACP-Terminal suchen nicht nach Git oder einem Git-Bash-Installationspfad. Linux, macOS und Windows sind Zielplattformen für das Web-Backend, nicht für eine neue Desktop-Verteilung. Separat installierte Provider-Programme und bewusst ausgeführte Benutzerbefehle liegen außerhalb des Bundle-Nachweises.

Die [Graphprüfung](../../integration/t3/scripts/checkPrGraph.ts) sperrt entfernte Git-/PR-/Issue-/Accountimplementierungen, Hostingpakete und Git-Bibliotheken in den Produktabhängigkeiten. Sie erfasst Server, den eigenen CLI und Web sowie direkte Git-Prozessanfragen; reine Texte oder vollständig entfernte Typimporte gelten nicht als Operationen. Die Graphprüfung ersetzt weder vollständige Pakettypprüfungen noch die native CI-, Build- und Laufzeitabnahme. Fokussierte grüne Tests allein belegen keine erfolgreiche Gesamtabnahme.

Alle vereinbarten Git-Host- und Issue-Integrationen einschließlich Linear sind entfernt; URLs bleiben gewöhnliche Links. Pure SDK-/Historientypen in der unveränderten Grundlage sind keine aktiven Produktfunktionen. Modellzugangsdaten und Cursor-Chat bleiben unabhängig von Cursor Origin erhalten. Nicht unterstützte Host-Daten werden weder importiert noch migriert oder öffentlich ausgegeben. Im ersten Schritt zum Einzelserver sind Peer-/Relay-RPCs sowie Connect-, Pairing- und Environment-Kommandos aus dem Produkt-CLI entfernt. Sessionverwaltung und Browser-Bootstrap sind keine Produkt-Zugangswege mehr. Vorhandene Grants, Sessions und Geheimnisse werden nicht gelöscht oder migriert. Connect-/Pairing-/Peer-HTTP-Endpunkte sowie gehostete Connect-Weboberflächen sind ebenfalls entfernt. `/pair`, `/login`, Pairing-App-Links und OAuth-Freigabeseiten sind nicht mehr Teil des Produkt-Routings. HTTP, WebSocket, Medien und externe MCP-Clients benötigen keine Benutzer-Credentials; Startausgabe und QR-Code nennen direkt die Serveradresse. Der SDK-Deskriptor meldet ausdrücklich `unsafe-no-auth`, keine fingierte authentifizierte Sitzung. Provider-Anmeldungen und interne Agent-Kontexte bleiben getrennt davon. Die Produktzusammensetzung konstruiert keine Connect-/Relay-/Peer-Dienste oder zugehörigen Hintergrundarbeiter mehr. Gespeicherte Remote-Verbindungen werden nicht reaktiviert; Grants, Verbindungsdaten und historische Referenzen werden nicht bereinigt. Vendor, bestehende Daten und Entwicklungsinfrastruktur bleiben unverändert.

**Die vollständige EnvID-Entfernung ist noch nicht als Gesamtprodukt abgenommen.** Der aktuelle Stand hat einen frischen Produktionsbuild und einen fokussierten Chromiumlauf mit dessen eingebettetem Webclient bestanden. Der Browserlauf nutzte den zusammengesetzten Server-Quelleneinstieg, nicht ein eigenständig verteiltes Backend-Binary. Die regulären vollständigen Web-/Server-Pakettypprüfungen laufen inzwischen ohne reguläre Fehler oder Warnungen; bestehende Suggestions bleiben offen. Das ersetzt keine vollständige Produkt-/CI-Abnahme. Frühere Nachweise des Einzelserver-Zwischenstands mit internem Speicher-Namespace ersetzen diese offenen Prüfungen nicht.

Der Produktclient verwendet eine [ID-freie Einzelserver-Laufzeit](../../integration/t3/overrides/packages/client-runtime/src/single-server/) zur geöffneten Origin. Produktverträge und Referenzen enthalten nur die benötigten Projekt-, Thread- und Ressourcen-IDs: keine EnvID, feste Ersatzidentität oder Eintrag-Registry. Thread-URLs bleiben `/threads/<threadId>`; frühere qualifizierte Links und Zwischenablageformate werden nicht lokal umgedeutet. Native SDK-Verträge dürfen außerhalb der Produktwurzeln echte Environment-Referenzen behalten; gemeinsame Algorithmen werden wiederverwendet, nicht durch fingierte SDK-Dienste ersetzt.

Der [Server mit explizitem Datenhome](../../apps/server/src/paperkite/main.ts) öffnet [`<Datenhome>/single-server-v2/userdata/statev2.sqlite`](../../integration/t3/server/ProductStorage.test.ts). Hochgeladene Chatdateien liegen daneben unter `attachments/`. Bewerbungen haben ihre Arbeitsordner in `<Datenhome>/workspaces/`. Allgemeine Chats verwenden `<Datenhome>/single-server-v2/scratch/` und können einen eigenen Unterordner haben. Projekt- und Chatpfade werden absolut gespeichert. Browserentwürfe nutzen den Präfix `paperkite:single-server-v2:`. Die Auswahl der Bewerbung hat den eigenen Schlüssel `paperkite:selected-application`. Die [Wiederherstellungsprobe](../operations/wiederherstellung.md) trennt diese Ablagen.

Die [Vorabprüfung](../../integration/t3/server/Recovery.ts) läuft vor der Serverkonfiguration. Sie vergleicht die verwalteten Pfade mit dem aktuellen Datenhome. Eine [Wiederherstellung mit Inventar](../operations/wiederherstellung.md#einspielen-mit-abbruch-vor-dem-start) setzt einen gestoppten Bestand am gleichen absoluten Pfad voraus. Der Vergleich umfasst die festgelegten Dateien sowie zusätzliche Ordner-, Sitzungs- und Prüfpunktverweise. Bei Erfolg ersetzt eine Bestätigung die Prüfanforderung. Spätere Änderungen und Neustarts lösen keinen neuen Dateivergleich aus. Eine Pfadumschreibung findet nicht statt.

Der eigene SQLite-Einstieg bindet ein frisches Schema ohne EnvID-Spalten und Peer-Tabellen. Er ruft den nativen Bestandsdaten-Initialisierer nicht auf. Alte Datenbanken einschließlich des vorläufigen V1-Produktformats, Einstellungen, Identitätsdateien, Verbindungen, Entwürfe und Browser-Einträge bleiben ungeöffnet und unverändert. Wir übernehmen, erfassen oder bereinigen diese alten Daten nicht. Für externe Provider-Homes bleibt die ursprüngliche administrative Policy verbindlich. Agent-Zugangsdaten, Herkunft und Modusgrenzen bleiben eigenständige Kontrollen.

`pnpm upstream:plan` erstellt inzwischen Drei-Wege-Vorschläge, ohne Quellen oder Pins umzuschreiben. Konflikte und neue Additionskollisionen bleiben sichtbar; ein sauberer Merge ist weiterhin prüfpflichtig. Ein begrenzter Quellkompositionsnachweis mit zwei realen Upstream-Pins sowie Git-Fixtures für saubere und konfliktbehaftete Änderungen liegen vor; siehe [Updateablauf](../operations/upstream.md). Ein vollständiger Build-/Laufzeitwechsel beider Pins ist damit nicht bewiesen.

**Schritt 3 ist noch nicht abgeschlossen.** Der zuvor blockierte Produktionsbuild und ein fokussierter Browsernachweis sind inzwischen erfolgreich. Die Speicherüberschreitung wurde auf Tailwinds Quellsuche eingegrenzt und isoliert reproduziert: Das explizite Ausnehmen generierter Ausgaben und installierter Abhängigkeiten verhindert die Rekursion, ohne Anwendungssourcen auszuschließen. Diese [CSS-Quellgrenze](../../integration/t3/overrides/apps/web/src/index.css) ist Teil der Komposition; React Compiler, Lizenzprüfung und Speicherschutz bleiben aktiv. Vollständige Produkt-CI und Build-/Laufzeitwechsel beider Upstream-Pins bleiben offen; ein Deployment ist nicht erfolgt.
