/** A notification of one line, in both languages: the core picks. */
export function noticeOf(title: (language: 'en' | 'fr') => string) {
  return { en: { title: title('en'), body: '' }, fr: { title: title('fr'), body: '' } };
}
