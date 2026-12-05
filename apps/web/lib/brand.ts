/**
 * Product name shown to people (menu, sign-in pages, browser tab).
 * Set NEXT_PUBLIC_PRODUCT_NAME to rebrand a deployment; the default keeps the
 * upstream name. Licence notices and code identifiers always stay "OpenVPM".
 */
export const PRODUCT_NAME =
  process.env.NEXT_PUBLIC_PRODUCT_NAME?.trim() || "OpenVPM";
