export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Copia texto al portapapeles; si no se puede, abre el menú de compartir.
export async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); return 'copiado'; } catch { /* sin permiso */ }
  if (navigator.share) {
    try { await navigator.share({ text: texto }); return 'compartido'; } catch { /* cancelado */ }
  }
  return null;
}
