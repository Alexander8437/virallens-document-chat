import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata={title:"ViralLens — Chat with your documents",description:"Private, source-backed answers from your documents."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
