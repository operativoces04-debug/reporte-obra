// Reporte de Obra: pantalla de ingreso, inicio (Mis reportes) y cuenta.
// Parte 1: ingreso, catálogos y sin conexión. Parte 2 (en curso): formulario del reporte con borrador automático.
import { CONFIG } from './config.js';
import { h, formatearFecha, haceCuanto, plural, bytesLegibles } from './util.js';
import { llamar, ErrorApi, esErrorDeSesion } from './api.js';
import * as db from './db.js';
import * as sesionMod from './sesion.js';
import * as datos from './datos.js';
import { pantallaNuevo, pantallaFormulario } from './formulario.js';
import { hoyEstimado, esVacio, idAleatorio } from './reporte.js';
import { comprimirFoto } from './fotos.js';

const raiz = document.getElementById('raiz');
const vivo = document.getElementById('aviso-vivo');

const estado = {
  sesion: null,
  pantalla: 'login',      // 'login' | 'inicio' | 'cuenta' | 'nuevo' | 'formulario'
  refrescando: false,
  errorRefresco: '',
  instalarEvento: null,   // Android: evento para mostrar el botón "Instalar"
  versionNueva: null,     // service worker en espera
  recargar: false,
  tipOculto: false,
};

const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

// ---------- Mensajes ----------
let _temporizador;
function avisar(texto) {
  vivo.textContent = texto;
  vivo.hidden = false;
  clearTimeout(_temporizador);
  _temporizador = setTimeout(() => { vivo.hidden = true; }, 4500);
}

function mensajeError(e) {
  const x = (e && e.extra) || {};
  switch (e && e.codigo) {
    case 'red': return 'No hay conexión con el servicio. Revisa la señal e intenta de nuevo.';
    case 'ocupado': return 'El sistema está ocupado. Intenta de nuevo en unos segundos.';
    case 'bloqueado': return `Demasiados intentos con PIN incorrecto. Intenta de nuevo en ${x.minutos || 15} minutos.`;
    case 'pin_incorrecto': {
      const n = x.intentos_restantes;
      return n === undefined ? 'PIN incorrecto.' : `PIN incorrecto. Te ${plural(n, 'queda', 'quedan')} ${n} ${plural(n, 'intento', 'intentos')}.`;
    }
    case 'datos_invalidos': return 'Revisa tu nombre y el PIN de 6 dígitos.';
    case 'respuesta_invalida': return 'El servicio no respondió como se esperaba. Intenta de nuevo y, si sigue igual, avisa a la oficina.';
    default: return (e && e.message) || 'No se pudo completar la acción.';
  }
}

// ---------- Piezas comunes ----------
function cabecera(subtitulo, boton) {
  return h('div', null,
    h('header', { class: 'barra' },
      h('div', { class: 'barra-texto' }, h('h1', null, CONFIG.NOMBRE_APP), h('p', null, subtitulo)),
      boton),
    h('div', { class: 'franja' }));
}

function nota(texto, clase = '', ...extra) {
  return h('div', { class: `nota ${clase}`, role: clase === 'error' ? 'alert' : null }, texto, ...extra);
}

function avisoInstalacion() {
  if (estado.tipOculto || instalada()) return null;
  if (estado.instalarEvento) {
    return nota('Instala la app para usarla sin señal y abrirla desde la pantalla de inicio.', 'aviso',
      h('div', null, h('button', { class: 'primario pequeno', onclick: instalarAndroid }, 'Instalar app')));
  }
  if (esIOS) {
    return nota('Para usar la app sin señal, instálala: toca Compartir en Safari y luego «Agregar a pantalla de inicio». ' +
      'Entra con tu PIN desde el ícono nuevo, no desde Safari.', 'aviso',
      h('div', null, h('button', { class: 'secundario pequeno', onclick: ocultarTip }, 'Entendido')));
  }
  return null;
}
async function ocultarTip() { estado.tipOculto = true; await db.metaSet('tip_instalacion_oculto', true); pintar(); }
async function instalarAndroid() {
  const ev = estado.instalarEvento;
  if (!ev) return;
  ev.prompt();
  await ev.userChoice.catch(() => {});
  estado.instalarEvento = null;
  pintar();
}

