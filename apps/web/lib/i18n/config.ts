// Minimal i18n configuration. See docs/I18N.md for the architecture this
// follows: language (UI copy) is a separate concern from formatting locale,
// country, and country-specific capabilities, and English remains the
// canonical fallback.

export const SUPPORTED_LOCALES = ["en", "id"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

// Native-language display names, shown the same way regardless of the
// currently active UI language (the usual convention for language pickers).
export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  id: "Bahasa Indonesia",
};

export function isSupportedLocale(
  value: string | null | undefined,
): value is Locale {
  return (
    !!value && (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}
