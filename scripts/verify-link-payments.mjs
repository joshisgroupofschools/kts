// Link payments, from the parent's page to the receipt. All records are invented
// and nothing leaves this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { googleApp } from './google-stand-in.mjs';

const sha = (kind, text) => crypto.createHash(kind).update(text).digest('hex');
const LINK = 'e'.repeat(48), KEY = 'PRETENDKEY', SALT = 'PRETENDSALT', OWNER = 'o'.repeat(64);
const istDay = (shift = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + shift * 86400000));

function makeWorld({ keys = true, on = true, school = 'KAKATIYA' } = {}) {
  const sg = school === 'SRI_GAYATRI';
  const app = googleApp({
    file: fileURLToPath(new URL('../apps-script/Code.gs', import.meta.url)),
    change: (s) => { assert.doesNotMatch(s, /UrlFetchApp|ScriptApp|MailApp|DriveApp/, 'a new Google permission would stop the software'); return s.replace(/OWNER_KEY_SHA256 = '[a-f0-9]{64}'/, `OWNER_KEY_SHA256 = '${sha('sha256', OWNER)}'`).replace(/EDUNIDHI_EXPORT_KEY_SHA256 = '[a-f0-9]{64}'/, `EDUNIDHI_EXPORT_KEY_SHA256 = '${sha('sha256', LINK)}'`); },
  });
  const send = (body) => JSON.parse(app.context.doPost({ parameter: {}, postData: { contents: JSON.stringify({ schoolId: school, ...body }) } }).getContent());
  app.context.configureSchool({ schoolId: school }); app.context.ensureTabsExist(app.book);
  const tab = (name) => { const s = app.book.getSheetByName((sg ? 'SG_' : '') + name); return s ? s.rows.slice(1).map((r) => Object.fromEntries(s.rows[0].map((h, i) => [h, typeof r[i] === 'string' ? r[i].replace(/^'/, '') : r[i]]))) : []; };
  const add = (name, items) => { const s = app.book.getSheetByName((sg ? 'SG_' : '') + name), heads = s.rows[0]; items.forEach((i) => s.appendRow(heads.map((h) => i[h] ?? ''))); };
  const kids = [['s1', '101', 'Aarav Sample', '9000000001', '9000000009'], ['s2', '102', 'Anaya Sample', '9000000001', ''], ['s3', '103', 'Vihaan Example', '9000000002', ''], ['s5', '105', 'Left Example', '9000000004', '']];
  add('Students', kids.map(([id, rollNo, name, phone, altPhone]) => ({ id, rollNo, name, className: 'Class 5', section: 'A', phone, altPhone, isActive: id !== 's5' })));
  const dates = [-70, -20, 25, 55];
  add('Installments', kids.flatMap(([id]) => dates.map((d, i) => { const paid = i === 0 ? (id === 's3' ? 5000 : 2000) : 0; return { id: `${id}-${i + 1}`, feeStructureId: 'f' + id, studentId: id, headName: 'School Fees', installmentName: 'Part ' + (i + 1), installmentNumber: i + 1, totalInstallments: 4, amount: 5000, dueDate: istDay(d), paidAmount: paid, balanceAmount: 5000 - paid, status: paid ? 'partial' : 'unpaid' }; })));
  add('Transactions', [{ id: 'old1', receiptNo: 'KSB-2026-01028', studentId: 's1', studentName: 'Aarav Sample', date: istDay(-60) + ' 10:00', amount: 2000, paymentMode: 'Cash', isCancelled: false }]);
  assert.equal(send({ action: 'ownerControl', proof: OWNER, command: 'setPasscodes', passcodes: [{ school: 'KAKATIYA', role: 'STAFF', pin: '1001' }, { school: 'KAKATIYA', role: 'MANAGEMENT', pin: '1002' }, { school: 'SRI_GAYATRI', role: 'MANAGEMENT_EDIT', pin: '1003' }, { school: 'SRI_GAYATRI', role: 'MANAGEMENT_VIEW', pin: '1004' }, { school: 'SRI_GAYATRI', role: 'PRINCIPAL', pin: '1005' }] }).success, true);
  assert.equal(send({ action: 'ownerControl', proof: OWNER, command: 'require', required: true }).success, true);
  const w = { app, send, tab, form: (r, fields) => app.context.doPost({ parameter: { ...(r ? { r } : {}), ...fields }, postData: { contents: 'x=1' } }) };
  w.staff = send({ action: 'login', pin: sg ? '1005' : '1001' }).data.sessionToken; w.boss = send({ action: 'login', pin: sg ? '1003' : '1002' }).data.sessionToken;
  w.office = (action, body = {}, sessionToken = w.staff) => send({ action, sessionToken, ...body });
  w.open = (phone = '9000000001') => send({ action: 'findChildren', phone });
  w.start = (phone, _admission, studentId, kind = 'DUE') => { const f = w.open(phone).data, c = f.children.find((x) => x.id === studentId); return { session: f.session, ...send({ action: 'startPayment', session: f.session, studentId, kind, amount: kind === 'DUE' ? c.fees.due : c.fees.year }).data }; };
  w.sign = (t) => sha('sha512', [SALT, t.status, '', '', '', '', '', '', '', '', '', t.udf1 || '', t.email, t.firstname, t.productinfo, t.amount, t.txnid, t.key].join('|'));
  let n = 0;
  w.pay = (url, change = {}) => { const q = new URL(url).searchParams; n++; const t = { key: KEY, txnid: 'TXN' + n + 'ABC', easepayid: 'E26TEST000' + n, firstname: q.get('student_name'), phone: q.get('mobile_number'), amount: Number(q.get('fee_amount')).toFixed(1), status: 'success', email: 'a@b.c', productinfo: 'Fees', mode: 'UPI', bank_ref_num: '99990000' + n, addedon: istDay() + ' 00:01:00', ...change }; return { ...t, hash: w.sign(t) }; };
  // Easebuzz takes the locked form only when our signature is right, and sends the same fields back.
  w.locked = (a, change = {}) => { const f = a.form.fields; assert.equal(f.hash, sha('sha512', [f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, f.udf1, ...Array(9).fill(''), SALT].join('|')), 'signed'); n++; const t = { key: f.key, txnid: f.txnid, udf1: f.udf1, easepayid: 'E26LOCK000' + n, firstname: f.firstname, phone: f.phone, amount: f.amount, status: 'success', email: f.email, productinfo: f.productinfo, mode: 'UPI', bank_ref_num: '88880000' + n, addedon: istDay() + ' 00:01:00', ...change }; return { ...t, hash: w.sign(t) }; };
  w.answers = (answers, back = false) => send({ action: 'linkResults', accessToken: LINK, answers, back }).data; w.pending = (ref) => send({ action: 'linkPending', accessToken: LINK, ref }).data.ask;
  w.dispute = (a, note = '') => send({ action: 'raiseDispute', session: a.session, ref: a.ref, note });
  w.age = (ref, minutes) => { const t = app.book.getSheetByName('LinkAttempts'), i = t.rows.findIndex((x) => x[0] === ref); t.rows[i][1] = new Date(Date.now() - minutes * 60000).toISOString(); };
  w.ack = (p, extra = {}) => w.office('linkAcknowledge', { id: p.id, amount: p.amount, studentId: p.studentId, ...extra });
  w.balance = (id) => tab('Installments').filter((r) => r.studentId === id).reduce((sum, r) => sum + Number(r.balanceAmount), 0);
  w.list = () => w.office('linkList').data;
  if (keys && sg) { app.context.PropertiesService.getScriptProperties().setProperty('LINKPAY_KEY', KEY); app.context.PropertiesService.getScriptProperties().setProperty('LINKPAY_SALT', SALT); }
  else if (keys) assert.equal(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss).success, true);
  if (on) assert.equal(w.office('linkSettings', { on: true }, w.boss).success, true);
  return w;
}

test('it starts closed, and only management opens or closes it', () => {
  const w = makeWorld({ on: false, keys: false });
  assert.deepEqual([w.open().closed, w.open().success, w.list().on, w.list().keys], [true, false, false, false]);
  assert.match(w.office('linkSettings', { on: true }).error, /Only management/); assert.equal(w.list().on, false);
  assert.equal(w.office('linkSettings', { on: true }, w.boss).data.on, true);
  assert.equal(JSON.stringify(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss)).includes(SALT), false, 'the salt is never sent back');
  assert.equal(JSON.stringify(w.list()).includes(KEY), false);
  const a = w.start('9000000001', '101', 's1'), t = w.pay(a.url);
  w.office('linkSettings', { on: false }, w.boss);
  assert.equal(w.send({ action: 'startPayment', session: a.session, studentId: 's1', kind: 'YEAR', amount: 18000 }).closed, true);
  assert.match(w.form('success', t).body, /Payment received/, 'money already paid is still kept after closing');
  assert.equal(w.list().ready.length, 1);
});

test('only the mobile number is asked, and it shows only name, class and fees', () => {
  const w = makeWorld(), f = w.open().data;
  assert.deepEqual(f.children.map((c) => [c.name, c.fees.due, c.fees.year]), [['Aarav Sample', 8000, 18000], ['Anaya Sample', 8000, 18000]]);
  assert.deepEqual(Object.keys(f.children[0]).sort(), ['cls', 'dispute', 'fees', 'id', 'name', 'open', 'payments', 'waitingSince']); assert.equal(/"(101|102)"|9000000009/.test(JSON.stringify(f)), false, 'no admission number, no other number');
  assert.equal(w.open('9000000004').success, false, 'a child who left is not shown'); assert.equal(w.open('12345').success, false);
  assert.equal(w.send({ action: 'findChildren', schoolId: 'SRI_GAYATRI', phone: '9000000002' }).closed, true, 'Sri Gayatri has its own switch');
  assert.equal(w.send({ action: 'startPayment', session: f.session, studentId: 's3', kind: 'DUE', amount: 5000 }).success, false, 'another family');
  assert.equal(w.send({ action: 'startPayment', session: f.session, studentId: 's1', kind: 'DUE', amount: 1 }).success, false, 'changed amount');
  assert.equal(w.send({ action: 'startPayment', session: f.session.replace('9000000001', '9000000002'), studentId: 's3', kind: 'DUE', amount: 5000 }).again, true, 'a changed session');
});

test('repeated tries stop', () => {
  const w = makeWorld(); for (let i = 0; i < 39; i++) w.open('9000000002'); assert.equal(w.open('9000000002').success, true); assert.match(w.open('9000000002').error, /Too many tries/); assert.equal(w.open().success, true, 'other parents go on');
  for (let i = 0; i < 300; i++) w.open('9' + String(100000000 + i)); assert.match(w.open('9222222222').error, /try again after some time/);
  let last; for (let i = 0; i < 11; i++) last = w.start('9000000001', '', 's1'); assert.equal(last.ref, undefined, 'ten payment starts in six hours');
});

test('the locked form: signed amount and name, one code, one receipt, and the salt stays inside', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'), f = a.form.fields;
  assert.deepEqual([a.form.action, f.amount, f.firstname, f.txnid, f.udf1], ['https://pay.easebuzz.in/pay/secure', '8000.00', 'Aarav Sample', a.ref, a.ref]); assert.match(f.surl, /\/exec\?r=success$/);
  assert.equal(JSON.stringify([a, w.open().data]).includes(SALT), false);
  const t = w.locked(a), body = w.form('success', t).body; assert.match(body, /Payment received/); assert.match(body, /48 గంటల్లో/); assert.match(body, /id="left"/); w.form('webhook', t);
  assert.ok(w.open().data.children[0].waitingSince); const p = w.list().ready; assert.deepEqual([p.length, p[0].ref, p[0].amount, p[0].verification], [1, a.ref, 8000, 'EASEBUZZ']);
  assert.equal(w.ack(p[0]).success, true); assert.equal(w.balance('s1'), 10000); assert.equal(w.tab('Transactions').at(-1).id, 'easebuzz_' + a.ref);
  assert.match(w.form('success', t).body, /receipt is made/);
  const b = w.start('9000000001', '101', 's2'); w.form('failure', w.locked(b, { status: 'userCancelled' })); assert.deepEqual([w.open().data.children[1].open, w.open().data.children[1].payments[0].state], [null, 'FAILED'], 'a cancelled try is shown as failed');
  const forged = { ...w.locked(w.start('9000000001', '101', 's2')), amount: '18000.00' }; w.form('success', forged); assert.deepEqual([w.list().ready.length, w.list().claims.length], [0, 0], 'a forged reply does nothing');
});

test('without the key there is no locked form', () => { const w = makeWorld({ keys: false }), a = w.start('9000000001', '101', 's1'); assert.equal(a.form, null); assert.match(a.url, /^https:\/\/smartpay/); });

test('a working key is locked, so nobody can point the page to another account', () => {
  const w = makeWorld(); assert.equal(w.list().locked, false); assert.equal(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss).success, true, 'still open before the first payment');
  w.form('success', w.locked(w.start('9000000001', '101', 's1'))); assert.equal(w.list().locked, true);
  assert.match(w.office('linkSettings', { key: 'OTHERKEY1', salt: 'OTHERSALT1' }, w.boss).error, /locked/); assert.equal(w.start('9000000001', '101', 's2').form.fields.key, KEY);
  assert.equal(w.office('linkSettings', { on: false }, w.boss).success, true, 'the switch still works');
});

test('Easebuzz is asked when the parent closed the page, and its answer decides', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1');
  assert.equal(w.send({ action: 'linkPending' }).success, false); assert.equal(w.send({ action: 'linkResults', accessToken: 'x'.repeat(48), answers: [{ ref: a.ref, found: true, txnid: a.ref, status: 'success', amount: '8000' }] }).success, false, 'only Edunidhi');
  const ask = w.pending(); assert.deepEqual([ask.length, ask[0].txnid, ask[0].hash], [1, a.ref, sha('sha512', [KEY, a.ref, SALT].join('|'))]); assert.equal(JSON.stringify(ask).includes(SALT), false);
  w.answers([{ ref: a.ref, found: true, txnid: a.ref, status: 'preinitiated' }]); assert.equal(w.open().data.children[0].open.ref, a.ref, 'still paying');
  w.answers([{ ref: a.ref, found: true, txnid: a.ref, status: 'pending' }], true); assert.ok(w.open().data.children[0].open, 'the bank is still working');
  w.answers([{ ref: a.ref, found: false }], true); let kid = w.open().data.children[0]; assert.deepEqual([kid.open, kid.payments[0].state], [null, 'FAILED']);
  assert.equal(w.pending().length, 1, 'asked again later');
  w.answers([{ ref: a.ref, found: true, txnid: 'KTSZZZZZZ', status: 'success', amount: '8000' }]); assert.equal(w.list().ready.length, 0, 'an answer about another code');
  const got = w.answers([{ ref: a.ref, found: true, txnid: a.ref, status: 'success', amount: '8000.0', easepayid: 'E26ASK1', mode: 'UPI', bank_ref_num: '012345678901', addedon: new Date().toISOString().slice(0, 19).replace('T', ' ') }]); assert.equal(got.states[a.ref], 'RECEIVED');
  w.answers([{ ref: a.ref, found: true, txnid: a.ref, status: 'success', amount: '8000.0', easepayid: 'E26ASK1' }]); assert.equal(w.tab('LinkPayments').length, 1); assert.equal(w.pending().length, 0);
  const ist = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }).format(new Date()); assert.equal(w.tab('LinkPayments')[0].paidAt.slice(0, 13), ist.slice(0, 13), 'Indian time');
  { const made = w.ack(w.list().ready[0]).data.transaction; assert.equal(made.referenceNo, 'E26ASK1', 'the Easebuzz ID is the reference'); assert.equal(made.remarks, 'Easebuzz ID E26ASK1, UTR 012345678901', 'a UPI payment also has its UTR, zeros kept'); }
  const b = w.start('9000000001', '101', 's2'); w.age(b.ref, 40); w.answers([{ ref: b.ref, found: true, txnid: b.ref, status: 'initiated' }]); assert.equal(w.open().data.children[1].payments[0].state, 'FAILED', 'nothing came in 30 minutes');
});

