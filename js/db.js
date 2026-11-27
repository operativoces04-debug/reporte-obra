// Almacenamiento en el celular (IndexedDB). Guarda catálogos, sesión y, en las partes siguientes,
// borradores, reportes por enviar y fotos pendientes.
//   meta     : pares clave/valor (token, usuario, catálogos, última actualización...)
//   reportes : un registro por reporte local (Parte 2 y 3)
//   fotos    : fotos comprimidas pendientes de envío (Parte 2 y 3)
const NOMBRE = 'reporte-obra';
const VERSION = 1;
let _abierta = null;

function abrir() {
  if (_abierta) return _abierta;
  _abierta = new Promise((resolver, rechazar) => {
    const r = indexedDB.open(NOMBRE, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('reportes')) db.createObjectStore('reportes', { keyPath: 'reporte_id' });
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos', { keyPath: 'foto_id' });
    };
    r.onsuccess = () => resolver(r.result);
    r.onerror = () => { _abierta = null; rechazar(r.error); };
  });
  return _abierta;
}

async function pedir(almacen, modo, accion) {
  const db = await abrir();
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction(almacen, modo);
    const req = accion(tx.objectStore(almacen));
    tx.oncomplete = () => resolver(req ? req.result : undefined);
    tx.onerror = () => rechazar(tx.error);
    tx.onabort = () => rechazar(tx.error);
  });
}

export const metaGet = (clave) => pedir('meta', 'readonly', (s) => s.get(clave));
export const metaSet = (clave, valor) => pedir('meta', 'readwrite', (s) => s.put(valor, clave));
export const metaDel = (clave) => pedir('meta', 'readwrite', (s) => s.delete(clave));
export const listar = (almacen) => pedir(almacen, 'readonly', (s) => s.getAll());
export const obtener = (almacen, clave) => pedir(almacen, 'readonly', (s) => s.get(clave));
export const poner = (almacen, valor) => pedir(almacen, 'readwrite', (s) => s.put(valor));
export const borrar = (almacen, clave) => pedir(almacen, 'readwrite', (s) => s.delete(clave));
export const contar = (almacen) => pedir(almacen, 'readonly', (s) => s.count());

// Pide al navegador que no borre los datos si falta espacio o pasan días sin usar la app.
export async function pedirPersistencia() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* no disponible */ }
  return false;
}
