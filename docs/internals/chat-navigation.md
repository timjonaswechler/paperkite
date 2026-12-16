# Zuordnung von Bewerbungen und Chats

[Paperkite](architecture.md) nutzt den Verlauf, die Entwürfe und die Panelzustände von T3 Upstream. Für die Navigation sind drei Entscheidungen getrennt zu treffen.

## Welches Projekt gehört zum Gespräch?

Auch eine gültige Unterhaltung kann in der kurzen Threadliste fehlen. Das passiert etwa beim Übergang vom lokalen Entwurf zur ersten gesendeten Nachricht und bei älteren erledigten Gesprächen. Wer die Projekt-ID ausschließlich in der Liste sucht, zeigt in dieser Phase unter Umständen den Bewerbungschat in der Mitte an.

Die [Routenansicht](../../integration/t3/overrides/apps/web/src/components/ThreadRouteView.tsx) gibt der [Arbeitsfläche](../../apps/web/src/paperkite/ApplicationWorkspace.tsx) das Projekt aus derselben Quelle, die das Öffnen des Chats ermöglicht. Erst wenn die Zuordnung feststeht, lässt sich zwischen einem allgemeinen Gespräch und einem [Bewerbungsprojekt](../../integration/t3/overrides/packages/contracts/src/single-server/applications.ts) unterscheiden. Fehlt der Bewerbungseintrag, darf weder die zuletzt geöffnete noch eine andere Bewerbung einspringen.

## Wo erscheint der Chat?

Ein Bewerbungsprojekt begrenzt die Auswahl von Chats, Entwürfen und Ordnern. Die Arbeitsfläche in der Mitte gehört der Bewerbung. Die zuletzt gewählte Rubrik gilt je Bewerbung, solange die Arbeitsfläche geladen bleibt. Die native Panelanordnung gehört dagegen zum jeweiligen Thread. Auf einem neuen Gerät öffnet ein Gesprächslink den [Assistenten](../../apps/web/src/paperkite/ApplicationPanel.tsx). Eine vorhandene Anordnung oder ein bewusst geschlossenes Panel hat Vorrang.

Ein Tab rechts beschreibt nur den Anzeigeort. [Weitere Bewerbungschats](../../integration/t3/overrides/apps/web/src/components/chat/useSideChat.ts) sind eigenständige Gespräche. Alte Nebenchat-Abzweigungen behalten ihre Herkunft, [Subagenten](../../apps/web/src/paperkite/applicationChatTree.ts) ihren Elternchat. Die serverseitige [Übergabe des Bewerbungskontexts](../../integration/t3/overrides/apps/server/src/orchestration-v2/ProviderTurnStartService.ts) hat eigene Regeln. Ein sichtbarer Tab erteilt keine Berechtigung.

Der zentrale Einstieg `/chats` öffnet noch keinen Entwurf. Für ein neues allgemeines Gespräch verwendet Paperkite die [native Funktion „Kein Projekt“](../../integration/t3/overrides/apps/web/src/hooks/useScratchProject.ts). Auf dem Server gibt es dafür ein [gemeinsames technisches Projekt mit einem Ordner je Gespräch](../../integration/t3/overrides/apps/server/src/project/ManagedProjectFolders.ts). Diese Trennung verhindert, dass die zuletzt aktive Bewerbung den Arbeitsordner bestimmt. Bestehende Gespräche behalten ihr Projekt.

## Was belegt den Zweck?

Ein Gesprächstitel kann sich ändern. Eine geplante Nachricht trägt eine Auftrags-ID, daneben kann dasselbe Gespräch manuelle Nachrichten enthalten. Für die aktuelle Verknüpfung gilt die [Zuordnung des Auftrags](../../integration/t3/overrides/apps/web/src/components/chat/ThreadAutomationsPanel.tsx). Auch eine kopierte [Frage zu einer Vorlage](../../apps/web/src/paperkite/documents/FieldDetectionHelp.tsx) erzeugt keine dauerhafte Verbindung zum Import. Eigene Kategorien für die Verwaltung von Vorlagen und für automatische Ergebnisse brauchen eine verlässliche Verknüpfung mit dem jeweiligen Vorgang.
