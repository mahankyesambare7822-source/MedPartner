import {
  ClinicalSummaryReview,
  ClinicalSummarySection,
  MedicalRecord,
  Patient,
  SummaryBullet,
} from '../types';
import { formatAbhaDigits, stripDigits } from './storageAndHash';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replaces direct patient identifiers (name, ABHA, phone, internal ID)
 * with privacy tokens before local AI summary extraction.
 */
export function deidentifyText(text: string, patient: Patient): string {
  let masked = text;

  if (patient.name.trim().length >= 2) {
    const fullNameRegex = new RegExp(escapeRegex(patient.name.trim()), 'gi');
    masked = masked.replace(fullNameRegex, '[PATIENT]');

    const parts = patient.name
      .trim()
      .split(/\s+/)
      .filter((p) => p.length >= 3);
    for (const part of parts) {
      const partRegex = new RegExp(`\\b${escapeRegex(part)}\\b`, 'gi');
      masked = masked.replace(partRegex, '[PATIENT]');
    }
  }

  if (patient.abhaNumber) {
    const rawAbha = stripDigits(patient.abhaNumber);
    const formattedAbha = formatAbhaDigits(rawAbha);
    if (formattedAbha) {
      masked = masked.replace(
        new RegExp(escapeRegex(formattedAbha), 'gi'),
        '[ABHA_ID]'
      );
    }
    if (rawAbha.length === 14) {
      masked = masked.replace(
        new RegExp(escapeRegex(rawAbha), 'gi'),
        '[ABHA_ID]'
      );
    }
  }

  if (patient.phone) {
    const digits = stripDigits(patient.phone);
    if (digits.length >= 10) {
      masked = masked.replace(new RegExp(escapeRegex(digits), 'gi'), '[PHONE]');
    }
  }

  if (patient.id) {
    masked = masked.replace(
      new RegExp(escapeRegex(patient.id), 'gi'),
      '[INTERNAL_ID]'
    );
  }

  masked = masked.replace(/\b\d{2}-\d{4}-\d{4}-\d{4}\b/g, '[ABHA_ID]');
  masked = masked.replace(/\b(?:\+91[-\s]?)?[6-9]\d{9}\b/g, '[PHONE]');

  return masked;
}

export function buildDeidentifiedPayload(
  patient: Patient,
  records: MedicalRecord[]
): string {
  const header = [
    `PATIENT: [PATIENT]`,
    `ABHA_NUMBER: ${patient.abhaNumber ? '[ABHA_ID]' : 'NOT_LINKED'}`,
    `PHONE: [PHONE]`,
    `DEMOGRAPHICS: Age ${patient.age} / ${patient.gender}${patient.bloodGroup ? ` / Blood Group ${patient.bloodGroup}` : ''}`,
    `E_HOSPITAL_FILE_REPORTS: ${records.length}`,
    `------------------------------------------------------------`,
  ].join('\n');

  const body = records
    .map((rec) => {
      const cleanTitle = deidentifyText(rec.reportTitle, patient);
      const cleanNotes = deidentifyText(rec.clinicalNotes, patient);
      const attachmentNote = rec.attachment
        ? ` | Attached File: ${rec.attachment.fileName}`
        : '';
      const doctorNote = rec.diagnosingDoctor
        ? ` | Diagnosing Doctor: Dr. ${rec.diagnosingDoctor}${rec.doctorDepartment ? ` (${rec.doctorDepartment})` : ''}`
        : '';
      const sourceOrigin =
        rec.uploadedBy === 'HOSPITAL_VERIFIED'
          ? 'Hospital Verified'
          : 'Patient Uploaded';
      return `[${rec.recordCode}] Date: ${rec.recordDate} | Type: ${rec.recordType} | Test/Title: ${cleanTitle} | Hospital: ${rec.facilityName}${doctorNote} | Source: ${sourceOrigin}${attachmentNote}\n${cleanNotes}`;
    })
    .join('\n\n');

  return `${header}\n${body}`;
}

