// Descarga y guarda en el celular lo que la app necesita para trabajar sin señal.
import { llamar, ErrorApi } from './api.js';
import * as db from './db.js';
import { CONFIG } from './config.js';

export async function descargarCatalogos(token) {
  const d = await llamar('catalogos', {}, { token, reintentarRed: true });
  if (!d || !Array.isArray(d.sedes) || !Array.isArray(d.items) || !Array.isArray(d.cargos) || !Array.isArray(d.clima)) {
    throw new ErrorApi('respuesta_invalida', 'El servicio entregó los catálogos incompletos.');
  }
  await db.metaSet('catalogos', { ...d, descargado_en: Date.now() });
  return d;
}

export async function descargarMisReportes(token) {
  const d = await llamar('mis_reportes', { semanas: CONFIG.SEMANAS_MIS_REPORTES }, { token, reintentarRed: true });
  if (!d || !Array.isArray(d.reportes)) {
    throw new ErrorApi('respuesta_invalida', 'El servicio entregó la lista de reportes incompleta.');
  }
  await db.metaSet('mis_reportes', { ...d, descargado_en: Date.now() });
  return d;
}

// Reportes locales que todavía no terminaron de enviarse (Parte 3 los llena).
export async function pendientes() {
  const todos = await db.listar('reportes');
  return todos.filter((r) => r.estado !== 'enviado');
}
