# Wie Profil und Lebenslaufvorlagen zusammenspielen könnten

**Diskussionsentwurf.** Die folgenden Abläufe sind ein Vorschlag. Das heutige Verhalten beschreibt die [Anleitung zu Dokumenten](../user/dokumente.md).

**Prototyp auf dem Entwicklungsbranch.** Unter **Mein Profil → Lebenslauf → Lebenslauf mit Beispieldaten gestalten** oder direkt unter `/cv-builder` kannst du den fiktiven Lebenslauf von Lea Berger bearbeiten. Klicke im Lebenslauf auf einen Satz, um seinen Wortlaut für die Bewerbung zu ändern. Über die Satzanzahl öffnest du die Checkliste einer Station. Mit den Pfeilen sortierst du die ausgewählten Einträge je Vorlage.

In **Kompakt** gehört der Satz zum Kundenportal zum Absatz von Nordlicht. In **Projektfokus** kannst du das Projekt unabhängig davon als eigenen Eintrag auswählen. Beide Vorlagen verwenden denselben Wortlaut. Die gemeinsamen Ausgangstexte bearbeitest du im **Beispielprofil**. Mit **Rückgängig** kannst du Änderungen zurücknehmen. **Vorschau** und **Lebenslauf drucken** zeigen nur die ausgewählten Inhalte der aktuellen Vorlage.

Der Prototyp enthält zwei fest gestaltete Beispiele und kennt die Beziehung zwischen Nordlicht und dem Kundenportal. Er liest und speichert keine echten Profildaten. Beim Verlassen der Seite endet die Übung. Die Übertragung auf importierte Vorlagen, die automatische Aufteilung von Texten und die Prüfung geänderter Fassungen sind weiter offen.

Heute kennt das Profil für wiederholbare Einträge die drei Bereiche Berufserfahrung, Ausbildung und Kenntnisse. Beim Vorlagenwechsel werden Angaben mit derselben Quelle oder demselben Freitextnamen übernommen. Die Position eines Eintrags in einer Liste kann dabei entscheiden, in welchem Platzhalter er landet. Das ist bei zwei Vorlagen mit unterschiedlichen Abschnitten zu wenig.

## Ein Profil, zwei Lebensläufe

Eine Bewerberin hat im Profil zwei Stellen, ein Projekt und mehrere Kenntnisse hinterlegt. Für dieselbe Bewerbung probiert sie zwei Vorlagen aus. Sie hat Nordlicht, das zugehörige Projekt „Kundenportal“, Excel und Englisch ausgewählt. Die frühere Stelle bei Westend lässt sie bewusst weg.

| Angabe       | Vorlage „Kompakt“                                                                        | Vorlage „Projektfokus“                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Reihenfolge  | Berufserfahrung, Kenntnisse                                                              | Ausgewählte Projekte, Berufserfahrung, Werkzeuge, Sprachen                                              |
| Nordlicht    | Zeitraum, Position, Arbeitgeber und ein kurzer Absatz                                    | Position und Arbeitgeber, danach ausgewählte Aufgaben als Stichpunkte                                   |
| Kundenportal | Kein Projektabschnitt. Die Bewerberin kann das Projekt im Absatz bei Nordlicht erwähnen. | Eigener Eintrag unter „Ausgewählte Projekte“. Für das noch fehlende Ergebnis erscheint ein Eingabefeld. |
| Excel        | Text in einer Liste                                                                      | „Excel“ und eine Bewertung auf einer Skala von 0 bis 5 Sternen                                          |
| Englisch     | Zusammen mit Excel unter „Kenntnisse“                                                    | Eigener Abschnitt „Sprachen“ mit dem Niveau B2                                                          |

Beim Wechsel zu „Projektfokus“ sieht die Bewerberin, welche Angaben fehlen und welche Formulierungen sie prüfen sollte. Ein erneuter Wechsel zu „Kompakt“ erhält die Projektdetails und die Bewertung. Ein Projekt wird nur auf ausdrückliche Auswahl in einen anderen Abschnitt übernommen.

