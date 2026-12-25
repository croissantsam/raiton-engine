import { host as zipHost } from 'zip:host';

// Installs the SMIL domain on the first SVG animation use. The host function is
// registered by `smil::install_lazy`; reading it has no effect once the domain
// is loaded, so every trigger can call this helper freely.
export function ensureSmilLazy(): void {
  if (typeof zipHost.__zipSmilScheduleFor === 'function') return;
  var ensure = (zipHost as unknown as { __zipInstallSmilLazy?: () => void }).__zipInstallSmilLazy;
  if (typeof ensure === 'function') ensure();
}
