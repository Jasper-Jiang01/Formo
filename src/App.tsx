import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary.tsx";
import type { StudioRoute } from "./StudioApp.tsx";

const OfficialWebsite = lazy(() =>
  import("@/website/OfficialWebsite.tsx").then((m) => ({ default: m.OfficialWebsite })),
);
const StudioApp = lazy(() =>
  import("./StudioApp.tsx").then((m) => ({ default: m.StudioApp })),
);

function hasOidcParamsLight(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return Boolean((params.get("code") && params.get("state")) || params.get("error"));
}

function readCachedUserName(): string | null {
  try {
    const raw = localStorage.getItem("altera_auth_session_v1");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      expiresAt?: number;
      user?: { name?: string; phone?: string; email?: string };
    };
    if (typeof parsed.expiresAt === "number" && Date.now() >= parsed.expiresAt) return null;
    return parsed.user?.name || parsed.user?.phone || parsed.user?.email || null;
  } catch {
    return null;
  }
}

function parseTopRoute(): { view: "landing" } | StudioRoute {
  if (typeof window === "undefined") return { view: "landing" };
  if (hasOidcParamsLight()) return { view: "auth" };
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "/login" || hash === "/auth") return { view: "auth" };
  if (hash === "/workspace" || hash === "/studio" || hash === "/app") return { view: "workspace" };
  if (hash === "/focus") return { view: "focus" };
  if (hash === "/demo") return { view: "focus", demo: true };
  const forkMatch = hash.match(/^\/fork\/([a-f0-9]{32})/i);
  if (forkMatch?.[1]) return { view: "fork", shareId: forkMatch[1] };
  const match = hash.match(/^\/project\/([^/?#]+)/);
  if (match?.[1]) return { view: "canvas", projectId: decodeURIComponent(match[1]) };
  return { view: "landing" };
}

function goHash(hash: string) {
  if (typeof window !== "undefined" && window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

export function App() {
  const [route, setRoute] = useState<{ view: "landing" } | StudioRoute>(() => parseTopRoute());
  const [cachedName, setCachedName] = useState<string | null>(() => readCachedUserName());

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseTopRoute());
      setCachedName(readCachedUserName());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (route.view === "landing") {
    const enterOrLogin = (hash: string, nextRoute: StudioRoute) => {
      if (!cachedName) {
        goHash("#/login");
        setRoute({ view: "auth" });
        return;
      }
      goHash(hash);
      setRoute(nextRoute);
    };
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="h-screen w-screen bg-white" />}>
          <OfficialWebsite
            userName={cachedName}
            onEnterWorkspace={() => enterOrLogin("#/workspace", { view: "workspace" })}
            onOpenLogin={() => {
              goHash("#/login");
              setRoute({ view: "auth" });
            }}
            onOpenDemo={() => enterOrLogin("#/demo", { view: "focus", demo: true })}
            onOpenFocus={() => enterOrLogin("#/focus", { view: "focus" })}
            onOpenLunarProject={() =>
              enterOrLogin("#/project/default", { view: "canvas", projectId: "default" })
            }
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <Suspense fallback={<div className="h-screen w-screen bg-[#090908]" />}>
        <StudioApp initialRoute={route} />
      </Suspense>
    </ErrorBoundary>
  );
}
