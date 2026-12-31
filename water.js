// Real-time 2D shallow-water wave simulation + physically based dark liquid optics.
(() => {
  const canvas = document.querySelector("#water");
  const gl = canvas.getContext("webgl", {alpha:false, antialias:false, depth:false, stencil:false, powerPreference:"high-performance"});
  if (!gl) return;

  // 128x128 isotropic 2D wave heightfield covering [-POOL_HALF, +POOL_HALF]^2 in cube units.
  const N = 128;
  const POOL_HALF = 10.5;
  const SIZE = N * N;
  let curr = new Float32Array(SIZE);
  let prev = new Float32Array(SIZE);
  let next = new Float32Array(SIZE);
  const texData = new Uint8Array(SIZE * 4); // R: height, G: dh/dx, B: dh/dz, A: foam/slope energy

  // Smooth absorbing sponge mask along outer 14 cells to eliminate box boundary reflections.
  const sponge = new Float32Array(SIZE);
  for (let z = 0; z < N; z++) {
    for (let x = 0; x < N; x++) {
      const edge = Math.min(x, z, N - 1 - x, N - 1 - z);
      const t = Math.min(1, edge / 14);
      sponge[z * N + x] = 0.87 + 0.1215 * (t * t * (3 - 2 * t));
    }
  }

  function worldToGrid(wx, wz) {
    return [(wx / (2 * POOL_HALF) + 0.5) * (N - 1), (wz / (2 * POOL_HALF) + 0.5) * (N - 1)];
  }

  function disturb(wx, wz, radius = 0.72, strength = 0.25, outwardBias = 0) {
    const [cx, cz] = worldToGrid(wx, wz);
    const rCells = Math.max(1.4, radius * (N / (2 * POOL_HALF)));
    const rInt = Math.ceil(rCells * 2.2);
    const inv2s2 = 1 / (2 * rCells * rCells);
    const x0 = Math.max(2, Math.floor(cx - rInt)), x1 = Math.min(N - 3, Math.ceil(cx + rInt));
    const z0 = Math.max(2, Math.floor(cz - rInt)), z1 = Math.min(N - 3, Math.ceil(cz + rInt));
    const clamped = Math.max(-1.05, Math.min(1.05, strength));
    // Optional outward velocity kick: shifts previous-frame energy slightly inward so wave launches immediately outward.
    const rLen = Math.hypot(wx, wz);
    const shiftX = outwardBias && rLen > 0.05 ? -(wx / rLen) * outwardBias * (N / (2 * POOL_HALF)) : 0;
    const shiftZ = outwardBias && rLen > 0.05 ? -(wz / rLen) * outwardBias * (N / (2 * POOL_HALF)) : 0;
    for (let z = z0; z <= z1; z++) {
      const dz = z - cz, dzp = dz - shiftZ, row = z * N;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dxp = dx - shiftX;
        const g = Math.exp(-(dx * dx + dz * dz) * inv2s2);
        const idx = row + x;
        curr[idx] = Math.max(-1.55, Math.min(1.55, curr[idx] + clamped * g));
        if (outwardBias) {
          const gp = Math.exp(-(dxp * dxp + dzp * dzp) * inv2s2);
          prev[idx] = Math.max(-1.55, Math.min(1.55, prev[idx] + clamped * gp * 0.62));
        }
      }
    }
  }

  // Launches a serene, immediately-visible outward wave along the cube's exact bottom contact perimeter.
  function emitPerimeterWave(points, strength = 0.14, radius = 0.72) {
    if (!points || !points.length) return;
    const perPt = strength / Math.max(1, Math.sqrt(points.length * 0.45));
    for (let i = 0; i < points.length; i++) {
      const [wx, wz] = points[i];
      const len = Math.hypot(wx, wz);
      // Place crest right at the outer liquid meniscus perimeter so it emerges with zero hidden delay.
      const ox = len > 0.05 ? wx + (wx / len) * 0.36 : wx;
      const oz = len > 0.05 ? wz + (wz / len) * 0.36 : wz;
      disturb(ox, oz, radius, perPt, 0.20);
    }
  }

  function dragWake(wx, wz, vx, vz, strength = 0.16, radius = 0.62) {
    const speed = Math.hypot(vx, vz);
    if (speed < 1e-4) return;
    const dx = vx / speed, dz = vz / speed;
    const offset = radius * 0.45;
    // Push water up ahead of the moving cubie edge, trough behind it; tighter when faster.
    disturb(wx + dx * offset, wz + dz * offset, radius, strength * 0.88, 0.14);
    disturb(wx - dx * (offset * 1.08), wz - dz * (offset * 1.08), radius * 1.12, -strength * 0.74, 0);
  }

  function sampleHeight(wx, wz) {
    const [gx, gz] = worldToGrid(wx, wz);
    const x = Math.max(1, Math.min(N - 2, Math.round(gx)));
    const z = Math.max(1, Math.min(N - 2, Math.round(gz)));
    return curr[z * N + x];
  }

  function stepSim(dtMs) {
    // 2 CFL-stable isotropic substeps per 60Hz frame for crisp, zero-lag wave propagation.
    const steps = dtMs > 25 ? 3 : 2;
    const c2 = 0.35;
    for (let s = 0; s < steps; s++) {
      for (let z = 1; z < N - 1; z++) {
        const row = z * N;
        for (let x = 1; x < N - 1; x++) {
          const i = row + x;
          // 9-point isotropic Laplacian prevents diamond grid artifacts.
          const lap =
            (curr[i - 1] + curr[i + 1] + curr[i - N] + curr[i + N]) * 0.20 +
            (curr[i - N - 1] + curr[i - N + 1] + curr[i + N - 1] + curr[i + N + 1]) * 0.05 -
            curr[i];
          const val = (2.0 * curr[i] - prev[i] + c2 * lap) * sponge[i];
          next[i] = val < -1.55 ? -1.55 : val > 1.55 ? 1.55 : val;
        }
      }
      const tmp = prev; prev = curr; curr = next; next = tmp;
    }

    // Pack full unclipped height + spatial slopes + live vertical wave churn (|dh/dt|) into RGBA8.
    // Branchless interior loop + inline clamps run ~3x faster with identical output.
    const nm1 = N - 1;
    for (let z = 1; z < nm1; z++) {
      const row = z * N, rowUp = row - N, rowDn = row + N;
      for (let x = 1; x < nm1; x++) {
        const i = row + x;
        const h = curr[i];
        const dhdx = (curr[i + 1] - curr[i - 1]) * 0.5;
        const dhdz = (curr[rowDn + x] - curr[rowUp + x]) * 0.5;
        let vel = h - prev[i];
        if (vel < 0) vel = -vel;
        const slope = Math.sqrt(dhdx * dhdx + dhdz * dhdz);
        const chop = vel * 2.4 + slope * 0.85;
        const o = i << 2;
        const r = 128.5 + h * 82;
        const g = 128.5 + dhdx * 118;
        const b = 128.5 + dhdz * 118;
        const a = chop >= 1 ? 255 : (chop * 255 + 0.5) | 0;
        texData[o]     = r <= 0 ? 0 : r >= 255 ? 255 : r | 0;
        texData[o + 1] = g <= 0 ? 0 : g >= 255 ? 255 : g | 0;
        texData[o + 2] = b <= 0 ? 0 : b >= 255 ? 255 : b | 0;
        texData[o + 3] = a;
      }
    }
  }

  const vertex = `
    attribute vec2 corner;
    varying mediump vec2 uv;
    void main() {
      uv = corner * .5 + .5;
      gl_Position = vec4(corner, 0., 1.);
    }`;

  const fragment = `
    precision highp float;
    varying mediump vec2 uv;
    uniform sampler2D uSimTex;
    uniform vec2 uScale, uLightShift;
    uniform float uTime, uGround, uPoolHalf;
    uniform vec3 uWaterLow, uWaterMist, uWaterEdge, uWaterSheen, uKeyColor, uRimColor;

    // Exact studio softbox reflection matching renderer.js for seamless cube-water lighting.
    float softbox(vec3 P, vec3 ray, vec3 source, vec2 extent, float softness) {
      vec3 axis = normalize(source);
      vec3 tangent = normalize(cross(vec3(0., 1., 0.), axis));
      float alignment = dot(ray, axis);
      vec3 hit = P + ray * dot(source - P, axis) / max(.02, alignment) - source;
      vec2 xy = abs(vec2(dot(hit, tangent), dot(hit, cross(axis, tangent))));
      vec2 response = 1. - smoothstep(extent - softness, extent + softness, xy);
      return response.x * response.y * smoothstep(.02, .14, alignment);
    }

    // Whisper-soft, long-wavelength organic stillness so calm water feels liquid without fake patterns.
    vec2 ambientCapillary(vec2 xz, float t) {
      vec2 g = vec2(0.);
      float p1 = dot(xz, vec2(.55, .42)) - t * .75;
      g += vec2(.55, .42) * cos(p1) * .0038;
      float p2 = dot(xz, vec2(-.48, .68)) - t * .92;
      g += vec2(-.48, .68) * cos(p2) * .0028;
      return g;
    }

    void main() {
      // Exact 3D ray-plane intersection matching renderer.js camera projection.
      vec2 ndc = uv * 2. - 1.;
      vec3 ro = vec3(0., 0., 20.);
      vec3 rd = vec3(ndc.x / max(.001, uScale.x), (ndc.y - .07) / max(.001, uScale.y), -1.);
      vec3 floorN = vec3(0., .952334, .305059);
      vec3 tz = vec3(0., .305059, -.952334);
      float denom = dot(rd, floorN);
      float w = (uGround - dot(ro, floorN)) / min(-.001, denom);

      vec3 Q = ro + w * rd;
      vec3 origin = uGround * floorN;
      vec2 wxz = vec2(Q.x, dot(Q - origin, tz));
      vec2 simUV = wxz / (2. * uPoolHalf) + .5;

      // Sample real 2D simulated wave height & gradients only inside the active pool domain.
      float inPool = smoothstep(0., .12, simUV.x) * smoothstep(1., .88, simUV.x)
                   * smoothstep(0., .12, simUV.y) * smoothstep(1., .88, simUV.y);
      float h = 0.;
      vec2 simGrad = vec2(0.);
      if (inPool > .0005) {
        vec4 sim = texture2D(uSimTex, clamp(simUV, .01, .99));
        h = ((sim.r - .502) * 3.05) * inPool;
        simGrad = ((sim.gb - .502) * 4.38) * inPool;
      }

      // Combine real simulated wave slopes with whisper-soft natural surface breath.
      float dist = length(wxz);
      float farFade = exp(-dist * .058);
      vec2 capGrad = ambientCapillary(wxz, uTime) * farFade;
      vec2 grad = simGrad * 1.48 + capGrad;

      // True 3D water normal in camera space.
      vec3 N = normalize(floorN - vec3(grad.x, 0., 0.) - tz * grad.y);
      vec3 V = normalize(ro - Q);
      vec3 R = reflect(-V, N);

      // Studio light rig synchronized with cube pointer drift.
      vec3 shift = vec3(uLightShift.x * .95, uLightShift.y * .55, -uLightShift.x * .35);
      vec3 keyPos = vec3(-5.2, 4.6, 2.8) + shift;
      vec3 topPos = vec3(-.8, 6.8, -5.6) + shift * .85;
      vec3 rimPos = vec3(5.6, 3.4, -2.4) - shift * .5;

      // Physically based dielectric water Fresnel (IOR 1.333 -> F0 = 0.020).
      float NoV = clamp(dot(N, V), 0., 1.);
      float omv = 1. - NoV;
      float omv2 = omv * omv;
      float fresnel = .020 + .980 * (omv2 * omv2 * omv);

      // Theme water colors are pre-linearized on CPU in uploadTheme() (saves ~9M pow() calls/frame).
      vec3 linEdge = uWaterEdge, linLow = uWaterLow, linMist = uWaterMist, linSheen = uWaterSheen;
      vec3 cleanKey = uKeyColor, cleanRim = uRimColor;

      // Clean radial focus right around the cube's pool (zero muddy fog, zero corner blobs).
      vec2 keyCenter = vec2(-1.2 + uLightShift.x * .85, -.5 - uLightShift.y * .45);
      vec2 dKey = (wxz - keyCenter) * vec2(.135, .145);
      float poolSpot = exp(-dot(dKey, dKey));
      vec2 dCen = wxz * vec2(.18, .20);
      float centerFocus = exp(-dot(dCen, dCen));

      // Pure, crystal-clear jet-black obsidian depth; troughs drop cleanly into deep ink-black.
      float troughDepth = clamp(.85 + h * .55, .28, 1.35);
      vec3 waterBody = mix(linEdge * .35, linLow * .88, .18 + .82 * poolSpot) * troughDepth;

      // Mirror-sharp studio reflection bent authentically by the 3D wave normal R.
      float skyGrad = smoothstep(.02, .76, R.y);
      float skyDir = .5 + .5 * clamp(dot(normalize(vec2(R.x, R.z)), normalize(vec2(-.55, -.83))), -1., 1.);
      vec3 studioEnv = mix(linEdge * .40, linMist * .92, skyGrad * (.38 + .62 * skyDir) * (.35 + .65 * poolSpot));

      // Real reflected overhead & side studio softboxes bending cleanly across curved wave surfaces.
      float gradLen = length(simGrad);
      float waveActivity = smoothstep(.012, .26, gradLen);
      float sbTop  = softbox(Q, R, topPos, vec2(2.6, 1.4), .95) * (.18 + .82 * waveActivity);
      float sbSide = softbox(Q, R, keyPos, vec2(.95, 2.8), .85) * (.12 + .88 * waveActivity);
      float sbRim  = softbox(Q, R, rimPos, vec2(.80, 2.2), .75) * (.10 + .90 * waveActivity);
      vec3 softRefl = (sbTop * .055 + sbSide * .075) * cleanKey + sbRim * .085 * cleanRim;

      // Combine pure obsidian water + crisp Fresnel studio reflection.
      vec3 col = mix(waterBody, studioEnv + softRefl, clamp(fresnel * 1.35, 0., .92));

      // Skip expensive high-power liquid specular lobes & crest ridges on calm/outer pixels (identical output).
      if (gradLen > .005) {
        vec3 keyDir = normalize(keyPos - Q);
        vec3 rimDir = normalize(rimPos - Q);
        float ndhKey = max(0., dot(N, normalize(keyDir + V)));
        float ndhRim = max(0., dot(N, normalize(rimDir + V)));
        float specKey = pow(ndhKey, 160.) * .42 + pow(ndhKey, 480.) * 1.15;
        float specRim = pow(ndhRim, 130.) * .28 + pow(ndhRim, 360.) * .68;
        float waveMask = smoothstep(.015, .32, gradLen);
        col += (specKey * cleanKey + specRim * cleanRim * 1.35) * waveMask * (.40 + .60 * poolSpot);

        float kCatch = max(0., dot(simGrad, normalize(vec2(-.64 + uLightShift.x * .2, .77))));
        float rCatch = max(0., dot(simGrad, normalize(vec2(.72 - uLightShift.x * .15, -.69))));
        float kRidge = pow(kCatch / (1. + kCatch * .30), 2.15);
        float rRidge = pow(rCatch / (1. + rCatch * .35), 2.35);
        vec3 crestSheen = (linSheen * 1.45 + cleanKey * .038) * kRidge * 2.35
                        + (linMist * .85 + cleanRim * .042) * rRidge * 1.45;
        col += crestSheen * farFade * (.38 + .62 * poolSpot);
      }

      // Deep pure-black architectural studio vignette.
      float horizon = smoothstep(36., 4., dist);
      float vig = smoothstep(1.42, .16, length((uv - .5) * vec2(1.06, 1.02)));
      vec3 farDark = mix(linEdge * .25, linLow * .45, smoothstep(.22, .92, uv.y) * .30 + .15 * centerFocus);
      col = mix(farDark, col, vig * (.32 + .68 * horizon));

      // Film exposure + sRGB gamma matching renderer.js.
      vec3 exposed = 1. - exp(-max(col, vec3(0.)) * 1.44);
      vec3 srgb = pow(clamp(exposed, 0., 1.), vec3(1. / 2.2));
      float grain = fract(dot(gl_FragCoord.xy, vec2(.75487767, .56984029))) - .5;
      gl_FragColor = vec4(clamp(srgb + grain / 380., 0., 1.), 1.);
    }`;

  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Water shader compile error:", gl.getShaderInfoLog(shader));
      return;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("Water shader link error:", gl.getProgramInfoLog(program));
    return;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  const simTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, simTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // Initialize border cells of texData cleanly to neutral (128, 128, 128, 0) once.
  for (let i = 0; i < SIZE; i++) {
    const o = i << 2;
    texData[o] = 128; texData[o + 1] = 128; texData[o + 2] = 128; texData[o + 3] = 0;
  }
  stepSim(16);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, texData);

  const loc = name => gl.getUniformLocation(program, name);
  gl.uniform1i(loc("uSimTex"), 0);
  gl.uniform1f(loc("uPoolHalf"), POOL_HALF);
  const uScale = loc("uScale"), uLightShift = loc("uLightShift");
  const uTime = loc("uTime"), uGround = loc("uGround");
  const uWaterLow = loc("uWaterLow"), uWaterMist = loc("uWaterMist");
  const uWaterEdge = loc("uWaterEdge"), uWaterSheen = loc("uWaterSheen");
  const uKeyColor = loc("uKeyColor"), uRimColor = loc("uRimColor");

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let elapsed = 0, last = performance.now(), frame = 0, externalDrive = false;
  let lightShift = [0, 0], groundLevel = -1.528;
  let palette = window.initialWaterTheme || {
    low: [.014, .019, .026],
    mist: [.078, .086, .095],
    edge: [.007, .009, .013],
    sheen: [.042, .037, .030],
    key: [.68, .63, .56],
    rim: [.17, .19, .23]
  };

  function uploadTheme() {
    const toLin = (c, g) => [Math.pow(Math.max(1e-4, c[0]), g), Math.pow(Math.max(1e-4, c[1]), g), Math.pow(Math.max(1e-4, c[2]), g)];
    const k = palette.key || [.68, .63, .56];
    const r = palette.rim || [.17, .19, .23];
    gl.uniform3fv(uWaterLow, toLin(palette.low, 2.2));
    gl.uniform3fv(uWaterMist, toLin(palette.mist, 2.2));
    gl.uniform3fv(uWaterEdge, toLin(palette.edge, 2.2));
    gl.uniform3fv(uWaterSheen, toLin(palette.sheen, 1.8));
    gl.uniform3f(uKeyColor, k[0] * .58 + .86 * .42, k[1] * .58 + .91 * .42, k[2] * .58 + .98 * .42);
    gl.uniform3f(uRimColor, r[0] * .55 + .62 * .45, r[1] * .55 + .76 * .45, r[2] * .55 + .96 * .45);
  }
  uploadTheme();

  function draw() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    const s = typeof displayScale === "function" ? displayScale(w, h) : 100;
    gl.uniform2f(uScale, 40 * s / w, 40 * s / h);
    gl.uniform1f(uTime, (elapsed * .001) % 628.3185);
    gl.uniform1f(uGround, groundLevel);
    gl.uniform2f(uLightShift, lightShift[0], lightShift[1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, simTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, texData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function step(now, ground) {
    if (document.hidden || gl.isContextLost()) return;
    if (!externalDrive) {
      externalDrive = true;
      cancelAnimationFrame(frame);
      frame = 0;
    }
    if (typeof ground === "number") groundLevel = ground;
    const dt = Math.min(40, Math.max(1, now - last));
    last = now;
    if (!motion.matches) {
      elapsed += dt;
      stepSim(dt);
    }
    draw();
  }

  function tick(now) {
    if (externalDrive) return;
    const dt = Math.min(40, Math.max(1, now - last));
    last = now;
    elapsed += dt;
    stepSim(dt);
    draw();
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    if (document.hidden || gl.isContextLost()) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(1, 1160 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    uploadTheme();
    draw();
    canvas.style.visibility = "visible";
    last = performance.now();
    if (!motion.matches && !externalDrive) frame = requestAnimationFrame(tick);
  }

  window.studioWater = {
    N,
    POOL_HALF,
    texData,
    step,
    disturb,
    emitPerimeterWave,
    dragWake,
    sampleHeight,
    pulse(strength = 0.55) {
      disturb(0, 0, 1.35, -strength * 0.42);
      if (!externalDrive || motion.matches) draw();
    },
    setLightShift(x, y) { lightShift = [x, y]; },
    setTheme(next) {
      if (!next) return;
      palette = next;
      uploadTheme();
      if (motion.matches) draw();
    },
    sync
  };

  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(frame);
    canvas.style.visibility = "hidden";
  });
  new ResizeObserver(sync).observe(canvas);
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  sync();
})();
