export type Kind = 'task' | 'memo' | 'expense' | 'income' | 'shop' | 'workout' | 'dream' | 'research';
export type Status = 'open' | 'done';
export type Theme = 'auto' | 'light' | 'dark';
export type View =
  | 'home'
  | 'tasks'
  | 'memos'
  | 'calendar'
  | 'expenses'
  | 'workout'
  | 'dreams'
  | 'research';
export type ExpenseTab = 'ledger' | 'shop';

export interface Exercise {
  name: string;
  weight: number | null;
  sets: number | null;
  reps: number | null;
}

export interface Item {
  id: string;
  kind: Kind;
  title: string;
  note: string | null;
  due_at: string | null;
  remind_at: string | null;
  status: Status;
  tags: string[];
  priority: number;
  amount: number | null;
  duration: number | null;
  distance: number | null;
  exercises: Exercise[] | null;
  link: string | null;
  photo: string | null;
  raw_input: string | null;
  source: string | null;
  notified?: boolean;
  created_at: string;
  updated_at: string | null;
  completed_at: string | null;
}

export interface CaptureResult {
  reply: string;
  items: Item[];
  created?: string[];
}

export interface CaptureOutcome extends CaptureResult {
  queued?: boolean;
  localId?: string;
}

export interface Config {
  url: string;
  token: string;
  barkUrl: string;
  wecomUrl: string;
  nudgeTime: string;
  briefingTime: string;
  briefingOn: boolean;
  theme: Theme;
  name: string;
  monthlyBudget: string;
  briefingCity: string;
  briefingWeatherOn: boolean;
  briefingNewsOn: boolean;
  briefingPlanOn: boolean;
  briefingResearchOn: boolean;
  researchField: string;
}

export const emptyConfig: Config = {
  url: '',
  token: '',
  barkUrl: '',
  wecomUrl: '',
  nudgeTime: '21:30',
  briefingTime: '07:30',
  briefingOn: true,
  theme: 'auto',
  name: '朋友',
  monthlyBudget: '',
  briefingCity: '北京',
  briefingWeatherOn: true,
  briefingNewsOn: true,
  briefingPlanOn: true,
  briefingResearchOn: true,
  researchField: '',
};
