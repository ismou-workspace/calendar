/* What goes in and comes out of a file: no control characters, nothing past a limit. */

/** Control characters but the line feed; line breaks become line feeds. */
export const clean = (value: string) =>
  value
    .replace(/\r\n?/g, '\n')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');

/** One line of text. */
export const oneLine = (value: string) => clean(value).replaceAll('\n', ' ').trim();
