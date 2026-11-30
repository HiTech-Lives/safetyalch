export type OshaModuleKey =
  | 'fed_ecfr'
  | 'fed_register'
  | 'calosha_title8'
  | 'dol_enforcement_v4'
  | 'osha_ita_300a';

export interface OshaConnectorMeta {
  key: OshaModuleKey;
  title: string;
  agency: string;
  mode: 'read' | 'write';
  requiresKey: boolean;
  keyEnvName?: string;
  endpointSummary: string;
  description: string;
}

export const FED_OSHA_PARTS = ['1904', '1910', '1915', '1917', '1918', '1926', '1928'] as const;

export const OSHA_MODULES: OshaConnectorMeta[] = [
  {
    key: 'fed_ecfr',
    title: 'FedOSHA 29 CFR Standards (eCFR API v1)',
    agency: 'U.S. DOL / eCFR',
    mode: 'read',
    requiresKey: false,
    endpointSummary: 'https://www.ecfr.gov/api/versioner/v1 & /api/search/v1',
    description:
      'Live version tracking & full-text search across Title 29 Parts 1904 (Recordkeeping), 1910 (General Industry), 1915/1917/1918 (Maritime), 1926 (Construction), and 1928 (Agriculture).',
  },
  {
    key: 'fed_register',
    title: 'FedOSHA Rulemaking & Notices (Federal Register)',
    agency: 'Federal Register / OSHA',
    mode: 'read',
    requiresKey: false,
    endpointSummary: 'https://www.federalregister.gov/api/v1/documents.json',
    description:
      'Live feed of FedOSHA proposed rules, final standards, emergency temporary standards, and compliance effective-date notices.',
  },
  {
    key: 'calosha_title8',
    title: 'Cal/OSHA Title 8 CCR & Data.ca.gov Connector',
    agency: 'CA DIR / DOSH',
    mode: 'read',
    requiresKey: false,
    endpointSummary: 'https://www.dir.ca.gov/title8/*.html & https://data.ca.gov/api/3',
    description:
      'Resolves and checksum-verifies California Code of Regulations Title 8 sections (e.g., §1541.1, §3203 IIPP, §3395 Heat, §5144, §5194) plus CA open datasets.',
  },
  {
    key: 'dol_enforcement_v4',
    title: 'FedOSHA & Cal/OSHA Enforcement History (DOL Open Data v4)',
    agency: 'DOL Enforcement API v4',
    mode: 'read',
    requiresKey: true,
    keyEnvName: 'DOL_API_KEY',
    endpointSummary: 'https://apiprod.dol.gov/v4/get/OSHA/{inspection,violation}/json',
    description:
      'Pulls establishment inspection histories, IMIS/OIS activity numbers, cited OSHA/Cal-OSHA standards, gravity, and current penalties for any Member account.',
  },
  {
    key: 'osha_ita_300a',
    title: 'OSHA ITA Form 300A Electronic Submission',
    agency: 'OSHA Injury Tracking App',
    mode: 'write',
    requiresKey: true,
    keyEnvName: 'OSHA_ITA_API_TOKEN',
    endpointSummary: 'preview.osha.gov & www.osha.gov (/oshaApi/v1/forms/form300A)',
    description:
      'Strict zero-PII math validation (TRIR/DART, case-vs-condition parity) and direct JSON write-submission to OSHA ITA Sandbox or Production endpoints.',
  },
];

export interface OshaConfig {
  modules: Record<OshaModuleKey, { enabled: boolean }>;
  enabledParts: string[];
  itaEnvironment: 'sandbox' | 'production';
}

export const DEFAULT_OSHA_CONFIG: OshaConfig = {
  modules: {
    fed_ecfr: { enabled: true },
    fed_register: { enabled: true },
    calosha_title8: { enabled: true },
    dol_enforcement_v4: { enabled: false },
    osha_ita_300a: { enabled: false },
  },
  enabledParts: [...FED_OSHA_PARTS],
  itaEnvironment: 'sandbox',
};

export function formatCalOshaTitle8Url(section: string): string {
  const cleaned = String(section || '')
    .trim()
    .replace(/^T8\s*CCR\s*/i, '')
    .replace(/^§\s*/, '')
    .replace(/\.html$/i, '')
    .replace(/\./g, '_')
    .replace(/[^0-9A-Za-z_-]/g, '');
  if (!cleaned) {
    throw new Error('Cal/OSHA Title 8 section identifier is required.');
  }
  return `https://www.dir.ca.gov/title8/${cleaned}.html`;
}

