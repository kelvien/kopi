import { ColorSchemeScript, MantineProvider, mantineHtmlProps } from '@mantine/core';
import '@mantine/core/styles.css';
import '@fontsource/sacramento/latin-400.css';
import './globals.css';

export const metadata = {
  title: 'Kopi | Order a coffee',
  icons: { icon: { url: '/favicon.png', type: 'image/png', sizes: '64x64' } },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <ColorSchemeScript />
      </head>
      <body>
        <MantineProvider>{children}</MantineProvider>
      </body>
    </html>
  );
}