interface RuleSet {
  section: ClinicalSummarySection['key'];
  patterns: RegExp[];
}

const EXTRACTION_RULES: RuleSet[] = [
  {
    section: 'allergyHistory',
    patterns: [
      /\ballerg(?:y|ic|ies)\b/i,
      /\bnkda\b/i,
      /\bno known (?:drug )?allerg/i,
      /\banaphylaxis\b/i,
      /\bhypersensitivity\b/i,
      /\bpenicillin\b/i,
      /\bsulfa\b/i,
      /\badverse reaction\b/i,
      /\bintolerance\b/i,
      /\brash on\b/i,
    ],
  },
  {
    section: 'currentMedications',
    patterns: [
      /\b(?:tab\.?|tablet|cap\.?|capsule|syr\.?|syrup|inj\.?|injection|rx|prescribed|medication|medications|meds|started on|continue|dosage|inhaler)\b/i,
      /\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|units)\b/i,
      /\b(?:od|bd|tds|qid|hs|sos|once daily|twice daily|thrice daily|daily|at night)\b/i,
      /\b(?:metformin|amlodipine|atorvastatin|aspirin|ecosprin|clopidogrel|telmisartan|losartan|insulin|pantoprazole|omeprazole|paracetamol|azithromycin|amoxicillin|levothyroxine|ramipril|bisoprolol|furosemide|salbutamol|budesonide|cetirizine|warfarin|apixaban|glimepiride)\b/i,
    ],
  },
  {
    section: 'previousInterventions',
    patterns: [
      /\b(?:surgery|surgical|procedure|intervention|operation|operated|underwent|stent|angioplasty|cabg|pci|appendectomy|cholecystectomy|biopsy|endoscopy|colonoscopy|dialysis|intubation|catheter|transfusion|pacemaker|c-section|cesarean|laparoscop|resection|bypass|graft|admission|hospitalized|admitted|discharged|chemotherapy|radiotherapy)\b/i,
    ],
  },
  {
    section: 'clinicallySignificantResults',
    patterns: [
      /\b(?:x-?ray|radiograph|ct\b|mri\b|ultrasound|usg|sonography|scan|imaging|opacity|infiltrate|consolidation|effusion|fracture|cardiomegaly|nodule|lesion|calculus|stone|fatty liver|disc bulge|herniation)\b/i,
      /\b(?:hba1c|bp|blood pressure|hb|hemoglobin|haemoglobin|cbc|wbc|rbc|platelet|creatinine|egfr|urea|bilirubin|sgot|sgpt|ast|alt|lft|kft|rft|tsh|t3|t4|ldl|hdl|triglyceride|cholesterol|lipid|troponin|d-dimer|crp|esr|spo2|oxygen|pulse|heart rate|hr|ecg|ekg|echo|lvef|st[\s-]?elevation|st[\s-]?depression|t-wave|afib|atrial fibrillation|sinus|fasting|ppbs|rbs|glucose|fbs|sodium|potassium|vitamin d|b12|calcium|uric acid|inr|pt\b|urine|culture|positive|negative|elevated|high|low|normal|abnormal|biopsy|histopathology|impression|finding|result)\b/i,
      /\b\d{2,3}\s*\/\s*\d{2,3}\s*(?:mmhg)?\b/i,
    ],
  },
  {
    section: 'problemList',
    patterns: [
      /\b(?:diagnos(?:is|ed|es)|problem|condition|history of|k\/c\/o|known case of|c\/o|complaints? of|presents? with|presenting with|hypertension|htn|diabetes|t2dm|dm2|t1dm|asthma|copd|cad|coronary artery|mi\b|myocardial infarction|heart failure|ckd|kidney disease|stroke|cva|hypothyroid|hyperthyroid|anemia|anaemia|arthritis|migraine|epilepsy|seizure|pneumonia|tuberculosis|tb\b|dengue|malaria|typhoid|hepatitis|cirrhosis|gerd|ulcer|angina|chest pain|dyspnea|shortness of breath|fever|infection|fracture|neuropathy|retinopathy|bronchitis|sinusitis|gallstone|cholelithiasis)\b/i,
    ],
  },
];