const avisoSinConexion = () => (navigator.onLine ? null :
  nota('Sin conexión. Puedes ver lo guardado en este celular; se actualizará cuando haya señal.', 'aviso'));

function avisoVersionNueva() {
  if (!estado.versionNueva) return null;
  return nota('Hay una versión nueva de la app.', 'ok',
    h('div', null, h('button', { class: 'primario pequeno', onclick: aplicarVersionNueva }, 'Actualizar ahora')));
}
function aplicarVersionNueva() {
  estado.recargar = true;
  estado.versionNueva.postMessage({ tipo: 'SALTAR_ESPERA' });
}

// ---------- Ingreso ----------
async function mostrarLogin(mensaje = '') {
  estado.pantalla = 'login';
  const selNombre = h('select', { id: 'nombre' }, h('option', { value: '' }, 'Cargando nombres…'));
  const inpPin = h('input', { id: 'pin', class: 'pin', type: 'password', inputmode: 'numeric', pattern: '[0-9]*',
    maxlength: '6', autocomplete: 'off', placeholder: '••••••' });
  const msg = h('div', { id: 'msg-login' });
  const btn = h('button', { class: 'primario', type: 'button' }, 'Entrar');
  btn.disabled = true;

  const mostrarMsg = (texto, clase = 'error') => { msg.replaceChildren(texto ? nota(texto, clase) : ''); };
  mostrarMsg(mensaje, 'aviso');
  const revisar = () => { btn.disabled = !(selNombre.value && /^\d{6}$/.test(inpPin.value)); };
  inpPin.addEventListener('input', () => { inpPin.value = inpPin.value.replace(/\D/g, '').slice(0, 6); revisar(); });
  selNombre.addEventListener('change', revisar);
  inpPin.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !btn.disabled) btn.click(); });

  btn.addEventListener('click', async () => {
    btn.disabled = true; btn.textContent = 'Entrando…'; mostrarMsg('');
    try {
      const r = await llamar('entrar', { usuario_id: selNombre.value, pin: inpPin.value });
      if (!r || !r.token || !r.usuario) throw new ErrorApi('respuesta_invalida');
      if (r.usuario.rol !== 'residente') throw new ErrorApi('rol', 'Esta aplicación es para residentes.');
      const previo = await db.metaGet('ultimo_usuario_id');
      if (previo && previo !== r.usuario.id) {
        const pend = await datos.pendientes();
        if (pend.length) {
          throw new ErrorApi('pendientes_otro',
            `Este celular tiene ${pend.length} ${plural(pend.length, 'reporte', 'reportes')} sin enviar de otro usuario. ` +
            'Entra con ese usuario y envíalos antes de cambiar.');
        }
        await db.metaDel('catalogos'); await db.metaDel('mis_reportes'); await db.metaDel('ultima_sync');
      }
      await sesionMod.guardar(r);
      await db.metaSet('ultimo_usuario_id', r.usuario.id);
      db.pedirPersistencia();
      estado.sesion = await sesionMod.leer();
      inpPin.value = '';
      mostrarInicio();
      refrescar();
    } catch (e) {
      inpPin.value = '';
      mostrarMsg(mensajeError(e));
      btn.textContent = 'Entrar';
      revisar();
    }
  });

  raiz.replaceChildren(h('main', { class: 'login' },
    h('div', null, h('h1', null, CONFIG.NOMBRE_APP), h('p', { class: 'lema' }, 'Ingresa con tu nombre y tu PIN.')),
    avisoVersionNueva(), avisoInstalacion(), avisoSinConexion(),
    h('div', { class: 'campo' }, h('label', { for: 'nombre' }, 'Tu nombre'), selNombre),
    h('div', { class: 'campo' }, h('label', { for: 'pin' }, 'PIN de 6 dígitos'), inpPin),
    msg, btn));

  // Lista de nombres: del servicio si hay señal; si no, la última guardada.
  let usuarios = null;
  try {
    const r = await llamar('usuarios_login', {}, { reintentarRed: true, esperas: [2000] });
    usuarios = (r.usuarios || []).filter((u) => u.rol === 'residente');
    await db.metaSet('usuarios_login', usuarios);
  } catch (e) {
    usuarios = (await db.metaGet('usuarios_login')) || null;
    if (!usuarios) mostrarMsg('No se pudo cargar la lista de nombres. La primera vez necesitas señal.');
  }
  if (estado.pantalla !== 'login') return;
  const ultimo = await db.metaGet('ultimo_usuario_id');
  selNombre.replaceChildren(h('option', { value: '' }, 'Elige tu nombre'),
    ...(usuarios || []).map((u) => h('option', { value: u.id }, u.nombre)));
  if (ultimo && (usuarios || []).some((u) => u.id === ultimo)) selNombre.value = ultimo;
  revisar();
}

