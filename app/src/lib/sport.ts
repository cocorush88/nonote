import type { Item } from '../types';
import type { IconName } from '../components/Icons';

export type SportKey =
  | 'run'
  | 'swim'
  | 'cycle'
  | 'strength'
  | 'yoga'
  | 'ball'
  | 'hike'
  | 'walk'
  | 'other';

export const SPORTS: Record<SportKey, { label: string; icon: IconName; color: string }> = {
  run: { label: '跑步', icon: 'run', color: '#FF9500' },
  swim: { label: '游泳', icon: 'swim', color: '#0A84FF' },
  cycle: { label: '骑行', icon: 'cycle', color: '#30D158' },
  strength: { label: '健身', icon: 'strength', color: '#FF375F' },
  yoga: { label: '瑜伽', icon: 'yoga', color: '#BF5AF2' },
  ball: { label: '球类', icon: 'ball', color: '#E5A400' },
  hike: { label: '户外', icon: 'hike', color: '#A2845E' },
  walk: { label: '走路', icon: 'walk', color: '#30B0C7' },
  other: { label: '运动', icon: 'activity', color: '#8E8E93' },
};

const RULES: [RegExp, SportKey][] = [
  [/跑步|慢跑|晨跑|夜跑|跑了|长跑|越野跑/, 'run'],
  [/游泳|蛙泳|自由泳|仰泳|蝶泳/, 'swim'],
  [/骑行|骑车|单车|自行车/, 'cycle'],
  [/健身|撸铁|力量|卧推|深蹲|硬拉|划船|下拉|推举|弯举|引体/, 'strength'],
  [/瑜伽|普拉提/, 'yoga'],
  [/篮球|羽毛球|网球|足球|排球|乒乓|桌球|打球|球类/, 'ball'],
  [/爬山|登山|徒步|远足|户外/, 'hike'],
  [/散步|走了|走路|步行/, 'walk'],
];

export function sportOf(item: Pick<Item, 'kind' | 'title' | 'tags' | 'exercises'>): SportKey {
  if (item.kind !== 'workout') return 'other';
  if (item.exercises && item.exercises.length > 0) return 'strength';
  const hay = `${item.title} ${item.tags.join(' ')}`;
  const hit = RULES.find(([re]) => re.test(hay));
  return hit ? hit[1] : 'other';
}

export function fmtDistance(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m) || m <= 0) return '';
  if (m >= 1000) {
    const km = Math.round((m / 1000) * 100) / 100;
    return `${Number.isInteger(km) ? km : km.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')} 公里`;
  }
  return `${Math.round(m)} 米`;
}
