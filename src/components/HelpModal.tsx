import React from 'react';
import { BookOpen, X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
  currencySymbol?: string;
}

const GuideStep: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <details className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <summary className="cursor-pointer list-none font-bold text-slate-900 marker:hidden">{title}</summary>
    <div className="mt-3 space-y-2 text-sm leading-6 text-slate-700">{children}</div>
  </details>
);

export const HelpModal: React.FC<HelpModalProps> = ({ onClose, currencySymbol = '\u20B9' }) => (
  <div id="modal-help-center" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-3 sm:p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="help-title" className="my-4 flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-300 bg-slate-50 shadow-2xl">
      <header className="flex items-center justify-between bg-gradient-to-r from-emerald-700 to-teal-800 px-5 py-4 text-white">
        <div className="flex items-center gap-3">
          <BookOpen className="h-6 w-6" />
          <div>
            <h2 id="help-title" className="text-lg font-black">Simple School Office Guide</h2>
            <p className="text-sm text-emerald-100">Follow the steps for the task you need to do.</p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close guide" className="rounded-lg p-2 text-emerald-100 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
      </header>

      <div className="space-y-3 overflow-y-auto p-4 sm:p-5">
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
          <strong>Before you start:</strong> check that the app is connected. If you see an offline warning, wait for it to reconnect before saving payments or expenses.
        </div>

        <GuideStep title="Find a student">
          <p>Open <strong>Student Ledger</strong>. Search by the student’s name, roll number, or class. Select the student to see payments and the amount still due.</p>
        </GuideStep>

        <GuideStep title="Record a fee payment and print the receipt">
          <ol className="list-inside list-decimal space-y-1">
            <li>Find and open the student.</li>
            <li>Choose <strong>Collect Payment</strong>. Enter the amount and choose Cash, UPI, or another payment method.</li>
            <li>Save the payment. Check the details, then print the receipt. The receipt has a Parent Copy and an Office Copy.</li>
          </ol>
          <p>Check the amount and payment method before saving.</p>
        </GuideStep>

        <GuideStep title="Update ID Card status">
          <ol className="list-inside list-decimal space-y-1">
            <li>Open <strong>Student Ledger</strong> and search for the student.</li>
            <li>In the student row, use the button marked <strong>ID Card</strong> under the permission/action area. If the button says <strong>Saving…</strong>, wait for the save to finish.</li>
            <li>A green <strong>ID Card ✓</strong> means the student is marked in the ID Card group. Click it again to remove that mark.</li>
          </ol>
          <p>This records the student’s ID Card status in the ledger. It does not create or print a physical ID card. If saving is unusually slow, check the connection indicator first.</p>
        </GuideStep>

        <GuideStep title="Prepare individual fee reminders for WhatsApp or SMS">
          <ol className="list-inside list-decimal space-y-1">
            <li>In <strong>Student Ledger</strong>, use the green WhatsApp or blue SMS icon in the student’s Actions column. For a group, open <strong>Financial Analytics &amp; Fee Health</strong>, then <strong>Due Report</strong>.</li>
            <li>Use the filters to choose the students you want. Tick one student at a time, or choose <strong>Select visible parents</strong>.</li>
            <li>Choose <strong>Prepare individual messages</strong>. Each message shows that student’s total balance, overdue amount, and permission date, if one is recorded.</li>
            <li>Open WhatsApp or SMS for each parent. Check the message and tap <strong>Send</strong> in that app.</li>
          </ol>
          <p>The app prepares each parent’s message separately. It does not send messages by itself. The Ledger reminder icons appear only when the student has an overdue fee and a valid mobile number. Students without a valid phone number cannot be selected.</p>
        </GuideStep>

        <GuideStep title="Send a payment confirmation after collecting fees">
          <ol className="list-inside list-decimal space-y-1">
            <li>After saving the fee, open <strong>Fee Receipt</strong> from the menu.</li>
            <li>Find the receipt by date or student name.</li>
            <li>Use the green WhatsApp icon or blue SMS icon in that receipt row. Check the prepared message and press <strong>Send</strong> in WhatsApp or Messages.</li>
          </ol>
          <p>If the icons are missing, check that the student profile has a valid 10-digit mobile number. The app opens the message for you; it does not send it automatically.</p>
        </GuideStep>

        <GuideStep title="Add or cancel a cash expense">
          <ol className="list-inside list-decimal space-y-1">
            <li>Open <strong>Cash Expenses</strong> and choose <strong>Add Expense</strong>.</li>
            <li>Fill in every required field, then save and print the voucher.</li>
            <li>If an expense was entered by mistake, cancel it. The cancelled row stays in the history and is excluded from totals.</li>
          </ol>
        </GuideStep>

        <GuideStep title="Record cash or online handover">
          <ol className="list-inside list-decimal space-y-1">
            <li>Open <strong>Accounts Closing</strong> and choose cash or online handover.</li>
            <li>Enter the date, recipient, and amount. Check the date the money was collected against and the handover date.</li>
            <li>Save and print the handover voucher. A handover cannot be edited; cancel it if it is wrong.</li>
          </ol>
          <p>The handover amount cannot be higher than the available balance.</p>
        </GuideStep>

        <GuideStep title="Understand the balance">
          <p>Closing cash is worked out as: opening cash + cash received − cash expenses − cash handed over.</p>
          <p>The closing amount carries forward to the next day. A red balance means the recorded payments or handovers need checking.</p>
          <p>When you see an amount such as <strong>{currencySymbol}1,000</strong>, it means one thousand rupees.</p>
        </GuideStep>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          <strong>Need help?</strong> Stop before saving if a student, amount, date, or payment method looks wrong. Ask the administrator to check it.
        </div>
      </div>
      <footer className="flex justify-end border-t border-slate-200 bg-white px-5 py-3">
        <button type="button" onClick={onClose} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800">Close guide</button>
      </footer>
    </section>
  </div>
);
