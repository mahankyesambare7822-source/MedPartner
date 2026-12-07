import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderPlus,
  KeyRound,
  Phone,
  Stethoscope,
  User,
} from 'lucide-react';
import {
  DoctorSession,
  Gender,
  Patient,
  PatientSession,
} from '../types';
import {
  formatAbhaDigits,
  generateInternalPatientId,
  stripDigits,
} from '../utils/storageAndHash';

type LoginTab = 'patient' | 'doctor';
type PatientAuthSubMode = 'register' | 'signin';

interface LoginProps {
  patients: Patient[];
  onRegisterAndLoginPatient: (data: {
    name: string;
    age: number;
    gender: Gender;
    bloodGroup?: string;
    phone: string;
    abhaNumber: string | null;
    abhaVerified: boolean;
  }) => void;
  onPatientLogin: (session: PatientSession) => void;
  onDoctorLogin: (session: DoctorSession) => void;
}

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const Login: React.FC<LoginProps> = ({
  patients,
  onRegisterAndLoginPatient,
  onPatientLogin,
  onDoctorLogin,
}) => {
  const [activeTab, setActiveTab] = useState<LoginTab>('patient');

  // Patient Sub-mode: default to Register when clean slate has 0 patients
  const [patientSubMode, setPatientSubMode] = useState<PatientAuthSubMode>(
    patients.length === 0 ? 'register' : 'signin'
  );

  // Patient Registration ("Create My e-Hospital File")
  const [regName, setRegName] = useState('');
  const [regAge, setRegAge] = useState('');
  const [regGender, setRegGender] = useState<Gender>('Male');
  const [regBloodGroup, setRegBloodGroup] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAbha, setRegAbha] = useState('');
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regOtpInput, setRegOtpInput] = useState('');
  const [regError, setRegError] = useState('');

  // Patient Sign-In (Dual Option: ABHA or Mobile)
  const [signInMethod, setSignInMethod] = useState<'ABHA' | 'MOBILE'>('ABHA');
  const [abhaInput, setAbhaInput] = useState('');
  const [mobileInput, setMobileInput] = useState('');
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [loginOtpInput, setLoginOtpInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginInfo, setLoginInfo] = useState('');

  // Doctor / Hospital Login
  const [doctorName, setDoctorName] = useState('');
  const [doctorHospital, setDoctorHospital] = useState('');
  const [doctorDept, setDoctorDept] = useState('');
  const [doctorHpr, setDoctorHpr] = useState('');
  const [doctorError, setDoctorError] = useState('');

  const nextPatientId = generateInternalPatientId(patients);

  const validateNewPatientBase = (): {
    ageNum: number;
    cleanPhone: string;
  } | null => {
    if (!regName.trim()) {
      setRegError('Please enter your full name.');
      return null;
    }
    const ageNum = parseInt(regAge, 10);
    if (Number.isNaN(ageNum) || ageNum < 0 || ageNum > 120) {
      setRegError('Please enter a valid age between 0 and 120.');
      return null;
    }
    const cleanPhone = stripDigits(regPhone);
    if (cleanPhone.length !== 10) {
      setRegError('Please enter a valid 10-digit Indian mobile number.');
      return null;
    }
    const existingPhone = patients.find(
      (p) => stripDigits(p.phone) === cleanPhone
    );
    if (existingPhone) {
      setRegError(
        `An e-Hospital File with mobile +91-${cleanPhone} already exists (${existingPhone.name} — ${existingPhone.id}). Use "Sign In" instead.`
      );
      return null;
    }
    return { ageNum, cleanPhone };
  };

  const handleSendRegAbhaOtp = () => {
    setRegError('');
    const digits = stripDigits(regAbha);
    if (digits.length !== 14) {
      setRegError('Please enter a valid 14-digit ABHA Number.');
      return;
    }
    const dup = patients.find(
      (p) => p.abhaNumber && stripDigits(p.abhaNumber) === digits
    );
    if (dup) {
      setRegError(
        `ABHA ${formatAbhaDigits(digits)} is already registered (${dup.name}). Use "Sign In" instead.`
      );
      return;
    }
    setRegOtpSent(true);
  };

  const handleCreateFileWithAbha = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    const base = validateNewPatientBase();
    if (!base) return;

    const digits = stripDigits(regAbha);
    if (digits.length !== 14) {
      setRegError(
        'Enter a 14-digit ABHA Number and verify OTP, or click "Create File Without ABHA (Use Mobile & Internal ID)".'
      );
      return;
    }
    if (!regOtpSent) {
      setRegError('Please click "Send Mock OTP" to verify your ABHA Number.');
      return;
    }
    if (stripDigits(regOtpInput).length !== 6) {
      setRegError('Please enter a 6-digit Mock OTP (e.g., 123456).');
      return;
    }

    onRegisterAndLoginPatient({
      name: regName.trim(),
      age: base.ageNum,
      gender: regGender,
      bloodGroup: regBloodGroup || undefined,
      phone: base.cleanPhone,
      abhaNumber: formatAbhaDigits(digits),
      abhaVerified: true,
    });
  };

  const handleCreateFileWithoutAbha = () => {
    setRegError('');
    const base = validateNewPatientBase();
    if (!base) return;

    onRegisterAndLoginPatient({
      name: regName.trim(),
      age: base.ageNum,
      gender: regGender,
      bloodGroup: regBloodGroup || undefined,
      phone: base.cleanPhone,
      abhaNumber: null,
      abhaVerified: false,
    });
  };

  const handleSendSignInOtp = () => {
    setLoginError('');
    setLoginInfo('');
    if (patients.length === 0) {
      setLoginError(
        'No patient e-Hospital Files created yet. Switch to "Create My e-Hospital File" to register first.'
      );
      return;
    }

    if (signInMethod === 'ABHA') {
      const digits = stripDigits(abhaInput);
      if (digits.length !== 14) {
        setLoginError('Please enter a valid 14-digit ABHA Number.');
        return;
      }
      const matched = patients.find(
        (p) => p.abhaNumber && stripDigits(p.abhaNumber) === digits
      );
      if (!matched) {
        setLoginError(
          `No e-Hospital File found with ABHA ${formatAbhaDigits(digits)}.`
        );
        return;
      }
      setLoginOtpSent(true);
      setLoginInfo(
        `Mock OTP dispatched to mobile linked with ABHA ${formatAbhaDigits(digits)}. Enter 123456 or any 6-digit code.`
      );
    } else {
      const digits = stripDigits(mobileInput);
      if (digits.length !== 10) {
        setLoginError('Please enter a valid 10-digit Indian mobile number.');
        return;
      }
      const matched = patients.find((p) => stripDigits(p.phone) === digits);
      if (!matched) {
        setLoginError(
          `No e-Hospital File found with Mobile +91-${digits}.`
        );
        return;
      }
      setLoginOtpSent(true);
      setLoginInfo(
        `Mock OTP dispatched to +91-${digits}. Enter 123456 or any 6-digit code to access File ID ${matched.id}.`
      );
    }
  };

  const handlePatientSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    if (!loginOtpSent) {
      handleSendSignInOtp();
      return;
    }
    if (stripDigits(loginOtpInput).length !== 6) {
      setLoginError('Please enter a valid 6-digit Mock OTP (e.g., 123456).');
      return;
    }

    const matched =
      signInMethod === 'ABHA'
        ? patients.find(
            (p) =>
              p.abhaNumber &&
              stripDigits(p.abhaNumber) === stripDigits(abhaInput)
          )
        : patients.find(
            (p) => stripDigits(p.phone) === stripDigits(mobileInput)
          );

    if (!matched) {
      setLoginError('Patient e-Hospital File could not be located.');
      return;
    }

    onPatientLogin({
      patientId: matched.id,
      loginMethod: signInMethod,
      loggedInAt: new Date().toISOString(),
    });
  };

  const handleDoctorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDoctorError('');
    if (
      !doctorName.trim() ||
      !doctorHospital.trim() ||
      !doctorDept.trim() ||
      !doctorHpr.trim()
    ) {
      setDoctorError(
        'Please enter Doctor Name, Hospital Name, Department, and HPR ID / Official Email.'
      );
      return;
    }

    onDoctorLogin({
      name: doctorName.trim().replace(/^Dr\.?\s*/i, ''),
      hospitalName: doctorHospital.trim(),
      department: doctorDept.trim(),
      hprId: doctorHpr.trim(),
      loggedInAt: new Date().toISOString(),
    });
  };

  return (
    <div className="max-w-[1440px] mx-auto px-8 py-10">
      <div className="max-w-[780px] mx-auto">
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">
            MedPartner Portal Access
          </h2>
          <p className="text-sm text-[#475569] mt-1">
            Patients carry their complete digital e-Hospital File (X-Rays, Lab
            Tests, Scans, Prescriptions). Doctors review the entire medical
            history condensed into an AI-assisted clinical summary.
          </p>
        </div>

        {/* Main 2-Role Login Card */}
        <div className="bg-white border border-[#CBD5E1] rounded">
          {/* 2 Role Tabs */}
          <div
            role="tablist"
            aria-label="Portal Roles"
            className="grid grid-cols-2 border-b border-[#CBD5E1] bg-[#F8FAFC]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'patient'}
              onClick={() => setActiveTab('patient')}
              className={`flex items-center justify-center gap-2.5 py-4 px-4 text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'patient'
                  ? 'bg-white text-[#0B3D91] border-[#0B3D91]'
                  : 'text-[#475569] border-transparent hover:text-[#0F172A] hover:bg-[#F1F5F9]'
              }`}
            >
              <User className="w-4 h-4" />
              Patient — My e-Hospital File
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'doctor'}
              onClick={() => setActiveTab('doctor')}
              className={`flex items-center justify-center gap-2.5 py-4 px-4 text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'doctor'
                  ? 'bg-white text-[#0B3D91] border-[#0B3D91]'
                  : 'text-[#475569] border-transparent hover:text-[#0F172A] hover:bg-[#F1F5F9]'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
              Hospital / Doctor — AI Summary &amp; Report Upload
            </button>
          </div>

          <div className="p-8">
            {/* PATIENT TAB */}
            {activeTab === 'patient' && (
              <div className="space-y-6">
                {/* Segmented Switch: Create New e-Hospital File vs Sign In */}
                <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
                  <div className="inline-flex bg-[#F1F5F9] p-1 rounded border border-[#CBD5E1]">
                    <button
                      type="button"
                      onClick={() => {
                        setPatientSubMode('register');
                        setRegError('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                        patientSubMode === 'register'
                          ? 'bg-[#0B3D91] text-white'
                          : 'text-[#334155] hover:text-[#0F172A]'
                      }`}
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      Create My e-Hospital File (New Patient)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPatientSubMode('signin');
                        setLoginError('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                        patientSubMode === 'signin'
                          ? 'bg-[#0B3D91] text-white'
                          : 'text-[#334155] hover:text-[#0F172A]'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Sign In to Existing File ({patients.length})
                    </button>
                  </div>
                  <div className="text-xs text-[#64748B] font-mono tabular-nums">
                    Next File ID: {nextPatientId}
                  </div>
                </div>

                {/* SUB-MODE 1: CREATE NEW E-HOSPITAL FILE */}
                {patientSubMode === 'register' && (
                  <form
                    onSubmit={handleCreateFileWithAbha}
                    className="space-y-5"
                  >
                    <div className="grid grid-cols-12 gap-4">
                      <div className="col-span-5">
                        <label
                          htmlFor="new-p-name"
                          className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                        >
                          Patient Full Name *
                        </label>
                        <input
                          id="new-p-name"
                          type="text"
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Enter your full name"
                          className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label
                          htmlFor="new-p-age"
                          className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                        >
                          Age *
                        </label>
                        <input
                          id="new-p-age"
                          type="number"
                          min={0}
                          max={120}
                          value={regAge}
                          onChange={(e) => setRegAge(e.target.value)}
                          placeholder="Years"
                          className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded bg-white"
                        />
                      </div>
                      <div className="col-span-3">
                        <label
                          htmlFor="new-p-gender"
                          className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                        >
                          Gender *
                        </label>
                        <select
                          id="new-p-gender"
                          value={regGender}
                          onChange={(e) =>
                            setRegGender(e.target.value as Gender)
                          }
                          className="w-full px-3 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                      <div className="col-span-2">
                        <label
                          htmlFor="new-p-blood"
                          className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                        >
                          Blood Group
                        </label>
                        <select
                          id="new-p-blood"
                          value={regBloodGroup}
                          onChange={(e) => setRegBloodGroup(e.target.value)}
                          className="w-full px-2.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                        >
                          {BLOOD_GROUPS.map((bg) => (
                            <option key={bg || 'none'} value={bg}>
                              {bg || 'Optional'}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="new-p-phone"
                        className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                      >
                        10-Digit Indian Mobile Number *
                      </label>
                      <div className="flex">
                        <span className="inline-flex items-center px-3 text-sm font-mono text-[#475569] bg-[#F1F5F9] border border-r-0 border-[#94A3B8] rounded-l">
                          +91
                        </span>
                        <input
                          id="new-p-phone"
                          type="tel"
                          maxLength={10}
                          value={regPhone}
                          onChange={(e) =>
                            setRegPhone(stripDigits(e.target.value).slice(0, 10))
                          }
                          placeholder="Enter 10-digit mobile number"
                          className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded-r bg-white"
                        />
                      </div>
                    </div>

                    {/* Option 1: Verify & Link ABHA */}
                    <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="new-p-abha"
                          className="text-sm font-semibold text-[#1E293B]"
                        >
                          Option 1: Link 14-Digit ABHA Number (Mock OTP)
                        </label>
                        <span className="text-xs text-[#64748B]">Optional</span>
                      </div>
                      <div className="flex gap-3">
                        <input
                          id="new-p-abha"
                          type="text"
                          value={regAbha}
                          onChange={(e) => {
                            setRegAbha(e.target.value);
                            setRegOtpSent(false);
                          }}
                          placeholder="e.g., 12-3456-7890-1234"
                          className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded bg-white"
                        />
                        <button
                          type="button"
                          onClick={handleSendRegAbhaOtp}
                          className="px-4 py-2.5 text-sm font-semibold bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0B3D91] border border-[#CBD5E1] rounded whitespace-nowrap cursor-pointer"
                        >
                          Send Mock OTP
                        </button>
                      </div>

                      {regOtpSent && (
                        <div className="p-3.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded space-y-2.5">
                          <div className="text-xs text-[#166534]">
                            Mock OTP dispatched for ABHA{' '}
                            <span className="font-mono font-semibold">
                              {formatAbhaDigits(stripDigits(regAbha))}
                            </span>
                            . Enter <strong>123456</strong> or any 6 digits.
                          </div>
                          <div className="flex gap-3">
                            <input
                              type="text"
                              maxLength={6}
                              value={regOtpInput}
                              onChange={(e) =>
                                setRegOtpInput(
                                  stripDigits(e.target.value).slice(0, 6)
                                )
                              }
                              placeholder="123456"
                              className="w-40 px-3 py-2 text-sm font-mono tracking-widest border border-[#94A3B8] rounded bg-white"
                            />
                            <button
                              type="submit"
                              className="px-5 py-2 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded whitespace-nowrap cursor-pointer"
                            >
                              Verify ABHA &amp; Create e-Hospital File
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Option 2: No ABHA */}
                    <div className="pt-4 border-t border-[#E2E8F0]">
                      <div className="text-xs text-[#475569] mb-2.5">
                        Option 2: Don&apos;t have an ABHA Number right now? Start
                        your e-Hospital File immediately and link ABHA anytime
                        later.
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateFileWithoutAbha}
                        className="w-full py-2.5 px-4 text-sm font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded transition-colors cursor-pointer"
                      >
                        Create My e-Hospital File Without ABHA (Use Mobile &amp;
                        ID {nextPatientId})
                      </button>
                    </div>

                    {regError && (
                      <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B] flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{regError}</span>
                      </div>
                    )}
                  </form>
                )}

                {/* SUB-MODE 2: SIGN IN TO EXISTING E-HOSPITAL FILE */}
                {patientSubMode === 'signin' && (
                  <form
                    onSubmit={handlePatientSignInSubmit}
                    className="space-y-5"
                  >
                    {patients.length === 0 ? (
                      <div className="p-5 bg-[#FFF8EB] border border-[#F5C26B] rounded text-sm text-[#7C4A03] flex items-center justify-between gap-4">
                        <div>
                          <strong>No e-Hospital Files created yet.</strong>{' '}
                          Create your patient profile first to start storing
                          X-Rays, Lab Reports, and prescriptions.
                        </div>
                        <button
                          type="button"
                          onClick={() => setPatientSubMode('register')}
                          className="px-4 py-2 text-xs font-semibold bg-[#0B3D91] text-white rounded whitespace-nowrap cursor-pointer"
                        >
                          Create File Now
                        </button>
                      </div>
                    ) : (
                      <>
                        {signInMethod === 'ABHA' ? (
                          <div>
                            <label
                              htmlFor="signin-abha"
                              className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                            >
                              14-Digit ABHA Number
                            </label>
                            <div className="flex gap-3">
                              <input
                                id="signin-abha"
                                type="text"
                                value={abhaInput}
                                onChange={(e) => {
                                  setAbhaInput(e.target.value);
                                  setLoginOtpSent(false);
                                  setLoginError('');
                                }}
                                placeholder="e.g., 12-3456-7890-1234"
                                className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded bg-white"
                              />
                              <button
                                type="button"
                                onClick={handleSendSignInOtp}
                                className="px-4 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded whitespace-nowrap cursor-pointer"
                              >
                                Send Mock OTP
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label
                              htmlFor="signin-mobile"
                              className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                            >
                              Registered 10-Digit Mobile Number
                            </label>
                            <div className="flex gap-3">
                              <div className="flex flex-1">
                                <span className="inline-flex items-center px-3 text-sm font-mono text-[#475569] bg-[#F1F5F9] border border-r-0 border-[#94A3B8] rounded-l">
                                  +91
                                </span>
                                <input
                                  id="signin-mobile"
                                  type="tel"
                                  maxLength={10}
                                  value={mobileInput}
                                  onChange={(e) => {
                                    setMobileInput(
                                      stripDigits(e.target.value).slice(0, 10)
                                    );
                                    setLoginOtpSent(false);
                                    setLoginError('');
                                  }}
                                  placeholder="Enter 10-digit mobile number"
                                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#94A3B8] rounded-r bg-white"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={handleSendSignInOtp}
                                className="px-4 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded whitespace-nowrap cursor-pointer"
                              >
                                Send Mock OTP
                              </button>
                            </div>
                          </div>
                        )}

                        {loginOtpSent && (
                          <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded space-y-3">
                            <div className="flex items-start gap-2 text-xs text-[#166534]">
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{loginInfo}</span>
                            </div>
                            <div className="flex gap-3">
                              <input
                                type="text"
                                maxLength={6}
                                value={loginOtpInput}
                                onChange={(e) =>
                                  setLoginOtpInput(
                                    stripDigits(e.target.value).slice(0, 6)
                                  )
                                }
                                placeholder="123456"
                                className="w-44 px-3.5 py-2.5 text-sm font-mono tracking-widest border border-[#94A3B8] rounded bg-white"
                              />
                              <button
                                type="submit"
                                className="px-6 py-2.5 text-sm font-semibold bg-[#138808] hover:bg-[#0F6E06] text-white rounded whitespace-nowrap cursor-pointer"
                              >
                                Verify OTP &amp; Open My e-Hospital File
                              </button>
                            </div>
                          </div>
                        )}

                        {loginError && (
                          <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B] flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{loginError}</span>
                          </div>
                        )}

                        <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                          {signInMethod === 'ABHA' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSignInMethod('MOBILE');
                                setLoginOtpSent(false);
                                setLoginError('');
                              }}
                              className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                            >
                              <Phone className="w-4 h-4" />
                              Don&apos;t have an ABHA ID? Login with Mobile
                              Number
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSignInMethod('ABHA');
                                setLoginOtpSent(false);
                                setLoginError('');
                              }}
                              className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B3D91] hover:underline cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                              Have an ABHA ID? Login with 14-Digit ABHA Number
                            </button>
                          )}
                          <span className="text-xs text-[#64748B]">
                            Mock OTP: 123456
                          </span>
                        </div>
                      </>
                    )}
                  </form>
                )}
              </div>
            )}

            {/* HOSPITAL / DOCTOR TAB */}
            {activeTab === 'doctor' && (
              <form onSubmit={handleDoctorSubmit} className="space-y-5">
                <div className="pb-4 border-b border-[#E2E8F0]">
                  <h3 className="text-base font-bold text-[#0F172A]">
                    Hospital &amp; Doctor Sign-In
                  </h3>
                  <p className="text-xs text-[#475569] mt-1">
                    Enter your hospital and clinician details to review
                    consented AI patient history summaries and push verified
                    diagnostic reports directly onto a patient&apos;s e-Hospital
                    File ID.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-5">
                  <div>
                    <label
                      htmlFor="doc-hospital"
                      className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                    >
                      Hospital / Diagnostic Facility Name *
                    </label>
                    <input
                      id="doc-hospital"
                      type="text"
                      value={doctorHospital}
                      onChange={(e) => setDoctorHospital(e.target.value)}
                      placeholder="e.g., AIIMS New Delhi, District Civil Hospital"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="doc-name"
                      className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                    >
                      Diagnosing Doctor Full Name *
                    </label>
                    <input
                      id="doc-name"
                      type="text"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                      placeholder="Enter doctor full name"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-5">
                  <div>
                    <label
                      htmlFor="doc-dept"
                      className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                    >
                      Department / Specialty *
                    </label>
                    <input
                      id="doc-dept"
                      type="text"
                      value={doctorDept}
                      onChange={(e) => setDoctorDept(e.target.value)}
                      placeholder="e.g., Internal Medicine, Cardiology, Radiology"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#94A3B8] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="doc-hpr"
                      className="block text-sm font-semibold text-[#1E293B] mb-1.5"
                    >
                      HPR ID / Official Email *
                    </label>
                    <input
                      id="doc-hpr"
                      type="text"
                      value={doctorHpr}
                      onChange={(e) => setDoctorHpr(e.target.value)}
                      placeholder="e.g., HPR-IN-88412 or clinician@hospital.gov.in"
                      className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#94A3B8] rounded bg-white"
                    />
                  </div>
                </div>

                {doctorError && (
                  <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded text-sm text-[#991B1B] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{doctorError}</span>
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="submit"
                    className="px-6 py-2.5 text-sm font-semibold bg-[#0B3D91] hover:bg-[#082E6F] text-white rounded transition-colors cursor-pointer"
                  >
                    Sign In to Hospital / Doctor Portal
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Clean 3-Step Patient-to-Doctor Flow Overview */}
        <div className="mt-6 bg-white border border-[#D5DCE6] rounded px-6 py-4">
          <div className="text-xs font-bold text-[#334155] mb-2">
            How MedPartner Digital e-Hospital File Works
          </div>
          <div className="grid grid-cols-3 gap-6 text-xs text-[#475569]">
            <div>
              <span className="font-semibold text-[#0B3D91]">
                1. Patient Builds e-Hospital File
              </span>
              <p className="mt-0.5">
                Patient creates their digital health file and stores X-Rays, Lab
                Tests, CT/MRI scans, ECGs, Prescriptions, and Discharge
                Summaries in one place.
              </p>
            </div>
            <div>
              <span className="font-semibold text-[#0B3D91]">
                2. Consent-Driven Sharing
              </span>
              <p className="mt-0.5">
                During a visit, the Doctor requests access to the patient&apos;s
                e-Hospital File and the Patient approves time-bound access.
              </p>
            </div>
            <div>
              <span className="font-semibold text-[#0B3D91]">
                3. AI Summarizes Big Medical History
              </span>
              <p className="mt-0.5">
                AI condenses all stored reports into a clear 6-section clinical
                brief with clickable [REC-XX] links to every X-Ray and Lab Test.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
