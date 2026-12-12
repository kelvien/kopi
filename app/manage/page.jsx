import AdminApp from './admin-app';

export const metadata = {
  title: 'Kopi | Admin',
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminApp />;
}
