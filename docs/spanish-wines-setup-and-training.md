# Spanish Wines & Spirits: set-up and training guide

How to set up Tessera POS for **Spanish Wines & Spirits** at **Kobil Imara Daima** and train the people who will use it, in the order to do it.

- **System:** https://spanishwines.tesseratech.co.ke (back office) and https://spanishwines.tesseratech.co.ke/till (till)
- **Owner:** *to fill in* (name and email)
- **Tessera super user:** `support@tesseratech.co.ke` (you)

The server is set up as in [spanish-wines-server-setup.md](spanish-wines-server-setup.md). It is a clean shop from the start, with no demo data to remove. The details of every screen are in the **Tessera POS User Guide** ([Tessera_POS_User_Guide.pdf](Tessera_POS_User_Guide.pdf)). Its examples already use Spanish Wines & Spirits at Kobil Imara Daima, although its people, prices and second branch (Westlands) are made up. This guide says what to do and in what order.

| Part | What | Who | Time |
| --- | --- | --- | --- |
| 0 | Details to collect from the owner | You with the owner | 20 min |
| 1 | Your super-user jobs | You | 20 min |
| 2 | Shop settings | You with the owner | 45 min |
| 3 | Staff and roles | You with the owner | 20 min |
| 4 | Products and prices | You (from their list) or the owner | 1–3 h |
| 5 | Opening stock | Storekeeper + manager | 1–2 h |
| 6 | Till, printer and scanner | You | 30 min |
| 7 | Practice run | Everyone | 30 min |
| 8 | Training: cashiers, managers, storekeeper, owner | You | 1–2 h per group |
| 9 | Daily, weekly and monthly routines | Owner and managers | — |
| 10 | Golden rules, problems and support | Everyone | — |

---

## Part 0. Details to collect from the owner

Fill this in before the set-up day. Ask for the documents themselves: the KRA PIN certificate, the VAT certificate if any, and the liquor licence.

| Detail | Where it goes | Answer |
| --- | --- | --- |
| Owner's name and email | Owner account (server set-up) | |
| Legal business name, as on the KRA certificate | Settings → Business | |
| KRA PIN, VAT registered or not | Settings → Business (you set it) | |
| Address, phone, email for receipts | Settings → Business | |
| Logo (PNG or SVG) and a black-and-white receipt logo | Settings → Branding | |
| Receipt header and footer lines | Settings → Receipts | |
| Invoice number prefix (proposed: `SWS-`) | Settings → Receipts | |
| Liquor licence number, expiry date and licensed hours | Compliance → Licences, Settings → Sales screen | |
| M-PESA: Buy Goods till or paybill, and the number | Settings → Payments | |
| Card machine (yes or no) | Settings → Payments | |
| Tills at Kobil Imara Daima | Part 6 | Two: **Ground floor** and **First floor** (agreed) |
| Staff: name, role, email (not for cashiers) | Users & roles | |
| Product list and opening stock: what they have, in what format | Parts 4 and 5 | |
| Go-live date, training date | — | |

---

## Part 1. Your super-user jobs (Tessera support)

Your account is the **Tessera Admin** (super user). It can do everything the owner can, plus the Tessera-only settings that the owner cannot change. It is not a shop account: **never sell, receive stock or approve the shop's work with it.** Everything you do is in the audit log under your name.

### 1.1 First sign-in

1. Open https://spanishwines.tesseratech.co.ke and sign in as `support@tesseratech.co.ke` with the first password the server printed (server set-up, step 5).
2. Choose your own password (12+ characters). It is a different password from your Epic Lounge one: the two shops do not share accounts. Keep it in a password manager.

### 1.2 Settings only you can change

*Administration → Settings*. These carry a lock for everyone else.

| Setting | Where | What to set |
| --- | --- | --- |
| **KRA PIN** | Business | The shop's KRA PIN (letter, 9 digits, letter), checked against the KRA certificate. It is printed on every receipt. |
| **VAT registered** | Business | On only if the shop is registered for VAT. Ask for the certificate. |
| **Currency** | Business | KES (leave it). |
| **eTIMS invoicing** | Integrations | See below. |
| **Two-step login** | Staff and roles | **Off** at the start, as at Epic Lounge. Switch it on later for owners, admins and you. |
| **Owners may approve their own work** | Staff and roles | On, as at Epic Lounge, so the owner can approve their own opening stock and purchase orders. |

