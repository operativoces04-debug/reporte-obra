// Sesión del residente: el token se guarda en el celular; el PIN nunca se guarda.
import * as db from './db.js';

const CLAVES = ['token', 'usuario', 'sedes', 'expira_en'];

export async function leer() {
  const [token, usuario, sedes, expira_en] = await Promise.all(CLAVES.map((c) => db.metaGet(c)));
  if (!token || !usuario) return null;
  return { token, usuario, sedes: sedes || [], expira_en: expira_en || null };
}

export async function guardar(respuestaEntrar) {
  await db.metaSet('token', respuestaEntrar.token);
  await db.metaSet('usuario', respuestaEntrar.usuario);
  await db.metaSet('sedes', respuestaEntrar.sedes || []);
  await db.metaSet('expira_en', respuestaEntrar.expira_en || null);
}

// Borra solo la sesión. Los reportes, las fotos y los catálogos guardados no se tocan.
export async function borrar() {
  await Promise.all(CLAVES.map((c) => db.metaDel(c)));
}

// Sin señal no se puede preguntar al servidor; se usa la fecha de vencimiento guardada.
export function vencidaLocalmente(sesion, ahora = Date.now()) {
  let t = sesion.expira_en;
  if (t === null || t === undefined) return false;
  if (typeof t === 'number') t = t < 1e12 ? t * 1000 : t;
  else t = Date.parse(t);
  return Number.isFinite(t) && t < ahora;
}
