# Entwicklung

Die [Architektur](../internals/architecture.md) legt die technischen Grenzen fest. Der [Arbeitsstand](../../current-work.md) verweist auf den aktuellen Auftrag. Für einen konkreten Nutzerweg gibt es eine [Prüfanleitung mit isolierter Instanz](abnahme-web.md). Voraussetzung sind Git, die in `package.json` festgelegte isolierte Node-/pnpm-Toolchain und genügend Platz für T3 und seine Abhängigkeiten. Host-/Dienst-Node nicht ersetzen.

## Arbeitsort und Freigaben

Entwicklung, Abhängigkeitsoperationen, lokale Prüfungen und Builds erfolgen im freigegebenen Entwicklungscheckout auf dem MacBook oder auf `beast`. Frühere Anleitungen nennen das Verzeichnis `paperkite-upstream-core`. Den Projektstamm des aktuellen Checkouts mit `git rev-parse --show-toplevel` ermitteln. Prüfungen und Builds nur im jeweils ausdrücklich freigegebenen Umfang starten.

Beim Rechnerwechsel den gewünschten Commit und den Vendor-Pin prüfen. `.build/`, `node_modules/`, lokale Toolchains und Laufzeitdaten nicht kopieren; Toolchain und Abhängigkeiten auf dem Ziel isoliert neu einrichten. Benötigte Prüfunterlagen separat ohne Zugangsdaten übertragen und ihre früheren Ergebnisse als historische Nachweise behandeln. Ein Checkpoint-Commit ist keine Build- oder Produktabnahme.

`srv` ist ausschließlich für späteren Betrieb und Deployment vorgesehen. Dort keine Quelländerungen, Abhängigkeitsoperationen, Prüfungen, Builds, Bereinigung oder Synchronisierung ausführen. Ein Transfer Linux-kompatibler Release-Artefakte und deren Deployment benötigen eine separate ausdrückliche Freigabe; dieser Entwicklungsablauf erteilt sie nicht. Die bestehenden CI-Gates bleiben unverändert.

## Einrichten und prüfen

