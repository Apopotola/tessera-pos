# 4. During and after a shift

This chapter covers everything at the till that is not a sale: returns and reprints, the receipt printer, moving cash to the safe, paying for small expenses from the drawer, leaving the till, handing over to another cashier, and counting the cash at the end of the shift.

**Who:** cashiers, with a manager for the steps that need a witness. **Where:** the till menu (the **⋯** button next to *Current sale*).

## Returns and reprints

![Figure 4.1: Return or reprint](images/till/19-return-reprint.png)

Open the till menu and choose **Return / reprint** (or tap **Returns** under *Current sale*).

1. Type the **receipt number (1)** from the customer's receipt, for example *INV-MAIN-000161*, and tap **Find (2)**.
2. To print another copy, tap **Reprint receipt**. You can stop here.
3. For a return, enter how many of each item come back.
4. Tick **Sealed** for a bottle that is unopened and can go back on the shelf. Leave it unticked for an opened, broken or faulty item: it goes to a separate *quarantine* area for the manager to check, and is not sold again by mistake.
5. Type the **Reason**, then tap **Refund**.
6. If the shop's settings ask for it, a manager approves the refund with their PIN.

The refund is paid **in cash from the drawer**, even when the customer paid by M-PESA or card. The till says how much to give back. Chapter 2 (Step 7) shows each screen of a return.

**What changes elsewhere:** the stock goes back, a credit note is sent to eTIMS, and the expected cash for the shift goes down by the refund.

> **Important:** Returns are accepted only for a set number of days after the sale (the owner sets this). After that, the till says returns are closed for that sale.

## The receipt printer

![Figure 4.2: Checking the receipt printer](images/till/20-printer.png)

Till menu → **Printer** shows how this till prints and lets you **Print test page**. If the printer is connected directly (USB or serial), the window also has buttons to connect it and to test the **cash drawer**.

How each till prints is chosen by the owner under **Administration → Settings → Integrations → Receipt printer** (chapter 12).

> **Tip:** If nothing prints, check that the printer is on, has paper and is plugged in, then print a test page. Receipts can always be reprinted from *Return / reprint*.

## Cash drop to the safe

Too much cash in the drawer is a risk. During the shift, move some to the safe.

![Figure 4.3: Cash drop to the safe](images/till/21-cash-drop.png)

1. Till menu → **Cash drop to safe**.
2. Type the **Amount (1)** and, if you like, a note such as the envelope number.
3. A manager witnesses the drop with their PIN.

The drop is taken off the cash expected in the drawer at the end of the shift.

## Paying out cash for an expense

For a small expense paid from the drawer, such as a boda rider for a delivery:

![Figure 4.4: Pay out cash for an expense](images/till/22-pay-out.png)

1. Till menu → **Pay out cash (expense)**.
2. Type the amount, choose **What for (1)** (the expense category), who was paid, and a short description.
3. A manager witnesses the payout with their PIN.

The payout is recorded as an expense (chapter 10) and taken off the cash expected in the drawer.

## Leaving the till: lock screen

![Figure 4.5: The till is locked; the sale is kept](images/till/23-lock-screen.png)

Till menu → **Lock screen (keeps the sale)** locks the till while you step away. The till also locks itself after a short time without use.

- To carry on, type your PIN and tap **Unlock**. The sale is exactly as you left it.
- If you cannot come back, a manager taps **Not *(name)*? A manager can unlock**, chooses their name and types their PIN.

## Handing over: switch cashier

Till menu → **Switch cashier** goes back to *Enter your PIN* without ending your shift, so another cashier can sign in with their own PIN. The sale must be empty first (complete, park or clear it).

> **Common mistake:** Selling on someone else's shift. Each sale and every shilling in the drawer belongs to the cashier who is signed in. Always switch cashier, never "just use" the open screen.

## Bars and clubs: all waiters share one till

When waiters sell at the same time and all money goes to one counter, turn on **Settings → Sales → All waiters share one till** (for the whole business, a branch or one till).

