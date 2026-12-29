// Another site's page cannot act for the person: neither sign them in to somebody else's account (login CSRF, which the
// cookie's SameSite does not stop), nor change theirs from another address of descaps.ca.
import { refuse } from '../groups/utils.ts';

/** Refuses a request a browser sent from another address than the one it is posted to. One that says nothing of where it
 *  comes from is not a browser's page, and passes. Not on a local run, where a dev server may stand in front. */
export function needOwnPage(req: Request, dev: boolean): void {
  if (dev) return;
  const site = req.headers.get('sec-fetch-site'),
    from = req.headers.get('origin');
  const own = site ? site === 'same-origin' || site === 'none' : !from || from === new URL(req.url).origin;
  if (!own) refuse(403, 'account.signInRequired');
}
