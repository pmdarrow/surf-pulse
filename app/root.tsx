import { useEffect } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useNavigation,
} from "react-router";
import { AlertCircle } from "lucide-react";

import type { Route } from "./+types/root";
import { LoadingBar } from "@/components/LoadingBar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { startupImageLinks } from "@/lib/startup-images";
import { MapScrollHold, mapPageScript } from "@/lib/use-screen-page-height";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
  { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/manifest.json" },
  ...startupImageLinks(),
];

/**
 * `<ScrollRestoration>` puts each page back where it was, and turns the browser's own
 * scroll restoration off. With it off, iOS shows a blank white page while swiping back to a
 * page that was scrolled, instead of its picture of that page. Turning it back on keeps
 * iOS's picture. The router still puts the page in place once it's drawn, and scrolls new
 * pages to the top. Must come after `<ScrollRestoration>`, so that it runs after it.
 */
function BrowserScrollRestoration() {
  useEffect(() => {
    const restore = () => {
      window.history.scrollRestoration = "auto";
    };
    restore();
    // The router turns it off again when the page comes back from the back/forward cache.
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  return null;
}

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  // Follow the page being opened, so the document is ready for it as it appears.
  const { pathname } = useNavigation().location ?? location;
  const isMap = isMapPathname(pathname);
  return (
    <html lang="en" className={isMap ? "station-map-document bg-background" : "bg-background"}>
      <head>
        <meta charSet="utf-8" />
        {/* Without this, iOS ignores the startup images when the app opens from the home screen. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/* Every page covers the whole screen, so iOS reports the same safe areas on each and
            the bottom tab bar keeps its place between screens. Android Chrome would otherwise
            widen the page's frame to fit the table so it could be zoomed out, which pushes the
            tab bar off screen and stops the table's header from staying at the top. */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, minimum-scale=1, viewport-fit=cover"
        />
        <Meta />
        <Links />
      </head>
      <body>
        <div className="status-bar-backdrop" aria-hidden="true" />
        {children}
        <ScrollRestoration />
        <BrowserScrollRestoration />
        {/* Sizes the map and scrolls it behind Safari's status bar before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: mapPageScript }} suppressHydrationWarning />
        <MapScrollHold onMap={isMap} pathname={location.pathname} />
        <Scripts />
      </body>
    </html>
  );
}

function isMapPathname(pathname: string) {
  return pathname === "/map" || pathname.startsWith("/map/");
}

const TZ_COOKIE = "tz";

export default function App() {
  // Persist the browser's timezone in a cookie so the server can use it for SSR,
  // avoiding dependence on the Cloudflare PoP timezone which varies by edge location.
  useEffect(() => {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!document.cookie.includes(`${TZ_COOKIE}=${browserTz}`)) {
      const maxAge = 100 * 365 * 24 * 60 * 60;
      document.cookie = `${TZ_COOKIE}=${browserTz}; path=/; max-age=${maxAge}; SameSite=Lax`;
    }
  }, []);

  return (
    <>
      <LoadingBar />
      <Outlet />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "Oops!";
  let details = "An unexpected error occurred.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "404" : "Error";
    details =
      error.status === 404 ? "The requested page could not be found." : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="min-h-screen bg-background p-8 flex items-center justify-center">
      <Card className="max-w-2xl w-full">
        <CardHeader>
          <CardTitle>{message}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{details}</AlertDescription>
          </Alert>
          {stack && (
            <pre className="w-full p-4 overflow-x-auto rounded-lg bg-background text-muted-foreground text-sm font-mono">
              <code>{stack}</code>
            </pre>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