test('a dispute: both parents see it, nobody pays twice, and the office decides with the Easebuzz ID', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'), n = w.tab('Transactions').length, t = w.locked(a); w.answers([{ ref: a.ref, found: false }], true);
  const other = w.open('9000000002').data; assert.equal(w.send({ action: 'raiseDispute', session: other.session, ref: a.ref }).success, false, 'another family');
  assert.equal(w.dispute(a, 'bank 123').success, true); assert.equal(w.dispute(a).success, true); const c = w.list().claims; assert.deepEqual([c.length, c[0].ref, c[0].note, c[0].said], [1, a.ref, 'bank 123', 'not found']);
  const dad = w.open('9000000009').data; assert.equal(dad.children[0].dispute.amount, 8000); assert.match(w.send({ action: 'startPayment', session: dad.session, studentId: 's1', kind: 'DUE', amount: 8000 }).error, /do not pay again/);
  const press = (extra = {}) => w.office('linkReceived', { ref: a.ref, amount: 8000, sawSuccess: true, easebuzzId: t.easepayid, ...extra });
  for (const bad of [{ easebuzzId: '' }, { sawSuccess: false }, { amount: 900000, easebuzzId: 'E26WRONG99' }]) { if (bad.amount) continue; assert.equal(press(bad).success, false); } assert.equal(w.tab('Transactions').length, n);
  const first = press(); assert.equal(first.success, true); assert.equal(press().data.receiptNo, first.data.receiptNo); w.form('webhook', t); assert.equal(w.tab('LinkPayments').length, 1, 'a later proof joins it');
  assert.equal(w.tab('Transactions').length, n + 1); assert.equal(w.balance('s1'), 10000); assert.equal(w.open().data.children[0].dispute, null);
});