const UNCERTAINTY_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex:
      /\b(?:possible|possibly|suspected|suspect|probable|likely|rule out|r\/o|query|unconfirmed|unclear|maybe|equivocal|borderline|pending|correlate clinically)\b/i,
    reason:
      'Provisional or uncertain clinical phrasing detected — verify against original report.',
  },
  {
    regex: /\?/,
    reason: 'Question mark / unconfirmed note — verify against source report.',
  },
  {
    regex:
      /\b(?:self-reported|patient reports|approx|approximately|unknown dose|dose unknown|not documented|unverified|verbal)\b/i,
    reason:
      'Self-reported or incomplete detail — confirm directly with original source.',
  },
];

function checkForFlag(statement: string): { flagged: boolean; reason?: string } {
  for (const check of UNCERTAINTY_PATTERNS) {
    if (check.regex.test(statement)) {
      return { flagged: true, reason: check.reason };
    }
  }
  return { flagged: false };
}

function splitClinicalSegments(notes: string): string[] {
  return notes
    .split(/\r?\n|(?<=[.;])\s+/)
    .map((s) => s.replace(/^[-•*]\s*/, '').trim())
    .filter((s) => s.length >= 4);
}

export function evaluateBulletGrounding(
  text: string,
  records: MedicalRecord[],
  patient: Patient
): { flagged: boolean; flagReason?: string } {
  const uncertainty = checkForFlag(text);
  if (uncertainty.flagged) {
    return { flagged: true, flagReason: uncertainty.reason };
  }

  const combinedCorpus = records
    .map((r) =>
      `${r.reportTitle} ${r.facilityName} ${r.recordType} ${r.recordDate} ${deidentifyText(r.clinicalNotes, patient)}`.toLowerCase()
    )
    .join(' ');

  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9./\s-]/g, ' ')
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 4 &&
        ![
          'with',
          'from',
          'that',
          'this',
          'have',
          'been',
          'were',
          'record',
          'dated',
          'visited',
          'patient',
          'reported',
          'noted',
          'clinical',
          'report',
          'test',
        ].includes(t)
    );

  if (tokens.length === 0) return { flagged: false };

  const matchedCount = tokens.filter((token) =>
    combinedCorpus.includes(token)
  ).length;
  const matchRatio = matchedCount / tokens.length;

  if (matchRatio < 0.45) {
    return {
      flagged: true,
      flagReason:
        'Statement contains terms not verified verbatim in the patient e-Hospital File.',
    };
  }

  return { flagged: false };
}

const DIAGNOSTIC_RECORD_TYPES = new Set([
  'X-Ray',
  'Lab Test / Blood Report',
  'CT / MRI Scan',
  'Ultrasound (USG)',
  'ECG / Echo',
  'Pathology / Biopsy',
  'Other Medical Test',
]);

/**
 * Deterministically condenses a patient's full e-Hospital File (X-Rays, Lab Tests,
 * Scans, Prescriptions, Discharge Summaries, etc.) into an executive clinical brief
 * and 6 structured sections completely offline in the browser.
 */
