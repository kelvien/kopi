# Kopi

A Next.js and Mantine coffee-ordering site with an Azure Functions API and Cosmos
DB persistence. An order is only shown as received after the API confirms it was
stored.

The order page is the site's front page (`/`). Visitors without a saved phone
number are sent to `/start/`, which shows a bold sans-serif "Welcome 👋" above the
phone input. `/start/` opens covered by the coffee overlay so a returning
customer goes to `/` without the form flashing; new visitors see it drain right
away. Old `/order/` links, notifications, and Home Screen installs
redirect to `/`.
On a touch screen, pull down from the top of `/`: the page slides down with your
finger while a brown badge with a turning squirrel appears. The squirrel makes
one full turn and is upright again when it says **Release to refresh**; let go to restart the order page. A shorter pull
leaves the page as it was. The indicator says **Refreshing...** while the page
reloads, and reduced-motion mode keeps the squirrel still.
While the API checks the number, a full-screen latte wave with a waving white
foam layer directly on the coffee fills halfway with "Something is brewing",
held for at least an extra second so it can be read. The message rides up with
the coffee. On failure the wave drains and the form shows the error; on success
it rises to about 80% before opening the order page. The brewing message repeats
one to three dots, or shows three steady dots with reduced motion. The foam
overlaps the coffee without a seam.
Full-screen fill and drain movements
share a 1-second duration across phone checks, order submission, and page transitions.
Reduced-motion preferences skip the animated movement.
Enter or paste an approved number in the phone field to continue to the order
page. A fixed, non-editable `+` stays visible even when the phone field is empty.
Enter 11 digits including the country code; no plus sign is needed. The editable
number formats as you type, for example `1 (234) 567-8901`, and fits on one line
on any screen width. Phone autofill and pasting a formatted number, including
its `+`, both work. The submitted number keeps its canonical `+` prefix.
A cookie keeps the phone number and name for 30 days so
returning visitors can enter without typing the number
again. It is sent to the website on requests and uses `SameSite=Lax` and, on
HTTPS, `Secure`.
Allowed phone entries can set `isAdmin: true`. Admins press **Promo code (optional)**
below the phone number and enter an admin passcode; they are then sent to
`/manage/`, and the cookie also keeps the passcode. Admins can switch between
the ordering page and `/manage/` with the bottom-right briefcase and coffee
buttons. Without the right passcode, an admin's number is turned away like a
number that isn't in the club (see [Admin page](#admin-page)).
Clearing browser cookies signs the visitor out. The number is rechecked when
opening the order page and when placing an order. The customer's name comes
from the allow-list, not from the order form.