test('money that comes after "Not received" is never called missing, and a late proof brings the UTR', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'), t = w.locked(a); w.dispute(a);
  assert.equal(w.office('linkClose', { ref: a.ref, why: 'Not in Easebuzz' }).success, true); assert.equal(w.list().missed.length, 1);
  w.form('webhook', t); assert.deepEqual([w.list().missed.length, w.list().ready.length], [0, 1], 'the parent is not told it is missing');
  const b = w.start('9000000001', '101', 's2'), u = w.locked(b); w.dispute(b); w.form('webhook', u);
  assert.match(w.office('linkClose', { ref: b.ref, why: 'Not in Easebuzz' }).error, /now confirmed/); assert.equal(w.list().ready.length, 2);
  const x = makeWorld(), c = x.start('9000000001', '101', 's1'), v = x.locked(c); x.dispute(c);
  assert.equal(x.office('linkCheck', { ref: c.ref, amount: 8000, sawSuccess: true, easebuzzId: v.easepayid, paidAt: `${istDay()} 00:01` }).success, true);
  x.answers([{ ...v, ref: c.ref, found: true, mode: 'UPI', bank_ref_num: '012345678901' }]);
  assert.deepEqual([x.tab('LinkPayments').length, x.ack(x.list().ready[0]).data.transaction.remarks], [1, `Easebuzz ID ${v.easepayid}, UTR 012345678901`]);
});

