"use client";

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
// Mismo estilo (y atribución OpenFreeMap/OSM del TileJSON) que VyroMap de la app móvil.
import estilo from "../../../mobile/assets/map/vyro-dark.json";

type Punto = { lng: number; lat: number };

const punto = (color: string, borde: string, size: number) => {
  const el = document.createElement("div");
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid ${borde};box-shadow:0 0 0 2px rgba(0,0,0,.5)`;
  return el;
};

// Se carga con import() solo desde /viaje: maplibre-gl no entra al bundle del panel.
export default function ViajeMapa({ taxi, destino, reducir }: { taxi: Punto | null; destino: Punto | null; reducir: boolean }) {
  const caja = useRef<HTMLDivElement>(null);
  const mapa = useRef<maplibregl.Map | null>(null);
  const marcaTaxi = useRef<maplibregl.Marker | null>(null);
  const marcaDestino = useRef<maplibregl.Marker | null>(null);
  const anim = useRef(0);
  const encuadrado = useRef(false);
  const centrado = useRef(false); // ya se centró en el destino a falta de taxi

  useEffect(() => {
    const m = new maplibregl.Map({
      container: caja.current!,
      style: estilo as unknown as maplibregl.StyleSpecification,
      center: [-63.18, -17.78],
      zoom: 12,
      attributionControl: { compact: true },
      cooperativeGestures: true, // la página scrollea: el mapa pide dos dedos / Ctrl para moverse
      locale: {
        "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl + rueda para acercar el mapa",
        "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ + rueda para acercar el mapa",
        "CooperativeGesturesHandler.MobileHelpText": "Usa dos dedos para mover el mapa",
        "AttributionControl.ToggleAttribution": "Mostrar atribución",
        "AttributionControl.MapFeedback": "Comentarios del mapa",
        "NavigationControl.ZoomIn": "Acercar",
        "NavigationControl.ZoomOut": "Alejar",
      },
    });
    mapa.current = m;
    // Atribución colapsada al inicio (sigue accesible con su botón): abierta tapa los marcadores en 360 px.
    // Cerrado = sin `open` ni la clase; el control se reabre solo al medir el mapa, así que se cierra también al cargar.
    const colapsar = () => {
      const atrib = caja.current?.querySelector(".maplibregl-ctrl-attrib");
      atrib?.removeAttribute("open");
      atrib?.classList.remove("maplibregl-compact-show");
    };
    colapsar();
    m.once("load", colapsar);
    return () => {
      cancelAnimationFrame(anim.current);
      m.remove();
      mapa.current = marcaTaxi.current = marcaDestino.current = null;
    };
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    if (!destino) {
      marcaDestino.current?.remove();
      marcaDestino.current = null;
    } else if (!marcaDestino.current) {
      marcaDestino.current = new maplibregl.Marker({ element: punto("#ffffff", "#191919", 16) }).setLngLat([destino.lng, destino.lat]).addTo(m);
    }
    if (!taxi) {
      marcaTaxi.current?.remove();
      marcaTaxi.current = null;
      encuadrado.current = false;
      if (destino && !centrado.current) {
        centrado.current = true;
        m.jumpTo({ center: [destino.lng, destino.lat], zoom: 15 });
      }
      return;
    }
    centrado.current = false;
    const a = marcaTaxi.current?.getLngLat();
    if (!marcaTaxi.current) {
      marcaTaxi.current = new maplibregl.Marker({ element: punto("#f6c200", "#191919", 22) }).setLngLat([taxi.lng, taxi.lat]).addTo(m);
    } else if (a && !reducir) {
      // Desliza el marcador a la nueva posición en 1,5 s.
      cancelAnimationFrame(anim.current);
      const t0 = performance.now();
      const paso = (t: number) => {
        const k = Math.min(1, (t - t0) / 1500);
        marcaTaxi.current?.setLngLat([a.lng + (taxi.lng - a.lng) * k, a.lat + (taxi.lat - a.lat) * k]);
        if (k < 1) anim.current = requestAnimationFrame(paso);
      };
      anim.current = requestAnimationFrame(paso);
    } else {
      marcaTaxi.current.setLngLat([taxi.lng, taxi.lat]);
    }
    if (!encuadrado.current) {
      encuadrado.current = true;
      if (destino) m.fitBounds([[Math.min(taxi.lng, destino.lng), Math.min(taxi.lat, destino.lat)], [Math.max(taxi.lng, destino.lng), Math.max(taxi.lat, destino.lat)]], { padding: 56, maxZoom: 16, animate: false });
      else m.jumpTo({ center: [taxi.lng, taxi.lat], zoom: 15 });
    }
  }, [taxi, destino, reducir]);

  return <div ref={caja} className="h-full w-full" />;
}
