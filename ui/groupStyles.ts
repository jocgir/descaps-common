// The styles of « Manage the group ». Every rule is :where(), of no specificity: the app's own CSS wins, and the screen
// takes the app's look through the classes it is given (GroupManageOptions). The rest is « My account »'s (ap-*).
export const GROUP_MANAGE_CSS = `
:where(.gm-list) {list-style:none;margin:.5rem 0;padding:0;display:grid;gap:.5rem}
:where(.gm-row) {display:grid;gap:.35rem;padding:.6rem .75rem;border-radius:12px;border:1px solid var(--ap-line,color-mix(in srgb,currentColor 18%,transparent))}
:where(.gm-line) {display:flex;align-items:center;gap:.6rem}
:where(.gm-name) {margin-inline-end:auto;overflow-wrap:anywhere}
:where(.gm-av) {width:2rem;height:2rem;border-radius:50%;object-fit:cover;flex:none;display:inline-grid;place-items:center;font-weight:700;background:var(--ap-line,color-mix(in srgb,currentColor 12%,transparent))}
:where(.gm-tags) {display:flex;flex-wrap:wrap;gap:.3rem;align-items:center}
:where(.gm-editor), :where(.gm-add) {display:grid;gap:.4rem;margin-top:.5rem}
:where(.gm-cols) {display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.75rem}
:where(.gm-check) {display:flex;gap:.5rem;align-items:flex-start;margin-block:.2rem}
:where(.gm-check small) {display:block}
:where(.gm-boxes) {border:0;padding:0;margin:.3rem 0;display:flex;flex-wrap:wrap;gap:.2rem 1rem}
:where(.gm-boxes legend) {width:100%}
:where(.gm-inline) {display:inline}
:where(.gm summary) {cursor:pointer}
`;

const done = new WeakSet<Document>();
/** Adds the styles to a document, once. */
export function addGroupStyles(doc: Document): void {
  if (done.has(doc)) return;
  done.add(doc);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(GROUP_MANAGE_CSS);
  doc.adoptedStyleSheets = [sheet, ...doc.adoptedStyleSheets];
}
