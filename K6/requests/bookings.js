import http from 'k6/http';
import { check } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';
import { sleep } from 'k6';

// Métricas personalizadas
export const bookingDuration  = new Trend('booking_duration', true);
export const bookingErrors    = new Rate('booking_errors');
export const bookingsCreated  = new Counter('bookings_created');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000/v1';
const HEADERS  = { 'Content-Type': 'application/json', 'Accept': 'application/json' };

// Datos de prueba (data-driven)
const bookingsData = [
  { num_guests: 1, total_price: 200 },
  { num_guests: 2, total_price: 400 },
  { num_guests: 3, total_price: 600 },
  { num_guests: 1, total_price: 150 },
  { num_guests: 2, total_price: 350 },
];

/**
 * Crear una reserva y eliminarla al finalizar
 * para liberar la habitación (evita agotamiento de recursos)
 */
export function createAndCleanBooking(clientId, roomIds) {
  const data   = bookingsData[__VU % bookingsData.length];
  // Distribución inteligente de habitaciones entre VUs
  const roomId = roomIds[__VU % roomIds.length];

  // Fechas espaciadas (30-395 días) para evitar conflictos
  const daysOffset = 30 + ((__VU * 10 + __ITER) % 365);
  const checkInDate  = new Date(Date.now() + daysOffset * 86400000);
  const checkOutDate = new Date(checkInDate.getTime() + 2 * 86400000);

  const fmt = (d) => d.toISOString().split('T')[0];

  const payload = JSON.stringify({
    client_id:        clientId,
    room_id:          roomId,
    check_in:         fmt(checkInDate),
    check_out:        fmt(checkOutDate),
    status:           'Pending',
    num_guests:       data.num_guests,
    special_requests: `K6 VU-${__VU} ITER-${__ITER}`,
    total_price:      data.total_price,
    created_by:       'employee',
    created_by_id:    1,
  });

  // ── Crear reserva ─────────────────────────────────────
  const startTime = Date.now();
  const createRes = http.post(`${BASE_URL}/bookings/`, payload, {
    headers: HEADERS,
    tags: { name: 'create_booking', scenario: 'bookings' },
  });
  bookingDuration.add(Date.now() - startTime);

  const created = check(createRes, {
    'create_booking: Status 201':      (r) => r.status === 201,
    'create_booking: Tiene ID':        (r) => { try { return JSON.parse(r.body).id !== undefined; } catch { return false; } },
    'create_booking: Tiempo < 2000ms': (r) => r.timings.duration < 2000,
  });

  bookingErrors.add(!created);

  if (created) {
    bookingsCreated.add(1);
    try {
      const bookingId = JSON.parse(createRes.body).id;

      // ── Leer reserva (validar lectura exitosa) ────────
      const readRes = http.get(`${BASE_URL}/bookings/${bookingId}/`, {
        headers: HEADERS,
        tags: { name: 'get_booking', scenario: 'bookings' },
      });

      check(readRes, {
        'get_booking: Status 200':      (r) => r.status === 200,
        'get_booking: Datos correctos': (r) => {
          try { return JSON.parse(r.body).id === bookingId; } catch { return false; }
        },
      });

      // ── Eliminar reserva (liberar habitación) ─────────
      const deleteRes = http.del(`${BASE_URL}/bookings/${bookingId}/`, null, {
        headers: HEADERS,
        tags: { name: 'delete_booking', scenario: 'bookings' },
      });

      check(deleteRes, {
        'delete_booking: Status 200 o 204': (r) => r.status === 200 || r.status === 204,
      });

      // Reactivar disponibilidad de la habitación
      http.patch(`${BASE_URL}/rooms/${roomId}/`,
        JSON.stringify({ availability: true }), { headers: HEADERS });

    } catch (e) {
      console.error(`Error en cleanup: ${e}`);
    }
  }
  
  // Respetar rate limit de 30 req/min = 1 req cada 2s por VU
  sleep(3);

  return createRes;
}

export function getBookings() {
  const res = http.get(`${BASE_URL}/bookings/`, {
    headers: HEADERS,
    tags: { name: 'get_bookings', scenario: 'bookings' },
  });

  check(res, {
    'get_bookings: Status 200':  (r) => r.status === 200,
    'get_bookings: Tiene items': (r) => { try { return JSON.parse(r.body).items !== undefined; } catch { return false; } },
  });

  return res;
}
