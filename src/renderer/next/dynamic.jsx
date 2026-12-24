/** Desktop implementation of `next/dynamic`: React.lazy with the same options the app uses. */
import { Suspense, lazy } from "react";

export default function dynamic(load, { loading: Loading } = {}) {
  const Lazy = lazy(async () => {
    const mod = await load();
    return typeof mod === "function" ? { default: mod } : { default: mod.default ?? mod };
  });
  return function Dynamic(props) {
    return (
      <Suspense fallback={Loading ? <Loading isLoading /> : null}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}
