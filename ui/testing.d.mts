/**
 * The buttons that put a list in order one step at a time (↑ / ↓, before / after) in the app's sources, one line each;
 * an empty list when there is none. `paths`: files or folders (code, HTML, catalogs), from the folder the tests run in.
 * `allow`: texts of a finding ("src/ui/order.ts", "chart.up") that are something else.
 */
export function orderButtons(paths: string[], options?: { allow?: string[] }): string[];
/** The same, in one source; `file` is only its name, for the message. */
export function orderButtonsIn(source: string, file: string): string[];
