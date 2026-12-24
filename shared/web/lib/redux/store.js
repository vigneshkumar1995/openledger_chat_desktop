"use client";

import { configureStore } from "@reduxjs/toolkit";
import authReducer from "./auth-slice";

export function makeStore() {
  return configureStore({
    reducer: {
      auth: authReducer,
    },
  });
}

/** Singleton for client components that need the store outside Provider. */
let store;

export function getStore() {
  if (!store) store = makeStore();
  return store;
}
