export type ReportSubjectKey =
  | 'inspections'
  | 'recommendations'
  | 'members_aging'
  | 'crm_production'
  | 'work_queue_qc'
  | 'engagements_utilization'
  | 'timesheets_expenses'
  | 'osha_compliance_audit';

export interface ReportColumnDef {
  key: string;
  label: string;
  type: 'string' | 'number' | 'hours' | 'currency_dollars' | 'date';
  groupable?: boolean;
  aggregatable?: boolean;
  requiresFeesPerm?: boolean;
  requiresAdminPerm?: boolean;
}

export interface ReportFilterSpec {
  dateFrom?: string;
  dateTo?: string;
  memberIds?: string[];
  groupIds?: string[];
  jurisdictions?: string[];
  consultantIds?: string[];
  statuses?: string[];
  priorities?: string[];
  watchTiers?: string[];
  search?: string;
  subMode?: string;
}

export interface ReportQuerySpec {
  subject: ReportSubjectKey;
  columns: string[];
  filters: ReportFilterSpec;
  groupByPrimary?: string;
  groupBySecondary?: string;
  metricField?: string;
  metricAgg?: 'count' | 'sum' | 'avg';
  chartMode?: 'none' | 'bar' | 'stacked';
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  isCustomBuilder?: boolean;
}

export interface ReportSubjectMeta {
  key: ReportSubjectKey;
  label: string;
  description: string;
  columns: ReportColumnDef[];
  defaultColumns: string[];
  defaultGroupBy: string;
  defaultMetricField: string;
  defaultMetricAgg: 'count' | 'sum' | 'avg';
  supportedFilters: (keyof ReportFilterSpec)[];
}