## Auswahl und Platzierung getrennt speichern

Im PDF von „Kompakt“ fehlen zunächst Westend und das Kundenportal. Der Grund entscheidet, was beim Wechsel passieren soll.

- **Westend ist für diese Bewerbung abgewählt.** Auch wenn die nächste Vorlage Platz bietet, bleibt die Stelle draußen. Sie lässt sich über „Aus Profil hinzufügen“ wieder auswählen.
- **Das Kundenportal ist ausgewählt, hat aber noch keinen Platz.** Paperkite bietet „Bei Nordlicht einfügen“ an, wenn die Station ausgewählt ist und der Absatz den Zusatz aufnehmen kann. Mit „Nur in dieser Vorlage auslassen“ bleibt das Projekt für „Projektfokus“ ausgewählt. Dort erscheint es im eigenen Projektabschnitt.

Die Bewerbung merkt sich die ausgewählten Einträge und Aussagen unabhängig vom Layout. Für jede verwendete Vorlagenversion merkt sie sich zusätzlich die Platzierung, die Reihenfolge je Abschnitt und bewusste Auslassungen. Beim Zurückwechseln gilt die aktuelle Auswahl. Frühere Platzierungen werden nur verwendet, solange sie noch passen. Wurde Nordlicht inzwischen abgewählt, braucht das weiterhin ausgewählte Kundenportal in „Kompakt“ wieder eine Entscheidung. Keine frühere Platzierung darf Nordlicht zurückholen.

Das lässt sich direkt neben der Vorschau bedienen. Wer unter „Sprachen“ Englisch aus dem Profil hinzufügt, wählt es damit für die Bewerbung aus und platziert es in einem Schritt. Nur wenn beides auseinanderfällt, muss die Oberfläche den Unterschied zeigen.

## Eine Station, mehrere Darstellungen

Im Profil gibt es die Station „Produktdesignerin bei Nordlicht“ genau einmal. Die Bewerberin hat zwei Aufgaben als kurze Sätze erfasst. Jeder Satz kann einzeln ausgewählt werden.

**Als Absatz in „Kompakt“**

> Ich führte Interviews mit Kunden durch. Ich testete Prototypen mit dem Supportteam.

**Als Liste in „Projektfokus“**

- Ich führte Interviews mit Kunden durch.
- Ich testete Prototypen mit dem Supportteam.

Hier reicht es, dieselben Sätze als Absatz oder als einzelne Listenpunkte auszugeben. Die Vorlage legt die Darstellung fest. Die Bewerbung bestimmt, welche Aussagen in welcher Reihenfolge erscheinen. Ausgeblendete Aussagen und Hintergrundnotizen bleiben bei einem Wechsel aus dem PDF heraus.

### Wann braucht es eine eigene Formulierung?

Ein Absatz wie „Ich erprobte die Entwürfe im Austausch mit Kunden und Support“ fasst beide Aufgaben zusammen. Daraus lassen sich die ursprünglichen Einzelheiten nicht zuverlässig zurückgewinnen. Deshalb greift Paperkite bei jedem Layoutwechsel auf die ausgewählten Aussagen der Station zurück. Der zuletzt ausgegebene Absatz ist dafür keine verlässliche Quelle.

Wer nur eine Vorlage verwendet, kann mit einem vorhandenen Absatz beginnen. Braucht eine weitere Vorlage erstmals einzelne Stichpunkte, zeigt Paperkite den Originaltext neben einem bearbeitbaren Vorschlag. Die Bewerberin kann die Aufteilung bestätigen oder korrigieren. Der ursprüngliche Wortlaut bleibt erhalten.

Unter **Mein Profil → Nordlicht** sieht die Bewerberin die vorhandenen Fassungen, etwa „Kurztext“ und „Aufgaben als Liste“. Eine dritte Vorlage, die ebenfalls eine Aufgabenliste verlangt, kann dieselbe Liste verwenden. Im Bewerbungsentwurf hat die für diese Stelle angepasste Formulierung Vorrang. Erst mit **Ins Profil übernehmen** wird sie für andere Bewerbungen verfügbar.