async function cerrarSesionLocal(mensaje) {
  await sesionMod.borrar();
  estado.sesion = null;
  await mostrarLogin(mensaje);
}

// ---------- Inicio: Mis reportes ----------
function estadoReporte(r) {
  const pend = Number(r.fotos_pendientes) || 0;
  if (r.semana_cerrada) {
    return { texto: pend ? `Solo lectura, faltan ${pend} ${plural(pend, 'foto', 'fotos')}` : 'Solo lectura (semana cerrada)', clase: pend ? 'aviso' : 'neutro' };
  }
  if (pend) return { texto: `Enviado, fotos por subir (${pend} de ${r.fotos})`, clase: 'aviso' };
  return { texto: 'Enviado', clase: 'ok' };
}

async function mostrarInicio() { estado.pantalla = 'inicio'; await pintarInicio(); }

const ETIQUETA_LOCAL = {
  borrador: { texto: 'Borrador', clase: 'aviso' },
  pendiente: { texto: 'Por enviar', clase: 'aviso' },
  enviando: { texto: 'Enviando', clase: 'aviso' },
  error: { texto: 'Con error', clase: 'neutro' },
};

async function pintarInicio() {
  if (estado.pantalla !== 'inicio' || !estado.sesion) return;
  const uid = estado.sesion.usuario.id;
  const [cat, rep, sync, todos] = await Promise.all([
    db.metaGet('catalogos'), db.metaGet('mis_reportes'), db.metaGet('ultima_sync'), db.listar('reportes')]);
  if (estado.pantalla !== 'inicio') return;
  const sedes = new Map(((cat && cat.sedes) || []).map((s) => [s.sede_id, s]));
  const locales = todos.filter((r) => r.estado !== 'enviado' && (!r.usuario_id || r.usuario_id === uid))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const borradores = locales.filter((r) => r.estado === 'borrador').length;
  const porEnviar = locales.length - borradores;
  const idsLocales = new Set(locales.map((r) => r.reporte_id));

  const nombreSede = (id) => { const s = sedes.get(id); return s ? `${id}: ${s.nombre}` : id; };
  const filasLocales = locales.map((r) => {
    const e = ETIQUETA_LOCAL[r.estado] || ETIQUETA_LOCAL.borrador;
    const n = (r.actividades || []).length;
    return h('button', { class: 'fila fila-boton', type: 'button', onclick: () => abrirFormulario(r) },
      h('div', { class: 'fecha' }, formatearFecha(r.fecha)),
      h('div', null,
        h('div', { class: 'sede' }, nombreSede(r.sede_id)),
        h('div', { class: 'detalle' }, `${n} ${plural(n, 'actividad', 'actividades')}${r.clima ? `. ${r.clima}.` : ''}`),
        h('span', { class: `etiqueta ${e.clase}` }, e.texto)));
  });
  const filasServidor = ((rep && rep.reportes) || []).filter((r) => !idsLocales.has(r.reporte_id)).map((r) => {
    const e = estadoReporte(r);
    return h('div', { class: 'fila' },
      h('div', { class: 'fecha' }, formatearFecha(r.fecha)),
      h('div', null,
        h('div', { class: 'sede' }, nombreSede(r.sede_id)),
        h('div', { class: 'detalle' },
          `${r.actividades} ${plural(r.actividades, 'actividad', 'actividades')}, ${r.fotos} ${plural(r.fotos, 'foto', 'fotos')}` +
          (r.clima ? `. ${r.clima}.` : '')),
        h('span', { class: `etiqueta ${e.clase}` }, e.texto)));
  });
  const filas = [...filasLocales, ...filasServidor];

  const partes = [];
  if (porEnviar) partes.push(`${porEnviar} ${plural(porEnviar, 'reporte', 'reportes')} por enviar`);
  if (borradores) partes.push(`${borradores} ${plural(borradores, 'borrador', 'borradores')}`);

  const btnActualizar = h('button', { class: 'secundario pequeno', onclick: () => refrescar({ manual: true }) },
    estado.refrescando ? 'Actualizando…' : 'Actualizar');
  btnActualizar.disabled = estado.refrescando;
  const puedeNuevo = !!(cat && cat.sedes.some((s) => s.estado === 'activa'));
  const btnNuevo = h('button', { class: 'primario', onclick: abrirNuevo }, 'Nuevo reporte');
  btnNuevo.disabled = !puedeNuevo;

  raiz.replaceChildren(
    cabecera(estado.sesion.usuario.nombre, h('button', { onclick: () => { estado.pantalla = 'cuenta'; pintarCuenta(); } }, 'Cuenta')),
    h('main', { class: 'contenido' },
      avisoVersionNueva(), avisoInstalacion(), avisoSinConexion(),
      estado.errorRefresco ? nota(estado.errorRefresco, 'error') : null,
      h('div', { class: 'resumen' },
        h('div', null,
          h('div', { class: 'estado' }, partes.length ? partes.join(' y ') : 'Nada pendiente por enviar'),
          h('div', { class: 'sub' }, sync ? `Datos actualizados ${haceCuanto(sync)}` : 'Aún no se han descargado los datos')),
        btnActualizar),
      btnNuevo,
      !puedeNuevo && cat ? h('p', { class: 'vacio' }, 'No tienes sedes activas para reportar. Avisa a la oficina.') : null,
      !cat ? h('p', { class: 'vacio' }, 'Para crear reportes, primero necesitas descargar los catálogos con señal.') : null,
      filas.length ? h('div', { class: 'lista' }, filas)
        : h('p', { class: 'vacio' }, sync ? 'No hay reportes en las últimas semanas.' : 'Cuando haya señal, aquí aparecerán tus reportes.')));
}

