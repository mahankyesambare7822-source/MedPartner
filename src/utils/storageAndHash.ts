import {
  ClinicalSummaryReview,
  ConsentRequest,
  MedPartnerStore,
  MedicalRecord,
  Patient,
  SessionState,
} from '../types';

export const STORE_KEY = 'medpartner_ehospital_store_v2';
export const SESSION_KEY = 'medpartner_ehospital_session_v2';

export function createEmptyStore(): MedPartnerStore {
  return {
    patients: [],
    records: [],
    consents: [],
    summaryReviews: {},
  };
}

export function createEmptySession(): SessionState {
  return {
    activeView: 'login',
    doctor: null,
    patient: null,
  };
}

export function loadStore(): MedPartnerStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return createEmptyStore();
    const parsed = JSON.parse(raw) as Partial<MedPartnerStore>;
    return {
      patients: Array.isArray(parsed.patients) ? parsed.patients : [],
      records: Array.isArray(parsed.records) ? parsed.records : [],
      consents: Array.isArray(parsed.consents) ? parsed.consents : [],
      summaryReviews:
        parsed.summaryReviews && typeof parsed.summaryReviews === 'object'
          ? parsed.summaryReviews
          : {},
    };
  } catch {
    return createEmptyStore();
  }
}

export function saveStore(store: MedPartnerStore): boolean {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function loadSession(): SessionState {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return createEmptySession();
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    const validViews = new Set(['login', 'patient', 'doctor']);
    const activeView =
      parsed.activeView && validViews.has(parsed.activeView)
        ? parsed.activeView
        : 'login';
    return {
      activeView,
      doctor: parsed.doctor || null,
      patient: parsed.patient || null,
    };
  } catch {
    return createEmptySession();
  }
}

export function saveSession(session: SessionState): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function resetAllDemoStorage(): {
  store: MedPartnerStore;
  session: SessionState;
} {
  const store = createEmptyStore();
  const session = createEmptySession();
  localStorage.removeItem(STORE_KEY);
  localStorage.removeItem(SESSION_KEY);
  saveStore(store);
  saveSession(session);
  return { store, session };
}

export function formatAbhaDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  if (digits.length !== 14) return digits;
  return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}-${digits.slice(10, 14)}`;
}

export function stripDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function generateInternalPatientId(patients: Patient[]): string {
  const year = new Date().getFullYear();
  let maxSeq = patients.length;
  for (const p of patients) {
    const match = p.id.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `HOSP-${year}-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function generateRecordCodeForPatient(
  records: MedicalRecord[],
  patientId: string
): string {
  const patientRecs = records.filter((r) => r.patientId === patientId);
  let maxSeq = patientRecs.length;
  for (const r of patientRecs) {
    const match = r.recordCode.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `REC-${String(maxSeq + 1).padStart(2, '0')}`;
}

export function generateConsentId(consents: ConsentRequest[]): string {
  const year = new Date().getFullYear();
  return `CNS-${year}-${String(consents.length + 1).padStart(3, '0')}`;
}

export function formatDisplayDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isConsentExpired(consent: ConsentRequest): boolean {
  if (consent.status === 'EXPIRED') return true;
  if (consent.status !== 'APPROVED' || !consent.expiresAt) return false;
  return new Date(consent.expiresAt).getTime() <= Date.now();
}

export function getEffectiveConsentStatus(
  consent: ConsentRequest
): ConsentRequest['status'] {
  if (consent.status === 'APPROVED' && isConsentExpired(consent)) {
    return 'EXPIRED';
  }
  return consent.status;
}

export function upsertSummaryReview(
  store: MedPartnerStore,
  review: ClinicalSummaryReview
): MedPartnerStore {
  return {
    ...store,
    summaryReviews: {
      ...store.summaryReviews,
      [review.consentId]: review,
    },
  };
}
