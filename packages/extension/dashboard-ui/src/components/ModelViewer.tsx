import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { tt } from '../i18n';
import { Select } from './Select';

// ─── 3D model viewer (Library) ───────────────────────────────────────────────
//
// Turn and zoom a model Ava built in Blender. Reads the .glb that every build
// exports alongside the engine format, so the viewer never depends on FBX.
// Ava's preview render is the poster: shown while the model loads, and kept if
// WebGL is unavailable or the file will not load — the card is never blank.
//
// Lighting is a neutral studio environment (RoomEnvironment) so materials read
// the way they were made rather than flat-shaded. glTF is Y-up; Blender's
// exporter converts from Z-up, so the model stands the right way.

/** What the buttons can ask of the clip that is playing. */
interface Player { pick: (name: string) => void; play: () => void; pause: () => void; loop: (on: boolean) => void; seek: (part: number) => void }

/** `fill` = take the parent's height (the 3D room's stage) instead of a fixed 50vh. */
/** `clip` = the animation to start on (an animation's own card), `loop` = whether it starts looping. */
export function ModelViewer({ src, poster, alt, fill = false, clip: startClip, loop: startLoop = false }: { src: string; poster?: string; alt: string; fill?: boolean; clip?: string; loop?: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  // The clips in the file. What they picked is kept in `want`, so a new version
  // of the model (every step Ava makes) carries on with the same one.
  const [clips, setClips] = useState<string[]>([]);
  const [clip, setClip] = useState('');
  const [playing, setPlaying] = useState(false);
  const [looping, setLooping] = useState(startLoop);
  // Nothing moves until they press play, and then it plays once: a short clip going round and round is hard to look at.
  const want = useRef({ clip: startClip ?? '', playing: false, looping: startLoop });
  const player = useRef<Player | null>(null);
  const barRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    setState('loading');
    setClips([]);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setState('failed');   // no WebGL here — the poster stays
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envMap;

    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();

    let disposed = false;
    let frame = 0;
    let tick: (seconds: number) => void = () => {};
    let last = 0;
    const loop = (now = performance.now()) => {
      if (disposed) return;
      // A tab left in the background comes back where it was, not minutes on.
      tick(last ? Math.min((now - last) / 1000, 0.1) : 0);
      last = now;
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };

    new GLTFLoader().load(
      src,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        // Centre it and frame it from a three-quarter view, whatever its size —
        // a 2 cm bolt and a 40 m bridge both fill the card.
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        model.position.sub(centre);
        scene.add(model);
        const radius = Math.max(size.length() / 2, 1e-3);
        const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.4;
        camera.position.set(dist * 0.6, dist * 0.45, dist * 0.65);
        camera.near = dist / 100;
        camera.far = dist * 100;
        camera.updateProjectionMatrix();
        controls.target.set(0, 0, 0);
        controls.minDistance = radius * 0.3;
        controls.maxDistance = dist * 6;
        controls.update();
        if (gltf.animations.length) {
          const mixer = new THREE.AnimationMixer(model);
          // A moving part leaves the space it was measured in, and would vanish at the edge of the view.
          model.traverse((o) => { o.frustumCulled = false; });
          let action: THREE.AnimationAction | null = null;
          const setLoop = () => {
            if (!action) return;
            action.setLoop(want.current.looping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
            action.clampWhenFinished = true;
          };
          const pick = (name: string) => {
            mixer.stopAllAction();
            const found = gltf.animations.find((a) => a.name === name) ?? gltf.animations[0];
            action = mixer.clipAction(found);
            setLoop();
            action.reset().play();
            action.paused = !want.current.playing;
            mixer.update(0);
            setClip(found.name);
          };
          mixer.addEventListener('finished', () => { want.current.playing = false; setPlaying(false); });
          player.current = {
            pick: (name) => { want.current.clip = name; pick(name); },
            play: () => {
              if (!action) return;
              want.current.playing = true; setPlaying(true);
              // Played once to its end: again means from the start.
              if (!want.current.looping && action.time >= action.getClip().duration - 1e-3) action.reset();
              setLoop();
              action.enabled = true; action.paused = false; action.play();
            },
            pause: () => { want.current.playing = false; setPlaying(false); if (action) action.paused = true; },
            loop: (on) => { want.current.looping = on; setLooping(on); setLoop(); },
            seek: (part) => {
              if (!action) return;
              want.current.playing = false; setPlaying(false);
              action.enabled = true; action.play(); action.paused = true;
              action.time = part * action.getClip().duration;
              mixer.update(0);
            },
          };
          tick = (seconds) => {
            mixer.update(seconds);
            if (!action) return;
            const all = action.getClip().duration;
            if (barRef.current && all > 0) barRef.current.value = String(action.time / all);
            if (timeRef.current) timeRef.current.textContent = `${action.time.toFixed(2)} / ${all.toFixed(2)} s`;
          };
          pick(want.current.clip);
          // Not playing: stand as it was built, not on the clip's first frame (the first frame of Close is open).
          if (!want.current.playing) mixer.stopAllAction();
          setPlaying(want.current.playing);
          setClips(gltf.animations.map((a) => a.name));
        }
        setState('ready');
        loop();
      },
      undefined,
      () => { if (!disposed) setState('failed'); },
    );

    return () => {
      disposed = true;
      player.current = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) {
          for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
          m.dispose();
        }
      });
      envMap.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [src]);

  return (
    <div className={`relative w-full bg-black/20 ${fill ? 'flex-1 min-h-[260px]' : ''}`} style={fill ? undefined : { height: '50vh', minHeight: 260 }}>
      <div ref={mountRef} className={`absolute inset-0 ${state === 'ready' ? '' : 'invisible'}`} />
      {state !== 'ready' && poster && (
        <img src={poster} alt={alt} className="absolute inset-0 h-full w-full object-contain p-4" />
      )}
      {state === 'ready' && clips.length > 0 && (
        <div className="absolute bottom-7 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-2 rounded-lg bg-black/60 px-2 py-1.5 text-[11px] text-white">
          <button
            type="button"
            onClick={() => (playing ? player.current?.pause() : player.current?.play())}
            title={playing ? tt('library.model.pause', 'Pause') : tt('library.model.play', 'Play')}
            aria-label={playing ? tt('library.model.pause', 'Pause') : tt('library.model.play', 'Play')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-white/15"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}
            </svg>
          </button>
          {clips.length > 1 ? (
            <Select
              size="sm"
              value={clip}
              onChange={(name) => player.current?.pick(name)}
              options={[...new Set(clips)].map((c) => ({ value: c, label: c }))}
              title={tt('library.model.clip', 'Animation')}
              className="min-w-0 max-w-[140px] shrink-0"
            />
          ) : (
            <span className="max-w-[140px] truncate" title={clip}>{clip}</span>
          )}
          <input
            ref={barRef} type="range" min={0} max={1} step={0.001} defaultValue={0}
            onInput={(e) => player.current?.seek(Number(e.currentTarget.value))}
            aria-label={tt('library.model.clip_position', 'Position in the animation')}
            className="w-24 min-w-0 flex-1 accent-[var(--accent)]"
          />
          <span ref={timeRef} className="shrink-0 tabular-nums opacity-80" />
          <button
            type="button"
            onClick={() => player.current?.loop(!looping)}
            aria-pressed={looping}
            title={tt('library.model.loop', 'Loop')}
            aria-label={tt('library.model.loop', 'Loop')}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-white/15 ${looping ? 'bg-white/20' : 'opacity-50'}`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />
            </svg>
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-0 right-0 text-center text-[10px] text-[var(--text-muted)]">
        {state === 'ready'
          ? tt('library.model.viewer_hint', 'Drag to turn · scroll to zoom · right-drag to move')
          : state === 'loading'
          ? tt('library.model.viewer_loading', 'Loading the 3D view…')
          : tt('library.model.viewer_failed', 'The 3D view could not load here — this is the preview render.')}
      </div>
    </div>
  );
}
