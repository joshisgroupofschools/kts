import type * as XLSXTypes from 'xlsx';
import type {
  GayatriBooksCollection,
  GayatriFinanceEntry,
  GayatriForecast,
  GayatriStudentOpening,
  GayatriStudentReceiptReference,
} from '../types/sriGayatriFinance';

export interface GayatriImportPayload {
  openingAsOf: string;
  studentOpening: GayatriStudentOpening[];
  studentReceiptReferences: GayatriStudentReceiptReference[];
  booksCollections: GayatriBooksCollection[];
  entries: GayatriFinanceEntry[];
  forecasts: GayatriForecast[];
  warnings: string[];
  sourceName: string;
  sourceHash: string;
}

export interface GayatriAccountImport {
  entries: GayatriFinanceEntry[];
  forecasts: GayatriForecast[];
  warnings: string[];
  investorCollectionsTaken: Partial<Record<'Jagadish' | 'Rajesh' | 'Jaipal', number>>;
  sourceName: string;
  sourceHash: string;
  statedExpectedCollections?: number;
  statedTotalInvestment?: number;
}

export interface GayatriBooksImportMatchReport {
  exactMatches: number;
  amountConflicts: Array<{ receiptReference: string; incoming: number; existing: number }>;
  newReceipts: number;
  duplicateExistingReceipts: number;
  unmatchedExistingCount: number;
  unmatchedExistingAmount: number;
}

export function compareGayatriBooksImport(incoming: GayatriBooksCollection[], existing: GayatriBooksCollection[]): GayatriBooksImportMatchReport {
  const byReceipt = new Map<string, GayatriBooksCollection[]>();
  existing.forEach((row) => {
    const key = String(row.receiptReference || '').trim().toLowerCase();
    if (!key) return;
    byReceipt.set(key, [...(byReceipt.get(key) || []), row]);
  });
  let exactMatches = 0;
  let newReceipts = 0;
  let duplicateExistingReceipts = 0;
  const amountConflicts: GayatriBooksImportMatchReport['amountConflicts'] = [];
  incoming.forEach((row) => {
    const matches = byReceipt.get(String(row.receiptReference || '').trim().toLowerCase()) || [];
    if (!matches.length) { newReceipts += 1; return; }
    if (matches.length > 1) duplicateExistingReceipts += 1;
    const incomingTotal = Number(row.cashPaid || 0) + Number(row.onlinePaid || 0);
    const existingTotal = matches.reduce((sum, match) => sum + Number(match.cashPaid || 0) + Number(match.onlinePaid || 0), 0);
    const incomingCash = Number(row.cashPaid || 0);
    const incomingOnline = Number(row.onlinePaid || 0);
    const splitMatches = matches.length === 1 && incomingCash === Number(matches[0].cashPaid || 0) && incomingOnline === Number(matches[0].onlinePaid || 0);
    if (splitMatches) exactMatches += 1;
    else amountConflicts.push({ receiptReference: String(row.receiptReference || ''), incoming: incomingTotal, existing: existingTotal });
  });
  const incomingReceipts = new Set(incoming.map((row) => String(row.receiptReference || '').trim().toLowerCase()).filter(Boolean));
  const unmatchedExisting = existing.filter((row) => {
    const key = String(row.receiptReference || '').trim().toLowerCase();
    return !!key && !incomingReceipts.has(key);
  });
  return {
    exactMatches,
    amountConflicts,
    newReceipts,
    duplicateExistingReceipts,
    unmatchedExistingCount: unmatchedExisting.length,
    unmatchedExistingAmount: unmatchedExisting.reduce((sum, row) => sum + Number(row.cashPaid || 0) + Number(row.onlinePaid || 0), 0),
  };
}

