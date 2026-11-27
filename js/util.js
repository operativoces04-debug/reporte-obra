// Utilidades pequeñas de interfaz y fechas.

// Crea un elemento: h('button', { class: 'x', onclick: fn }, 'texto', otroElemento)
export function h(etiqueta, atributos, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of hijos.flat()) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

export function plural(n, singular, plural) {
  return n === 1 ? singular : plural;
}

// '2026-11-23' -> 'lun 23 nov'. Se arma a mano (sin Intl) para que el resultado sea igual en todos los celulares.
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function formatearFecha(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS[dia]} ${d} ${MESES[m - 1]}`;
}

export function haceCuanto(ms, ahora = Date.now()) {
  const s = Math.floor((ahora - ms) / 1000);
  if (s < 60) return 'hace un momento';
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const hh = Math.floor(m / 60);
  if (hh < 24) return `hace ${hh} ${plural(hh, 'hora', 'horas')}`;
  const d = Math.floor(hh / 24);
  return `hace ${d} ${plural(d, 'día', 'días')}`;
}

export function bytesLegibles(n) {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
