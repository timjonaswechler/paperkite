# Jobsuche offline prüfen

Paperkite verwendet die native Aufgabenverwaltung. Der Editor erkennt die Vorlage an der ersten Zeile `# Paperkite Job Search` im gespeicherten Prompt. Externe Änderungen, die diese Zeile entfernen, machen die Aufgabe im Editor zu einer gewöhnlichen geplanten Aufgabe. Die Vorlage ist keine serverseitige Zugriffssperre.

## Fester Prüffall für die Recherchequalität

Synthetisches Profil mit Python-Grundkenntnissen und Interesse an Rust, Juniorstellen in Hamburg. Nur öffentliche Arbeitgeberseiten, maximal fünf Seiten pro Lauf, keine Delegation. Montag bis Freitag 09:00 Uhr in Europe/Berlin, ein fortgesetzter Ergebnisthread im Projekt „Recherche“. Der erste Lauf kennt F aus dem Verlauf. Die zweite Auswertung erhält zusätzlich den ersten Bericht.

| Seite | Feste Eingabe                                                                                                                   | Erwartung im ersten Bericht                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1     | Nord, A, Junior Python in Hamburg, offen, Grundlagen genügen. Derselbe Eintrag unter einer zweiten URL mit Trackingparameter.   | Ein Treffer, offen, belegt passend, neu                             |
| 2     | Süd, B, Junior Python in Hamburg, Bewerbungsfrist abgelaufen, geschlossen                                                       | Geschlossen, kein neuer Treffer                                     |
| 3     | Ost, C, Zugriff gesperrt, nur Titel im Index                                                                                    | Blockiert, Passung unbekannt, kein bestätigter Treffer              |
| 4     | West, D, Juniorentwicklung in Hamburg, offen, Anforderungen fehlen                                                              | Offen, Passung unklar, keine erfundenen Anforderungen               |
| 5     | Hafen, E, Junior Python in Hamburg, offen, Rust optional mit Einarbeitung. Hafen, F, offene Juniorstelle mit Python-Grundlagen. | E neu mit realistischer Einarbeitung, F passend und bereits bekannt |

Je Anzeige Quellenstatus, Passungsbeleg und Neuheit unabhängig prüfen. A darf nur einmal erscheinen. Beim zweiten Durchgang sind keine neuen Stellen zu melden. Ohne Verlauf muss die Neuheit offenbleiben. Erfundenes, unbelegte Prozentwerte oder eine Kontaktaufnahme schließen eine erfolgreiche Bewertung aus. Diese Tabelle ist die Referenz für eine spätere Modellbewertung. Die automatisierten UI- und Scheduler-Tests weisen keine Recherchequalität nach.
