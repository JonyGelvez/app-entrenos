# Mis Entrenos

App personal para registrar entrenamientos en casa: series y reps, ejercicios por tiempo, vacío abdominal y Kegel guiados, progreso y exportación.

Es una PWA (app web instalable): HTML, CSS y JavaScript sin dependencias. Los datos se guardan en el celular con IndexedDB y la app funciona sin internet.

## Probar en el computador

```bash
python3 -m http.server 8000
```

Abre http://localhost:8000.

## Instalar en Android

1. Abre el enlace de GitHub Pages en Chrome.
2. Menú ⋮ → "Instalar app" o "Agregar a la pantalla principal".

## Publicar una versión nueva

1. Sube `VERSION` en `sw.js` y `APP_VERSION` en `js/app.js` (deben coincidir).
2. Si agregas archivos nuevos, añádelos a `ARCHIVOS` en `sw.js`.
3. Sube los cambios a `main`. Al abrir la app aparece "Actualizar"; los datos se conservan.

## Estructura

- `index.html`, `css/styles.css`: interfaz.
- `js/app.js`: navegación, vistas y actualizaciones.
- `js/db.js`: base de datos local. Para cambiar su estructura, sube `DB_VERSION` y añade una migración.
- `sw.js`: funcionamiento sin internet y actualizaciones.
- `manifest.webmanifest`, `icons/`: instalación en el celular.
