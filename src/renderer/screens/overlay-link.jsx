/** /settings/<section> or /subscription as an address (a new window, a saved link): the start screen with it open on top. */
import { useEffect } from "react";
import { navigate } from "../next/location-store";

export default function OverlayLink() {
  useEffect(() => {
    const wanted = window.location.pathname + window.location.search;
    navigate("/chat", { replace: true });
    navigate(wanted);
  }, []);
  return null;
}
