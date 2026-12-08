import studyConfigJson from './study-config.json';
import materialsJson from './materials.json';
import type { Condition } from '../types';

export type StudyConfig = Omit<typeof studyConfigJson, 'conditions'> & { conditions: Condition[] };
export type Materials = typeof materialsJson;

export const studyConfig = studyConfigJson as unknown as StudyConfig;
export const materials: Materials = materialsJson;

declare const __APP_VERSION__: string;
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

const PLACEHOLDER = /\[TO BE COMPLETED/;

/** Returns reasons why the materials may not be used for main-study collection (empty = OK). */
export function materialsProblems(m: Materials = materials): string[] {
  const problems: string[] = [];
  if (m.status !== 'FINAL') problems.push(`materials status is "${m.status}" (must be "FINAL")`);
  const text = JSON.stringify(m);
  const count = (text.match(/\[TO BE COMPLETED/g) || []).length;
  if (PLACEHOLDER.test(text)) problems.push(`${count} "[TO BE COMPLETED ...]" placeholder(s) remain`);
  return problems;
}

/** Stable JSON (sorted keys) so the hash only changes when content changes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function configHash(cfg: unknown = studyConfig): Promise<string> {
  return (await sha256Hex(canonicalJson(cfg))).slice(0, 16);
}
