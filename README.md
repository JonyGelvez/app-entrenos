# Mis Entrenos

App personal para registrar entrenamientos en casa: series y reps, ejercicios por tiempo, vacío abdominal y Kegel guiados, progreso y exportación.

Es una PWA (app web instalable): HTML, CSS y JavaScript sin dependencias. Los datos se guardan en el celular con IndexedDB y la app funciona sin internet.

## Qué hace (versión 1.0)

- Entrenos con fecha y hora: series con reps, segundos y peso; descanso con sonido; cronómetro para ejercicios por tiempo.
- Ejercicios propios con rango objetivo de reps o segundos.
- Rutinas importadas pegando texto (formato abajo).
- Vacío abdominal: cuenta los segundos de cada rep y los guarda solo; reps, objetivo y descanso ajustables.
- Kegel guiado: contracciones largas y cortas con pitidos de contraer y relajar; tiempos ajustables.
- Progreso: récords, gráficas y sugerencias de progresión (doble progresión, regla 2 por 2 del ACSM).
- Exportar CSV, copiar resumen para el chat, respaldo JSON (a Google Drive desde el menú de compartir) y restaurar.

## Formato para importar rutinas

```
RUTINA: Full body A
DESCANSO: 90s
- Sentadillas | reps | 3x10-15 | 15lb | descanso 120s
- Flexiones | reps | 3x8-12
- Remo con botella | reps | 3x10-12 | 7kg
- Plancha | tiempo | 3x30s | descanso 45s
- Vacío abdominal sentado | tiempo | 4x15-20s
NOTA: Bajar en 3 segundos en sentadillas
```

Cada ejercicio: `nombre | reps o tiempo | series x reps (rango 8-12, segundos 30s o rango 15-20s) | peso opcional | descanso opcional`. `DESCANSO:` arriba es el general; el de cada ejercicio manda sobre él.

El peso puede ir en libras o kilos: `33lb`, `33 lbs`, `25 libras`, `15kg`, `10,5 kilos`. Si una parte de la línea no se entiende, la vista previa lo avisa en vez de ignorarla.

## Unidad de peso

La base de datos guarda siempre kilos (`pesoKg`). En Ajustes → Unidad de peso eliges cómo verlos y escribirlos (libras por defecto). La conversión está en `js/unidades.js`.

## Probar en el computador

```bash
python3 -m http.server 8000
```

Abre http://localhost:8000.

## Instalar en Android

1. Abre el enlace de GitHub Pages en Chrome.
2. Menú ⋮ → "Instalar app" o "Agregar a la pantalla principal".

## App Android (APK) con recordatorios

La misma app web va dentro de un APK hecho con [Capacitor](https://capacitorjs.com). El APK añade lo que una PWA no puede: recordatorios de Kegel que suenan con la app cerrada, vibración y pantalla encendida durante los cronómetros.

- GitHub Actions (`.github/workflows/apk.yml`) compila y publica el APK en **Releases** cada vez que cambia `main`.
- Descarga: https://github.com/JonyGelvez/app-entrenos/releases/latest (abre el `.apk` en el celular).
- El APK guarda sus datos aparte de la PWA: para pasarlos, *Respaldar* en la PWA y *Restaurar* en el APK.
- La firma vive en los secrets `FIRMA_KEYSTORE` (keystore en base64) y `FIRMA_CLAVE`. Siempre la misma llave, para que cada APK se instale encima del anterior sin perder datos.

Para compilar en una computadora: Node 24, `npm ci`, `npm run sync` y abrir `android/` en Android Studio.

## Publicar una versión nueva

1. Sube `VERSION` en `sw.js`, `APP_VERSION` en `js/app.js` y `version` en `package.json` (deben coincidir).
2. Si agregas archivos nuevos, añádelos a `ARCHIVOS` en `sw.js`.
3. Sube los cambios a `main`. Al abrir la app aparece "Actualizar"; los datos se conservan.

## Estructura

- `index.html`, `css/styles.css`: interfaz.
- `js/app.js`: navegación, vistas y actualizaciones.
- `js/sesion.js`: registrar entrenos y descanso.
- `js/rutinas.js`: importar y empezar rutinas.
- `js/guiadas.js`: vacío abdominal y Kegel.
- `js/progreso.js`: historial, récords, gráficas, sugerencias y resumen.
- `js/exportar.js`: CSV, respaldo y restauración.
- `js/sonido.js`: pitidos y vibración.
- `js/recordatorios.js`: recordatorios de Kegel, racha y rutina express (solo APK).
- `js/nativo.js`: puente con Android (Capacitor); en el navegador queda apagado.
- `android/`, `capacitor.config.json`, `scripts/copiar-web.mjs`: proyecto del APK.
- `js/db.js`: base de datos local. Para cambiar su estructura, sube `DB_VERSION` y añade una migración.
- `sw.js`: funcionamiento sin internet y actualizaciones.
- `manifest.webmanifest`, `icons/`: instalación en el celular.
