// The hint under a new password's field, while typing: a bar in five steps and a word (« Too easy to guess », « Good »…),
// from the same rules as the server (accounts/passwordRules.ts: 12 characters, not built on the person's address, an
// app's name, a common word, a year or a run). Small and without dependency: no dictionary is downloaded. The server
// also refuses breached passwords, which a page cannot know without asking it.
import type { LangChoice } from '../i18n/index.ts';
import { PASSWORD_MIN, passwordStrength } from '../accounts/passwordRules.ts';
import { accountText, loadAccountTexts } from './accountText.ts';
import { addAccountStyles } from './accountStyles.ts';

export interface PasswordHintOptions {
  /** The page's language. */
  lang: LangChoice;
  /** The person's addresses (a password built on them is too easy to guess), read at each keystroke. */
  emails?: () => readonly string[];
  /** Where the hint goes: by default, right after the field. */
  container?: HTMLElement;
}

/** What the hint says for a password: its step (0–4, -1 for nothing typed) and its words. */
export function passwordHintText(password: string, lang: LangChoice, emails: readonly string[] = []): { step: number; text: string } {
  // Nothing typed: the field's own hint already gives the minimum, so the meter stays quiet.
  if (!password) return { step: -1, text: '' };
  const { score, problem } = passwordStrength(password, emails);
  if (problem === 'short')
    return { step: Math.min(score, 1), text: accountText(lang, 'hint.short', { n: PASSWORD_MIN - [...password].length }) };
  if (problem === 'obvious') return { step: 0, text: accountText(lang, 'hint.obvious') };
  if (problem === 'long') return { step: 0, text: accountText(lang, 'hint.long') };
  return { step: score, text: accountText(lang, `hint.score${score}`) };
}

/**
 * Shows the hint under a password field and keeps it current while typing. The field also gets minlength and
 * maxlength, and aria-describedby pointing at the hint. Returns a function that removes it.
 */
export function bindPasswordHint(input: HTMLInputElement, o: PasswordHintOptions): () => void {
  addAccountStyles(input.ownerDocument);
  const box = input.ownerDocument.createElement('div');
  box.className = 'ap-meter';
  box.id = (input.id || 'pw') + '-hint';
  box.setAttribute('aria-live', 'polite');
  box.innerHTML = '<span class="ap-bar" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="ap-meter-text"></span>';
  if (o.container) o.container.replaceChildren(box);
  else input.insertAdjacentElement('afterend', box);
  input.minLength = PASSWORD_MIN;
  input.maxLength = 200;
  input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), box.id].filter(Boolean).join(' '));
  const update = (): void => {
    const { step, text } = passwordHintText(input.value, o.lang, o.emails?.() ?? []);
    box.dataset.step = String(step);
    box.querySelector('.ap-meter-text')!.textContent = text;
  };
  input.addEventListener('input', update);
  loadAccountTexts(o.lang).then(update, update);
  update();
  return () => {
    input.removeEventListener('input', update);
    box.remove();
  };
}
