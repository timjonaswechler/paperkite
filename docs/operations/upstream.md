# T3 aktualisieren und später unabhängig werden

Der Bootstrap prüft den [Kompositionsvertrag](../../integration/t3/composition.json) und erstellt einen lokalen Updateplan. Ein Update erfordert eine bewusste Quelländerung. Der Gitlink unter `vendor/t3/` und `integration/t3/upstream.json` müssen denselben Commit nennen. Im [Entwicklungscheckout](development.md#arbeitsort-und-freigaben) arbeiten und vorher lokale Änderungen im Vendor ausschließen.

## Upstream aktualisieren

1. `pnpm upstream:check` ausführen und Release-/Migrationshinweise des Zielstands lesen.
2. Gitobjekte holen und einen konkreten Zielcommit auswählen, ohne den bisherigen Pin bereits umzustellen:

   ```sh
   git -C vendor/t3 fetch origin main
   pnpm --config.verify-deps-before-run=error upstream:plan <vollständiger-commit-sha>
   ```

   Nicht bloß einen beweglichen Branchnamen als Version speichern. `origin/main` ist ein Auswahlkandidat, kein Releaseversprechen. In einem flachen Repository müssen auch die benötigten alten und neuen Commitobjekte verfügbar sein.

3. Den ausgegebenen Plan unter `.local/upstream-plan-*/plan.json` prüfen. Er vergleicht das bisherige Upstream-Original, unseren Override und das neue Original. `unchanged-upstream` erhält unseren Inhalt. `merge-proposal` ist ein konfliktfrei zusammengeführter Vorschlag und erfordert weiterhin eine fachliche Prüfung. Auch bei einem sauberen Merge die [Hinweise zu ausgelagerten Funktionen](#ausgelagerte-funktionen-prüfen) beachten. Der Befehl meldet mit Exitcode 1, wenn solche Hinweise, Konflikte, Änderungen an ausgeschlossenen Dateien, entfernte Originale, Binärdateien oder Kollisionen mit eigenen Ergänzungen eine Entscheidung erfordern. Bei ungültigen Basispins oder nicht regulären Gitdateien bricht die Planung ab. Der Befehl ändert weder Quellen noch Pins oder Lockfiles. Optional kann nach dem Zielcommit ein Gitobjekt-Repository für einen isolierten Quellvergleich angegeben werden.
4. Erst nach Prüfung die Quelle auf den Zielcommit umstellen (`git -C vendor/t3 checkout --detach <vollständiger-commit-sha>`). Die freigegebenen Vorschläge in unsere Override-Quellen übernehmen und deren Commit-/Hash-Metadaten in `integration/t3/composition.json` aktualisieren. Commit und Beobachtungszeit in `integration/t3/upstream.json` aktualisieren. Bei einer geänderten Upstream-Toolchain `package.json`, `.node-version` und CI-Setup gemeinsam anpassen. Gitlink und Metadaten gemeinsam vormerken: `git add vendor/t3 integration/t3/upstream.json`. Die Komposition verweigert unterschiedliche Pins und ungeprüfte Original-Hashes.
5. Mit `pnpm lock` den Produkt-Lockstand ausdrücklich aktualisieren und `pnpm setup` ausführen. Keine Abhängigkeiten in `vendor/t3/` installieren. Der Pinwechsel erzeugt einen frischen Buildworkspace; eine automatische Übernahme des Merge-Vorschlags erfolgt nicht.
6. `pnpm test`, `pnpm build`, `pnpm check` und die relevanten nativen Integrations-/Browserprüfungen ausführen. Zusätzlich CI auf genau diesem Stand abwarten. Provider-Replay statt ungefragter Modellkosten verwenden.
7. Erst nach separater Freigabe über Migration und Rollout entscheiden. Ein neuer Quellstand darf bestehende T3-Daten nicht ungeprüft öffnen.

Ein fehlgeschlagener Versuch wird nur in diesem Branch zurückgenommen: vorherigen Gitlink und die zugehörigen eigenen Änderungen wiederherstellen, dann neu zusammensetzen. Niemals alte Betriebsbackups über laufende Benutzerdaten zurückspielen.

## Ausgelagerte Funktionen prüfen

Manche T3-Funktionen liegen in Paperkite an einer anderen Stelle. Beispielsweise nutzt die allgemeine Chatliste die gemeinsame Logik in `core/threadInbox.ts`. Eine Änderung an T3s `state/threadInbox.ts` kann diese Logik betreffen, selbst wenn Git am ursprünglichen Pfad alle Änderungen zusammenführen kann.

Der Plan meldet geänderte Originale im Terminal und unter `sourceReviews` in der JSON-Datei. Ein Eintrag kann mehrere Prüfungen enthalten. Bei `review-source` den T3-Unterschied für `upstream` ansehen und für jede angegebene Paperkite-Quelle (`source`) entscheiden, ob die Änderung dort gebraucht wird. Bei `removed-upstream` zuerst klären, wohin die Funktion verschoben wurde oder ob sie entfallen ist. Der Plan führt keine Tests aus.

1. Das beschriebene Verhalten (`scenario`) anhand der genannten Testdatei (`test`) im zusammengesetzten Workspace prüfen. Bei fehlender Abdeckung den Test ergänzen. Den Fix gegebenenfalls in der angegebenen Paperkite-Quelle umsetzen.
2. Nach der Prüfung in [`sourceChecks`](../../integration/t3/composition.json) den neuen SHA-256 des Originals übernehmen. Bei einer Verschiebung auch den Pfad anpassen. Eine entfallene Zuordnung bewusst entfernen. Der separate Prüfwert verhindert, dass ein aktualisierter Override allein die ausgelagerte Funktion freigibt.
3. Nach dem Pinwechsel `pnpm upstream:check` ausführen. Die Prüfung und `pnpm compose` lehnen veraltete Prüfsummen, fehlende Ziele und fehlende Testdateien ab.

Die Zusatzprüfung erfasst nur eingetragene Funktionen. Wer Logik aus T3 auslagert, ergänzt den Originalpfad und dessen SHA-256 am aktuellen Pin in `sourceChecks`. Für jede betroffene Paperkite-Datei den Zielpfad (`target`), den Testpfad und den Prüffall eintragen. Beide Pfade sind relativ zum zusammengesetzten Workspace. Der Plan ermittelt daraus die bearbeitbare Quelldatei im Projekt.

### Den tatsächlich verwendeten Pfad nachweisen

Für den jeweiligen [Bewerbungsablauf](abnahme-web.md) im Webclient oder Server beginnen und dem Aufruf bis zur betroffenen Funktion folgen. Die genannte Testdatei kann einen gemeinsamen Baustein oder die ursprüngliche SDK-Variante prüfen. Den zweiten Weg gezielt auslösen, wenn die Weboberfläche einen anderen Einstieg nutzt. Beispiel für eine Gegenprobe beim Senden ist eine einzelne ausbleibende Antwort bei weiterhin funktionierender Verbindung. Ein erfolgreicher Test nach Socketwechsel beantwortet diese Frage nicht.

Im [eingerichteten Checkout](development.md#einrichten-und-prüfen) nach der Komposition die betroffenen Tests ausführen. Für die Verbindungs-, Chatlisten- und Stoppfälle sind die folgenden Befehle ein Einstieg. Für den sichtbaren Chat und die Warteschlange folgen die [Browserprüfungen](abnahme-web.md#ausgewählte-automatisierte-prüfungen).

```bash
(
  set -e
  cd .build/t3
  pnpm --config.verify-deps-before-run=error --filter @t3tools/web exec vp test run \
    --project unit src/state/operations.test.ts --reporter=verbose
  pnpm --config.verify-deps-before-run=error --filter @t3tools/client-runtime exec vp test run \
    src/single-server/connection.test.ts src/rpc/session.test.ts \
    src/single-server/state/thread-inbox.test.ts src/state/threadHistoryMerge.test.ts src/state/threadWorkflows.test.ts \
    src/single-server/state/thread-visits.test.ts src/single-server/state/thread-search.test.ts
  pnpm --config.verify-deps-before-run=error --filter @t3tools/web exec vp test run \
    --project browser src/components/chat/ThreadVisitWatermark.browser.test.tsx
  pnpm --config.verify-deps-before-run=error --filter @t3tools/web exec vp test run \
    --project browser src/components/ChatView.browser.test.tsx \
    -t 'promotes the queued message only before Stop|keeps the first application send' --reporter=verbose
  pnpm --config.verify-deps-before-run=error --filter t3 exec vp test run \
    src/orchestration-v2/runtimeLayer.test.ts -t 'visited projection|thread opens'
  pnpm --config.verify-deps-before-run=error --filter t3 exec vp test run \
    src/orchestration-v2/SteeringCompletion.integration.test.ts \
    -t 'keeps a queued message queued when promoted|refuses a steer after Stop|queues a plain send behind the stopped queue' \
    --reporter=verbose
)
```

In der Ausgabe die Testnamen und die Zahl der ausgeführten Fälle kontrollieren. Bei einer geänderten Testauswahl den Grund vermerken. Die [CI](../../.github/workflows/ci.yml) führt die Web- und Serversuiten sowie die sieben genannten Testdateien der Client-Laufzeit aus. [#40](https://github.com/timjonaswechler/paperkite/issues/40) ordnet die zusätzlichen Nachweise den betroffenen Nutzerwegen zu.

Für [#41](https://github.com/timjonaswechler/paperkite/issues/41) ruft der Webtest `startThreadTurn` mit der seriellen Warteschlange auf. Die Testuhr trennt die Frist der Nachricht vom Wechsel der Verbindung. Die [Browserprobe](abnahme-web.md#fehlende-chatbestätigung) zählt die tatsächlich gestarteten Läufe. Beim Vergleich mit T3 die [Wiederholung nach Sitzungswechsel](https://github.com/pingdotgg/t3code/commit/31d0c2fb51335ffd52a1d36fb2c1c6f3e4d404ea) und die [Erkennung einer stummen Verbindung](https://github.com/pingdotgg/t3code/commit/0c8e46b0bf1a239db6f1566b0b84ab497bc5e26c) getrennt prüfen. Paperkite behält die Grenze von zwei Wiederholungen und den vorhandenen Verbindungswächter bei.

Für [#42](https://github.com/timjonaswechler/paperkite/issues/42) gehören die T3-Änderungen für [direkte Eingaben](https://github.com/pingdotgg/t3code/commit/9e385083d6255d4f4a94153ed25533f309f0da16) und [wartende Nachrichten](https://github.com/pingdotgg/t3code/commit/9789e3a85fa2ef16e9fc581ea3a296d12c2f1daf) zusammen. Der sichtbare Chat und der Editor für wartende Nachrichten lesen die Projektion unmittelbar. Der Test in `ChatView.browser.test.tsx` verwendet diese Berechnung. Die isolierte Komponentenprobe in `QueuedRunsControl.browser.test.tsx` gibt das Ergebnis vor. Die [Replay-Probe](abnahme-web.md#wartende-nachricht-beim-stoppen) prüft zusätzlich die Reihenfolge am Server.

Für [#43](https://github.com/timjonaswechler/paperkite/issues/43) beim nächsten Update die T3-Korrekturen [Öffnungsfolge](https://github.com/pingdotgg/t3code/commit/8c1f7510270da84da68622af8b9744d7c4b83e11) und [verlorene Bestätigung](https://github.com/pingdotgg/t3code/commit/3e0efbd7e6) vergleichen. Sobald der Pin beide enthält, die Ersetzungen für `orchestrationV2.ts`, `paletteSearch.ts` und dessen Test auf Entfall prüfen. Die Webprobe muss bei schneller Rückkehr zu A auch die dritte Meldung sehen. Der isolierte Clienttest allein erkennt eine noch lebende Registrierung aus der vorigen Ansicht nicht.

Für [#44](https://github.com/timjonaswechler/paperkite/issues/44) die Übernahme von [T3 56d7f8df87](https://github.com/pingdotgg/t3code/commit/56d7f8df87736a095622020e3e90f706c04f08f0) in Client und Server vergleichen. Auch wenn T3 die explizite Projektwahl vor dem Trefferlimit berücksichtigt, bleibt in Paperkite die Einschränkung auf allgemeine Chats ohne manuelle Projektwahl erforderlich. Die [Bereichsprobe](abnahme-web.md#suche-in-der-chatliste) prüft beide Wege.

### Welche Fälle die ausgelagerten Funktionen erreichen

| T3-Original                                            | Gegenprobe in Paperkite                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operations/commands.ts`                               | `operations.test.ts` unterscheidet eine fehlende Antwort bei offener Verbindung vom Sitzungswechsel. Nach Ablauf der Frist muss der nächste Befehl weiterlaufen.                                                                                                                                                                                                                                               |
| `connection/supervisor.ts`                             | `single-server/connection.test.ts` prüft die Verbindungsprüfung nach einem Signal und die erneute Anmeldung laufender Abonnements. Für eine vollständig stumme Verbindung die [Replay-Probe](abnahme-web.md#fehlende-chatbestätigung) verwenden.                                                                                                                                                               |
| `rpc/session.ts`                                       | Der Fall `ends an unanswered write` in `single-server/connection.test.ts` verwendet die Einzelserver-Sitzung und `core/socketSession.ts`. Nur der WebSocket ist nachgebildet. Der offene Schreibaufruf scheitert beim Abbruch. Auf dem Ersatzsocket werden Konfiguration und Probe angefordert, der Schreibaufruf bleibt einmalig. `rpc/session.test.ts` prüft den gemeinsamen Socket zusätzlich über das SDK. |
| `state/threadInbox.ts`                                 | `thread-inbox.test.ts` vergleicht eine Fortsetzung nach einem Hintergrundlauf mit einem regulären Ende und einer Freigabeaufforderung.                                                                                                                                                                                                                                                                         |
| `state/threadHistoryMerge.ts`                          | `threadHistoryMerge.test.ts` prüft überlappende Seiten, Reihenfolge und zwischenzeitlich geänderte Nachrichten. Bei Änderungen zusätzlich im sichtbaren Chat ältere Nachrichten nachladen.                                                                                                                                                                                                                     |
| `state/threadDetail.ts` und `state/threadWorkflows.ts` | Im Chromium-Fall `live stop` ändert sich im offenen Chat nur der Stoppeintrag. `runStopAtom` meldet den betroffenen Lauf, „Jetzt senden“ verschwindet und das Tastenkürzel zieht keine Nachricht vor. Die Warteschlange liest die Projektion direkt. Das ungenutzte `queueWorkflowAtom` ist dafür kein Nachweis.                                                                                               |
| `state/threadCommands.ts`                              | `keeps the first application send` öffnet den gespeicherten Chat neu. Erst die nächste Eingabe darf einen weiteren Versand auslösen. Die Chat-ID muss gleich bleiben.                                                                                                                                                                                                                                          |

## Was automatisch übernommen wird

Die verwendeten unveränderten T3-Module stammen nach dem Pinwechsel aus dem neuen Stand. Kein manuelles Übertragen ihrer Implementierung ist nötig. Ersetzte Dateien bleiben dagegen unsere Wartungsverantwortung. Die Hashprüfung erzwingt deren erneute Prüfung; sie löst Konflikte nicht selbst.

Bewusst entfernte Produktfunktionen können in `removals` aus der Komposition genommen werden. Jeder Eintrag braucht Begründung, Upstream-Commit und Original-SHA-256; Vendor bleibt unverändert. Der Updateplan verlangt bei geänderten Originalen (`review-removal`) oder entfallenen Dateien (`removed-upstream`) eine neue Entscheidung. Das Zurückziehen einer Entfernung stellt die Upstream-Datei wieder her: Aufrufer und Produktgrenzen deshalb gemeinsam prüfen, nicht nur Diagnosen zählen.

Die nötigen Ersetzungen einschließlich Begründung und Original-Hash stehen in [composition.json](../../integration/t3/composition.json). Der begrenzte Quellkompositionsnachweis zwischen `d7ae1e17915c40602e7eb47dce27a6a36167f4c4` und `43a0e74fb97672caed8b92fc38fc832bda4a5628` übernimmt geänderte native Dateien bytegleich und erhält die sieben Overrides. Unabhängige und kollidierende Änderungen am Override werden zusätzlich mit Git-Fixtures geprüft. Das ist kein vollständiger Anwendungsbuild oder Laufzeitvergleich beider Pins und kein Nachweis langfristiger Kompatibilität. Die verbleibenden Abnahmelücken stehen im [Arbeitsstand](../internals/architecture.md#9-arbeitsstand-von-schritt-3).

## Späterer Ausstieg

Vor Archivierung eines eigenen Forks festlegen, welche nativen Teile unverändert übernommen, selbst gepflegt oder ersetzt werden. Fachliche Paperkite-Identitäten und Daten müssen unabhängig von T3-Thread-/Projektidentitäten bleiben. Die tatsächlichen Integrationsgrenzen im Kompositionsvertrag und die Imports der Produktschicht sind der Ausgangspunkt, kein vorsorgliches Ersatzframework.

Gepinnte Quellen und relevante Buildabhängigkeiten müssen weiterhin verfügbar sein, beispielsweise über erhaltene Gitobjekte beziehungsweise ein eigenes Quellarchiv mit Prüfsummen. Lizenzen, Drittlizenzhinweise und Markenbedingungen bleiben gültig. Das Archivieren des Forks ist kein Löschen der Herkunft und kein Ende unserer Wartungspflicht.
