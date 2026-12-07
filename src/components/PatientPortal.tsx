import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  FolderOpen,
  KeyRound,
  Paperclip,
  Phone,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  ALL_RECORD_TYPES,
  ConsentRequest,
  MedicalRecord,
  Patient,
  PatientSession,
  RecordType,
  ReportAttachment,
} from '../types';
import {
  formatAbhaDigits,
  formatDisplayDateTime,
  formatFileSize,
  getEffectiveConsentStatus,
  stripDigits,
} from '../utils/storageAndHash';

interface PatientPortalProps {
  session: PatientSession | null;
  patient: Patient | null;
  patients: Patient[];
  records: MedicalRecord[];
  consents: ConsentRequest[];
  onPatientLogin: (session: PatientSession) => void;
  onLinkAbha: (patientId: string, abhaNumber: string) => void;
  onAddPatientReport: (data: {
    patientId: string;
    reportTitle: string;
    facilityName: string;
    diagnosingDoctor?: string;
    recordType: RecordType;
    recordDate: string;
    clinicalNotes: string;
    attachment?: ReportAttachment;
  }) => { ok: boolean; record?: MedicalRecord; error?: string };
  onDeletePatientReport: (recordId: string) => void;
  onApproveConsent: (consentId: string) => void;
  onRejectConsent: (consentId: string) => void;
  onRevokeConsent: (consentId: string) => void;
  onNavigateLogin: () => void;
}

type FileFilter = 'ALL' | 'IMAGING' | 'LAB' | 'CLINICAL';

const MAX_ATTACHMENT_BYTES = 1.5 * 1024 * 1024; // 1.5 MB to keep localStorage fast and reliable

