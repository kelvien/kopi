import { ColorSchemeScript, MantineProvider, mantineHtmlProps } from '@mantine/core';
import '@mantine/core/styles.css';
import '@fontsource/sacramento/latin-400.css';
import PwaInstallBanner from './pwa-install-banner';
import './globals.css';

export const metadata = {
  title: 'Kopi | Order a coffee',
  icons: {
    icon: [
      { url: '/favicon.png', type: 'image/png', sizes: '256x256' },
      { url: '/favicon-dark.png', type: 'image/png', sizes: '256x256', media: '(prefers-color-scheme: dark)' },
    ],
    apple: { url: '/kopi-180.png', type: 'image/png', sizes: '180x180' },
  },
  // iPhone web push needs Kopi added to the Home Screen as a web app.
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Kopi' },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript />
      </head>
      <body>
        <MantineProvider>
          {children}
          <PwaInstallBanner />
        </MantineProvider>
      </body>
    </html>
  );
}
