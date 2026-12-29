// Where passkeys work: shared by the server and the pages, with no dependency.

/** The passkeys' owner (rp.id): the whole domain, so that one passkey signs in to every app. */
export const PASSKEY_RP_ID = 'descaps.ca';
/**
 * The only addresses a passkey may be used from, exactly: no wildcard, no pages.dev. Another site under descaps.ca can
 * ask a browser for a descaps.ca passkey, but the answer names that site and is refused here. A new app, or a new
 * address of one, is added to this list.
 */
export const PASSKEY_ORIGINS: readonly string[] = [
  'https://potluck.descaps.ca',
  'https://menu-noel.descaps.ca', // Potluck's holiday edition
  'https://pigeon.descaps.ca',
  'https://popote.descaps.ca',
  'https://pie.descaps.ca', // Popote outside French
  'https://panier.descaps.ca',
  'https://pep.descaps.ca',
  'https://ensemble.descaps.ca',
  'https://pluriel.descaps.ca', // Ensemble's new name
  'https://popcorn.descaps.ca',
  'https://pissenlit.descaps.ca',
  'https://pochette.descaps.ca',
];

export interface PasskeySite {
  rpId: string;
  origin: string;
}
/** The passkeys' site for a page's address, or null where they do not work. `dev`: a local run, on http://localhost with
 *  any port, has its own rp.id (localhost), so its passkeys are never the real ones. */
export function passkeySite(url: string, dev: boolean): PasskeySite | null {
  const { origin, hostname } = new URL(url);
  if (PASSKEY_ORIGINS.includes(origin)) return { rpId: PASSKEY_RP_ID, origin };
  return dev && hostname === 'localhost' ? { rpId: 'localhost', origin } : null;
}