export function generateOfflineClinicalSummary(
  consentId: string,
  patient: Patient,
  consentedRecords: MedicalRecord[]
): ClinicalSummaryReview {
  const sortedAsc = [...consentedRecords].sort((a, b) =>
    a.recordDate.localeCompare(b.recordDate)
  );
  const sortedDesc = [...sortedAsc].reverse();

  const sectionBuckets: Record<ClinicalSummarySection['key'], SummaryBullet[]> = {
    problemList: [],
    currentMedications: [],
    allergyHistory: [],
    previousInterventions: [],
    clinicallySignificantResults: [],
    mostRecentAttendance: [],
  };

  let bulletSeq = 1;

  for (const record of sortedAsc) {
    const cleanTitle = deidentifyText(record.reportTitle, patient);
    const cleanNotes = deidentifyText(record.clinicalNotes, patient);
    const segments = splitClinicalSegments(cleanNotes);

    // If a report has an uploaded image/file but short notes, still index it under results
    if (segments.length === 0 && record.attachment) {
      sectionBuckets.clinicallySignificantResults.push({
        id: `b-${bulletSeq++}`,
        text: `${record.recordType} (${cleanTitle}) dated ${record.recordDate} at ${record.facilityName} — attached report file available for direct visual review.`,
        sourceCode: record.recordCode,
        sourceRecordId: record.id,
        flagged: false,
      });
      continue;
    }

    for (const seg of segments) {
      let matchedAny = false;

      for (const rule of EXTRACTION_RULES) {
        if (rule.patterns.some((p) => p.test(seg))) {
          const displayText =
            rule.section === 'clinicallySignificantResults' &&
            DIAGNOSTIC_RECORD_TYPES.has(record.recordType)
              ? `[${record.recordType} · ${cleanTitle}, ${record.recordDate}] ${seg}`
              : seg;

          const alreadyExists = sectionBuckets[rule.section].some(
            (b) =>
              b.text.toLowerCase() === displayText.toLowerCase() &&
              b.sourceRecordId === record.id
          );
          if (!alreadyExists) {
            const flagCheck = checkForFlag(seg);
            sectionBuckets[rule.section].push({
              id: `b-${bulletSeq++}`,
              text: displayText,
              sourceCode: record.recordCode,
              sourceRecordId: record.id,
              flagged: flagCheck.flagged,
              flagReason: flagCheck.reason,
            });
          }
          matchedAny = true;
        }
      }

      // Fallback routing by Report Type so no clinical test or imaging finding is lost
      if (!matchedAny) {
        const flagCheck = checkForFlag(seg);
        if (record.recordType === 'Prescription') {
          sectionBuckets.currentMedications.push({
            id: `b-${bulletSeq++}`,
            text: seg,
            sourceCode: record.recordCode,
            sourceRecordId: record.id,
            flagged: flagCheck.flagged,
            flagReason: flagCheck.reason,
          });
        } else if (DIAGNOSTIC_RECORD_TYPES.has(record.recordType)) {
          sectionBuckets.clinicallySignificantResults.push({
            id: `b-${bulletSeq++}`,
            text: `[${record.recordType} · ${cleanTitle}, ${record.recordDate}] ${seg}`,
            sourceCode: record.recordCode,
            sourceRecordId: record.id,
            flagged: flagCheck.flagged,
            flagReason: flagCheck.reason,
          });
        } else if (record.recordType === 'Discharge Summary') {
          sectionBuckets.problemList.push({
            id: `b-${bulletSeq++}`,
            text: seg,
            sourceCode: record.recordCode,
            sourceRecordId: record.id,
            flagged: flagCheck.flagged,
            flagReason: flagCheck.reason,
          });
        }
      }
    }
  }

  // Section 6: Most Recent Attendance
  if (sortedDesc.length > 0) {
    const latest = sortedDesc[0];
    const cleanTitle = deidentifyText(latest.reportTitle, patient);
    const cleanSnippet = deidentifyText(latest.clinicalNotes, patient)
      .replace(/\s+/g, ' ')
      .trim();
    const shortSnippet =
      cleanSnippet.length > 150
        ? `${cleanSnippet.slice(0, 150)}…`
        : cleanSnippet || 'Attached report uploaded for review.';

    const flagCheck = checkForFlag(shortSnippet);
    const doctorCredit = latest.diagnosingDoctor
      ? ` by Dr. ${latest.diagnosingDoctor}${latest.doctorDepartment ? ` (${latest.doctorDepartment})` : ''}`
      : '';
    sectionBuckets.mostRecentAttendance.push({
      id: `b-${bulletSeq++}`,
      text: `${latest.recordDate} at ${latest.facilityName}${doctorCredit} — ${latest.recordType} (${cleanTitle}): ${shortSnippet}`,
      sourceCode: latest.recordCode,
      sourceRecordId: latest.id,
      flagged: flagCheck.flagged,
      flagReason: flagCheck.reason,
    });
  }

  const sections: ClinicalSummarySection[] = [
    {
      key: 'problemList',
      title: '1. Problem List & Diagnoses',
      bullets: sectionBuckets.problemList,
    },
    {
      key: 'currentMedications',
      title: '2. Current Medications',
      bullets: sectionBuckets.currentMedications,
    },
    {
      key: 'allergyHistory',
      title: '3. Allergy History',
      bullets: sectionBuckets.allergyHistory,
    },
    {
      key: 'previousInterventions',
      title: '4. Previous Interventions & Surgeries',
      bullets: sectionBuckets.previousInterventions,
    },
    {
      key: 'clinicallySignificantResults',
      title: '5. Clinically Significant Test & Imaging Results (X-Ray, Lab, Scans, ECG)',
      bullets: sectionBuckets.clinicallySignificantResults,
    },
    {
      key: 'mostRecentAttendance',
      title: '6. Most Recent Attendance',
      bullets: sectionBuckets.mostRecentAttendance,
    },
  ];

  // Build concise doctor-facing Executive Overview condensing the entire file
  const dateSpanLabel =
    sortedAsc.length === 0
      ? 'No records'
      : sortedAsc.length === 1
      ? sortedAsc[0].recordDate
      : `${sortedAsc[0].recordDate} to ${sortedAsc[sortedAsc.length - 1].recordDate}`;

  const typeCounts: Record<string, number> = {};
  for (const r of sortedAsc) {
    typeCounts[r.recordType] = (typeCounts[r.recordType] || 0) + 1;
  }
  const typeBreakdown = Object.entries(typeCounts)
    .map(([type, count]) => `${count} ${type}`)
    .join(', ');

  const executiveParts: string[] = [];
  if (sortedAsc.length > 0) {
    executiveParts.push(
      `Condensed ${sortedAsc.length} e-Hospital File ${sortedAsc.length === 1 ? 'report' : 'reports'} (${typeBreakdown}) spanning ${dateSpanLabel}.`
    );
    if (sectionBuckets.problemList.length > 0) {
      executiveParts.push(
        `${sectionBuckets.problemList.length} documented clinical ${sectionBuckets.problemList.length === 1 ? 'condition' : 'conditions'}`
      );
    }
    if (sectionBuckets.currentMedications.length > 0) {
      executiveParts.push(
        `${sectionBuckets.currentMedications.length} medication ${sectionBuckets.currentMedications.length === 1 ? 'entry' : 'entries'}`
      );
    }
    if (sectionBuckets.allergyHistory.length > 0) {
      executiveParts.push(
        `ALLERGY ALERT: ${sectionBuckets.allergyHistory.length} allergy ${sectionBuckets.allergyHistory.length === 1 ? 'note' : 'notes'} flagged in history`
      );
    }
    if (sectionBuckets.clinicallySignificantResults.length > 0) {
      executiveParts.push(
        `${sectionBuckets.clinicallySignificantResults.length} diagnostic/imaging ${sectionBuckets.clinicallySignificantResults.length === 1 ? 'finding' : 'findings'} extracted`
      );
    }
  } else {
    executiveParts.push(
      'No medical reports match the approved consent scope yet.'
    );
  }

  return {
    consentId,
    patientId: patient.id,
    generatedAt: new Date().toISOString(),
    executiveOverview: executiveParts.join(' · '),
    sourceRecordCount: sortedAsc.length,
    dateSpanLabel,
    deidentifiedInput: buildDeidentifiedPayload(patient, sortedAsc),
    sections,
    reviewStatus: 'DRAFT',
    editedByDoctor: false,
  };
}