test('the parent opens the receipt only after the office made it, and only their own', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'); w.form('success', w.locked(a)); const s = w.open().data, see = (session, studentId = 's1') => w.send({ action: 'viewReceipt', session, studentId, ref: a.ref });
  assert.equal(s.children[0].payments[0].state, 'RECEIVED'); assert.equal(see(s.session).success, false);
  const made = w.ack(w.list().ready[0]).data; assert.equal(made.transaction.receiptNo, made.receiptNo); assert.ok(made.installments.length);
  const r = see(s.session).data; assert.deepEqual([r.receiptNo, r.amount, r.name, r.lines.reduce((x, l) => x + l.amount, 0)], [made.receiptNo, 8000, 'Aarav Sample', 8000]); assert.equal(w.open().data.children[0].payments[0].state, 'RECEIPT');
  assert.equal(see(w.open('9000000002').data.session).success, false); assert.equal(see('').again, true);
});

test('full journey: paid, proven, waits for the office, one receipt, fees go down', () => {
  const w = makeWorld(), t = w.pay(w.start('9000000001', '101', 's1').url), before = w.tab('Transactions').length;
  assert.match(w.form('success', t).body, /Payment received/); w.form('webhook', t); w.form('success', t); w.form('', t);
  assert.equal(w.tab('LinkPayments').length, 1, 'told four times, kept once'); assert.equal(w.tab('Transactions').length, before, 'no automatic receipt');
  assert.deepEqual(w.open().data.children[0].fees, { due: 0, year: 10000, waiting: 8000 }, 'not asked to pay again while waiting');
  const p = w.list().ready[0]; assert.deepEqual([p.name, p.admission, p.phone, p.amount, p.easepayid, p.verification], ['Aarav Sample', '101', '9000000001', 8000, t.easepayid, 'EASEBUZZ']);
  const r = w.ack(p); assert.equal(r.data.receiptNo, `KSB-${istDay().slice(0, 4)}-01029`); assert.equal(w.ack(p).data.receiptNo, r.data.receiptNo);
  assert.equal(w.tab('Transactions').length, before + 1); assert.equal(w.balance('s1'), 10000);
  const made = w.tab('Transactions').at(-1); assert.deepEqual([made.studentId, made.amount, made.paymentMode, made.referenceNo, made.id, made.collectedBy], ['s1', 8000, 'Link Payment', t.easepayid, 'easebuzz_' + t.txnid, 'Accountant']);
  assert.deepEqual([w.list().ready.length, w.list().done.length], [0, 1]); assert.deepEqual(w.open().data.children[0].fees, { due: 0, year: 10000, waiting: 0 });
  assert.equal(w.office('cancelPayment', { transactionId: made.id, reason: 'test' }).success, true);
  assert.equal(w.open().data.children[0].fees.due, 8000, 'a cancelled receipt brings the dues back'); assert.match(w.list().done[0].alert, /cancelled/);
});

