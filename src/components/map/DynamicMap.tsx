import dynamic from "next/dynamic";

import type { MapViewProps } from "@/components/map/MapView";
import { useGoogleKeyRejected, watchGoogleKey } from "@/lib/map/google-auth";

const loading = () => (
  <div className="flex h-full w-full items-center justify-center bg-cream text-charcoal/60">
    Loading map...
  </div>
);

// v2: Google map whenever a browser key is set, unless NEXT_PUBLIC_MAP_PROVIDER=leaflet; otherwise the Leaflet/OSM map (v1).
const useGoogle = process.env.NEXT_PUBLIC_MAP_PROVIDER !== "leaflet" && !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;

export const usesGoogleMap = useGoogle;

// Before the Maps script loads, so a rejected key is caught.
if (useGoogle) watchGoogleKey();

const GoogleMap = dynamic(() => import("./GoogleMapView"), { ssr: false, loading });
const LeafletMap = dynamic(() => import("./MapView"), { ssr: false, loading });

/** The Google map, or the Leaflet map when there is no key or Google rejected it (see google-auth). */
function DynamicMap(props: MapViewProps) {
  const rejected = useGoogleKeyRejected();
  return useGoogle && !rejected ? <GoogleMap {...props} /> : <LeafletMap {...props} />;
}

export { DynamicMap };
