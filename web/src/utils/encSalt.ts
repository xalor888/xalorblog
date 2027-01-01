export const DEFAULT_ENC_SALT = import.meta.env.VITE_ENC_SALT || 'xalor-content-v1';

let runtimeSalt = DEFAULT_ENC_SALT;

export function applyEncSalt(salt: string | undefined | null): void {
  if (typeof salt === 'string' && salt.trim()) {
    runtimeSalt = salt.trim();
  }
}

export function getEncSalt(): string {
  return runtimeSalt || DEFAULT_ENC_SALT;
}
