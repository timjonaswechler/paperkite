# Paperkite

Paperkite ist eine persönliche Web-App zur Verwaltung von Bewerbungen. Eine Person soll eine Stelle festhalten, ihre Unterlagen zusammenstellen und später erkennen können, welche Fassung sie abgegeben hat und was als Nächstes ansteht. Die Erprobung läuft mit Beispieldaten. Die Freigabe für echte Bewerbungsdaten steht aus.

**[Projektziel und offene Aufgaben auf GitHub](https://github.com/timjonaswechler/paperkite/issues/33)** · [Arbeitsstand im Repository](current-work.md) · [Prüfanleitung für die Web-App](docs/operations/abnahme-web.md)

Paperkite ist ein unabhängiges, inoffizielles Projekt auf Basis des Quellcodes von T3 Code. Es ist weder mit T3 Tools, Inc. verbunden noch wird es von T3 Tools unterstützt oder gewartet.

**Paperkite Stable** zeigt den zuletzt erfolgreich gebauten Stand von `main`. **Paperkite Dev** zeigt einen ausgewählten Pull Request oder einen lokal veröffentlichten Commit und folgt sonst Stable. Beide Instanzen haben eigene Daten.

## Festgelegte Architektur

Die maßgebliche [Zielarchitektur](docs/internals/architecture.md) ist **Upstream-first mit eigenständiger Produktschicht**: unverändertes T3, eigene Fachmodule, ein app-eigener Serverprozess und ein reproduzierbares Quell-Overlay mit zunächst realen Kopien und Datei-Overrides.

Die [T3-Quellbefunde](docs/internals/t3-integration.md) begründen die notwendigen Integrationsgrenzen. Sie entscheiden nicht über einzelne spätere Produktfunktionen. Schritt 3 wurde separat freigegeben. Den implementierten Stand und die noch offenen Abnahmen beschreibt die [Zielarchitektur](docs/internals/architecture.md#9-arbeitsstand-von-schritt-3).

## Vorhandener Arbeitsstand

T3 liegt unverändert als Git-Submodul unter `vendor/t3/`; der genaue Stand steht im [Upstream-Pin](integration/t3/upstream.json). Eigene Server- und Web-Einstiege, Runtime-Verträge und -Policy, Integrations-Overrides, Produkt-Lockstand, Bootstrap und CI-Konfiguration sind vorhanden. Der Produktionsbuild ist nachgewiesen. Die vollständige Abnahme des Neuaufbaus steht noch aus. Alte App, produktive Daten und Betriebsdateien werden hier nicht mitgeführt.

- [Vorhandenes Entwicklungsgerüst und Prüfbefehle](docs/operations/development.md)
- [Aktueller Updateablauf](docs/operations/upstream.md)
- [Geerbte Entwicklungsregeln](AGENTS.md)

Die eigenen Paperkite-Quellen stehen unter der [MIT-Lizenz](LICENSE). T3s eigene [MIT-Lizenz](vendor/t3/LICENSE), [Drittlizenzen](vendor/t3/third-party-licenses/) und [Markenbedingungen](vendor/t3/TRADEMARK.md) bleiben beim Original. Diese Quelle ist keine offizielle T3-Distribution.
