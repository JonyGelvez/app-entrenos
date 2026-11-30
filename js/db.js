// Base de datos local (IndexedDB). Los datos viven en el celular y
// sobreviven al cerrar la app. Cada cambio de estructura sube DB_VERSION
// y se añade un bloque en `migrar` para no perder datos existentes.

const DB_NAME = 'mis-entrenos';
const DB_VERSION = 1;

let dbPromise = null;

function migrar(db, versionAnterior) {
  if (versionAnterior < 1) {
    // Catálogo de ejercicios: { id, nombre, tipo: 'reps' | 'tiempo', usaPeso, notas, creado }
    const ej = db.createObjectStore('ejercicios', { keyPath: 'id' });
    ej.createIndex('nombre', 'nombre');

    // Sesiones de entreno: { id, inicio, fin, notas, rutinaId }
    const ses = db.createObjectStore('sesiones', { keyPath: 'id' });
    ses.createIndex('inicio', 'inicio');

    // Series: { id, sesionId, ejercicioId, orden, reps, segundos, pesoKg, creado }
    const ser = db.createObjectStore('series', { keyPath: 'id' });
    ser.createIndex('sesionId', 'sesionId');
    ser.createIndex('ejercicioId', 'ejercicioId');

    // Plantillas importadas: { id, nombre, ejercicios: [...] , creado }
    db.createObjectStore('rutinas', { keyPath: 'id' });

    // Sesiones de vacío abdominal y Kegel: { id, tipo: 'vacio' | 'kegel', inicio, reps: [...], config }
    const guiadas = db.createObjectStore('guiadas', { keyPath: 'id' });
    guiadas.createIndex('tipo', 'tipo');
    guiadas.createIndex('inicio', 'inicio');

    // Ajustes clave-valor
    db.createObjectStore('ajustes', { keyPath: 'clave' });
  }
  // if (versionAnterior < 2) { ... próximas migraciones ... }
}

export function abrirDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => migrar(req.result, e.oldVersion);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Cierra otras pestañas de la app y vuelve a abrirla.'));
  });
  return dbPromise;
}

function promesa(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function almacen(nombre, modo = 'readonly') {
  const db = await abrirDB();
  return db.transaction(nombre, modo).objectStore(nombre);
}

export const nuevoId = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export async function guardar(nombre, obj) {
  return promesa((await almacen(nombre, 'readwrite')).put(obj));
}

export async function obtener(nombre, id) {
  return promesa((await almacen(nombre)).get(id));
}

export async function todos(nombre) {
  return promesa((await almacen(nombre)).getAll());
}

export async function porIndice(nombre, indice, valor) {
  return promesa((await almacen(nombre)).index(indice).getAll(valor));
}

export async function borrar(nombre, id) {
  return promesa((await almacen(nombre, 'readwrite')).delete(id));
}

export async function contar(nombre) {
  return promesa((await almacen(nombre)).count());
}

export async function getAjuste(clave, porDefecto = null) {
  const fila = await obtener('ajustes', clave);
  return fila ? fila.valor : porDefecto;
}

export async function setAjuste(clave, valor) {
  return guardar('ajustes', { clave, valor });
}

export const ALMACENES = ['ejercicios', 'sesiones', 'series', 'rutinas', 'guiadas', 'ajustes'];

// Pide al navegador que no borre los datos aunque falte espacio.
export async function pedirPersistencia() {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

// Reemplaza todo el contenido de los almacenes en una sola transacción (para restaurar).
export async function reemplazarTodo(datos) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACENES, 'readwrite');
    for (const nombre of ALMACENES) {
      const st = tx.objectStore(nombre);
      st.clear();
      for (const fila of datos[nombre] || []) st.put(fila);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Restauración cancelada'));
  });
}