1. Gepinnte Quelle holen: `git submodule update --init vendor/t3`. Nicht rekursiv zusätzliche Referenzrepositories initialisieren.
2. `pnpm setup` ausführen. Das prüft den Pin, erzeugt `.build/t3/` und installiert dort die Web-/Server-/Scripts-Abhängigkeiten mit dem versionierten `integration/t3/product-lock.yaml`, abgeleitet von T3s Lockfile. Niemals in `vendor/t3/` installieren.
3. `pnpm test` prüft die bootstrapfähige Komposition ohne Abhängigkeiten.
4. `pnpm build` baut Web und Server mit den nativen T3-Skripten. Dabei entstehen die Routertypen. Anschließend prüft `pnpm check:backend-bundle` die erzeugten Servermodule und Worker auf bekannte Git-Prozessaufrufe, auch in mitgebündelten SDKs. Der Check lässt sich separat gegen den vorhandenen Build ausführen und ersetzt keine Laufzeitprüfung.
5. `pnpm check` prüft eigene Quellen mit T3s Formatter/Linter sowie Webclient, Server, Scripts und eigene Pakete mit dem Effect-Typprüfer. Zusätzlich laufen die gezielten Importgraph-Tests sowie die Git-/Provider-Import- und Abhängigkeitsprüfung. Ohne vorherigen Build können die neuen Routentypen fehlen.
6. `pnpm upstream:check` prüft den unveränderten Vendor-Baum, die Toolchain und die Komposition einschließlich der [Zuordnungen ausgelagerter Funktionen](upstream.md#ausgelagerte-funktionen-prüfen).

`pnpm compose` aktualisiert nur den generierten Workspace. Vor jedem Produktbefehl erfolgt die Zusammensetzung erneut. Nach Änderungen während eines laufenden Devservers `pnpm compose` separat ausführen; ein eigener Watcher ist noch nicht implementiert. Unveränderte Overlay-Dateien und der unveränderte Produkt-Lockstand werden nicht neu geschrieben, damit ihre Zeitstempel bestehende Werkzeugzustände nicht unnötig invalidieren. Niemals Änderungen in `.build/t3/` als fertige Arbeit betrachten.

Der generierte Workspace `.build/t3/` ist im Git-Checkout von Paperkite ignoriert. T3s `vp run check:changed` setzt für die Prüfung geänderter Pfade einen eigenen Git-Baum voraus. Ein Abbruch bei `git ls-files` ist kein Prüfergebnis. Die oben beschriebenen Paperkite-Prüfungen im Projektstamm und die zum Fall passenden Tests in der Komposition gesondert ausführen und die Ergebnisse getrennt festhalten.

Bootstrap-Aufrufe von pnpm verwenden [`--config.verify-deps-before-run=error`](https://pnpm.io/settings/build#verifydepsbeforerun): Ist der Abhängigkeitsstand nicht aktuell oder nicht prüfbar, bricht der Aufruf ab, statt automatisch zu installieren. Die Validierung bleibt aktiv. Abhängigkeiten nur über den ausdrücklich freigegebenen Einrichtungsschritt aktualisieren; `pnpm setup` bleibt mit `--frozen-lockfile` auf die vorgesehenen Workspace-Pakete gefiltert.

## Commits und Hook

`pnpm setup` richtet den versionierten Hook unter `tooling/hooks/pre-commit` ein und stellt diese Anbindung nach dem nativen Installationsschritt wieder her, auch wenn dieser fehlschlägt. Bei bereits eingerichteten Abhängigkeiten genügt `pnpm hooks:install` mit der gepinnten isolierten Toolchain. Git speichert die lokalen Node-/pnpm-Pfade; auf einem anderen Rechner die Einrichtung erneut ausführen. Eigene abweichende Hook-Konfigurationen werden nicht überschrieben.

Der Hook verlangt, dass nicht ignorierte Arbeitsdateien vollständig dem Index entsprechen; ungestagte und unversionierte Eingaben werden vor der Komposition abgewiesen. Er verwendet weder Stash noch automatische Quellkorrekturen. `pnpm check:staged` führt denselben Ablauf manuell aus: Komposition, Formatprüfung und striktes Linting der betroffenen Zielkopien sowie nicht eingebundener Originalquellen. Kompositionsänderungen prüfen alle eigenen Zielkopien. Code-/Manifeständerungen und Code-Löschungen lösen zusätzlich `pnpm check:knip` aus. Fehlende Abhängigkeiten oder Prüffehler blockieren den Commit.

`pnpm check:knip` verwendet den installierten nativen Knip, dessen Regeln und Schema-Präprozessor. Die Konfiguration wird aus der tatsächlichen Web-/Server-/Scripts-Abhängigkeitsmenge und dem Kompositionsvertrag abgeleitet; die eigenen Server-, CLI- und Proof-Einstiege sowie der eingebundene Bootstrap sind registriert. Nicht zum Produkt gehörende Desktop-/Mobile-/Marketing-/Infrastruktur-Workspaces werden nicht als Produkteinstiege geladen.

Unveränderte T3-Dateien bleiben im Import- und Abhängigkeitsgraphen. Ihre eigenen Unused-Code-Meldungen sind nicht Gegenstand der Produktprüfung; diese Abgrenzung gilt nur für nachweislich bytegleiche, nicht überschriebene Quellen des Pins. Eigene Ergänzungen und Overrides bleiben prüfpflichtig, auch wenn Knip sie für ungenutzt hält. Unerwartete Änderungen oder nicht erklärte fehlende Abhängigkeitsquellen führen zum Fehler. Der erzeugte Routerbaum bleibt ebenfalls prüfpflichtig. Der unveränderte native Gesamtmonorepo-Befehl bleibt in `.build/t3/` verfügbar, ist aber keine passende Produktkonfiguration.

Ein erfolgreicher Hook ersetzt weder Build noch vollständige Typprüfungen oder Produktabnahme.

## Starten

Auf `/` entscheidet der Serverstand, ob Paperkite die [Ersteinrichtung](../user/dokumente.md#die-erste-bewerbung-anlegen) anbietet. `/api/paperkite/setup` liefert den Zustand der Installation und Merkmale der bereits gespeicherten Angaben. Persönliche Feldwerte und Dateien bleiben in den jeweiligen Fachdaten. `/welcome` öffnet die Einrichtung ausdrücklich, `/welcome#agents` die optionale Einrichtung von Agenten und Projekten. Allgemeine Chats haben den eigenen Bereich `/chats`. Die [Zuordnung von Bewerbungen und Chats](../internals/chat-navigation.md) erläutert, was bei einem direkten Gesprächslink passiert.

Nach dem Webbuild starten `pnpm dev` und `pnpm start` den eigenen Server-Einstieg mit `<checkout>/.local/t3/` als Datenhome, deaktiviertem Seeding und Loopback-Bindung. Beide bedienen derzeit die gebauten Webdateien; sie starten keinen Vite-HMR-Server. Der Standardport ist `14773`, ein anderer Port kann mit `--port <port>` angegeben werden. Vorhandene T3-/Vite-Verbindungsvariablen werden nicht übernommen. Es werden keine bestehenden Paperkite-/T3-Daten oder Zugangsdaten kopiert und kein Sharing automatisch eingerichtet.

Der Server hat keine Benutzer-Authentifizierung: Adresse öffnen, ohne Login, Auth-Cookie oder Starttoken. Jeder mit Netzwerkzugriff hat Operatorrechte; Loopback bleibt die Voreinstellung. Fremde Browser-Origins werden abgewiesen, ersetzen aber keine sichere Netzgrenze. Eine administrative Policy, die offenen Betrieb verbietet, führt zum Startfehler statt zu einer Umgehung.

Die Hilfsseite `/paperkite` enthält nur den Rückweg in die Oberfläche. Das Standardprofil `proof` richtet den kostenlosen nativen Replayprovider ein und beschränkt Provider-Treiber auf `acpRegistry`. Settlement bleibt einschließlich Worker und Oberfläche auch im Proof-Profil erhalten. Die frühere testweise Funktionssperre ist keine Produktanforderung. Die Einrichtung startet keine automatische Modellrunde.

`pnpm proof` startet je einen kurzlebigen Server mit den Profilen `proof` und `native` in getrennten temporären Datenhomes unter `.local/`. Es prüft HTTP und WebSocket ohne Credentials, fehlende Auth-/OAuth-Endpunkte, abgewiesene fremde Browser-Origins, das Fehlen der Git-/Forge-/Issue-/Clone-/Worktree-Methoden im Produkt-RPC-Vertrag, verbleibende PR-HTTP-/Linkbefehls-Sperren, 404-Antworten für entfernte Pairing-/Connect-/Peer-HTTP-Endpunkte, abwesende Peer-/Relay-RPCs und abgewiesene entfernte CLI-Kommandos, abgewiesene Schreibzugriffe auf nicht unterstützte Host-Zugangsdaten, den zugangsdatenfreien Projekt-/Thread-CLI, Scratch-Ordner, zwei abgeschlossene Replayrunden ohne Snapshots/versteckte Git-Refs und die native Side-Chat-Verknüpfung. Vor dem Git-Testfixture öffnet der Nachweis einen gewöhnlichen Ordner und prüft Dateierstellung und `.ignore`-Filter über RPC. Nach spätestens 60 Sekunden werden eigene Prozesse und temporäre Daten über den Scope bereinigt. Beide Instanzen müssen gespeicherte Connect-Konfiguration unverändert lassen, ohne sie zu reaktivieren; nur die Proof-Instanz führt kostenlose Replayrunden aus. Der Befehl ersetzt keinen visuellen Browsernachweis.

`pnpm check:pr-graph` prüft trotz seines historischen Namens die lokalen Server-/CLI-/Web-Importgraphen auf entfernte Git-/VCS-/Clone-/Worktree-/PR-/Issue-/Accountimplementierungen, konkrete Connect-/Relay-/Peer-Dienste, Cloud-Login-Oberflächen, den alten Multi-Environment-Katalogzustand, native Bestandsdaten-Initialisierer und EnvID-Tabellendefinitionen sowie alle ausgeschlossenen Hostingpakete. pnpm ermittelt zusätzlich die transitiven Workspace-Kanten und direkten externen Abhängigkeiten; auch Git-Bibliotheken und der Git-basierte native Finder sind verboten. Fehlende Produktwurzeln, ungültige Paketmanagerdaten und fehlgeschlagene Aufrufe führen zum Fehler. Die Quellprüfung folgt dynamischen und Worker-URL-Imports sowie den tatsächlichen Paketexporten aller erreichten Workspace-Pakete; eine Paketgrenze verbirgt keine lokale Quelle. Sie schreibt keine Produktartefakte und führt keine React-Transformationen aus. Drittanbieterpakete bleiben externe Kanten: Ihre Import- und Abhängigkeitsnamen werden geprüft, nicht ihr vollständiger innerer Quellgraph. Wiederverwendete generische Markdown-/Dokument-Primitives sowie zur Laufzeit vollständig entfernte `import type`-Deklarationen bleiben zulässig. Diagnosepfade zeigen, welcher Produkteinstieg eine verbotene Quelle erreicht; zusätzlich werden direkte Git-Prozessanfragen im emittierten lokalen Programm geprüft. Die schnelle Prüfung ersetzt keinen Produktionsbuild.

Die Dateisuche nutzt nur ordnerlokale `.ignore`-Regeln. Ausschlüsse aus `.gitignore`, Git-Konfiguration oder Git-Index werden nicht übernommen. Benötigte Ausschlussmuster ausdrücklich in `.ignore` eintragen; es gibt keine automatische Migration. Native Desktop-/Archivwerkzeuge, die den entfernten Finder voraussetzen, bleiben ausdrücklich nicht unterstützt; ihre Fehler werden nicht als erfolgreicher Build kaschiert.

Verwaltete Geräte, Simulatoren/Emulatoren, SSH-Gerätehosts und Simlock-Pools gehören nicht zum Web-/Einzelserverprodukt. Es werden dafür keine Dienste oder Hub-Proxys gestartet; Geräte-Settings und -RPCs sind nicht verfügbar. Das betrifft weder administrativen SSH-Zugang noch normale Terminalbefehle, Browser-Preview oder Audioeingaben.

Prozesse nur im eigenen Terminal starten und kontrolliert beenden. Keine bestehenden Dienste stoppen, keine gemeinsame Datenbank verwenden und keine Entwicklungsdaten zurück in den Altbestand kopieren. `.local/` bleibt unabhängig vom verwerfbaren Buildverzeichnis erhalten.

## Prüfungen im Detail

Fokussierte native Tests nach `pnpm compose` und ausdrücklicher Freigabe aus `.build/t3/` starten, beispielsweise für den Core-Test:

```sh
pnpm --config.verify-deps-before-run=error --filter @paperkite/core exec vp test run --config ../../vite.config.ts --dir . src/RuntimePolicy.test.ts
```

Der äußere pnpm-Filter wählt das Paket und dessen Arbeitsverzeichnis. Für Server- beziehungsweise Webtests `--filter t3` beziehungsweise `--filter @t3tools/web` und die passenden nativen Testargumente verwenden; bei reinen Web-Unit-Tests ausdrücklich `vp test run --project unit <Dateien>` wählen, damit keine Browserprojekte vorbereitet werden. Ein Filter hinter `exec vp` begrenzt nicht pnpm selbst. Der Fehlermodus verhindert eine implizite Installation und lässt Abhängigkeitsprobleme als Fehler sichtbar werden.

Wenn die Sammelausgabe eines Typprüflaufs die Abbruchursache nicht zeigt, den Paket-Checker direkt aus `.build/t3/` ausführen und seinen Exitcode sowie die vollständige Datei prüfen:

```sh
pnpm --config.verify-deps-before-run=error --filter t3 exec effect-tsgo tsrs --noEmit --pretty false > ../../.local/logs/server-typecheck-full.log 2>&1
```

Eine Liste von Suggestions belegt weder einen fehlgeschlagenen Checker noch die Abwesenheit regulärer Fehler. Der direkte Lauf dient der Diagnose und ersetzt oder verändert `pnpm check` nicht.

Die Tests folgen [T3s Testregeln](../../vendor/t3/docs/internals/15_testing.md). Die Root-Pipeline führt weiterhin die vollständigen Web-/Server-Suiten aus, einschließlich Chromiumtests; lokal keine unaufgeforderten Vollsuiten starten.

Der Formatter prüft generierte Kopien unserer Quellen. Bei Formatierung über stdin aus `.build/t3/` den tatsächlichen Zielpfad als getrenntes Argumentpaar `--stdin-filepath <Zielpfad>` übergeben; der Quellpfad außerhalb des generierten Workspace ist nicht derselbe Konfigurationskontext. Korrekturen anschließend in die zugehörigen Originalquellen übernehmen und erneut zusammensetzen; Änderungen nur am Buildoutput verschwinden. Bei geänderten Abhängigkeiten `pnpm lock` ausführen und den aktualisierten Produkt-Lockstand gemeinsam mit den Paketänderungen prüfen und versionieren; die normale Einrichtung verwendet weiterhin `--frozen-lockfile`.

Die GraphQL-Generatoren für ausgeschlossene Forge-, Issue-Tracker- und Simulatorfunktionen gehören nicht zu den Produktprüfungen. Für Knip verwenden Hook und CI denselben Produktbefehl. Der Quality-Job installiert weiterhin den vollständigen nativen Workspace für seine übrigen Prüfungen; die normale lokale Einrichtung bleibt gefiltert.

CI trennt den Rootcheckout ohne persistierte Credentials von der [öffentlichen, nicht rekursiven Vendorbeschaffung](../../tooling/ci-vendor/action.yml). Deren Postschritt deinitialisiert den temporären Vendorcheckout vor dem Root-Postcleanup: Die gepinnte Checkout-Action läuft auch bei `submodules: false` rekursiv durch Authbereinigung, die mit T3s eingebetteten Referenz-Gitlinks nicht kompatibel ist. Lokale bestehende Vendorcheckouts werden dafür nicht verändert. Ein noch nicht gelaufener CI-Job ist keine bestandene Prüfung. Desktop-/Mobile-Releases und Deployment werden nicht durch diese Pipeline freigegeben.

### Web-Übersetzungskataloge

`pnpm check:i18n` setzt das Produkt erneut zusammen und führt den nativen Katalogcheck für Web aus, einschließlich der unveränderten Quellincludes für `packages/client-runtime` und `packages/shared`. CI verwendet denselben Befehl und prüft zusätzlich die Katalogregressionen. Fehlende, veraltete oder vom Sourcewert abweichende English-Einträge sowie abweichende Locale-Keys bleiben Fehler. Paperkite baut Web/Server; Mobile-/Desktop-Appkataloge sind kein Produktfreigabegate. Der unveränderte all-App-Checker im Vendor bleibt Upstream-Wartungsreferenz, nicht Paperkites Produktprüfung.

Nach Copyänderungen `pnpm compose` ausführen und in `.build/t3/apps/web/` regulär `pnpm --config.verify-deps-before-run=error exec vp run i18n:generate` starten. Dieser native Weg arbeitet lokal, ohne GT-Anmeldung oder Translation-API. Die generierten Webkataloge anschließend in die [eigenen Katalogquellen](../../integration/t3/overrides/apps/web/src/i18n/translations/) übernehmen; die [Komposition](../../integration/t3/composition.json) bindet sie mit Original-SHAs an den Pin. `en.json` nicht manuell bearbeiten. Mit `pnpm check:i18n` die übernommenen Quellen prüfen, nicht nur den Generatoroutput.

Der Generator erhält Übersetzungen weiter vorhandener Keys und setzt neue Keys zunächst auf English, einschließlich nativer Variablen-/Plural-/JSX-Strukturen. Diese Fallbacks sind keine fertigen Übersetzungen; vor einer Übersetzungsfreigabe menschlich prüfen. Die Produktkataloge enthalten solche noch ungeprüften English-Fallbacks; lokale Regeneration ist keine professionelle Übersetzungsfreigabe und ergänzt keine Sprache. Die [nativen i18n-Regeln](../../vendor/t3/docs/internals/14_i18n.md) gelten weiterhin.
