import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, { CustomLayerInterface } from 'maplibre-gl';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import 'maplibre-gl/dist/maplibre-gl.css';

type PuskesmasConfig = {
  id: string;
  name: string;
  glbPath: string;
  lng: number;
  lat: number;
  pitchDeg: number;
  rollDeg: number;
  yawDeg: number;
  scaleMultiplier: number;
  offsetForward: number;
  offsetRight: number;
};

type BasemapKey = 'osm' | 'terrain' | 'satellite';

const BASEMAP_LAYER_IDS: Record<BasemapKey, string> = {
  osm: 'base-osm',
  terrain: 'google-terrain',
  satellite: 'google-satellite',
};

const BASEMAP_LABELS: Record<BasemapKey, string> = {
  osm: 'OpenStreetMap',
  terrain: 'Google Terrain',
  satellite: 'Google Satellite/Imagery',
};

const TOPONIMI_SOURCE_ID = 'toponimi-source';
const TOPONIMI_LAYER_ID = 'toponimi-layer';
const TOPONIMI_LAYER_IDS = [
  TOPONIMI_LAYER_ID,
  `${TOPONIMI_LAYER_ID}-clusters`,
  `${TOPONIMI_LAYER_ID}-cluster-count`,
] as const;

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const App = () => {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const [models, setModels] = useState<PuskesmasConfig[]>([]);
  const modelsRef = useRef<PuskesmasConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const geojsonRef = useRef<any | null>(null);
  const [hasGeojson, setHasGeojson] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [activeBasemap, setActiveBasemap] = useState<BasemapKey>('osm');
  const [puskesmasVisible, setPuskesmasVisible] = useState(true);
  const puskesmasVisibilityRef = useRef(true);
  const [toponimiVisible, setToponimiVisible] = useState(false);
  const [toponimiLoading, setToponimiLoading] = useState(false);
  const [toponimiLayersReady, setToponimiLayersReady] = useState(false);
  const [toponimiError, setToponimiError] = useState<string | null>(null);
  const toponimiCache = useRef<GeoJSON.FeatureCollection | null>(null);

  const runAfterStyleLoaded = useCallback(
    (map: maplibregl.Map, callback: () => void) => {
      if (map.isStyleLoaded()) {
        callback();
      } else {
        map.once('styledata', callback);
      }
    },
    []
  );

  const applyBasemapVisibility = useCallback((map: maplibregl.Map, key: BasemapKey) => {
    (Object.entries(BASEMAP_LAYER_IDS) as [BasemapKey, string][]).forEach(([layerKey, layerId]) => {
      if (!map.getLayer(layerId)) return;
      map.setLayoutProperty(layerId, 'visibility', layerKey === key ? 'visible' : 'none');
    });
  }, []);

  const applyToponimiVisibility = useCallback((map: maplibregl.Map, visible: boolean) => {
    TOPONIMI_LAYER_IDS.forEach((layerId) => {
      if (!map.getLayer(layerId)) return;
      map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
    });
  }, []);

  const ensureToponimiData = useCallback(async () => {
    if (toponimiCache.current) return toponimiCache.current;
    setToponimiError(null);
    setToponimiLoading(true);
    try {
      const response = await fetch('/TOPONIMI_2024_PT.geojson');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as GeoJSON.FeatureCollection;
      toponimiCache.current = payload;
      return payload;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Gagal memuat layer Toponimi';
      setToponimiError(message);
      return null;
    } finally {
      setToponimiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!mapContainer.current) return;

    // ===== UTIL =====

    function namaToGLB(name: string): string {
      if (!name) return '';
      const formatted = name
        .trim()
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join('_');
      return `/${formatted}.glb`;
    }

    function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
      const R = 6371000;
      const toRad = (d: number) => (d * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    }

    // Fallback jika tidak ada GeoJSON
    const fallbackModels: PuskesmasConfig[] = [
      {
        id: 'puskesmas-sungai-andai',
        name: 'Puskesmas Sungai Andai',
        glbPath: '/Puskesmas_Sungai_Andai.glb',
        lat: -3.2897,
        lng: 114.6138,
        pitchDeg: 0,
        rollDeg: 0,
        yawDeg: 10,
        scaleMultiplier: 1.4,
        offsetForward: -1,
        offsetRight: 0,
      },
      {
        id: 'puskesmas-kelayan-timur',
        name: 'Puskesmas Kelayan Timur',
        glbPath: '/Puskesmas_Kelayan_Timur.glb',
        lat: -3.3429160714278243,
        lng: 114.59113654326049,
        pitchDeg: 0,
        rollDeg: 0,
        yawDeg: 10,
        scaleMultiplier: 1.4,
        offsetForward: -1,
        offsetRight: 0,
      },
      {
        id: 'puskesmas-pelambuan',
        name: 'Puskesmas Pelambuan',
        glbPath: '/Puskesmas_Pelambuan.glb',
        lat: -3.3183520668125346,
        lng: 114.56359386937001,
        pitchDeg: 0,
        rollDeg: 0,
        yawDeg: 10,
        scaleMultiplier: 1.4,
        offsetForward: -1,
        offsetRight: 0,
      },
    ];

    const initialCenterLng = fallbackModels[0].lng;
    const initialCenterLat = fallbackModels[0].lat;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: '/style.json',
      center: [initialCenterLng, initialCenterLat],
      zoom: 18,
      pitch: 60,
      bearing: -40,
      antialias: true,
    });

    map.dragRotate.enable();
    map.touchZoomRotate.enable();
    map.addControl(
      new maplibregl.NavigationControl({
        showCompass: true,
        showZoom: true,
        visualizePitch: true,
      }),
      'top-right'
    );

    mapRef.current = map;
    setMapReady(true);

    async function loadModelsFromGeoJSON(): Promise<PuskesmasConfig[] | null> {
      try {
        const res = await fetch('/PUSKESMAS_PT.geojson');
        console.log('Fetch status:', res.status, res.statusText);
        if (!res.ok) {
          console.error('Fetch error:', res.status, res.statusText);
          return null;
        }
        const geojson = await res.json();
        console.log('GeoJSON loaded:', geojson);
        if (!geojson || !Array.isArray(geojson.features)) {
          console.error('GeoJSON invalid or missing features array', geojson);
          return null;
        }

        geojsonRef.current = geojson;
        const models: PuskesmasConfig[] = [];

        geojson.features.forEach((f: any, idx: number) => {
          if (!f || f.geometry?.type !== 'Point') return;
          const coords = f.geometry.coordinates;
          if (!coords || coords.length < 2) return;

          const lng = coords[0];
          const lat = coords[1];

          const props = f.properties || {};
          const nama: string | undefined = props.NAMOBJ || props.nama || props.name;
          if (!nama) return;

          // Transformasi nama: kapital setiap kata dan prefix "Puskesmas"
          const namaTransformed = 'Puskesmas ' + nama
            .toLowerCase()
            .split(' ')
            .map(kata => kata.charAt(0).toUpperCase() + kata.slice(1))
            .join(' ');

          const glbPath = namaToGLB(namaTransformed);

          const pitchDeg = props.pitch ?? props.PITCH ?? 0;
          const rollDeg = props.roll ?? props.ROLL ?? 0;
          const yawDeg = props.yaw ?? props.YAW ?? 10;
          const scaleMultiplier = props.scale ?? props.SCALE ?? 1.4;
          const offsetForward = props.offsetForward ?? props.OFFSET_FORWARD ?? -1;
          const offsetRight = props.offsetRight ?? props.OFFSET_RIGHT ?? 0;

          models.push({
            id: nama.replace(/\s+/g, '_').toLowerCase() || `puskesmas-${idx}`,
            name: namaTransformed,
            glbPath,
            lng,
            lat,
            pitchDeg,
            rollDeg,
            yawDeg,
            scaleMultiplier,
            offsetForward,
            offsetRight,
          });
        });

        if (!models.length) return null;
        return models;
      } catch {
        return null;
      }
    }

    function createPuskesmasLayer(
      mapInstance: maplibregl.Map,
      id: string,
      getConfig: () => PuskesmasConfig | undefined
    ): CustomLayerInterface {
      let scene: THREE.Scene | undefined;
      let camera: THREE.Camera | undefined;
      let renderer: THREE.WebGLRenderer | undefined;

      const layer: CustomLayerInterface & { modelLoaded?: boolean } = {
        id: `three-glb-${id}`,
        type: 'custom',
        renderingMode: '3d',

        onAdd(map, gl) {
          const cfg = getConfig();
          if (!cfg) return;

          scene = new THREE.Scene();
          camera = new THREE.Camera();

          renderer = new THREE.WebGLRenderer({
            canvas: map.getCanvas(),
            context: gl,
          });
          renderer.autoClear = false;
          renderer.physicallyCorrectLights = true;
          renderer.outputEncoding = THREE.sRGBEncoding;
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.0;
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFSoftShadowMap;

          const dirLight = new THREE.DirectionalLight(0xffffff, 1);
          dirLight.position.set(50, 100, 100);
          dirLight.castShadow = true;
          dirLight.shadow.mapSize.set(1024, 1024);
          scene.add(dirLight);

          const ambient = new THREE.AmbientLight(0xffffff, 0.4);
          scene.add(ambient);

          const ktx2Loader = new KTX2Loader()
            .setTranscoderPath('/basis/')
            .detectSupport(renderer);

          const dracoLoader = new DRACOLoader();
          dracoLoader.setDecoderPath('/draco/');

          const gltfLoader = new GLTFLoader();
          gltfLoader.setDRACOLoader(dracoLoader);
          gltfLoader.setKTX2Loader(ktx2Loader);

          const loadModelWithFallback = (path: string, isFallback = false) => {
            gltfLoader.load(
              path,
              (gltf) => {
                const model = gltf.scene;
                model.rotation.x = Math.PI / 2; // orientasi dasar

                model.traverse((obj: any) => {
                  if (obj.isMesh) {
                    obj.castShadow = true;
                    obj.receiveShadow = true;
                  }
                });

                model.visible = true;
                scene?.add(model);
                layer.modelLoaded = true;

                dracoLoader.dispose();
                ktx2Loader.dispose();
              },
              undefined,
              () => {
                if (!isFallback) {
                  loadModelWithFallback('/cube.glb', true);
                } else {
                  layer.modelLoaded = false;
                  dracoLoader.dispose();
                  ktx2Loader.dispose();
                }
              }
            );
          };

          loadModelWithFallback(cfg.glbPath);
        },

        render(gl, matrix) {
          if (!scene || !camera || !renderer) return;

          if (!puskesmasVisibilityRef.current) return;

          const cfg = getConfig();
          if (!cfg) return;

          const zoom = mapInstance.getZoom();
          if (zoom < 18) return;

          const center = mapInstance.getCenter();
          const dist = distanceMeters(center.lat, center.lng, cfg.lat, cfg.lng);
          if (dist > 1000) return;

          const merc = maplibregl.MercatorCoordinate.fromLngLat(
            [cfg.lng, cfg.lat],
            0
          );
          const metersPerUnit = merc.meterInMercatorCoordinateUnits();

          const rotateX = (cfg.pitchDeg * Math.PI) / 180;
          const rotateY = (cfg.rollDeg * Math.PI) / 180;
          const rotateZ = (cfg.yawDeg * Math.PI) / 180;

          const translateX = merc.x + cfg.offsetRight * metersPerUnit;
          const translateY = merc.y + cfg.offsetForward * metersPerUnit;
          const translateZ = merc.z;
          const scaleVal = metersPerUnit * cfg.scaleMultiplier;

          const rotationX = new THREE.Matrix4().makeRotationAxis(
            new THREE.Vector3(1, 0, 0),
            rotateX
          );
          const rotationY = new THREE.Matrix4().makeRotationAxis(
            new THREE.Vector3(0, 1, 0),
            rotateY
          );
          const rotationZ = new THREE.Matrix4().makeRotationAxis(
            new THREE.Vector3(0, 0, 1),
            rotateZ
          );

          const translation = new THREE.Matrix4().makeTranslation(
            translateX,
            translateY,
            translateZ
          );

          const scale = new THREE.Matrix4().makeScale(
            scaleVal,
            -scaleVal,
            scaleVal
          );

          const worldMatrix = new THREE.Matrix4()
            .multiply(translation)
            .multiply(rotationZ)
            .multiply(rotationY)
            .multiply(rotationX)
            .multiply(scale);

          const mapMatrix = new THREE.Matrix4().fromArray(matrix);
          const projectionMatrix = mapMatrix.multiply(worldMatrix);

          camera.projectionMatrix = projectionMatrix;

          renderer.resetState();
          renderer.render(scene, camera);

          (mapInstance as any).triggerRepaint();
        },
      };

      return layer;
    }

    map.on('load', async () => {
      const fromGeoJSON = await loadModelsFromGeoJSON();
      let initialModels: PuskesmasConfig[];

      if (fromGeoJSON && fromGeoJSON.length) {
        initialModels = fromGeoJSON;
        setHasGeojson(true);
        const first = initialModels[0];
        if (first) map.setCenter([first.lng, first.lat]);
      } else {
        initialModels = fallbackModels;
        setHasGeojson(false);
      }

      modelsRef.current = initialModels;
      setModels(initialModels);
      if (!selectedId && initialModels.length > 0) {
        setSelectedId(initialModels[0].id);
      }

      if (!map.getSource(TOPONIMI_SOURCE_ID)) {
        map.addSource(TOPONIMI_SOURCE_ID, {
          type: 'geojson',
          data: EMPTY_FEATURE_COLLECTION,
          cluster: true,
          clusterRadius: 50,
          clusterMaxZoom: 16,
          buffer: 128,
          tolerance: 0.1,
          generateId: true,
        });

        map.addLayer({
          id: `${TOPONIMI_LAYER_ID}-clusters`,
          type: 'circle',
          source: TOPONIMI_SOURCE_ID,
          filter: ['has', 'point_count'],
          paint: {
            'circle-color': '#ff8c00',
            'circle-radius': ['step', ['get', 'point_count'], 15, 40, 20, 100, 25],
            'circle-opacity': 0.85,
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1.5,
          },
          layout: { visibility: 'none' },
        });

        map.addLayer({
          id: `${TOPONIMI_LAYER_ID}-cluster-count`,
          type: 'symbol',
          source: TOPONIMI_SOURCE_ID,
          filter: ['has', 'point_count'],
          layout: {
            'text-field': '{point_count_abbreviated}',
            'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
            'text-size': 11,
            visibility: 'none',
          },
          paint: {
            'text-color': '#fff',
          },
        });

        map.addLayer({
          id: TOPONIMI_LAYER_ID,
          type: 'circle',
          source: TOPONIMI_SOURCE_ID,
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': '#2b67ff',
            'circle-radius': 4,
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1,
            'circle-opacity': 0.9,
          },
          layout: { visibility: 'none' },
        });
      }
      setToponimiLayersReady(true);

      initialModels.forEach((cfg) => {
        const layer = createPuskesmasLayer(
          map,
          cfg.id,
          () => modelsRef.current.find((m) => m.id === cfg.id)
        );
        map.addLayer(layer);
      });
    });

    return () => {
      setToponimiLayersReady(false);
      setMapReady(false);
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    puskesmasVisibilityRef.current = puskesmasVisible;
    if (mapRef.current) {
      (mapRef.current as any).triggerRepaint?.();
    }
  }, [puskesmasVisible]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    runAfterStyleLoaded(map, () => applyBasemapVisibility(map, activeBasemap));
  }, [mapReady, activeBasemap, applyBasemapVisibility, runAfterStyleLoaded]);

  useEffect(() => {
    if (!toponimiLayersReady) return;
    const map = mapRef.current;
    if (!map) return;
    runAfterStyleLoaded(map, () => {
      applyToponimiVisibility(map, toponimiVisible);
      if (!toponimiVisible) return;
      ensureToponimiData().then((data) => {
        if (data) {
          const source = map.getSource(TOPONIMI_SOURCE_ID) as
            | maplibregl.GeoJSONSource
            | undefined;
          source?.setData(data);
        }
      });
    });
  }, [
    toponimiVisible,
    toponimiLayersReady,
    ensureToponimiData,
    applyToponimiVisibility,
    runAfterStyleLoaded,
  ]);

  // ===== GUI HANDLERS =====

  const updateConfigField = useCallback(
    (id: string, field: keyof PuskesmasConfig, value: number) => {
      setModels((prev) => {
        const updated = prev.map((m) =>
          m.id === id ? { ...m, [field]: value } : m
        );
        modelsRef.current = updated;
        const mapInstance = mapRef.current;
        if (mapInstance) {
          (mapInstance as any).triggerRepaint?.();
        }
        return updated;
      });
    },
    [mapRef, modelsRef]
  );

  const handleSaveJson = () => {
    if (!hasGeojson || !geojsonRef.current) return;

    const original = geojsonRef.current;
    const clone = JSON.parse(JSON.stringify(original));

    clone.features.forEach((f: any) => {
      const props = f.properties || {};
      const nama: string | undefined = props.NAMOBJ || props.namobj || props.nama;
      if (!nama) return;
      const id = nama.replace(/\s+/g, '_').toLowerCase();
      const cfg = modelsRef.current.find((m) => m.id === id);
      if (!cfg) return;

      props.yaw = cfg.yawDeg;
      props.pitch = cfg.pitchDeg;
      props.roll = cfg.rollDeg;
      props.scale = cfg.scaleMultiplier;
      props.offsetForward = cfg.offsetForward;
      props.offsetRight = cfg.offsetRight;

      if (
        f.geometry &&
        f.geometry.type === 'Point' &&
        Array.isArray(f.geometry.coordinates)
      ) {
        f.geometry.coordinates[0] = cfg.lng;
        f.geometry.coordinates[1] = cfg.lat;
      }
    });

    const blob = new Blob([JSON.stringify(clone, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PUSKESMAS_PT_with_transform.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const handleKeyboardShortcuts = (event: KeyboardEvent) => {
      if (!selectedId) return;

      const activeElement = document.activeElement as HTMLElement | null;
      if (activeElement) {
        const tag = activeElement.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          activeElement.isContentEditable
        ) {
          return;
        }
      }

      const cfg = modelsRef.current.find((m) => m.id === selectedId);
      if (!cfg) return;

      const ROTATION_STEP = 1;
      const OFFSET_STEP = 0.1;
      const SCALE_STEP = 0.05;
      const MIN_SCALE = 0.05;

      let handled = false;

      const applyField = (field: keyof PuskesmasConfig, value: number) => {
        updateConfigField(selectedId, field, value);
        handled = true;
      };

      if (
        event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        if (event.key === 'ArrowLeft') {
          applyField('yawDeg', cfg.yawDeg - ROTATION_STEP);
        } else if (event.key === 'ArrowRight') {
          applyField('yawDeg', cfg.yawDeg + ROTATION_STEP);
        } else if (event.key === 'ArrowUp') {
          applyField('pitchDeg', cfg.pitchDeg + ROTATION_STEP);
        } else if (event.key === 'ArrowDown') {
          applyField('pitchDeg', cfg.pitchDeg - ROTATION_STEP);
        }
      }

      if (
        !handled &&
        event.altKey &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        if (event.key === 'ArrowLeft') {
          applyField('offsetRight', cfg.offsetRight - OFFSET_STEP);
        } else if (event.key === 'ArrowRight') {
          applyField('offsetRight', cfg.offsetRight + OFFSET_STEP);
        } else if (event.key === 'ArrowUp') {
          applyField('offsetForward', cfg.offsetForward + OFFSET_STEP);
        } else if (event.key === 'ArrowDown') {
          applyField('offsetForward', cfg.offsetForward - OFFSET_STEP);
        }
      }

      const lowerKey = event.key.toLowerCase();
      if (!handled && lowerKey === 'r') {
        applyField('rollDeg', cfg.rollDeg + ROTATION_STEP);
      } else if (!handled && lowerKey === 'f') {
        applyField('rollDeg', cfg.rollDeg - ROTATION_STEP);
      } else if (!handled && lowerKey === 'x') {
        const next = Math.max(cfg.scaleMultiplier + SCALE_STEP, MIN_SCALE);
        applyField('scaleMultiplier', next);
      } else if (!handled && lowerKey === 'z') {
        const next = Math.max(cfg.scaleMultiplier - SCALE_STEP, MIN_SCALE);
        applyField('scaleMultiplier', next);
      }

      if (handled) {
        event.preventDefault();
      }
    };

    window.addEventListener('keydown', handleKeyboardShortcuts);
    return () => {
      window.removeEventListener('keydown', handleKeyboardShortcuts);
    };
  }, [selectedId, updateConfigField]);

  const selectedCfg = selectedId
    ? models.find((m) => m.id === selectedId)
    : undefined;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh' }}>
      <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />

      <div
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          background: 'rgba(255,255,255,0.95)',
          padding: '8px 10px',
          borderRadius: 6,
          fontSize: 12,
          maxWidth: 300,
          boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
        }}
      >
        <div style={{ marginBottom: 10 }}>
          <div style={{ marginBottom: 6, fontWeight: 600 }}>Layer Manager</div>
          <div style={{ marginBottom: 4, fontSize: 11, fontWeight: 600 }}>Basemap</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {(Object.entries(BASEMAP_LABELS) as [BasemapKey, string][]).map(
              ([key, label]) => (
                <label
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                  }}
                >
                  <input
                    type="radio"
                    name="basemap"
                    value={key}
                    checked={activeBasemap === key}
                    onChange={() => setActiveBasemap(key)}
                  />
                  {label}
                </label>
              )
            )}
          </div>
          <div
            style={{
              marginTop: 8,
              marginBottom: 4,
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            Overlay
          </div>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
            }}
          >
            <input
              type="checkbox"
              checked={puskesmasVisible}
              onChange={(e) => setPuskesmasVisible(e.target.checked)}
            />
            Puskesmas (3D)
          </label>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
            }}
          >
            <input
              type="checkbox"
              checked={toponimiVisible}
              onChange={(e) => {
                if (!e.target.checked) {
                  setToponimiError(null);
                }
                setToponimiVisible(e.target.checked);
              }}
            />
            Toponimi 2024 (cache)
            {toponimiLoading && (
              <span style={{ fontSize: 11, color: '#666' }}>(memuat...)</span>
            )}
          </label>
          {toponimiError && (
            <div style={{ marginTop: 2, fontSize: 10, color: '#a00' }}>
              {toponimiError}
            </div>
          )}
        </div>

        <div style={{ marginBottom: 6, fontWeight: 600 }}>
          Puskesmas 3D Transform
        </div>

        <div style={{ marginBottom: 6 }}>
          <label>
            Pilih Puskesmas:{' '}
            <select
              value={selectedId ?? ''}
              onChange={(e) => {
                const val = e.target.value || null;
                setSelectedId(val);
                if (val) {
                  const cfg = models.find((m) => m.id === val);
                  if (cfg && mapRef.current) {
                    mapRef.current.flyTo({ center: [cfg.lng, cfg.lat], zoom: 18 });
                  }
                }
              }}
              style={{ width: '100%' }}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {selectedCfg && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
              <label>
                Lng
                <input
                  type="number"
                  step="0.000001"
                  value={selectedCfg.lng}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'lng',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Lat
                <input
                  type="number"
                  step="0.000001"
                  value={selectedCfg.lat}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'lat',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>

              <label>
                Yaw (°)
                <input
                  type="number"
                  value={selectedCfg.yawDeg}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'yawDeg',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Pitch (°)
                <input
                  type="number"
                  value={selectedCfg.pitchDeg}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'pitchDeg',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Roll (°)
                <input
                  type="number"
                  value={selectedCfg.rollDeg}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'rollDeg',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Scale
                <input
                  type="number"
                  step="0.1"
                  value={selectedCfg.scaleMultiplier}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'scaleMultiplier',
                      parseFloat(e.target.value) || 1
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Offset Fwd (m)
                <input
                  type="number"
                  step="0.1"
                  value={selectedCfg.offsetForward}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'offsetForward',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
              <label>
                Offset Right (m)
                <input
                  type="number"
                  step="0.1"
                  value={selectedCfg.offsetRight}
                  onChange={(e) =>
                    updateConfigField(
                      selectedCfg.id,
                      'offsetRight',
                      parseFloat(e.target.value) || 0
                    )
                  }
                  style={{ width: '100%' }}
                />
              </label>
            </div>
          </>
        )}

        <div style={{ marginTop: 6, fontSize: 11, color: '#222' }}>
          <strong>Keyboard:</strong>{' '}
          Shift+Arrow untuk yaw/pitch · Alt+Arrow untuk offset · R/F untuk roll · Z/X untuk scale
        </div>

        <button
          onClick={handleSaveJson}
          disabled={!hasGeojson || !geojsonRef.current}
          style={{
            marginTop: 8,
            width: '100%',
            padding: '4px 0',
            fontSize: 12,
            cursor: hasGeojson ? 'pointer' : 'not-allowed',
          }}
        >
          Download JSON (koordinat + transform)
        </button>
        {!hasGeojson && (
          <div style={{ marginTop: 4, fontSize: 10, color: '#a00' }}>
            PUSKESMAS_PT.geojson tidak ditemukan, export dinonaktifkan.
          </div>
        )}
      </div>
    </div>
  );
};

export default App;
