import type { GeoPoint, WorkLocation } from './types';

const EARTH_RADIUS_M = 6371000;

/** Distância em metros entre dois pontos (fórmula de Haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface GeofenceResult {
  locationId: string | null;
  distanceM: number | null;
  inside: boolean;
}

/**
 * Encontra o local de trabalho mais próximo e informa se o ponto está dentro da cerca.
 * A precisão do GPS (accuracy) é descontada até 50 m para não punir leituras ruidosas.
 */
export function matchGeofence(point: GeoPoint, locations: Pick<WorkLocation, 'id' | 'lat' | 'lng' | 'radiusM'>[]): GeofenceResult {
  if (!locations.length) return { locationId: null, distanceM: null, inside: true };
  let best: GeofenceResult = { locationId: null, distanceM: Infinity, inside: false };
  for (const loc of locations) {
    const d = distanceMeters(point, loc);
    const slack = Math.min(point.accuracy ?? 0, 50);
    const inside = d - slack <= loc.radiusM;
    if ((inside && !best.inside) || (inside === best.inside && d < (best.distanceM ?? Infinity))) {
      best = { locationId: loc.id, distanceM: Math.round(d), inside };
    }
  }
  return best;
}

export function isValidCoordinate(p: unknown): p is GeoPoint {
  if (!p || typeof p !== 'object') return false;
  const { lat, lng } = p as GeoPoint;
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}
