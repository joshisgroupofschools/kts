import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import type { Installment, Student } from '../src/types';
import { calculateFifoAllocations, generateInstallments } from '../src/utils/feeCalculator';
import { matchClass, readStudentList, splitCells } from '../src/utils/studentList';

// The website and the server must split one payment in the same way.
const server = vm.createContext({ console, Utilities: {}, PropertiesService: {}, SpreadsheetApp: {}, LockService: {}, CacheService: {}, ContentService: {} });
vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), server);
const heads: [string, number, number, number[]?][] = [['School Tuition Fee', 34800, 7], ['Transport / Bus Fee', 12000, 10], ['Annual Day Fees', 500, 1], ['Old Due Carryover', 3000, 3], ['Books & Stationery', 4000, 1], ['Uniform & Accessories', 1500, 1]];
const dues: Installment[] = heads.flatMap(([head, amount, count], index) => generateInstallments(`fs${index}`, 'child', head, amount, count, undefined, 10, 2026));
const total = dues.reduce((sum, item) => sum + item.balanceAmount, 0);
for (const amount of [1, 4000, 9999, 17250, 30000, total]) {
  const here = calculateFifoAllocations(dues, amount).map((item) => [item.installmentId, item.allocatedAmount]);
  const there = JSON.parse(JSON.stringify((server as any).calculateOfficialFifoAllocationsForStudent(dues, 'child', amount))).map((item: any) => [item.installmentId, item.allocatedAmount]);
  assert.deepEqual(here, there, `split of ${amount}`);
  assert.equal(here.reduce((sum, item) => sum + Number(item[1]), 0), amount);
}
const gayatri = generateInstallments('g', 'child', 'School Fees', 27000, 9, 5, 10, 2026, [5, 6, 7, 8, 9, 10, 11, 12, 13]);
assert.equal(gayatri.length, 9);
assert.equal(gayatri[0].dueDate, '2026-06-10');
assert.equal(gayatri[8].dueDate, '2027-02-10');

// Adding many students from Excel.
const classes = ['Nursery', 'LKG', 'UKG', 'Class 1', 'Class 10'];
assert.equal(matchClass('ukg', classes), 'UKG');
assert.equal(matchClass('1', classes), 'Class 1');
assert.equal(matchClass('CLASS - 10', classes), 'Class 10');
assert.equal(matchClass('Class 12', classes), '');
assert.deepEqual(splitCells('A,"B, C",D\n1,"say ""hi""",3'), [['A', 'B, C', 'D'], ['1', 'say "hi"', '3']]);
const list = readStudentList('Admission No,Name,Class,Phone,Agreed Fee\n7,First,ukg,9000000000,"30,000"\n7,Second,1,,\n5,Third,2,,\n9,,1,,\n10,Fourth,1,,', [{ rollNo: '5' } as Student], classes).rows;
assert.deepEqual(list.map((row) => row.problem), ['', 'This admission no is already used', 'This admission no is already used', 'Name is missing', '']);
assert.equal(list[0].className, 'UKG');
assert.equal(list[0].agreedFee, 30000);
assert.equal(list[4].agreedFee, null);
assert.match(readStudentList('7,First,ukg', [], classes).problem, /headings/);

// No passcode may ever be written into the public website again.
const walk = (folder: URL): string[] => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(new URL(`${entry.name}/`, folder)) : [fs.readFileSync(new URL(entry.name, folder), 'utf8')]);
assert.ok(!walk(new URL('../src/', import.meta.url)).some((text) => /(pin|passcode)\w*\s*[:=]+\s*['"]\d{4}['"]/i.test(text)));
// Inside Edunidhi: only Sri Gayatri, its own sign-in, and only messages from
// the page that holds this one.
const embedSource = fs.readFileSync(new URL('../src/services/embed.ts', import.meta.url), 'utf8');
const sessionSource = fs.readFileSync(new URL('../src/services/session.ts', import.meta.url), 'utf8');
assert.match(embedSource, /event\.origin !== window\.location\.origin \|\| event\.source !== window\.parent/);
assert.doesNotMatch(embedSource, /postMessage\([^;]*'\*'/);
assert.match(sessionSource, /!EMBEDDED \|\| saved\.schoolId === 'SRI_GAYATRI'/);
assert.match(sessionSource, /if \(EMBEDDED\) return 'SRI_GAYATRI'/);
assert.match(fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), /<PaymentModal\s+key=\{selectedStudent\.id\}/);
assert.match(embedSource, /form: FORMS\.includes\(event\.data\.form\)/);
console.log('Client checks passed.');
