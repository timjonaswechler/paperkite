# Zuordnung von Bewerbungen und Chats

[Paperkite](architecture.md) nutzt den Verlauf, die Entwürfe und die Panelzustände von T3 Upstream. Für die Navigation sind drei Entscheidungen getrennt zu treffen.

## Welches Projekt gehört zum Gespräch?

Auch eine gültige Unterhaltung kann in der kurzen Threadliste fehlen. Das passiert etwa beim Übergang vom lokalen Entwurf zur ersten gesendeten Nachricht und bei älteren erledigten Gesprächen. Wer die Projekt-ID ausschließlich in der Liste sucht, zeigt in dieser Phase unter Umständen den Bewerbungschat in der Mitte an.

Die [Routenansicht](../../integration/t3/overrides/apps/web/src/components/ThreadRouteView.tsx) gibt der [Arbeitsfläche](../../apps/web/src/paperkite/ApplicationWorkspace.tsx) das Projekt aus derselben Quelle, die das Öffnen des Chats ermöglicht. Erst wenn die Zuordnung feststeht, lässt sich zwischen einem allgemeinen Gespräch und einem [Bewerbungsprojekt](../../integration/t3/overrides/packages/contracts/src/single-server/applications.ts) unterscheiden. Fehlt der Bewerbungseintrag, darf weder die zuletzt geöffnete noch eine andere Bewerbung einspringen.

Ein unbekannter Chat kann bei weiteren vorhandenen Chats zum Start führen und dort die vorherige Auswahl anzeigen ([#36](https://github.com/timjonaswechler/paperkite/issues/36)). Beim [Prüfen des Rückwegs](../operations/abnahme-web.md#zur-richtigen-bewerbung-zurückkehren) deshalb die bearbeitete Bewerbungs-ID und das tatsächliche Ziel nach einer Weiterleitung zusätzlich zum angezeigten Chat prüfen.

## Was passiert mit lokalen Änderungen?

Das [Bearbeitungsformular](https://github.com/timjonaswechler/paperkite/issues/35) gehört zur ID der geöffneten Bewerbung. Beim Wechsel zwischen Chat und Übersicht kann React den [Dokumenteditor](../../apps/web/src/paperkite/documents/ApplicationDocuments.tsx) auch innerhalb derselben Bewerbung neu aufbauen. Der Editor meldet der Arbeitsfläche deshalb, ob sich ein lokaler Entwurf verwerfen lässt. Das umfasst auch die separate Textbearbeitung eines Anschreibens ([#46](https://github.com/timjonaswechler/paperkite/issues/46)).

Die [Navigationssperre](../../apps/web/src/paperkite/useApplicationLeave.ts) hält die bisherige Ansicht bis zur Entscheidung offen. Der Browser kann die Zieladresse während der Rückfrage schon anzeigen. „Weiter bearbeiten“ und Escape stellen den Ausgangseintrag anhand der Differenz der Verlaufsindizes wieder her. Beim aktuellen T3-Pin würde der Router eine abgelehnte Bewegung immer um einen Eintrag vorwärts korrigieren. Das reicht bei Vorwärts oder mehreren Rücksprüngen nicht aus. Beim Aktualisieren von T3 diese Fälle mit echtem Browserverlauf prüfen.

Beim Verwerfen über die Seitenleiste oder das Panel gilt dieselbe Entscheidung auch für den unmittelbar folgenden Routenwechsel. Nur ausdrückliches Speichern schreibt den Entwurf. Die erste Chatnachricht erhält eine eigene Ausnahme, wenn T3 den lokalen Chatentwurf genau dem Zielthread zugeordnet hat. Die neue Chatadresse lässt die laufende Bearbeitung dann unberührt.

## Wo erscheint der Chat?

Ein Bewerbungsprojekt begrenzt die Auswahl von Chats, Entwürfen und Ordnern. Die Arbeitsfläche in der Mitte gehört der Bewerbung. Die zuletzt gewählte Rubrik gilt je Bewerbung, solange die Arbeitsfläche geladen bleibt. Die native Panelanordnung gehört dagegen zum jeweiligen Thread. Auf einem neuen Gerät öffnet ein Gesprächslink den [Assistenten](../../apps/web/src/paperkite/ApplicationPanel.tsx). Eine vorhandene Anordnung oder ein bewusst geschlossenes Panel hat Vorrang.

Ein Tab rechts beschreibt nur den Anzeigeort. [Weitere Bewerbungschats](../../integration/t3/overrides/apps/web/src/components/chat/useSideChat.ts) sind eigenständige Gespräche. Alte Nebenchat-Abzweigungen behalten ihre Herkunft, [Subagenten](../../apps/web/src/paperkite/applicationChatTree.ts) ihren Elternchat. Die serverseitige [Übergabe des Bewerbungskontexts](../../integration/t3/overrides/apps/server/src/orchestration-v2/ProviderTurnStartService.ts) hat eigene Regeln. Ein sichtbarer Tab erteilt keine Berechtigung.

Der zentrale Einstieg `/chats` öffnet noch keinen Entwurf. Für ein neues allgemeines Gespräch verwendet Paperkite die [native Funktion „Kein Projekt“](../../integration/t3/overrides/apps/web/src/hooks/useScratchProject.ts). Auf dem Server gibt es dafür ein [gemeinsames technisches Projekt mit einem Ordner je Gespräch](../../integration/t3/overrides/apps/server/src/project/ManagedProjectFolders.ts). Diese Trennung verhindert, dass die zuletzt aktive Bewerbung den Arbeitsordner bestimmt. Bestehende Gespräche behalten ihr Projekt.

## Was belegt den Zweck?

Ein Gesprächstitel kann sich ändern. Eine geplante Nachricht trägt eine Auftrags-ID, daneben kann dasselbe Gespräch manuelle Nachrichten enthalten. Für die aktuelle Verknüpfung gilt die [Zuordnung des Auftrags](../../integration/t3/overrides/apps/web/src/components/chat/ThreadAutomationsPanel.tsx). Auch eine kopierte [Frage zu einer Vorlage](../../apps/web/src/paperkite/documents/FieldDetectionHelp.tsx) erzeugt keine dauerhafte Verbindung zum Import. Eigene Kategorien für die Verwaltung von Vorlagen und für automatische Ergebnisse brauchen eine verlässliche Verknüpfung mit dem jeweiligen Vorgang.