export const REPORT_SUBJECTS: Record<ReportSubjectKey, ReportSubjectMeta> = {
  inspections: {
    key: 'inspections',
    label: 'Inspections & Field Surveys',
    description: 'Submitted and in-progress site audits, unsafe answers, and recommendation generation counts.',
    columns: [
      { key: 'id', label: 'Inspection ID', type: 'string' },
      { key: 'started_at', label: 'Started Date', type: 'date', groupable: true },
      { key: 'submitted_at', label: 'Submitted Date', type: 'date' },
      { key: 'status', label: 'Status', type: 'string', groupable: true },
      { key: 'member_name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'group_code', label: 'Portfolio Group', type: 'string', groupable: true },
      { key: 'site_name', label: 'Site', type: 'string' },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'string', groupable: true },
      { key: 'form_code', label: 'Form Code', type: 'string', groupable: true },
      { key: 'form_name', label: 'Form Title', type: 'string' },
      { key: 'scale', label: 'Scoring Engine', type: 'string', groupable: true },
      { key: 'consultant', label: 'Consultant', type: 'string', groupable: true },
      { key: 'unsafe_count', label: 'Unsafe / Gap Items', type: 'number', aggregatable: true },
      { key: 'rec_count', label: 'Recommendations', type: 'number', aggregatable: true },
    ],
    defaultColumns: ['id', 'started_at', 'member_name', 'site_name', 'jurisdiction', 'form_code', 'consultant', 'status', 'unsafe_count', 'rec_count'],
    defaultGroupBy: 'consultant',
    defaultMetricField: 'rec_count',
    defaultMetricAgg: 'sum',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'groupIds', 'jurisdictions', 'consultantIds', 'statuses', 'search'],
  },
  recommendations: {
    key: 'recommendations',
    label: 'Recommendations & Repeat Hazards',
    description: 'Abatement tracking, overdue High/Critical findings, repeat hazards, and regulatory citations.',
    columns: [
      { key: 'rec_number', label: 'Rec #', type: 'string' },
      { key: 'title', label: 'Recommendation / Hazard', type: 'string' },
      { key: 'member_name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'group_code', label: 'Portfolio Group', type: 'string', groupable: true },
      { key: 'site_name', label: 'Site', type: 'string' },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'string', groupable: true },
      { key: 'priority', label: 'Priority', type: 'string', groupable: true },
      { key: 'status', label: 'Status', type: 'string', groupable: true },
      { key: 'due_on', label: 'Due Date', type: 'date' },
      { key: 'days_overdue', label: 'Days Overdue', type: 'number', aggregatable: true },
      { key: 'is_repeat', label: 'Repeat Hazard', type: 'number', aggregatable: true },
      { key: 'is_loss_trend', label: 'Loss Trend', type: 'number', aggregatable: true },
      { key: 'reg_code', label: 'Regulation Code', type: 'string', groupable: true },
      { key: 'consultant', label: 'Lead Consultant', type: 'string', groupable: true },
      { key: 'form_code', label: 'Form Code', type: 'string', groupable: true },
    ],
    defaultColumns: ['rec_number', 'title', 'member_name', 'jurisdiction', 'priority', 'status', 'due_on', 'days_overdue', 'reg_code', 'consultant'],
    defaultGroupBy: 'priority',
    defaultMetricField: 'days_overdue',
    defaultMetricAgg: 'count',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'groupIds', 'jurisdictions', 'consultantIds', 'statuses', 'priorities', 'search'],
  },
  members_aging: {
    key: 'members_aging',
    label: 'Accounts, Watchlist & Touchpoint Aging',
    description: '30 / 60 / 90 / 120+ day touchpoint aging across CRM logs & inspections, watchlist tiers, and assignment coverage.',
    columns: [
      { key: 'name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'group_code', label: 'Portfolio Group', type: 'string', groupable: true },
      { key: 'industry', label: 'Industry', type: 'string', groupable: true },
      { key: 'city', label: 'City', type: 'string' },
      { key: 'employee_count', label: 'Employees', type: 'number', aggregatable: true },
      { key: 'watch_tier', label: 'Watchlist Tier', type: 'string', groupable: true },
      { key: 'broker_firm', label: 'Broker / Agency', type: 'string', groupable: true },
      { key: 'assigned_team', label: 'Assigned Consultants', type: 'string', groupable: true },
      { key: 'is_unassigned', label: 'Unassigned Status', type: 'string', groupable: true },
      { key: 'site_count', label: 'Sites', type: 'number', aggregatable: true },
      { key: 'open_recs', label: 'Open Recs', type: 'number', aggregatable: true },
      { key: 'last_touchpoint_at', label: 'Last Touchpoint', type: 'date' },
      { key: 'days_since_touchpoint', label: 'Days Since Touch', type: 'number', aggregatable: true },
      { key: 'aging_bucket', label: 'Touchpoint Aging Bucket', type: 'string', groupable: true },
    ],
    defaultColumns: ['name', 'group_code', 'watch_tier', 'assigned_team', 'open_recs', 'last_touchpoint_at', 'days_since_touchpoint', 'aging_bucket'],
    defaultGroupBy: 'aging_bucket',
    defaultMetricField: 'open_recs',
    defaultMetricAgg: 'count',
    supportedFilters: ['memberIds', 'groupIds', 'watchTiers', 'consultantIds', 'search'],
  },
  crm_production: {
    key: 'crm_production',
    label: 'CRM Notes, Follow-Ups & Briefings',
    description: 'Historical & pre-visit briefing activity logs, follow-up due tracking, and department touchpoints.',
    columns: [
      { key: 'activity_date', label: 'Activity Date', type: 'date', groupable: true },
      { key: 'member_name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'group_code', label: 'Portfolio Group', type: 'string', groupable: true },
      { key: 'site_name', label: 'Site', type: 'string' },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'string', groupable: true },
      { key: 'category', label: 'Category', type: 'string', groupable: true },
      { key: 'department', label: 'Department', type: 'string', groupable: true },
      { key: 'visibility', label: 'Visibility Scope', type: 'string', groupable: true },
      { key: 'subject', label: 'Subject', type: 'string' },
      { key: 'author_name', label: 'Author', type: 'string', groupable: true },
      { key: 'pin_for_next_visit', label: 'Pinned Next Visit', type: 'number', aggregatable: true },
      { key: 'follow_up_due_on', label: 'Follow-Up Due', type: 'date' },
      { key: 'follow_up_status', label: 'Follow-Up Status', type: 'string', groupable: true },
      { key: 'attachment_count', label: 'Attachments', type: 'number', aggregatable: true },
    ],
    defaultColumns: ['activity_date', 'member_name', 'site_name', 'category', 'subject', 'author_name', 'follow_up_status', 'attachment_count'],
    defaultGroupBy: 'category',
    defaultMetricField: 'attachment_count',
    defaultMetricAgg: 'count',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'groupIds', 'jurisdictions', 'consultantIds', 'statuses', 'search'],
  },
  work_queue_qc: {
    key: 'work_queue_qc',
    label: 'Work Queue, SLA & QC Pipeline',
    description: 'Survey turnaround status, assigned field specialists, budgeted vs. logged hours, and gated job fees.',
    columns: [
      { key: 'title', label: 'Job / Survey Title', type: 'string' },
      { key: 'carrier_ref', label: 'Carrier Ref', type: 'string' },
      { key: 'service_type', label: 'Service Type', type: 'string', groupable: true },
      { key: 'status', label: 'Workflow Stage', type: 'string', groupable: true },
      { key: 'member_name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'site_name', label: 'Site', type: 'string' },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'string', groupable: true },
      { key: 'assigned_to_name', label: 'Assigned Specialist', type: 'string', groupable: true },
      { key: 'received_date', label: 'Received Date', type: 'date' },
      { key: 'due_date', label: 'Due Date', type: 'date' },
      { key: 'budgeted_hours', label: 'Budgeted Hours', type: 'hours', aggregatable: true },
      { key: 'logged_hours', label: 'Logged Hours', type: 'hours', aggregatable: true },
      { key: 'fee', label: 'Authorized Fee ($)', type: 'currency_dollars', aggregatable: true, requiresFeesPerm: true },
      { key: 'billed_label', label: 'Billing Status', type: 'string', groupable: true, requiresFeesPerm: true },
    ],
    defaultColumns: ['title', 'service_type', 'status', 'member_name', 'assigned_to_name', 'due_date', 'budgeted_hours', 'logged_hours'],
    defaultGroupBy: 'status',
    defaultMetricField: 'budgeted_hours',
    defaultMetricAgg: 'sum',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'jurisdictions', 'consultantIds', 'statuses', 'search'],
  },
  engagements_utilization: {
    key: 'engagements_utilization',
    label: 'Engagements & Hours/Fee Utilization',
    description: 'Annual retainers, drawdown contracts, budgeted vs. logged hours, and permission-gated contract financials.',
    columns: [
      { key: 'title', label: 'Engagement / Program', type: 'string' },
      { key: 'billing_model', label: 'Billing Model', type: 'string', groupable: true },
      { key: 'status', label: 'Pace Status', type: 'string', groupable: true },
      { key: 'member_name', label: 'Member Account', type: 'string', groupable: true },
      { key: 'source_name', label: 'Carrier / Source', type: 'string', groupable: true },
      { key: 'referral_name', label: 'Broker / Referral', type: 'string', groupable: true },
      { key: 'start_date', label: 'Start Date', type: 'date' },
      { key: 'end_date', label: 'End Date', type: 'date' },
      { key: 'annual_hours_budget', label: 'Budgeted Hours', type: 'hours', aggregatable: true },
      { key: 'planned_hours', label: 'Planned Job Hours', type: 'hours', aggregatable: true },
      { key: 'logged_hours', label: 'Logged Hours', type: 'hours', aggregatable: true },
      { key: 'hours_utilization_pct', label: 'Hours Utilization %', type: 'number', aggregatable: true },
      { key: 'annual_budget', label: 'Annual Budget ($)', type: 'currency_dollars', aggregatable: true, requiresFeesPerm: true },
      { key: 'spent_to_date', label: 'Spent To Date ($)', type: 'currency_dollars', aggregatable: true, requiresFeesPerm: true },
      { key: 'billed_amount', label: 'Billed To Date ($)', type: 'currency_dollars', aggregatable: true, requiresFeesPerm: true },
    ],
    defaultColumns: ['title', 'billing_model', 'status', 'member_name', 'source_name', 'annual_hours_budget', 'logged_hours', 'hours_utilization_pct'],
    defaultGroupBy: 'billing_model',
    defaultMetricField: 'logged_hours',
    defaultMetricAgg: 'sum',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'statuses', 'search'],
  },
  timesheets_expenses: {
    key: 'timesheets_expenses',
    label: 'Timesheets & Expense Ledger',
    description: 'Weekly consultant regular/overtime hours and field expense submissions.',
    columns: [
      { key: 'record_type', label: 'Entry Type', type: 'string', groupable: true },
      { key: 'date_period', label: 'Week / Expense Date', type: 'date', groupable: true },
      { key: 'user_name', label: 'Team Member', type: 'string', groupable: true },
      { key: 'member_name', label: 'Linked Member', type: 'string', groupable: true },
      { key: 'category_or_status', label: 'Category / Detail', type: 'string', groupable: true },
      { key: 'status', label: 'Approval Status', type: 'string', groupable: true },
      { key: 'regular_hours', label: 'Total Hours', type: 'hours', aggregatable: true },
      { key: 'overtime_hours', label: 'Overtime Hours', type: 'hours', aggregatable: true },
      { key: 'miles', label: 'Mileage', type: 'number', aggregatable: true },
      { key: 'expense_amount', label: 'Expense Amount ($)', type: 'currency_dollars', aggregatable: true, requiresFeesPerm: true },
    ],
    defaultColumns: ['record_type', 'date_period', 'user_name', 'member_name', 'category_or_status', 'status', 'regular_hours', 'overtime_hours'],
    defaultGroupBy: 'user_name',
    defaultMetricField: 'regular_hours',
    defaultMetricAgg: 'sum',
    supportedFilters: ['dateFrom', 'dateTo', 'memberIds', 'consultantIds', 'statuses', 'search'],
  },
  osha_compliance_audit: {
    key: 'osha_compliance_audit',
    label: 'OSHA Enforcement, Form 300A ITA & Security Audit',
    description: 'Unified audit ledger covering DOL FedOSHA/Cal-OSHA enforcement pulls, Form 300A ITA filings, and (for Admins) workspace RBAC/Fee ACL matrix.',
    columns: [
      { key: 'record_type', label: 'Audit Stream', type: 'string', groupable: true },
      { key: 'subject_name', label: 'Account / Establishment / User', type: 'string', groupable: true },
      { key: 'identifier', label: 'Activity # / ITA ID / Email', type: 'string' },
      { key: 'scope_or_role', label: 'Source / Role / Env', type: 'string', groupable: true },
      { key: 'state_or_year', label: 'State / Filing Year', type: 'string', groupable: true },
      { key: 'status', label: 'Status / Active State', type: 'string', groupable: true },
      { key: 'primary_metric', label: 'Cases / Violations / Seat', type: 'number', aggregatable: true },
      { key: 'secondary_value', label: 'Penalty ($) / Hours / Fee Access', type: 'string' },
    ],
    defaultColumns: ['record_type', 'subject_name', 'identifier', 'scope_or_role', 'state_or_year', 'status', 'primary_metric', 'secondary_value'],
    defaultGroupBy: 'record_type',
    defaultMetricField: 'primary_metric',
    defaultMetricAgg: 'count',
    supportedFilters: ['memberIds', 'statuses', 'search'],
  },
};

