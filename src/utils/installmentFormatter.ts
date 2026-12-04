import { formatDateOnly, getKolkataToday, parseDateOnly } from './dateUtils';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const OLD_FEE_MONTHS: Record<number, string> = {
  1: 'FEBRUARY',
  2: 'MARCH',
  3: 'APRIL',
};

export function normalizeFeeHead(headName = ''): string {
  const value = headName.toLowerCase();
  if (/(school|tuition|academic)/.test(value)) return 'School Fees';
  if (/(transport|bus|van)/.test(value)) return 'Transport';
  if (/(old|previous|arrear|carryover)/.test(value)) return 'Old Fees';
  if (/(book|stationery)/.test(value)) return 'Books';
  if (/(dress|uniform)/.test(value)) return 'Uniform';
  return headName.trim() || 'Fees';
}

const ACADEMIC_MONTH_ORDER = new Map<number, number>([
  [6, 1],
  [7, 2],
  [8, 3],
  [9, 4],
  [10, 5],
  [11, 6],
  [12, 7],
  [1, 8],
  [2, 9],
  [3, 10],
  [4, 11],
]);

export function getOfficialInstallmentOrder(item: {
  headName?: string;
  installmentNumber?: number;
  totalInstallments?: number;
  dueDate?: string;
}): number {
  const head = normalizeFeeHead(item.headName || '');
  const parsed = parseDateOnly(item.dueDate);
  const month = parsed?.month || 0;
  const installmentNumber = Number(item.installmentNumber || 0);

  if (head === 'Books') return 0;
  if (head.toLowerCase() === 'annual day fees') return 115;
  if (head === 'Transport') {
    const transportOrder: Record<number, number> = { 6: 10, 7: 30, 8: 50, 9: 70, 10: 90, 11: 110, 12: 130, 1: 150, 2: 160, 3: 170 };
    return transportOrder[month] ?? 900;
  }
  if (head === 'School Fees') {
    const schoolOrder: Record<number, number> = { 7: 20, 8: 40, 9: 60, 10: 80, 11: 100, 12: 120, 1: 140 };
    return schoolOrder[month] ?? 890;
  }
  if (head === 'Old Fees') return 1000 + installmentNumber;
  const monthOrder = ACADEMIC_MONTH_ORDER.get(month) || 99;
  return monthOrder * 20 + 9;
}

export function compareOfficialInstallmentOrder(a: {
  headName?: string;
  installmentNumber?: number;
  totalInstallments?: number;
  dueDate?: string;
}, b: {
  headName?: string;
  installmentNumber?: number;
  totalInstallments?: number;
  dueDate?: string;
}): number {
  const orderDiff = getOfficialInstallmentOrder(a) - getOfficialInstallmentOrder(b);
  if (orderDiff) return orderDiff;
  const dateDiff = String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  if (dateDiff) return dateDiff;
  return Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0);
}

export function getInstallmentDisplayName(
  headName: string,
  installmentNumber: number,
  totalInstallments?: number,
  dueDate?: string,
): string {
  const head = normalizeFeeHead(headName);
  if (head === 'Books') return 'BOOKS DUE';
  if (head === 'Old Fees') {
    const safeInstallmentNumber = Math.min(3, Math.max(1, Number(installmentNumber || 1)));
    return `OLD FEES – ${OLD_FEE_MONTHS[safeInstallmentNumber]} INSTALMENT ${safeInstallmentNumber}/3`;
  }
  const parsed = parseDateOnly(dueDate);
  const month = parsed ? MONTHS[parsed.month - 1] : '';
  const count = totalInstallments || ({ 'School Fees': 7, Transport: 10, 'Old Fees': 3 }[head]);
  const sequence = count ? `${installmentNumber}/${count}` : String(installmentNumber);
  return `${head.toUpperCase()}${month ? ` – ${month.toUpperCase()}` : ''} INSTALMENT ${sequence}`;
}

export function formatWhatsAppReminderMessage(
  student: { name: string; className: string },
  summary: { installments?: any[]; totalDue?: number },
  schoolProfile: { schoolName?: string },
  asOfDate: string = getKolkataToday(),
  permissionDate?: string,
  actionTier?: 'ACTION_REQUIRED' | 'PERMISSION_SLIP' | 'ID_CARD',
): { message: string; totalSum: number; totalBalance: number; hasDue: boolean } {
  const schoolName = (schoolProfile?.schoolName || 'Kakatiya School, Boduppal')
    .replace(/Kakatiya School\s+Boduppal/i, 'Kakatiya School, Boduppal');
  const studentClass = student.className.startsWith('Class') ? student.className : `Class ${student.className}`;
  const allInstallments = summary.installments || [];
  const dueInstallments = allInstallments
    .filter((item) => Number(item.balanceAmount) > 0 && item.status !== 'paid' && item.dueDate <= asOfDate)
    .sort(compareOfficialInstallmentOrder);

  if (!dueInstallments.length) return { message: '', totalSum: 0, totalBalance: 0, hasDue: false };

  const totalSum = dueInstallments.reduce((sum, item) => sum + Number(item.balanceAmount || 0), 0);
  const totalBalance = Math.max(0, Number(summary.totalDue ?? allInstallments.reduce((sum, item) => sum + Number(item.balanceAmount || 0), 0)));
  const rupee = '\u20B9';
  const lines = dueInstallments.map((item) =>
    `- *${getInstallmentDisplayName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate)}:* ${rupee}${Number(item.balanceAmount).toLocaleString('en-IN')}`
  );
  const nextDueDate = allInstallments
    .filter((item) => Number(item.balanceAmount) > 0 && item.status !== 'paid' && item.dueDate > asOfDate)
    .map((item) => String(item.dueDate))
    .sort()[0];
  const permissionLine = permissionDate
    ? `Permission date recorded by the school: ${formatDateOnly(permissionDate)}.`
    : '';
  const closingLine = permissionDate
    ? `Kindly clear the pending fees by ${formatDateOnly(permissionDate)}.`
    : actionTier === 'ACTION_REQUIRED'
      ? 'Please contact the school office as soon as possible about the pending fees.'
      : nextDueDate
        ? `Kindly clear the pending fees by ${formatDateOnly(nextDueDate)}.`
        : 'Please contact the school office to discuss the pending fees.';
  const message = `Dear Parent, reminder from *${schoolName}* regarding fee payment for *${student.name.toUpperCase()} (${studentClass})*.

Your *total pending balance is ${rupee}${totalBalance.toLocaleString('en-IN')}*.
Amount overdue till ${formatDateOnly(asOfDate)}: *${rupee}${totalSum.toLocaleString('en-IN')}*.

${lines.join('\n')}

${permissionLine ? `${permissionLine}\n` : ''}${closingLine} *Thank you.*`;
  return { message, totalSum, totalBalance, hasDue: true };
}
export function normalizePhoneNumber(phone?: string): string {
  const cleaned = (phone || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(cleaned)) return `91${cleaned}`;
  if (/^91[6-9]\d{9}$/.test(cleaned)) return cleaned;
  return '';
}

export function toSmsText(message: string): string {
  return message.replace(/\*/g, '').trim();
}

export function getSmsHref(phone: string | undefined, message: string): string | null {
  const phoneNumber = normalizePhoneNumber(phone);
  if (!phoneNumber) return null;
  return `sms:+${phoneNumber}?body=${encodeURIComponent(toSmsText(message))}`;
}
