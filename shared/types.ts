/**
 * JADS Ponto — tipos de domínio compartilhados entre Cloud Functions, app e painel.
 * Mantenha este arquivo sem dependências de runtime (apenas tipos).
 */

export type Role = 'employee' | 'manager' | 'admin' | 'kiosk';

/** Claims customizadas gravadas no token do Firebase Auth. */
export interface JadsClaims {
  tenantId?: string;
  role?: Role;
  employeeId?: string;
  deviceId?: string;
  superAdmin?: boolean;
}

export type PunchMethod =
  | 'app_gps' // ponto padrão no celular do colaborador, com geolocalização
  | 'app_qr' // colaborador lê o QR Code do local de trabalho
  | 'app_face' // selfie verificada contra o próprio modelo facial
  | 'kiosk_qr' // quiosque (PontoREP) lê o crachá QR do colaborador
  | 'kiosk_face' // quiosque identifica o colaborador pelo rosto (1:N, offline)
  | 'whatsapp'
  | 'web';

/** Identificador do coletor exigido no AFD (registro tipo 7, posições 071-072). */
export type CollectorId = '01' | '02' | '03' | '04' | '05';

export type PunchFlag =
  | 'OUTSIDE_GEOFENCE'
  | 'NO_LOCATION'
  | 'LOW_ACCURACY'
  | 'MOCK_LOCATION'
  | 'LATE_SYNC'
  | 'CLOCK_UNVERIFIED'
  | 'CLOCK_SKEW'
  | 'QR_TIME_MISMATCH'
  | 'FACE_LOW_SCORE'
  | 'DUPLICATE_NEARBY';

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracy?: number | null;
}

/** Payload enviado pelo dispositivo (app ou quiosque) para `syncPunches`. */
export interface PunchInput {
  /** UUID gerado no dispositivo — garante idempotência na sincronização. */
  id: string;
  employeeId: string;
  method: PunchMethod;
  /** Momento da marcação em epoch ms, segundo o relógio confiável do dispositivo. */
  markedAtMs: number;
  /** true se o relógio foi ancorado no horário do servidor desde a última abertura do app. */
  clockVerified: boolean;
  /** true se a marcação ficou na fila local antes de ser enviada. */
  queuedOffline: boolean;
  location?: (GeoPoint & { mocked?: boolean }) | null;
  /** Token lido do QR Code do local (método app_qr). */
  qrToken?: string | null;
  /** Token do crachá do colaborador (método kiosk_qr). */
  badgeToken?: string | null;
  /** Resultado do reconhecimento facial (métodos *_face). */
  face?: { score: number; liveness: boolean; modelVersion: string } | null;
  device: { id: string; model?: string | null; os?: string | null; appVersion?: string | null };
}

export interface PunchRecord {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeName: string;
  cpf: string;
  method: PunchMethod;
  collector: CollectorId;
  /** Data/hora da marcação (epoch ms). */
  markedAtMs: number;
  /** Data/hora da gravação no servidor (epoch ms). */
  recordedAtMs: number;
  /** "YYYY-MM-DD" no fuso da empresa — usado em consultas de espelho. */
  localDate: string;
  /** "HH:mm" no fuso da empresa. */
  localTime: string;
  online: boolean;
  location: (GeoPoint & { mocked?: boolean }) | null;
  locationId: string | null;
  distanceM: number | null;
  flags: PunchFlag[];
  face: { score: number; liveness: boolean; modelVersion: string } | null;
  device: PunchInput['device'];
  /** Atribuídos pelo sequenciador (NSR e hash encadeado do AFD). */
  nsr: number | null;
  hash: string | null;
  sequencedAtMs: number | null;
}

export interface TimeInterval {
  /** "HH:mm" */
  start: string;
  /** "HH:mm" — se menor que start, termina no dia seguinte (turno noturno). */
  end: string;
}

export interface Schedule {
  id: string;
  name: string;
  /** weekly: jornada por dia da semana. cycle: escalas como 12x36, 6x1 rotativa, etc. */
  kind: 'weekly' | 'cycle';
  /** Índice 0 = domingo … 6 = sábado. */
  weekly?: Record<string, TimeInterval[]>;
  cycle?: { startDate: string; pattern: TimeInterval[][] };
  toleranceMinutes: number;
}

export type LeaveType = 'ferias' | 'folga' | 'atestado' | 'afastamento' | 'licenca';

export interface Leave {
  id: string;
  employeeId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  status: 'pending' | 'approved' | 'rejected';
  notes?: string;
}

export interface Employee {
  id: string;
  uid: string | null;
  name: string;
  cpf: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  department?: string | null;
  role: Exclude<Role, 'kiosk'>;
  scheduleId: string | null;
  locationIds: string[];
  active: boolean;
  admissionDate?: string | null;
  terminationDate?: string | null;
  faceEnrolled: boolean;
  badgeTokenHash?: string | null;
  mustChangePassword?: boolean;
  allowedMethods?: PunchMethod[];
  consents?: Record<string, { accepted: boolean; version: string; atMs: number }>;
  admissionChecklist?: Record<string, boolean>;
}

