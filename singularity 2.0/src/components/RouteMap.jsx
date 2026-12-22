import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';

// Fix default Leaflet marker icons in Vite
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

function FitBounds({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length >= 2) {
      map.fitBounds(points, { padding: [40, 40] });
    }
  }, [points, map]);
  return null;
}

function MapClickHandler({ onSelectOrigin }) {
  useMapEvents({
    click(e) {
      if (onSelectOrigin) {
        onSelectOrigin(
          Number(e.latlng.lat.toFixed(4)),
          Number(e.latlng.lng.toFixed(4))
        );
      }
    },
  });
  return null;
}

export default function RouteMap({ ambulance, hospitals, selectedHospital, onSelectOrigin }) {
  const [routeCoords, setRouteCoords] = useState([]);
  const [routeSource, setRouteSource] = useState('none'); // 'osrm' | 'fallback' | 'none'
  const [osrmEta, setOsrmEta] = useState(null);

  useEffect(() => {
    if (!ambulance || !selectedHospital) {
      setRouteCoords([]);
      setRouteSource('none');
      setOsrmEta(null);
      return;
    }

    const controller = new AbortController();
    const url = `https://router.project-osrm.org/route/v1/driving/${ambulance.longitude},${ambulance.latitude};${selectedHospital.longitude},${selectedHospital.latitude}?overview=full&geometries=geojson`;

    fetch(url, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (data.code === 'Ok' && data.routes?.[0]) {
          const coords = data.routes[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]);
          setRouteCoords(coords);
          setRouteSource('osrm');
          setOsrmEta(Math.round(data.routes[0].duration / 60));
        } else {
          throw new Error('OSRM no route');
        }
      })
      .catch(() => {
        // Clearly labelled fallback route if OSRM is unavailable
        setRouteCoords([
          [ambulance.latitude, ambulance.longitude],
          [selectedHospital.latitude, selectedHospital.longitude],
        ]);
        setRouteSource('fallback');
        setOsrmEta(null);
      });

    return () => controller.abort();
  }, [ambulance, selectedHospital]);

  const center = ambulance ? [ambulance.latitude, ambulance.longitude] : [19.0544, 72.8402];
  const boundsPoints = selectedHospital
    ? [
        [ambulance.latitude, ambulance.longitude],
        [selectedHospital.latitude, selectedHospital.longitude],
      ]
    : [];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 12 }}>
        <span style={{ color: '#94a3b8' }}>
          OpenStreetMap + OSRM Routing (OSRM is not a live traffic feed)
        </span>
        {selectedHospital && (
          <span className={`badge ${routeSource === 'osrm' ? 'badge-green' : 'badge-amber'}`}>
            {routeSource === 'osrm'
              ? `OSRM Route (${osrmEta} min est.)`
              : 'Fallback Straight-Line Route'}
          </span>
        )}
      </div>

      <div className="map-container">
        <MapContainer center={center} zoom={12} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapClickHandler onSelectOrigin={onSelectOrigin} />

          {ambulance && (
            <Marker position={[ambulance.latitude, ambulance.longitude]}>
              <Popup>
                <strong>Ambulance {ambulance.callsign}</strong>
                <br />
                Status: {ambulance.status}
              </Popup>
            </Marker>
          )}

          {hospitals.map((h) => (
            <Marker key={h.id} position={[h.latitude, h.longitude]}>
              <Popup>
                <strong>{h.shortName}</strong>
                <br />
                Status: {h.emergency_status} | ICU: {h.icu_beds_available} | Vent:{' '}
                {h.ventilators_available}
              </Popup>
            </Marker>
          ))}

          {routeCoords.length > 0 && (
            <Polyline
              positions={routeCoords}
              pathOptions={{
                color: routeSource === 'osrm' ? '#38bdf8' : '#f59e0b',
                weight: 5,
                dashArray: routeSource === 'fallback' ? '8, 8' : undefined,
              }}
            />
          )}

          {boundsPoints.length >= 2 && <FitBounds points={boundsPoints} />}
        </MapContainer>
      </div>
    </div>
  );
}
