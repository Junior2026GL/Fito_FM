// Temporada navideña: del 1 de diciembre al 6 de enero
export const esTemporadaNavidena = (fecha = new Date()) => {
  const mes = fecha.getMonth();
  const dia = fecha.getDate();
  return mes === 11 || (mes === 0 && dia <= 6);
};
