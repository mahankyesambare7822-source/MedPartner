export type UserRole = 'login' | 'patient' | 'doctor';

export type Gender = 'Male' | 'Female' | 'Other';

export type RecordType =
  | 'X-Ray'
  | 'Lab Test / Blood Report'
  | 'CT / MRI Scan'
  | 'Ultrasound (USG)'
  | 'ECG / Echo'
  | 'Prescription'
  | 'Discharge Summary'
  | 'Pathology / Biopsy'
  | 'Other Medical Test';

export const ALL_RECORD_TYPES: RecordType[] = [
  'X-Ray',
  'Lab Test / Blood Report',
  'CT / MRI Scan',
  'Ultrasound (USG)',
  'ECG / Echo',
  'Prescription',
  'Discharge Summary',
  'Pathology / Biopsy',
  'Other Medical Test',
];

export type ConsentPurpose =
  | 'Emergency Care'
  | 'OPD Consultation'
  | 'Specialist Referral'
  | 'Follow-up Review';

export type ConsentStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVOKED'
  | 'EXPIRED';

export interface Patient {
  id: string; // e.g., HOSP-2026-001
  name: string;
  age: number;
  gender: Gender;
  bloodGroup?: string;
  phone: string; // 10-digit Indian phone number
  abhaNumber: string | null; // 14-digit formatted
  abhaVerified: boolean;
  registeredAt: string;
}

export interface ReportAttachment {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
}

export type ReportSourceOrigin = 'HOSPITAL_VERIFIED' | 'PATIENT_UPLOADED';

export interface MedicalRecord {
  id: string;
  recordCode: string; // e.g., REC-01, REC-02 (per patient)
  patientId: string;
  reportTitle: string; // e.g., Chest X-Ray PA View, CBC & HbA1c Panel
  facilityName: string; // Hospital / Diagnostic Centre Name
  diagnosingDoctor?: string; // Doctor who performed diagnosis/test
  doctorDepartment?: string;
  doctorHprId?: string;
  uploadedBy: ReportSourceOrigin;
  recordType: RecordType;
  recordDate: string; // YYYY-MM-DD
  clinicalNotes: string;
  attachment?: ReportAttachment;
  createdAt: string;
}

export interface SummaryBullet {
  id: string;
  text: string;
  sourceCode: string; // e.g., REC-01
  sourceRecordId: string;
  flagged: boolean;
  flagReason?: string;
}

export interface ClinicalSummarySection {
  key:
    | 'problemList'
    | 'currentMedications'
    | 'allergyHistory'
    | 'previousInterventions'
    | 'clinicallySignificantResults'
    | 'mostRecentAttendance';
  title: string;
  bullets: SummaryBullet[];
}

export interface ClinicalSummaryReview {
  consentId: string;
  patientId: string;
  generatedAt: string;
  executiveOverview: string;
  sourceRecordCount: number;
  dateSpanLabel: string;
  deidentifiedInput: string;
  sections: ClinicalSummarySection[];
  reviewStatus: 'DRAFT' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewedByHpr?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  editedByDoctor?: boolean;
}

export interface ConsentRequest {
  id: string; // e.g., CNS-2026-001
  patientId: string;
  patientName: string;
  doctorName: string;
  doctorHospital: string;
  doctorDepartment: string;
  doctorHprId: string;
  purpose: ConsentPurpose;
  recordTypes: RecordType[];
  dateFrom: string;
  dateTo: string;
  expiryHours: number;
  createdAt: string;
  approvedAt?: string;
  expiresAt?: string;
  revokedAt?: string;
  rejectedAt?: string;
  status: ConsentStatus;
}

export interface DoctorSession {
  name: string;
  hospitalName: string;
  department: string;
  hprId: string;
  loggedInAt: string;
}

export interface PatientSession {
  patientId: string;
  loginMethod: 'ABHA' | 'MOBILE';
  loggedInAt: string;
}

export interface SessionState {
  activeView: UserRole;
  doctor: DoctorSession | null;
  patient: PatientSession | null;
}

export interface MedPartnerStore {
  patients: Patient[];
  records: MedicalRecord[];
  consents: ConsentRequest[];
  summaryReviews: Record<string, ClinicalSummaryReview>; // keyed by consentId
}
