# Kakatiya School Software — Simple Office Guide

This guide explains the usual office jobs in simple steps. The names below match the buttons in the software. Your login may hide pages or buttons you are not allowed to use.

## Before doing office work

1. Open the school software and sign in with your school PIN.
2. Check the connection message at the top. Wait until it says **Connected to Google Sheets** before saving a payment, expense, or student change.
3. Check the working date at the top right. Change it only when you are entering or reviewing another date.
4. Open **Menu** to find Student Ledger, Financial Analytics & Fee Health, Cash Expenses, Accounts Closing, Fee Receipt, and this guide.

If the software says **Offline**, **Sync Failed**, or **Not connected**, do not collect a payment in the software or assume it has been saved. Restore the connection and check the record before trying again.

## Find a student

1. Open **Student Ledger**.
2. Type the student’s name, roll number, class, or mobile number in the search box.
3. Use the **Fee Status**, **Stats**, and **Month** lists to narrow the list.
4. Use **Columns** to show or hide table columns. The sort arrows in the column headings sort the student list.
5. Check the student name, class, and balance before opening an action.

## Collect a fee and print the receipt

1. Find the student in **Student Ledger** and select the student row, or use the payment action for that student.
2. In **Fee Collection & Official Receipt**, check the student name and the **Total Payable**, **Total Paid Till Date**, **Overdue Matured Till Date**, and **Net Outstanding Balance**.
3. Enter the amount received. You can use **Till Date** to fill the overdue amount or **Full Balance** to fill the full outstanding amount. Check the amount yourself before saving.
4. Select **Cash** or **UPI**. For UPI, enter the required last five digits of the UPI reference number.
5. Review the fee allocation shown on screen. The software applies payments to the oldest unpaid fee first. If it says the allocation was corrected, review it and confirm again.
6. Select **Accept & Generate Receipt** once. Wait for the saved confirmation; do not click it repeatedly.
7. Print the receipt. It has a **Parent Copy** and an **Office Copy**. Give the parent copy to the parent and keep the office copy.

### Send the parent a payment message

1. Open **Menu → Fee Receipt**.
2. Find the receipt using its date or the student’s name.
3. Select the green WhatsApp icon or blue SMS icon in the receipt row.
4. Check the message and tap **Send** in WhatsApp or the phone’s Messages app.

The software prepares the message; it does not send it automatically. The student must have a valid mobile number in their profile.

## Send fee reminders by WhatsApp or SMS

### For one student

1. Find the student in **Student Ledger**.
2. In **Actions**, choose the green WhatsApp icon or blue SMS icon.
3. Check the student name, pending amount, and any permission date in the prepared message.
4. Tap **Send** in the messaging app.

The reminder icons appear only if the student has an overdue fee and a valid mobile number. If no icon appears, check whether an installment is overdue and check the mobile number in the student profile.

### For several parents

1. Open **Menu → Financial Analytics & Fee Health → Due Report**.
2. Choose the date and filters you need. Select the visible students you want to contact.
3. Choose **Prepare individual messages**.
4. Open WhatsApp or SMS for each parent, check the individual message, and tap **Send**.

Each message uses that student’s own due amount and permission date. Messages are opened one at a time; the software does not send a bulk blast by itself.

## Update a student’s ID Card status

1. Open **Student Ledger** and find the student.
2. In the permission/action area of the row, select **ID Card**.
3. Wait for **Saving…** to finish. A green **ID Card ✓** means the student is marked in the ID Card group.
4. To remove the mark, select **ID Card ✓** again.

This button updates the student’s ID Card status in the fee ledger. It does not create or print a physical ID card. If the save fails, check the connection and try once after it reconnects.

## Record or fix student details

1. Find the student in **Student Ledger**.
2. Open the student’s **Settings** action to update their profile, fee plan, or discount, if your login allows editing.
3. Check the student’s name, class, parent details, and mobile number before saving.
4. Do not change a fee plan to correct a payment. Use the payment or receipt correction process instead, and ask the administrator if unsure.

## Cash Expenses

1. Open **Menu → Cash Expenses**.
2. Choose **Add Expense** and fill in the date, amount, paid-to name, expense head, and remarks. Complete every required field.
3. Save and print the voucher. Keep the printed copy with the school records.
4. If the voucher was entered by mistake, use **Cancel**. Cancelled records remain visible in the register and are excluded from totals; do not delete the history.
5. Use the date and expense-head filters to find a record. Use the expense-head button only when you need to add a new shared category.

## Accounts Closing and handovers

1. Open **Menu → Accounts Closing**.
2. Choose the **From Date** and **To Date**. The page shows the opening amount, receipts, expenses, handovers, and closing amount for the selected period.
3. Review cash and online separately. The accountant’s closing amount should match the money actually in hand or in the school account.
4. Add a handover by entering the date the money was handed over, recipient, amount, and the date/period the handover covers when requested.
5. Check the details, save, and print the handover voucher. Handover records are not edited after saving; cancel an incorrect handover and make a correct new one.
6. Check the separate handover history and its filters. Do not enter the same handover twice.

## Financial Analytics & Fee Health

Use this page to review fees expected, fees collected, balances due, collections by month, and student fee status. Filters and month selections change the students and figures shown. This is a reporting page; use Student Ledger to collect fees or update a student.

## Fee Receipt and daily receipt check

Open **Menu → Fee Receipt** to search receipts by date, review payment mode and amounts, reprint a receipt, send a payment confirmation, or handle a receipt correction if your login allows it. A receipt marked cancelled remains in the record for history and is excluded from active totals.

## Online payments (Kakatiya)

1. Open **Online payments**. Management turns it ON or OFF there. **Settings** has the link for parents.
2. The software asks Easebuzz by itself. **Make receipt** shows only payments that Easebuzz confirmed.
3. Search the Easebuzz ID in Easebuzz once more. If it shows Success, press **Make receipt** once. The receipt opens, ready to print. If fees are still due, the permission date opens after it.
4. **Disputes** has parents whose money left the account but Easebuzz did not confirm it. Search the payment code in Easebuzz. If it is there, type the Easebuzz ID and make the receipt. If not, press **Not received**. Answer within 48 hours.
5. **Receipts made** has Print and WhatsApp for the last 7 days. The parent can also open the receipt on the fees page.
6. The Easebuzz key is locked after the first confirmed payment. To change it, the owner first removes `LINKPAY_PROVED` in the Apps Script project settings.

## If something seems wrong

- **WhatsApp/SMS icons missing:** confirm there is an overdue fee and a valid mobile number. Payment confirmation links are in **Fee Receipt** after a payment is recorded.
- **ID Card says Saving for a long time:** check the connection status. The app now updates only that student after the server confirms, instead of reloading the whole ledger. If it still fails, refresh after reconnecting and check whether the ID Card mark saved.
- **A saved item is not visible:** check the selected date, filter, school, and status. Refresh only after confirming the connection.
- **Wrong amount, student, date, or mode:** stop and ask the administrator to review it. Do not enter a second payment to “fix” the first one.
- **Payment was collected but the app was offline:** reconnect and ask the administrator to check the sheet before entering anything, so the payment is not duplicated.

When unsure, pause before saving and ask the school administrator to verify the student and amount.