test('the same proof cannot be used again with another Easebuzz ID', () => {
  const w = makeWorld(), t = w.pay(w.start('9000000001', '101', 's1').url); w.form('success', t); w.form('success', { ...t, easepayid: 'EFAKE99999', phone: '9000000002' });
  assert.equal(w.tab('LinkPayments').length, 1); assert.equal(w.ack(w.list().ready[0]).success, true);
  w.form('success', { ...t, easepayid: 'EFAKE99998' }); assert.equal(w.list().ready.length + w.list().unmatched.length, 0);
});

test('forged, changed and failed replies never count', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'), bad = w.pay(a.url, { status: 'failure' });
  assert.match(w.form('failure', { ...bad, hash: 'x' }).body, /Payment failed/); assert.ok(w.open().data.children[0].open, 'an unsigned "failed" changes nothing');
  w.form('success', { ...bad, status: 'success' }); w.form('webhook', { ...bad, status: 'success' }); w.form('success', { ...w.pay(a.url), amount: '18000.0' });
  assert.deepEqual([w.tab('LinkPayments').length, w.list().ready.length, w.list().claims.length], [0, 0, 0]);
  assert.match(w.form('failure', bad).body, /Raise dispute/); assert.equal(w.open().data.children[0].payments[0].state, 'FAILED'); assert.equal(w.open().data.children[0].fees.due, 8000);
  assert.equal(/<script>/.test(w.form('success', { ...bad, easepayid: '<script>' }).body), false);
});

test('a different amount typed on the payment page: the real amount is used, never more than the balance', () => {
  const w = makeWorld(); w.form('success', w.pay(w.start('9000000001', '101', 's1').url, { amount: '3000.0' }));
  let p = w.list().ready[0]; assert.deepEqual([p.amount, p.asked], [3000, 8000]); assert.equal(w.open().data.children[0].fees.due, 5000);
  assert.equal(w.ack(p).success, true); assert.equal(w.balance('s1'), 15000);
  const n = w.tab('Transactions').length; w.form('success', w.pay(w.start('9000000001', '101', 's1').url, { amount: '50000.0' })); p = w.list().ready[0];
  assert.match(w.ack(p).error, /Management must decide/); assert.equal(w.tab('Transactions').length, n); assert.equal(w.list().ready[0].state, 'READY');
});

test('unclear payments wait until the office chooses the student', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1');
  w.form('success', w.pay(a.url, { firstname: 'my son fees' })); w.form('success', w.pay(a.url, { firstname: 'Walk in', phone: '9333333333', amount: '700.0' })); w.form('webhook', w.pay(a.url, { firstname: 'Other school', phone: '9444444444' }));
  const l = w.list(); assert.deepEqual([l.unmatched.length, l.ready.length], [2, 0], 'another school\'s payment is not kept');
  const one = l.unmatched.find((p) => p.amount === 8000), two = l.unmatched.find((p) => p.amount === 700);
  assert.match(w.ack(one).error, /not ready/); assert.equal(w.office('linkStudent', { admission: '9999' }).success, false);
  assert.equal(w.office('linkAssign', { id: one.id, studentId: w.office('linkStudent', { admission: '101' }).data.id }).success, true);
  assert.equal(w.ack(w.list().ready[0]).success, true); assert.equal(w.office('linkClose', { id: two.id, why: 'Paid for another school' }).success, true);
  assert.deepEqual([w.list().unmatched.length, w.list().closed.length], [0, 1]);
});

test('one link paid twice, and the same amount twice, both need a second look', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'); w.form('success', w.pay(a.url)); w.form('success', w.pay(a.url));
  const l = w.list(); assert.deepEqual([l.ready.length, l.unmatched.length], [1, 1]); assert.match(l.unmatched[0].reason, /already paid once/);
  assert.equal(w.ack(l.ready[0]).askTwice, true); assert.equal(w.ack(l.ready[0], { bothReal: true }).success, true);
});

test('cash collected at the counter in between: money still goes to the right fees', () => {
  const w = makeWorld(); w.form('success', w.pay(w.start('9000000001', '101', 's1').url));
  assert.equal(w.office('recordPayment', { transaction: { id: 'cash1', studentId: 's1', studentName: 'Aarav Sample', amount: 3000, paymentMode: 'Cash', date: istDay() + ' 09:00', allocations: [{ installmentId: 's1-1', allocatedAmount: 3000 }] } }).success, true);
  assert.equal(w.ack(w.list().ready[0]).success, true); assert.equal(w.balance('s1'), 7000);
});

test('a save that stops in the middle: pressing again gives one receipt', () => {
  const w = makeWorld(), n = w.tab('Transactions').length; w.form('success', w.pay(w.start('9000000001', '101', 's1').url));
  const p = w.list().ready[0], real = w.app.context.logAudit; w.app.context.logAudit = () => { throw new Error('Google stopped'); };
  assert.match(w.ack(p).error, /Press the button again/); w.app.context.logAudit = real;
  assert.equal(w.list().ready[0].state, 'RECEIPT_STARTED'); assert.equal(w.ack(p).success, true); assert.equal(w.tab('Transactions').length, n + 1); assert.equal(w.balance('s1'), 10000);
});