// ---------- Nuevo reporte y formulario ----------
const esMio = (r) => !r.usuario_id || r.usuario_id === estado.sesion.usuario.id;

async function abrirNuevo() {
  const [cat, rep, todos] = await Promise.all([db.metaGet('catalogos'), db.metaGet('mis_reportes'), db.listar('reportes')]);
  if (!cat) { avisar('Primero necesitas descargar los catálogos con señal.'); return; }
  estado.pantalla = 'nuevo';
  pantallaNuevo({ raiz, cat, hoy: hoyEstimado(cat), cabecera, nota,
    locales: todos.filter((r) => r.estado !== 'enviado' && esMio(r)),
    enviados: new Set(((rep && rep.reportes) || []).map((r) => r.reporte_id)),
    alCancelar: mostrarInicio, alAbrir: abrirFormulario });
}

// Fotos guardadas en el celular (comprimidas) mientras el reporte no se envía.
const fotosLocal = {
  async agregar(archivo, reporte, actividad) {
    const r = await comprimirFoto(archivo);
    const foto_id = idAleatorio(12);
    await db.poner('fotos', { foto_id, reporte_id: reporte.reporte_id, actividad_id: actividad.actividad_id,
      blob: r.blob, miniatura: r.miniatura, bytes: r.bytes, ancho: r.ancho, alto: r.alto, estado: 'local', creado_en: Date.now() });
    return { foto_id };
  },
  async miniatura(id) { const f = await db.obtener('fotos', id); return f ? f.miniatura : null; },
  quitar: (id) => db.borrar('fotos', id),
  async quitarDeReporte(reporte_id) {
    for (const f of await db.listar('fotos')) if (f.reporte_id === reporte_id) await db.borrar('fotos', f.foto_id);
  },
};

