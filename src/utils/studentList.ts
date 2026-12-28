import type { Student } from '../types';

export interface StudentListRow { rollNo: string; name: string; className: string; section: string; parentName: string; phone: string; agreedFee: number | null; problem: string }

/** Splits pasted Excel or CSV text. Commas inside quotes stay in the same cell. */
export function splitCells(text: string): string[][] {
  const first = text.split(/\r?\n/)[0] || '';
  const mark = first.includes('\t') ? '\t' : first.includes(',') ? ',' : ';';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const letter = text[i];
    if (quoted) { if (letter === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (letter === '"') quoted = false; else cell += letter; }
    else if (letter === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (letter === mark) endCell();
    else if (letter === '\n') endRow();
    else if (letter !== '\r') cell += letter;
  }
  endRow();
  return rows;
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "1", "Class 1", "CLASS-1" and "ukg" become the class names this school already uses. */
export function matchClass(value: string, classList: string[]): string {
  const wanted = plain(value).replace(/^(class|grade)/, '');
  return wanted ? classList.find((name) => plain(name).replace(/^(class|grade)/, '') === wanted) || '' : '';
}

const COLUMNS: [keyof StudentListRow, RegExp][] = [
  ['parentName', /parent|father|mother|guardian/], ['rollNo', /admission|adm|roll/], ['section', /^sec|section/], ['className', /class|grade/],
  ['phone', /phone|mobile|contact/], ['agreedFee', /fee/], ['name', /name|student/],
];

export function readStudentList(text: string, existing: Student[], classList: string[]): { rows: StudentListRow[]; problem: string } {
  const cells = splitCells(text);
  if (!cells.length) return { rows: [], problem: '' };
  const places: Partial<Record<keyof StudentListRow, number>> = {};
  cells[0].forEach((title, index) => { const found = COLUMNS.find(([key, pattern]) => places[key] === undefined && pattern.test(title.toLowerCase())); if (found) places[found[0]] = index; });
  if (places.name === undefined || places.rollNo === undefined || places.className === undefined) return { rows: [], problem: 'The first row needs the headings Admission No, Name and Class.' };
  const used = new Set(existing.map((student) => String(student.rollNo || '').trim().toLowerCase()));
  const rows = cells.slice(1).map((cellsInRow): StudentListRow => {
    const at = (key: keyof StudentListRow) => places[key] === undefined ? '' : cellsInRow[places[key]!] || '';
    const rollNo = at('rollNo'), name = at('name'), className = matchClass(at('className'), classList), fee = at('agreedFee').replace(/[₹,\s]/g, '');
    const key = rollNo.toLowerCase();
    const problem = !name ? 'Name is missing' : !rollNo ? 'Admission no is missing' : used.has(key) ? 'This admission no is already used' : !className ? `Class "${at('className')}" is not in this school` : fee && !(Number(fee) >= 0) ? 'Fee is not a number' : '';
    if (rollNo) used.add(key);
    return { rollNo, name, className: className || at('className'), section: at('section') || 'A', parentName: at('parentName'), phone: at('phone'), agreedFee: fee === '' ? null : Number(fee), problem };
  });
  return { rows, problem: rows.length ? '' : 'There are no students under the headings.' };
}
