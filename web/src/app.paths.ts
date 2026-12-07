/** Pages of the calendar web client. */
export const CALENDAR_WEB_PATHS = {
  /** The calendar, in the view and at the date of the query. */
  home: '/',
} as const;

/** Query parameters of the calendar, kept across reloads. */
export const CALENDAR_WEB_PARAMS = {
  /** `month` (the default), `week`, `day` or `agenda`. */
  view: 'view',
  /** The day shown or around which the view is (`YYYY-MM-DD`); today when absent. */
  date: 'date',
  /** The agenda lists every event matching these words, at any date, instead of its days. */
  search: 'q',
} as const;
