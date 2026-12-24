/** How a page is shown (grid or list, tile size), remembered on this computer. */
import { useState } from "react";

const KEY = (name) => `heyopen:view:${name}`;
export function usePref(name, initial, valid = (v) => typeof v === typeof initial) {
  const [value, setValue] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY(name)));
      return valid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  const change = (next) => {
    setValue(next);
    try {
      localStorage.setItem(KEY(name), JSON.stringify(next));
    } catch {
      /* it still applies, it just isn't remembered */
    }
  };
  return [value, change];
}
