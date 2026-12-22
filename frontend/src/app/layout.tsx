import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { OfferProductsProvider } from "@/context/OfferProductsContext";

export const metadata: Metadata = {
  title: "Dhiraj & Sons — Tools Portal",
  description:
    "Internal retail tools portal for Dhiraj & Sons with role-based access and Offer Card Printing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Lato:wght@400;700&family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans+Gujarati:wght@400;600;700&display=swap"
        />
      </head>
      <body className="min-h-screen bg-[#F5F8FC] text-[#071C26]">
        <AuthProvider>
          <OfferProductsProvider>{children}</OfferProductsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
