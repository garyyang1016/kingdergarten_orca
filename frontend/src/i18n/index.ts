import { zhTW, type TranslationDict } from './zh-TW';

export type Locale = 'zh-TW';

const dictionaries: Record<Locale, TranslationDict> = {
  'zh-TW': zhTW,
};

let currentLocale: Locale = 'zh-TW';

export function getLocale(): Locale {
  return currentLocale;
}

export function getMessages(): TranslationDict {
  return dictionaries[currentLocale];
}

export function useI18n() {
  return {
    locale: currentLocale,
    t: dictionaries[currentLocale],
  };
}
