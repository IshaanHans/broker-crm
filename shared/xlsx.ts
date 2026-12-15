/**
 * Reads the first sheet of an Excel workbook (.xlsx) into rows of text, so an Excel file can be
 * imported the same way as a CSV. Runs in the browser and in Node, with no library: an .xlsx file
 * is a zip of XML files, unzipped here with the built-in DecompressionStream.
 *
 * Cells come out as they would in a CSV export: dates as YYYY-MM-DD, numbers without Excel's
 * floating-point noise, and text as typed.
 */

export interface Sheet {
  name: string;
  rows: string[][];
}

/** What a file turned out to be, judged by its contents rather than its name. */
export type FileKind = 'xlsx' | 'xls' | 'zip' | 'text';

export function detectFileKind(bytes: Uint8Array): FileKind {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'zip'; // .xlsx, or another zip-based file; readXlsx checks which
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return 'xls'; // old Excel, or a password-protected workbook
  return 'text';
}

// --- Zip ------------------------------------------------------------------------------------

interface ZipEntry {
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record sits in the last 22 bytes, plus up to 64 KB of comment.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("The file looks damaged: it isn't a complete zip archive.");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (p === 0xffffffff) throw new Error('The workbook is too large to read here. Save it as CSV and import that.');

  const entries = new Map<string, ZipEntry>();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("The file looks damaged: its zip directory can't be read.");
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      localHeaderOffset: view.getUint32(p + 42, true),
    });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function readZipText(bytes: Uint8Array, entries: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const entry = entries.get(name);
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.localHeaderOffset;
  if (view.getUint32(at, true) !== 0x04034b50) throw new Error(`The file looks damaged: ${name} can't be read.`);
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new Error(`The workbook uses a compression method this app can't read. Save it as CSV and import that.`);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

// --- XML helpers --------------------------------------------------------------------------
// Workbook XML is machine-written with a fixed structure, so a few targeted patterns are enough.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m,
  );

/** Attributes of an opening tag, by local name (r:id -> id). */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    out[m[1].replace(/^.*:/, '')] = unescapeXml(m[3] ?? m[4]);
  }
  return out;
}

/** The text of every <t> inside a fragment, leaving out phonetic guides (<rPh>). */
const textOf = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => unescapeXml(m[1] ?? '')).join('');

// --- Dates and numbers ----------------------------------------------------------------------

/** Excel's built-in number formats that show a date. */
const BUILT_IN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function isDateFormat(code: string): boolean {
  // Ignore quoted text, escaped characters and [colour]/[locale] sections, then look for day or year codes.
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '').toLowerCase();
  return /[dy]/.test(bare);
}

function serialToISODate(serial: number, date1904: boolean): string {
  // Day 0 is 30 Dec 1899 in the 1900 system (which absorbs Excel's 1900 leap-year bug) or 1 Jan 1904.
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
}

/** 164000 -> "164000", 6300.000000000001 -> "6300", 0.1 + 0.2 -> "0.3". */
function cleanNumber(raw: string): string {
  const n = Number(raw);
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : raw;
}

const columnIndex = (ref: string) => [...ref.replace(/\d+$/, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// --- The workbook ---------------------------------------------------------------------------

/** Reads the first visible sheet of an .xlsx file. Throws a plain-English error for anything else. */
export async function readXlsx(bytes: Uint8Array): Promise<Sheet> {
  const zip = readZipDirectory(bytes);
  const text = (name: string) => readZipText(bytes, zip, name);

  const workbook = await text('xl/workbook.xml');
  if (!workbook) {
    if (zip.has('Index/Document.iwa')) throw new Error('This is an Apple Numbers file. In Numbers, choose File › Export To › Excel or CSV, then import that.');
    throw new Error("This is a zip file, but not an Excel workbook. Save the leads as .xlsx or CSV and import that.");
  }

  // The first sheet that isn't hidden, and the file it lives in.
  const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => attrs(m[0])).find((a) => !a.state || a.state === 'visible');
  if (!sheetTag) throw new Error('The workbook has no visible sheets.');
  const rels = (await text('xl/_rels/workbook.xml.rels')) ?? '';
  const target = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => attrs(m[0])).find((a) => a.Id === sheetTag.id)?.Target;
  if (!target) throw new Error("The workbook's first sheet can't be found.");
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheetXml = await text(sheetPath);
  if (!sheetXml) throw new Error("The workbook's first sheet can't be found.");

  const date1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*"(1|true)"/i.test(workbook);
  const shared = [...((await text('xl/sharedStrings.xml')) ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textOf(m[1] ?? ''));

  // Which cell styles show a date: style index -> number format -> date or not.
  const styles = (await text('xl/styles.xml')) ?? '';
  const customFormats = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => attrs(m[0])).map((a) => [Number(a.numFmtId), a.formatCode ?? '']));
  const cellXfs = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  const dateStyles = [...cellXfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attrs(m[0]).numFmtId ?? 0);
    return BUILT_IN_DATE_FORMATS.has(id) || (customFormats.has(id) && isDateFormat(customFormats.get(id)!));
  });

  const rows: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    let next = 0;
    for (const cell of (rowMatch[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(cell[1]);
      const col = a.r ? columnIndex(a.r) : next;
      next = col + 1;
      const inner = cell[2] ?? '';
      const v = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      switch (a.t) {
        case 's':
          value = shared[Number(v)] ?? '';
          break;
        case 'inlineStr':
          value = textOf(inner.match(/<is\b[^>]*>([\s\S]*?)<\/is>/)?.[1] ?? '');
          break;
        case 'str':
        case 'e':
          value = unescapeXml(v ?? '');
          break;
        case 'b':
          value = v === '1' ? 'TRUE' : 'FALSE';
          break;
        case 'd':
          value = (v ?? '').slice(0, 10);
          break;
        default:
          if (v != null) value = dateStyles[Number(a.s ?? 0)] ? serialToISODate(Number(v), date1904) : cleanNumber(v);
      }
      while (row.length < col) row.push('');
      row[col] = value;
    }
    // Skip blank rows, as a CSV export would.
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return { name: sheetTag.name ?? 'Sheet1', rows };
}