const n = (value: unknown) => {
  if (typeof value === 'number') return value;
  const parsed = Number(String(value ?? '').replace(/[₹,\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const clean = (value: unknown) => String(value ?? '').trim();

export async function hashSourceBytes(bytes: Uint8Array) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('This browser cannot verify the selected file. Open the app in a secure, up-to-date browser.');
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hashSourceText(text: string) {
  return hashSourceBytes(new TextEncoder().encode(text));
}

function getTableRows(book: XLSXTypes.WorkBook, sheetName: string, firstHeader: string, xlsx: typeof import('xlsx')) {
  const sheet = book.Sheets[sheetName];
  if (!sheet) throw new Error(`The workbook is missing the “${sheetName}” sheet.`);
  const rows = xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { header: 1, raw: true, defval: '' }) as unknown as unknown[][];
  const headerIndex = rows.findIndex((row) => clean(row[0]).toLowerCase() === firstHeader.toLowerCase());
  if (headerIndex < 0) throw new Error(`Could not find the ${firstHeader} heading in “${sheetName}”.`);
  const headers = (rows[headerIndex] || []).map((cell) => clean(cell));
  return rows.slice(headerIndex + 1).map((row, rowIndex): Record<string, unknown> & { __rowNumber: number } => ({
    ...Object.fromEntries(headers.map((header, index) => [header, row[index]])),
    __rowNumber: headerIndex + rowIndex + 2,
  }));
}

function excelDate(value: unknown) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return '';
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  }
  const text = clean(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const localDate = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\.?$/);
  if (localDate) {
    const year = Number(localDate[3]) < 100 ? 2000 + Number(localDate[3]) : Number(localDate[3]);
    return `${year}-${String(Number(localDate[2])).padStart(2, '0')}-${String(Number(localDate[1])).padStart(2, '0')}`;
  }
  return '';
}

export async function parseGayatriOpeningWorkbook(file: File): Promise<GayatriImportPayload> {
  const XLSX = await import('xlsx');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const book = XLSX.read(bytes, { type: 'array', cellDates: false });
  const studentSheet = book.Sheets['Student Fee Balances'] ? 'Student Fee Balances' : 'SCHOOL FEES';
  const bookSheet = book.Sheets['Books and Dress'] ? 'Books and Dress' : 'BOOKS AND DRESS';
  const expenseSheet = book.Sheets['Expense Register'] ? 'Expense Register' : 'EXPENSES';
  const studentRows = getTableRows(book, studentSheet, studentSheet === 'SCHOOL FEES' ? 'S.NO' : 'S.No', XLSX);
  const booksRows = getTableRows(book, bookSheet, bookSheet === 'BOOKS AND DRESS' ? 'R.NO' : 'Source Row', XLSX);
  const expenseRows = getTableRows(book, expenseSheet, expenseSheet === 'EXPENSES' ? 'NO' : 'Date', XLSX);
  const warnings: string[] = [];

  const studentOpening: GayatriStudentOpening[] = studentRows
    .filter((row) => clean(row['Student Name'] ?? row['STUDENT NAME']))
    .map((row, index) => {
      const serial = clean(row['S.No'] ?? row['S.NO']) || String(index + 1);
      const activeStatus = clean(row.Status ?? row.Column1);
      return {
        id: `SG-OPEN-STUDENT-${serial}`,
        sourceKey: `SG-OPEN-2026-12-08:STUDENT:${serial}`,
        sourceRef: `Student Fee Balances row ${serial}`,
        studentName: clean(row['Student Name'] ?? row['STUDENT NAME']),
        className: clean(row.Class ?? row.CLASS),
        isActive: !/cancel/i.test(activeStatus),
        committedFees: n(row['Committed Fees'] ?? row['COMMITTED FEES']),
        cashPaid: n(row['Cash Paid'] ?? row['CASH PAID']),
        onlinePaid: n(row['Online Paid'] ?? row['ONLINE PAID']),
        totalPaid: n(row['Total Paid (source)'] ?? row['TOTAL PAID']),
        remarks: clean(row.Check),
      };
    });

  const studentReceiptReferences: GayatriStudentReceiptReference[] = studentRows
    .filter((row) => clean(row['Student Name'] ?? row['STUDENT NAME']))
    .map((row, index) => {
      const serial = clean(row['S.No'] ?? row['S.NO']) || String(index + 1);
      return {
        id: `SG-OPEN-RECEIPTS-${serial}`,
        studentId: `SG-OPEN-STUDENT-${serial}`,
        sourceKey: `SG-OPEN-2026-12-08:STUDENT:${serial}`,
        receiptNumbers: clean(row['Receipt No.'] ?? row['RECIEPT NO'] ?? row['RECEIPT NO']),
        paymentDates: clean(row.Date ?? row.DATE),
        sourceRef: `Student Fee Balances row ${serial}`,
      };
    });

  const booksCollections: GayatriBooksCollection[] = booksRows
    .filter((row) => clean(row['Receipt No.'] ?? row['R.NO']) && n(row['Cash'] ?? row.CASH) + n(row['Online / UPI'] ?? row.UPI) > 0)
    .map((row) => {
      const receipt = clean(row['Receipt No.'] ?? row['R.NO']);
      const sourceRow = clean(row['Source Row'] ?? row.__rowNumber);
      return {
        id: `SG-BOOK-${sourceRow}-${receipt}`,
        sourceKey: `SG-OPEN-2026-12-08:BOOK:${sourceRow}:${receipt}`,
        sourceRef: `Books and Dress source row ${sourceRow}`,
        receiptReference: receipt,
        cashPaid: n(row.Cash ?? row.CASH),
        onlinePaid: n(row['Online / UPI'] ?? row.UPI),
        remarks: clean(row.Remarks),
      };
    });

  const entries: GayatriFinanceEntry[] = [];
  let excludedFalseExpense = 0;
  expenseRows.filter((row) => n(row.Amount ?? row.AMOUNT) > 0 && clean(row.Description ?? row.Column4)).forEach((row) => {
    const sourceNo = clean(row['Source No.'] ?? row.NO);
    const sourceRow = clean(row.__rowNumber);
    const date = excelDate(row.Date ?? row.DATE);
    const description = clean(row.Description ?? row.Column4);
    const payee = clean(row['Paid To / Name'] ?? row.Column8 ?? row.Column7);
    const type = clean(row.Type).toLowerCase();
    const fundingSource = clean(row['Funding Source'] ?? row.Column7).toLowerCase();
    const sourceMode = clean(row['Source Mode / Note'] ?? row.Column7);
    const amount = n(row.Amount ?? row.AMOUNT);

    // Explicitly resolved false entry. Never import it, even if a later source copy reintroduces it.
    if (sourceNo === '42' && amount === 15_000 && /2026-08-08/.test(date) && /vedhanth|vedanth/i.test(`${description} ${payee}`)) {
      excludedFalseExpense += 1;
      return;
    }

    const sourceRef = `${expenseSheet} row ${sourceRow}${sourceNo ? `, serial ${sourceNo}` : ''}; ${description}`;
    const sourceKey = `SG-OPEN-2026-12-08:EXPENSE-ROW:${sourceRow}`;
    const isJoshiTransfer = type.includes('transfer') || /cash given to vedanth sir/i.test(description);
    const isRajeshTransfer = /^RAJESH SIR$/i.test(description) && [20_000, 30_000].includes(amount);
    if (isJoshiTransfer || isRajeshTransfer) {
      entries.push({
        id: `SG-OPEN-HANDOVER-${isJoshiTransfer ? 'JOSHI' : 'RAJESH'}-${sourceRow}`,
        sourceKey,
        sourceRef,
        date,
        entryType: 'SCHOOL_HANDOVER',
        category: 'Cash handover',
        amount,
        channel: 'Cash',
        investor: isJoshiTransfer ? 'Jagadish' : 'Rajesh',
        holder: isJoshiTransfer ? 'Jagadish' : 'Rajesh',
        paidTo: isJoshiTransfer ? 'Mr. Joshi' : 'Mr. Rajesh',
        remarks: `${description}; mapped to the approved opening handover total. Original source payee: ${payee || 'not stated'}.`,
      });
      return;
    }

    const isRefund = type.includes('refund') || /refund|cancel.*admission|admn.*cancel|cancel.*amt/i.test(`${description} ${payee}`);
    entries.push({
      id: `SG-OPEN-SCHOOL-EXPENSE-${sourceRow}`,
      sourceKey,
      sourceRef,
      date,
      entryType: isRefund ? 'REFUND' : 'SCHOOL_EXPENSE',
      category: isRefund ? 'Admission refund' : (description || 'School expense'),
      amount,
      channel: 'Cash',
      paidTo: payee,
      remarks: `${sourceMode || description}${sourceMode.toLowerCase() === 'online' ? '; online vendor payment funded from school cash as clarified' : ''}`,
      needsVerification: !sourceMode || /blank|unknown|mode not stated/i.test(sourceMode),
    });
  });

  if (excludedFalseExpense) warnings.push('Excluded the false 08-Aug serial 42 ₹15,000 expense as instructed.');
  const transferRows = entries.filter((row) => row.entryType === 'SCHOOL_HANDOVER');
  const schoolExpenseTotal = entries.filter((row) => row.entryType === 'SCHOOL_EXPENSE' || row.entryType === 'REFUND').reduce((sum, row) => sum + row.amount, 0);
  if (schoolExpenseTotal !== 197_610) warnings.push(`School expense rows total ₹${schoolExpenseTotal.toLocaleString('en-IN')}; approved opening is ₹197,610. Review source mapping.`);
  if (transferRows.reduce((sum, row) => sum + row.amount, 0) !== 75_000) warnings.push('The workbook transfer rows do not total the approved ₹75,000 cash handover.');
  if (studentOpening.reduce((sum, row) => sum + (row.isActive ? row.committedFees : 0), 0) !== 1_340_740) warnings.push('Student committed fee rows do not total the approved ₹13,40,740.');
  const feesCollected = studentOpening.reduce((sum, row) => sum + row.totalPaid, 0);
  const canceledCollections = studentOpening.filter((row) => !row.isActive).reduce((sum, row) => sum + row.totalPaid, 0);
  if (feesCollected !== 861_395 || canceledCollections !== 13_200) warnings.push('Student collection rows do not reconcile to the approved ₹8,61,395 total and ₹13,200 cancelled-student collections.');
  const booksTotal = booksCollections.reduce((sum, row) => sum + row.cashPaid + row.onlinePaid, 0);
  if (booksTotal !== 152_203) warnings.push('Books and dress receipt rows do not total the approved ₹1,52,203.');

  return {
    openingAsOf: '2026-12-08',
    studentOpening,
    studentReceiptReferences,
    booksCollections,
    entries,
    forecasts: [],
    warnings,
    sourceName: file.name,
    sourceHash: await hashSourceBytes(bytes),
  };
}

export async function parseGayatriAccountsPdf(file: File): Promise<GayatriAccountImport> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const buffer = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const warnings: string[] = [];
  const entries: GayatriFinanceEntry[] = [];
  const forecasts: GayatriForecast[] = [];
  const allLines: Array<{ pageNumber: number; y: number; parts: Array<{ x: number; text: string }> }> = [];
  const investors: Array<{ name: 'Jagadish' | 'Rajesh' | 'Jaipal'; invested: number; taken: number; pageNumber: number; line: string }> = [];
  const onlineHandovers: Array<{ recipient: 'Rajesh' | 'Jaipal'; amount: number; pageNumber: number }> = [];
  let statedExpectedCollections = 0;
  let statedTotalInvestment = 0;

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const lines = new Map<number, Array<{ x: number; text: string }>>();
    for (const item of content.items as Array<any>) {
      if (!('str' in item) || !item.str.trim()) continue;
      const x = item.transform?.[4] ?? 0;
      const y = Math.round((item.transform?.[5] ?? 0) * 2) / 2;
      const bucket = lines.get(y) || [];
      bucket.push({ x, text: item.str.trim() });
      lines.set(y, bucket);
    }
    [...lines.entries()].sort((a, b) => b[0] - a[0]).forEach(([y, parts]) => {
      parts.sort((a, b) => a.x - b.x);
      allLines.push({ pageNumber, y, parts });
    });
  }

  const lineText = (parts: Array<{ x: number; text: string }>) => parts.map((part) => part.text).join(' ').replace(/\s+/g, ' ').trim();
  allLines.forEach(({ pageNumber, y, parts }) => {
    const text = lineText(parts);
    const expectedMatch = text.match(/EXPECTED COLLECTION\s+([\d,]+)/i);
    if (expectedMatch) statedExpectedCollections = n(expectedMatch[1]);
    const totalInvestmentMatch = text.match(/TOTAL INVESTMENT\s+([\d,]+)/i);
    if (totalInvestmentMatch) statedTotalInvestment = n(totalInvestmentMatch[1]);

    const investorMatch = text.match(/MR\.?\s*(JAGADISH|RAJESH|JAIPAL)\b/i);
    if (investorMatch) {
      const values = (text.match(/[\d,]+/g) || []).map(n);
      if (values.length >= 4) {
        const name = investorMatch[1][0].toUpperCase() + investorMatch[1].slice(1).toLowerCase() as 'Jagadish' | 'Rajesh' | 'Jaipal';
        const invested = values[2];
        const taken = values[3];
        investors.push({ name, invested, taken, pageNumber, line: text });
        entries.push({
          id: `SG-OPEN-INVESTMENT-${name.toUpperCase()}`,
          sourceKey: `SG-OPEN-2026-12-08:INVESTMENT:${name.toUpperCase()}`,
          sourceRef: `${file.name}, page ${pageNumber}, investor summary`,
          date: '2026-12-08', dateIsSnapshot: true, historicalSettled: true,
          entryType: 'INVESTOR_CONTRIBUTION', category: 'Historical investment opening total',
          amount: invested, channel: 'Unknown', investor: name,
          remarks: `Opening invested total from the 08-Dec-2026 account statement. The source reports an as-of total, not individual contribution dates.`,
        });
      }
    }

    const forecastMatch = text.match(/^(SALARIES|RENT|CURRENT BILL|MISCELLANOUS)\s+(.+)$/i);
    if (forecastMatch) {
      const category = /SALARIES/i.test(forecastMatch[1]) ? 'Salaries' : /RENT/i.test(forecastMatch[1]) ? 'Rent' : /CURRENT BILL/i.test(forecastMatch[1]) ? 'Electricity' : 'Miscellaneous';
      const amounts = (forecastMatch[2].match(/[\d,]+/g) || []).map(n);
      const months = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];
      if (amounts.length === months.length) months.forEach((month, index) => forecasts.push({
        id: `SG-FC-${month}-${category.toUpperCase()}`, month, category,
        description: `${category} forecast from the account statement`, amount: amounts[index], status: 'PENDING',
      }));
      else warnings.push(`Page ${pageNumber}: ${category} row did not contain all six forecast months.`);
    }

    if (/\bSHAAM\b/i.test(text)) {
      const amountMatch = text.match(/SHAAM\s+([\d,]+)/i);
      if (amountMatch) forecasts.push({ id: 'SG-FC-SCHOOL-ACQUISITION', month: '2026-12', category: 'School acquisition', description: 'Pending acquisition payment to Shaam, previous management', amount: n(amountMatch[1]), status: 'PENDING' });
    }
  });

  for (const pageNumber of [...new Set(allLines.map((line) => line.pageNumber))]) {
    const pageLines = allLines.filter((line) => line.pageNumber === pageNumber);
    const onlineIndex = pageLines.findIndex((line) => /ONLINE COLLECTED/i.test(lineText(line.parts)));
    if (onlineIndex < 0) continue;
    for (let index = onlineIndex + 1; index < pageLines.length; index += 1) {
      const line = pageLines[index];
      const text = lineText(line.parts.filter((part) => part.x < 250));
      if (/EXPENSES DONE/i.test(lineText(line.parts))) break;
      const match = text.match(/GIVEN TO MR\.?\s*(RAJESH|JAIPAL)\s+([\d,]+)/i);
      if (match) onlineHandovers.push({ recipient: match[1][0].toUpperCase() + match[1].slice(1).toLowerCase() as 'Rajesh' | 'Jaipal', amount: n(match[2]), pageNumber });
    }
  }

  const uniqueOnlineHandovers = [...new Map(onlineHandovers.map((row) => [`${row.recipient}:${row.amount}`, row])).values()];
  uniqueOnlineHandovers.forEach(({ recipient, amount, pageNumber }) => entries.push({
    id: `SG-OPEN-HANDOVER-${recipient.toUpperCase()}-ONLINE`,
    sourceKey: `SG-OPEN-2026-12-08:HANDOVER:${recipient.toUpperCase()}:ONLINE`,
    sourceRef: `${file.name}, page ${pageNumber}, online handover summary`,
    date: '2026-12-08', dateIsSnapshot: true, historicalSettled: true,
    entryType: 'SCHOOL_HANDOVER', category: 'Opening online handover', amount, channel: 'Online',
    investor: recipient, holder: recipient, paidTo: `Mr. ${recipient}`,
    remarks: `Online amount reported as already given to Mr. ${recipient}; opening total as of 08-Dec-2026. The source does not include the original handover date.`,
  }));

  const investorTotal = investors.reduce((sum, investor) => sum + investor.invested, 0);
  const forecastTotal = forecasts.filter((row) => row.category !== 'School acquisition').reduce((sum, row) => sum + row.amount, 0);
  const acquisition = forecasts.filter((row) => row.category === 'School acquisition').reduce((sum, row) => sum + row.amount, 0);
  if (investors.length !== 3 || investorTotal !== 5_071_510) warnings.push(`Account statement investor opening totals parsed to ₹${investorTotal.toLocaleString('en-IN')}; approved gross contributions are ₹50,71,510. Review before importing.`);
  if (forecasts.filter((row) => row.category !== 'School acquisition').length !== 24 || forecastTotal !== 1_322_381) warnings.push(`Account statement monthly forecast rows parsed to ₹${forecastTotal.toLocaleString('en-IN')}; expected six months from Dec to May.`);
  if (acquisition !== 2_000_000) warnings.push(`Account statement acquisition amount parsed to ₹${acquisition.toLocaleString('en-IN')}; the expected pending amount is ₹20,00,000.`);
  if (uniqueOnlineHandovers.reduce((sum, row) => sum + row.amount, 0) !== 725_828) warnings.push('Online handover rows from the Accounts PDF do not total ₹7,25,828.');
  if (!statedExpectedCollections) warnings.push('The Accounts PDF expected-collections figure could not be read.');
  if (!statedTotalInvestment) warnings.push('The Accounts PDF total-investment figure could not be read.');
  if (investors.length !== 3 || forecasts.length < 25) warnings.push('The Accounts PDF did not contain the complete investor/forecast table.');
  return {
    entries, forecasts, warnings,
    investorCollectionsTaken: Object.fromEntries(investors.map((row) => [row.name, row.taken])),
    sourceName: file.name, sourceHash: await hashSourceBytes(buffer), statedExpectedCollections, statedTotalInvestment,
  };
}

