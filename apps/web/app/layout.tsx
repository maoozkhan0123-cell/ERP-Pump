import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Petroleum ERP | Operations',
  description: 'Petroleum retail operations and wet-stock control'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
