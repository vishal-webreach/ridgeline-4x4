# Browser 3D Game – Tech Stack & Starter Blueprint

How Ridgeline 4x4 is built, as a reusable recipe for starting a new browser game.
Copy the setup files from the templates below, keep the folder layout and the patterns, and change the
game-specific parts (vehicle, world, levels).

---

## 1. Stack at a glance

| Layer | Tech | Version used | Role |
|---|---|---|---|
| Language | **TypeScript** | 7.0 | All code, strict mode |
| Build / dev server | **Vite** | 8.4 | Hot reload, LAN dev server, static build |
| React plugin | **@vitejs/plugin-react** | 6.3 | JSX + Fast Refresh |
| UI | **React** + **react-dom** | 19.3 | Menus, HUD, screens; also composes the 3D scene |
| State | **Zustand** | 5.1 | Global game state (phase, settings, selections) |
| 3D engine | **Three.js** | 0.187 | WebGL renderer, geometry, materials, shaders |
| React ↔ 3D | **@react-three/fiber** (R3F) | 9.8 | 3D scene written as React components, `useFrame` loop |
| 3D helpers | **@react-three/drei** | 10.7 | Ready-made helpers |
| Post-processing | **postprocessing** + **@react-three/postprocessing** | 6.39 / 3.2 | Bloom, vignette, SMAA, N8AO, custom grade effect |
| Physics | **Rapier 3D** (`@dimforge/rapier3d-compat`) | 0.19 | Rust → WebAssembly physics, WASM inlined in JS |
| Physics ↔ React | **@react-three/rapier** | 2.2 | `<Physics>`, rigid bodies, colliders |
| Audio | **Web Audio API** (built in) | – | Recorded loops + procedural synth, no library |
| Saves | **localStorage** (built in) | – | Best times, unlocks, settings, customization |
| Mobile | Fullscreen API, Screen Orientation API, Web App Manifest | – | Fullscreen, landscape, "Add to Home Screen" |
| Hosting | **GitHub Pages** (`gh-pages` branch) | – | Static hosting, deployed by a Node script |

**Not used:** game engines (Unity/Godot/Babylon), backend/database, 3D model files (GLTF), texture images,
CSS frameworks, test frameworks, CI workflows.

---

## 2. Start a new game (setup steps)

```bash
mkdir my-game && cd my-game
git init
npm init -y
npm install react react-dom three zustand @react-three/fiber @react-three/drei \
  @react-three/rapier @dimforge/rapier3d-compat @react-three/postprocessing postprocessing
npm install -D typescript vite @vitejs/plugin-react @types/react @types/react-dom @types/three
```

Then create the files below (package.json scripts, vite.config.ts, tsconfig.json, index.html,
public/manifest.webmanifest, scripts/deploy.mjs, src/main.tsx).

```bash
npm run dev        # http://localhost:5173 (+ Network URL for phones on the same Wi-Fi)
npm run build      # type-check + static build into dist/
npm run preview    # serve the built game (port 4173)
npm run deploy     # build + push dist/ to gh-pages
```

---

## 3. Config templates

### package.json (scripts part)
```json
{
  "name": "my-game",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "deploy": "node scripts/deploy.mjs"
  }
}
```

### vite.config.ts
```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',                                   // relative paths: works on any host / sub-folder
  plugins: [react()],
  server: { host: true, port: 5173, open: true }, // host: true = reachable from phones on the LAN
  preview: { host: true, port: 4173 },
  build: { target: 'es2020', chunkSizeWarningLimit: 4000 }, // Rapier WASM makes one big chunk
})
```

### tsconfig.json
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "noEmit": true,
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

### index.html (mobile-ready)
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#12171a" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <title>My Game</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

### public/manifest.webmanifest
```json
{
  "name": "My Game",
  "short_name": "MyGame",
  "start_url": "./",
  "display": "fullscreen",
  "orientation": "any",
  "background_color": "#0d1113",
  "theme_color": "#12171a",
  "icons": [{ "src": "./icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }]
}
```

### .gitignore / .gitattributes
```
node_modules
dist
*.log
```
```
* text=auto eol=lf
```

### scripts/deploy.mjs (GitHub Pages without Actions)
```js
import { execSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' })
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim()
const remote = out('git remote get-url origin')
const commit = out('git rev-parse --short HEAD')

run('npm run build')
const dir = mkdtempSync(join(tmpdir(), 'deploy-'))
try {
  cpSync('dist', dir, { recursive: true })
  writeFileSync(join(dir, '.nojekyll'), '')
  run('git init -q -b gh-pages', dir)
  run('git add -A', dir)
  run(`git commit -q -m "Deploy ${commit}"`, dir)
  run(`git push -q -f ${remote} gh-pages`, dir)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
```
In the GitHub repo settings: Pages → Source: `gh-pages` branch, root.

---

## 4. Folder layout

