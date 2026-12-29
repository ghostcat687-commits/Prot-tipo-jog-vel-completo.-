/**
 * i18n do Bubble Studio.
 *
 * A interface do Studio é somente em inglês: `UI_LOCALE` é o único idioma
 * renderizado, não há detecção automática nem seletor de idioma.
 *
 * Os catálogos pt-BR, es e ar continuam no repositório como traduções
 * arquivadas — não são apagados nem oferecidos na interface — e seguem
 * cobertos pelos testes de paridade em `i18n.test.ts`.
 */

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { ptBR, type MessageKey, type Messages } from './locales/pt-BR';
import { en } from './locales/en';
import { es } from './locales/es';
import { ar } from './locales/ar';

export type LocaleCode = 'pt-BR' | 'en' | 'es' | 'ar';
export type TextDirection = 'ltr' | 'rtl';

export interface LocaleOption {
  code: LocaleCode;
  label: string;
  dir: TextDirection;
}

export const LOCALES: LocaleOption[] = [
  { code: 'pt-BR', label: 'Português (Brasil)', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'es', label: 'Español', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
];

export const MESSAGES: Record<LocaleCode, Messages> = {
  'pt-BR': ptBR,
  en,
  es,
  ar,
};

/** Único idioma da interface do Studio. */
export const UI_LOCALE: LocaleCode = 'en';
export const DEFAULT_LOCALE: LocaleCode = UI_LOCALE;

export function directionOf(locale: LocaleCode): TextDirection {
  return LOCALES.find((option) => option.code === locale)?.dir ?? 'ltr';
}

export function translate(
  locale: LocaleCode,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template = MESSAGES[locale]?.[key] ?? en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]),
  );
}

export interface I18nValue {
  locale: LocaleCode;
  dir: TextDirection;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  useEffect(() => {
    document.documentElement.lang = UI_LOCALE;
    document.documentElement.dir = 'ltr';
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale: UI_LOCALE,
      dir: 'ltr',
      t: (key, params) => translate(UI_LOCALE, key, params),
    }),
    [],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside <I18nProvider>');
  return context;
}

export type { MessageKey, Messages };
