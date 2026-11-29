import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Photos and invoices go to SharePoint through Server Actions; the
      // 1 MB default rejected ordinary phone photos. 4 MB stays under
      // Vercel's 4.5 MB request limit (photos are also shrunk in the
      // browser before uploading, see src/lib/comprimirImagen.ts).
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