Jede eigene Formulierung bleibt mit den Aussagen verbunden, die sie zusammenfasst. Ändert sich eine davon oder fällt sie aus der Auswahl, markiert Paperkite die betroffene Fassung zur Prüfung. So kann ein alter Absatz keine abgewählte Aufgabe unbemerkt wieder einführen. Beim Zurückwechseln steht der eigene Text erneut zur Verfügung.

### Zwei Abschnitte mit derselben Überschrift

Eine Vorlage kann „Berufserfahrung“ zweimal enthalten. Beim Einrichten bekommt jedes Vorkommen eine eigene Zuordnung. Der erste Block kann alle Stationen als einzeilige Übersicht zeigen, der zweite nur ausgewählte Stationen mit ihren Aufgaben. Beide Blöcke können auf Nordlicht verweisen. Eine Änderung am Arbeitgeber gilt damit für beide Stellen im Entwurf. Die Auswahl der Aufgaben im zweiten Block bleibt unabhängig.

Für den Wechsel zwischen Vorlagen zählt, welche Station, welche Aussagen und welcher Zweck gemeint sind. Gleichlautende Überschriften oder die Position auf der Seite reichen dafür nicht aus. Ist die Zuordnung mehrdeutig, zeigt Paperkite die betroffenen Blöcke in der Vorschau zur Auswahl.

## Wer bestimmt was?

- **Mein Profil** hält wiederverwendbare Fakten zusammen. Eine Station kann beispielsweise Zeitraum, Position, Arbeitgeber, Aufgaben, Hintergrundnotizen und einen Bezug zu einem Zeugnis haben. Ihre Identität bleibt auch bei einer Umbenennung erhalten. Importierter Freitext bleibt im Original verfügbar. Das Profil kann ohne Vorlage begonnen werden.
- **Eine Vorlagenversion** legt fest, welche Abschnitte an welchen Stellen stehen, welche davon Einträge wiederholen, welche Angaben benötigt werden und wie sie erscheinen. Beim Import ordnet der Nutzer die Felder einmal zu. „Werkzeuge“ und „Kenntnisse“ können dieselbe Quelle verwenden. Zwei unterschiedlich betitelte Abschnitte können auch verschiedene Auswahlen derselben Quelle zeigen. Eine Überschrift allein genügt also nicht als Zuordnung.
- **Eine Bewerbung** hält die Auswahl und die für diese Stelle angepassten Texte fest. Neue Angaben gelten zunächst für diese Bewerbung. Eine ausdrückliche Übernahme macht sie im Profil wiederverwendbar. Gespeicherte Fassungen und erstellte Pakete bleiben bei späteren Profiländerungen stabil.

Beim Einrichten einer Vorlage wird einmal festgelegt, welche Art von Einträgen ein Abschnitt aufnehmen kann. „Kenntnisse“ kann Werkzeuge und Sprachen gemeinsam enthalten. Ein anderer Lebenslauf kann beide getrennt ausgeben. Die Bezeichnung des Abschnitts bleibt frei. Für einen bisher unbekannten Abschnitt wie „Engagement“ lässt sich eine vorhandene Quelle wählen oder eine neue Gruppe im Profil anlegen. Ein reines Textfeld genügt, solange es keine weiteren Angaben braucht. Ein neues Feld wie „Vereinsrolle“ wird erst dort abgefragt, wo es gebraucht wird.

Im Profil dient die Sortierung der Übersicht. Bei der Einrichtung der Vorlage lässt sich für jeden Abschnitt eine Vorgabe wählen, etwa „neueste zuerst“ für Stellen oder „manuell“ für Projekte. Eine zeitliche Sortierung setzt verlässliche Datumsfelder voraus. Die Reihenfolge der Abschnitte folgt der Quelldatei. Bei einem festen Layout erfordert das Verschieben eines ganzen Abschnitts eine geänderte Vorlage.

## Was sieht der Nutzer beim Wechsel?

