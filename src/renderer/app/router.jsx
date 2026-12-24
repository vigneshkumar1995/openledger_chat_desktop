/** Renders the screen for the current route, with an error boundary per screen. */
import { Component, Suspense, lazy, useEffect, useMemo, useSyncExternalStore } from "react";
import { NavigationSignal, ParamsContext } from "next/navigation";
import { isWebsitePath } from "../../common/web-paths";
import { getSnapshot, navigate, subscribe } from "../next/location-store";
import { matchRoute } from "./routes";
import { ScreenError, ScreenNotFound, ScreenOnWebsite } from "./screen-states";

const Blank = () => <div className="h-full flex-1 bg-canvas" aria-busy="true" />;

const components = new Map();
function componentFor(route) {
  const key = route.key ?? route.path;
  if (!components.has(key)) components.set(key, lazy(route.load));
  return components.get(key);
}

class ScreenBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    if (!(error instanceof NavigationSignal)) console.error("[desktop] screen crashed:", error);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (error instanceof NavigationSignal) return error.kind === "redirect" ? <Redirect to={error.href} /> : <ScreenNotFound />;
    return <ScreenError error={error} onRetry={() => this.setState({ error: null })} />;
  }
}

function Redirect({ to }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return <Blank />;
}

/** A website address opened directly (Back, a saved address). Links never get this far: navigate() sends them out. */
function OnWebsite({ href }) {
  return <ScreenOnWebsite onOpen={() => window.open(new URL(href, __WEB_ORIGIN__).href, "_blank", "noopener")} />;
}

export function Router() {
  const { route: href } = useSyncExternalStore(subscribe, getSnapshot);
  const url = useMemo(() => new URL(href, window.location.origin), [href]);
  const match = useMemo(() => matchRoute(url.pathname), [url]);
  const params = useMemo(() => match?.params ?? {}, [match]);
  /* Some shared screens still take Next's promise form of params: one promise per navigation. */
  const paramsPromise = useMemo(() => Promise.resolve(params), [params]);

  if (!match) return isWebsitePath(url.pathname) ? <OnWebsite href={href} /> : <ScreenNotFound />;
  const { route } = match;
  if (route.redirect) return <Redirect to={route.redirect(params) + url.search} />;

  const Screen = componentFor(route);
  const props = route.props ? route.props({ params, query: url.searchParams }) : { params: route.asyncParams ? paramsPromise : params };
  return (
    <ScreenBoundary key={route.key ?? route.path}>
      <ParamsContext.Provider value={params}>
        <Suspense fallback={<Blank />}>
          <Screen {...props} />
        </Suspense>
      </ParamsContext.Provider>
    </ScreenBoundary>
  );
}
