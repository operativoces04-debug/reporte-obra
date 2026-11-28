// Lógica del reporte diario sin interfaz: fechas permitidas, ids, validaciones y armado del envío.
// Contrato: etapa2_documentacion_servicio.md (guardar_reporte).

export const LIMITES = { actividades: 30, fotosActividad: 20, textoActividad: 1000, observaciones: 2000, dias_atras: 14 };

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Código aleatorio de letras y números (el servicio pide de 6 a 24 y que sea único en todo el sistema).
export function idAleatorio(n = 12, rnd = globalThis.crypto) {
  const b = new Uint8Array(n);
  rnd.getRandomValues(b);
  return Array.from(b, (x) => LETRAS[x % LETRAS.length]).join('');
}

// ---------- Fechas (Colombia, UTC-5 todo el año) ----------
export const fechaBogota = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10);
export const isoBogota = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 19) + '-05:00';
export const sumarDias = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// "Hoy" según el servidor, corrido por los días que han pasado desde la descarga (el reloj del celular
// solo se usa para contar días transcurridos, no para saber la fecha).
export function hoyEstimado(cat, ahora = Date.now()) {
  if (!cat || !cat.hoy) return fechaBogota(ahora);
  if (!cat.descargado_en) return cat.hoy;
  return sumarDias(cat.hoy, Math.max(0, diasEntre(fechaBogota(cat.descargado_en), fechaBogota(ahora))));
}

// De hoy hacia atrás, sin fechas futuras.
export function fechasPermitidas(hoy, diasAtras = LIMITES.dias_atras) {
  return Array.from({ length: diasAtras + 1 }, (_, i) => sumarDias(hoy, -i));
}

export const reporteId = (sede, fecha) => `${sede}-${fecha.replace(/-/g, '')}`;

// ---------- Reporte y actividades ----------
export function nuevoReporte(sede_id, fecha, ahora = Date.now()) {
  return { reporte_id: reporteId(sede_id, fecha), sede_id, fecha, clima: '', observaciones: '', personal: {},
    actividades: [], estado: 'borrador', version_base: 0, creado_en: ahora, guardado_en: ahora };
}

export const nuevaActividad = () => ({ actividad_id: idAleatorio(12), texto: '', codigo_item: '', fotos: [] });

export function esVacio(r) {
  return !r.clima && !String(r.observaciones || '').trim() && !(r.actividades || []).length &&
    !Object.values(r.personal || {}).some((n) => n > 0);
}

export const totalPersonal = (r) => Object.values(r.personal || {}).reduce((s, n) => s + (Number(n) || 0), 0);

// Orden natural de códigos de ítem: 1.2 antes de 1.10.
export function compararCodigos(a, b) {
  const pa = String(a).split('.'), pb = String(b).split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const x = parseInt(pa[i], 10), y = parseInt(pb[i], 10);
    if (!isNaN(x) && !isNaN(y)) { if (x !== y) return x - y; continue; }
    const c = pa[i].localeCompare(pb[i]);
    if (c) return c;
  }
  return 0;
}

// Problemas que impiden enviar. Lista vacía = listo para enviar.
export function validarParaEnvio(r, cat) {
  const p = [];
  if (!(cat.clima || []).includes(r.clima)) p.push('Elige el clima.');
  for (const cargo of Object.keys(r.personal || {})) {
    if (!(cat.cargos || []).includes(cargo)) p.push(`El cargo «${cargo}» ya no está en la lista. Quítalo del personal.`);
  }
  if (String(r.observaciones || '').length > LIMITES.observaciones) p.push(`Las observaciones superan ${LIMITES.observaciones} caracteres.`);
  if (r.actividades.length > LIMITES.actividades) p.push(`Máximo ${LIMITES.actividades} actividades por reporte.`);
  const items = new Set((cat.items || []).filter((i) => i.sede_id === r.sede_id).map((i) => i.codigo_item));
  r.actividades.forEach((a, i) => {
    const n = i + 1;
    if (!a.texto.trim()) p.push(`Actividad ${n}: escribe qué se hizo.`);
    else if (a.texto.length > LIMITES.textoActividad) p.push(`Actividad ${n}: supera ${LIMITES.textoActividad} caracteres.`);
    if (!a.codigo_item) p.push(`Actividad ${n}: elige el ítem contractual.`);
    else if (!items.has(a.codigo_item)) p.push(`Actividad ${n}: el ítem ${a.codigo_item} ya no está en la lista de la sede.`);
    if (!a.fotos.length) p.push(`Actividad ${n}: agrega al menos una foto.`);
    else if (a.fotos.length > LIMITES.fotosActividad) p.push(`Actividad ${n}: máximo ${LIMITES.fotosActividad} fotos.`);
  });
  return p;
}

// Cuerpo de guardar_reporte. Los cargos con cantidad 0 no viajan.
export function aPayloadGuardar(r, ahora = Date.now()) {
  return {
    sede_id: r.sede_id, fecha: r.fecha, clima: r.clima, observaciones: String(r.observaciones || '').trim(),
    guardado_en: isoBogota(r.guardado_en || ahora), version_base: r.version_base || 0,
    personal: Object.entries(r.personal || {}).filter(([, n]) => n > 0).map(([cargo, cantidad]) => ({ cargo, cantidad })),
    actividades: r.actividades.map((a) => ({
      actividad_id: a.actividad_id, texto: a.texto.trim(), codigo_item: a.codigo_item,
      fotos: a.fotos.map((f, i) => ({ foto_id: f.foto_id, orden: i + 1 })),
    })),
  };
}
