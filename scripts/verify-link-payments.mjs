// Link payments, from the parent's page to the receipt. All records are invented
// and nothing leaves this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { googleApp } from './google-stand-in.mjs';

const sha = (kind, text) => crypto.createHash(kind).update(text).digest('hex');
const KEY = 'PRETENDKEY', SALT = 'PRETENDSALT', OWNER = 'o'.repeat(64);
const istDay = (shift = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + shift * 86400000));

function makeWorld({ keys = true, on = true } = {}) {
  const app = googleApp({
    file: fileURLToPath(new URL('../apps-script/Code.gs', import.meta.url)),
    change: (s) => { assert.doesNotMatch(s, /UrlFetchApp|ScriptApp|MailApp|DriveApp/, 'a new Google permission would stop the software'); return s.replace(/OWNER_KEY_SHA256 = '[a-f0-9]{64}'/, `OWNER_KEY_SHA256 = '${sha('sha256', OWNER)}'`); },
  });
  const send = (body) => JSON.parse(app.context.doPost({ parameter: {}, postData: { contents: JSON.stringify({ schoolId: 'KAKATIYA', ...body }) } }).getContent());
  app.context.configureSchool({ schoolId: 'KAKATIYA' }); app.context.ensureTabsExist(app.book);
  const tab = (name) => { const s = app.book.getSheetByName(name); return s ? s.rows.slice(1).map((r) => Object.fromEntries(s.rows[0].map((h, i) => [h, typeof r[i] === 'string' ? r[i].replace(/^'/, '') : r[i]]))) : []; };
  const add = (name, items) => { const s = app.book.getSheetByName(name), heads = s.rows[0]; items.forEach((i) => s.appendRow(heads.map((h) => i[h] ?? ''))); };
  const kids = [['s1', '101', 'Aarav Sample', '9000000001', '9000000009'], ['s2', '102', 'Anaya Sample', '9000000001', ''], ['s3', '103', 'Vihaan Example', '9000000002', ''], ['s5', '105', 'Left Example', '9000000004', '']];
  add('Students', kids.map(([id, rollNo, name, phone, altPhone]) => ({ id, rollNo, name, className: 'Class 5', section: 'A', phone, altPhone, isActive: id !== 's5' })));
  const dates = [-70, -20, 25, 55];
  add('Installments', kids.flatMap(([id]) => dates.map((d, i) => { const paid = i === 0 ? (id === 's3' ? 5000 : 2000) : 0; return { id: `${id}-${i + 1}`, feeStructureId: 'f' + id, studentId: id, headName: 'School Fees', installmentName: 'Part ' + (i + 1), installmentNumber: i + 1, totalInstallments: 4, amount: 5000, dueDate: istDay(d), paidAmount: paid, balanceAmount: 5000 - paid, status: paid ? 'partial' : 'unpaid' }; })));
  add('Transactions', [{ id: 'old1', receiptNo: 'KSB-2026-01028', studentId: 's1', studentName: 'Aarav Sample', date: istDay(-60) + ' 10:00', amount: 2000, paymentMode: 'Cash', isCancelled: false }]);
  assert.equal(send({ action: 'ownerControl', proof: OWNER, command: 'setPasscodes', passcodes: [{ school: 'KAKATIYA', role: 'STAFF', pin: '1001' }, { school: 'KAKATIYA', role: 'MANAGEMENT', pin: '1002' }, { school: 'SRI_GAYATRI', role: 'MANAGEMENT_EDIT', pin: '1003' }, { school: 'SRI_GAYATRI', role: 'MANAGEMENT_VIEW', pin: '1004' }, { school: 'SRI_GAYATRI', role: 'PRINCIPAL', pin: '1005' }] }).success, true);
  assert.equal(send({ action: 'ownerControl', proof: OWNER, command: 'require', required: true }).success, true);
  const w = { app, send, tab, form: (r, fields) => app.context.doPost({ parameter: { ...(r ? { r } : {}), ...fields }, postData: { contents: 'x=1' } }) };
  w.staff = send({ action: 'login', pin: '1001' }).data.sessionToken; w.boss = send({ action: 'login', pin: '1002' }).data.sessionToken;
  w.office = (action, body = {}, sessionToken = w.staff) => send({ action, sessionToken, ...body });
  w.open = (phone = '9000000001') => send({ action: 'findChildren', phone });
  w.start = (phone, _admission, studentId, kind = 'DUE') => { const f = w.open(phone).data, c = f.children.find((x) => x.id === studentId); return { session: f.session, ...send({ action: 'startPayment', session: f.session, studentId, kind, amount: kind === 'DUE' ? c.fees.due : c.fees.year }).data }; };
  w.sign = (t) => sha('sha512', [SALT, t.status, '', '', '', '', '', '', '', '', '', t.udf1 || '', t.email, t.firstname, t.productinfo, t.amount, t.txnid, t.key].join('|'));
  let n = 0;
  w.pay = (url, change = {}) => { const q = new URL(url).searchParams; n++; const t = { key: KEY, txnid: 'TXN' + n + 'ABC', easepayid: 'E26TEST000' + n, firstname: q.get('student_name'), phone: q.get('mobile_number'), amount: Number(q.get('fee_amount')).toFixed(1), status: 'success', email: 'a@b.c', productinfo: 'Fees', mode: 'UPI', bank_ref_num: '99990000' + n, addedon: istDay() + ' 00:01:00', ...change }; return { ...t, hash: w.sign(t) }; };
  // Easebuzz takes the locked form only when our signature is right, and sends the same fields back.
  w.locked = (a, change = {}) => { const f = a.form.fields; assert.equal(f.hash, sha('sha512', [f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, f.udf1, ...Array(9).fill(''), SALT].join('|')), 'signed'); n++; const t = { key: f.key, txnid: f.txnid, udf1: f.udf1, easepayid: 'E26LOCK000' + n, firstname: f.firstname, phone: f.phone, amount: f.amount, status: 'success', email: f.email, productinfo: f.productinfo, mode: 'UPI', bank_ref_num: '88880000' + n, addedon: istDay() + ' 00:01:00', ...change }; return { ...t, hash: w.sign(t) }; };
  w.ack = (p, extra = {}) => w.office('linkAcknowledge', { id: p.id, amount: p.amount, studentId: p.studentId, ...extra });
  w.balance = (id) => tab('Installments').filter((r) => r.studentId === id).reduce((sum, r) => sum + Number(r.balanceAmount), 0);
  w.list = () => w.office('linkList').data;
  if (keys) assert.equal(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss).success, true);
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
  assert.deepEqual(Object.keys(f.children[0]).sort(), ['cls', 'fees', 'id', 'name', 'open', 'waitingSince']); assert.equal(/"(101|102)"|9000000009/.test(JSON.stringify(f)), false, 'no admission number, no other number');
  assert.equal(w.open('9000000004').success, false, 'a child who left is not shown'); assert.equal(w.open('12345').success, false);
  assert.equal(w.send({ action: 'findChildren', schoolId: 'SRI_GAYATRI', phone: '9000000002' }).authRequired, true, 'Kakatiya only');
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
  const b = w.start('9000000001', '101', 's2'); w.form('failure', w.locked(b, { status: 'userCancelled' })); assert.equal(w.open().data.children[1].open, null, 'not asked again after a cancelled try');
  const forged = { ...w.locked(w.start('9000000001', '101', 's2')), amount: '18000.00' }; w.form('success', forged); assert.equal(w.list().ready.length, 0); assert.equal(w.list().claims.length, 1);
});

test('without the key there is no locked form', () => { const w = makeWorld({ keys: false }), a = w.start('9000000001', '101', 's1'); assert.equal(a.form, null); assert.match(a.url, /^https:\/\/smartpay/); });

test('a working key is locked, so nobody can point the page to another account', () => {
  const w = makeWorld(); assert.equal(w.list().locked, false); assert.equal(w.office('linkSettings', { key: KEY, salt: SALT }, w.boss).success, true, 'still open before the first payment');
  w.form('success', w.locked(w.start('9000000001', '101', 's1'))); assert.equal(w.list().locked, true);
  assert.match(w.office('linkSettings', { key: 'OTHERKEY1', salt: 'OTHERSALT1' }, w.boss).error, /locked/); assert.equal(w.start('9000000001', '101', 's2').form.fields.key, KEY);
  assert.equal(w.office('linkSettings', { on: false }, w.boss).success, true, 'the switch still works');
});

test('Money received: one press checks and makes one receipt, and a later proof joins it', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'), t = w.locked(a), n = w.tab('Transactions').length;
  w.send({ action: 'claimPaid', session: a.session, ref: a.ref }); const c = w.list().claims[0]; assert.deepEqual([c.name, c.amount, c.ref], ['Aarav Sample', 8000, a.ref]);
  const other = w.open('9000000009').data; assert.equal(other.children[0].open.claimed, true, 'the other parent sees it too'); assert.ok(other.children[0].open.claimedAt);
  assert.match(w.send({ action: 'startPayment', session: other.session, studentId: 's1', kind: 'DUE', amount: 8000 }).error, /do not pay again/);
  const press = (extra = {}) => w.office('linkReceived', { ref: a.ref, amount: 8000, sawSuccess: true, ...extra });
  assert.equal(press({ sawSuccess: false }).success, false); assert.equal(press({ amount: 900000 }).success, false); assert.equal(w.tab('Transactions').length, n);
  const w2 = makeWorld(), a2 = w2.start('9000000001', '101', 's1'), t2 = w2.locked(a2); w2.send({ action: 'claimPaid', session: a2.session, ref: a2.ref });
  const go = () => w2.office('linkReceived', { ref: a2.ref, amount: 8000, sawSuccess: true }), first = go(); assert.equal(first.success, true); assert.equal(go().data.receiptNo, first.data.receiptNo);
  w2.form('success', t2); w2.form('webhook', t2); assert.equal(w2.tab('LinkPayments').length, 1, 'joined, not kept twice'); assert.equal(w2.tab('LinkPayments')[0].easepayid, t2.easepayid);
  assert.equal(w2.tab('Transactions').length, n + 1); assert.equal(w2.balance('s1'), 10000); assert.deepEqual([w2.list().ready.length, w2.list().claims.length, w2.list().unmatched.length], [0, 0, 0]);
  assert.ok(t);
});

test('Easebuzz proves it before the parent presses Yes: nothing is left to check', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1'); w.form('webhook', w.locked(a)); assert.equal(w.send({ action: 'claimPaid', session: a.session, ref: a.ref }).success, true);
  assert.deepEqual([w.list().ready.length, w.list().claims.length], [1, 0]); assert.equal(w.open().data.children[0].open, null);
});

test('full journey: paid, proven, waits for the office, one receipt, fees go down', () => {
  const w = makeWorld(), t = w.pay(w.start('9000000001', '101', 's1').url), before = w.tab('Transactions').length;
  assert.match(w.form('success', t).body, /Payment received/); w.form('webhook', t); w.form('success', t); w.form('', t);
  assert.equal(w.tab('LinkPayments').length, 1, 'told four times, kept once'); assert.equal(w.tab('Transactions').length, before, 'no automatic receipt');
  assert.deepEqual(w.open().data.children[0].fees, { due: 0, year: 10000, waiting: 8000 }, 'not asked to pay again while waiting');
  const p = w.list().ready[0]; assert.deepEqual([p.name, p.admission, p.phone, p.amount, p.easepayid, p.verification], ['Aarav Sample', '101', '9000000001', 8000, t.easepayid, 'EASEBUZZ']);
  const r = w.ack(p); assert.equal(r.data.receiptNo, `KSB-${istDay().slice(0, 4)}-01029`); assert.equal(w.ack(p).data.receiptNo, r.data.receiptNo);
  assert.equal(w.tab('Transactions').length, before + 1); assert.equal(w.balance('s1'), 10000);
  const made = w.tab('Transactions').at(-1); assert.deepEqual([made.studentId, made.amount, made.paymentMode, String(made.referenceNo), made.id, made.collectedBy], ['s1', 8000, 'Link Payment', '00001', 'easebuzz_' + t.txnid, 'Accountant']);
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
  assert.match(w.form('failure', bad).body, /not completed/);
  assert.match(w.form('success', { ...bad, status: 'success' }).body, /We are checking/); w.form('webhook', { ...bad, status: 'success' });
  const real = w.pay(a.url); w.form('success', { ...real, amount: '18000.0' });
  const l = w.list(); assert.deepEqual([w.tab('LinkPayments').length, l.ready.length, l.claims.length], [0, 0, 1], 'it only asks the office to check');
  assert.equal(w.open().data.children[0].fees.due, 8000);
  assert.equal(/<script>/.test(w.form('success', { ...real, easepayid: '<script>' }).body), false);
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

test('without the Easebuzz key the office checks by hand, and a later proof joins the same payment', () => {
  const w = makeWorld({ keys: false }), a = w.start('9000000001', '101', 's1'), t = w.pay(a.url);
  assert.match(w.form('success', t).body, /We are checking/); w.form('webhook', t);
  const l = w.list(); assert.deepEqual([l.keys, l.ready.length, l.claims[0].note], [false, 0, t.easepayid]); assert.equal(w.open().data.children[0].open.claimed, true);
  const check = { ref: a.ref, easebuzzId: t.easepayid, amount: 8000, paidAt: istDay(-1) + 'T08:30' };
  assert.equal(w.office('linkCheck', check).success, false, 'needs the tick'); assert.equal(w.office('linkCheck', { ...check, sawSuccess: true }).success, true); assert.equal(w.office('linkCheck', { ...check, sawSuccess: true }).success, false);
  w.office('linkSettings', { key: KEY, salt: SALT }, w.boss); w.form('success', t);
  assert.equal(w.tab('LinkPayments').length, 1); assert.equal(w.list().ready[0].verification, 'EASEBUZZ'); assert.equal(w.ack(w.list().ready[0]).success, true); assert.equal(w.balance('s1'), 10000);
});

test('the parent presses Yes or No, and the office can say it was not found', () => {
  const w = makeWorld(), a = w.start('9000000001', '101', 's1');
  assert.equal(w.send({ action: 'claimPaid', session: a.session, ref: a.ref }).success, true); assert.equal(w.send({ action: 'notPaid', session: a.session, ref: a.ref }).success, false);
  assert.equal(w.list().claims.length, 1); assert.equal(w.office('linkClose', { ref: a.ref, why: 'Not on Easebuzz' }).success, true); assert.equal(w.list().missed[0].ref, a.ref); assert.equal(w.open().data.children[0].open, null);
  const b = w.start('9000000002', '103', 's3'); assert.equal(w.send({ action: 'notPaid', session: a.session, ref: b.ref }).success, false, 'another family'); assert.equal(w.send({ action: 'notPaid', session: b.session, ref: b.ref }).success, true);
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
