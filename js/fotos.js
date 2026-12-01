// Fotos del reporte: compresión en el celular antes de guardarlas y de enviarlas.
// Parámetros aprobados en la Etapa 1: lado mayor 1600 px, calidad 0.7 (de unos 7,9 MB a unos 320 KB).
// El servicio rechaza fotos de más de 3 MB, por eso hay un reintento con menos calidad.

export const FOTO = { ladoMayor: 1600, calidad: 0.7, calidadMin: 0.4, maxBytes: 3 * 1024 * 1024, miniatura: 240 };

export function calcularDimensiones(ancho, alto, max) {
  const mayor = Math.max(ancho, alto);
  if (mayor <= max) return { ancho, alto };
  const f = max / mayor;
  return { ancho: Math.round(ancho * f), alto: Math.round(alto * f) };
}

// Piezas que dependen del navegador. Se separan para poder probar la lógica sin un navegador.
// La orientación de las fotos tomadas en vertical la aplica el propio navegador al dibujar la imagen
// (Safari desde iOS 13.4 y Chrome desde la versión 81).
const navegador = {
  async cargar(archivo) {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      URL.revokeObjectURL(url);
      throw new Error('imagen_no_valida');
    }
    return { fuente: img, ancho: img.naturalWidth, alto: img.naturalHeight, liberar: () => URL.revokeObjectURL(url) };
  },
  dibujar(fuente, ancho, alto) {
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho; lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#ffffff';              // fondo blanco por si la imagen tiene transparencia
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(fuente, 0, 0, ancho, alto);
    return lienzo;
  },
  aBlob(lienzo, calidad) {
    return new Promise((resolver, rechazar) =>
      lienzo.toBlob((b) => (b ? resolver(b) : rechazar(new Error('no_se_pudo_comprimir'))), 'image/jpeg', calidad));
  },
  liberarLienzo(lienzo) { try { lienzo.width = 0; lienzo.height = 0; } catch (e) { /* nada */ } },
};

// Cambiable solo en pruebas.
export const config = { deps: navegador };

// Devuelve { blob, miniatura, ancho, alto, calidad, bytes }. Lanza Error('imagen_no_valida' | 'foto_muy_grande').
export async function comprimirFoto(archivo, deps = config.deps) {
  const img = await deps.cargar(archivo);
  let lienzo = null, lienzoMini = null;
  try {
    const { ancho, alto } = calcularDimensiones(img.ancho, img.alto, FOTO.ladoMayor);
    lienzo = deps.dibujar(img.fuente, ancho, alto);
    let calidad = FOTO.calidad;
    let blob = await deps.aBlob(lienzo, calidad);
    while (blob.size > FOTO.maxBytes && calidad > FOTO.calidadMin + 1e-9) {
      calidad = Math.round((calidad - 0.1) * 10) / 10;
      blob = await deps.aBlob(lienzo, calidad);
    }
    if (blob.size > FOTO.maxBytes) throw new Error('foto_muy_grande');
    const m = calcularDimensiones(img.ancho, img.alto, FOTO.miniatura);
    lienzoMini = deps.dibujar(img.fuente, m.ancho, m.alto);
    const miniatura = await deps.aBlob(lienzoMini, 0.6);
    return { blob, miniatura, ancho, alto, calidad, bytes: blob.size };
  } finally {
    img.liberar();
    if (deps.liberarLienzo) { if (lienzo) deps.liberarLienzo(lienzo); if (lienzoMini) deps.liberarLienzo(lienzoMini); }
  }
}
