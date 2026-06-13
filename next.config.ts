import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fijamos el root de Turbopack a este proyecto. Si no, Next camina hacia
  // arriba y puede inferir mal el workspace root por el lockfile del proyecto
  // hermano (../7a0_tinnto).
  turbopack: {
    root: path.join(__dirname),
  },
  // Permitir requests desde túneles ngrok (para compartir la sala con la
  // oficina). Sin esto, las Server Actions rechazan el origen del túnel.
  allowedDevOrigins: ["*.ngrok-free.app", "*.ngrok.app", "*.ngrok.io"],
  experimental: {
    serverActions: {
      allowedOrigins: ["*.ngrok-free.app", "*.ngrok.app", "*.ngrok.io"],
    },
  },
};

export default nextConfig;
