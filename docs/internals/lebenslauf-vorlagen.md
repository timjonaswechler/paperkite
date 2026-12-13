# Wie Profil und Lebenslaufvorlagen zusammenspielen könnten

**Diskussionsentwurf.** Die folgenden Abläufe sind ein Vorschlag. Das heutige Verhalten beschreibt die [Anleitung zu Dokumenten](../user/dokumente.md).

Heute kennt das Profil für wiederholbare Einträge die drei Bereiche Berufserfahrung, Ausbildung und Kenntnisse. Beim Vorlagenwechsel werden Angaben mit derselben Quelle oder demselben Freitextnamen übernommen. Die Position eines Eintrags in einer Liste kann dabei entscheiden, in welchem Platzhalter er landet. Das ist bei zwei Vorlagen mit unterschiedlichen Abschnitten zu wenig.

## Ein Profil, zwei Lebensläufe

Eine Bewerberin hat im Profil eine Stelle bei Nordlicht, das Projekt „Kundenportal“ und die Kenntnis „Excel“ hinterlegt. Für eine andere Stelle möchte sie ein zweites Layout verwenden.

| Angabe       | Vorlage „Kompakt“                                                                              | Vorlage „Projektfokus“                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Reihenfolge  | Berufserfahrung, Kenntnisse                                                                    | Ausgewählte Projekte, Berufserfahrung, Werkzeuge                                                        |
| Nordlicht    | Zeitraum, Position, Arbeitgeber                                                                | Position und Arbeitgeber, danach Ergebnisse als Stichpunkte                                             |
| Kundenportal | Kein Projektabschnitt. Die Bewerberin kann das Projekt als Stichpunkt bei Nordlicht verwenden. | Eigener Eintrag unter „Ausgewählte Projekte“. Für das noch fehlende Ergebnis erscheint ein Eingabefeld. |
| Excel        | Text in einer Liste                                                                            | „Excel“ und eine Bewertung auf einer Skala von 0 bis 5 Sternen                                          |

Beim Wechsel zu „Projektfokus“ muss die Bewerberin nur die fehlenden Angaben prüfen. Ein erneuter Wechsel zu „Kompakt“ erhält die Projektdetails und die Bewertung. Ein Projekt wird nur auf ausdrückliche Auswahl in einen anderen Abschnitt übernommen.

## Wer bestimmt was?

- **Mein Profil** hält wiederverwendbare Fakten zusammen. Eine Station kann beispielsweise Zeitraum, Position, Arbeitgeber, Aufgaben, Hintergrundnotizen und einen Bezug zu einem Zeugnis haben. Ihre Identität bleibt auch bei einer Umbenennung erhalten. Importierter Freitext bleibt im Original verfügbar. Das Profil kann ohne Vorlage begonnen werden.
- **Eine Vorlagenversion** legt fest, welche Abschnitte an welchen Stellen stehen, welche davon Einträge wiederholen, welche Angaben benötigt werden und wie sie erscheinen. Beim Import ordnet der Nutzer die Felder einmal zu. „Werkzeuge“ und „Kenntnisse“ können dieselbe Quelle verwenden. Zwei unterschiedlich betitelte Abschnitte können auch verschiedene Auswahlen derselben Quelle zeigen. Eine Überschrift allein genügt also nicht als Zuordnung.
- **Eine Bewerbung** wählt die Vorlagenversion und die konkreten Einträge je Abschnitt. Sie kann die vorgeschlagene Reihenfolge innerhalb des Abschnitts ändern und den Wortlaut auf die Stelle zuschneiden. Neue Angaben gelten zunächst für diese Bewerbung. Eine ausdrückliche Übernahme macht sie im Profil wiederverwendbar. Gespeicherte Fassungen und erstellte Pakete bleiben bei späteren Profiländerungen stabil.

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

Den Wechsel von „Kompakt“ zu „Projektfokus“ und zurück an zwei echten Vorlagen durchspielen. Prüfen, ob ein einmal erfasster Wert wiederverwendet wird, ausgelassene Einträge erhalten bleiben und keine Beispieldaten im PDF landen. Erst danach entscheiden, welche Eingabefelder für mehrere Vorlagen gemeinsam gebraucht werden.
