import React from 'react';
import { Dialog, plainButton } from './Dialog';

const TOPICS: [string, string[]][] = [
  ['Take a payment', ['Open Students and find the child by name, admission number or phone.', 'Press Collect. The amount due now is already filled. Change it if the parent pays a different amount.', 'Choose Cash or UPI and press Save. The receipt opens for printing.']],
  ['Payment taken on an earlier day', ['In the payment window change the payment date. The receipt will carry that date.']],
  ['Wrong receipt', ['Open Receipts, choose the date and press the red cancel button on that receipt. Write the reason.', 'The amount goes back to the child\'s dues. The cancelled receipt stays in the records.']],
  ['Permission slip or ID card', ['After a payment, open Receipts. Mark whether the slip or ID card was given.', 'To give more days without a payment, open Students and press the permission button on that child.']],
  ['Send the parent a message', ['Press the WhatsApp or SMS button on the student or receipt. The message opens ready. Press Send in WhatsApp or SMS.']],
  ['Fees or phone number changed', ['Open the child\'s details from the Students page, change it and press Save. Money already paid stays with the child.']],
  ['Close the day', ['Open Receipts. When every slip and card is marked, press Close the day.']],
  ['"Not updated" is shown at the top', ['The latest records could not be opened. Check the internet and press it. New entries stay paused until it is updated.']],
];

export const HelpModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Dialog id="modal-help-center" title="Help" width="max-w-xl" onClose={onClose} actions={<button type="button" onClick={onClose} className={plainButton}>Close</button>}>
    <div className="divide-y divide-slate-200">{TOPICS.map(([title, steps]) => <details key={title} className="py-1"><summary className="cursor-pointer py-2.5 text-base font-bold">{title}</summary><ol className="list-outside list-decimal space-y-1.5 pb-3 pl-5 text-sm leading-6 text-slate-700">{steps.map((step) => <li key={step}>{step}</li>)}</ol></details>)}</div>
  </Dialog>
);
