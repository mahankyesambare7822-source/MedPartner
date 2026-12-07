import React, { useState } from 'react';
import { LogOut, RotateCcw, ShieldCheck } from 'lucide-react';
import { Patient, SessionState, UserRole } from '../types';

interface PortalHeaderProps {
  session: SessionState;
  activePatient: Patient | null;
  onSwitchRole: (role: UserRole) => void;
  onSignOutCurrent: () => void;
  onResetAllDemoData: () => void;
}

const ROLE_NAV_ITEMS: Array<{ id: UserRole; label: string }> = [
  { id: 'login', label: 'Portal Home / Login' },
  { id: 'patient', label: 'Patient (My e-Hospital File)' },
  { id: 'doctor', label: 'Hospital / Doctor Portal' },
];

export const PortalHeader: React.FC<PortalHeaderProps> = ({
  session,
  activePatient,
  onSwitchRole,
  onSignOutCurrent,
  onResetAllDemoData,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const getActiveUserSummary = (): string | null => {
    if (session.activeView === 'doctor' && session.doctor) {
      return `Dr. ${session.doctor.name} · ${session.doctor.hospitalName}`;
    }
    if (session.activeView === 'patient' && activePatient) {
      return `${activePatient.name} (${activePatient.id})`;
    }
    return null;
  };

  const activeUserSummary = getActiveUserSummary();

  return (
    <header className="w-full bg-white border-b border-[#D5DCE6]">
      {/* Subtle Indian Tricolour Accent Bar */}
      <div className="grid grid-cols-3 h-1.5 w-full" aria-hidden="true">
        <div className="bg-[#FF9933]" />
        <div className="bg-white" />
        <div className="bg-[#138808]" />
      </div>

      {/* Top Government Utility Strip */}
      <div className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto px-8 py-1.5 flex items-center justify-between text-xs text-[#334155]">
          <div className="font-medium">
            Ministry of Health &amp; Family Welfare (Demo) &nbsp;|&nbsp; ABDM
            Personal e-Hospital File &amp; AI Clinical Summary Prototype
          </div>

          <div className="flex items-center gap-4">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#C62828] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset All Demo Data
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#991B1B]">
                  Wipe all saved patients &amp; reports?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetAllDemoData();
                  }}
                  className="px-2.5 py-0.5 text-xs font-semibold bg-[#C62828] text-white rounded hover:bg-[#991B1B] cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Deep Government Navy Blue Main Navigation Bar */}
      <div className="bg-[#0B3D91] text-white">
        <div className="max-w-[1440px] mx-auto px-8 py-4 flex items-center justify-between gap-8">
          {/* Brand Zone */}
          <div className="flex items-center gap-3.5 shrink-0">
            <div className="w-10 h-10 bg-white/10 border border-white/25 rounded flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white leading-tight whitespace-nowrap">
                MedPartner
              </h1>
              <p className="text-xs text-[#DCE8FF] leading-snug whitespace-nowrap">
                ABHA-Based Personal e-Hospital File &amp; AI Clinical Summary
                Portal
              </p>
            </div>
          </div>

          {/* 2-Role Switcher Bar for Fast Live Demonstration */}
          <nav
            aria-label="Portal Role Switcher"
            className="flex items-center gap-1 bg-[#082E6F] p-1 rounded border border-white/15 shrink-0"
          >
            {ROLE_NAV_ITEMS.map((item) => {
              const isActive = session.activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSwitchRole(item.id)}
                  className={`px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-white text-[#0B3D91]'
                      : 'text-[#DCE8FF] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Active Session Indicator */}
          <div className="flex items-center gap-3 shrink-0 min-w-[210px] justify-end">
            {activeUserSummary ? (
              <>
                <div className="text-right">
                  <div className="text-[11px] text-[#BFD4FF] leading-tight">
                    Signed in
                  </div>
                  <div className="text-xs font-semibold text-white max-w-[200px] truncate">
                    {activeUserSummary}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSignOutCurrent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </>
            ) : (
              <span className="text-xs text-[#BFD4FF] whitespace-nowrap">
                Not signed in
              </span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