The order page shows the Kopi icon beside **KOPI** in the upper-left corner. A time-based greeting
appears in bold sans-serif at the top: "Good Morning",
"Good Afternoon", or "Good Evening", depending on the local time when the page
opens. If the visitor has a nonempty name, the greeting includes it, for example
"Good Morning, Alex 👋". The time-based greeting also ends with 👋 when there
is no name. All greetings, including the welcome, queue, and receipt headings,
share a compact responsive size, use plain text color, and appear immediately
without a handwriting animation.
The selected caffeine level also shows its current bean options (see
[Today's coffee beans](#todays-coffee-beans)).
Latte is selected initially; use a mouse, touch, or keyboard to select a
coffee. The selected cup fills with a gentle wave that stops once the cup is
full. Animation is disabled when reduced motion is requested. The cup icons are
bottom-aligned, with the latte slightly larger than the cortado.
An alert shows the espresso and milk composition of the selected coffee.
Use the slider to choose decaf, 50% caffeine, or 100% caffeine; the emoji next
to the label changes with the selection. Levels need today's beans: decaf needs
at least one current decaf bean, 100% at least one current caffeinated bean, and
50% both. The selected level's beans appear under **Coffee beans** (decaf or
100%) or **Blended coffee beans** (50%), left-aligned. At 50%, each option
pairs one current caffeinated bean with one current decaf bean. Decaf and
100% options also show bean subtext, such as Medium roast or Nutty.
Each card shows a bottom-right passport stamp only when an origin is set.
Cards use the configured soft color or a random soft color that stays the
same while browsing. For blends, the caffeinated bean's configured color
takes precedence over the decaf bean's. Swipe or use the arrows to browse; the card in
view is selected automatically. On the last card, the previous card peeks in
from the left. Tapping a card also selects it. Links for the selected beans
appear below when available.
Levels without their beans are
crossed out and can't be chosen, and the API rejects them too. With no current
beans at all, every level stays available.
Check "Make it sweet?" to choose a required flavor from the dropdown and a
sweetness level of 25%, 50%, 75%, or 100%. The emoji next to the level changes
with the selection. No flavor is initially selected, and the level defaults to
50%.
The Place order button stays at the bottom of the screen. While the order is
being saved it is disabled and shows a loading spinner, while the full-screen
latte wave fills halfway with "Something is brewing", held for at least an extra
400 ms so it can be read. On failure, the wave drains before showing the error
and allowing a retry. On success, it rises to about 80% before opening `/orders/`,
then drains to reveal the queue. Reduced-motion preferences skip the movement.
The new-order confirmation on that page shows the order number and can turn on
browser notifications for when the order is being prepared and when it's ready
(see [Order notifications](#order-notifications)).

Each order gets a daily number: the first order of the day is `K-001`, then
`K-002`, and so on. Numbering restarts at `K-001` at midnight America/New_York
time. The API allocates numbers from an `order-counter` item in the `menu`
container; an order whose save fails may leave a gap. Orders placed before
numbering existed show `—`. Numbers appear on the order list, admin page,
confirmation, and notification titles.

A customer can't place another order while one of theirs is received,
preparing, or ready. Opening `/` with an order in progress goes straight to
`/orders/`; if the order page is already open, it shows the order in progress
and disables **Place order**. After pickup, `/orders/` shows a receipt with the
order number, date, coffee and bean details, a `$0` total, and the time from order
to preparation and ready. Customers can edit an optional note on the receipt.
The pinned **See you latte** button records completion in the order history
and returns to `/`.
The API rejects a new order with 409 until the previous one is picked up and its
receipt is completed, or the order is cancelled. Retrying the same request still
returns the original order. The rule holds even for simultaneous submissions: each customer
has one `active-order:+<phone>` lock item in the `settings` container, created or
taken over with conditional writes so only one request can claim it. The lock
passes to a new order once its receipt is completed or the order is cancelled, is released
right away when an order is rejected, and if a save fails, is kept for that
request's retry and freed after two minutes if the order was never saved.

Whether the shop is open or closed, `/orders/` shows a table of all active orders from all customers, oldest first
(FIFO), excluding cancelled and picked-up orders. Each row shows the order
number, drink, caffeine level, creamer and sweetness (if any), and current
status. All columns fit the available width on small screens by wrapping their
contents. The customer's own row is highlighted and marked **(you)** next to
the order number. The bold sans-serif
greeting reads "Brewing patience…" for active orders. While closed, the
animated sleeping squirrel and a closure notice appear above the same table.
On receipts the greeting reads
"Your patience is strong. Your coffee will be, too." The page opens fully
covered by the coffee overlay ("Something is brewing") while it checks access
and loads the queue. The overlay then drains to show the queue, receipt, or
an error. Any redirect away keeps or refills the cover so the list never
flashes on screen. The list loads once when the page opens
and updates only when **Refresh order queue** in the bottom bar is tapped. Each load
checks the caller's phone against the allow-list. Only customers with an order
in progress or an uncompleted picked-up order can open the page; anyone else,
including a customer whose order was cancelled, is sent to the order form at
`/`. Errors are shown explicitly rather than mistaken for an empty queue. The
shared queue never returns full names, phone numbers, order IDs, admin notes,
photos, bean/grind details, or push subscriptions. The separate `customerOrder`
receipt data contains only the caller's drink, bean names, status timestamps,
and editable customer note. The phone-check endpoint still returns the
configured name for an approved number.
Orders start as `received`; admins change the status on the admin page.
While their order is received, preparing, or ready, customers can cancel it
with **Cancel my order** next to their drink description on `/orders/` (see
[Order cancellation](#order-cancellation)).
Stored orders, including contact details, are kept indefinitely; they don't
expire.

## Static site generation

Next.js App Router uses `output: 'export'` to generate HTML, CSS, and JavaScript
in `out/` at build time. The phone entry page (`/start/`) is prerendered; the
order form at `/` appears after a browser-side phone check. There is no Next.js server to run in
production, and no Next.js API routes, Server Actions, or request-time rendering.

Order submission, the active queue, current coffee beans, creamer flavors, and
shop availability use the separate Azure Functions API from the browser. None
is fetched at build time or embedded in the
static HTML, so submitting orders and changing beans, flavors, shop availability,
or order statuses do not require rebuilding the site.

## App icon

The squirrel-in-a-cup mark in `public/kopi.png` is used for the favicon,
order-page wordmark, and install icons. The default favicon and general-purpose
install icons have transparent backgrounds. In dark mode the tab uses
`favicon-dark.png` with a rounded white background, and the order-page
wordmark icon gets the same treatment. The iPhone Home Screen icon
(`kopi-180.png`) and Android maskable icon (`kopi-maskable-512.png`) use opaque
white backgrounds for launcher masking. The notification icon is `kopi-192.png`.

## Creamer flavors

The **Flavors** tab on `/manage/` adds and edits **Creamer flavor** and
**Manufacturer**, with an **Available** switch for each record. Multiple flavors
can be available at once. Customer options load from Cosmos at runtime and show
`Flavor (Manufacturer)`. The only available flavor is selected automatically
when the customer chooses **Make it sweet?**; with multiple flavors, they must
choose one. With none available, creamer is disabled but unsweetened orders still
work. Loading failures are shown with **Retry flavors**, not treated as an empty menu.

Flavors share the existing Cosmos `menu` container (no infrastructure changes):

```json
{
  "id": "creamer--vanilla--example-creamery",
  "type": "creamerFlavor",
  "flavor": "Vanilla",
  "manufacturer": "Example Creamery",
  "available": true
}
```

Both text fields are required and limited to 120 trimmed characters. Admin-created
IDs use both names; edits keep the ID stable. For manually added records, use a
lowercase letter/digit/hyphen ID up to 140 characters. Only records with
`"available": true` can be ordered; the API checks again on submission and saves
the flavor name and manufacturer on the order. Later edits or availability changes
do not alter that snapshot, and retries return the saved order even if its flavor
is now unavailable. Existing orders with the old flavor IDs remain readable.
Existing production menus start with no flavors: add the actual flavor/manufacturer
records and mark them available in Manage after deployment. The local seed includes
one available sample flavor and one unavailable sample flavor; it is not production data.

## Today's coffee beans

Beans live in the Cosmos DB `menu` container. Each bean is either
**caffeinated** or **decaf**, and the menu can have multiple current beans of
either type. Decaf orders choose from current decaf beans,
full-caff orders choose from current caffeinated beans, and half-caff orders
choose a pair from all current caffeinated and decaf combinations. Subtext
(roast level, taste, and so on) appears only on single-bean drinks.

The easiest way to manage beans is the **Menu** tab on the
[admin page](#admin-page): add a bean, choose its type, edit its name, country, card color, link,
subtext, and grind sizes, and use **Add to menu** to put it on the menu for its type
(caffeinated or decaf), or **Take off menu** to remove it. The admin page
creates each bean's `id` from its name. You can also add one item per bean in
Data Explorer, with `"type": "bean"`, a `caffeine` type, and an `id` of your
choice:

```json
{
  "id": "peru-medium",
  "type": "bean",
  "caffeine": "caffeinated",
  "name": "Mt. Comfort Coffee Organic Peru Medium Roast",
  "country": "Peru",
  "color": "sage",
  "url": "https://mtcomfortcoffee.com/products/peru-medium-roast-2-5-lb",
  "subtext": ["Medium roast", "Nutty", "Chocolatey"],
  "initialGrindSize": 12
}
```

```json
{
  "id": "swiss-water-decaf",
  "type": "bean",
  "caffeine": "decaf",
  "name": "Swiss Water Decaf",
  "initialGrindSize": 16
}
```

Then point the `current-beans` item at the beans you are using; list any number
of bean IDs for each type, or use an empty list to leave that type off the menu:

```json
{ "id": "current-beans", "caffeinatedBeanIds": ["peru-medium"], "decafBeanIds": ["swiss-water-decaf"] }
```

To switch beans without the admin page, open the Cosmos DB account in the Azure
portal, go to **Data Explorer > kopi > menu > Items**, and edit
`current-beans`; keep old bean items so you can switch back. `url` is optional;
only `https://` links are shown, and they open in a new tab. Other values
display the name without a link. Names are limited to 120 characters. Visitors
see the change within about a minute; no deployment is needed. A current bean that is missing, isn't
`"type": "bean"`, or has the other caffeine type is ignored, and the bean
options are hidden when neither type has a valid bean or the API is unavailable.

Beans saved before types existed have no `caffeine` field. They count as
caffeinated, the admin page marks them **Choose a type**, and editing one
requires choosing a type. Saving also removes the retired `decafBeanTypeId`
link. Older `current-beans` items with `caffeinatedBeanId` and `decafBeanId`
(or only `beanId`, which counts as caffeinated) still work. A bean that is on
the menu can't change type; take it off the menu first.

Grind sizes are optional numbers or short text (up to 40 characters) and are
never shown to customers. Each menu bean has an `initialGrindSize` for its own
drinks: 100% or decaf. A 50% drink uses the starting point for the exact pair
instead. Existing menu records with `grindSize` (or older bean fields like
`fullCaffGrindSize`) still work; editing them saves `initialGrindSize`.
Use **Add a blend** on the Menu tab to choose a caffeinated bean, a decaf bean,
and an optional initial grind size. If there's only one bean of either type,
the form selects it for you.
Blend creation requires at least one explicitly caffeinated bean and one
explicitly decaf bean; beans marked **Choose a type** aren't eligible until
their type is assigned.
Saved blends are listed with the current pair first and can be edited. If
today's pair has no blend, it has no initial grind size. Blends are saved in
the menu container as:

```json
{
  "id": "half-caff--peru-medium--swiss-water-decaf",
  "type": "halfCaffBlend",
  "caffeinatedBeanId": "peru-medium",
  "decafBeanId": "swiss-water-decaf",
  "initialGrindSize": 13
}
```

Each new order snapshots its beans in `beans` and records the original
grinder's initial setting as a legacy fallback: in the bean snapshot for
single-bean orders and under `halfCaffBlend` for half-caff orders. The actual
`grindSize` starts unset and is saved with the grinder profile when the
barista chooses a setting:

```json
"beans": {
  "caffeinated": { "id": "peru-medium", "name": "Peru", "url": null },
  "decaf": { "id": "swiss-water-decaf", "name": "Swiss Water Decaf", "url": null }
},
"halfCaffBlend": {
  "id": "half-caff--peru-medium--swiss-water-decaf",
  "caffeinatedBeanId": "peru-medium",
  "decafBeanId": "swiss-water-decaf",
  "initialGrindSize": 13,
  "grindSize": null
}
```

In **Manage → Menu**, use **Active grinder** to switch between named profiles.
Use **Add & use grinder** for a new grinder or a calibration that needs fresh
settings. Each profile has its own **Initial grind size** for each bean or
blend. Existing untagged shots and starting settings belong to **Original
grinder**. Switching back restores that profile's settings and history; work
already in **Preparing** keeps its recorded grinder.

**Preparing** shows any grind recommendation first, then the grinder profile
and grind size for orders with saved beans. Grind history stays below. An order's
saved grind is prefilled only if it matches the profile being used. Otherwise,
the latest matching **Good shot** is prefilled, falling back to that profile's
initial setting. **Finer (slower)** and **Coarser (faster)** each have buttons
for one or two steps. When the dialog recommends a direction, it puts that row
first and makes its buttons larger. The signs follow the grinder's shot history. If the
direction is unknown, the dialog assumes lower numbers are finer and prompts
you to check the dial. **Use latest Good size** restores the
last matching Good size. **Start preparing** saves the size and moves the order
to Preparing; adjustment buttons don't save
automatically. Named (non-numeric) settings can still be typed manually.
On grinders where lower numbers mean finer, go lower to slow a fast,
underextracted shot, or go higher to speed up a slow, overextracted shot.
At **Ready**, the grind used enters history. The 11-point shot-quality slider
starts at **0** (**Good shot**) and saves that rating even if you leave it
untouched. **-5** is much too fast, **+5** is much too slow, and each point away
from the center recommends that many grind steps finer or coarser. Use
**Clear rating** to leave the shot unrated. An optional shot time in seconds
can also be recorded. Grind history uses prior results to
translate the physical direction (finer or coarser) into a numeric grind
setting when it has enough information about how that grinder is numbered;
otherwise it recommends physical steps without guessing a number.
Use **Edit shot details** on **Ready**, **Picked up**, or **Completed** orders
with a recorded grind to correct the grind size, grinder profile, or shot rating.
Saving updates grind history without changing the order's status, shot time, or
the grinder's initial size. If you move an order back to **Preparing** and
change the grind size, the old rating is cleared and the new shot enters
history when marked **Ready** again.
**Grind history** is read-only. It shows the 10 latest recorded grind sizes,
results, and dates for that grinder and bean or exact blend, including in
**Past orders**. Cancelled orders have no edit action for grind details.
Both history views show the adjustment guidance first when available. Otherwise,
they highlight the latest **Good shot** from another order with the same grinder
and bean or exact blend, even if it is older than the latest 10 grind records.
**Use latest Good size** is available in the editor even when there is a
suggestion. Saving changes the order without changing the menu setting.
Without a saved setting or a recorded Good shot, no grind setting is guessed.
Marking an order **Ready** does not change the grinder's **Initial grind
size**. Edit that setting for the bean or blend in **Manage → Menu**.
Grind history and shot feedback aren't returned to customers, and they're kept
with the order.

## Admin page

`/manage/` shows the 200 most recent orders, with customer name and phone
number, and moves each order through `received` → `preparing` → `ready` → `picked-up`.
The **Current order** tab lists received, preparing, and ready orders oldest
first (first in, first out); the **Past orders** tab lists picked-up and
cancelled orders, most recent first. Each tab shows its order count. Each order
shows buttons for the next and previous step, plus **Cancel**, which asks for
a reason (see [Order cancellation](#order-cancellation)) before changing the order. A cancelled order can be reopened
as `received`. Each status change only applies if the order still
has the status shown on the page; if it changed meanwhile (for example, the
customer cancelled it), the page reloads the orders and says so instead of
reviving a cancelled order. Every status change is recorded with
its time in the order's `statusHistory`, and orders that are ready or picked up
show how long they took from Preparing to Ready (using the latest Preparing
before the latest Ready). Admins can add, edit, or clear a note of up to 500
characters on any order (**Add note**); notes are only shown to admins, never to
the customer or in notifications. The **Menu** tab adds and edits coffee
beans and sets the current caffeinated and decaf beans, the **Flavors** tab manages
creamer flavors and availability, and the **Customers**
tab adds or removes allowed phone numbers and edits customer names. New or
edited names must contain 3 to 80 characters after trimming; existing shorter
or blank names continue to work until edited. It is not linked from the order page and asks
search engines not to index it.
In **Manage → Barista**, turn off **Shop open** to close immediately without
changing the schedule. Turn on **Use scheduled hours**, select the opening days,
enter the opening and closing times, and click **Save hours**. Hours use Eastern
Time (`America/New_York`) and follow daylight saving time. A closing time earlier
than opening time applies to the next day. With scheduled hours off, the master
switch alone controls availability. The shop defaults to open.
During a scheduled closure, **Place order** becomes a two-line button:
**SHOP'S CLOSED.** above **Order anyway**, with a sleeping squirrel icon.
The next opening in Eastern Time appears above the button and customers can
order for later. Turning off **Shop open** shows only **SHOP'S CLOSED** on the
disabled checkout button, regardless of the schedule. The `/orders/` page still
shows **Shop's closed.** with a single sentence saying the order won't be
prepared until the shop opens, including the next opening for scheduled
closures. The squirrel naps on the beach above the queue and wags its tail
and floats Zs in both places unless reduced motion is requested.

For an unfinished picked-up order, **Complete order** on the **Past orders**
tab closes the customer's receipt and allows them to order again, just like
**See you latte** on the receipt. The order keeps its `picked-up` status,
gains a **Completed** badge, and records the completion time with `by: "admin"`
in `statusHistory`. Orders completed by the customer show the same badge.
The completion button disappears for either kind of completion. Once completed,
the order is final: the previous-step and **Cancel** buttons are removed, and
the API rejects status changes and cancellations. Shots, notes, and photos can
still be edited. Both order
lists load when you open Manage. Use **Refresh** to check for new orders or
changes made elsewhere. Customer receipt notes appear read-only under
**Customer note**, separate from the editable admin-only note.

### Coffee photos

Choosing **Ready (optional photo)** on an order opens **Mark coffee ready**
before the status changes. **Take photo** opens the camera on a phone (or a
file picker on a computer); **Upload photo** opens a picker for an existing image
without requesting the camera. Choose
**Mark ready with photo**, or **Mark ready without a photo** to skip the photo.
The browser converts photos (including iPhone HEIC) to JPEG at up to 1600 pixels.
On the order card, click **View photo** to see the picture in a dialog without
leaving Manage. On **Past orders**, use **Retake photo** or **Upload replacement**
in that dialog, then click **Save photo**.
For an uncompleted picked-up order with a saved photo, **Ready (keep photo)** moves it back
to Ready directly without opening the photo dialog or uploading a photo.
When the photo dialog is open with an existing photo, **Mark ready with photo**
also leaves the saved photo untouched.
For a past order without a photo, **Add photo** opens the same dialog.
Adding or replacing a photo does not change the order's status or send a status notification.

Photos are stored as `{photoId}.jpg` in the `coffee-photos` Blob container in
the Functions storage account (Azurite locally). Like orders, they never
expire. Each blob's metadata records the coffee, caffeine level, and time taken,
but not customer details. The order saves `photo: { id, takenAt }`. The API
serves photos at `/api/photos/{photoId}.jpg` without admin access, so anyone with
a photo's random URL can view it. The container itself stays private.
Run **Deploy Azure infrastructure** once to create the container and raise the
API request limit to 1 MiB for uploads.

Admins sign in on `/start/` with their phone number plus an admin passcode,
entered after pressing **Promo code (optional)**, and are sent to `/manage/`. A number is
an admin's when its `allowed-phones` entry has `"isAdmin": true`, set with
**Administrator access** on the **Customers** tab or in Data Explorer (see
[Allowed phone numbers](#allowed-phone-numbers)). An admin's number without a
valid passcode, or with a wrong one, gets the same 403 "not part of the Kopi
club" answer as a number that isn't on the list, everywhere: phone checks,
ordering, the queue, and cancelling. Other numbers don't need a passcode, and
entering one doesn't make them admins.

Passcodes must be at least 8 characters; shorter ones are ignored. Longer
random passcodes are much harder to guess, because the API has no lockout or
rate limit. To generate one:

```sh
openssl rand -base64 12
```

Save them, comma-separated, as the `ADMIN_PASSCODES` repository secret, then
run **Deploy Azure infrastructure** (the infrastructure workflow fails if the
secret is missing). Any admin can use any of the passcodes. After sign-in the
phone cookie keeps the passcode for 30 days, and the admin page sends the
number and passcode in `X-Admin-Phone` and `X-Admin-Passcode` headers, checked
on every request. To revoke one admin, turn off **Administrator access** or
remove the number; changing `ADMIN_PASSCODES` signs out every admin still
using an old passcode. Entries saved before admin flags existed have none, so
set `"isAdmin": true` on your own entry in Data Explorer to get into `/manage/`
the first time, or if no admin remains.

## Order notifications

Admins can select **Notify me about new orders** on the **Barista** tab of `/manage/`
in each browser they want to alert. Tapping an alert opens Manage. Alerts stay
on after sign-out, so use **Turn off new order alerts** before leaving a shared
device. This does not disable customer updates. `POST /api/manage/push-subscription`
requires admin access and stores admin browser subscriptions in the `settings` container.
Only newly created orders trigger alerts, not retries. The API checks admin
membership before delivery and removes expired or revoked subscriptions.

After ordering, the top of `/orders/` shows **Your order K-001 is received.**
When notifications are available, the bottom bar shows **Notify me on order updates**,
then **or**, then **Refresh order queue**.
The notification button is available while the customer's order is received or being prepared,
including on later visits or in another browser such as the iPhone Home Screen app. All browsers
save subscriptions through `PUT /api/orders/push-subscription`, which checks the phone number like
cancelling does. The button stays visible and disabled while notifications are
turning on, after they're enabled, or when permission is denied.
Once enabled, the disabled button reads **No need to go nuts refreshing. We will keep you posted.**
If permission is denied, the page shows **Notifications blocked**. The browser
asks for permission, and the order saves a web push subscription. The browser
remembers which phone number turned notifications on (in `localStorage`), and
only that customer's later orders from the same browser reuse the subscription
automatically, so they tap the button once (again only if they block
notifications or the browser drops the subscription). Another customer signing
in on the same browser sees the button instead of silently receiving the first
customer's subscription; if they turn it on, the browser follows their orders
from then on. Orders that already saved the subscription keep it. When an admin
marks the order `preparing` (**Preparing your Kopi**: "Alex, your decaf latte is
being prepared.") or `ready` (**Kopi is ready!**: "Alex, your half-caff cortado is
ready for pickup."), the API sends a notification, even if
Kopi is closed. Each is a separate notification, so both stay in the
notification center. If the order has a [coffee photo](#coffee-photos), the
ready notification shows it; Android and desktop Chrome and Edge display it,
while Safari and iPhone ignore it. Tapping either opens the orders page. Other status changes don't notify, and a
notification failure never blocks the status change. Subscriptions that the
push service reports as expired are removed from the order.

- Android, desktop Chrome, Edge, Firefox, and Safari show the button directly.
  On desktop, the browser must be running to receive the notification.
- On iPhone and iPad (iOS 16.4+), web push only works for sites added to the
  Home Screen. In a Safari tab the confirmation explains how: tap Share, then
  **Add to Home Screen**, and open Kopi from its icon. The Home Screen app
  keeps its own cookies, so the phone number is entered once more there; an
  order placed in Safari then shows the button on `/orders/`. A Home Screen app
  on an older iOS is asked to update instead.
- If notifications are blocked, the confirmation says so; allow them in the
  browser's site settings.

Web push uses the browsers' free push services (Google, Mozilla, Apple, and
Microsoft); there is no per-message cost. The API only sends to those push
services. Notifications contain the customer's name and coffee, never the
phone number, and the payload is encrypted end to end.

The button appears only when the site is built with the public VAPID key.
Generate a key pair once:

```sh
npx --prefix api web-push generate-vapid-keys --json
```

Save `publicKey` and `privateKey` as the `WEB_PUSH_PUBLIC_KEY` and
`WEB_PUSH_PRIVATE_KEY` repository secrets, then run **Deploy Azure
infrastructure** (which gives the API both keys) and **Deploy Azure
application** (which builds the public key into the site as
`NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`). Both workflows read the same secret, so the
site and API always use the same key. Without the keys, notifications are
turned off. Keep the same keys: changing them requires both deployments and
invalidates existing subscriptions until customers turn notifications on again.
For local development, put both keys and a `WEB_PUSH_SUBJECT` (a `mailto:` or
`https:` contact) in `api/local.settings.json`, set
`NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY` in `.env` to the same public key, and restart
both. Browsers allow service workers on `http://localhost`, so notifications
work locally too.

## Order cancellation

While their order is received, preparing, or ready, the customer sees
**Cancel my order** next to their drink description on `/orders/` and confirms in a dialog.
Like the queue, it uses the phone number saved in the browser's cookie: the
API rechecks the allow-list and cancels only that phone's in-progress order
with the order number shown on the page (never the private order ID). The write
is conditional on the order still being received, preparing, or ready, so a
pickup or cancellation that lands first wins and the customer is told the order
can no longer be cancelled. The cancellation is added to the order's
`statusHistory` (marked `"by": "customer"`), the customer can order again right
away, and admins can still reopen it.

Admins cancel from **Manage** with **Cancel**, choosing a reason: **Ran out of
coffee beans**, **Creamer is out**, **Machine is out**, or **Other…** (free text,
up to 200 characters). The `statusHistory` entry is marked `"by": "admin"` with
the `reason`, and cancelled cards show it. A customer with notifications on gets
a push notification with the reason that opens the order form. On the order
form, the customer sees a notice with the reason whenever their latest order is
an admin cancellation. Closing it saves `cancellationSeenAt` on the order (the
time of that cancellation), so it stays closed on every device; placing a new
order also replaces it. If the order is reopened and cancelled again, the
notice shows again.

## Allowed phone numbers

Only phone numbers on an allow-list can enter the order page or place
orders; others get "Your phone number is not part of the Kopi club yet." Add
or remove numbers and names on the admin page's **Customers** tab, or in
**Data Explorer > kopi > settings > Items**, create or edit the item with `id`
`allowed-phones`:

```json
{
  "id": "allowed-phones",
  "phones": [
    { "phone": "+12345678900", "name": "Alex", "isAdmin": true },
    { "phone": "+19998887777", "name": "" }
  ]
}
```

Each number is `+` followed by 11 digits; spaces, dashes, and parentheses in
the list are ignored. `isAdmin` is optional; only `true` grants admin access,
and only together with an admin passcode. New or edited customer names in Manage must contain
3 to 80 characters after trimming. Existing data may still use shorter names
or `""` for a generic greeting. Each
number must occur only once. **Replace existing string-only entries with
objects containing `phone` and `name` before those customers can order.** Changes apply to the
next check and order; missing, malformed, or duplicate entries are
rejected. The same data-plane role used for coffee beans lets you edit this item.

This is an allow-list, not identity verification: anyone who knows an approved
number can use it, see its configured name, or, while that number has an
order in progress, view the masked active-order queue. It does not prove phone ownership or prevent number guessing.
Masking is not full anonymity: the number of `*` reveals the name's length.
Legacy names of one or two characters are fully masked in other customers'
queue views.

## Local development

Local development uses the Cosmos DB emulator in Docker; production uses Azure
Cosmos DB. Use Node.js 22.12+ (22.x), Azure Functions Core Tools v4, Azurite
(for Functions host storage), and Docker.

```sh
npm ci
npm --prefix api ci
```

Create the Cosmos emulator container below, then run `npm run setup` (or the
VS Code task **Kopi: seed**; **Kopi: setup** also runs both installs above and
starts everything). Setup preserves existing configuration: it
creates `.env` and `api/local.settings.json` from the examples if missing,
generates local web push keys and copies the public key into `.env`, sets the
admin passcode to `12345678` if none is set, starts the emulator container,
waits until it's ready, and resets local Cosmos orders, menu, settings, and customer stats.

**Every seed run deletes all existing orders, menu, settings, and customer stats
in the configured local Cosmos emulator containers.** Azurite photos and Azure
production data are not touched.

Start the Cosmos DB for NoSQL emulator. Keep its ports bound to loopback: the
emulator doesn't enforce authentication.

```sh
docker run --detach --name kopi-cosmos-emulator \
  --publish 127.0.0.1:8081:8081 \
  --publish 127.0.0.1:8080:8080 \
  --publish 127.0.0.1:1234:1234 \
  --mount type=volume,source=kopi-cosmos-data,target=/data \
  --env ENABLE_TELEMETRY=false \
  mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-latest
```

Once `curl --fail http://127.0.0.1:8080/ready` succeeds and
`api/local.settings.json` is configured, you can rerun just the seed from the
repository root:

```sh
node api/scripts/seed-cosmos-emulator.js
```

The sample menu allows an admin account (printed by `npm run setup`) and a
non-admin Developer account, and sets a sample caffeinated bean and a sample
decaf bean as current, with sample subtext. It seeds **Original grinder** and **Demo grinder**,
with Original active. The sample beans and half-caff blend have different
starting grinds for Demo. Developer has three sample orders: `K-001` is
completed with a **Good shot** at grind 14 on Original; `K-002` is a received
half-caff latte with gingerbread creamer and no chosen grind; and `K-003` is
completed with a **Good shot** at grind 18 on Demo. Open **Preparing** on
`K-002`: Original suggests 14, while switching to Demo suggests 18 (or its
initial grind of 19 if the shot is unrated). `K-004` is rated **3/5 too fast**
at grind 21 on Demo, so its history suggests 3 steps finer (grind 18). The next
order that day is `K-005`.

`npm run dev:all` in any terminal starts the Cosmos emulator container, Azurite (data in
`.azurite/`), the Functions API, and the site with labeled output in one
terminal; press Ctrl+C to stop them all. It switches to the Node.js version in
`.nvmrc` when nvm is installed, even if your default is older, and `npm start`
in `api/` runs Core Tools v4 through `npx`, so no global install is needed.

Starting again restarts: it first stops the site (port 5173) and Functions API
(port 7071) if they were started from this checkout or from a folder that has
since been deleted (such as a removed worktree), and reports anything else
holding those ports instead of stopping it. If Azurite is already listening on
port 10000, it is reused. `npm run dev:reload`
also stops Azurite started from this checkout or a deleted folder, so an earlier
`dev:all` terminal exits, then starts everything again.
Use it after changing API code, which the Functions host doesn't reload on its
own. `npm run dev:stop` stops
the site and API without starting them again; Azurite and the Cosmos emulator
keep running.

In VS Code, use **Terminal > Run Task**:

- **Kopi: setup**: first run or a clean slate. Stops everything, runs both
  installs, runs `npm run setup` (config and reseed), then starts all services.
- **Kopi: dev** (Shift+Cmd+B): `npm run dev:reload`, restarting all services
  without reinstalling or reseeding. Run it after API changes; Next.js reloads
  on its own.
- **Kopi: seed**: `npm run setup` only, to reseed local data.
- **Kopi: rebuild customer stats**: scans orders in the configured local
  Cosmos emulator and rebuilds customer stats without reseeding.
- **Kopi: finalize year stats**: prompts for a recap year and writes its
  summaries to the local emulator. Rebuild first to include seeded or updated orders.
  Both stats tasks use
  `api/local.settings.json` and refuse to run against Azure.

Running **Kopi: setup** or **Kopi: dev** again restarts it without a prompt.

In the GitHub Copilot app, review and accept the repository configuration,
then run **Kopi: dev**. Like the VS Code **Kopi: setup** task, it stops
everything, runs both installs, runs `npm run setup` (config and reseed), then
starts the Cosmos emulator, Azurite, Functions API, and site at
`http://localhost:5173`, so it works in a fresh worktree. It sets
`KOPI_DEV_FORCE=1`, so a site or API on ports 5173 or 7071 started from another
checkout or worktree is stopped instead of blocking the restart. **Kopi: seed**
runs `npm run setup` only, to reseed local data.

Or start Azurite separately, then start the API and frontend in separate terminals:

```sh
cd api
npm start
```

```sh
npm run dev
```

Next.js development runs at `http://localhost:5173`, matching local Functions
CORS. The example frontend configuration calls `http://localhost:7071/api`.
If you change the development port, update local CORS.
In `npm run dev`, use the cookie icon in the top-right corner of the order
page to clear the saved number and return to the phone number entry screen.
The emulator seed includes admin `+12345678900` and non-admin Developer
`+12345678901`. To open `/manage/`, enter the admin number on `/start/` with
the promo code `12345678` from the example `api/local.settings.json`; enter the
Developer number to order. The local passcode is for development only; deployed
admin passcodes come from the `ADMIN_PASSCODES` repository secret.

The example Functions settings set `KOPI_COSMOS_EMULATOR` to `"true"` with an
empty `COSMOS_ENDPOINT`. The emulator setting only works in local Functions
development; deployed Function Apps always use Azure Cosmos DB through
`COSMOS_ENDPOINT` and their managed identity. Data survives restarts in the
`kopi-cosmos-data` Docker volume. Use `docker start kopi-cosmos-emulator` to
start the same container again, and open [Data Explorer](http://127.0.0.1:1234)
to inspect local data.

To keep existing emulator data instead of reseeding, stop the local API and add
`"COSMOS_SETTINGS_CONTAINER": "settings"` and
`"COSMOS_CUSTOMER_STATS_CONTAINER": "customer-stats"` to `api/local.settings.json`.
With the emulator running, use the actual container names from that file.
If you haven't already moved shop settings and the allow-list, run:

```sh
AZURE_FUNCTIONS_ENVIRONMENT=Development KOPI_COSMOS_EMULATOR=true COSMOS_ENDPOINT= \
  COSMOS_DATABASE=kopi COSMOS_CONTAINER=orders COSMOS_MENU_CONTAINER=menu \
  COSMOS_SETTINGS_CONTAINER=settings node api/scripts/migrate-settings.js
```

If the locks and stats still live in `menu`, move those separately:

```sh
AZURE_FUNCTIONS_ENVIRONMENT=Development KOPI_COSMOS_EMULATOR=true COSMOS_ENDPOINT= \
  COSMOS_DATABASE=kopi COSMOS_CONTAINER=orders COSMOS_MENU_CONTAINER=menu \
  COSMOS_SETTINGS_CONTAINER=settings COSMOS_CUSTOMER_STATS_CONTAINER=customer-stats \
  node api/scripts/migrate-operational-data.js
```

The scripts create the new emulator containers if needed. Restart the API only
after the applicable copies verify successfully.

Without `NEXT_PUBLIC_API_BASE_URL`, the site explains that ordering
is unavailable and disables submission. No customer data or credentials belong
in a `NEXT_PUBLIC_` variable: these are embedded in the public JavaScript bundle
at build time. Rebuild the site after changing the API URL.

### Azure development account

To test against a separate Azure development Cosmos account instead, set
`KOPI_COSMOS_EMULATOR` to `"false"` and fill in
`COSMOS_ENDPOINT` in `api/local.settings.json`. Sign in with `az login`; your development identity
needs the Cosmos DB Built-in Data Contributor **data-plane** role on the `kopi`
database, which covers `orders`, `menu`, `settings`, and `customer-stats`. Azure subscription
Contributor alone does not grant data access. For example, an administrator can
run:

```sh
az cosmosdb sql role assignment create \
  --resource-group "$RESOURCE_GROUP" --account-name "$COSMOS_ACCOUNT" \
  --principal-id "$(az ad signed-in-user show --query id -o tsv)" \
  --role-definition-id 00000000-0000-0000-0000-000000000002 \
  --scope /dbs/kopi
```

```sh
npm --prefix api test
npm test
```

With Azure CLI and Bicep installed, validate the infrastructure template separately:

```sh
az bicep build --file infra/main.bicep --stdout > /dev/null
```

`npm test` builds the static export and checks that the `/start/` entry page is prerendered,
the bean line is not baked into the HTML, and referenced assets exist.
Use `npm run preview` to serve the generated `out/` directory locally. Do not
use `next start` for this static export.

## Year-in-review stats

The orders change feed keeps one internal `customer-stats:<phone>:<year>`
document per customer and New York order year in Cosmos `customer-stats`. It tracks
picked-up and cancelled orders; reopening an order removes its entry.
Creamer and bean display names come from the order when available. Legacy
creamer IDs use the menu label at first projection, or the ID if no label
can be resolved. Stats are not exposed by the public API or site.

Calendar patterns use the order placement date and hour in `America/New_York`,
even if pickup crosses midnight or New Year's. Preferences and activity
count pickups only. Weekly streaks start on Monday, gaps count calendar days
between pickup-order dates, and wait time runs from placement to the last
ready transition. A cancelled order counts only toward cancellations.
Shop ranking includes customers with at least one pickup. Ties share a rank
and percentile (the percentage of pickup customers with the same or fewer
cups); the top 10% cutoff rounds up and includes all customers tied at it.

The feed maintains stats in Azure. To populate stats from seeded local orders
or repair missing projections, run the rebuild script from `api/`. Set
`COSMOS_ENDPOINT`, `COSMOS_DATABASE`, `COSMOS_CONTAINER`,
`COSMOS_MENU_CONTAINER`, and `COSMOS_CUSTOMER_STATS_CONTAINER` for the intended
account. In Azure, use an identity with Cosmos data-plane read access to
`orders` and `menu` and read/write access to `customer-stats`.

```sh
node scripts/rebuild-customer-stats.js
```

The rebuild scans retained orders without writing a completion marker.
It cannot recover expired orders; hard deletes are not delivered by the
latest-version feed.

The `finalizeYearInReview` Azure Function runs every December 26 at 12:05 a.m.
New York time. Let the change feed catch up before finalizing. It uses
orders placed through December 25 in New York and compares the prior year
through the same date. It freezes each customer's `summary` and writes
`shop-stats:<year>` in `customer-stats` with totals, the most popular drink, and the ranking
breakdown by cup count. Both include `throughDate`. Orders placed December
26–31 still update live stats but are not part of the recap.

The timer skips a published recap. If the run failed, or if you need to
refresh the recap after a late correction to an eligible order, rerun
finalization with the same environment settings:

```sh
node scripts/finalize-year-stats.js 2026
```

The default local emulator setup does not register the triggers. To run the
scripts locally, point them at a seeded emulator database using
`AZURE_FUNCTIONS_ENVIRONMENT=Development`, `KOPI_COSMOS_EMULATOR=true`, a blank
`COSMOS_ENDPOINT`, and the database and container settings above.

**Privacy:** Customer stats retain canonical phone numbers and order details
indefinitely. Restrict Cosmos data access and handle any required deletion in
both source orders and customer stats; rebuilding can recreate a stats record
while its source orders still exist.

## Deploy to Azure

`infra/main.bicep` creates:

- Azure Static Web Apps (Free) for the Next.js static export.
- A Flex Consumption Function App (Node.js 22, 512 MB instances, up to 40
  instances) and its private host storage, including a private blob container
  for the deployed Functions package.
- Serverless Cosmos DB for NoSQL with a `kopi` database containing `orders`,
  `menu`, `settings`, `customer-stats`, and change-feed `leases` containers, all partitioned by `/id`
  with no default expiry.
- A system-assigned Function identity with Cosmos data access scoped per
  container: read/write on `orders`, `menu`, `settings`, `customer-stats`, and `leases`.
  Cosmos key authentication is disabled; no Cosmos key reaches the site.

These are public-network services secured with TLS and Cosmos identity-based
authorization, not private-endpoint resources. Host and deployment storage use
an account key in Function App settings, so the Contributor deploy identity
doesn't need to create role assignments; deployment outputs contain no secrets.
Azure charges may apply, particularly for storage and Cosmos.

The template provisions infrastructure, **not application code**. Use an Azure
subscription and credentials authorized to create the resources and Cosmos SQL
role assignments. Choose a region supporting Flex Consumption and serverless
Cosmos. Static Web Apps has its own region parameter, defaulting to `eastus2`.
Cosmos DB also has its own region parameter, `cosmosLocation`, set to `eastus2`
in `infra/main.bicepparam` because East US had no capacity for new accounts.
Use only lowercase letters and digits for `namePrefix`.

### GitHub Actions

There are exactly two deployment workflows, both deploying only from `main`:

| Workflow | Automatic push trigger | Deploys |
| --- | --- | --- |
| `deploy-infra.yml` | `infra/**` or its own workflow file | Bicep resources and configuration only |
| `deploy-app.yml` | `app/**`, `public/**`, `api/**`, `test/**`, root package manifests, `next.config.*`, `.env.example`, or its own workflow file | Function code and the Next.js static export only |

Markdown-only changes, including files under the watched directories, do not
deploy anything. Both workflows also support
manual runs from the Actions tab. Editing an infrastructure file does not
automatically redeploy application code, and app deployments never run Bicep.
Changes that touch both sets of paths trigger both workflows.

One-time setup:

1. Create the Azure resource group `kopi` in a region supporting the services
   above. The workflows do not create it. Both workflows hardcode this name in
   their `AZURE_RESOURCE_GROUP` environment value; edit both to use another.
2. Configure an Entra app registration or user-assigned managed identity for
   GitHub OIDC. Trust issuer `https://token.actions.githubusercontent.com`,
   audience `api://AzureADTokenExchange`, and the repository's **`main`
   branch** subject. This repository uses immutable subjects, so the subject
   is `repo:kelvien@5264624/kopi@1486185626:ref:refs/heads/main` (the legacy
   format is `repo:kelvien/kopi:ref:refs/heads/main`). Deploy jobs run only
   on `main` and do not use a GitHub environment.
3. Grant the deployment identity Contributor on the resource group, or an
   equivalent custom role allowing these resources, Cosmos SQL role assignments,
   Function code deployment, and retrieving the SWA deployment token.
4. Add repository secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
   `AZURE_SUBSCRIPTION_ID`, and `ADMIN_PASSCODES` (see
   [Admin page](#admin-page)), plus optional
   `COSMOS_DATA_EDITOR_PRINCIPAL_IDS` for Data Explorer editing and optional
   `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` for
   [order notifications](#order-notifications). No Azure client secret or Function publish
   profile is required.
5. Edit `infra/main.bicepparam` for your resource prefix, SWA region, and any
   additional allowed browser origins.
6. Run **Deploy Azure infrastructure** successfully first. For a new empty
   deployment, create the initial `allowed-phones` document in `settings`,
   then run **Deploy Azure application**. If upgrading an older deployment
   that still stores settings, locks, or stats in `menu`, complete the applicable
   cutovers below before deploying the new app.

### Cosmos settings cutover

The original settings cutover moves shop hours/status, grinder profiles, the
customer allow-list, and admin push subscriptions to `settings`. If they're
already there, don't rerun this cutover. The catalog, current-bean selection,
and order counter stay in `menu`.

1. Run **Deploy Azure infrastructure** to provision `settings` and grant the
   Function App access. Do not deploy the new application until the copy verifies.
2. Pause traffic to the old API and wait for in-flight requests to finish.
   Settings writes include automatic cleanup of admin push subscriptions on
   order creation, not just edits on the Manage page.
3. Use `az login` with an identity that can read `menu` and read/write `settings`
   through Cosmos data-plane RBAC. From a checkout with API dependencies
   installed, set `COSMOS_ENDPOINT` to the intended account's HTTPS endpoint
   and run:

   ```sh
   KOPI_COSMOS_EMULATOR=false COSMOS_DATABASE=kopi COSMOS_CONTAINER=orders \
     COSMOS_MENU_CONTAINER=menu COSMOS_SETTINGS_CONTAINER=settings \
     node api/scripts/migrate-settings.js
   ```

4. After the script verifies the copy, run **Deploy Azure application** from
   `main`. Before reopening traffic, verify phone access, shop status, and the
   Manage menu against the new deployment. Keep the legacy records until the
   cutover is verified.

The migration never deletes or overwrites documents. It can resume an
identical partial copy, but stops on differences or unexpected destination
records. Resolve and verify any mismatch before deploying. Once writes resume
on the new API, the old copies are stale; do not roll back to the old API
without reconciling settings first.

### Cosmos operational data cutover

For deployments upgrading from `menu`-backed stats and locks, pause automatic
application deployments **before merging** the storage change. Leave
**Deploy Azure infrastructure** enabled. Don't run the new API until both
copies verify. Fresh deployments with no legacy records don't need this cutover.

1. Disable **Deploy Azure application** in GitHub Actions and make sure no
   application deployment is queued or running. After merging, run **Deploy
   Azure infrastructure** to provision `customer-stats` and its data-plane role.
2. Pause production API traffic and drain in-flight orders and the order
   change feed. Quiesce the old Function App before copying so it cannot
   advance its change-feed checkpoint or write locks or stats during the copy.
   Keep traffic paused through deployment and verification.
3. Use `az login` with Cosmos data-plane read access to `menu` and read/write
   access to `settings` and `customer-stats`. From the repository root with API
   dependencies installed, set `COSMOS_ENDPOINT` to the intended Azure account
   and run:

   ```sh
   KOPI_COSMOS_EMULATOR=false COSMOS_DATABASE=kopi COSMOS_CONTAINER=orders \
     COSMOS_MENU_CONTAINER=menu COSMOS_SETTINGS_CONTAINER=settings \
     COSMOS_CUSTOMER_STATS_CONTAINER=customer-stats node api/scripts/migrate-operational-data.js
   ```

4. After the copy verifies, re-enable **Deploy Azure application** and run it
   from `main`. Verify the new API uses `settings` for locks and `customer-stats`
   for projections before reopening traffic. Do not reset the change-feed
   leases: the new handler continues from the existing checkpoint.
5. Once you no longer need the old version for rollback, remove only the legacy
   `active-order:*`, `customer-stats` and `shop-stats` documents, and the
   `backfill:customer-stats:v1` marker from **`menu`**. The script does not copy
   the marker or delete anything. Keep the order counter in `menu`.

The migration can resume identical partial copies and rejects conflicting
destination records. Once the new API writes to the new containers, do not roll
back to the old API without reconciling those records first.

Both workflows use `ubuntu-latest`. The app caches npm downloads using the root
and API lockfiles. Both deployment jobs time out after 10 minutes.

Workflow-level concurrency cancels outdated runs of the same workflow and branch.
Deploy jobs also share the `azure-production` concurrency group so app and
infrastructure deployments do not overlap or cancel each other. This does not
enforce infrastructure-first ordering. GitHub retains only one pending job in
that shared group; a newer pending job can replace an older one. Check both
workflow results after combined infra/app pushes and rerun a skipped or canceled
deployment if needed. Cancellation does not roll back changes already sent to Azure.

The app workflow installs dependencies, tests the API, builds and checks the
static export, deploys the Function, and uploads `out/` to SWA. It retrieves the
SWA deployment token using the OIDC-authenticated Azure session and masks it
before passing it to the deployment action. No long-lived Azure login secret
or manually maintained SWA token is stored in GitHub. An API deployment and a
site deployment are sequential, not an atomic release.

GitHub Pages is no longer deployed by this repository. Existing Pages content
and custom-domain DNS are not automatically removed or moved; configure the
custom domain in SWA and update DNS when ready.

### Manual deployment

The equivalent infrastructure and app deployment steps can also be run locally:

```sh
az login
az account set --subscription YOUR_SUBSCRIPTION_ID
RESOURCE_GROUP=kopi
az group create --name "$RESOURCE_GROUP" --location eastus2
az deployment group create \
  --name kopi --resource-group "$RESOURCE_GROUP" \
  --template-file infra/main.bicep \
  --parameters infra/main.bicepparam

FUNCTION_APP=$(az deployment group show -g "$RESOURCE_GROUP" -n kopi \
  --query properties.outputs.functionAppName.value -o tsv)
STATIC_WEB_APP=$(az deployment group show -g "$RESOURCE_GROUP" -n kopi \
  --query properties.outputs.staticWebAppName.value -o tsv)
API_BASE_URL=$(az deployment group show -g "$RESOURCE_GROUP" -n kopi \
  --query properties.outputs.apiBaseUrl.value -o tsv)
```

Deploy the Function code with Core Tools v4 (remote build installs the API
dependencies), then build and deploy the frontend:

```sh
(cd api && func azure functionapp publish "$FUNCTION_APP" --javascript)
npm ci
NEXT_PUBLIC_API_BASE_URL="$API_BASE_URL" npm run build
SWA_CLI_DEPLOYMENT_TOKEN="$(az staticwebapp secrets list \
  --name "$STATIC_WEB_APP" --resource-group "$RESOURCE_GROUP" \
  --query properties.apiKey -o tsv)" \
  npx @azure/static-web-apps-cli deploy ./out --env production

az deployment group show -g "$RESOURCE_GROUP" -n kopi \
  --query properties.outputs.websiteUrl.value -o tsv
```

Treat the Static Web Apps deployment token as a secret. Do not echo it or commit
it. Cosmos role propagation can take a few minutes after the first deployment.
Open the website output, place an order, and check that its reference appears in
the confirmation. If the API fails, the UI shows an error rather than a false
success.
Retry an unchanged order after a timeout: its request UUID is reused to prevent
duplicates. This protection lasts for the current page; reloading after an
uncertain result can create a second order. Confirm with the shop before
resubmitting after a reload if the previous result was uncertain.

The Function allows browser requests from the deployed Static Web Apps origin.
For a custom domain, set `additionalAllowedOrigins` in `infra/main.bicepparam`
to include its origin, for example `['https://kopi.example.com']`, then deploy
infrastructure. List **all** additional origins; use no trailing slash.
Custom-domain DNS and certificates are not provisioned by this template.

### Public API

`POST /api/orders` accepts JSON:

```json
{
  "requestId": "01234567-89ab-4cde-8f01-23456789abcd",
  "coffee": "latte",
  "caffeine": 2,
  "beanIds": { "caffeinated": "peru-medium" },
  "creamer": { "flavor": "creamer--vanilla--example-creamery", "amount": 50 },
  "phone": "+12345678900"
}
```

`caffeine` is `0` (decaf), `1` (50%), or `2` (100%); a level whose beans
aren't on today's menu returns 400 (see [Today's coffee beans](#todays-coffee-beans)). `creamer` is `null` or
a flavor ID from `GET /api/flavors` and an amount of `25`, `50`, `75`, or `100`.
`beanIds` optionally identifies the selected current bean for each type required
by the caffeine level; IDs not on today's menu return 400. Older clients that
omit `beanIds` use the first current bean of each required type.
Missing or unavailable flavors return 400. The saved/returned `creamer` includes
`name` and `manufacturer` from Cosmos, ignoring any supplied by the caller.
`requestId` must be a UUID v4; reuse
the same UUID and payload for retries. New orders return 201, identical retries
return 200, and reusing a UUID for a different order returns 409. A new order
from a customer who already has a received, preparing, or ready order also
returns 409. Both successful
responses contain `{ "order": ... }` with only public fields, including the
daily `number` (such as `"K-001"`). The name is
resolved from the allow-list, ignoring any name supplied by the caller. Phone
numbers not on the allow-list return 403 and nothing is stored.

The order above and every endpoint below that takes a `phone` in the JSON body
also accept an optional `passcode`. Admin numbers need a valid admin passcode
there; without one they get the same 403 as numbers not on the allow-list.
Other numbers ignore it.

`GET /api/shop-status` returns the effective `open` and, when closed by the
schedule, a `message` plus a formatted `reopeningTime` when the next opening is
known. The setting defaults to open when it has not been saved. New orders
outside scheduled hours require `acceptClosedShop: true`; a manual closure
returns 409 even with that acknowledgement.
Retries of already-saved orders still return the original order.

`POST /api/check-phone` accepts `{ "phone": "+12345678900", "passcode": "..." }`
(`passcode` optional) and returns `{ "allowed": true, "isAdmin": false }` for an
approved number, with `name` included when it is nonempty. `isAdmin` is true
only for an admin entry with a valid passcode. Invalid input returns 400 and an
unapproved number, or an admin's number without a valid passcode, returns 403.

`POST /api/orders/queue` accepts the same `{ "phone": "+12345678900" }`.
After checking the allow-list, it returns `orders` containing every
`received`, `preparing`, or `ready` order in ascending `createdAt` order, without
the admin list's 200-order limit. Each entry has only `number`, `name`, `coffee`,
`caffeine`, `creamer`, `status`, `createdAt`, and `mine` (whether it is the
caller's own order). If the caller has an active or picked-up, not-yet-completed
order, `customerOrder` contains that caller's order details and status history;
otherwise it is `null`. Picked-up customers receive no shared queue entries.
Names are masked as described for `/orders/` above.
Invalid input returns 400 and unapproved numbers return 403.
Responses use `Cache-Control: no-store`; the phone is sent in the JSON body,
not the URL.

Admin endpoints require an `X-Admin-Phone` header with an allow-listed number
whose entry has `"isAdmin": true` and an `X-Admin-Passcode` header with one of
the `ADMIN_PASSCODES`. Otherwise they return 401 with
"Your phone number is not part of the Kopi club yet.", the same error message
as a rejected phone check:
`PUT /api/manage/shop-status` accepts `open` (the master switch), `schedule`, or
both. Omitted settings are unchanged. A schedule contains `enabled`, `days`
(opening weekdays, Sunday `0` through Saturday `6`), `opensAt`, and `closesAt`
(24-hour `HH:mm`). Opening is inclusive; closing is exclusive. The response and
the `shop` field in `GET /api/manage/menu` contain `open`, `schedule`, and
`timeZone`.
`GET /api/manage/orders` lists recent orders, and
`PATCH /api/manage/orders/{id}` with `{ "status": "ready", "from": "preparing" }`
updates one. `from` is optional; the change returns 409 if the order no longer
has that status, and without `from` a cancelled order can't be changed
(reopen it with `"from": "cancelled"`). Completed orders (`isCompleted: true`)
cannot change status or be cancelled and return 409.
Moving from Preparing to Ready can include `shotScore` (an integer from -5 to 5)
or the legacy `shotResult` (`good`, `too-fast`, or `too-slow`), plus the order's
`preparedGrindSize` and `preparedGrinderId`.
`GET /api/manage/orders/{id}/grind-history` returns
`{ lastGood, recent, grinder, profiles, initialGrindSize }` for that order's bean or
exact half-caff pair on the active grinder (or the order's assigned grinder
while Preparing, Ready, or Picked up, including completed orders). Each history entry contains
`grindSize`, `result` (possibly `null`), and `at`.
`lastGood` excludes the selected order; `recent` includes it if it is among the
latest 10 grind records, ordered newest first. New orders store their chosen
size only in `grindRecord`; it enters history once marked Ready.
Legacy `grindTrial` entries remain readable.
`POST /api/manage/grinders` with `{ "name": "Espresso grinder" }` creates and
activates a profile; `PUT /api/manage/grinders` with `{ "grinderId": "..." }`
activates a saved profile. Both return the updated menu.
`POST /api/manage/orders/{id}/complete` (no body) completes a picked-up order
and returns `{ order }` with `isCompleted: true`. It records a `completed`
history entry with `by: "admin"` without changing the `picked-up` status or
the customer's note. It returns 404 for a missing order and 409 if the order
is not picked up or is already completed. Admin order responses include
`isCompleted`, which defaults to `false` for older orders.
Admin order responses also include `customerNote` (or `null` when absent);
the admin-only `note` remains separate.
`PUT /api/manage/orders/{id}/note` with `{ "note": "Paid in cash" }` sets the
admin-only note (an empty string or `null` clears it).
`PUT /api/manage/orders/{id}/shot-rating` with `{ "grindSize": 12, "shotScore": -3 }`
corrects the grind size and sets the severity and matching result for a completed
order with a recorded grind. Include `grinderId` to correct the profile used.
Only supplied fields change.
It returns `{ order }` without changing the order status, shot time, or menu settings.
`PUT /api/manage/half-caff-blends` with
`{ "caffeinatedBeanId": "peru-medium", "decafBeanId": "swiss-water-decaf", "initialGrindSize": 13 }`
sets a pair's initial grind.
`PUT /api/manage/orders/{id}/half-caff-grind` with `{ "halfCaffGrindSize": 13 }`
sets the order's grind without changing the menu blend
(`null` clears it; non-half-caff orders return 400).
`PUT /api/manage/orders/{id}/grind` with `{ "grindSize": 12 }` sets the
decaf or full-caff order's saved grind without changing menu settings
(`null` or an empty string clears it; half-caff orders and orders without
a saved bean return 400). Both grind endpoints accept numbers or text up to 40 characters
and can include `grinderId` to save the profile the barista used. They return 409
if the order is cancelled. Ready, Picked up, and completed orders support
corrections to size and profile without changing their shot rating or recorded time.
`GET /api/manage/menu` returns `{ beans, blends, currentBeanIds, phones, flavors, profiles, activeGrinderId }`.
The starting sizes shown belong to `activeGrinderId`; `currentBeanIds` contains
arrays of bean IDs for `caffeinated` and `decaf`.
`POST /api/manage/beans` adds a bean and `PUT /api/manage/beans/{id}` replaces
its `name`, `url`, `caffeine` (`caffeinated` or `decaf`, required),
`country` (optional text of up to 60 characters; omit it to keep the saved
country, or send `null` to clear it),
`color` (optional: `sand`, `lavender`, `butter`, `rose`, `peach`, `sage`,
`sky`, `mint`, `lilac`, `oat`, `clay`, or `slate`;
omit it to keep the saved color, or send `null` to use a random soft color),
`subtext` (optional list of up to 6 short labels such as roast level or taste,
each at most 30 characters; omit it to keep the saved subtext, or send `[]` to clear them), and
`initialGrindSize`. `PUT /api/manage/beans/{id}/grind` updates a bean's
initial setting without changing existing orders; send `caffeine` and
`initialGrindSize`. Bean and blend writes can include `grinderId` to set the
starting size for that profile, and still accept the legacy `grindSize` field.
`PUT /api/manage/current-bean` with
`{ "caffeine": "decaf", "beanId": "...", "selected": true }` adds a bean to
that type's menu; use `selected: false` to remove it. The older request shape
without `selected` still replaces that type's menu with the single bean, or
clears the type when `beanId` is `null`. `POST /api/manage/phones` with
`{ "phone": "+12345678900", "name": "Alex Doe", "isAdmin": false }` allows a
number; `isAdmin` defaults to false. `PUT /api/manage/phones/{digits}` with
`{ "name": "Alex Smith", "isAdmin": true }` updates an existing customer's name
and admin status; omitting `isAdmin` preserves its current value. Both require
3 to 80 trimmed name characters, and
`DELETE /api/manage/phones/{digits}` (digits only, no `+`) removes it.
(Azure Functions reserves routes beginning with `admin`.)

`POST /api/manage/flavors` creates a flavor with
`{ "flavor": "Vanilla", "manufacturer": "Example Creamery", "available": true }`;
`PUT /api/manage/flavors/{id}` edits those fields, and
`PUT /api/manage/flavors/{id}/availability` with `{ "available": false }` only
changes availability. These return `{ flavor: { id, flavor, manufacturer, available } }`.
Invalid fields return 400, missing records return 404, duplicate creates and
concurrent writes return 409. They use the same admin authentication as beans.

`GET /api/flavors` returns `{ "flavors": [{ "id": "...", "flavor": "Vanilla",
"manufacturer": "Example Creamery" }] }`, sorted by flavor then manufacturer,
with only available flavors. Responses use `Cache-Control: no-store`; Cosmos
failures return 503 instead of an empty list.

`GET /api/orders` is not supported. The masked queue requires an allow-listed
phone with an order in progress through the endpoint above. The public customer
actions are cancellation, receipt note editing, and receipt completion:
`POST /api/orders/cancel` with `{ "phone": "+12345678900", "number": "K-001" }`
(`number` is the caller's own order number from the queue, or `null` for orders
placed before numbering) returns 200 `{ "cancelled": true, "number": "K-001" }`.
It returns 400 for invalid input, 403 for unapproved numbers, and 409 when the
caller has no such order in progress.
`PUT /api/orders/customer-note` accepts `{ "phone": "+12345678900", "number": "K-001", "customerNote": "..." }`
or `null` to clear the note; the trimmed note is limited to 500 characters.
`POST /api/orders/complete` accepts `{ "phone": "+12345678900", "number": "K-001" }`
and marks the picked-up order `isCompleted: true` while appending a `completed`
entry to `statusHistory`. Both actions require the customer's own picked-up,
not-yet-completed order and return 409 if it has changed.

`GET /api/beans` returns
`{ "beans": { "caffeinated": [{ "id": "...", "name": "...", "url": "https://...", "subtext": ["Medium roast", "Nutty"] }], "decaf": [] } }`,
with `url` set to `null` when absent or not `https://`, `subtext` set to
`[]` when the bean has none, `country` and `color` included only when set, and an empty array when
the type has no valid current beans. Responses are never cached, because
the current beans decide which caffeine levels can be ordered. Admins change the beans through the admin endpoints above.

**Before exposing this anonymous ordering API to untrusted traffic**, add
server-verified bot protection and gateway rate limits (for example Azure API
Management), usage budgets/alerts, and a privacy notice/consent policy appropriate
to your deployment. CORS is not authentication or abuse prevention; non-browser
clients can submit orders. Function concurrency limits bound execution, not
per-client requests. The template does not
include a WAF, private networking, or abuse prevention.

## WhatsApp (deferred)

As selected during setup, **no WhatsApp messages are sent in this version**.
No provider, token, phone number, or notification-success state is configured.
Storing an order does not imply a message was delivered.

To enable notifications later, choose Meta WhatsApp Cloud API or Twilio, register
a sender, and configure the shop recipient and provider-approved message
template/consent requirements. Keep provider tokens in Key Vault or secure
Function App settings, never the frontend or Bicep parameter files. A separate
Cosmos change-feed notification worker with durable retry/dead-letter handling
and duplicate-delivery protection should send the shop's received-order message
without making successful order storage depend on WhatsApp availability.
