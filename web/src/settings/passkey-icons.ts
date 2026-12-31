import apple from "./passkey-providers/apple.svg";
import bitwarden from "./passkey-providers/bitwarden.svg";
import chrome from "./passkey-providers/chrome.svg";
import dashlane from "./passkey-providers/dashlane.svg";
import enpass from "./passkey-providers/enpass.svg";
import google from "./passkey-providers/google.svg";
import icloud from "./passkey-providers/icloud.svg";
import keepassdx from "./passkey-providers/keepassdx.svg";
import keepassxc from "./passkey-providers/keepassxc.svg";
import keeper from "./passkey-providers/keeper.svg";
import lastpass from "./passkey-providers/lastpass.svg";
import microsoft from "./passkey-providers/microsoft.svg";
import nordpass from "./passkey-providers/nordpass.svg";
import onepassword from "./passkey-providers/onepassword.svg";
import proton from "./passkey-providers/proton.svg";
import samsung from "./passkey-providers/samsung.svg";
import windows from "./passkey-providers/windows.svg";

const PROVIDER_ICONS: ReadonlyMap<string | undefined, string> = new Map([
  ["Apple Passwords", apple],
  ["Bitwarden", bitwarden],
  ["Chrome on Mac", chrome],
  ["Dashlane", dashlane],
  ["Enpass", enpass],
  ["Google Password Manager", google],
  ["iCloud Keychain", icloud],
  ["KeePassDX", keepassdx],
  ["KeePassXC", keepassxc],
  ["Keeper", keeper],
  ["LastPass", lastpass],
  ["Microsoft Password Manager", microsoft],
  ["NordPass", nordpass],
  ["1Password", onepassword],
  ["Proton Pass", proton],
  ["Samsung Pass", samsung],
  ["Windows Hello", windows],
]);

export function providerIcon(provider: string | undefined): string | undefined {
  return PROVIDER_ICONS.get(provider);
}
