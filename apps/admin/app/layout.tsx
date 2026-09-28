import './admin.css'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'CartBee Admin',
  description: 'Quiet, dense, headless commerce operator surface'
}

export default function RootLayout({
  children
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  )
}