function matchesFileFilter(type: RecordType, filter: FileFilter): boolean {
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

export const PatientPortal: React.FC<PatientPortalProps> = ({
  session,
  patient,
  patients,
  records,
  consents,
  onPatientLogin,
  onLinkAbha,
  onAddPatientReport,
  onDeletePatientReport,
  onApproveConsent,
  onRejectConsent,
  onRevokeConsent,
  onNavigateLogin,
}) => {
  // Inline patient login if navigated directly via role switcher
  const [loginMode, setLoginMode] = useState<'ABHA' | 'MOBILE'>('ABHA');
  const [idInput, setIdInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [loginError, setLoginError] = useState('');

  // Inline ABHA linking
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [newAbhaInput, setNewAbhaInput] = useState('');
  const [linkOtpSent, setLinkOtpSent] = useState(false);
  const [linkOtpInput, setLinkOtpInput] = useState('');
  const [linkError, setLinkError] = useState('');

  // Add Clinical Report to e-Hospital File form state
  const [recordType, setRecordType] = useState<RecordType>('X-Ray');
  const [reportTitle, setReportTitle] = useState('');
  const [facilityName, setFacilityName] = useState('');
  const [diagnosingDoctor, setDiagnosingDoctor] = useState('');
  const [recordDate, setRecordDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [attachment, setAttachment] = useState<ReportAttachment | undefined>(
    undefined
  );
  const [reportError, setReportError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  // Stored file filtering & attachment preview lightbox
  const [fileFilter, setFileFilter] = useState<FileFilter>('ALL');
  const [previewRecord, setPreviewRecord] = useState<MedicalRecord | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!session || !patient) {
    const handleSendOtp = () => {
      setLoginError('');
      if (patients.length === 0) {
        setLoginError(
          'No patient e-Hospital Files created yet. Create your e-Hospital File on the Portal Home screen.'
        );
        return;
      }
      if (loginMode === 'ABHA') {
        const digits = stripDigits(idInput);
        if (digits.length !== 14) {
          setLoginError('Enter a valid 14-digit ABHA Number.');
          return;
        }
        const found = patients.find(
          (p) => p.abhaNumber && stripDigits(p.abhaNumber) === digits
        );
        if (!found) {
          setLoginError(
            `No patient found with ABHA ${formatAbhaDigits(digits)}.`
          );
          return;
        }
        setOtpSent(true);
      } else {
        const digits = stripDigits(idInput);
        if (digits.length !== 10) {
          setLoginError('Enter a valid 10-digit Indian mobile number.');
          return;
        }
        const found = patients.find((p) => stripDigits(p.phone) === digits);
        if (!found) {
          setLoginError(`No patient found with mobile +91-${digits}.`);
          return;
        }
        setOtpSent(true);
      }
    };

    const handleVerifyLogin = (e: React.FormEvent) => {
      e.preventDefault();
      setLoginError('');
      if (!otpSent) {
        handleSendOtp();
        return;
      }
      if (stripDigits(otpInput).length !== 6) {
        setLoginError('Enter a valid 6-digit Mock OTP (e.g., 123456).');
        return;
      }
      const digits = stripDigits(idInput);
      const found =
        loginMode === 'ABHA'
          ? patients.find(
              (p) => p.abhaNumber && stripDigits(p.abhaNumber) === digits
            )
          : patients.find((p) => stripDigits(p.phone) === digits);

      if (!found) {
        setLoginError('Patient e-Hospital File not found.');
        return;
      }

      onPatientLogin({
        patientId: found.id,
        loginMethod: loginMode,
        loggedInAt: new Date().toISOString(),
      });
    };

    return (
      <div className="max-w-[1440px] mx-auto px-8 py-10">
        <div className="max-w-[600px] mx-auto bg-white border border-[#CBD5E1] rounded p-8">
          <h2 className="text-lg font-bold text-[#0F172A]">
            Open Your Digital e-Hospital File
          </h2>
          <p className="text-sm text-[#475569] mt-1 mb-6">
            Sign in with your 14-digit ABHA Number or registered Mobile Number,
            or create a new personal e-Hospital File.
          </p>

          {patients.length === 0 ? (
            <div className="p-6 bg-[#F8FAFC] border border-[#CBD5E1] rounded text-center space-y-3">
              <p className="text-sm font-semibold text-[#1E293B]">
                No patient e-Hospital Files created yet.
              </p>
              <p className="text-xs text-[#64748B]">
                Create your personal digital hospital file to store X-Rays, Lab
                Tests, Scans, and Prescriptions for doctor review.
              </p>
              <button
                type="button"
                onClick={onNavigateLogin}
                className="px-5 py-2.5 text-xs font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded cursor-pointer"
              >
                Create My e-Hospital File
              </button>
            </div>
          ) : (
            <form onSubmit={handleVerifyLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#1E293B] mb-1.5">
                  {loginMode === 'ABHA'
                    ? '14-Digit ABHA Number'
                    : 'Registered 10-Digit Mobile Number'}
                </label>
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={idInput}
                    onChange={(e) => {
                      setIdInput(e.target.value);
                      setOtpSent(false);
                      setLoginError('');
                    }}
                    placeholder={
                      loginMode === 'ABHA'
                        ? 'e.g., 12-3456-7890-1234'
                        : '10-digit mobile number'
                    }
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-[#94A3B8] rounded"
                  />
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    className="px-4 py-2.5 text-sm font-semibold bg-[#0B3D91] text-white rounded hover:bg-[#082E6F] whitespace-nowrap cursor-pointer"
                  >
                    Send Mock OTP
                  </button>
                </div>
              </div>

              {otpSent && (
                <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded space-y-3">
                  <div className="text-xs text-[#166534]">
                    Mock OTP dispatched. Enter <strong>123456</strong> or any 6
                    digits.
                  </div>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) =>
                        setOtpInput(stripDigits(e.target.value).slice(0, 6))
                      }
                      placeholder="123456"
                      className="w-40 px-3 py-2 text-sm font-mono tracking-widest border border-[#94A3B8] rounded bg-white"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2 text-sm font-semibold bg-[#138808] text-white rounded hover:bg-[#0F6E06] cursor-pointer"
                    >
                      Verify OTP &amp; Open File
                    </button>
                  </div>
                </div>
              )}

              {loginError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B]">
                  {loginError}
                </div>
              )}

              <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between">
                {loginMode === 'ABHA' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('MOBILE');
                      setIdInput('');
                      setOtpSent(false);
                      setLoginError('');
                    }}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                    Don&apos;t have an ABHA ID? Login with Mobile Number
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('ABHA');
                      setIdInput('');
                      setOtpSent(false);
                      setLoginError('');
                    }}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    Have an ABHA ID? Login with 14-Digit ABHA Number
                  </button>
                )}

                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="text-xs font-semibold text-[#475569] hover:text-[#0B3D91] hover:underline cursor-pointer"
                >
                  Create New File
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const patientRecords = records
    .filter((r) => r.patientId === patient.id)
    .sort((a, b) => b.recordDate.localeCompare(a.recordDate));

  const filteredRecords = patientRecords.filter((r) =>
    matchesFileFilter(r.recordType, fileFilter)
  );

  const patientConsents = consents
    .filter((c) => c.patientId === patient.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const pendingConsents = patientConsents.filter(
    (c) => getEffectiveConsentStatus(c) === 'PENDING'
  );
  const nonPendingConsents = patientConsents.filter(
    (c) => getEffectiveConsentStatus(c) !== 'PENDING'
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setReportError('');
    const file = e.target.files?.[0];
    if (!file) {
      setAttachment(undefined);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setReportError(
        `File "${file.name}" is ${formatFileSize(file.size)}. Please choose an image or PDF under 1.5 MB so it stores reliably in browser localStorage.`
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachment({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataUrl: reader.result,
          sizeBytes: file.size,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveReport = (e: React.FormEvent) => {
    e.preventDefault();
    setReportError('');
    setActionMessage('');

    if (!reportTitle.trim()) {
      setReportError(
        'Please enter a Test / Report Title (e.g., Chest X-Ray PA View, CBC Blood Test, Prescription).'
      );
      return;
    }
    if (!facilityName.trim()) {
      setReportError('Please enter the Hospital / Diagnostic Lab name.');
      return;
    }
    if (!recordDate) {
      setReportError('Please select the report date.');
      return;
    }
    if (!clinicalNotes.trim() && !attachment) {
      setReportError(
        'Please enter clinical findings/notes from the report or attach an X-Ray / Lab PDF file.'
      );
      return;
    }

    const res = onAddPatientReport({
      patientId: patient.id,
      reportTitle: reportTitle.trim(),
      facilityName: facilityName.trim(),
      diagnosingDoctor: diagnosingDoctor.trim()
        ? diagnosingDoctor.trim().replace(/^Dr\.?\s*/i, '')
        : undefined,
      recordType,
      recordDate,
      clinicalNotes:
        clinicalNotes.trim() ||
        `Attached ${recordType} report (${attachment?.fileName}) uploaded by patient for clinician review.`,
      attachment,
    });

    if (!res.ok) {
      setReportError(
        res.error ||
          'Could not save report to browser localStorage (storage quota may be full). Try using a smaller attachment.'
      );
      return;
    }

    setActionMessage(
      `Saved ${res.record?.recordCode} (${recordType} — ${reportTitle.trim()}) to your personal e-Hospital File.`
    );
    setReportTitle('');
    setFacilityName('');
    setDiagnosingDoctor('');
    setClinicalNotes('');
    setAttachment(undefined);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleLinkAbhaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError('');
    const digits = stripDigits(newAbhaInput);
    if (digits.length !== 14) {
      setLinkError('Please enter a valid 14-digit ABHA Number.');
      return;
    }
    const duplicate = patients.find(
      (p) =>
        p.id !== patient.id &&
        p.abhaNumber &&
        stripDigits(p.abhaNumber) === digits
    );
    if (duplicate) {
      setLinkError(
        `This ABHA Number is already linked to another file (${duplicate.id}).`
      );
      return;
    }
    if (!linkOtpSent) {
      setLinkOtpSent(true);
      return;
    }
    if (stripDigits(linkOtpInput).length !== 6) {
      setLinkError('Enter a 6-digit Mock OTP (e.g., 123456).');
      return;
    }

    const formatted = formatAbhaDigits(digits);
    onLinkAbha(patient.id, formatted);
    setShowLinkForm(false);
    setNewAbhaInput('');
    setLinkOtpSent(false);
    setLinkOtpInput('');
    setActionMessage(
      `ABHA Number ${formatted} verified and linked to your e-Hospital File.`
    );
  };

  const imagingCount = patientRecords.filter((r) =>
    matchesFileFilter(r.recordType, 'IMAGING')
  ).length;
  const labCount = patientRecords.filter((r) =>
    matchesFileFilter(r.recordType, 'LAB')
  ).length;
  const clinicalDocsCount = patientRecords.filter((r) =>
    matchesFileFilter(r.recordType, 'CLINICAL')
  ).length;

  return (
    <div className="max-w-[1440px] mx-auto px-8 py-8 space-y-6">
      {/* Page Title */}
      <div className="flex items-end justify-between border-b border-[#CBD5E1] pb-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">
            My Digital e-Hospital File &amp; Consent Manager
          </h2>
          <p className="text-sm text-[#475569] mt-1">
            Store all your X-Rays, Lab Tests, Scans, ECGs, Prescriptions, and
            Discharge Summaries in one portable medical file for doctors to
            review with AI-assisted summarization.
          </p>
        </div>
        <div className="flex items-center gap-5 text-xs text-[#334155] tabular-nums">
          <div>
            Total Reports:{' '}
            <strong className="font-mono text-[#0B3D91]">
              {patientRecords.length}
            </strong>
          </div>
          <span aria-hidden="true" className="text-[#CBD5E1]">
            |
          </span>
          <div>
            Imaging / Scans:{' '}
            <strong className="font-mono text-[#0F172A]">{imagingCount}</strong>
          </div>
          <span aria-hidden="true" className="text-[#CBD5E1]">
            |
          </span>
          <div>
            Lab / Pathology:{' '}
            <strong className="font-mono text-[#0F172A]">{labCount}</strong>
          </div>
          <span aria-hidden="true" className="text-[#CBD5E1]">
            |
          </span>
          <div>
            Rx / Discharge:{' '}
            <strong className="font-mono text-[#0F172A]">
              {clinicalDocsCount}
            </strong>
          </div>
        </div>
      </div>

      {/* Optional "Link ABHA ID Later" Banner */}
      {!patient.abhaNumber && (
        <div className="p-4 bg-[#FFF8EB] border border-[#F5C26B] rounded flex items-center justify-between gap-6">
          <div>
            <div className="text-sm font-bold text-[#7C4A03]">
              Link ABHA ID Later — Your e-Hospital File Works Without Blocking
              Care
            </div>
            <p className="text-xs text-[#7C4A03] mt-0.5">
              Signed in via Mobile (+91-{patient.phone}) &amp; Hospital File ID{' '}
              <span className="font-mono font-semibold">{patient.id}</span>. You
              can store all medical reports and share them with doctors now, or
              link your 14-digit ABHA Number anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowLinkForm(true)}
            className="px-4 py-2 text-xs font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            Link ABHA ID Now
          </button>
        </div>
      )}

      {/* TOP PRIORITY: Pending Doctor Consent Requests (immediately visible above fold) */}
      {pendingConsents.length > 0 && (
        <section className="bg-white border-2 border-[#0B3D91] rounded">
          <div className="px-6 py-3.5 bg-[#EFF6FF] border-b border-[#BFDBFE] flex items-center justify-between">
            <div className="text-sm font-bold text-[#0B3D91]">
              Action Required — {pendingConsents.length} Doctor Consent{' '}
              {pendingConsents.length === 1 ? 'Request' : 'Requests'} for Your
              e-Hospital File
            </div>
            <span className="text-xs font-semibold text-[#1E3A8A]">
              ABDM Consent Gate
            </span>
          </div>
          <div className="p-5 space-y-4">
            {pendingConsents.map((req) => (
              <div
                key={req.id}
                className="border border-[#CBD5E1] rounded p-4 bg-[#FAFBFD] flex items-center justify-between gap-6"
              >
                <div className="space-y-1.5">
                  <div className="text-xs font-mono text-[#64748B] tabular-nums">
                    {req.id} · Requested {formatDisplayDateTime(req.createdAt)}
                  </div>
                  <div className="text-sm font-bold text-[#0F172A]">
                    Dr. {req.doctorName} ({req.doctorDepartment})
                    {req.doctorHospital ? ` · ${req.doctorHospital}` : ''} —
                    HPR:{' '}
                    <span className="font-mono font-normal">
                      {req.doctorHprId}
                    </span>
                  </div>
                  <p className="text-sm text-[#1E293B]">
                    Requesting access to your{' '}
                    <strong>{req.recordTypes.join(', ')}</strong> ({req.dateFrom}{' '}
                    to {req.dateTo}) for <strong>{req.purpose}</strong>. Access
                    expires automatically after{' '}
                    <strong>{req.expiryHours} hour(s)</strong>.
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onApproveConsent(req.id);
                      setActionMessage(
                        `Approved Consent ${req.id} for Dr. ${req.doctorName}. Doctor can now view your e-Hospital File and AI summary.`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Consent
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRejectConsent(req.id);
                      setActionMessage(
                        `Rejected Consent Request ${req.id} from Dr. ${req.doctorName}.`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold bg-[#C62828] hover:bg-[#991B1B] text-white rounded whitespace-nowrap cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {actionMessage && (
        <div className="p-3.5 bg-[#F0FDF4] border border-[#86EFAC] rounded text-sm text-[#166534] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage('')}
            className="text-xs font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* MAIN 2-COLUMN DESKTOP DASHBOARD */}
      <div className="grid grid-cols-12 gap-8 items-start">
        {/* LEFT COLUMN (4 cols): Patient Identity Card + Doctor Consents */}
        <aside className="col-span-4 space-y-6">
          {/* Patient Identity Card */}
          <section className="bg-white border border-[#CBD5E1] rounded">
            <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2.5">
              <User className="w-5 h-5 text-[#0B3D91]" />
              <h3 className="text-base font-bold text-[#0F172A]">
                Patient e-Hospital Identity
              </h3>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <div className="text-xs text-[#64748B]">Patient Name</div>
                <div className="text-lg font-bold text-[#0F172A] mt-0.5">
                  {patient.name}
                </div>
                <div className="text-xs text-[#475569] mt-0.5 tabular-nums">
                  {patient.age} Years · {patient.gender}
                  {patient.bloodGroup ? ` · Blood Group ${patient.bloodGroup}` : ''}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">e-Hospital File ID</span>
                  <span className="font-mono font-semibold text-[#0B3D91] tabular-nums">
                    {patient.id}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Registered Mobile</span>
                  <span className="font-mono text-[#0F172A] tabular-nums">
                    +91-{patient.phone}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Stored Reports</span>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {patientRecords.length}
                  </span>
                </div>
              </div>

              {/* ABHA Block */}
              <div className="pt-4 border-t border-[#E2E8F0]">
                <div className="text-xs font-semibold text-[#334155] mb-1.5">
                  ABHA Number
                </div>
                {patient.abhaNumber ? (
                  <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#166534]">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      Verified 14-Digit ABHA Linked
                    </div>
                    <div className="font-mono text-sm font-bold text-[#0F172A] mt-1 tabular-nums">
                      {patient.abhaNumber}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {!showLinkForm ? (
                      <button
                        type="button"
                        onClick={() => setShowLinkForm(true)}
                        className="w-full py-2 px-3 text-xs font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded transition-colors cursor-pointer"
                      >
                        No ABHA Linked — Link Now
                      </button>
                    ) : (
                      <form
                        onSubmit={handleLinkAbhaSubmit}
                        className="p-3.5 bg-[#F8FAFC] border border-[#94A3B8] rounded space-y-2.5"
                      >
                        <input
                          type="text"
                          value={newAbhaInput}
                          onChange={(e) => {
                            setNewAbhaInput(e.target.value);
                            setLinkOtpSent(false);
                          }}
                          placeholder="14-digit ABHA number"
                          className="w-full px-3 py-2 text-xs font-mono border border-[#94A3B8] rounded bg-white"
                        />
                        {linkOtpSent && (
                          <input
                            type="text"
                            maxLength={6}
                            value={linkOtpInput}
                            onChange={(e) =>
                              setLinkOtpInput(
                                stripDigits(e.target.value).slice(0, 6)
                              )
                            }
                            placeholder="Mock OTP (123456)"
                            className="w-full px-3 py-2 text-xs font-mono border border-[#94A3B8] rounded bg-white"
                          />
                        )}
                        {linkError && (
                          <div className="text-xs text-[#DC2626]">
                            {linkError}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="flex-1 py-1.5 text-xs font-semibold bg-[#138808] text-white rounded cursor-pointer"
                          >
                            {linkOtpSent ? 'Verify & Link' : 'Send Mock OTP'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowLinkForm(false);
                              setLinkOtpSent(false);
                              setLinkError('');
                            }}
                            className="px-2.5 py-1.5 text-xs text-[#475569] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Doctor Consent Access History */}
          <section className="bg-white border border-[#CBD5E1] rounded">
            <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F172A]">
                Doctor Access Consents
              </h3>
              <span className="text-xs font-mono text-[#475569] tabular-nums">
                {nonPendingConsents.length}
              </span>
            </div>

            <div className="p-5">
              {nonPendingConsents.length === 0 ? (
                <p className="text-xs text-[#64748B] leading-relaxed">
                  No active or past doctor consents yet. When a doctor requests
                  access to your e-Hospital File, approve or revoke access here.
                </p>
              ) : (
                <div className="space-y-3">
                  {nonPendingConsents.map((c) => {
                    const status = getEffectiveConsentStatus(c);
                    return (
                      <div
                        key={c.id}
                        className="p-3.5 border border-[#E2E8F0] rounded bg-[#FAFBFD] space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-[#0F172A]">
                              Dr. {c.doctorName}
                            </div>
                            <div className="text-xs text-[#475569]">
                              {c.doctorHospital ? `${c.doctorHospital} · ` : ''}
                              {c.doctorDepartment} · {c.purpose}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-bold font-mono ${
                              status === 'APPROVED'
                                ? 'text-[#166534]'
                                : status === 'REVOKED' || status === 'REJECTED'
                                ? 'text-[#C62828]'
                                : 'text-[#92400E]'
                            }`}
                          >
                            {status === 'APPROVED' ? 'ACTIVE' : status}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {c.id} · Scope: {c.dateFrom} to {c.dateTo}
                        </div>
                        {status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => {
                              onRevokeConsent(c.id);
                              setActionMessage(
                                `Consent ${c.id} revoked. Dr. ${c.doctorName} can no longer view your e-Hospital File.`
                              );
                            }}
                            className="w-full py-1.5 text-xs font-semibold text-[#C62828] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded transition-colors cursor-pointer"
                          >
                            Revoke Doctor Access
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </aside>

        {/* RIGHT COLUMN (8 cols): Add Clinical Reports + Stored e-Hospital File */}
        <div className="col-span-8 space-y-6">
          {/* ADD CLINICAL REPORT TO E-HOSPITAL FILE */}
          <section className="bg-white border border-[#CBD5E1] rounded">
            <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FilePlus2 className="w-5 h-5 text-[#0B3D91]" />
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">
                    Add Clinical Report / Medical Test to My e-Hospital File
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Upload X-Rays, Blood / Lab Tests, CT/MRI Scans, ECGs,
                    Prescriptions, and Discharge Summaries for your doctor.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveReport} className="p-6 space-y-4">
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-4">
                  <label
                    htmlFor="rep-type"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Report Category / Test Type *
                  </label>
                  <select
                    id="rep-type"
                    value={recordType}
                    onChange={(e) =>
                      setRecordType(e.target.value as RecordType)
                    }
                    className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white text-[#0F172A]"
                  >
                    {ALL_RECORD_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-5">
                  <label
                    htmlFor="rep-title"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Test / Report Name *
                  </label>
                  <input
                    id="rep-title"
                    type="text"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder="e.g., Chest X-Ray PA View, CBC & HbA1c, Brain MRI"
                    className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                  />
                </div>

                <div className="col-span-3">
                  <label
                    htmlFor="rep-date"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Report Date *
                  </label>
                  <input
                    id="rep-date"
                    type="date"
                    value={recordDate}
                    onChange={(e) => setRecordDate(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-4">
                  <label
                    htmlFor="rep-facility"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Hospital / Diagnostic Lab Name *
                  </label>
                  <input
                    id="rep-facility"
                    type="text"
                    value={facilityName}
                    onChange={(e) => setFacilityName(e.target.value)}
                    placeholder="e.g., AIIMS Radiology, Metropolis Lab"
                    className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                  />
                </div>

                <div className="col-span-4">
                  <label
                    htmlFor="rep-doctor"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Diagnosing Doctor Name (Optional)
                  </label>
                  <input
                    id="rep-doctor"
                    type="text"
                    value={diagnosingDoctor}
                    onChange={(e) => setDiagnosingDoctor(e.target.value)}
                    placeholder="e.g., Doctor who performed diagnosis"
                    className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                  />
                </div>

                <div className="col-span-4">
                  <label
                    htmlFor="rep-file"
                    className="block text-xs font-bold text-[#334155] mb-1.5"
                  >
                    Attach X-Ray / Lab PDF (Max 1.5 MB)
                  </label>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="rep-file"
                      className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#0B3D91] border border-dashed border-[#94A3B8] rounded cursor-pointer truncate"
                    >
                      <Upload className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {attachment
                          ? `${attachment.fileName} (${formatFileSize(attachment.sizeBytes)})`
                          : 'Choose Image or PDF'}
                      </span>
                    </label>
                    <input
                      id="rep-file"
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    {attachment && (
                      <button
                        type="button"
                        onClick={() => {
                          setAttachment(undefined);
                          if (fileInputRef.current)
                            fileInputRef.current.value = '';
                        }}
                        className="px-2 py-2 text-xs font-semibold text-[#C62828] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="rep-notes"
                  className="block text-xs font-bold text-[#334155] mb-1.5"
                >
                  Clinical Findings / Test Values / Doctor&apos;s Report Text *
                </label>
                <textarea
                  id="rep-notes"
                  rows={5}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="Enter the findings from this report (e.g., X-Ray impression, Lab values like HbA1c / Hemoglobin / Creatinine, Diagnoses, Prescribed Medications & dosage, Drug Allergies, or Prior Surgeries). The Doctor Portal's AI will read all your stored reports to build a clear summary."
                  className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white leading-relaxed"
                />
              </div>

              {reportError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{reportError}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  Save Report to My e-Hospital File
                </button>
              </div>
            </form>
          </section>

          {/* STORED E-HOSPITAL FILE REPOSITORY */}
          <section className="bg-white border border-[#CBD5E1] rounded">
            <div className="px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                <FolderOpen className="w-5 h-5 text-[#0B3D91]" />
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">
                    My Stored e-Hospital File ({patientRecords.length}{' '}
                    {patientRecords.length === 1 ? 'Report' : 'Reports'})
                  </h3>
                  <p className="text-xs text-[#475569]">
                    Complete chronological history carried digitally by the
                    patient.
                  </p>
                </div>
              </div>

              {/* Filter Controls */}
              <div className="flex items-center gap-1 bg-[#E2E8F0]/60 p-1 rounded">
                {(
                  [
                    { id: 'ALL', label: 'All Reports' },
                    { id: 'IMAGING', label: 'X-Ray / Scans / ECG' },
                    { id: 'LAB', label: 'Lab / Blood Tests' },
                    { id: 'CLINICAL', label: 'Rx & Discharge' },
                  ] as Array<{ id: FileFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFileFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      fileFilter === f.id
                        ? 'bg-white text-[#0B3D91]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-6">
              {patientRecords.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#334155]">
                    No clinical reports stored in your e-Hospital File yet.
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Add your past X-Rays, Lab Reports, Scans, Prescriptions, or
                    Discharge Summaries using the form above so any doctor can
                    understand your full medical history instantly.
                  </p>
                </div>
              ) : filteredRecords.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#64748B]">
                  No reports found in this category.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredRecords.map((rec) => {
                    const isImage = rec.attachment?.mimeType.startsWith('image/');
                    const isHospitalVerified =
                      rec.uploadedBy === 'HOSPITAL_VERIFIED';

                    return (
                      <article
                        key={rec.id}
                        className="border border-[#CBD5E1] rounded p-5 bg-white space-y-3"
                      >
                        <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2.5 flex-wrap">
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
                              )}{' '}
                              · Date:{' '}
                              <span className="font-mono tabular-nums">
                                {rec.recordDate}
                              </span>
                            </div>
                            <div className="text-[11px]">
                              {isHospitalVerified ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#166534]">
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  Hospital Verified Direct Upload
                                  {rec.doctorHprId
                                    ? ` · HPR ${rec.doctorHprId}`
                                    : ''}
                                </span>
                              ) : (
                                <span className="text-[#64748B]">
                                  Patient Self-Uploaded
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {rec.attachment && (
                              <button
                                type="button"
                                onClick={() => setPreviewRecord(rec)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#0B3D91] border border-[#BFDBFE] rounded cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                View Attached File
                              </button>
                            )}
                            {!isHospitalVerified && (
                              <button
                                type="button"
                                onClick={() => onDeletePatientReport(rec.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#C62828] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                title="Remove self-uploaded report from file"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-start gap-5">
                          <div className="flex-1 text-sm text-[#1E293B] whitespace-pre-wrap leading-relaxed">
                            {rec.clinicalNotes}
                          </div>

                          {rec.attachment && (
                            <div className="w-40 shrink-0 border border-[#CBD5E1] rounded p-2 bg-[#F8FAFC]">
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
                                  <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#0B3D91] truncate">
                                    <FileImage className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">
                                      {rec.attachment.fileName}
                                    </span>
                                  </div>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPreviewRecord(rec)}
                                  className="w-full py-4 px-2 text-center space-y-1 cursor-pointer hover:bg-white rounded"
                                >
                                  <Paperclip className="w-5 h-5 text-[#0B3D91] mx-auto" />
                                  <div className="text-[11px] font-semibold text-[#0B3D91] truncate">
                                    {rec.attachment.fileName}
                                  </div>
                                  <div className="text-[10px] text-[#64748B]">
                                    {formatFileSize(rec.attachment.sizeBytes)}
                                  </div>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Attachment Lightbox Viewer Modal */}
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
                    {previewRecord.facilityName} · {previewRecord.recordDate} ·{' '}
                    {previewRecord.attachment.fileName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="p-1.5 hover:bg-white/15 rounded cursor-pointer"
                aria-label="Close preview"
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
                    Preview not available for this file format.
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
