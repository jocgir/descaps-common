// The styles of « My account », of the sign-in form and of the password hint. Every rule is :where(), of no specificity: the app's own CSS
// wins wherever it applies, and the page takes the app's look through the classes it is given (AccountPageOptions).
// --ap-accent colours the bar and the chosen image; --ap-line the outlines.
export const ACCOUNT_PAGE_CSS = `
:where(.ap) {display:block}
:where(.ap-section) {margin-block:1.25rem}
:where(.ap-list) {list-style:none;margin:0;padding:0;display:grid;gap:.5rem}
:where(.ap-row) {display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
:where(.ap-addr) {font-weight:600;overflow-wrap:anywhere;margin-inline-end:auto}
:where(.ap-when) {flex-basis:100%;margin:0}
:where(.ap-which) {margin-block:.75rem}
:where(.ap-which summary) {cursor:pointer;padding-block:.35rem}
:where(.ap-before) {margin-block:.75rem}
:where(.ap-before .ap-inline) {padding-top:.6rem}
:where(.ap-tag) {font-size:.8em;padding:.1em .6em;border-radius:999px;border:1px solid var(--ap-line,color-mix(in srgb,currentColor 25%,transparent))}
:where(.ap-inline) {display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
:where(.ap-inline input) {flex:1 1 12rem;min-width:0}
:where(.ap-field) {display:grid;gap:.25rem;margin-block:.6rem}
:where(.ap-status) {min-height:1.2em}
:where(.ap-version) {font-size:.85em;margin-block:1.25rem 0}
:where(.ap-meter) {display:flex;align-items:center;gap:.6rem;margin-block:.35rem;font-size:.88em;min-height:1.2em}
:where(.ap-bar) {display:inline-flex;gap:3px;flex:none}
:where(.ap-bar i) {display:block;width:1.4rem;height:.35rem;border-radius:2px;background:var(--ap-line,color-mix(in srgb,currentColor 18%,transparent))}
:where(.ap-meter[data-step="0"] .ap-bar i:nth-child(-n+1)) {background:#c0392b}
:where(.ap-meter[data-step="1"] .ap-bar i:nth-child(-n+2)) {background:#d35400}
:where(.ap-meter[data-step="2"] .ap-bar i:nth-child(-n+3)) {background:#b7950b}
:where(.ap-meter[data-step="3"] .ap-bar i:nth-child(-n+4)) {background:#27ae60}
:where(.ap-meter[data-step="4"] .ap-bar i) {background:#1e8449}
:where(.ap-images) {display:grid;grid-template-columns:repeat(auto-fill,minmax(8.5rem,1fr));gap:.75rem;list-style:none;margin:.5rem 0;padding:0}
:where(.ap-image) {display:grid;gap:.35rem;justify-items:center;padding:.5rem;border-radius:12px;border:1px solid var(--ap-line,color-mix(in srgb,currentColor 18%,transparent))}
:where(.ap-image.ap-used) {outline:3px solid var(--ap-accent,currentColor);outline-offset:-1px}
:where(.ap-image img) {width:6rem;height:6rem;border-radius:50%;object-fit:cover;display:block}
:where(.ap-image .ap-tags) {display:flex;flex-wrap:wrap;gap:.25rem;justify-content:center;min-height:1.5em}
:where(.ap-image .ap-actions) {display:grid;gap:.25rem;width:100%}
:where(.ap-file) {position:absolute;width:1px;height:1px;opacity:0}
:where(.ap-file:focus-visible + label) {outline:2px solid currentColor;outline-offset:2px}
:where(.si-links) {display:flex;flex-wrap:wrap;gap:.5rem;margin-block:.75rem 0}
:where(.si-note) {margin-block:.5rem}
.ap-sr {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
`;

const done = new WeakSet<Document>();
/** Adds the styles to a document, once. */
export function addAccountStyles(doc: Document): void {
  if (done.has(doc)) return;
  done.add(doc);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(ACCOUNT_PAGE_CSS);
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}