export interface WorkLocation {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  radiusM: number;
  active: boolean;
}

export interface TenantBrand {
  appName: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string | null;
}

export interface TenantSettings {
  timezone: string;
  requireGeofence: boolean;
  allowOffline: boolean;
  /** Dias até uma marcação offline ser sinalizada como sincronização tardia. */
  lateSyncHours: number;
  faceMatchThreshold: number;
  features: {
    gps: boolean;
    qr: boolean;
    face: boolean;
    kiosk: boolean;
    whatsapp: boolean;
    payslips: boolean;
    leaves: boolean;
  };
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  legalName: string;
  /** CNPJ (14 dígitos) ou CPF (11) do empregador. */
  employerId: string;
  employerIdType: '1' | '2';
  address: string;
  status: 'trial' | 'active' | 'suspended' | 'cancelled';
  plan: string;
  brand: TenantBrand;
  settings: TenantSettings;
}

export type OccurrenceType =
  | 'ODD_PUNCHES'
  | 'MISSING_PUNCHES'
  | 'ABSENCE'
  | 'PUNCH_DURING_LEAVE'
  | 'LATE_ARRIVAL'
  | 'EARLY_LEAVE'
  | 'OVERTIME'
  | 'EXCESS_OVERTIME'
  | 'SHORT_BREAK'
  | 'SHORT_REST'
  | 'SUSPICIOUS_PUNCH';

export interface Occurrence {
  type: OccurrenceType;
  employeeId: string;
  date: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  minutes?: number;
  punchIds?: string[];
}

export interface AdjustmentRequest {
  id: string;
  employeeId: string;
  /** include: incluir marcação esquecida. disregard: desconsiderar marcação existente. */
  kind: 'include' | 'disregard';
  date: string;
  time?: string;
  punchId?: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface PunchAdjustment {
  id: string;
  employeeId: string;
  kind: 'include' | 'disregard';
  date: string;
  time?: string;
  punchId?: string;
  reason: string;
  requestId: string | null;
  approvedBy: string;
  approvedAtMs: number;
}

export const DEFAULT_SETTINGS: TenantSettings = {
  timezone: 'America/Sao_Paulo',
  requireGeofence: false,
  allowOffline: true,
  lateSyncHours: 72,
  faceMatchThreshold: 0.72,
  features: {
    gps: true,
    qr: true,
    face: false,
    kiosk: true,
    whatsapp: false,
    payslips: true,
    leaves: true,
  },
};

export const DEFAULT_BRAND: TenantBrand = {
  appName: 'JADS Ponto',
  primaryColor: '#0B5FFF',
  secondaryColor: '#0A1F44',
  logoUrl: null,
};

export const METHOD_LABEL: Record<PunchMethod, string> = {
  app_gps: 'App (GPS)',
  app_qr: 'App (QR do local)',
  app_face: 'App (facial)',
  kiosk_qr: 'Quiosque (crachá QR)',
  kiosk_face: 'Quiosque (facial)',
  whatsapp: 'WhatsApp',
  web: 'Navegador',
};

export const OCCURRENCE_LABEL: Record<OccurrenceType, string> = {
  ODD_PUNCHES: 'Marcação ímpar',
  MISSING_PUNCHES: 'Ponto faltante',
  ABSENCE: 'Falta',
  PUNCH_DURING_LEAVE: 'Batida durante férias/folga',
  LATE_ARRIVAL: 'Atraso',
  EARLY_LEAVE: 'Saída antecipada',
  OVERTIME: 'Hora extra',
  EXCESS_OVERTIME: 'Hora extra acima de 2h',
  SHORT_BREAK: 'Intervalo intrajornada menor que 1h',
  SHORT_REST: 'Interjornada menor que 11h',
  SUSPICIOUS_PUNCH: 'Marcação suspeita',
};

export const FLAG_LABEL: Record<PunchFlag, string> = {
  OUTSIDE_GEOFENCE: 'Fora da cerca virtual',
  NO_LOCATION: 'Sem localização',
  LOW_ACCURACY: 'GPS impreciso',
  MOCK_LOCATION: 'Localização falsa detectada',
  LATE_SYNC: 'Sincronizada com atraso',
  CLOCK_UNVERIFIED: 'Relógio do aparelho não verificado',
  CLOCK_SKEW: 'Relógio do aparelho divergente',
  QR_TIME_MISMATCH: 'QR Code fora da janela de tempo',
  FACE_LOW_SCORE: 'Reconhecimento facial com baixa confiança',
  DUPLICATE_NEARBY: 'Marcação duplicada em menos de 1 minuto',
};
