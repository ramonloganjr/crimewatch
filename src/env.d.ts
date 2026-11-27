/// <reference types="astro/client" />

// Virtual modules provided by @vite-pwa/astro (v2, @unplugin-pwa).
declare module 'virtual:pwa-info' {
  export const pwaInfo:
    | {
        pwaInDevEnvironment: boolean;
        webManifest: { href: string; useCredentials: boolean; linkTag: string };
      }
    | undefined;
}

declare module 'virtual:pwa-register' {
  export interface RegisterSWOptions {
    immediate?: boolean;
    onNeedRefresh?: () => void;
    onOfflineReady?: () => void;
    onRegisterError?: (error: unknown) => void;
  }
  export function registerSW(options?: RegisterSWOptions): (reloadPage?: boolean) => Promise<void>;
}
