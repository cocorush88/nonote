export function fmtMoney(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

export function parseAmount(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s.replace(/[¥￥,，\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0 || n >= 1e9) return null;
  return Math.round(n * 100) / 100;
}
