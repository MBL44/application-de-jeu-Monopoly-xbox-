export const metadata = {
  title: "CITADELLE · Hub",
  description: "Applications de jeu CITADELLE.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/assets/icons/icon.svg",
    apple: "/assets/icons/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <head>
        <script dangerouslySetInnerHTML={{ __html: "window.CITADELLE_API_MODE = 'polling';" }} />
      </head>
      <body>
        {children}
        <script src="/apps/shared/register-sw.js" defer />
      </body>
    </html>
  );
}