async function abrirFormulario(reporte) {
  const cat = await db.metaGet('catalogos');
  if (!cat) { avisar('No hay catálogos guardados. Conéctate para descargarlos.'); return; }
  if (!reporte.usuario_id) reporte.usuario_id = estado.sesion.usuario.id;
  if (!(await db.obtener('reportes', reporte.reporte_id))) await db.poner('reportes', reporte);
  estado.pantalla = 'formulario';
  pantallaFormulario({ raiz, reporte, cat, cabecera, nota,
    fotos: fotosLocal,
    guardar: (r) => db.poner('reportes', r),
    borrar: async (r) => { await fotosLocal.quitarDeReporte(r.reporte_id); await db.borrar('reportes', r.reporte_id); },
    salir: async () => {
      // Un borrador sin ningún dato no se conserva.
      if (esVacio(reporte)) await db.borrar('reportes', reporte.reporte_id);
      await mostrarInicio();
    } });
}

// ---------- Cuenta ----------
async function pintarCuenta() {
  if (estado.pantalla !== 'cuenta' || !estado.sesion) return;
  const [cat, sync, pend, fotosGuardadas] = await Promise.all([db.metaGet('catalogos'), db.metaGet('ultima_sync'), datos.pendientes(), db.listar('fotos')]);
  const persistente = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null;
  let uso = null;
  try { if (navigator.storage && navigator.storage.estimate) uso = await navigator.storage.estimate(); } catch (e) { /* sin dato */ }
  if (estado.pantalla !== 'cuenta') return;

  const itemsPorSede = (id) => ((cat && cat.items) || []).filter((i) => i.sede_id === id).length;
  const sedesFilas = ((cat && cat.sedes) || []).map((s) => h('div', { class: 'sede-fila' },
    h('div', { class: 'sede' }, `${s.sede_id}: ${s.nombre}`),
    h('div', { class: 'detalle' }, `Estado de la sede: ${s.estado}. ${itemsPorSede(s.sede_id)} ítems contractuales.`)));

  raiz.replaceChildren(
    cabecera('Cuenta', h('button', { onclick: () => { estado.pantalla = 'inicio'; pintarInicio(); } }, 'Volver')),
    h('main', { class: 'contenido' },
      avisoVersionNueva(), avisoSinConexion(),
      h('div', { class: 'bloque' }, h('h2', null, 'Tu usuario'),
        h('dl', null, h('dt', null, 'Nombre'), h('dd', null, estado.sesion.usuario.nombre),
          h('dt', null, 'Código'), h('dd', null, estado.sesion.usuario.id),
          h('dt', null, 'Sedes asignadas'), h('dd', null, (estado.sesion.sedes || []).join(', ') || 'Ninguna'),
          h('dt', null, 'Sesión vence'), h('dd', null, estado.sesion.expira_en ? String(estado.sesion.expira_en).slice(0, 10) : 'Sin dato'))),
      h('div', { class: 'bloque' }, h('h2', null, 'Guardado en este celular'),
        h('dl', null,
          h('dt', null, 'Catálogos'), h('dd', null, cat ? `${cat.sedes.length} ${plural(cat.sedes.length, 'sede', 'sedes')}, ${cat.items.length} ítems, ${cat.cargos.length} cargos, ${cat.clima.length} opciones de clima` : 'Sin descargar'),
          h('dt', null, 'Última actualización'), h('dd', null, sync ? haceCuanto(sync) : 'Nunca'),
          h('dt', null, 'Fecha del servidor'), h('dd', null, cat && cat.hoy ? cat.hoy : 'Sin dato'),
          h('dt', null, 'Borradores y reportes por enviar'), h('dd', null, String(pend.length)),
          h('dt', null, 'Fotos guardadas'), h('dd', null, `${fotosGuardadas.length} (${bytesLegibles(fotosGuardadas.reduce((t, f) => t + (f.bytes || 0), 0))})`),
          h('dt', null, 'Almacenamiento protegido'), h('dd', null, persistente === null ? 'No disponible' : persistente ? 'Sí' : 'No'),
          h('dt', null, 'Espacio usado'), h('dd', null, uso && uso.usage !== undefined ? bytesLegibles(uso.usage) : 'Sin dato')),
        ...sedesFilas),
      estado.instalarEvento && !instalada() ? h('button', { class: 'primario', onclick: instalarAndroid }, 'Instalar app') : null,
      h('button', { class: 'secundario', onclick: () => refrescar({ manual: true }) }, 'Actualizar datos ahora'),
      h('button', { class: 'peligro', onclick: pedirCerrarSesion }, 'Cerrar sesión'),
      h('p', { class: 'vacio' }, `${CONFIG.NOMBRE_APP}, versión ${CONFIG.VERSION_APP}`)));
}

