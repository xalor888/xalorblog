/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_PREFIX?: string;
  readonly VITE_ENC_SALT?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
