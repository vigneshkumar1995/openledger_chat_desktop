"use client";

import { Provider } from "react-redux";
import { getStore } from "@/lib/redux/store";

export function ReduxProvider({ children }) {
  return <Provider store={getStore()}>{children}</Provider>;
}
