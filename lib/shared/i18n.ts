export const locales = ['en', 'fa'] as const;
export type Locale = (typeof locales)[number];
export type Theme = 'light' | 'dark' | 'system';
export type Panel = 'public' | 'admin';
export const isLocale = (v: unknown): v is Locale => v === 'en' || v === 'fa';
export const isTheme = (v: unknown): v is Theme => v === 'light' || v === 'dark' || v === 'system';
export function chooseLocale(v: unknown): Locale { return isLocale(v) ? v : 'en'; }
export function chooseTheme(v: unknown): Theme { return isTheme(v) ? v : 'system'; }
export function localeDir(locale: Locale) { return locale === 'fa' ? 'rtl' : 'ltr'; }
export const publicLabels = {
  en: { about:'About', theme:'Theme', language:'Language', menu:'Menu', close:'Close', light:'Light', dark:'Dark', system:'System', skip:'Skip to content', profileUnavailable:'The profile is temporarily unavailable.', profileEmpty:'No profile information has been published yet.', aboutEmpty:'No biography has been published yet.', retry:'Try again', updating:'Updating…', offline:'Offline. Showing the last available published information.', stale:'Could not refresh. Showing the last available published information.', generalError:'Something went wrong. Please try again.', notFound:'This page is not available.', home:'Go to homepage', empty:'No information is available yet.', footer:'Portfolio', intro:'Profile', details:'About', unavailable:'Service unavailable', themeHelp:'Choose your preferred theme.' },
  fa: { about:'درباره من', theme:'پوسته', language:'زبان', menu:'فهرست', close:'بستن', light:'روشن', dark:'تاریک', system:'سیستم', skip:'رفتن به محتوا', profileUnavailable:'نمایه موقتاً در دسترس نیست.', profileEmpty:'هنوز اطلاعات نمایه منتشر نشده است.', aboutEmpty:'هنوز زندگی‌نامه‌ای منتشر نشده است.', retry:'تلاش دوباره', updating:'در حال به‌روزرسانی…', offline:'آفلاین هستید. آخرین اطلاعات منتشرشده نمایش داده می‌شود.', stale:'به‌روزرسانی موفق نبود. آخرین اطلاعات منتشرشده نمایش داده می‌شود.', generalError:'مشکلی پیش آمد. لطفاً دوباره تلاش کنید.', notFound:'این صفحه در دسترس نیست.', home:'رفتن به صفحه نخست', empty:'هنوز اطلاعاتی در دسترس نیست.', footer:'نمونه کارها', intro:'نمایه', details:'درباره من', unavailable:'خدمت در دسترس نیست', themeHelp:'پوستهٔ دلخواه خود را انتخاب کنید.' },
} satisfies Record<Locale, Record<string,string>>;
export function localePath(locale: Locale, suffix = '') { return '/' + locale + (suffix.startsWith('/') || suffix.startsWith('#') ? suffix : suffix ? '/' + suffix : ''); }
export function normalizeSearch(input: string) {
  return input.normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064B-\u065F\u0670]/g,'').trim().toLocaleLowerCase();
}