```
index.html
public/                  icon.svg, manifest.webmanifest (copied as-is)
sounds/                  recorded .wav / .mp3 (imported from code → hashed into dist/)
scripts/deploy.mjs
src/
  main.tsx               entry: global CSS, shader patches, dev debug handle, createRoot
  App.tsx                switches screens by game phase
  game/                  store (Zustand), runtime (mutable state), input, quality tiers,
                         stages/levels, GameCanvas, StageManager, AdaptiveResolution, FrameLimiter
  physics/               PhysicsWorld (<Physics>), constants, surfaces, static collider helpers
  vehicle/ (or player/)  controller, physics model, geometry, model component, config/specs
  environment/           world config, terrain generator, noise, vegetation, rocks, sky, lighting, weather
  camera/                CameraRig (modes, collision, zoom)
  render/                post-FX, shared shader chunks (atmosphere/fog/grade)
  audio/                 Web Audio engine, synth, settings
  hud/                   in-game overlay: speedometer, touch controls, minimap, panels
  ui/                    menus: main, select, loading, pause, results, garage
  styles.css, theme.css
```

---

## 5. Core architecture patterns (the important part)

### 5.1 Two kinds of state
- **Zustand store** (`src/game/store.ts`) for things that change rarely and drive the UI:
  phase (`menu → select → loading → playing → paused → results`), settings, selected level/vehicle, camera mode.
- **Plain mutable objects** (`src/game/runtime.ts`) for things that change every frame:
  speed, rpm, gear, input, telemetry. Written by physics, read by HUD/audio/lighting.
  **They never trigger React re-renders.**

```ts
// runtime.ts
export const telemetry = { speedKmh: 0, rpm: 800, gear: 1 }

// store.ts
import { create } from 'zustand'
type Phase = 'menu' | 'loading' | 'playing' | 'paused' | 'results'
export const useGameStore = create<{ phase: Phase; setPhase: (p: Phase) => void }>((set) => ({
  phase: 'menu',
  setPhase: (phase) => set({ phase }),
}))
```

### 5.2 HUD writes straight to the DOM
HUD elements are rendered once by React, then updated from a `requestAnimationFrame` / `useFrame`
loop with `ref.current.textContent = ...`. No React state per frame → no jank.

### 5.3 Fixed-step physics with interpolation
```tsx
import { Physics } from '@react-three/rapier'
<Physics timeStep={1 / 60} gravity={[0, -9.81, 0]} paused={phase !== 'playing'} interpolate colliders={false}>
  {children}
</Physics>
```
Deterministic 60 Hz physics regardless of monitor refresh; rendering interpolates between steps.

### 5.4 Custom raycast vehicle (instead of a library vehicle)
- Chassis = one Rapier rigid body. Wheels are **not** bodies: each wheel casts rays down
  (5 per wheel across the tyre footprint) and applies spring/damper/tyre forces to the chassis.
- Modules: `Suspension.ts` (springs, dampers, bump stops, anti-roll), `WheelPhysics.ts`
  (slip-angle tyre curve, friction ellipse, static friction on slopes, surface grip),
  `Drivetrain.ts` (torque curve, gearbox, transfer case, differentials, traction control).
- Input is polled every physics step from `driveInput` (keyboard + touch write into it).

### 5.5 Procedural content (no asset files)
- Terrain: height grid from simplex noise / fbm / ridged noise; roads carved along Catmull-Rom splines.
  **The render mesh and the Rapier trimesh collider are built from the same arrays** → visuals = physics.
- Vehicles: parametric geometry merged into ~12 draw calls.
- Trees/rocks/grass: generated geometry, instanced or merged per chunk.
- Textures: generated at runtime (`CanvasTexture` / `DataTexture`).
- Seeded random (`mulberry32` PRNG in `noise.ts`) → same world every load.

### 5.6 Shaders
- `onBeforeCompile` patches on standard Three.js materials (fog/atmosphere/grade shared via a GLSL chunk,
  installed in `main.tsx` before any material compiles).
- `ShaderMaterial` for sky dome, grass wind, weather, light beams.
- One colour-grade function used both as a post-FX pass (high tier) and in-material (low tiers),
  so every tier looks the same.

### 5.7 Quality tiers + adaptive resolution
- `quality.ts`: profiles `low / medium / high / ultra` with shadows, materials (Lambert vs PBR),
  vegetation counts, draw distance, fog, post-FX, particles, pixel-ratio range.
- `auto` picks a tier from device: touch device → low, integrated GPU → medium, discrete → high.
- `AdaptiveResolution`: lowers pixel ratio only when FPS stays low; `FrameLimiter`: optional FPS cap.
- Loading screen benchmarks the scene and uploads all geometry before play starts (no hitches).

### 5.8 Audio (Web Audio API)
- Recorded clips imported as URLs (`import url from '../../sounds/x.wav'`), decoded to `AudioBuffer`,
  looped and pitched with `playbackRate` by RPM.
