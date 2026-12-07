import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FileImage,
  FilePlus2,
  FileSearch,
  FileText,
  Lock,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  ALL_RECORD_TYPES,
  ClinicalSummaryReview,
  ClinicalSummarySection,
  ConsentPurpose,
  ConsentRequest,
  DoctorSession,
  MedicalRecord,
  Patient,
  RecordType,
  ReportAttachment,
} from '../types';
import {
  evaluateBulletGrounding,
  generateOfflineClinicalSummary,
} from '../utils/clinicalSummarizer';
import {
  formatDisplayDateTime,
  formatFileSize,
  getEffectiveConsentStatus,
  stripDigits,
} from '../utils/storageAndHash';

export interface HospitalReportDraft {
  id: string;
  reportTitle: string;
  facilityName: string;
  diagnosingDoctor: string;
  doctorDepartment: string;
  doctorHprId: string;
  recordType: RecordType;
  recordDate: string;
  clinicalNotes: string;
  attachment?: ReportAttachment;
}

interface DoctorPortalProps {
  session: DoctorSession | null;
  patients: Patient[];
  records: MedicalRecord[];
  consents: ConsentRequest[];
  summaryReviews: Record<string, ClinicalSummaryReview>;
  onDoctorLogin: (session: DoctorSession) => void;
  onCreateConsentRequest: (data: {
    patient: Patient;
    purpose: ConsentPurpose;
    recordTypes: RecordType[];
    dateFrom: string;
    dateTo: string;
    expiryHours: number;
  }) => ConsentRequest;
  onHospitalUploadReports: (
    patientId: string,
    drafts: Omit<HospitalReportDraft, 'id'>[]
  ) => { ok: boolean; records?: MedicalRecord[]; error?: string };
  onSaveSummaryReview: (review: ClinicalSummaryReview) => void;
  onClearSavedSummary: (consentId: string) => void;
  onNavigatePatient: () => void;
}

type SourceFilter = 'ALL' | 'IMAGING' | 'LAB' | 'CLINICAL';
type PatientWorkspaceTab = 'review' | 'upload';

const MAX_ATTACHMENT_BYTES = 1.5 * 1024 * 1024;

const EXPIRY_OPTIONS = [
  { label: '1 Hour', hours: 1 },
  { label: '6 Hours', hours: 6 },
  { label: '24 Hours', hours: 24 },
  { label: '7 Days (168 Hours)', hours: 168 },
];

function matchesSourceFilter(type: RecordType, filter: SourceFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'IMAGING') {
    return (
      type === 'X-Ray' ||
      type === 'CT / MRI Scan' ||
      type === 'Ultrasound (USG)' ||
      type === 'ECG / Echo'
    );
  }
  if (filter === 'LAB') {
    return (
      type === 'Lab Test / Blood Report' ||
      type === 'Pathology / Biopsy' ||
      type === 'Other Medical Test'
    );
  }
  return type === 'Prescription' || type === 'Discharge Summary';
}

