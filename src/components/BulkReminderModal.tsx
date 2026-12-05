import React from 'react';
import { MessageCircle, Phone, X } from 'lucide-react';
import { SchoolProfile, StudentFinancialSummary } from '../types';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { formatWhatsAppReminderMessage, getSmsHref, normalizePhoneNumber } from '../utils/installmentFormatter';

interface BulkReminderModalProps {
  recipients: StudentFinancialSummary[];
  schoolProfile: SchoolProfile;
  asOfDate: string;
  onClose: () => void;
}

export const BulkReminderModal: React.FC<BulkReminderModalProps> = ({ recipients, schoolProfile, asOfDate, onClose }) => (
  <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 p-3 sm:p-5">
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-reminder-title"
      className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
    >
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-emerald-50 px-5 py-4">
        <div>
          <h2 id="bulk-reminder-title" className="text-lg font-black text-slate-900">Personal messages for selected parents</h2>
          <p className="mt-1 text-sm text-slate-700">
            {recipients.length} messages are ready. Each message has that student’s balance and permission date.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-600 hover:bg-white">
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-950">
        Choose WhatsApp or SMS for each parent. The app opens a separate prepared message; check it and tap <strong>Send</strong> in that app.
        Messages are not sent automatically.
      </div>

      <div className="space-y-3 overflow-y-auto p-4 sm:p-5">
        {recipients.map((summary) => {
          const phone = normalizePhoneNumber(summary.student.phone);
          const { message, totalBalance, totalSum } = formatWhatsAppReminderMessage(
            summary.student,
            summary,
            schoolProfile,
            asOfDate,
            summary.student.permissionExpiresAt,
            summary.actionTier,
          );
          const smsHref = getSmsHref(summary.student.phone, message);
          const waHref = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : null;

          return (
            <article key={summary.student.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900">{summary.student.name} <span className="font-medium text-slate-500">({summary.student.className})</span></h3>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                    <Phone className="h-3.5 w-3.5" /> {summary.student.phone || 'No phone number saved'}
                  </p>
                  <p className="mt-1 text-sm text-slate-700">
                    Balance: <strong>{formatCurrency(totalBalance, schoolProfile.currencySymbol)}</strong>
                    <span className="px-2 text-slate-400">|</span>
                    Pending now: <strong>{formatCurrency(totalSum, schoolProfile.currencySymbol)}</strong>
                    <span className="px-2 text-slate-400">|</span>
                    Permission date: <strong>{summary.student.permissionExpiresAt ? formatDate(summary.student.permissionExpiresAt) : 'Not set'}</strong>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {waHref ? (
                    <a href={waHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                      <MessageCircle className="h-4 w-4" /> Open WhatsApp
                    </a>
                  ) : (
                    <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">Valid phone needed</span>
                  )}
                  {smsHref && (
                    <a href={smsHref} className="inline-flex items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm font-bold text-sky-800 hover:bg-sky-100">
                      <MessageCircle className="h-4 w-4" /> Open SMS
                    </a>
                  )}
                </div>
              </div>
              <details className="mt-3 border-t border-slate-100 pt-2">
                <summary className="cursor-pointer text-sm font-semibold text-slate-600">Read the message before sending</summary>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-sm leading-6 text-slate-800">{message}</pre>
              </details>
            </article>
          );
        })}
      </div>

      <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
        <button type="button" onClick={onClose} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-bold text-white hover:bg-slate-900">Done</button>
      </footer>
    </section>
  </div>
);