test('without the Easebuzz key a dispute still works', () => {
  const w = makeWorld({ keys: false }), a = w.start('9000000001', '101', 's1'); assert.deepEqual(w.pending(), []); assert.equal(w.dispute(a).success, true);
  assert.equal(w.office('linkClose', { ref: a.ref, why: 'Not on Easebuzz' }).success, true); assert.equal(w.list().missed[0].ref, a.ref); assert.equal(w.open().data.children[0].payments[0].state, 'NOT_FOUND'); assert.equal(w.dispute(a).success, false);
});

test('only a Kakatiya sign-in opens the office part, and links cannot change anything', () => {
  const w = makeWorld(), sg = w.send({ action: 'login', schoolId: 'SRI_GAYATRI', pin: '1003' }).data.sessionToken;
  for (const action of ['linkList', 'linkStudent', 'linkCheck', 'linkAssign', 'linkClose', 'linkReceived', 'linkAcknowledge', 'linkSettings']) {
    assert.equal(w.send({ action }).authRequired, true); assert.equal(w.send({ action, sessionToken: sg }).authRequired, true);
    assert.equal(w.send({ action, schoolId: 'SRI_GAYATRI', sessionToken: sg }).success, false);
    assert.equal(JSON.parse(w.app.context.doGet({ parameter: { action, sessionToken: w.boss } }).getContent()).success, false);
  }
  assert.equal(w.send({ action: 'constructor' }).authRequired, true);
});

test('zeros, dates and odd text survive the sheet', () => {
  const w = makeWorld(), t = w.pay(w.start('9000000001', '101', 's1').url, { firstname: '=HYPERLINK("x")<script>', bank_ref_num: '00012345' }); w.form('success', t);
  const row = w.tab('LinkPayments')[0]; assert.equal(typeof row.paidAt, 'string'); assert.equal(row.bankRef, '00012345'); assert.equal(/^=|</.test(row.payerName), false);
});

test('Sri Gayatri: its own codes, tabs, switch and receipts; the principal makes the receipt', () => {
  const w = makeWorld({ school: 'SRI_GAYATRI', on: false });
  assert.equal(w.open().closed, true, 'starts closed'); assert.equal(w.office('linkSettings', { on: true }).success, false, 'not the principal');
  assert.match(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss).error, /one key/); assert.equal(w.office('linkSettings', { on: true }, w.boss).data.on, true);
  assert.equal(w.send({ action: 'findChildren', schoolId: 'KAKATIYA', phone: '9000000001' }).closed, true, 'Kakatiya has its own switch');
  const a = w.start('9000000001', '', 's1'); assert.match(a.ref, /^SGS[2-9A-HJ-NP-Z]{6}$/); assert.equal(w.app.book.getSheetByName('LinkAttempts'), null, 'nothing in the Kakatiya tabs');
  assert.equal(w.pending()[0].ref, a.ref); assert.equal(w.send({ action: 'linkPending', schoolId: 'KAKATIYA', accessToken: LINK }).data.ask.length, 0);
  const t = w.locked(a), page = w.form('success', t).body; assert.match(page, /Sri Gayatri School/); assert.match(page, /pay\/\?school=gayatri/); assert.doesNotMatch(page, /Kakatiya/); w.form('webhook', t);
  const p = w.list().ready; assert.equal(p.length, 1); assert.match(w.list().portal, /school=gayatri$/); assert.equal(w.tab('Transactions').length, 1, 'no automatic receipt');
  const made = w.ack(p[0]).data; assert.equal(w.ack(p[0]).data.receiptNo, made.receiptNo); assert.match(made.receiptNo, /^SGS-/); assert.equal(w.tab('Transactions').length, 2); assert.equal(w.balance('s1'), 10000);
  assert.deepEqual([made.transaction.paymentMode, made.transaction.collectedBy, made.transaction.referenceNo], ['Link Payment', 'Principal', t.easepayid]);
  assert.equal((w.tab('FinanceEntries') || []).filter((e) => e.entryType === 'SCHOOL_HANDOVER').length, 0, 'money in the Easebuzz bank account is not written as given to an investor');
  assert.equal(w.open().data.children[0].payments[0].state, 'RECEIPT');
  const view = w.send({ action: 'login', pin: '1004' }).data.sessionToken; assert.equal(w.office('linkList', {}, view).success, false, 'the view-only sign-in stays out');
});

test('Sri Gayatri: answers from Easebuzz, and a session of one school is no use in the other', () => {
  const w = makeWorld({ school: 'SRI_GAYATRI' }), a = w.start('9000000001', '', 's1');
  assert.equal(w.answers([{ ref: a.ref, found: true, txnid: a.ref, status: 'success', amount: '8000.0', easepayid: 'E26SGS1', mode: 'UPI', bank_ref_num: '012345678901' }]).states[a.ref], 'RECEIVED');
  assert.equal(w.ack(w.list().ready[0]).data.transaction.remarks, 'Easebuzz ID E26SGS1, UTR 012345678901');
  w.app.context.PropertiesService.getScriptProperties().setProperty('LINKPAY_ON', 'yes');
  assert.equal(w.send({ action: 'startPayment', schoolId: 'KAKATIYA', session: a.session, studentId: 's1', kind: 'DUE', amount: 8000 }).again, true);
});