- Procedural synth renders fallback/extra sounds into buffers (engine, tyres, wind).
- AudioContext is created/resumed on the first user tap (browser autoplay rule).
- Per-sound on/off settings saved in localStorage.

### 5.9 Input & mobile
- Keyboard map in `input.ts` (`KeyW`, `ArrowUp`, … → `driveInput` flags).
- Multi-touch controls (pointer events, one pointer id per control) for steering, pedals, gear lever.
- `screen.ts`: `requestFullscreen()` + `screen.orientation.lock('landscape')` where allowed.
- Camera: mouse drag / pinch to orbit and zoom; multiple camera modes.

### 5.10 Saves
Small typed helpers around `localStorage.getItem/setItem` with `JSON.parse` in try/catch and defaults.

### 5.11 Dev debug handle
```ts
if (import.meta.env.DEV) Object.assign(window, { __game: { telemetry, store: useGameStore } })
```
Inspect live values from the browser console; stripped from production builds.

---

## 6. Minimal starter code

### src/main.tsx
```tsx
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
createRoot(document.getElementById('root')!).render(<App />)
```

### src/App.tsx
```tsx
import { useGameStore } from './game/store'
import { GameCanvas } from './game/GameCanvas'

export default function App() {
  const phase = useGameStore((s) => s.phase)
  const setPhase = useGameStore((s) => s.setPhase)
  return (
    <>
      {phase !== 'menu' && <GameCanvas />}
      {phase === 'menu' && <button onClick={() => setPhase('playing')}>Play</button>}
    </>
  )
}
```

### src/game/GameCanvas.tsx
```tsx
import { Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { Physics, RigidBody, CuboidCollider } from '@react-three/rapier'
import { useGameStore } from './store'

export function GameCanvas() {
  const phase = useGameStore((s) => s.phase)
  return (
    <Canvas shadows dpr={[1, 1.5]} camera={{ fov: 60, position: [0, 5, 10] }} gl={{ powerPreference: 'high-performance' }}>
      <ambientLight intensity={0.4} />
      <directionalLight position={[50, 80, 30]} intensity={2} castShadow />
      <Suspense fallback={null}>
        <Physics timeStep={1 / 60} paused={phase !== 'playing'} interpolate>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[100, 0.5, 100]} />
            <mesh receiveShadow><boxGeometry args={[200, 1, 200]} /><meshStandardMaterial color="#556b2f" /></mesh>
          </RigidBody>
          <RigidBody position={[0, 5, 0]}>
            <mesh castShadow><boxGeometry /><meshStandardMaterial color="orange" /></mesh>
          </RigidBody>
        </Physics>
      </Suspense>
    </Canvas>
  )
}
```

### src/styles.css (full-screen canvas)
```css
html, body, #root { margin: 0; height: 100%; overflow: hidden; background: #0d1113; touch-action: none; user-select: none; }
canvas { display: block; }
```

---

## 7. Performance checklist

- [ ] No React state updates per frame (use mutable runtime objects + direct DOM writes)
- [ ] Fixed physics timestep with interpolation
- [ ] Merge static meshes; instance repeated ones (`InstancedMesh`); chunk them for culling
- [ ] Terrain in tiles with frustum culling
- [ ] Distance fade instead of hard LOD popping
- [ ] Quality tiers + auto detection; blob shadow instead of shadow maps on low
- [ ] Lambert materials on low, PBR on high
- [ ] Adaptive pixel ratio; cap DPR on phones
- [ ] Upload/compile everything behind the loading screen
- [ ] `useMemo` stable `gl`/`camera` props on `<Canvas>` (R3F re-applies on identity change)
- [ ] Reuse `Vector3`/`Quaternion` temp objects in hot loops (no allocations per frame)
- [ ] `stencil: false`, `powerPreference: 'high-performance'`

---

## 8. New-game checklist

1. Set up project (section 2–3), push to GitHub, enable Pages on `gh-pages`.
2. Phases + store + runtime objects.
3. Canvas + physics world + ground + player body.
4. Input (keyboard + touch) → runtime input object → read in physics step.
5. Camera rig.
6. World generation (noise terrain → mesh + collider from the same data).
7. HUD (direct DOM writes) and menus.
8. Levels/stages, checkpoints, timer, results, saves in localStorage.
9. Audio (unlock on first tap).
10. Quality tiers, adaptive resolution, loading screen warm-up.
11. Mobile: manifest, fullscreen, orientation, touch layout.
12. `npm run deploy`.

---

## 9. Useful docs

- Three.js – https://threejs.org/docs/
- React Three Fiber – https://r3f.docs.pmnd.rs/
- Drei – https://drei.docs.pmnd.rs/
- React Three Rapier – https://github.com/pmndrs/react-three-rapier
- Rapier – https://rapier.rs/docs/
- postprocessing – https://pmndrs.github.io/postprocessing/
- Zustand – https://zustand.docs.pmnd.rs/
- Vite – https://vite.dev/guide/
- Web Audio API – https://developer.mozilla.org/docs/Web/API/Web_Audio_API
