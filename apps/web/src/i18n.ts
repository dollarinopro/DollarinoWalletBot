export type Lang = 'fa' | 'en';

export function t(lang: Lang, fa: string, en: string): string {
  return lang === 'en' ? en : fa;
}
