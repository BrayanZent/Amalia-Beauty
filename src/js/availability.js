export function computeAvailableSlots(dateStr, allSlots, bookings) {
  const activos = ['pendiente_abono', 'confirmada'];
  const horasTomadas = new Set(
    bookings
      .filter((b) => b.fecha === dateStr && activos.includes(b.estado))
      .map((b) => b.hora)
  );
  return allSlots.filter((h) => !horasTomadas.has(h));
}

export function isExpired(booking, nowMs = Date.now()) {
  if (booking.estado !== 'pendiente_abono') return false;
  return new Date(booking.expira_en).getTime() < nowMs;
}

export function computeExpiryTimestamp(fromDate = new Date(), minutesFromNow = 60) {
  return new Date(fromDate.getTime() + minutesFromNow * 60000).toISOString();
}