async function pedirCerrarSesion() {
  const pend = await datos.pendientes();
  const texto = pend.length
    ? `Tienes ${pend.length} ${plural(pend.length, 'reporte', 'reportes')} sin enviar. Se conservan en este celular, pero solo se enviarán cuando vuelvas a entrar con tu PIN. ¿Cerrar sesión?`
    : '¿Cerrar sesión?';
  if (window.confirm(texto)) await cerrarSesionLocal('');
}

function pintar() {
  if (estado.pantalla === 'inicio') pintarInicio();
  else if (estado.pantalla === 'cuenta') pintarCuenta();
  else if (estado.pantalla === 'login') mostrarLogin();
}

// ---------- Descarga de datos ----------
// Una sola descarga a la vez. Si el servicio dice que la sesión no sirve, se vuelve al PIN sin tocar lo guardado.
async function refrescar({ manual = false } = {}) {
  if (estado.refrescando || !estado.sesion) return;
  if (!navigator.onLine) { if (manual) avisar('Sin conexión. Se actualizará cuando haya señal.'); return; }
  estado.refrescando = true; estado.errorRefresco = '';
  if (estado.pantalla === 'inicio') pintarInicio();
  let sesionPerdida = false;
  try {
    await datos.descargarCatalogos(estado.sesion.token);
    await datos.descargarMisReportes(estado.sesion.token);
    await db.metaSet('ultima_sync', Date.now());
    if (manual) avisar('Datos actualizados.');
  } catch (e) {
    if (esErrorDeSesion(e)) sesionPerdida = true;
    else estado.errorRefresco = mensajeError(e);
  } finally {
    estado.refrescando = false;
  }
  if (sesionPerdida) {
    await cerrarSesionLocal('Tu sesión venció. Digita tu PIN para continuar. Lo guardado en este celular no se pierde.');
    return;
  }
  if (estado.pantalla === 'inicio') pintarInicio(); else if (estado.pantalla === 'cuenta') pintarCuenta();
}

// ---------- Arranque ----------
async function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const revisar = () => {
      if (reg.waiting && navigator.serviceWorker.controller) { estado.versionNueva = reg.waiting; pintar(); }
    };
    revisar();
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      if (nuevo) nuevo.addEventListener('statechange', () => { if (nuevo.state === 'installed') revisar(); });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (estado.recargar) location.reload(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  } catch (e) { console.warn('No se pudo registrar el service worker', e); }
}

async function iniciar() {
  window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); estado.instalarEvento = ev; pintar(); });
  window.addEventListener('online', () => { pintar(); refrescar(); });
  window.addEventListener('offline', pintar);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !estado.sesion) return;
    const t = await db.metaGet('ultima_sync');
    if (!t || Date.now() - t > CONFIG.MINUTOS_REFRESCO * 60000) refrescar();
  });
  registrarServiceWorker();

  try {
    estado.tipOculto = !!(await db.metaGet('tip_instalacion_oculto'));
    const s = await sesionMod.leer();
    if (s && sesionMod.vencidaLocalmente(s)) {
      await cerrarSesionLocal('Tu sesión venció. Digita tu PIN para continuar. Lo guardado en este celular no se pierde.');
    } else if (s) {
      estado.sesion = s;
      await mostrarInicio();
      refrescar();
    } else {
      await mostrarLogin();
    }
  } catch (e) {
    console.error(e);
    raiz.replaceChildren(h('main', { class: 'login' }, nota('No se pudo abrir el almacenamiento de este celular. Cierra la app y vuelve a abrirla.', 'error')));
  }
}

iniciar();
