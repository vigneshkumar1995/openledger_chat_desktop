/** The connection, in the window's bar and in the bar of an open sheet. Says nothing while all is well. */
import { Check, Loader2, WifiOff } from "lucide-react";
import { checkConnection, useConnection } from "../app/connection";

const LOOKS = {
  offline: [WifiOff, "Offline", "This computer isn’t connected to the internet. Chats kept on it still open; answers need a connection."],
  reconnecting: [Loader2, "Reconnecting…", "HeyOpen can’t be reached. It keeps trying by itself."],
  back: [Check, "Back online", ""],
};
export function ConnectionStatus() {
  const state = useConnection();
  const [Icon, text, about] = LOOKS[state] ?? [];
  return (
    <div role="status" className="wb-connection" data-testid="connection" data-state={state}>
      {text ? <span title={about}><Icon aria-hidden /> {text}</span> : null}
      {about ? <button type="button" onClick={checkConnection}>Try now</button> : null}
    </div>
  );
}
