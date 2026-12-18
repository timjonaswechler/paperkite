# Paperkite auf dem eigenen Rechner prüfen

[Zugang und Ablage #37](https://github.com/timjonaswechler/paperkite/issues/37) · [Alltagsprobe](abnahme-web.md) · [Wiederherstellung](wiederherstellung.md)

**Ziel für eine Person.** Ein Klick öffnet die eigenen Bewerbungen. Es gibt keine Serverauswahl, Anmeldung in Paperkite oder Gerätefreigabe. Der Versuch verwendet die vorhandene Weboberfläche und genau einen Paperkite-Server auf demselben Rechner. Die betreuten Testinstanzen bleiben getrennt.

**Heutige Grenze.** Der [Server](../../apps/server/src/paperkite/main.ts) lauscht direkt auf `127.0.0.1`. Der [Webclient](../../integration/t3/overrides/apps/web/src/state/environments.ts) nutzt die Adresse der geöffneten Seite. Der Server startet kein Browserfenster. Eine Verknüpfung allein hilft erst, wenn der Dienst läuft. Die [Dokumentwerkzeuge](dokumente.md) setzen Linux voraus. Ein Browserdownload auf einem Mac oder unter Windows belegt noch keinen lokalen Betrieb mit PDF-Erzeugung auf diesem System.

Wer den Server erreicht, hat die [Rechte des Betreibers](../internals/architecture.md), einschließlich Zugriff auf Dateien, Programme und Anbietereinstellungen. Ein zweites Browserprofil und andere lokale Programme können dieselben Daten erreichen. Eine Weiterleitung kann den erreichbaren Personenkreis erweitern. Ein festes Ziel im Browser prüft keine Berechtigung. Auf einem gemeinsam genutzten Rechner ist auch ein zweites Betriebssystemkonto gesondert zu betrachten.

## Lokalen Betrieb nachstellen

Nur im freigegebenen isolierten Versuch mit erfundenen Daten arbeiten. Die [Testinstanz](abnahme-web.md#eine-prüfung-beginnen) mit eigenem Datenverzeichnis, Replay und einem leeren Browserprofil starten. Keine Weiterleitung einrichten. Prozess, Adresse und Profil vor jedem Lauf zuordnen. Bei einem fremden Prozess oder unerwarteten Daten sofort stoppen.

1. Den Listener des eigenen Prozesses prüfen. Er darf ausschließlich auf der lokalen Schnittstelle lauschen. Die vom Start gemeldete Adresse öffnen. Eine Bewerbung ohne KI anlegen, eine markierte PDF in die Bibliothek laden und deren Prüfsumme festhalten.
2. Im Browser die Verbindungen der Seite erfassen. Für die manuelle Probe müssen HTTP und WebSocket auf denselben Host und Port des gestarteten Servers zeigen. Datei herunterladen, SHA-256 vergleichen und Seite neu laden.
3. Das Browserprogramm vollständig schließen und mit demselben Profil erneut starten. Dieselbe Datei öffnen und die Prüfsumme erneut vergleichen. Separat den Server stoppen, das Ende des Listeners prüfen und denselben Datenbestand an derselben Adresse neu öffnen. Browserentwürfe getrennt von gespeicherten Dateien bewerten.
4. Zum Gegencheck die Adresse in einem leeren zweiten Profil öffnen. Zugriff auf die Beispielbewerbung und PDF belegt, dass beim direkten Betrieb bereits die Erreichbarkeit ausreicht. Die Profile sind keine getrennten Benutzer.
5. Nur mit eigenen Testprozessen einen zweiten Start mit demselben Datenverzeichnis und einen Start mit einem anderen leeren Verzeichnis am bereits belegten Port versuchen. Beide müssen abbrechen. Die erste Instanz muss unverändert antworten.

**Noch zu erproben.** Ein lokaler Starter müsste den eigenen Dienst starten oder eindeutig wiedererkennen, auf seine Bereitschaft warten und die Weboberfläche öffnen. Ein zweiter Klick darf weder einen weiteren Dienst starten noch ungeprüft einen belegten Port öffnen. Beim Beenden muss klar sein, ob der Server weiterläuft. Installation, Aktualisierung, PDF-Erzeugung und Wiederanlauf nach einem Rechnerneustart sind je Zielsystem gesondert nachzuweisen. Das ist ein Vorschlag für die Bedienung, keine Änderung der Betriebsregel.

## Zugriffswege auseinanderhalten

Für jeden Weg den tatsächlichen Inhalt prüfen. Die erfolgreiche Auslieferung der Startseite allein genügt nicht. Die folgenden Beobachtungen gelten für die isolierte Direktverbindung vom 18. Dezember 2026.

| Weg                                                                                          | Kontrollprobe                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Website, Daten und ursprüngliche PDF                                                         | Ohne Konto war die markierte Datei verfügbar. Bei einer Anfrage mit fremder Browserherkunft lieferte der Server die Seitenhülle aus und wies die Datenanfragen mit 403 ab.                                                                      |
| WebSocket                                                                                    | Die direkte Verbindung konnte eine markierte Arbeitsdatei lesen. Eine fremde Browserherkunft wurde abgewiesen.                                                                                                                                  |
| Signierte Dateiadresse                                                                       | Der [Lesepfad](../../integration/t3/server/PublicAccess.ts) prüft die signierte Adresse gesondert. Sie funktionierte auch bei fremder Herkunft. Nach Ablauf war diese Adresse ungültig. Ein direkter Client konnte eine neue anfordern.         |
| [Externe Apps über MCP](../../integration/t3/overrides/apps/server/src/mcp/McpHttpServer.ts) | Ein lokaler Client ohne Browserherkunft konnte bei eingeschalteter Freigabe auf das Beispielprojekt zugreifen. Ausschalten sperrte neue und bereits aufgebaute Sitzungen. Nach dem Einschalten funktionierte auch die bisherige Sitzung wieder. |

Paperkite vergibt im direkten Betrieb keine persönlichen Sitzungen, die einzeln ablaufen oder entzogen werden könnten. Der Ablauf einer Dateiadresse, ein ausgeschalteter MCP-Zugang und das Schließen des Fensters sind drei verschiedene Vorgänge. Ein Vergleich mit einer separaten Zugangskontrolle gehört nur in die isolierte Probe. Dort auch [bereits offene WebSockets](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html#session-management), einen alten Tab und eine heruntergeladene Kopie prüfen. Die Sperre neuer Abrufe kann bereits übertragene Kopien nicht zurückholen.

## Vor der ersten echten Bewerbung

Das folgende Blatt **nur privat** ausfüllen. Im Issue nur Prüfumfang, Entscheidung, Verantwortungsrolle und offene Punkte ohne persönliche Angaben festhalten.

- [ ] Auf welchem Rechner liegen die Bewerbungen? Wer kann den Server, das Betriebssystemkonto, Arbeitsordner, Sicherungen und Downloads erreichen? Sind diese Zugriffswege für die Person in Ordnung?
- [ ] Wer hält Installation und Werkzeuge aktuell? Wer übernimmt bei Ausfall oder Wechsel? Wie erhält die Person ihre Dokumente ohne laufenden Dienst?
- [ ] Wo und wie oft werden Daten gesichert? Wie viel Arbeit darf verloren gehen und wie schnell muss der Stand wieder nutzbar sein? [Rücksicherung mit getrenntem Inventar](wiederherstellung.md#einspielen-mit-abbruch-vor-dem-start) testen.
- [ ] Welche Kopien bleiben nach Löschung, auf dem alten Rechner, bei optionalen Anbietern und in Sicherungen erhalten? Wer löscht sie wann?
- [ ] Wurde die Entscheidung der Person zu Speicherort, Einsicht, Übergabe und Löschung festgehalten? Datum, geprüfte Version und nächste Prüfung ergänzen.

Für die spätere [Beobachtung ohne Hilfe](abnahme-web.md#unterlagen-erstellen-und-wiederfinden) an drei Stellen anhalten. Die Person antwortet in eigenen Worten. Hinweise erst danach geben.

| Zeitpunkt                         | Frage an die Person                                                        | Für die Auswertung                                                                            |
| --------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Vor dem Upload                    | Wo findest du die Datei später wieder und wer kann sie öffnen?             | Lokaler oder betreuter Server, Zugriff anderer, Bibliothek oder einzelne Bewerbung.           |
| Vor einem freiwilligen KI-Auftrag | Wer bekäme welche Angaben? Wie kannst du ohne diesen Schritt weitermachen? | Anbieter und Daten je nach Funktion, mögliche Kosten, manueller Weg. Keinen Auftrag auslösen. |
| Vor dem Download                  | Wo liegt die Kopie danach? Hat das Unternehmen schon etwas bekommen?       | Download auf dem Gerät, gespeicherte Fassung auf dem Server, kein Versand.                    |

Offene oder unerwartete Zugriffe und unklare Antworten dokumentieren. Bis zur Klärung und gesonderten Freigabe ausschließlich Beispieldaten verwenden.