export async function parseInvestorExpensesPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const buffer = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const entries: GayatriFinanceEntry[] = [];
  const warnings: string[] = [];
  const investorByColumn: Record<string, 'Jagadish' | 'Rajesh' | 'Jaipal' | ''> = { left: '', right: '' };
  let serial = 0;

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const width = page.getViewport({ scale: 1 }).width;
    const content = await page.getTextContent();
    const lines = new Map<number, Array<{ x: number; text: string }>>();
    for (const item of content.items as Array<any>) {
      if (!('str' in item) || !item.str.trim()) continue;
      const x = item.transform?.[4] ?? 0;
      const y = Math.round((item.transform?.[5] ?? 0) * 2) / 2;
      const bucket = lines.get(y) || [];
      bucket.push({ x, text: item.str.trim() });
      lines.set(y, bucket);
    }

    const ordered = [...lines.entries()].sort((a, b) => b[0] - a[0]);
    for (const [, parts] of ordered) {
      const columns: Record<'left' | 'right', string> = { left: '', right: '' };
      parts.sort((a, b) => a.x - b.x).forEach((part) => {
        const column = part.x < width * 0.52 ? 'left' : 'right';
        columns[column] = `${columns[column]} ${part.text}`.trim();
      });

      (['left', 'right'] as const).forEach((column) => {
        const text = columns[column].replace(/\s+/g, ' ').trim();
        if (!text) return;
        if (/MR\.?\s*JAGADISH/i.test(text)) investorByColumn[column] = 'Jagadish';
        if (/MR\.?\s*RAJESH\s+ACCOUNTS/i.test(text)) investorByColumn[column] = 'Rajesh';
        if (/MR\.?\s*JAIPAL\s+ACCOUNTS/i.test(text)) investorByColumn[column] = 'Jaipal';

        const investor = investorByColumn[column];
        if (!investor || /^(MR\.|MR\s|%|GIVEN BY|EXPECTED|TOTAL|RUNNING)/i.test(text)) return;
        const amountMatch = text.match(/(?:₹\s*)?([\d,]+)\s*$/);
        if (!amountMatch) return;
        const amount = n(amountMatch[1]);
        if (!amount || [1_242_389, 2_217_045, 2_227_076].includes(amount)) return;
        let detail = text.slice(0, amountMatch.index).trim();
        const dateMatch = detail.match(/^(\d{1,2}[-/](?:\d{1,2}|[A-Za-z]{3,})(?:[-/]\d{2,4})?)\s+/);
        let date = '';
        let sourceDate = '';
        if (dateMatch) {
          const raw = dateMatch[1];
          sourceDate = raw;
          const partsDate = raw.split(/[-/]/);
          const monthLookup: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
          const day = Number(partsDate[0]);
          const month = Number(partsDate[1]) || monthLookup[partsDate[1].slice(0, 3).toLowerCase()];
          const sourceYear = Number(partsDate[2]) || 2026;
          if (day && month) date = `${String(sourceYear < 100 ? 2000 + sourceYear : sourceYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          detail = detail.slice(dateMatch[0].length).trim();
        }
        if (/^\d{1,2}-[A-Za-z]{3,}$/i.test(detail)) return;
        if (investor === 'Jaipal' && amount === 700 && /service charge/i.test(detail)) {
          warnings.push(`Page ${pageNumber}: skipped the duplicate ₹700 Jaipal service charge; approved as Rajesh-only.`);
          return;
        }
        if (/^(AMOUNT GIVEN TO RAJESH|GIVEN TO RAJESH)$/i.test(detail)) {
          if (investor === 'Rajesh') {
            warnings.push(`Page ${pageNumber}: Rajesh self-transfer “${text}” is shown as a transfer for review.`);
          }
          serial += 1;
          entries.push({
            id: `SG-PDF-TRANSFER-${pageNumber}-${serial}`,
            sourceKey: `SG-INVESTOR-PDF:${file.name}:${pageNumber}:${serial}`,
            sourceRef: `${file.name}, page ${pageNumber}`,
            date,
            entryType: 'INVESTOR_TRANSFER',
            category: 'Investor-to-investor transfer',
            amount,
            channel: 'Unknown',
            investor,
            holder: investor,
            transferTo: 'Rajesh',
            historicalSettled: true,
            remarks: `${detail}${date ? '' : sourceDate ? `; source date shown as ${sourceDate} without a year` : '; source date not provided'}; this is a transfer, not an expense.`,
          });
          return;
        }
        if (/^(AMOUNT GIVEN|GIVEN BY|MR\.|TOTAL|EXPENSES DONE|GIVEN TO)/i.test(detail)) return;
        serial += 1;
        entries.push({
          id: `SG-PDF-INVESTOR-EXPENSE-${pageNumber}-${serial}`,
          sourceKey: `SG-INVESTOR-PDF:${file.name}:${pageNumber}:${serial}`,
          sourceRef: `${file.name}, page ${pageNumber}`,
          date,
          entryType: 'INVESTOR_EXPENSE',
          category: 'Investor-funded expenditure',
          amount,
          channel: 'Unknown',
          investor: investor === 'Rajesh' ? undefined : investor,
          holder: investor,
          contributionAlreadyRecorded: true,
          historicalSettled: true,
          remarks: `${detail}${date ? '' : sourceDate ? ` (source date shown as ${sourceDate} without a year)` : ' (source date not provided)'}`,
          needsVerification: !date,
        });
      });
    }
  }

  const investorExpenseTotal = entries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE').reduce((sum, entry) => sum + entry.amount, 0);
  if (investorExpenseTotal !== 5_071_510) warnings.push(`Investor expense rows parsed to ₹${investorExpenseTotal.toLocaleString('en-IN')}; approved investor-funded expenditure is ₹50,71,510. Review account-column assignments before importing.`);
  if (!entries.length) warnings.push('No investor rows could be read from this PDF. Try the text-based source PDF, or enter the source rows from the import sheet.');
  return { entries, expenseEntries: entries, warnings, pageCount: pdf.numPages, sourceName: file.name, sourceHash: await hashSourceBytes(buffer) };
}
