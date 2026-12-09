# Kopi

A static Next.js and Mantine prototype for choosing a latte or cortado. The
selection does not place an order yet.

## Preview

With Node.js 20.9+ installed, run:

```sh
npm install
npm run dev
```

Open the URL shown in the terminal. A time-based greeting writes itself in
cursive at the top: "Good morning", "Good afternoon", or "Good evening",
depending on the local time when the page opens. It appears immediately when
reduced motion is requested. Latte is selected initially; use a mouse,
touch, or keyboard to select a coffee. The selected cup fills with a gentle
wave that stops once the cup is full. Animation is disabled when reduced motion
is requested. The cup icons are bottom-aligned, with the latte slightly larger
than the cortado.
An alert shows the espresso and milk composition of the selected coffee.
Use the slider to choose decaf, 50% caffeine, or 100% caffeine; the emoji next
to the label changes with the selection.
Check "Make it sweet?" to choose a required flavor from the dropdown and a
sweetness level of 25%, 50%, 75%, or 100%. The emoji next to the level changes
with the selection. No flavor is initially selected, and the level defaults to
50%.
Enter a name and phone number under "Who is this coffee for?"; this preview does not
save them or send order-ready texts.
The Place order button stays at the bottom of the screen and previews an order: it disables itself, shows "Locking order in"
with a half-filled chocolate wave for two seconds, then fills completely and
shows "Ordered". This animation does not send an order.

Run `npm run build` to export static files to `out/` (`output: 'export'` in
`next.config.mjs`); the page is pre-rendered and React hydrates it in the
browser.

## GitHub Pages

In the repository's **Settings > Pages**, set **Build and deployment > Source**
to **GitHub Actions**. Once the workflow is on `main`, pushes to `main` build
and deploy the site. It can also be run manually from the Actions tab.