// ---- Accounts Dept
function makeMoney(school = 'KAKATIYA') {
  const w = makeWorld({ school }), sg = school === 'SRI_GAYATRI', add = (name, items) => { const s = w.app.book.getSheetByName((sg ? 'SG_' : '') + name), heads = s.rows[0]; items.forEach((i) => s.appendRow(heads.map((h) => i[h] ?? ''))); };
  const online = (id, date, amount, extra = {}) => ({ id, receiptNo: 'R-' + id, studentId: 's1', studentName: 'Aarav Sample', studentClass: 'Class 5', date, amount, paymentMode: 'UPI', isCancelled: false, ...extra });
  w.app.context.configureSchool({ schoolId: school });
  if (!sg) { w.app.context.ensureCashHandoverSheet(w.app.book); w.app.context.ensureCashExpenseSheet(w.app.book); }
  add('Transactions', [online('before', '2026-11-13 10:00', 900), online('o1', '2026-11-14 10:00', 4500), online('o2', '2026-12-08 09:05', 2000), online('n1', '2026-12-08 12:41', 5000), online('n2', '2026-12-20 10:00', 3000), online('c1', '2026-12-20 11:00', 700, { paymentMode: 'Cash' }), online('x1', '2026-12-21 10:00', 800, { isCancelled: true }), online('l1', '2026-12-22 10:00', 1500, { paymentMode: 'Link Payment', referenceNo: 'E26ONE' })]);
  if (!sg) {
    const s = w.app.book.getSheetByName('Transactions'), heads = s.rows[0]; ['cashAmount', 'onlineAmount'].forEach((h) => { if (!heads.includes(h)) heads.push(h); });
    add('Transactions', [online('p1', '2026-12-01 09:10', 5000, { paymentMode: 'Cash', cashAmount: 4500, onlineAmount: 500 })]);
    add('CashHandovers', [{ id: 'first', voucherNo: 'HND-015', date: '2026-12-08', againstDate: '2026-12-08', recipient: 'Mr. Joshi', amount: 6500, channel: 'Online', createdAt: '2026-12-08T06:47:52.571Z', isCancelled: false }]);
    add('CashExpenses', [{ id: 'g1', voucherNo: 'GAIN-007', date: '2026-12-21', paidTo: 'Parent', expenseHead: 'Miscellaneous', amount: 1000, entryType: 'GAIN', channel: 'Online', isCancelled: false }]);
  }
  w.money = (action, body = {}) => w.send({ action, accessToken: LINK, ...body }); w.look = () => w.money('moneyList').data;
  w.confirm = (ids, press = 'press-0001', total) => { const open = w.look().open; return w.money('moneyConfirm', { ids, press, total: total ?? ids.reduce((sum, id) => sum + (open.find((i) => i.id === id)?.amount || 0), 0) }); };
  w.handed = () => w.tab('CashHandovers').filter((h) => String(h.isCancelled) !== 'true').map((h) => `${h.voucherNo} ${h.channel} ${h.recipient} ${h.amount}`);
  return w;
}
const ids = (list) => list.map((i) => i.id).sort().join();

test('Accounts Dept: only Edunidhi with its key can look or confirm', () => {
  const w = makeMoney();
  for (const action of ['moneyList', 'moneyConfirm', 'moneyMissing', 'moneyPutBack']) for (const token of [{}, { accessToken: 'x'.repeat(48) }, { sessionToken: w.boss, accountsDept_: true }]) assert.match(w.send({ action, ids: ['n1'], total: 5000, press: 'press-0009', ...token }).error, /Access denied/);
  assert.match(w.office('addCashHandover', { accountsDept_: true, handover: { id: 'h', date: istDay(), amount: 10, recipient: 'Mr. Joshi', channel: 'Online' } }).error, /by itself/, 'online money is never handed over by hand');
  assert.equal(w.office('addCashHandover', { handover: { id: 'h', date: istDay(), amount: 10, recipient: 'Mr. Rajesh', channel: 'Cash' } }).success, true);
});

test('Accounts Dept: the first handover covers its receipts, everything later waits', () => {
  const w = makeMoney(), l = w.look();
  assert.equal(l.firstOk, true); assert.equal(ids(l.open), 'g1,l1,n1,n2,p1'); assert.equal(ids(l.done), 'o1,o2'); assert.equal(l.done[0].voucherNo, 'HND-015');
  assert.equal(l.open.find((i) => i.id === 'p1').amount, 500, 'only the online part of a mixed receipt');
  assert.equal(w.tab('MoneyConfirmed').length, 0, 'looking writes nothing');
});

test('Accounts Dept: confirming hands over to Mr. Joshi once, whatever is sent again', () => {
  const w = makeMoney(), a = w.confirm(['n1', 'g1', 'l1']);
  assert.equal(a.data.voucherNo, 'HND-016'); assert.equal(a.data.amount, 7500); assert.ok(a.revision > a.previousRevision, 'other screens are told');
  assert.deepEqual(w.handed(), ['HND-015 Online Mr. Joshi 6500', 'HND-016 Online Mr. Joshi 7500']);
  assert.equal(w.confirm(['n1', 'g1', 'l1'], 'press-0001', 7500).data.already, true); assert.match(w.confirm(['n1'], 'press-0002', 5000).error, /changed/); assert.match(w.confirm(['n2', 'n2'], 'press-0003', 6000).error, /changed/); assert.match(w.confirm(['n2'], 'press-0004', 2999).error, /changed/); assert.match(w.confirm(['c1'], 'press-0005', 700).error, /changed/);
  assert.equal(w.handed().length, 2); assert.equal(ids(w.look().open), 'n2,p1');
  const late = w.app.book.getSheetByName('Transactions'), row = [...late.rows.find((r) => r[0] === 'o1')]; row[0] = 'late'; late.appendRow(row);
  assert.equal(ids(w.look().open), 'late,n2,p1', 'a receipt entered late for an old day is asked for'); assert.equal(w.look().firstOk, true);
});

