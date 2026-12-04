/** The one active ad integration: a Monetag Direct Link on unlock. */
import { getConfig } from "./config.js";

export function monetagLink() {
  return String(getConfig().ads?.monetagLink ?? "").trim();
}

export function hasMonetag() {
  return Boolean(monetagLink());
}
