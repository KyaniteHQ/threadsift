export function attachHost(host: HTMLElement, surface: HTMLElement | null) {
  if (surface === null || host.parentElement === surface) return;
  if (host.isConnected && surface.isConnected && "moveBefore" in surface) {
    surface.moveBefore(host, surface.firstChild);
  } else {
    surface.prepend(host);
  }
}
