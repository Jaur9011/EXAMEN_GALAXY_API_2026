/**
 * K6 - All Tests Combined
 * Ejecuta Load + Stress + Spike en un solo script
 * genera un único reporte HTML con los 3 escenarios
 *
 * Ejecución:
 *   k6 run --out json=results/all_results.json scripts/all-bookings.js
 */

import { sleep, group } from 'k6';
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js';

import { createAndCleanBooking, bookingErrors, bookingsCreated } from '../requests/bookings.js';
import { getSuppliers, supplierErrors } from '../requests/suppliers.js';
import { setupRooms, getClientId } from '../requests/setup.js';

export const options = {
  scenarios: {
    // ── LOAD TEST: carga normal (2-3 VUs) ─────────────────
    load_test: {
      executor:            'ramping-vus',
      startVUs:            0,
      stages: [
        { duration: '10s', target: 2 },  // Calentamiento
        { duration: '20s', target: 3 },  // Carga normal
        { duration: '20s', target: 3 },  // Mantener
        { duration: '10s', target: 0 },  // Enfriamiento
      ],
      gracefulRampDown:    '10s',
      env: { SCENARIO: 'load' },
      tags: { test: 'load' },
    },

    // ── STRESS TEST: alta concurrencia (3-6 VUs) ──────────
    stress_test: {
      executor:            'ramping-vus',
      startVUs:            0,
      startTime:           '70s',   // Inicia después del load test
      stages: [
        { duration: '15s', target: 3 },  // Calentamiento
        { duration: '20s', target: 6 },  // Incremento
        { duration: '30s', target: 6 },  // Mantener stress
        { duration: '15s', target: 3 },  // Recuperación
        { duration: '10s', target: 0 },  // Enfriamiento
      ],
      gracefulRampDown:    '10s',
      env: { SCENARIO: 'stress' },
      tags: { test: 'stress' },
    },

    // ── SPIKE TEST: pico súbito (2-8 VUs) ─────────────────
    spike_test: {
      executor:            'ramping-vus',
      startVUs:            0,
      startTime:           '165s',  // Inicia después del stress test
      stages: [
        { duration: '5s',  target: 2 },  // Línea base
        { duration: '5s',  target: 8 },  // ⚡ PICO!
        { duration: '15s', target: 8 },  // Mantener pico
        { duration: '10s', target: 2 },  // Recuperación
        { duration: '5s',  target: 0 },  // Enfriamiento
      ],
      gracefulRampDown:    '10s',
      env: { SCENARIO: 'spike' },
      tags: { test: 'spike' },
    },
  },

  // Thresholds globales + por escenario
  thresholds: {
    // Globales
    'http_req_duration':                     ['p(95)<4000'],
    'http_req_failed':                       ['rate<0.90'],

    // Load Test
    'http_req_duration{test:load}':          ['p(95)<1100'],
    'http_req_failed{test:load}':            ['rate<0.10'],

    // Stress Test
    'http_req_duration{test:stress}':        ['p(95)<900'],
    'http_req_failed{test:stress}':          ['rate<0.70'],

    // Spike Test
    'http_req_duration{test:spike}':         ['p(95)<4000'],
    'http_req_failed{test:spike}':           ['rate<0.90'],

    // Suppliers siempre al 100%
    'supplier_errors':                       ['rate<0.05'],
    'booking_errors':                        ['rate<0.90'],
  },

  tags: {
    project:     'booking-api',
    exam:        'final-integrador',
    environment: 'local',
    tool:        'k6',
  },
};

// Setup: obtener habitaciones existentes
export function setup() {
  const roomIds  = setupRooms(10);
  const clientId = getClientId();
  console.log(`Setup: clientId=${clientId}, rooms=${roomIds.length}`);
  return { roomIds, clientId };
}

// Función principal — misma lógica para los 3 escenarios
export default function (data) {
  const { roomIds, clientId } = data;
  const scenario = __ENV.SCENARIO || 'load';

  group(`Escenario 1 - Crear Reservas [${scenario}]`, function () {
    createAndCleanBooking(clientId, roomIds);
    sleep(scenario === 'spike' ? 0.3 : 0.5);
  });

  group(`Escenario 2 - Consultar Proveedores [${scenario}]`, function () {
    getSuppliers();
    sleep(0.3);
  });
}

// Reporte único con los 3 escenarios
export function handleSummary(data) {
  // Métricas por escenario
  const getMetric = (metric, tag) => {
    const key = tag ? `${metric}{test:${tag}}` : metric;
    return data.metrics[key];
  };

  const p95Load   = getMetric('http_req_duration', 'load')?.values?.['p(95)']?.toFixed(2);
  const p95Stress = getMetric('http_req_duration', 'stress')?.values?.['p(95)']?.toFixed(2);
  const p95Spike  = getMetric('http_req_duration', 'spike')?.values?.['p(95)']?.toFixed(2);

  const errLoad   = (getMetric('http_req_failed', 'load')?.values?.rate * 100)?.toFixed(2);
  const errStress = (getMetric('http_req_failed', 'stress')?.values?.rate * 100)?.toFixed(2);
  const errSpike  = (getMetric('http_req_failed', 'spike')?.values?.rate * 100)?.toFixed(2);

  const totalBookings = data.metrics.bookings_created?.values?.count;

  console.log('\n========== RESUMEN COMPLETO - LOAD / STRESS / SPIKE ==========');
  console.log(`LOAD   - P95: ${p95Load}ms  | Error Rate: ${errLoad}%`);
  console.log(`STRESS - P95: ${p95Stress}ms  | Error Rate: ${errStress}%`);
  console.log(`SPIKE  - P95: ${p95Spike}ms  | Error Rate: ${errSpike}%`);
  console.log(`Total bookings creados: ${totalBookings}`);
  console.log('==============================================================\n');

  return {
    'results/all_report.html':   htmlReport(data, {
      title: 'BookingAPI - K6 Report: Load + Stress + Spike',
    }),
    'results/all_results.json':  JSON.stringify(data, null, 2),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}
