# Quitt als PWA (ohne Server)

Quitt läuft komplett auf deinem Handy: Die Daten liegen im Speicher des Browsers, die App funktioniert auch offline. Du brauchst nur einen Ort, der die Dateien einmal über HTTPS ausliefert.

## Inhalt

| Datei | Zweck |
|---|---|
| `index.html` | Die App |
| `sw.js` | Service Worker: macht die App offline nutzbar |
| `manifest.webmanifest` | Name, Symbol und Farben für die Installation |
| `icons/` | App-Symbol (Münzstapel) in allen Größen |

## 1. Hochladen (einmalig, am Computer)

### Am einfachsten: Netlify Drop

1. https://app.netlify.com/drop öffnen
2. Den Ordner `quitt-pwa` ins Browserfenster ziehen
3. Kostenloses Konto anlegen, damit die Seite bestehen bleibt
4. Du bekommst eine Adresse wie `https://quitt-abc123.netlify.app`. Unter „Site settings“ kannst du den Namen ändern.

### Alternativ: GitHub Pages

1. Auf github.com ein neues Repository anlegen, z. B. `quitt`
2. „Add file → Upload files“, den **Inhalt** des Ordners hochladen (nicht den Ordner selbst)
3. „Settings → Pages → Branch: main → Save“
4. Nach ca. einer Minute läuft die App unter `https://<dein-name>.github.io/quitt/`

### Oder auf deinem Raspberry Pi

Jeder Webserver mit HTTPS geht, z. B. nginx mit Let's Encrypt oder Tailscale Serve.

## 2. Auf dem Handy installieren

Adresse im Browser öffnen, dann:

- **iPhone (Safari):** Teilen → „Zum Home-Bildschirm“ → „Hinzufügen“
- **Android (Chrome):** Menü ⋮ → „App installieren“

Danach startet Quitt wie eine normale App, auch ohne Internet.

## Wichtig zu deinen Daten

- **Die Daten liegen nur auf diesem einen Gerät.** Es gibt keinen Abgleich mit anderen Geräten.
- **Installiere die App auf dem Home-Bildschirm.** Safari löscht Daten von Webseiten, die man länger als 7 Tage nicht besucht hat. Installierte Apps sind davon ausgenommen.
- **Mach regelmäßig ein Backup:** In einer Liste auf das Teilen-Symbol tippen → „Komplettes Backup“. Die Datei landet in „Dateien“ bzw. „Downloads“.
- Wenn du die App löschst oder die Website-Daten im Browser löschst, sind auch deine Einträge weg.
- Die hochgeladenen Dateien enthalten **keine** Daten. Die Adresse kannst du also gefahrlos teilen, jede Person hat ihre eigenen, leeren Listen.

## Updates einspielen

1. Neue Dateien genauso hochladen wie beim ersten Mal
2. In `sw.js` die Zeile `const CACHE = 'quitt-v1';` hochzählen (`quitt-v2`, …), sonst zeigt das Handy weiter die alte Version
3. Die App einmal öffnen, schließen und wieder öffnen

Deine Daten bleiben bei Updates erhalten.
