import type { Item } from '../types';

const PALETTE = [
  '#3D8BFD',
  '#2FBFA4',
  '#D9982F',
  '#E0609A',
  '#8E7CC3',
  '#5B9A68',
  '#D96C57',
  '#9C7A5B',
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function itemColor(it: Item): string {
  if (it.kind === 'workout') return '#30D158';
  if (it.tags.length) return PALETTE[hash(it.tags[0].toLowerCase()) % PALETTE.length];
  return it.kind === 'memo' ? '#8E8E93' : PALETTE[0];
}
