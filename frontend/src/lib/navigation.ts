/** Navigasi penuh halaman; dipisah agar bisa di-mock di tes (jsdom tidak mengimplementasikan navigasi). */
export function goto(path: string): void {
  window.location.assign(path);
}
