/**
 * Lead CSV import and export, shared by the browser and the server.
 *
 * The columns match the example file, data/leads.csv, so a file exported here imports back in unchanged,
 * and any CSV with these headers (in any order) can be imported. Excel workbooks with the same
 * columns are converted to CSV first (readLeadsFile).
 */
import { readDate } from './dates';
import { detectFileKind, readXlsx } from './xlsx';
import { OPEN_STAGES, STAGES, type Lead, type OpenStage, type Stage } from './types';

/** Column header and the lead field it maps to, in export order. */
export const CSV_COLUMNS = [
  ['Lead ID', 'id'],
  ['Client Name', 'clientName'],
  ['Entity Type', 'entityType'],
  ['Contact Name', 'contactName'],
  ['Contact Email', 'contactEmail'],
  ['Contact Phone', 'contactPhone'],
  ['Address', 'address'],
  ['City', 'city'],
  ['State', 'state'],
  ['Industry', 'industry'],
  ['Annual Revenue (AUD)', 'annualRevenue'],
  ['# of Employees', 'employees'],
  ['Broker Name', 'broker'],
  ['Lead Status', 'status'],
  ['Date Created', 'createdDate'],
  ['Status Changed Date', 'statusChangedDate'],
  ['Signed Date', 'signedDate'],
  ['Insurance Type', 'insuranceType'],
  ['Premium (AUD)', 'premium'],
  // Optional: only lost leads use these. Files without them still import.
  ['Lost From Stage', 'lostFrom'],
  ['Lost Reason', 'lostReason'],
] as const satisfies readonly (readonly [string, keyof Lead])[];

/** Columns a row can't be imported without. The rest default to empty or zero. */
const REQUIRED = ['Lead ID', 'Client Name', 'Broker Name', 'Lead Status', 'Date Created'];

const escape = (v: string | number | null) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Rows of cells as CSV text. */
export const rowsToCsv = (rows: string[][]) => rows.map((r) => r.map(escape).join(',')).join('\n') + '\n';

/**
 * Turns an uploaded file into CSV text, whatever its name says: CSV passes through, and an Excel
 * workbook (.xlsx) is converted from its first sheet. Anything else gets a plain-English error.
 * `sheet` is the sheet name when the file was a workbook.
 */
export async function readLeadsFile(bytes: Uint8Array): Promise<{ csv: string; sheet: string | null }> {
  switch (detectFileKind(bytes)) {
    case 'zip': {
      const sheet = await readXlsx(bytes);
      return { csv: rowsToCsv(sheet.rows), sheet: sheet.name };
    }
    case 'xls':
      throw new Error(
        'This is an older Excel file (.xls) or a password-protected workbook. In Excel, remove any password, then choose File › Save As › Excel Workbook (.xlsx) or CSV, and import that.',
      );
    default:
      // TextDecoder drops a UTF-8 byte-order mark, which Excel adds to "CSV UTF-8" files.
      return { csv: new TextDecoder().decode(bytes), sheet: null };
  }
}

export function leadsToCsv(leads: Lead[]): string {
  const header = CSV_COLUMNS.map(([h]) => h).join(',');
  const rows = leads.map((l) => CSV_COLUMNS.map(([, field]) => escape(l[field] as string | number | null)).join(','));
  return [header, ...rows].join('\n') + '\n';
}

/** Split CSV text into rows of cells (RFC 4180: quoted cells, doubled quotes, CRLF or LF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, ''); // Excel adds a byte-order mark
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export interface CsvImportResult {
  leads: Lead[];
  /** One message per skipped row or missing column, e.g. "Row 7: Lead Status 'Won' is not a stage". */
  errors: string[];
}

export function parseLeadsCsv(text: string): CsvImportResult {
  const [header, ...body] = parseCsv(text);
  if (!header) return { leads: [], errors: ['The file is empty.'] };

  const index = new Map(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const missing = REQUIRED.filter((h) => !index.has(h.toLowerCase()));
  if (missing.length) return { leads: [], errors: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`] };

  const leads: Lead[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  body.forEach((cells, i) => {
    const rowNo = i + 2; // 1-based, after the header row
    const get = (h: string) => (cells[index.get(h.toLowerCase()) ?? -1] ?? '').trim();
    const problems: string[] = [];
    const num = (h: string) => {
      const raw = get(h).replace(/[$,\s]/g, '');
      if (raw === '') return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) problems.push(`${h} '${get(h)}' is not a number`);
      return n;
    };
    const date = (h: string) => {
      const v = get(h);
      if (v === '') return null;
      const iso = readDate(v);
      if (!iso) problems.push(`${h} '${v}' is not a date: use DD/MM/YYYY or YYYY-MM-DD`);
      return iso ?? v;
    };

    const id = get('Lead ID');
    const status = get('Lead Status') as Stage;
    const createdDate = date('Date Created');
    const statusChangedDate = date('Status Changed Date') ?? createdDate;
    const signedDate = date('Signed Date');
    const premium = num('Premium (AUD)');
    const annualRevenue = num('Annual Revenue (AUD)') ?? 0;
    const employees = num('# of Employees') ?? 0;

    if (!id) problems.push('Lead ID is empty');
    else if (seen.has(id)) problems.push(`Lead ID ${id} appears more than once`);
    if (!get('Client Name')) problems.push('Client Name is empty');
    if (!get('Broker Name')) problems.push('Broker Name is empty');
    if (!STAGES.includes(status)) problems.push(`Lead Status '${status}' is not one of ${STAGES.join(', ')}`);
    if (!createdDate) problems.push('Date Created is empty');
    if (status === 'Signed' && !signedDate) problems.push('a Signed lead needs a Signed Date');
    const lostFrom = get('Lost From Stage') as OpenStage | '';
    if (status === 'Lost' && lostFrom && !OPEN_STAGES.includes(lostFrom)) {
      problems.push(`Lost From Stage '${lostFrom}' is not one of ${OPEN_STAGES.join(', ')}`);
    }

    if (problems.length) {
      errors.push(`Row ${rowNo}: ${problems.join('; ')}.`);
      return;
    }
    seen.add(id);
    leads.push({
      id,
      clientName: get('Client Name'),
      entityType: get('Entity Type') || 'Pty Ltd',
      contactName: get('Contact Name'),
      contactEmail: get('Contact Email'),
      contactPhone: get('Contact Phone'),
      address: get('Address'),
      city: get('City'),
      state: get('State'),
      industry: get('Industry'),
      annualRevenue,
      employees,
      broker: get('Broker Name'),
      status,
      createdDate: createdDate!,
      statusChangedDate: statusChangedDate!,
      signedDate: status === 'Signed' ? signedDate : null,
      insuranceType: get('Insurance Type') || null,
      premium,
      ...(status === 'Lost' ? { lostFrom: lostFrom || null, lostReason: get('Lost Reason') || null } : {}),
    });
  });

  return { leads, errors };
}