Neben der PDF-Vorschau zeigt Paperkite die Abschnitte in der Reihenfolge der neuen Vorlage. Vor dem Übernehmen kann der Nutzer die Auswahl und fehlende Werte prüfen oder zum unveränderten Entwurf zurückkehren.

| Fall                                                        | Vorgeschlagenes Verhalten                                                                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Die neue Vorlage kann eine Angabe übernehmen.               | Vorhandene Anpassungen der Bewerbung behalten. Fehlende Angaben aus dem Profil anbieten.                                                                                                               |
| Die Vorlage hat keinen Platz für einen bisherigen Eintrag.  | Unter „In dieser Vorlage nicht verwendet“ zeigen. Für einen späteren Wechsel erhalten. Eine alternative Zuordnung anbieten, wenn sie fachlich passt.                                                   |
| Die Vorlage verlangt eine Angabe, die im Profil fehlt.      | Am konkreten Feld nachfragen. Bei optionalen Angaben Auslassen anbieten. Erforderliche Angaben vor dem endgültigen PDF klären. Beispielwerte aus der Datei nie unbemerkt als Bewerberdaten übernehmen. |
| Ein leerer Abschnitt lässt sich technisch nicht ausblenden. | In der Vorschau zeigen und eine Änderung der Vorlage anbieten. Keine automatische Entfernung eines unbekannten Layoutblocks versprechen.                                                               |
| Mehr Einträge als Platz vorhanden                           | Wiederholbare Blöcke nutzen. Bei festem Platz eine Auswahl verlangen und Umbrüche in der Vorschau prüfen. Kein stilles Abschneiden.                                                                    |

## Bewertungen

Eine Bewertung gehört zur einzelnen Kenntnis. Sie kann fehlen. Wenn sie vorliegt, bleiben **Wert, Untergrenze, Obergrenze und Schrittweite** erhalten. Null ist ein gültiger Wert, sofern die Skala ihn zulässt. „Excel“ ohne Bewertung ist eine vollständige Angabe für eine reine Textliste.

Die Vorlage bestimmt die Darstellung und die zulässige Zielskala. Vier von fünf Sternen können als „4/5“ erscheinen. Eine Übertragung von 0–5 auf 0–10 kann „8/10“ vorschlagen, wenn die Skalen dasselbe bedeuten. Bei 1–5, anderen Stufen, Rundung oder abweichender Bedeutung muss der Nutzer den Zielwert prüfen. Sprachstufen wie B2 bleiben eigenständige Angaben. Für grafische Sterne oder Balken muss die Vorlage ein bearbeitbares Element bereitstellen. Bei einer fest eingebetteten Grafik braucht es eine angepasste Vorlage oder eine ausdrücklich gewählte Textdarstellung.

## Erster gemeinsamer Test

1. Einen frei formulierten Absatz in „Kompakt“ übernehmen. Zu „Projektfokus“ wechseln und die Aufteilung in zwei Stichpunkte einmal bestätigen.
2. Nordlicht in der Übersicht und im Detailblock verwenden. Die Station in der Übersicht verschieben. Der Detailblock muss weiterhin die richtigen Aufgaben zeigen.
3. Eine Aufgabe für diese Bewerbung abwählen. Beim Wechsel zurück muss der ursprüngliche Absatz erhalten bleiben und vor der Ausgabe zur Prüfung erscheinen, wenn er mit der abgewählten Aufgabe verknüpft ist.
4. Die Kurzfassung für diese Bewerbung anpassen und erneut wechseln. Beide Formulierungen, die Auswahl und die Reihenfolge müssen erhalten bleiben. Das Profil und andere Bewerbungen bleiben unverändert.
5. Eine dritte Vorlage mit einer Aufgabenliste auswählen. Die bestätigten Stichpunkte sollen ohne erneutes Aufteilen bereitstehen. Die abgewählte Aufgabe bleibt ausgeblendet.
6. Das Kundenportal nur in „Kompakt“ auslassen. In „Projektfokus“ muss es erscheinen, Westend bleibt abgewählt. Beim Zurückwechseln bleibt die Auslassung erhalten. Excel und Englisch stehen wieder gemeinsam unter „Kenntnisse“.