test('Accounts Dept: a stop before the handover leaves the money waiting', () => {
  const w = makeMoney(), real = w.app.context.addCashHandoverHandler; w.app.context.addCashHandoverHandler = () => { throw new Error('stopped'); };
  assert.equal(w.confirm(['n1']).success, false); w.app.context.addCashHandoverHandler = real;
  assert.equal(w.handed().length, 1); assert.equal(ids(w.look().open), 'g1,l1,n1,n2,p1');
  assert.equal(w.confirm(['n1'], 'press-0002').data.voucherNo, 'HND-016'); assert.equal(w.handed().length, 2);
});

test('Accounts Dept: not received, put back, a cancelled handover and a changed receipt', () => {
  const w = makeMoney(); assert.equal(w.money('moneyMissing', { id: 'n1', note: 'Not in the bank' }).data.list.open.find((i) => i.id === 'n1').said, 'Not in the bank');
  assert.equal(w.confirm(['n1', 'n2']).success, true); assert.match(w.money('moneyMissing', { id: 'n1' }).error, /changed/);
  assert.equal(w.money('moneyPutBack', { batch: 'press-0001' }).success, true); assert.deepEqual(w.handed(), ['HND-015 Online Mr. Joshi 6500']); assert.equal(ids(w.look().open), 'g1,l1,n1,n2,p1');
  assert.equal(w.money('moneyPutBack', { batch: 'HND-015' }).success, false);
  assert.equal(w.confirm(['n1', 'n2'], 'press-0002').success, true);
  const t = w.app.book.getSheetByName('Transactions'), off = t.rows[0].indexOf('isCancelled'); t.rows.find((r) => r[0] === 'n2')[off] = true;
  const gone = w.look().open.find((i) => i.id === 'n2'); assert.deepEqual([gone.state, gone.confirmed, gone.off], ['CHANGED', 3000, true]);
  assert.equal(w.office('cancelCashHandover', { handoverId: 'accounts-press-0002' }).success, true); assert.equal(w.look().open.find((i) => i.id === 'n1').state, 'WAITING');
});

test('Accounts Dept: if the first handover does not add up, nothing is confirmed', () => {
  const w = makeMoney(), t = w.app.book.getSheetByName('Transactions'); t.rows.find((r) => r[0] === 'o2')[t.rows[0].indexOf('isCancelled')] = true;
  assert.equal(w.look().firstOk, false); assert.equal(ids(w.look().done), 'o1'); assert.match(w.confirm(['n1']).error, /Management/); assert.equal(w.handed().length, 1);
});

test('Accounts Dept: Sri Gayatri shows only link payments and makes no handover', () => {
  const w = makeMoney('SRI_GAYATRI'); assert.equal(ids(w.look().open), 'l1');
  const a = w.confirm(['l1']); assert.equal(a.data.voucherNo, ''); assert.equal(ids(w.look().open), ''); assert.equal(w.tab('MoneyConfirmed').length, 1); assert.equal(w.app.book.getSheetByName('MoneyConfirmed'), null); assert.equal(w.app.book.getSheetByName('SG_CashHandovers'), null);
  assert.equal(w.money('moneyPutBack', { batch: 'press-0001' }).success, true); assert.equal(ids(w.look().open), 'l1');
});

test('the cash count of a day is kept once and shown with the books', () => {
  const w = makeMoney(), day = istDay(), count = (counted, extra = {}) => w.office('saveCashCount', { count: { date: day, counted, expected: 5171, ...extra } });
  assert.equal(count('').success, false); assert.equal(count(-1).success, false); assert.equal(count(10, { date: '2099-01-01' }).success, false);
  assert.equal(count(5170).data.count.difference, -1); assert.equal(count(5171).data.count.difference, 0);
  const saved = w.office('getBootstrapData').data.cashCounts; assert.equal(saved.length, 1); assert.deepEqual([saved[0].date, Number(saved[0].counted), saved[0].by], [day, 5171, 'STAFF']);
});

test('Accounts Dept: the first handover cancelled, all its money waits and can be confirmed afresh', () => {
  const w = makeMoney(); assert.equal(w.office('cancelCashHandover', { handoverId: 'first' }).success, true);
  const l = w.look(); assert.equal(l.firstOk, true); assert.equal(l.doneCount, 0); assert.equal(l.doneAmount, 0); assert.equal(ids(l.open), 'g1,l1,n1,n2,o1,o2,p1'); assert.deepEqual(w.handed(), []);
  assert.equal(w.confirm(['o1', 'o2']).data.voucherNo, 'HND-016'); assert.deepEqual(w.handed(), ['HND-016 Online Mr. Joshi 6500']); assert.equal(ids(w.look().open), 'g1,l1,n1,n2,p1');
  assert.equal(w.money('moneyPutBack', { batch: 'press-0001' }).success, true); assert.equal(w.look().doneCount, 0);
});
