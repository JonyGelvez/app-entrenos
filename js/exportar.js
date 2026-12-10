// Exportar a CSV, respaldo completo (JSON) y restauración.
import { todos, getAjuste, setAjuste, reemplazarTodo, ALMACENES } from './db.js';
import { aUnidad, uPeso } from './unidades.js';
import { esNativo, Archivos, Compartir } from './nativo.js';

const hoy = () => new Date().toISOString().slice(0, 10);

function celda(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const fechaLocal = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export async function generarCSV() {
  const ejercicios = new Map((await todos('ejercicios')).map((e) => [e.id, e]));
  const sesiones = new Map((await todos('sesiones')).filter((s) => s.fin).map((s) => [s.id, s]));
  const series = (await todos('series')).filter((s) => sesiones.has(s.sesionId) && (s.hecho || s.reps || s.segundos));
  const guiadas = await todos('guiadas');

  const filas = [['fecha', 'actividad', 'ejercicio', 'tipo', 'serie', 'reps', 'segundos', `peso_${uPeso()}`, 'notas']];
  const porSesion = new Map();
  for (const s of series) {
    if (!porSesion.has(s.sesionId)) porSesion.set(s.sesionId, []);
    porSesion.get(s.sesionId).push(s);
  }
  const ordenSes = [...sesiones.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
  for (const ses of ordenSes) {
    const ss = (porSesion.get(ses.id) || []).sort((a, b) => a.n - b.n);
    const contador = new Map();
    for (const s of ss) {
      const ej = ejercicios.get(s.ejercicioId);
      const k = (contador.get(s.ejercicioId) || 0) + 1;
      contador.set(s.ejercicioId, k);
      filas.push([fechaLocal(ses.inicio), 'entreno', ej?.nombre || 'Ejercicio borrado', ej?.tipo || '', k, s.reps, s.segundos, aUnidad(s.pesoKg), k === 1 ? ses.notas : '']);
    }
  }
  for (const g of guiadas.sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    if (g.tipo === 'vacio') {
      g.reps.forEach((seg, i) => filas.push([fechaLocal(g.inicio), 'vacio abdominal', 'Vacío abdominal', 'tiempo', i + 1, '', seg, '', '']));
    } else if (g.tipo === 'kegel') {
      if (g.completadas.largas) filas.push([fechaLocal(g.inicio), 'kegel', 'Kegel largas', 'tiempo', '', g.completadas.largas, g.config.largasContraer, '', g.completo ? 'completa' : 'parcial']);
      if (g.completadas.cortas) filas.push([fechaLocal(g.inicio), 'kegel', 'Kegel cortas', 'tiempo', '', g.completadas.cortas, g.config.cortasContraer, '', g.completo ? 'completa' : 'parcial']);
    }
  }
  // BOM para que Excel abra bien las tildes
  return '﻿' + filas.map((f) => f.map(celda).join(',')).join('\n');
}

export async function generarRespaldo() {
  const datos = {};
  for (const a of ALMACENES) datos[a] = await todos(a);
  return JSON.stringify({ app: 'mis-entrenos', formato: 1, fecha: new Date().toISOString(), datos });
}

// Comparte el archivo (Android muestra Drive, WhatsApp, etc.) o lo descarga.
export async function entregarArchivo(nombre, contenido, tipo) {
  if (esNativo) {
    // En el APK: se guarda en la caché de la app y se abre el menú de compartir de Android (Drive, WhatsApp...)
    const { uri } = await Archivos().writeFile({ path: nombre, data: contenido, directory: 'CACHE', encoding: 'utf8' });
    try {
      await Compartir().share({ title: nombre, files: [uri], dialogTitle: 'Guardar o enviar' });
      return 'compartido';
    } catch (e) {
      if (/cancel/i.test(e?.message || '')) return 'cancelado';
      throw e;
    }
  }
  const archivo = new File([contenido], nombre, { type: tipo });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: nombre });
      return 'compartido';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelado';
    }
  }
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'descargado';
}

export async function exportarCSV() {
  return entregarArchivo(`entrenos-${hoy()}.csv`, await generarCSV(), 'text/csv');
}

export async function respaldar() {
  const r = await entregarArchivo(`respaldo-entrenos-${hoy()}.json`, await generarRespaldo(), 'application/json');
  if (r !== 'cancelado') await setAjuste('ultimoRespaldo', new Date().toISOString());
  return r;
}

export async function restaurar(archivo) {
  let json;
  try { json = JSON.parse(await archivo.text()); } catch { throw new Error('El archivo no es un respaldo válido.'); }
  if (json?.app !== 'mis-entrenos' || !json.datos) throw new Error('Ese archivo no es un respaldo de esta app.');
  const ultimo = await getAjuste('ultimoRespaldo');
  // Conserva la fecha del último respaldo de este celular
  json.datos.ajustes = (json.datos.ajustes || []).filter((a) => a.clave !== 'ultimoRespaldo');
  if (ultimo) json.datos.ajustes.push({ clave: 'ultimoRespaldo', valor: ultimo });
  await reemplazarTodo(json.datos);
  const n = (k) => (json.datos[k] || []).length;
  return `Restaurado: ${n('sesiones')} entrenos, ${n('ejercicios')} ejercicios, ${n('guiadas')} sesiones de vacío/Kegel.`;
}
