import { ko } from './ko';

const table: Record<string, string> = ko;

/** Look up a UI string and fill `{name}` placeholders. Unknown keys return the key itself. */
export function t(key: string, params: Record<string, string | number> = {}): string {
  const s = table[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}