**eTIMS.** The connection to KRA is not built yet (the server runs with `ETIMS_DRIVER=disabled`). While *eTIMS invoicing* is on, every sale waits as *eTIMS pending* and nothing reaches KRA.

- Agree with the owner how they issue KRA invoices meanwhile (for example KRA's own eTIMS app or portal).
- If their receipts should not show *pending*, switch **eTIMS invoicing** off until the integration is ready, and note the date.

### 1.3 Your ongoing role

| When | You |
| --- | --- |
| Set-up | Do parts 0–7 with the owner, and run the training in part 8. |
| Every week | Check the nightly backup ran (`ls -lh ~/backups/tessera-spanish-wines` on the server). Copy the latest one off the server. |
| When asked | Reset a forgotten owner password or a till that will not sign in (part 10), switch eTIMS or two-step login, change Tessera-only settings. |
| Updates | The deploy updates this shop after Epic Lounge (server set-up, step 9). |

---

## Part 2. Shop settings (you with the owner)

*Administration → Settings*. Check **Settings for: Whole business** at the top before every save. Each setting has its own **Save** button, and every change can be undone from its **⋯** menu.

### 2.1 Start from the preset

**Business → Industry preset → Wines & spirits → Preview changes → Apply.** This switches on:

- selling by the tot,
- the age check,
- the licensed-hours lock,
- crate deposits,
- the dark till theme.

Then go through the sections below.

### 2.2 Section by section

| Section | Setting | Recommended for Spanish Wines |
| --- | --- | --- |
| **Business** | Legal business name | Exactly as on the KRA certificate. |
| | Address, phone, email | The shop's own. They are printed on receipts. |
| | Financial year starts | Usually January; ask the owner's accountant. |
| **Branding** | Business display name | *Spanish Wines & Spirits*. |
| | App logo | The shop's logo, PNG or SVG, up to 1 MB. |
| | Receipt logo | A black-and-white PNG, up to 300 px wide. |
| | Colours | Pick from the list; custom colours must keep white text readable. |
| | Login background | *Shop photos*, or upload a photo of the shop. |
| | Theme | Light for the back office; the till may stay dark. |
| **Receipts** | Header | 2–3 lines: the address (Kobil Imara Daima), the phone, and *PIN: …* if wanted. |
| | Footer | For example *Thank you for shopping at Spanish Wines & Spirits. Drink responsibly. Not for sale to persons under 18.* |
| | Payment number line, contact line | The M-PESA till or paybill (printed large under the shop name) and the phone numbers (boxed at the bottom). |
| | Paper size | 80 mm (most receipt printers). |
| | **Invoice number prefix** | `SWS-` unless the owner wants another. **It locks after the first sale.** Decide before the practice run. |
| | Print behaviour | *Ask* while training, then *Always* if every customer gets paper. |
| **Sales screen** | Layout, touch mode | Tiles, large on a touch screen; list with a scanner and keyboard. |
| | Favourites | *Top sellers*, or pick the 12–20 items sold most. |
| | Category order | The order of the chips on the till: for example Beer, Whisky, Vodka, Gin, Wine, Soft drinks. |
| | Age-check prompt | On. |
| | **Licensed hours** | Enter the hours on the liquor licence. With the lock on, the till refuses alcohol outside them. **If they are not entered, check the till still sells.** |
| **Products and stock** | Sell by tot | Off for a shop that sells only sealed bottles; on if they pour. |
| | Default low-stock level | 5, then set real levels per item later. |
| | **Selling below zero stock** | *Needs approval* (the default): a manager's PIN is needed when the system says there is none left. This catches wrong opening stock. |
| **Payments** | Methods accepted | Cash, M-PESA, card (only if there is a card machine). |
| | M-PESA account type and number | *Buy Goods (Till)* or *Paybill*, and the number. |
| | **M-PESA STK Push** | **Off for now.** The server is on the manual M-PESA method: the customer pays to the till number and the cashier types the code. Switch it on when the Daraja keys are set up. |
| | Customer credit | Off, unless the shop gives trade customers (bars, restaurants) an account; then *On*, approval by manager. |
| | Cash rounding | 0 (exact), or round to KES 5/10 if the shop does. |
| **Staff and roles** | **Maximum discount per role** | Cashier 0–5 %, Branch Manager 10–20 %, Owner 100 %. Above the limit, a manager's PIN is needed. |
| | Approvals | Refund: *needs approval*. Price change at the till: *needs approval*. Remove an item: allowed below KES 5,000. Open drawer without a sale: *needs approval*. |
| | Opening float | What the drawer starts with each day, for example KES 5,000. |
| | Blind cash-up | On: cashiers count before they see the expected amount. |
| | Allowed cash variance | KES 100 (the default). Bigger differences raise an alert. |
| | Back office signs out after | 30 minutes. |
| | Till locks after | 2 minutes. |
| **Notifications** | Large refund | KES 5,000. |
| | Daily report time | After closing, for example 22:30. |
| **Integrations** | Receipt printer, scanner, cash drawer | Set in part 6. |

> **Common mistake:** Changing a setting for one till or branch when you meant the whole business, or the other way round. Read **Settings for** before each save.

### 2.3 The branch

*Administration → Branches*: rename **Main Branch** to **Kobil Imara Daima**. Leave its code as **MAIN**: it appears in every receipt number (`SWS-MAIN-000001`). Add the shop floor and back store locations if they are not there.

**Both floors are one branch.** The ground floor and the first floor each get their own till (Part 6), but they sell from the same stock, so bottles carried between floors need no paperwork and the shop is counted as one. Each till has its own drawer, float, shifts and cash-up, and the reports show what each floor sold. Do not add a branch per floor.

---

## Part 3. Staff and roles (you with the owner)

*Administration → Users & roles → Add user*. **One account per person, never shared.** Everything is recorded against the person signed in.

### 3.1 Which role for whom

| Role | Give it to | Signs in at | Can | Cannot |
| --- | --- | --- | --- | --- |
| **Owner** | The owner | Back office + till | Everything in the shop; approves prices, promotions and anything a manager would. | Tessera-only settings. |
| **Admin** | An office manager, if any | Back office | Products, staff, purchasing, settings. | Approve prices and promotions. |
| **Branch Manager** | The shop manager / supervisor on each shift | Back office + till (PIN) | Approve discounts, voids, refunds, cash drops, adjustments; sign off cash-ups; receive stock. | Change prices; sign off their own cash-up or approve their own adjustment. |
| **Cashier** | Counter staff | Till only (PIN) | Sell, take payment, hold a sale, return with approval, cash drop and count. | Anything in the back office. |
| **Storekeeper** | Whoever runs the store room | Back office | Receive deliveries, record breakages, transfers, stock counts. | Approve their own adjustments; sell. |
| **Accountant** | The owner's bookkeeper | Back office | Purchase orders, supplier bills and payments, expenses, all reports. | Sell; change stock. |

A shop this size often starts with: **the owner**, **one or two Branch Managers** (one per shift), **the cashiers**, and optionally a **Storekeeper**. There must be at least one manager on every shift; otherwise nobody can approve a refund or witness a cash drop.

### 3.2 Adding each person

1. **Add user**: full name (as it should appear on the till), role, email or phone number, branch *Kobil Imara Daima*.
2. **Back-office password** for owner, admin, managers, storekeeper and accountant: type a first password. They must change it when they first sign in. Leave it empty for cashiers.
3. **⋯ → Set till PIN** for everyone who uses the till (cashiers, managers, the owner): four digits, typed twice. Each PIN must be different, because cashiers sign in with their PIN alone. Let each person choose their own; never use 1234, 0000 or a birthday.
4. Give each person their sign-in details privately.

> **Important:** When someone leaves, untick **Account active** that same day. Their history stays.

---

## Part 4. Products and prices

### 4.1 If the shop has a product list (the fastest way)

Ask for their price list in Excel or CSV: one row per size, with the category, product name, size in ml, container (bottle or can) and selling price. Barcodes and the tax class can be added when they have them. Tessera support loads it in one go (README, *Loading a shop's product list*):

1. Turn it into the import columns: `category`, `product`, `size_ml`, `container`, `retail_price`, and if known `brand`, `sku`, `tax_code` (default `B`, VAT 16 %) and `abv`.
2. Load it on the server as in the server set-up sheet, step 11: first a **dry run**, which lists what it would add and the names that look like duplicates, and saves nothing.
3. Fix the file until the dry run is clean, then load it for real. Prices are recorded as approved by the owner.
4. Buying prices from a supplier's list go in afterwards (same step), once the supplier exists in *Purchasing → Suppliers*.

> **Note:** A bad line stops the whole load and nothing is saved, so a half-loaded list is not possible.

### 4.2 By hand, or for what the list missed

**Prepare first (on paper or in Excel):** for each item, its sizes, barcode, cost price and selling price.

1. **Catalogue → Brands and categories.** Categories become the chips on the till, so keep them short: *Beer, Cider, Whisky, Vodka, Gin, Brandy, Rum, Tequila, Liqueur, Wine, Champagne, Soft drinks, Energy, Water, Snacks*.
2. **Catalogue → Products → New product.** Enter the name, brand, category and ABV.
3. For each size, enter the ml, container, a short SKU and the **tax class** (most alcohol is standard 16 % VAT; ask the accountant). **Scan** the barcode from the bottle rather than typing it, and enter the retail price.
4. **Photos:** on the product, **Upload photo**. Use a clear, square photo of the bottle; it shows on the till.
5. **Suppliers** (*Purchasing → Suppliers*): name, phone and payment terms for each supplier.
6. **Reorder levels** (*Inventory → Stock levels → ⋯*): about two weeks of sales for the best sellers.

> **Note:** Prices entered by anyone other than the owner wait for the owner's approval (*Catalogue → Price changes → Pending*). Approve them before the practice run, or the till will not have prices.

---

## Part 5. Opening stock (storekeeper + manager)

Stock in Tessera is never typed in directly; the opening count goes in as a stock adjustment. The storekeeper's step-by-step sheet is [spanish-wines-storekeeper-opening-stock.md](spanish-wines-storekeeper-opening-stock.md).

1. Count every shelf and the store room, one area at a time, before opening or after closing.
2. *Inventory → Breakages & adjustments → New adjustment*. Choose **What happened:** *Opening stock*.
3. **Location:** *Shop floor* for what is on the shelves, *Back store* for the store room (a separate adjustment for each). Add each item, the quantity counted and its buying price.
4. **Send for approval.** A **different person** (the owner or a manager) approves it.
5. Check *Inventory → Stock levels*: every item's quantity should match the shelf. The *Stock dashboard* now shows the stock value.

**A long count sheet** (hundreds of lines) can be loaded by Tessera support from a CSV (`product`, `size_ml`, `count`, optionally `container`) with `inventory:import-count`, one location at a time. It is entered as a stock count by the storekeeper, and the owner approves it in *Inventory → Stock counts*.

> **Important:** Wrong opening stock makes every report wrong afterwards. Count twice for the expensive bottles.

---

## Part 6. Till, printer and scanner (you)

1. On the counter computer or tablet, open https://spanishwines.tesseratech.co.ke/till in **Chrome** or **Edge**.
2. Choose **Manager sign in** and sign in as the owner or a manager (not with the super user, so the till is set up in the shop's name).
3. Set the branch (*Kobil Imara Daima*), the till name **Ground floor**, where it is (*Ground floor counter*) and the opening float, then **Set up till**.
4. **Printer.** In *Settings → Integrations → Receipt printer*, choose *Print through the browser* (works with any installed printer) or *Direct USB/serial printing* (faster, and opens the cash drawer).
5. On the till, open the till menu and choose **Printer → Print test page**. Each sale prints two receipts: the customer's and the cashier's.
6. **Scanner:** plug it in and scan a bottle in the search box. The item should appear.
7. Make the browser **full screen** (F11). Add a shortcut to the till page on the desktop.

**The first-floor till:** repeat steps 1 to 7 on the upstairs computer, with the till name **First floor** (where: *First floor counter*) and its own opening float. Each till needs its own receipt printer and cash drawer. A cashier starts and ends their shift on the till they work at; to move floors, end the shift on one and start a new one on the other.

---

## Part 7. Practice run (everyone)

Tessera has **no separate training mode**. Practice on the live till, then either return every practice sale, or have Tessera support start the shop clean before the first real sale (server set-up, step 10). The fresh start keeps the products, prices, staff, PINs, tills and settings.

- Keep practice small and cheap: use a soft drink or a water.
- Return each practice sale on the till: **till menu → Return / reprint**. If a manager's approval is needed, the manager enters their PIN.
- End the practice with a full **End shift → count → manager signs off the cash-up** so the drawer starts the first real day clean.
- If the fresh start is used, enter the opening stock **after** it (it empties the stock too).

---

## Part 8. Training

Train **by doing**: the trainee holds the mouse or the screen, you talk. Each session ends with the trainee doing the checklist alone.

### 8.1 Cashiers (60–90 minutes, in groups of 2–3)

**What a cashier is responsible for:** every sale they ring, the cash in their drawer, and their own PIN. They never use someone else's open screen and never tell anyone their PIN.

| # | Teach | Show them |
| --- | --- | --- |
| 1 | **Sign in** | Type your PIN → *Start shift*. One open shift per person. |
| 2 | **Find items** | Scan the barcode, or type part of the name, or tap a category chip. Card numbers show stock left. |
| 3 | **Change quantity, remove** | Tap the line → quantity, *Remove item*. |
| 4 | **Discount** | Only within their limit; above it, a manager types the PIN. |
| 5 | **Age check** | When the till asks: *18 or over?* Ask for ID if unsure. If not, *No – do not sell*. |
| 6 | **Cash** | Type what the customer gives, give the change shown, *Complete sale*. |
| 7 | **M-PESA (for now)** | The customer pays to the **till number**. Check the amount and name on their message, type the 10-character **M-PESA code**, *Complete sale*. Never accept a code without seeing the message. |
| 8 | **Card** | Charge on the card machine, type its approval code. |
| 9 | **Split payment** | *Split*: for example part cash, part M-PESA. |
| 10 | **Receipt** | Two receipts print: give the customer theirs, keep the cashier's copy. *Share receipt* sends a WhatsApp link. The till signs out by itself 10 seconds after the sale. |
| 11 | **Hold a sale** | **Hold sale** when a customer goes to fetch something → later **Recall parked** → finish it. |
| 12 | **Void** | Clears the whole sale (a manager's PIN for bigger amounts). |
| 13 | **Returns** | Till menu → *Return / reprint* → receipt number → quantity, sealed or not, reason → manager approves → refund is **cash**. |
| 14 | **Lock** | Till menu → *Lock screen* when stepping away; PIN to unlock. |
| 15 | **Cash drop** | Too much cash: till menu → *Cash drop to safe*, a manager witnesses. |
| 16 | **End of shift** | Till menu → *End shift* → count notes and coins → *Submit*. If short or over, write why. |
| 17 | **Internet down** | Keep selling cash and card; for M-PESA type the code. Don't close the browser until the offline sales have been sent. |

**Cashier sign-off checklist:** the trainee alone does:

- ☐ A cash sale with change.
- ☐ An M-PESA sale with a code.
- ☐ A sale of three different items, one of them scanned.
- ☐ A held sale, recalled and paid.
- ☐ A return with a manager's approval.
- ☐ A lock and unlock.
- ☐ An end-of-shift count.

### 8.2 Branch managers / supervisors (60 minutes)

**What a manager is responsible for:** approvals at the till, the safe, and checking each cashier's cash-up.

- **At the till, with their PIN:** discounts above the cashier's limit, voids, price changes, refunds, cash drops, payouts, unlocking another person's till. The manager types the PIN, never the cashier. Every approval carries the manager's name in the *Voids, discounts & price overrides* report.
- **Cash-up sign-off:** *Sales & Shifts → Shifts & cash-ups*. Check each closed shift, read the reason for any difference, add a note and sign off. Nobody can sign off their own.
- **Receiving stock:** *Inventory → Receive stock* against an approved purchase order. Count before posting; a posted delivery cannot be edited.
- **Adjustments:** approve or reject breakages (*Inventory → Breakages & adjustments*). Check the reason makes sense.
- **Stock counts:** start a blind count of one shelf each week; review and approve the differences.
- **Notifications bell:** low stock, cash shortages, unconfirmed M-PESA payments.
- **M-PESA reconciliation:** *Payments → M-PESA reconciliation*. Match each code the cashiers typed against the M-PESA statement. A code with no matching payment is a problem to chase the same day.

### 8.3 Storekeeper (45 minutes)

Covers: the opening stock sheet, receive a delivery, record a breakage, move stock from the back store to the shop floor (*Transfers*), and run a stock count (chapter 7 of the user guide).

### 8.4 The owner (90 minutes)

**What the owner is responsible for:** prices and promotions, staff accounts, approvals no one else may give, and checking the money every day. Give them the [owner's quick guide](spanish-wines-owner-quick-guide.md).

1. **Dashboard:** today's sales and profit, cash shortages, low stock, and shifts waiting for sign-off.
2. **Approvals waiting:** price changes (*Catalogue → Price changes*), promotions and purchase orders.
3. **Prices and promotions:** change a price with a start date; create a promotion (days, hours, % off) and approve it.
4. **Staff:** add a user, set a PIN, deactivate a leaver, reset a forgotten password (*⋯ → Reset password*).
5. **Reports** (*Reports*): the ones to know are in the table below.
6. **Purchasing:** raise a purchase order, approve it, receive it, record the supplier invoice.
7. **Trade customers:** if credit is on, register the customer, set a credit limit, and take payments on account.
8. **Expenses and licences:** record expenses; enter the liquor licence and its expiry date so they are warned before it runs out.
9. **Audit log:** who did what, and when (*Administration → Audit log*).

| Report | Answers |
| --- | --- |
| *Sales summary* | What was sold, by day. |
| *Sales by cashier / tender* | How much each cashier took in cash, M-PESA and card. |
| *Profit* | The margin by product and category. |
| *Voids, discounts & price overrides* | Who gave what away, and who approved it. |
| *Low stock* | What to order. |
| *Stock count variance*, *Adjustments & losses by reason* | Where stock is disappearing. |

---

## Part 9. Routines

| When | Who | What |
| --- | --- | --- |
| **Opening** | Manager | Count the float into each drawer; cashiers sign in and start their shift. |
| **During the day** | Cashiers / manager | Cash drop to the safe when the drawer gets full. |
| **Closing** | Cashiers | Finish or void every held sale, end shift, count the drawer. |
| **Closing** | Manager | Sign off every cash-up; match the day's M-PESA codes; check the notifications bell. |
| **Every evening** | Owner | Dashboard: sales, shortages, voids and discounts. |
| **Every week** | Manager / storekeeper | Blind count of one or two shelves; raise purchase orders for low stock. |
| **Every week** | You (Tessera) | Check the backups ran and copy one off the server. |
| **Every month** | Owner / accountant | Profit report, supplier balances, expenses, a full stock count; export for the accountant. |

---

## Part 10. Golden rules, common problems and support

### Golden rules (tell everyone)

1. **Your own account, your own PIN.** Never share, never sign in for someone else.
2. **A sale can never be edited or deleted.** Mistakes are fixed with a return, which keeps the record honest.
3. **Count before you post.** Deliveries, counts and adjustments cannot be changed afterwards.
4. **M-PESA: see the message.** Never complete an M-PESA sale without seeing the confirmation message.
5. **Lock the till when you step away.**
6. **Don't clear the till browser's data.** Offline sales waiting there would be lost.

### Common problems

| Problem | Fix |
| --- | --- |
| Forgot back-office password | The owner or you: *Users & roles → ⋯ → Reset password* → a temporary password; they change it at sign-in. The owner's own password: only Tessera support. There is no reset by email. |
| Forgot till PIN | *Users & roles → ⋯ → Change till PIN*. |
| "You still have an open shift on Ground floor" | Go back to that till and end the shift, or ask a manager. |
| Till refuses a drink: "Outside licensed hours" | The licensed-hours lock. Check *Settings → Sales screen → Licensed hours*. |
| Till says the item is out of stock | Opening stock is missing or wrong: a manager approves the sale, then fix it with a stock count. |
| Nothing prints | Printer on, paper in, plugged in → till menu → *Printer → Print test page*. Reprint from *Return / reprint*. |
| Lost or stolen till device | *Administration → Branches → Tills → Disconnect*. Set up the new device with the same till name. |
| Someone left | *Users & roles → Edit* → untick *Account active* the same day. |
| Site does not open | Check the internet. The till keeps selling cash and card offline. If the back office is down for everyone, call Tessera support. |

### Support

Staff go to **the owner or the manager first**; the owner contacts **Tessera support** (you) with:

- the screen name,
- what they tried,
- a photo of the screen.