- **One open till for the day.** The first person to sign in opens it with the float. Every other waiter enters their PIN and presses **Sign in**: they join the open till instead of starting a shift of their own.
- **Every sale shows who made it.** The receipt, Sales and the reports name the waiter who signed in for that sale.
- **Open bills by table.** Take the order, then press **Save to table** and type the table (e.g. *Table 4*). The bill stays open and the waiter is signed out for the next one. To add more, open the till menu → **Open table bills**, pick the table, add the items and **Save to table** again (the table name is kept). Waiters see only their own table bills; a manager sees them all. When the table is done, open the bill and take payment as usual.
- **Only a manager closes the till.** Waiters see **Sign out** instead of *End shift*. At closing, a manager signs in and chooses Till menu → **Close the till and count**. All table bills must be paid (or cleared) first.

### Keeping the till open: till summary and cash checks

A club can leave the shared till open for days and still count the cash every day. Both tools are for managers and **never close the till**: waiters keep their table bills and carry on selling.

- **Till summary.** Till menu → **Till summary (stays open)**. It shows everything since the last cash check (or since the till opened): sales by waiter, takings by payment method (M-PESA, cash, card, on account), drops to the safe, pay-outs, and the cash the drawer should hold. Tap **Print** for a copy on the receipt printer. With **Blind cash-up** on (Settings → Staff), the expected cash reads *After counting* until a cash check is done.
- **Cash check.** Till menu → **Cash check (stays open)** (or **Cash check…** on the summary). Count the drawer note by note, as at closing, add a note if needed and tap **Record cash check**. The till shows expected, counted and the difference. The next summary, cash check and the final close all count **from the cash you found**, so a shortage is never counted twice.
- **Sign-off.** Each cash check waits under **Sales & Shifts → Shifts & cash-ups** (in *Waiting for sign-off*, and all of them under *Cash checks*). A different manager signs it off; when the cash is short or over, they say what was done about it.
- **Reminder.** If an open till has had no cash check (or opening) for 24 hours, the dashboard's *Needs attention* card says so.

## Ending the shift: counting the cash

At the end of the shift, the cashier counts the drawer. The sale must be empty, and any offline sales must have been sent.

![Figure 4.6: Counting the drawer, note by note](images/overview/18-end-shift-count.png)

1. Till menu → **End shift**.
2. Enter how many of each note and coin are in the drawer **(1)**. The total **(2)** adds up as you type.
3. Add a note if something needs explaining, and tap **Submit count (3)**.

The till does **not** show how much it expected until the count is submitted, so the count is honest.

![Figure 4.7: The result: expected, counted and the difference](images/overview/19-shift-ended.png)

The till then shows:

| Line | Meaning |
| --- | --- |
| **Expected (1)** | Opening float (or the last cash check's count) + cash sales − cash refunds − cash drops − payouts |
| **Counted (2)** | What you counted |
| **Variance / Short / Over (3)** | The difference. Zero means the drawer balances. |

If the drawer is short or over, the cashier must type **why** before finishing (for example *Gave KES 100 too much change to a customer*). Tap **Done**. The till goes back to *Enter your PIN*.

**What changes elsewhere:** the cash-up waits for a manager's sign-off under **Sales & Shifts → Shifts & cash-ups** (chapter 5). A shortage is shown on the dashboard and sent as an alert.

## At a glance

| Task | Where | Needs a manager? |
| --- | --- | --- |
| Reprint a receipt | Till menu → Return / reprint | No |
| Return or refund | Till menu → Return / reprint | Yes, if the shop's settings say so |
| Test the printer | Till menu → Printer | No |
| Cash to the safe | Till menu → Cash drop to safe | Yes (witness) |
| Small expense from the drawer | Till menu → Pay out cash (expense) | Yes (witness) |
| Step away | Till menu → Lock screen | Only if you cannot unlock it yourself |
| Hand over | Till menu → Switch cashier | No |
| End of shift | Till menu → End shift | Signs off the cash-up afterwards |
| See the till without closing (shared till) | Till menu → Till summary | Yes (manager only) |
| Count the cash without closing (shared till) | Till menu → Cash check | Yes (manager counts, another signs off) |
