// Llamadas al servicio de Apps Script. Contrato: etapa2_documentacion_servicio.md.
// Todas las acciones van por POST con Content-Type text/plain y cuerpo { accion, token, datos }.
import { CONFIG } from './config.js';

export class ErrorApi extends Error {
  constructor(codigo, mensaje, extra = {}) {
    super(mensaje || codigo);
    this.codigo = codigo;
    this.extra = extra; // campos adicionales de la respuesta (intentos_restantes, minutos, version_actual...)
  }
}

// Códigos con los que la app debe volver a pedir el PIN.
export function esErrorDeSesion(e) {
  return e instanceof ErrorApi && (e.codigo === 'sesion_vencida' || e.codigo === 'no_autorizado');
}

const ESPERAS_REINTENTO_MS = [3000, 6000, 9000]; // retroceso creciente para "ocupado" y errores de red

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// opciones: token, reintentarRed (solo para consultas que se pueden repetir sin riesgo),
//           timeoutMs, esperas (para pruebas), url (para pruebas)
export async function llamar(accion, datos = {}, opciones = {}) {
  const { token = null, reintentarRed = false, timeoutMs = 30000, esperas = ESPERAS_REINTENTO_MS,
          url = CONFIG.URL_SERVICIO } = opciones;
  let intento = 0;
  for (;;) {
    try {
      return await unaLlamada(url, accion, datos, token, timeoutMs);
    } catch (e) {
      const reintentable = e instanceof ErrorApi &&
        (e.codigo === 'ocupado' || (e.codigo === 'red' && reintentarRed));
      if (!reintentable || intento >= esperas.length) throw e;
      await dormir(esperas[intento++]);
    }
  }
}

async function unaLlamada(url, accion, datos, token, timeoutMs) {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), timeoutMs);
  let texto;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ accion, token, datos }),
      signal: control.signal,
    });
    texto = await resp.text();
  } catch (e) {
    throw new ErrorApi('red', 'No se pudo conectar con el servicio.');
  } finally {
    clearTimeout(reloj);
  }
  let json;
  try {
    json = JSON.parse(texto);
  } catch (e) {
    throw new ErrorApi('respuesta_invalida', 'El servicio no respondió como se esperaba.');
  }
  if (!json || json.ok !== true) {
    throw new ErrorApi((json && json.codigo) || 'error_interno', (json && json.error) || 'Error del servicio.', json || {});
  }
  return json.datos;
}
