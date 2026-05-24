import http from 'k6/http';
import { check } from 'k6';
import { Trend, Rate } from 'k6/metrics';

export const supplierDuration = new Trend('supplier_duration', true);
export const supplierErrors   = new Rate('supplier_errors');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000/v1';
const HEADERS  = { 'Content-Type': 'application/json', 'Accept': 'application/json' };

export function getSuppliers() {
  const startTime = Date.now();
  // Slash al final para evitar redirect 307
  const res = http.get(`${BASE_URL}/suppliers/`, {
    headers: HEADERS,
    tags: { name: 'get_suppliers', scenario: 'suppliers' },
  });
  supplierDuration.add(Date.now() - startTime);

  const success = check(res, {
    'get_suppliers: Status 200':      (r) => r.status === 200,
    'get_suppliers: Tiene items':     (r) => { try { return JSON.parse(r.body).items !== undefined; } catch { return false; } },
    'get_suppliers: Tiempo < 1500ms': (r) => r.timings.duration < 1500,
  });

  supplierErrors.add(!success);
  return res;
}
