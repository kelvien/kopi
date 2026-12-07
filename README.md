# Kopi

A static React and Mantine prototype for choosing a latte or cortado. The
selection does not place an order yet.

## Preview

With Node.js 20.19+ (20.x) or 22.12+ installed, run:

```sh
npm install
npm run dev
```

Open the URL shown in the terminal. Latte is selected initially; use a mouse,
touch, or keyboard to select a coffee. The selected cup fills with coffee and a
gentle wave, with animation disabled when reduced motion is requested. The
cup icons are bottom-aligned, with the latte slightly larger than the cortado.

Run `npm run build` to generate static files in `dist/`; React renders the
interface in the browser.

## GitHub Pages

In the repository's **Settings > Pages**, set **Build and deployment > Source**
to **GitHub Actions**. Once the workflow is on `main`, pushes to `main` build
and deploy the site. It can also be run manually from the Actions tab.