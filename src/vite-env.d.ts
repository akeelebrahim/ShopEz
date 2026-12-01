/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_APP_URL: string;
  readonly VITE_APP_NAME: string;
  readonly VITE_APP_ENV: string;
  readonly VITE_STORAGE_BUCKET: string;
  readonly VITE_ENABLE_OFFLINE: string;
  readonly VITE_ENABLE_REALTIME: string;
  readonly VITE_ENABLE_NOTIFICATIONS: string;
  readonly VITE_TIMEZONE: string;
  readonly VITE_CURRENCY: string;
  readonly VITE_CURRENCY_DECIMALS: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