export interface ReportPreset {
  id: string;
  name: string;
  description: string;
  badge: string;
  spec: ReportQuerySpec;
}

export const REPORT_PRESETS: ReportPreset[] = [
  {
    id: 'aging_30_60_90_120',
    name: '30 / 60 / 90 / 120+ Day Account Touchpoint Aging',
    description: 'Identifies policyholder accounts overdue for site visits, phone check-ins, or inspections.',
    badge: 'Account Retention',
    spec: {
      subject: 'members_aging',
      columns: ['name', 'group_code', 'watch_tier', 'assigned_team', 'open_recs', 'last_touchpoint_at', 'days_since_touchpoint', 'aging_bucket'],
      filters: {},
      groupByPrimary: 'aging_bucket',
      metricField: 'open_recs',
      metricAgg: 'count',
      chartMode: 'bar',
    },
  },
  {
    id: 'consultant_production',
    name: 'Consultant Field Production & Rec Volume',
    description: 'Survey completion counts, unsafe observations flagged, and recommendations issued per specialist.',
    badge: 'Production',
    spec: {
      subject: 'inspections',
      columns: ['id', 'started_at', 'member_name', 'jurisdiction', 'form_code', 'consultant', 'status', 'unsafe_count', 'rec_count'],
      filters: {},
      groupByPrimary: 'consultant',
      groupBySecondary: 'status',
      metricField: 'rec_count',
      metricAgg: 'sum',
      chartMode: 'stacked',
    },
  },
  {
    id: 'board_open_mandates',
    name: 'Board High/Critical Open Recommendations',
    description: 'Open or assumed abatement items sorted by overdue severity and priority.',
    badge: 'Board Abatement',
    spec: {
      subject: 'recommendations',
      columns: ['rec_number', 'title', 'member_name', 'jurisdiction', 'priority', 'status', 'due_on', 'days_overdue', 'reg_code'],
      filters: { statuses: ['open', 'assumed'] },
      groupByPrimary: 'priority',
      groupBySecondary: 'status',
      metricField: 'days_overdue',
      metricAgg: 'count',
      chartMode: 'stacked',
    },
  },
  {
    id: 'repeat_hazards_trend',
    name: 'Repeat Hazards & Statutory Citations Breakdown',
    description: 'Highlights recurring findings mapped to OSHA/Cal-OSHA regulation codes.',
    badge: 'Loss Trends',
    spec: {
      subject: 'recommendations',
      columns: ['rec_number', 'title', 'member_name', 'jurisdiction', 'reg_code', 'priority', 'is_repeat', 'is_loss_trend', 'status'],
      filters: {},
      groupByPrimary: 'reg_code',
      metricField: 'is_repeat',
      metricAgg: 'sum',
      chartMode: 'bar',
    },
  },
  {
    id: 'watchlist_risk_accounts',
    name: 'Captive Watchlist & Exposure Tiers',
    description: 'Distribution of active Member accounts by Yellow / Orange / Red watchlist tier.',
    badge: 'Captive Risk',
    spec: {
      subject: 'members_aging',
      columns: ['name', 'group_code', 'watch_tier', 'employee_count', 'open_recs', 'assigned_team', 'aging_bucket'],
      filters: {},
      groupByPrimary: 'watch_tier',
      metricField: 'open_recs',
      metricAgg: 'sum',
      chartMode: 'bar',
    },
  },
  {
    id: 'unassigned_accounts',
    name: 'Coverage Gaps: Unassigned Accounts & Sites',
    description: 'Shows portfolio coverage across Member accounts without an assigned field consultant.',
    badge: 'Coverage',
    spec: {
      subject: 'members_aging',
      columns: ['name', 'group_code', 'industry', 'city', 'is_unassigned', 'open_recs', 'days_since_touchpoint'],
      filters: {},
      groupByPrimary: 'is_unassigned',
      metricField: 'open_recs',
      metricAgg: 'count',
      chartMode: 'bar',
    },
  },
  {
    id: 'crm_open_followups',
    name: 'CRM Open Follow-Ups & Pre-Visit Briefings',
    description: 'Pending follow-up tasks and pinned field briefings across all departments.',
    badge: 'CRM',
    spec: {
      subject: 'crm_production',
      columns: ['activity_date', 'member_name', 'site_name', 'category', 'department', 'subject', 'author_name', 'follow_up_due_on', 'follow_up_status'],
      filters: {},
      groupByPrimary: 'follow_up_status',
      groupBySecondary: 'category',
      metricField: 'pin_for_next_visit',
      metricAgg: 'count',
      chartMode: 'stacked',
    },
  },
  {
    id: 'qc_turnaround_sla',
    name: 'Work Queue & QC Turnaround Pipeline',
    description: 'Active loss-control jobs grouped by stage (received -> scheduled -> in_qc -> delivered).',
    badge: 'QC SLA',
    spec: {
      subject: 'work_queue_qc',
      columns: ['title', 'service_type', 'status', 'member_name', 'assigned_to_name', 'due_date', 'budgeted_hours', 'logged_hours'],
      filters: {},
      groupByPrimary: 'status',
      metricField: 'budgeted_hours',
      metricAgg: 'sum',
      chartMode: 'bar',
    },
  },
  {
    id: 'hours_budget_utilization',
    name: 'Engagement Hours vs. Contract Budget Utilization',
    description: 'Hours burn vs. annual hours budget across retainers and drawdown agreements (safe for Hours-Only roles).',
    badge: 'Utilization',
    spec: {
      subject: 'engagements_utilization',
      columns: ['title', 'billing_model', 'status', 'member_name', 'annual_hours_budget', 'logged_hours', 'hours_utilization_pct'],
      filters: {},
      groupByPrimary: 'status',
      metricField: 'logged_hours',
      metricAgg: 'sum',
      chartMode: 'bar',
    },
  },
  {
    id: 'timesheet_expense_summary',
    name: 'Consultant Weekly Hours & Expense Rollup',
    description: 'Regular/overtime hours and expense approvals by specialist (dollar columns respect Fee ACL).',
    badge: 'Time & Expense',
    spec: {
      subject: 'timesheets_expenses',
      columns: ['record_type', 'date_period', 'user_name', 'member_name', 'status', 'regular_hours', 'overtime_hours', 'miles'],
      filters: {},
      groupByPrimary: 'user_name',
      groupBySecondary: 'status',
      metricField: 'regular_hours',
      metricAgg: 'sum',
      chartMode: 'stacked',
    },
  },
  {
    id: 'osha_enforcement_ita',
    name: 'OSHA Enforcement History & Form 300A ITA Status',
    description: 'Pulled DOL inspection citations and electronic Form 300A submission status across establishments.',
    badge: 'OSHA / ITA',
    spec: {
      subject: 'osha_compliance_audit',
      columns: ['record_type', 'subject_name', 'identifier', 'scope_or_role', 'state_or_year', 'status', 'primary_metric', 'secondary_value'],
      filters: { statuses: ['OSHA Enforcement', 'OSHA Form 300A ITA'] },
      groupByPrimary: 'record_type',
      metricField: 'primary_metric',
      metricAgg: 'sum',
      chartMode: 'bar',
    },
  },
  {
    id: 'team_acl_audit',
    name: 'Admin Security Audit: Team Roles, Seats & Fee ACL',
    description: 'Inspects workspace user roles, complimentary seats, and whether Fee Visibility is enabled per user.',
    badge: 'Admin ACL',
    spec: {
      subject: 'osha_compliance_audit',
      columns: ['record_type', 'subject_name', 'identifier', 'scope_or_role', 'state_or_year', 'status', 'primary_metric', 'secondary_value'],
      filters: { subMode: 'acl_matrix' },
      groupByPrimary: 'scope_or_role',
      metricField: 'primary_metric',
      metricAgg: 'count',
      chartMode: 'bar',
    },
  },
];

export function getVisibleColumnsForSubject(
  subject: ReportSubjectKey,
  canViewFees: boolean,
  canViewAdmin: boolean
): ReportColumnDef[] {
  const meta = REPORT_SUBJECTS[subject];
  if (!meta) return [];
  return meta.columns.filter(c => {
    if (c.requiresFeesPerm && !canViewFees) return false;
    if (c.requiresAdminPerm && !canViewAdmin) return false;
    return true;
  });
}