export interface Form300AInput {
  establishment_name: string;
  ita_establishment_id?: string | null;
  ein?: string | null;
  naics_code?: string | null;
  calendar_year: number;
  annual_average_employees: number;
  total_hours_worked: number;
  no_injuries_illnesses: boolean;
  deaths: number;
  days_away_cases: number;
  job_transfer_restriction_cases: number;
  other_recordable_cases: number;
  total_days_away: number;
  total_days_restricted: number;
  total_injuries: number;
  total_skin_disorders: number;
  total_respiratory_conditions: number;
  total_poisonings: number;
  total_hearing_loss: number;
  total_other_illnesses: number;
  certifier_name?: string | null;
  certifier_title?: string | null;
  certifier_phone?: string | null;
  [extraKey: string]: unknown;
}

const DISALLOWED_PII_KEYS = [
  'employee_name',
  'worker_name',
  'ssn',
  'social_security',
  'home_address',
  'date_of_birth',
  'dob',
];

export function validateForm300A(input: Form300AInput): {
  ok: boolean;
  errors: string[];
  totalCases: number;
  totalConditions: number;
  trir: number;
  dart: number;
} {
  const errors: string[] = [];

  for (const key of Object.keys(input || {})) {
    if (DISALLOWED_PII_KEYS.includes(key.toLowerCase()) && input[key]) {
      errors.push(`Zero-PII violation: field "${key}" is prohibited in Form 300A summary submissions.`);
    }
  }

  if (!String(input.establishment_name || '').trim()) {
    errors.push('Establishment name is required.');
  }

  const year = Number(input.calendar_year);
  if (!Number.isInteger(year) || year < 2016 || year > new Date().getFullYear() + 1) {
    errors.push('Calendar year must be a valid filing year.');
  }

  const avgEmp = Number(input.annual_average_employees);
  const hours = Number(input.total_hours_worked);
  if (!Number.isFinite(avgEmp) || avgEmp <= 0) {
    errors.push('Annual average number of employees must be greater than 0.');
  }
  if (!Number.isFinite(hours) || hours <= 0) {
    errors.push('Total hours worked by all employees must be greater than 0.');
  }

  const numericFields: [string, number][] = [
    ['deaths', Number(input.deaths || 0)],
    ['days_away_cases', Number(input.days_away_cases || 0)],
    ['job_transfer_restriction_cases', Number(input.job_transfer_restriction_cases || 0)],
    ['other_recordable_cases', Number(input.other_recordable_cases || 0)],
    ['total_days_away', Number(input.total_days_away || 0)],
    ['total_days_restricted', Number(input.total_days_restricted || 0)],
    ['total_injuries', Number(input.total_injuries || 0)],
    ['total_skin_disorders', Number(input.total_skin_disorders || 0)],
    ['total_respiratory_conditions', Number(input.total_respiratory_conditions || 0)],
    ['total_poisonings', Number(input.total_poisonings || 0)],
    ['total_hearing_loss', Number(input.total_hearing_loss || 0)],
    ['total_other_illnesses', Number(input.total_other_illnesses || 0)],
  ];

  for (const [label, val] of numericFields) {
    if (!Number.isInteger(val) || val < 0) {
      errors.push(`${label} must be a non-negative whole integer.`);
    }
  }

  const totalCases =
    Number(input.deaths || 0) +
    Number(input.days_away_cases || 0) +
    Number(input.job_transfer_restriction_cases || 0) +
    Number(input.other_recordable_cases || 0);

  const totalConditions =
    Number(input.total_injuries || 0) +
    Number(input.total_skin_disorders || 0) +
    Number(input.total_respiratory_conditions || 0) +
    Number(input.total_poisonings || 0) +
    Number(input.total_hearing_loss || 0) +
    Number(input.total_other_illnesses || 0);

  if (totalCases !== totalConditions) {
    errors.push(
      `Form 300A balance mismatch: Case outcome sum (G+H+I+J = ${totalCases}) must equal Injury & Illness type sum (M1..M6 = ${totalConditions}).`
    );
  }

  if (input.no_injuries_illnesses && totalCases > 0) {
    errors.push('Cannot check "No injuries or illnesses" when total recordable cases > 0.');
  }
  if (!input.no_injuries_illnesses && totalCases === 0) {
    errors.push('Zero recordable cases requires setting "No injuries or illnesses" flag to true.');
  }
  if (Number(input.days_away_cases || 0) > 0 && Number(input.total_days_away || 0) === 0) {
    errors.push('Days away from work cases > 0 should have at least 1 total day away recorded.');
  }
  if (Number(input.job_transfer_restriction_cases || 0) > 0 && Number(input.total_days_restricted || 0) === 0) {
    errors.push('Job transfer / restriction cases > 0 should have at least 1 restricted day recorded.');
  }

  const trir = hours > 0 ? Math.round(((totalCases * 200000) / hours) * 100) / 100 : 0;
  const dartCases = Number(input.days_away_cases || 0) + Number(input.job_transfer_restriction_cases || 0);
  const dart = hours > 0 ? Math.round(((dartCases * 200000) / hours) * 100) / 100 : 0;

  return {
    ok: errors.length === 0,
    errors,
    totalCases,
    totalConditions,
    trir,
    dart,
  };
}