export const DoctorPortal: React.FC<DoctorPortalProps> = ({
  session,
  patients,
  records,
  consents,
  summaryReviews,
  onDoctorLogin,
  onCreateConsentRequest,
  onHospitalUploadReports,
  onSaveSummaryReview,
  onClearSavedSummary,
  onNavigatePatient,
}) => {
  // Inline doctor/hospital sign-in if navigated directly via header
  const [docName, setDocName] = useState('');
  const [docHospital, setDocHospital] = useState('');
  const [docDept, setDocDept] = useState('');
  const [docHpr, setDocHpr] = useState('');
  const [docLoginErr, setDocLoginErr] = useState('');

  // Top Search Bar & patient selection
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [workspaceTab, setWorkspaceTab] =
    useState<PatientWorkspaceTab>('review');

  // Consent Request form state
  const [purpose, setPurpose] = useState<ConsentPurpose>('OPD Consultation');
  const [selectedTypes, setSelectedTypes] =
    useState<RecordType[]>(ALL_RECORD_TYPES);
  const [dateFrom, setDateFrom] = useState('2015-01-01');
  const [dateTo, setDateTo] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [expiryHours, setExpiryHours] = useState<number>(24);
  const [requestFeedback, setRequestFeedback] = useState('');
  const [requestError, setRequestError] = useState('');

  // Hospital Direct Upload form & multi-report batch queue
  const [upFacility, setUpFacility] = useState(session?.hospitalName || '');
  const [upDoctor, setUpDoctor] = useState(session?.name || '');
  const [upDept, setUpDept] = useState(session?.department || '');
  const [upHpr, setUpHpr] = useState(session?.hprId || '');
  const [upType, setUpType] = useState<RecordType>('X-Ray');
  const [upTitle, setUpTitle] = useState('');
  const [upDate, setUpDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [upNotes, setUpNotes] = useState('');
  const [upAttachment, setUpAttachment] = useState<
    ReportAttachment | undefined
  >(undefined);
  const [batchQueue, setBatchQueue] = useState<HospitalReportDraft[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const uploadFileRef = useRef<HTMLInputElement | null>(null);

  // Split-screen clinical review UI state
  const [showDeidentified, setShowDeidentified] = useState(false);
  const [highlightedRecordId, setHighlightedRecordId] = useState<string | null>(
    null
  );
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [previewRecord, setPreviewRecord] = useState<MedicalRecord | null>(
    null
  );
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [draftSections, setDraftSections] = useState<ClinicalSummarySection[]>(
    []
  );
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');

  const recordRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Sync default upload hospital/doctor metadata when session changes
  useEffect(() => {
    if (session) {
      setUpFacility(session.hospitalName);
      setUpDoctor(session.name);
      setUpDept(session.department);
      setUpHpr(session.hprId);
    }
  }, [session]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) || null,
    [patients, selectedPatientId]
  );

  const patientConsents = useMemo(() => {
    if (!selectedPatient) return [];
    return consents
      .filter((c) => c.patientId === selectedPatient.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [consents, selectedPatient]);

  const activeApprovedConsent = useMemo(() => {
    return (
      patientConsents.find((c) => getEffectiveConsentStatus(c) === 'APPROVED') ||
      null
    );
  }, [patientConsents]);

  const latestConsent = patientConsents[0] || null;
  const latestConsentStatus = latestConsent
    ? getEffectiveConsentStatus(latestConsent)
    : null;

  const consentedRecords = useMemo(() => {
    if (!selectedPatient || !activeApprovedConsent) return [];
    return records
      .filter((r) => {
        if (r.patientId !== selectedPatient.id) return false;
        if (!activeApprovedConsent.recordTypes.includes(r.recordType)) {
          return false;
        }
        if (
          activeApprovedConsent.dateFrom &&
          r.recordDate < activeApprovedConsent.dateFrom
        ) {
          return false;
        }
        if (
          activeApprovedConsent.dateTo &&
          r.recordDate > activeApprovedConsent.dateTo
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.recordDate.localeCompare(b.recordDate));
  }, [records, selectedPatient, activeApprovedConsent]);

  // Records pushed by THIS hospital for the selected patient (for upload receipt confirmation)
  const thisHospitalUploads = useMemo(() => {
    if (!selectedPatient || !session) return [];
    return records
      .filter(
        (r) =>
          r.patientId === selectedPatient.id &&
          r.uploadedBy === 'HOSPITAL_VERIFIED' &&
          r.facilityName.toLowerCase() === session.hospitalName.toLowerCase()
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [records, selectedPatient, session]);

  const filteredConsentedRecords = useMemo(
    () =>
      consentedRecords.filter((r) =>
        matchesSourceFilter(r.recordType, sourceFilter)
      ),
    [consentedRecords, sourceFilter]
  );

  const activeSummary: ClinicalSummaryReview | null = useMemo(() => {
    if (!selectedPatient || !activeApprovedConsent) return null;
    const saved = summaryReviews[activeApprovedConsent.id];
    if (saved) return saved;
    return generateOfflineClinicalSummary(
      activeApprovedConsent.id,
      selectedPatient,
      consentedRecords
    );
  }, [selectedPatient, activeApprovedConsent, summaryReviews, consentedRecords]);

  const summaryOutOfDate =
    Boolean(activeSummary && summaryReviews[activeApprovedConsent?.id || '']) &&
    activeSummary!.sourceRecordCount !== consentedRecords.length;

  useEffect(() => {
    setIsEditingSummary(false);
    setShowRejectBox(false);
    setRejectReason('');
    setHighlightedRecordId(null);
    setSourceFilter('ALL');
    setRequestError('');
    setReviewNotice('');
    setUploadError('');
    setUploadSuccess('');
    setBatchQueue([]);
  }, [selectedPatientId, activeApprovedConsent?.id]);

  if (!session) {
    const handleInlineDoctorLogin = (e: React.FormEvent) => {
      e.preventDefault();
      setDocLoginErr('');
      if (
        !docName.trim() ||
        !docHospital.trim() ||
        !docDept.trim() ||
        !docHpr.trim()
      ) {
        setDocLoginErr(
          'Please enter Hospital Name, Doctor Name, Department, and HPR ID / Official Email.'
        );
        return;
      }
      onDoctorLogin({
        name: docName.trim().replace(/^Dr\.?\s*/i, ''),
        hospitalName: docHospital.trim(),
        department: docDept.trim(),
        hprId: docHpr.trim(),
        loggedInAt: new Date().toISOString(),
      });
    };

    return (
      <div className="max-w-[1440px] mx-auto px-8 py-10">
        <div className="max-w-[660px] mx-auto bg-white border border-[#CBD5E1] rounded p-8">
          <h2 className="text-lg font-bold text-[#0F172A]">
            Hospital &amp; Doctor Sign-In
          </h2>
          <p className="text-sm text-[#475569] mt-1 mb-6">
            Enter your hospital and clinician credentials to review AI-condensed
            patient histories and upload verified diagnostic reports directly
            onto a patient&apos;s e-Hospital File ID.
          </p>
          <form onSubmit={handleInlineDoctorLogin} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#1E293B] mb-1">
                  Hospital / Facility Name *
                </label>
                <input
                  type="text"
                  value={docHospital}
                  onChange={(e) => setDocHospital(e.target.value)}
                  placeholder="e.g., AIIMS New Delhi, City Hospital"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#1E293B] mb-1">
                  Diagnosing Doctor Full Name *
                </label>
                <input
                  type="text"
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  placeholder="Enter doctor full name"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#1E293B] mb-1">
                  Department / Specialty *
                </label>
                <input
                  type="text"
                  value={docDept}
                  onChange={(e) => setDocDept(e.target.value)}
                  placeholder="e.g., Cardiology, Medicine, Radiology"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#1E293B] mb-1">
                  HPR ID / Official Email *
                </label>
                <input
                  type="text"
                  value={docHpr}
                  onChange={(e) => setDocHpr(e.target.value)}
                  placeholder="e.g., HPR-IN-88412 or doctor@hospital.gov.in"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#94A3B8] rounded"
                />
              </div>
            </div>
            {docLoginErr && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B]">
                {docLoginErr}
              </div>
            )}
            <button
              type="submit"
              className="px-6 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded cursor-pointer"
            >
              Sign In to Hospital / Doctor Portal
            </button>
          </form>
        </div>
      </div>
    );
  }

  const filteredPatients = patients.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const qDigits = stripDigits(q);
    return (
      p.id.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.phone.includes(qDigits || q) ||
      (p.abhaNumber &&
        (p.abhaNumber.toLowerCase().includes(q) ||
          (qDigits.length > 0 && stripDigits(p.abhaNumber).includes(qDigits))))
    );
  });

  const toggleRecordType = (type: RecordType) => {
    setSelectedTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRequestFeedback('');
    setRequestError('');

    if (!selectedPatient) return;
    if (selectedTypes.length === 0) {
      setRequestError('Please select at least one medical report category.');
      return;
    }

    const created = onCreateConsentRequest({
      patient: selectedPatient,
      purpose,
      recordTypes: selectedTypes,
      dateFrom,
      dateTo,
      expiryHours,
    });

    setRequestFeedback(
      `Consent Request ${created.id} sent to ${selectedPatient.name} (${selectedPatient.id}). Switch to the Patient Portal to approve access.`
    );
  };

  // Hospital Upload helpers
  const handleUploadFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError('');
    const file = e.target.files?.[0];
    if (!file) {
      setUpAttachment(undefined);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setUploadError(
        `File "${file.name}" is ${formatFileSize(file.size)}. Please choose an X-Ray image or PDF under 1.5 MB.`
      );
      if (uploadFileRef.current) uploadFileRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUpAttachment({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataUrl: reader.result,
          sizeBytes: file.size,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const buildCurrentDraft = (): Omit<HospitalReportDraft, 'id'> | null => {
    if (!upFacility.trim()) {
      setUploadError('Hospital / Facility Name is required.');
      return null;
    }
    if (!upDoctor.trim()) {
      setUploadError('Diagnosing Doctor Name is required.');
      return null;
    }
    if (!upTitle.trim()) {
      setUploadError(
        'Test / Diagnosis Title is required (e.g., Chest X-Ray PA View, CBC Panel, OPD Diagnosis).'
      );
      return null;
    }
    if (!upDate) {
      setUploadError('Report date is required.');
      return null;
    }
    if (!upNotes.trim() && !upAttachment) {
      setUploadError(
        'Enter clinical diagnosis / findings or attach an X-Ray / Lab PDF report.'
      );
      return null;
    }

    return {
      reportTitle: upTitle.trim(),
      facilityName: upFacility.trim(),
      diagnosingDoctor: upDoctor.trim().replace(/^Dr\.?\s*/i, ''),
      doctorDepartment: upDept.trim() || session.department,
      doctorHprId: upHpr.trim() || session.hprId,
      recordType: upType,
      recordDate: upDate,
      clinicalNotes:
        upNotes.trim() ||
        `Hospital-verified ${upType} (${upAttachment?.fileName}) uploaded by Dr. ${upDoctor.trim().replace(/^Dr\.?\s*/i, '')} at ${upFacility.trim()}.`,
      attachment: upAttachment,
    };
  };

  const resetReportInputs = () => {
    setUpTitle('');
    setUpNotes('');
    setUpAttachment(undefined);
    if (uploadFileRef.current) uploadFileRef.current.value = '';
  };

  const handleAddToBatchQueue = () => {
    setUploadError('');
    setUploadSuccess('');
    const draft = buildCurrentDraft();
    if (!draft) return;

    setBatchQueue((prev) => [
      ...prev,
      {
        ...draft,
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      },
    ]);
    resetReportInputs();
  };

  const handlePushSingleReportNow = (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError('');
    setUploadSuccess('');
    if (!selectedPatient) return;

    const draft = buildCurrentDraft();
    if (!draft) return;

    const res = onHospitalUploadReports(selectedPatient.id, [draft]);
    if (!res.ok) {
      setUploadError(res.error || 'Failed to upload report to patient ID.');
      return;
    }

    const code = res.records?.[0]?.recordCode || 'Report';
    setUploadSuccess(
      `Uploaded ${code} (${draft.recordType} — ${draft.reportTitle}) directly to ${selectedPatient.name}'s e-Hospital File (${selectedPatient.id}) under ${draft.facilityName} · Dr. ${draft.diagnosingDoctor}.`
    );
    resetReportInputs();
  };

  const handlePushAllBatch = () => {
    setUploadError('');
    setUploadSuccess('');
    if (!selectedPatient || batchQueue.length === 0) return;

    const payload = batchQueue.map(({ id: _id, ...rest }) => rest);
    const res = onHospitalUploadReports(selectedPatient.id, payload);
    if (!res.ok) {
      setUploadError(
        res.error || 'Failed to upload batch reports to patient ID.'
      );
      return;
    }

    const codes = (res.records || []).map((r) => r.recordCode).join(', ');
    setUploadSuccess(
      `Successfully uploaded ${payload.length} Hospital-Verified reports (${codes}) directly onto ${selectedPatient.name}'s e-Hospital File (${selectedPatient.id}).`
    );
    setBatchQueue([]);
  };

  const handleSourceTagClick = (recordId: string) => {
    setSourceFilter('ALL');
    setHighlightedRecordId(recordId);
    setTimeout(() => {
      const targetEl = recordRefs.current[recordId];
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 30);
  };

  const handleStartEdit = () => {
    if (!activeSummary) return;
    setDraftSections(
      activeSummary.sections.map((sec) => ({
        ...sec,
        bullets: sec.bullets.map((b) => ({ ...b })),
      }))
    );
    setIsEditingSummary(true);
    setShowRejectBox(false);
    setReviewNotice('');
  };

  const handleUpdateDraftBullet = (
    sectionKey: ClinicalSummarySection['key'],
    bulletId: string,
    newText: string
  ) => {
    setDraftSections((prev) =>
      prev.map((sec) =>
        sec.key !== sectionKey
          ? sec
          : {
              ...sec,
              bullets: sec.bullets.map((b) =>
                b.id === bulletId ? { ...b, text: newText } : b
              ),
            }
      )
    );
  };

  const handleAddDraftBullet = (sectionKey: ClinicalSummarySection['key']) => {
    const defaultRec = consentedRecords[0];
    setDraftSections((prev) =>
      prev.map((sec) =>
        sec.key !== sectionKey
          ? sec
          : {
              ...sec,
              bullets: [
                ...sec.bullets,
                {
                  id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  text: '',
                  sourceCode: defaultRec ? defaultRec.recordCode : 'MANUAL',
                  sourceRecordId: defaultRec ? defaultRec.id : '',
                  flagged: false,
                },
              ],
            }
      )
    );
  };

  const handleRemoveDraftBullet = (
    sectionKey: ClinicalSummarySection['key'],
    bulletId: string
  ) => {
    setDraftSections((prev) =>
      prev.map((sec) =>
        sec.key !== sectionKey
          ? sec
          : {
              ...sec,
              bullets: sec.bullets.filter((b) => b.id !== bulletId),
            }
      )
    );
  };

  const handleSaveEdits = () => {
    if (!activeSummary || !selectedPatient) return;
    const validatedSections: ClinicalSummarySection[] = draftSections.map(
      (sec) => ({
        ...sec,
        bullets: sec.bullets
          .filter((b) => b.text.trim().length > 0)
          .map((b) => {
            const grounding = evaluateBulletGrounding(
              b.text.trim(),
              consentedRecords,
              selectedPatient
            );
            return {
              ...b,
              text: b.text.trim(),
              flagged: grounding.flagged,
              flagReason: grounding.flagReason,
            };
          }),
      })
    );

    const updated: ClinicalSummaryReview = {
      ...activeSummary,
      sections: validatedSections,
      reviewStatus: 'DRAFT',
      editedByDoctor: true,
    };

    onSaveSummaryReview(updated);
    setIsEditingSummary(false);
    setReviewNotice(
      'Summary edits saved and re-verified against the patient e-Hospital File.'
    );
  };

  const handleApproveSignOff = () => {
    if (!activeSummary) return;
    const approved: ClinicalSummaryReview = {
      ...activeSummary,
      reviewStatus: 'APPROVED',
      reviewedBy: `Dr. ${session.name}`,
      reviewedByHpr: session.hprId,
      reviewedAt: new Date().toISOString(),
    };
    onSaveSummaryReview(approved);
    setShowRejectBox(false);
    setReviewNotice(
      `AI Clinical Summary approved and signed off by Dr. ${session.name} (${session.hospitalName}).`
    );
  };

  const handleConfirmReject = () => {
    if (!activeSummary) return;
    const rejected: ClinicalSummaryReview = {
      ...activeSummary,
      reviewStatus: 'REJECTED',
      reviewedBy: `Dr. ${session.name}`,
      reviewedByHpr: session.hprId,
      reviewedAt: new Date().toISOString(),
      rejectionReason:
        rejectReason.trim() ||
        'Clinician rejected AI summary; manual file review preferred.',
    };
    onSaveSummaryReview(rejected);
    setShowRejectBox(false);
    setRejectReason('');
    setReviewNotice(
      `AI Clinical Summary rejected by Dr. ${session.name}. Full e-Hospital File remains open on the right.`
    );
  };

  const totalFlaggedCount = activeSummary
    ? activeSummary.sections.reduce(
        (acc, sec) => acc + sec.bullets.filter((b) => b.flagged).length,
        0
      )
    : 0;

  return (
    <div className="max-w-[1440px] mx-auto px-8 py-8 space-y-6">
      {/* Page Title & Hospital / Clinician Identity */}
      <div className="flex items-end justify-between border-b border-[#CBD5E1] pb-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">
            Hospital &amp; Doctor Portal — AI History Review &amp; Verified
            Report Push
          </h2>
          <p className="text-sm text-[#475569] mt-1">
            Review a patient&apos;s AI-condensed past medical history or upload
            verified hospital reports (X-Rays, Lab Tests, Diagnoses) directly
            onto the patient&apos;s e-Hospital File ID.
          </p>
        </div>
        <div className="text-right text-xs text-[#334155]">
          <div className="font-bold text-[#0B3D91] flex items-center justify-end gap-1.5">
            <Building2 className="w-3.5 h-3.5" />
            {session.hospitalName}
          </div>
          <div className="font-semibold text-[#0F172A] mt-0.5">
            Dr. {session.name} · {session.department}
          </div>
          <div className="font-mono text-[#64748B]">HPR: {session.hprId}</div>
        </div>
      </div>

      {/* TOP SEARCH BAR */}
      <section className="bg-white border border-[#CBD5E1] rounded p-5 space-y-4">
        <div className="flex items-center gap-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient by 14-digit ABHA Number, 10-digit Mobile, e-Hospital File ID (HOSP-2026-001), or Name..."
              className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#94A3B8] rounded bg-white text-[#0F172A]"
            />
          </div>
          <div className="text-xs text-[#475569] font-mono tabular-nums whitespace-nowrap">
            Patients: {filteredPatients.length} / {patients.length}
          </div>
        </div>

        {patients.length === 0 ? (
          <div className="p-6 bg-[#F8FAFC] border border-[#E2E8F0] rounded flex items-center justify-between gap-4">
            <div className="text-sm text-[#475569]">
              No patient e-Hospital Files exist yet. Create a patient profile in
              the Patient Portal first so the hospital can upload reports to
              their ID or review their history.
            </div>
            <button
              type="button"
              onClick={onNavigatePatient}
              className="px-4 py-2 text-xs font-semibold bg-[#0B3D91] text-white rounded hover:bg-[#082E6F] whitespace-nowrap cursor-pointer"
            >
              Open Patient Portal
            </button>
          </div>
        ) : filteredPatients.length === 0 ? (
          <div className="p-4 text-sm text-[#64748B] text-center bg-[#F8FAFC] rounded border border-[#E2E8F0]">
            No registered patient matches &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E2E8F0] rounded">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-bold text-[#334155]">
                  <th className="py-2.5 px-4">File ID</th>
                  <th className="py-2.5 px-4">Patient Name</th>
                  <th className="py-2.5 px-4">Mobile</th>
                  <th className="py-2.5 px-4">ABHA Number</th>
                  <th className="py-2.5 px-4 text-right">Reports</th>
                  <th className="py-2.5 px-4">Consent Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filteredPatients.map((p) => {
                  const reportCount = records.filter(
                    (r) => r.patientId === p.id
                  ).length;
                  const pConsents = consents
                    .filter((c) => c.patientId === p.id)
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                  const hasActive = pConsents.some(
                    (c) => getEffectiveConsentStatus(c) === 'APPROVED'
                  );
                  const latest = pConsents[0];
                  const statusLabel = hasActive
                    ? 'APPROVED (ACTIVE)'
                    : latest
                    ? getEffectiveConsentStatus(latest)
                    : 'NO CONSENT';
                  const isSelected = selectedPatientId === p.id;

                  return (
                    <tr
                      key={p.id}
                      className={
                        isSelected ? 'bg-[#EFF6FF]' : 'hover:bg-[#F8FAFC]'
                      }
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-[#0B3D91] tabular-nums">
                        {p.id}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                        {p.name}{' '}
                        <span className="text-xs font-normal text-[#64748B]">
                          ({p.age}y / {p.gender}
                          {p.bloodGroup ? ` / ${p.bloodGroup}` : ''})
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#334155] tabular-nums">
                        +91-{p.phone}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#334155] tabular-nums">
                        {p.abhaNumber || 'Not Linked (Mobile ID)'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                        {reportCount}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-bold">
                        <span
                          className={
                            hasActive
                              ? 'text-[#166534]'
                              : statusLabel === 'PENDING'
                              ? 'text-[#B45309]'
                              : statusLabel === 'REVOKED' ||
                                statusLabel === 'REJECTED' ||
                                statusLabel === 'EXPIRED'
                              ? 'text-[#C62828]'
                              : 'text-[#64748B]'
                          }
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPatientId(p.id);
                              setWorkspaceTab('upload');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded transition-colors cursor-pointer"
                          >
                            Upload Reports
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPatientId(p.id);
                              setWorkspaceTab('review');
                            }}
                            className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                              isSelected && workspaceTab === 'review'
                                ? 'bg-[#0B3D91] text-white'
                                : 'bg-white border border-[#0B3D91] text-[#0B3D91] hover:bg-[#EFF6FF]'
                            }`}
                          >
                            AI History Review
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* SELECTED PATIENT WORKSPACE */}
      {selectedPatient && (
        <div className="space-y-6">
          {/* Selected Patient Context Strip + 2-Tab Mode Switcher */}
          <div className="bg-white border border-[#CBD5E1] rounded px-6 py-4 flex items-center justify-between gap-6">
            <div>
              <div className="text-xs font-semibold text-[#64748B]">
                Active Patient File
              </div>
              <div className="text-lg font-bold text-[#0F172A] mt-0.5">
                {selectedPatient.name}{' '}
                <span className="font-mono text-sm text-[#0B3D91]">
                  ({selectedPatient.id})
                </span>
              </div>
              <div className="text-xs text-[#475569] mt-0.5 tabular-nums">
                {selectedPatient.age} yrs · {selectedPatient.gender}
                {selectedPatient.bloodGroup
                  ? ` · Blood Group ${selectedPatient.bloodGroup}`
                  : ''}{' '}
                · Mobile: +91-{selectedPatient.phone} · ABHA:{' '}
                {selectedPatient.abhaNumber || 'Not Linked'}
              </div>
            </div>

            <div className="inline-flex bg-[#F1F5F9] p-1 rounded border border-[#CBD5E1] shrink-0">
              <button
                type="button"
                onClick={() => setWorkspaceTab('upload')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceTab === 'upload'
                    ? 'bg-[#138808] text-white'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                <FilePlus2 className="w-4 h-4" />
                Hospital Upload — Push Reports to Patient ID
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('review')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceTab === 'review'
                    ? 'bg-[#0B3D91] text-white'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                <FileSearch className="w-4 h-4" />
                Clinical History &amp; AI Summary
              </button>
            </div>
          </div>

          {/* TAB 1: HOSPITAL DIRECT UPLOAD TO PATIENT ID (SINGLE OR MULTI-REPORT BATCH) */}
          {workspaceTab === 'upload' && (
            <div className="grid grid-cols-12 gap-6 items-start">
              {/* Left 8 cols: Hospital Verified Diagnostic Report Form */}
              <section className="col-span-8 bg-white border border-[#CBD5E1] rounded">
                <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Building2 className="w-5 h-5 text-[#138808]" />
                    <div>
                      <h3 className="text-base font-bold text-[#0F172A]">
                        Push Verified Hospital Report onto Patient ID (
                        <span className="font-mono text-[#0B3D91]">
                          {selectedPatient.id}
                        </span>
                        )
                      </h3>
                      <p className="text-xs text-[#475569]">
                        Reports uploaded here are stamped with the Hospital
                        Name, Diagnosing Doctor, and Department, and appear
                        immediately in the patient&apos;s e-Hospital File.
                      </p>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handlePushSingleReportNow}
                  className="p-6 space-y-5"
                >
                  {/* Provenance Stamp: Hospital Name & Diagnosing Doctor */}
                  <div className="p-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0B3D91]">
                      <ShieldCheck className="w-4 h-4 text-[#138808]" />
                      Official Hospital &amp; Diagnosing Clinician Stamp
                    </div>
                    <div className="grid grid-cols-12 gap-3">
                      <div className="col-span-4">
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          Hospital / Diagnostic Facility *
                        </label>
                        <input
                          type="text"
                          value={upFacility}
                          onChange={(e) => setUpFacility(e.target.value)}
                          placeholder="Hospital name"
                          className="w-full px-3 py-2 text-xs border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          Diagnosing Doctor *
                        </label>
                        <input
                          type="text"
                          value={upDoctor}
                          onChange={(e) => setUpDoctor(e.target.value)}
                          placeholder="Doctor name"
                          className="w-full px-3 py-2 text-xs border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          Department
                        </label>
                        <input
                          type="text"
                          value={upDept}
                          onChange={(e) => setUpDept(e.target.value)}
                          placeholder="Department"
                          className="w-full px-3 py-2 text-xs border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          HPR ID
                        </label>
                        <input
                          type="text"
                          value={upHpr}
                          onChange={(e) => setUpHpr(e.target.value)}
                          placeholder="HPR ID"
                          className="w-full px-3 py-2 text-xs font-mono border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Report Metadata */}
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-4">
                      <label className="block text-xs font-bold text-[#334155] mb-1.5">
                        Report Type / Test Category *
                      </label>
                      <select
                        value={upType}
                        onChange={(e) =>
                          setUpType(e.target.value as RecordType)
                        }
                        className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                      >
                        {ALL_RECORD_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-5">
                      <label className="block text-xs font-bold text-[#334155] mb-1.5">
                        Test / Diagnosis Title *
                      </label>
                      <input
                        type="text"
                        value={upTitle}
                        onChange={(e) => setUpTitle(e.target.value)}
                        placeholder="e.g., Chest X-Ray PA View, HbA1c & Lipid Profile, OPD Diagnosis"
                        className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                      />
                    </div>
                    <div className="col-span-3">
                      <label className="block text-xs font-bold text-[#334155] mb-1.5">
                        Date of Diagnosis *
                      </label>
                      <input
                        type="date"
                        value={upDate}
                        onChange={(e) => setUpDate(e.target.value)}
                        className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded bg-white"
                      />
                    </div>
                  </div>

                  {/* File Attachment */}
                  <div>
                    <label className="block text-xs font-bold text-[#334155] mb-1.5">
                      Attach X-Ray Image / Scan / Lab PDF (Optional, max 1.5 MB)
                    </label>
                    <div className="flex items-center gap-3">
                      <label
                        htmlFor="hosp-file-upload"
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#0B3D91] border border-dashed border-[#94A3B8] rounded cursor-pointer truncate"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {upAttachment
                            ? `${upAttachment.fileName} (${formatFileSize(upAttachment.sizeBytes)})`
                            : 'Select X-Ray (JPG/PNG) or Diagnostic Lab Report (PDF)'}
                        </span>
                      </label>
                      <input
                        id="hosp-file-upload"
                        ref={uploadFileRef}
                        type="file"
                        accept="image/*,.pdf"
                        onChange={handleUploadFileChange}
                        className="hidden"
                      />
                      {upAttachment && (
                        <button
                          type="button"
                          onClick={() => {
                            setUpAttachment(undefined);
                            if (uploadFileRef.current)
                              uploadFileRef.current.value = '';
                          }}
                          className="px-3 py-2 text-xs font-semibold text-[#C62828] hover:bg-[#FEF2F2] rounded cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clinical Diagnosis & Findings */}
                  <div>
                    <label className="block text-xs font-bold text-[#334155] mb-1.5">
                      Clinical Diagnosis, Findings, Lab Readings &amp;
                      Prescriptions *
                    </label>
                    <textarea
                      rows={5}
                      value={upNotes}
                      onChange={(e) => setUpNotes(e.target.value)}
                      placeholder="Enter full diagnosis, X-Ray/CT/Lab findings, prescribed medications & dosage, documented allergies, or surgical procedures. Future doctors will see this summarized by AI with hospital & doctor verification."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white leading-relaxed"
                    />
                  </div>

                  {uploadError && (
                    <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{uploadError}</span>
                    </div>
                  )}

                  {uploadSuccess && (
                    <div className="p-3.5 bg-[#F0FDF4] border border-[#86EFAC] rounded text-sm text-[#166534] flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{uploadSuccess}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleAddToBatchQueue}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold bg-white hover:bg-[#F1F5F9] text-[#0B3D91] border border-[#0B3D91] rounded transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add to Multi-Report Batch ({batchQueue.length})
                    </button>

                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Upload Report Directly to Patient ID
                    </button>
                  </div>
                </form>
              </section>

              {/* Right 4 cols: Batch Upload Queue & Uploaded Receipts */}
              <aside className="col-span-4 space-y-6">
                {/* Multi-Report Batch Upload Queue */}
                <section className="bg-white border border-[#CBD5E1] rounded">
                  <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Multi-Report Upload Batch
                    </h3>
                    <span className="text-xs font-mono font-semibold text-[#0B3D91] tabular-nums">
                      Queued: {batchQueue.length}
                    </span>
                  </div>
                  <div className="p-5 space-y-3">
                    {batchQueue.length === 0 ? (
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        Need to upload a complete hospital visit bundle (e.g.,
                        X-Ray + Blood Test + Prescription) at once? Click
                        &ldquo;Add to Multi-Report Batch&rdquo; on the left to
                        stage multiple reports, then push them all together.
                      </p>
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          {batchQueue.map((item, idx) => (
                            <div
                              key={item.id}
                              className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#0F172A] truncate">
                                  {idx + 1}. {item.reportTitle}
                                </div>
                                <div className="text-[11px] text-[#475569]">
                                  {item.recordType} · {item.recordDate}
                                </div>
                                <div className="text-[11px] text-[#0B3D91] truncate">
                                  Dr. {item.diagnosingDoctor} ·{' '}
                                  {item.facilityName}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setBatchQueue((prev) =>
                                    prev.filter((q) => q.id !== item.id)
                                  )
                                }
                                className="p-1 text-[#C62828] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                aria-label="Remove queued report"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handlePushAllBatch}
                          className="w-full py-2.5 px-4 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded transition-colors cursor-pointer"
                        >
                          Push All {batchQueue.length} Reports to{' '}
                          {selectedPatient.id}
                        </button>
                      </>
                    )}
                  </div>
                </section>

                {/* Recent Uploads by This Hospital for This Patient */}
                <section className="bg-white border border-[#CBD5E1] rounded">
                  <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Uploaded by {session.hospitalName}
                    </h3>
                    <span className="text-xs font-mono text-[#475569] tabular-nums">
                      {thisHospitalUploads.length}
                    </span>
                  </div>
                  <div className="p-5">
                    {thisHospitalUploads.length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        No reports pushed by {session.hospitalName} for{' '}
                        {selectedPatient.id} yet.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {thisHospitalUploads.map((r) => (
                          <div
                            key={r.id}
                            className="p-3 border border-[#E2E8F0] rounded bg-[#FAFBFD] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-bold text-[#0B3D91]">
                                {r.recordCode}
                              </span>
                              <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                {r.recordDate}
                              </span>
                            </div>
                            <div className="text-xs font-bold text-[#0F172A]">
                              {r.reportTitle}{' '}
                              <span className="font-normal text-[#475569]">
                                ({r.recordType})
                              </span>
                            </div>
                            <div className="text-[11px] text-[#166534] font-semibold">
                              Hospital Verified · Dr. {r.diagnosingDoctor}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </aside>
            </div>
          )}

          {/* TAB 2: CLINICAL HISTORY & AI SUMMARY (CONSENT-DRIVEN) */}
          {workspaceTab === 'review' && (
            <div className="space-y-6">
              {/* Request Consent for Patient e-Hospital File */}
              <section className="bg-white border border-[#CBD5E1] rounded">
                <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileSearch className="w-5 h-5 text-[#0B3D91]" />
                    <h3 className="text-base font-bold text-[#0F172A]">
                      Request Consent to Review Full Past Medical History
                    </h3>
                  </div>
                  <div className="text-xs font-semibold">
                    {activeApprovedConsent ? (
                      <span className="text-[#166534]">
                        Active Consent {activeApprovedConsent.id} (Valid until{' '}
                        {activeApprovedConsent.expiresAt
                          ? formatDisplayDateTime(
                              activeApprovedConsent.expiresAt
                            )
                          : '—'}
                        )
                      </span>
                    ) : latestConsentStatus === 'PENDING' ? (
                      <span className="text-[#B45309]">
                        Pending Patient Approval ({latestConsent?.id})
                      </span>
                    ) : latestConsentStatus === 'REVOKED' ? (
                      <span className="text-[#C62828]">
                        Access Revoked by Patient ({latestConsent?.id})
                      </span>
                    ) : (
                      <span className="text-[#64748B]">
                        Patient Consent Required
                      </span>
                    )}
                  </div>
                </div>

                <form onSubmit={handleRequestSubmit} className="p-6 space-y-4">
                  <div className="grid grid-cols-12 gap-5 items-start">
                    <div className="col-span-3 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-[#334155] mb-1.5">
                          Clinical Purpose
                        </label>
                        <select
                          value={purpose}
                          onChange={(e) =>
                            setPurpose(e.target.value as ConsentPurpose)
                          }
                          className="w-full px-3 py-2 text-sm border border-[#94A3B8] rounded bg-white"
                        >
                          <option value="OPD Consultation">
                            OPD Consultation
                          </option>
                          <option value="Emergency Care">Emergency Care</option>
                          <option value="Specialist Referral">
                            Specialist Referral
                          </option>
                          <option value="Follow-up Review">
                            Follow-up Review
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#334155] mb-1.5">
                          Consent Duration
                        </label>
                        <select
                          value={expiryHours}
                          onChange={(e) =>
                            setExpiryHours(Number(e.target.value))
                          }
                          className="w-full px-3 py-2 text-sm border border-[#94A3B8] rounded bg-white"
                        >
                          {EXPIRY_OPTIONS.map((opt) => (
                            <option key={opt.hours} value={opt.hours}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="col-span-6">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-[#334155]">
                          Report Categories to Request from e-Hospital File
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTypes(
                              selectedTypes.length === ALL_RECORD_TYPES.length
                                ? []
                                : ALL_RECORD_TYPES
                            )
                          }
                          className="text-xs font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                        >
                          {selectedTypes.length === ALL_RECORD_TYPES.length
                            ? 'Clear All'
                            : 'Select All'}
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                        {ALL_RECORD_TYPES.map((type) => (
                          <label
                            key={type}
                            className="inline-flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={selectedTypes.includes(type)}
                              onChange={() => toggleRecordType(type)}
                              className="w-4 h-4 accent-[#0B3D91]"
                            />
                            <span className="truncate">{type}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="col-span-3 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-[#334155] mb-1.5">
                          History Date From
                        </label>
                        <input
                          type="date"
                          value={dateFrom}
                          onChange={(e) => setDateFrom(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#334155] mb-1.5">
                          History Date To
                        </label>
                        <input
                          type="date"
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between gap-4">
                    <div className="text-xs text-[#475569]">
                      Includes both Hospital-Verified reports from all previous
                      hospitals and patient-stored records.
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      Request Access to e-Hospital File
                    </button>
                  </div>
                </form>

                {requestFeedback && (
                  <div className="mx-6 mb-5 p-3.5 bg-[#EFF6FF] border border-[#93C5FD] rounded text-sm text-[#1E3A8A]">
                    {requestFeedback}
                  </div>
                )}
                {requestError && (
                  <div className="mx-6 mb-5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B]">
                    {requestError}
                  </div>
                )}
              </section>

              {/* CONSENT GATE OR 50/50 SPLIT-SCREEN CLINICAL REVIEW */}
              {!activeApprovedConsent ? (
                <section className="bg-white border border-[#CBD5E1] rounded p-10 text-center space-y-3">
                  <Lock className="w-8 h-8 text-[#64748B] mx-auto" />
                  <h3 className="text-base font-bold text-[#0F172A]">
                    {latestConsentStatus === 'REVOKED'
                      ? 'Access Terminated — Patient Revoked Consent'
                      : latestConsentStatus === 'EXPIRED'
                      ? 'Access Closed — Consent Expired'
                      : latestConsentStatus === 'PENDING'
                      ? 'Awaiting Patient Consent Approval'
                      : 'Patient Consent Required to Review Past History'}
                  </h3>
                  <p className="text-sm text-[#475569] max-w-xl mx-auto">
                    {latestConsentStatus === 'REVOKED'
                      ? `${selectedPatient.name} revoked Consent ${latestConsent?.id}.`
                      : latestConsentStatus === 'PENDING'
                      ? `Request ${latestConsent?.id} is waiting in ${selectedPatient.name}'s Patient Portal. Approve it there to view the AI-summarized medical history.`
                      : 'Request consent above to view past records from other hospitals, OR switch to "Hospital Upload — Push Reports to Patient ID" to upload new test reports for this patient.'}
                  </p>
                </section>
              ) : (
                <div className="space-y-4">
                  {reviewNotice && (
                    <div className="p-3.5 bg-[#F0FDF4] border border-[#86EFAC] rounded text-sm text-[#166534] flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{reviewNotice}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReviewNotice('')}
                        className="text-xs font-semibold hover:underline cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {summaryOutOfDate && (
                    <div className="p-3.5 bg-[#FFF8EB] border border-[#F5C26B] rounded text-sm text-[#7C4A03] flex items-center justify-between gap-4">
                      <span>
                        New medical reports were added to this patient&apos;s
                        e-Hospital File since this summary was saved.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onClearSavedSummary(activeApprovedConsent.id)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0B3D91] text-white rounded whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Regenerate AI Summary
                      </button>
                    </div>
                  )}

                  {/* 50/50 SPLIT-SCREEN CLINICAL REVIEW PANEL */}
                  <div className="grid grid-cols-12 gap-6 items-start">
                    {/* LEFT PANEL (50%): AI-Assisted Big File Clinical Summary */}
                    <section className="col-span-6 bg-white border border-[#CBD5E1] rounded">
                      <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-4">
                        <div>
                          <h3 className="text-base font-bold text-[#0F172A]">
                            AI-Assisted Past Medical History Summary
                          </h3>
                          <div className="text-xs text-[#475569] mt-0.5 tabular-nums">
                            {consentedRecords.length} e-Hospital File{' '}
                            {consentedRecords.length === 1
                              ? 'Report'
                              : 'Reports'}{' '}
                            Condensed ·{' '}
                            {totalFlaggedCount > 0 ? (
                              <span className="text-[#C62828] font-semibold">
                                {totalFlaggedCount} Flagged for Verification
                              </span>
                            ) : (
                              <span className="text-[#166534] font-semibold">
                                All Statements Grounded
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowDeidentified((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white hover:bg-[#F1F5F9] text-[#0B3D91] border border-[#CBD5E1] rounded whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {showDeidentified ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              Hide De-identified Text
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" />
                              View De-identified Text Sent to AI
                            </>
                          )}
                        </button>
                      </div>

                      {activeSummary && (
                        <div className="px-6 py-3.5 bg-[#EFF6FF] border-b border-[#BFDBFE]">
                          <div className="text-xs font-bold text-[#0B3D91]">
                            Executive Clinical Overview
                          </div>
                          <p className="text-xs text-[#1E3A8A] mt-1 leading-relaxed">
                            {activeSummary.executiveOverview}
                          </p>
                        </div>
                      )}

                      {activeSummary &&
                        activeSummary.reviewStatus !== 'DRAFT' && (
                          <div
                            className={`px-6 py-3 border-b text-xs font-semibold flex items-center justify-between ${
                              activeSummary.reviewStatus === 'APPROVED'
                                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                            }`}
                          >
                            <span>
                              {activeSummary.reviewStatus === 'APPROVED'
                                ? `Approved & Signed Off by ${activeSummary.reviewedBy} (${activeSummary.reviewedByHpr})`
                                : `Rejected by ${activeSummary.reviewedBy} — ${activeSummary.rejectionReason}`}
                            </span>
                            {activeSummary.reviewedAt && (
                              <span className="font-mono tabular-nums">
                                {formatDisplayDateTime(
                                  activeSummary.reviewedAt
                                )}
                              </span>
                            )}
                          </div>
                        )}

                      {showDeidentified && activeSummary && (
                        <div className="mx-6 mt-5 p-4 bg-[#F8FAFC] border border-[#94A3B8] rounded">
                          <div className="flex items-center justify-between mb-2">
                            <div className="text-xs font-bold text-[#0F172A]">
                              De-identified e-Hospital File Sent to Local AI
                            </div>
                            <div className="text-[11px] font-mono text-[#475569]">
                              Masked: [PATIENT], [ABHA_ID], [PHONE]
                            </div>
                          </div>
                          <pre className="text-xs font-mono text-[#1E293B] whitespace-pre-wrap bg-white p-3 border border-[#E2E8F0] rounded max-h-60 overflow-y-auto leading-relaxed">
                            {activeSummary.deidentifiedInput}
                          </pre>
                        </div>
                      )}

                      <div className="p-6 space-y-5">
                        {consentedRecords.length === 0 ? (
                          <div className="p-6 bg-[#F8FAFC] border border-[#E2E8F0] rounded text-sm text-[#475569] text-center">
                            No clinical reports stored in this patient&apos;s
                            e-Hospital File yet. Upload verified reports using
                            the &ldquo;Hospital Upload&rdquo; tab or from the
                            Patient Portal.
                          </div>
                        ) : (
                          (isEditingSummary
                            ? draftSections
                            : activeSummary?.sections || []
                          ).map((section) => (
                            <div
                              key={section.key}
                              className="pb-4 border-b border-[#E2E8F0] last:border-b-0 last:pb-0"
                            >
                              <div className="flex items-center justify-between mb-2">
                                <h4 className="text-sm font-bold text-[#0B3D91]">
                                  {section.title}
                                </h4>
                                {isEditingSummary && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAddDraftBullet(section.key)
                                    }
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    Add Statement
                                  </button>
                                )}
                              </div>

                              {section.bullets.length === 0 ? (
                                <p className="text-sm text-[#64748B] italic">
                                  Not found in records
                                </p>
                              ) : isEditingSummary ? (
                                <div className="space-y-2">
                                  {section.bullets.map((b) => (
                                    <div
                                      key={b.id}
                                      className="flex items-start gap-2"
                                    >
                                      <input
                                        type="text"
                                        value={b.text}
                                        onChange={(e) =>
                                          handleUpdateDraftBullet(
                                            section.key,
                                            b.id,
                                            e.target.value
                                          )
                                        }
                                        placeholder="Enter clinical statement..."
                                        className="flex-1 px-3 py-1.5 text-sm border border-[#94A3B8] rounded bg-white"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRemoveDraftBullet(
                                            section.key,
                                            b.id
                                          )
                                        }
                                        className="px-2.5 py-1.5 text-xs font-semibold text-[#C62828] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <ul className="space-y-2">
                                  {section.bullets.map((bullet) => (
                                    <li
                                      key={bullet.id}
                                      className={`text-sm leading-relaxed rounded ${
                                        bullet.flagged
                                          ? 'p-3 bg-[#FEF2F2] border border-[#FCA5A5]'
                                          : 'text-[#1E293B] flex items-start gap-2'
                                      }`}
                                    >
                                      {bullet.flagged ? (
                                        <div className="space-y-1.5">
                                          <div className="flex items-start justify-between gap-3">
                                            <span className="text-[#7F1D1D] font-medium">
                                              • {bullet.text}
                                            </span>
                                            {bullet.sourceRecordId && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleSourceTagClick(
                                                    bullet.sourceRecordId
                                                  )
                                                }
                                                className="font-mono text-xs font-bold text-[#0B3D91] bg-white border border-[#93C5FD] hover:bg-[#EFF6FF] px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer"
                                              >
                                                [{bullet.sourceCode}]
                                              </button>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2 text-xs flex-wrap">
                                            <span className="inline-flex items-center gap-1 font-bold text-[#991B1B] bg-[#FEE2E2] border border-[#FCA5A5] px-2 py-0.5 rounded">
                                              <AlertTriangle className="w-3.5 h-3.5" />
                                              Flagged: Verify against source
                                            </span>
                                            {bullet.flagReason && (
                                              <span className="text-[#991B1B]">
                                                {bullet.flagReason}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      ) : (
                                        <>
                                          <span className="text-[#0B3D91] font-bold">
                                            •
                                          </span>
                                          <span className="flex-1">
                                            {bullet.text}{' '}
                                            {bullet.sourceRecordId && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleSourceTagClick(
                                                    bullet.sourceRecordId
                                                  )
                                                }
                                                className="inline-block ml-1 font-mono text-xs font-bold text-[#0B3D91] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                                                title={`Highlight and scroll to source ${bullet.sourceCode}`}
                                              >
                                                [{bullet.sourceCode}]
                                              </button>
                                            )}
                                          </span>
                                        </>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))
                        )}

                        {showRejectBox && (
                          <div className="p-4 bg-[#FEF2F2] border border-[#FCA5A5] rounded space-y-3">
                            <label className="block text-xs font-bold text-[#991B1B]">
                              Reason for Rejecting AI Clinical Summary
                            </label>
                            <input
                              type="text"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="Enter brief clinical reason"
                              className="w-full px-3 py-2 text-sm border border-[#FCA5A5] rounded bg-white"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleConfirmReject}
                                className="px-4 py-1.5 text-xs font-semibold bg-[#C62828] hover:bg-[#991B1B] text-white rounded cursor-pointer"
                              >
                                Confirm Rejection
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowRejectBox(false)}
                                className="px-3 py-1.5 text-xs font-semibold text-[#475569] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {consentedRecords.length > 0 && (
                          <div className="pt-4 border-t border-[#CBD5E1] flex items-center justify-between gap-3">
                            {isEditingSummary ? (
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={handleSaveEdits}
                                  className="px-4 py-2 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded cursor-pointer"
                                >
                                  Save Edits &amp; Run Validation
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsEditingSummary(false)}
                                  className="px-4 py-2 text-sm font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-3 flex-wrap">
                                <button
                                  type="button"
                                  onClick={handleStartEdit}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-white hover:bg-[#F1F5F9] text-[#0B3D91] border border-[#0B3D91] rounded transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                  Edit Summary
                                </button>
                                <button
                                  type="button"
                                  onClick={handleApproveSignOff}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded transition-colors cursor-pointer"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  Approve &amp; Sign Off
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowRejectBox(true)}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#C62828] hover:bg-[#991B1B] text-white rounded transition-colors cursor-pointer"
                                >
                                  <XCircle className="w-4 h-4" />
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </section>

                    {/* RIGHT PANEL (50%): Patient's Complete Original e-Hospital File */}
                    <section className="col-span-6 bg-white border border-[#CBD5E1] rounded">
                      <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <FileText className="w-5 h-5 text-[#0B3D91]" />
                            <div>
                              <h3 className="text-base font-bold text-[#0F172A]">
                                Patient&apos;s e-Hospital File (Original
                                Reports)
                              </h3>
                              <p className="text-xs text-[#475569]">
                                Chronological X-Rays, Lab Tests, Scans &amp;
                                Diagnoses stamped with Hospital &amp; Doctor.
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-mono text-[#475569] tabular-nums">
                            {filteredConsentedRecords.length} /{' '}
                            {consentedRecords.length}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 bg-[#E2E8F0]/60 p-1 rounded w-fit">
                          {(
                            [
                              { id: 'ALL', label: 'All Reports' },
                              { id: 'IMAGING', label: 'X-Ray / Scans / ECG' },
                              { id: 'LAB', label: 'Lab / Blood Tests' },
                              { id: 'CLINICAL', label: 'Rx & Discharge' },
                            ] as Array<{ id: SourceFilter; label: string }>
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setSourceFilter(f.id)}
                              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                                sourceFilter === f.id
                                  ? 'bg-white text-[#0B3D91]'
                                  : 'text-[#475569] hover:text-[#0F172A]'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="p-6 space-y-4 max-h-[840px] overflow-y-auto">
                        {filteredConsentedRecords.length === 0 ? (
                          <div className="py-10 text-center text-sm text-[#64748B]">
                            No medical reports in this filter category.
                          </div>
                        ) : (
                          filteredConsentedRecords.map((rec) => {
                            const isHighlighted =
                              highlightedRecordId === rec.id;
                            const isImage =
                              rec.attachment?.mimeType.startsWith('image/');
                            const isHospitalVerified =
                              rec.uploadedBy === 'HOSPITAL_VERIFIED';

                            return (
                              <div
                                key={rec.id}
                                ref={(el) => {
                                  recordRefs.current[rec.id] = el;
                                }}
                                className={`rounded border p-5 transition-colors ${
                                  isHighlighted
                                    ? 'border-[#0B3D91] bg-[#EFF6FF] ring-2 ring-[#0B3D91]/25'
                                    : 'border-[#CBD5E1] bg-white'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono text-xs font-bold text-white bg-[#0B3D91] px-2 py-0.5 rounded">
                                        {rec.recordCode}
                                      </span>
                                      <span className="text-sm font-bold text-[#0F172A]">
                                        {rec.reportTitle}
                                      </span>
                                      <span className="text-xs font-semibold text-[#475569]">
                                        · {rec.recordType}
                                      </span>
                                    </div>
                                    <div className="text-xs text-[#334155]">
                                      Hospital:{' '}
                                      <strong className="text-[#0F172A]">
                                        {rec.facilityName}
                                      </strong>
                                      {rec.diagnosingDoctor && (
                                        <>
                                          {' '}
                                          · Diagnosed by:{' '}
                                          <strong className="text-[#0B3D91]">
                                            Dr. {rec.diagnosingDoctor}
                                          </strong>
                                          {rec.doctorDepartment
                                            ? ` (${rec.doctorDepartment})`
                                            : ''}
                                        </>
                                      )}
                                    </div>
                                    <div className="text-[11px] flex items-center gap-1.5">
                                      {isHospitalVerified ? (
                                        <span className="inline-flex items-center gap-1 font-semibold text-[#166534]">
                                          <ShieldCheck className="w-3.5 h-3.5" />
                                          Hospital Verified Upload
                                          {rec.doctorHprId
                                            ? ` · HPR ${rec.doctorHprId}`
                                            : ''}
                                        </span>
                                      ) : (
                                        <span className="text-[#64748B]">
                                          Patient Self-Uploaded Record
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                                      {rec.recordDate}
                                    </div>
                                    {isHighlighted && (
                                      <div className="text-[11px] font-bold text-[#0B3D91] mt-1">
                                        Referenced Source
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="mt-3 flex items-start gap-4">
                                  <div className="flex-1 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                                    {rec.clinicalNotes}
                                  </div>

                                  {rec.attachment && (
                                    <div className="w-36 shrink-0 border border-[#CBD5E1] rounded p-2 bg-[#F8FAFC]">
                                      {isImage ? (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewRecord(rec)}
                                          className="block w-full text-left cursor-pointer"
                                        >
                                          <img
                                            src={rec.attachment.dataUrl}
                                            alt={rec.reportTitle}
                                            className="w-full h-24 object-cover rounded border border-[#E2E8F0] bg-black"
                                          />
                                          <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#0B3D91] truncate">
                                            <FileImage className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">
                                              Open Image
                                            </span>
                                          </div>
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewRecord(rec)}
                                          className="w-full py-3 px-2 text-center space-y-1 cursor-pointer hover:bg-white rounded"
                                        >
                                          <Paperclip className="w-5 h-5 text-[#0B3D91] mx-auto" />
                                          <div className="text-[11px] font-semibold text-[#0B3D91] truncate">
                                            {rec.attachment.fileName}
                                          </div>
                                          <div className="text-[10px] text-[#64748B]">
                                            {formatFileSize(
                                              rec.attachment.sizeBytes
                                            )}
                                          </div>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Viewer for X-Ray Images & PDF Reports */}
      {previewRecord && previewRecord.attachment && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-8"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#CBD5E1] rounded max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#0B3D91] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5" />
                <div>
                  <div className="text-sm font-bold">
                    [{previewRecord.recordCode}] {previewRecord.reportTitle} (
                    {previewRecord.recordType})
                  </div>
                  <div className="text-xs text-[#DCE8FF]">
                    {previewRecord.facilityName}
                    {previewRecord.diagnosingDoctor
                      ? ` · Dr. ${previewRecord.diagnosingDoctor}`
                      : ''}{' '}
                    · {previewRecord.recordDate} ·{' '}
                    {previewRecord.attachment.fileName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="p-1.5 hover:bg-white/15 rounded cursor-pointer"
                aria-label="Close report viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-auto bg-[#F4F6F9] flex-1 flex items-center justify-center">
              {previewRecord.attachment.mimeType.startsWith('image/') ? (
                <img
                  src={previewRecord.attachment.dataUrl}
                  alt={previewRecord.reportTitle}
                  className="max-w-full max-h-[68vh] object-contain border border-[#CBD5E1] bg-black rounded"
                />
              ) : previewRecord.attachment.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewRecord.attachment.dataUrl}
                  title={previewRecord.reportTitle}
                  className="w-full h-[68vh] border border-[#CBD5E1] bg-white rounded"
                />
              ) : (
                <div className="text-center space-y-3 py-10">
                  <p className="text-sm text-[#334155]">
                    Inline preview unavailable for this file format.
                  </p>
                  <a
                    href={previewRecord.attachment.dataUrl}
                    download={previewRecord.attachment.fileName}
                    className="inline-block px-4 py-2 text-xs font-semibold bg-[#0B3D91] text-white rounded"
                  >
                    Download {previewRecord.attachment.fileName}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
