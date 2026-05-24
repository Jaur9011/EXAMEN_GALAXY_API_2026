import http from 'k6/http';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000/v1';
const HEADERS  = { 'Content-Type': 'application/json', 'Accept': 'application/json' };

/**
 * Obtener IDs de habitaciones ya existentes y disponibles
 * En lugar de crear nuevas, usamos las que ya existen en la BD
 */
export function setupRooms(count) {
  console.log('Setup: Obteniendo habitaciones existentes...');

  const res = http.get(`${BASE_URL}/rooms/?page_size=100`, { headers: HEADERS });

  if (res.status !== 200) {
    console.error(`Error obteniendo rooms: ${res.status} - ${res.body}`);
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; // fallback
  }

  try {
    const body    = JSON.parse(res.body);
    const rooms   = body.items || [];
    const roomIds = rooms.map(r => r.id);

    // Reactivar disponibilidad de todas
    for (const id of roomIds) {
      http.patch(`${BASE_URL}/rooms/${id}/`,
        JSON.stringify({ availability: true }), { headers: HEADERS });
    }

    console.log(`Setup: ${roomIds.length} habitaciones disponibles: [${roomIds.join(', ')}]`);
    return roomIds.length > 0 ? roomIds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  } catch (e) {
    console.error(`Error parseando rooms: ${e}`);
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  }
}

export function getClientId() {
  return 21;
}