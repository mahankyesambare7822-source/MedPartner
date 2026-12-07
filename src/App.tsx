import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DoctorPortal, HospitalReportDraft } from './components/DoctorPortal';
import { Login } from './components/Login';
import { PatientPortal } from './components/PatientPortal';
import { PortalHeader } from './components/PortalHeader';
import {
  ClinicalSummaryReview,
  ConsentPurpose,
  ConsentRequest,
  DoctorSession,
  Gender,
  MedPartnerStore,
  MedicalRecord,
  Patient,
  PatientSession,
  RecordType,
  ReportAttachment,
  SessionState,
  UserRole,
} from './types';
import {
  generateConsentId,
  generateInternalPatientId,
  generateRecordCodeForPatient,
  loadSession,
  loadStore,
  resetAllDemoStorage,
  saveSession,
  saveStore,
  SESSION_KEY,
  STORE_KEY,
  upsertSummaryReview,
} from './utils/storageAndHash';

export default function App() {
  const [store, setStore] = useState<MedPartnerStore>(() => loadStore());
  const [session, setSession] = useState<SessionState>(() => loadSession());

  const storeRef = useRef<MedPartnerStore>(store);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  // Cross-tab localStorage sync
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORE_KEY) {
        const latest = loadStore();
        storeRef.current = latest;
        setStore(latest);
      }
      if (event.key === SESSION_KEY) {
        setSession(loadSession());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const commitStore = useCallback((next: MedPartnerStore): boolean => {
    const saved = saveStore(next);
    if (!saved) return false;
    storeRef.current = next;
    setStore(next);
    return true;
  }, []);

  const updateSession = useCallback(
    (updater: (prev: SessionState) => SessionState) => {
      setSession((prev) => {
        const next = updater(prev);
        saveSession(next);
        return next;
      });
    },
    []
  );

  const activePatient = useMemo(() => {
    if (!session.patient) return null;
    return (
      store.patients.find((p) => p.id === session.patient?.patientId) || null
    );
  }, [session.patient, store.patients]);

  const handleSwitchRole = useCallback(
    (role: UserRole) => {
      updateSession((prev) => ({ ...prev, activeView: role }));
    },
    [updateSession]
  );

  const handleSignOutCurrent = useCallback(() => {
    updateSession((prev) => {
      if (prev.activeView === 'doctor') {
        return { ...prev, doctor: null, activeView: 'login' };
      }
      if (prev.activeView === 'patient') {
        return { ...prev, patient: null, activeView: 'login' };
      }
      return { ...prev, activeView: 'login' };
    });
  }, [updateSession]);

  // Patient self-registration + immediate sign-in to their new e-Hospital File
  const handleRegisterAndLoginPatient = useCallback(
    (data: {
      name: string;
      age: number;
      gender: Gender;
      bloodGroup?: string;
      phone: string;
      abhaNumber: string | null;
      abhaVerified: boolean;
    }) => {
      const current = storeRef.current;
      const newPatient: Patient = {
        id: generateInternalPatientId(current.patients),
        name: data.name,
        age: data.age,
        gender: data.gender,
        bloodGroup: data.bloodGroup,
        phone: data.phone,
        abhaNumber: data.abhaNumber,
        abhaVerified: data.abhaVerified,
        registeredAt: new Date().toISOString(),
      };

      commitStore({
        ...current,
        patients: [...current.patients, newPatient],
      });

      updateSession((prev) => ({
        ...prev,
        patient: {
          patientId: newPatient.id,
          loginMethod: data.abhaNumber ? 'ABHA' : 'MOBILE',
          loggedInAt: new Date().toISOString(),
        },
        activeView: 'patient',
      }));
    },
    [commitStore, updateSession]
  );

  const handlePatientLogin = useCallback(
    (patientSession: PatientSession) => {
      updateSession((prev) => ({
        ...prev,
        patient: patientSession,
        activeView: 'patient',
      }));
    },
    [updateSession]
  );

  const handleDoctorLogin = useCallback(
    (doctorSession: DoctorSession) => {
      updateSession((prev) => ({
        ...prev,
        doctor: doctorSession,
        activeView: 'doctor',
      }));
    },
    [updateSession]
  );

  const handleLinkPatientAbha = useCallback(
    (patientId: string, abhaNumber: string) => {
      const current = storeRef.current;
      commitStore({
        ...current,
        patients: current.patients.map((p) =>
          p.id === patientId ? { ...p, abhaNumber, abhaVerified: true } : p
        ),
      });
    },
    [commitStore]
  );

  // Patient adds X-Ray, Lab Test, Scan, ECG, Prescription, or Discharge Summary to their e-Hospital File
  const handleAddPatientReport = useCallback(
    (data: {
      patientId: string;
      reportTitle: string;
      facilityName: string;
      diagnosingDoctor?: string;
      recordType: RecordType;
      recordDate: string;
      clinicalNotes: string;
      attachment?: ReportAttachment;
    }): { ok: boolean; record?: MedicalRecord; error?: string } => {
      const current = storeRef.current;
      const recordCode = generateRecordCodeForPatient(
        current.records,
        data.patientId
      );

      const newRecord: MedicalRecord = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        recordCode,
        patientId: data.patientId,
        reportTitle: data.reportTitle,
        facilityName: data.facilityName,
        diagnosingDoctor: data.diagnosingDoctor,
        uploadedBy: 'PATIENT_UPLOADED',
        recordType: data.recordType,
        recordDate: data.recordDate,
        clinicalNotes: data.clinicalNotes,
        attachment: data.attachment,
        createdAt: new Date().toISOString(),
      };

      const saved = commitStore({
        ...current,
        records: [...current.records, newRecord],
      });

      if (!saved) {
        return {
          ok: false,
          error:
            'Browser localStorage quota exceeded. Please upload a smaller image/PDF file or save without attachment.',
        };
      }

      return { ok: true, record: newRecord };
    },
    [commitStore]
  );

  // Hospital / Doctor directly pushes 1 or multiple verified diagnostic reports onto a patient's ID
  const handleHospitalUploadReports = useCallback(
    (
      patientId: string,
      drafts: Omit<HospitalReportDraft, 'id'>[]
    ): { ok: boolean; records?: MedicalRecord[]; error?: string } => {
      const current = storeRef.current;
      const workingRecords = [...current.records];
      const addedRecords: MedicalRecord[] = [];

      for (const draft of drafts) {
        const recordCode = generateRecordCodeForPatient(
          workingRecords,
          patientId
        );
        const rec: MedicalRecord = {
          id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          recordCode,
          patientId,
          reportTitle: draft.reportTitle,
          facilityName: draft.facilityName,
          diagnosingDoctor: draft.diagnosingDoctor,
          doctorDepartment: draft.doctorDepartment,
          doctorHprId: draft.doctorHprId,
          uploadedBy: 'HOSPITAL_VERIFIED',
          recordType: draft.recordType,
          recordDate: draft.recordDate,
          clinicalNotes: draft.clinicalNotes,
          attachment: draft.attachment,
          createdAt: new Date().toISOString(),
        };
        workingRecords.push(rec);
        addedRecords.push(rec);
      }

      const saved = commitStore({
        ...current,
        records: workingRecords,
      });

      if (!saved) {
        return {
          ok: false,
          error:
            'Browser localStorage quota exceeded while uploading attachments. Try smaller image/PDF files.',
        };
      }

      return { ok: true, records: addedRecords };
    },
    [commitStore]
  );

  const handleDeletePatientReport = useCallback(
    (recordId: string) => {
      const current = storeRef.current;
      commitStore({
        ...current,
        records: current.records.filter((r) => r.id !== recordId),
      });
    },
    [commitStore]
  );

  // Doctor Consent Request
  const handleCreateConsentRequest = useCallback(
    (data: {
      patient: Patient;
      purpose: ConsentPurpose;
      recordTypes: RecordType[];
      dateFrom: string;
      dateTo: string;
      expiryHours: number;
    }): ConsentRequest => {
      const current = storeRef.current;
      const doc = session.doctor!;
      const newConsent: ConsentRequest = {
        id: generateConsentId(current.consents),
        patientId: data.patient.id,
        patientName: data.patient.name,
        doctorName: doc.name,
        doctorHospital: doc.hospitalName,
        doctorDepartment: doc.department,
        doctorHprId: doc.hprId,
        purpose: data.purpose,
        recordTypes: data.recordTypes,
        dateFrom: data.dateFrom,
        dateTo: data.dateTo,
        expiryHours: data.expiryHours,
        createdAt: new Date().toISOString(),
        status: 'PENDING',
      };

      commitStore({
        ...current,
        consents: [...current.consents, newConsent],
      });

      return newConsent;
    },
    [commitStore, session.doctor]
  );

  // Patient Consent Actions
  const handleApproveConsent = useCallback(
    (consentId: string) => {
      const current = storeRef.current;
      const now = new Date();
      commitStore({
        ...current,
        consents: current.consents.map((c) =>
          c.id === consentId
            ? {
                ...c,
                status: 'APPROVED',
                approvedAt: now.toISOString(),
                expiresAt: new Date(
                  now.getTime() + c.expiryHours * 60 * 60 * 1000
                ).toISOString(),
              }
            : c
        ),
      });
    },
    [commitStore]
  );

  const handleRejectConsent = useCallback(
    (consentId: string) => {
      const current = storeRef.current;
      commitStore({
        ...current,
        consents: current.consents.map((c) =>
          c.id === consentId
            ? {
                ...c,
                status: 'REJECTED',
                rejectedAt: new Date().toISOString(),
              }
            : c
        ),
      });
    },
    [commitStore]
  );

  const handleRevokeConsent = useCallback(
    (consentId: string) => {
      const current = storeRef.current;
      commitStore({
        ...current,
        consents: current.consents.map((c) =>
          c.id === consentId
            ? {
                ...c,
                status: 'REVOKED',
                revokedAt: new Date().toISOString(),
              }
            : c
        ),
      });
    },
    [commitStore]
  );

  const handleSaveSummaryReview = useCallback(
    (review: ClinicalSummaryReview) => {
      const current = storeRef.current;
      commitStore(upsertSummaryReview(current, review));
    },
    [commitStore]
  );

  const handleClearSavedSummary = useCallback(
    (consentId: string) => {
      const current = storeRef.current;
      const nextReviews = { ...current.summaryReviews };
      delete nextReviews[consentId];
      commitStore({
        ...current,
        summaryReviews: nextReviews,
      });
    },
    [commitStore]
  );

  const handleResetAllDemoData = useCallback(() => {
    const { store: cleanStore, session: cleanSession } = resetAllDemoStorage();
    storeRef.current = cleanStore;
    setStore(cleanStore);
    setSession(cleanSession);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#111827]">
      <PortalHeader
        session={session}
        activePatient={activePatient}
        onSwitchRole={handleSwitchRole}
        onSignOutCurrent={handleSignOutCurrent}
        onResetAllDemoData={handleResetAllDemoData}
      />

      <main className="flex-1">
        {session.activeView === 'login' && (
          <Login
            patients={store.patients}
            onRegisterAndLoginPatient={handleRegisterAndLoginPatient}
            onPatientLogin={handlePatientLogin}
            onDoctorLogin={handleDoctorLogin}
          />
        )}

        {session.activeView === 'patient' && (
          <PatientPortal
            session={session.patient}
            patient={activePatient}
            patients={store.patients}
            records={store.records}
            consents={store.consents}
            onPatientLogin={handlePatientLogin}
            onLinkAbha={handleLinkPatientAbha}
            onAddPatientReport={handleAddPatientReport}
            onDeletePatientReport={handleDeletePatientReport}
            onApproveConsent={handleApproveConsent}
            onRejectConsent={handleRejectConsent}
            onRevokeConsent={handleRevokeConsent}
            onNavigateLogin={() => handleSwitchRole('login')}
          />
        )}

        {session.activeView === 'doctor' && (
          <DoctorPortal
            session={session.doctor}
            patients={store.patients}
            records={store.records}
            consents={store.consents}
            summaryReviews={store.summaryReviews}
            onDoctorLogin={handleDoctorLogin}
            onCreateConsentRequest={handleCreateConsentRequest}
            onHospitalUploadReports={handleHospitalUploadReports}
            onSaveSummaryReview={handleSaveSummaryReview}
            onClearSavedSummary={handleClearSavedSummary}
            onNavigatePatient={() => handleSwitchRole('patient')}
          />
        )}
      </main>

      <footer className="bg-white border-t border-[#D5DCE6] mt-12">
        <div className="max-w-[1440px] mx-auto px-8 py-4 flex items-center justify-between text-xs text-[#64748B]">
          <div>
            MedPartner — ABHA-Based Personal e-Hospital File &amp; AI Clinical
            Summary Portal
          </div>
          <div>
            Stored locally in browser localStorage · Offline AI Clinical
            Summarizer
          </div>
        </div>
      </footer>
    </div>
  );
}
