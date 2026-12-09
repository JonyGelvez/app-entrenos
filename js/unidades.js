// Unidad de peso: la base de datos SIEMPRE guarda kilos (campo pesoKg).
// Solo al mostrar o al escribir se convierte a la unidad elegida en Ajustes.
import { getAjuste, setAjuste } from './db.js';

export const KG_POR_LB = 0.45359237; // definición internacional de la libra
let unidad = 'lb'; // por defecto libras

export async function cargarUnidad() {
  unidad = (await getAjuste('unidadPeso')) || 'lb';
  return unidad;
}

export async function cambiarUnidad(u) {
  unidad = u === 'kg' ? 'kg' : 'lb';
  await setAjuste('unidadPeso', unidad);
}

export const uPeso = () => unidad;

const redondear = (n) => Math.round(n * 10) / 10; // 1 decimal

// kg guardados -> número en la unidad elegida (33 lb, 15 kg)
export function aUnidad(kg) {
  if (kg == null || kg === '') return null;
  return redondear(unidad === 'lb' ? kg / KG_POR_LB : kg);
}

// Texto listo para mostrar: "33 lb"
export const fmtPeso = (kg, sep = ' ') => `${aUnidad(kg)}${sep}${unidad}`;

// Número escrito por la persona (en su unidad) -> kg para guardar.
// Si no cambió lo que se veía, devuelve el kg original para no acumular redondeos.
export function aKg(valor, kgAnterior = null) {
  if (valor == null) return null;
  if (kgAnterior != null && aUnidad(kgAnterior) === valor) return kgAnterior;
  return unidad === 'lb' ? valor * KG_POR_LB : valor;
}

// Convierte "33lb", "15 kg", "10,5 kilos", "25 libras" a kg. Devuelve null si no es un peso.
export function leerPesoTexto(texto) {
  const m = String(texto).trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilos?|lb|lbs|libras?)$/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return m[2].startsWith('k') ? n : n * KG_POR_LB;
}
