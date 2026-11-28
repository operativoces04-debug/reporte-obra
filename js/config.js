// Configuración de la app. Si cambia la dirección del servicio, se cambia solo aquí.
export const CONFIG = {
  NOMBRE_APP: 'Reporte de Obra',
  // Debe coincidir con VERSION en sw.js. Se sube en los dos sitios con cada publicación.
  VERSION_APP: '0.2.0',
  URL_SERVICIO: 'https://script.google.com/macros/s/AKfycbwPEB2cuDQ6JllxeBn_eZ0EO6FDf0uwNUWG7w_odHOUIZQjaz13epCENKWVhaAx68fK/exec',
  // Si los datos tienen más de estos minutos, se actualizan al volver a la app con señal.
  MINUTOS_REFRESCO: 5,
  // Semanas de reportes que se piden a mis_reportes (el servicio acepta de 1 a 12).
  SEMANAS_MIS_REPORTES: 4,
};
