// Static meshes are uploaded once. Each cubie needs only a rigid transform & wetness per frame.
function createStudioRenderer(atlas) {
  const surface = document.createElement("canvas");
  const gl = surface.getContext("webgl", {alpha:true, antialias:true, depth:true, powerPreference:"high-performance"});
  if (!gl) return null;
  const vertex = `
    attribute vec3 position, normal;
    attribute vec2 texcoord;
    varying mediump vec2 uv;
    uniform mat3 orientation;
    uniform vec3 center;
    uniform vec2 scale, floorPass;
    uniform mediump float uHover;
    varying mediump float reflectionAlpha, vReflected, vHeight;
    varying mediump vec3 N, P, vLocalP, vLocalN;
    void main() {
      vec3 floorNormal = vec3(0., .952334, .305059);
      vLocalP = position;
      vLocalN = normal;
      P = orientation * position + center + floorNormal * uHover;
      N = orientation * normal;
      uv = texcoord;
      float height = dot(P, floorNormal) - floorPass.x;
      vec3 projected = P - 2. * floorPass.y * height * floorNormal;
      // Reflection pass renders at full [0..1] alpha dynamic range into the offscreen FBO;
      // final 0.30 mirror intensity & per-pixel wave refraction are applied in the composite pass.
      reflectionAlpha = mix(1., exp(-max(0., height) * 2.05), floorPass.y);
      vReflected = floorPass.y;
      vHeight = height;
      float w = 20.0 - projected.z;
      gl_Position = vec4(projected.xy * scale + vec2(0.0, .07 * w), w - 2.0, w);
    }`;
  const fragment = `
    precision mediump float;
    varying mediump vec3 N, P, vLocalP, vLocalN;
    varying mediump vec2 uv;
    varying mediump float reflectionAlpha, vReflected, vHeight;
    uniform sampler2D swatches, uWaterTex;
    uniform vec2 uLightShift;
    uniform float uCelebrate, uMetalness, uExposure, uPoolHalf, uGround;
    uniform vec3 uKeyColor, uRimColor, uAmbient, uBodyColor, uWetPos, uWetNeg;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    // Procedural rounded micro-droplets in cubie-local face coordinates.
    vec2 dropletLayer(vec2 coord, float density, float wet) {
      vec2 g = coord * density;
      vec2 id = floor(g);
      vec2 f = fract(g) - .5;
      float rnd = hash21(id);
      float threshold = mix(.92, .44, wet);
      if (rnd < threshold) return vec2(0.);
      vec2 jitter = (vec2(hash21(id + 17.3), hash21(id + 31.7)) - .5) * .42;
      vec2 d = f - jitter;
      float r = (.15 + .18 * fract(rnd * 19.7)) * smoothstep(.12, .85, wet);
      float dist = length(d);
      if (dist >= r) return vec2(0.);
      float normD = dist / max(.001, r);
      float dome = smoothstep(1., .15, normD) * sqrt(max(0., 1. - normD * normD));
      return (d / max(.001, dist)) * normD * dome * 1.15;
    }

    // Finite strip lights with directional scrim gradients for studio clear-coat reflections.
    float softboxGrad(vec3 ray, vec3 source, vec2 extent, float softness, vec2 gradDir, float gradAmt) {
      vec3 axis = normalize(source);
      vec3 tangent = normalize(cross(vec3(0., 1., 0.), axis));
      vec3 bitan = cross(axis, tangent);
      float alignment = dot(ray, axis);
      vec3 hit = P + ray * dot(source - P, axis) / max(.02, alignment) - source;
      vec2 coords = vec2(dot(hit, tangent), dot(hit, bitan));
      vec2 xy = abs(coords);
      vec2 response = 1. - smoothstep(extent - softness, extent + softness, xy);
      float grad = clamp(.5 + .5 * dot(coords / max(extent, vec2(.01)), gradDir), 0., 1.);
      float scrim = mix(1., pow(grad, 1.55), gradAmt);
      return response.x * response.y * smoothstep(.02, .14, alignment) * scrim;
    }

    vec3 acesFilm(vec3 x) {
      return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
    }

    void main() {
      vec3 floorNormal = vec3(0., .952334, .305059);
      vec3 tz = vec3(0., .305059, -.952334);
      vec3 n = normalize(N);
      vec3 eye = normalize(vec3(0., 0., 20.) - P);

      // Sample live 2D water elevation directly beneath the cube for the physical meniscus waterline.
      vec3 samplePt = P - vHeight * floorNormal;
      vec2 wxz = vec2(samplePt.x, dot(samplePt - uGround * floorNormal, tz));
      vec2 simUV = clamp(wxz / (2. * uPoolHalf) + .5, .01, .99);
      vec4 wSample = texture2D(uWaterTex, simUV);
      float waveH = (wSample.r - .502) * .58;

      float reflFade = reflectionAlpha;
      vec2 sampleUV = uv;

      // Physical wetness: per-face soaked memory + live capillary meniscus hugging the undulating waterline.
      vec3 ln = normalize(vLocalN);
      vec3 an = abs(ln);
      vec3 posW = step(0., ln) * an;
      vec3 negW = step(0., -ln) * an;
      float faceWet = (dot(posW, uWetPos) + dot(negW, uWetNeg)) / max(.001, an.x + an.y + an.z);
      float hAboveWater = vHeight - waveH;
      float meniscus = smoothstep(.30, -.02, hAboveWater);
      float wet = clamp(max(faceWet, meniscus), 0., 1.);

      bool sticker = uv.x >= 0.;
      if (vReflected < .5 && wet > .12 && hAboveWater > .04) {
        vec2 faceCoord = (an.x > an.y && an.x > an.z) ? vLocalP.yz
                       : (an.y > an.z)                ? vLocalP.xz
                                                      : vLocalP.xy;
        vec2 beads = dropletLayer(faceCoord, 4.8, wet) + dropletLayer(faceCoord + .37, 8.8, wet) * .62;
        if (dot(beads, beads) > .0001) {
          vec3 refUp = abs(n.y) < .92 ? vec3(0., 1., 0.) : vec3(1., 0., 0.);
          vec3 t1 = normalize(cross(refUp, n));
          vec3 t2 = cross(n, t1);
          float dropMask = smoothstep(.04, .18, hAboveWater) * wet;
          n = normalize(n + (t1 * beads.x + t2 * beads.y) * .42 * dropMask);
        }
      }

      vec3 ray = reflect(-eye, n);
      // Studio light rig synced 1:1 with water.js — responds organically to pointer & cube rotation.
      vec3 shift = vec3(uLightShift.x * .95, uLightShift.y * .55, -uLightShift.x * .35);
      vec3 window = vec3(-5.6, 3.8, 3.2) + shift;
      vec3 ceiling = vec3(-1.3, 4.4, -3.4) + shift * .75;
      vec3 rimPos = vec3(5.6, 2.0, -2.2) - shift * .55;
      vec3 keyDir = normalize(window - P);
      vec3 topDir = normalize(ceiling - P);
      vec3 rimDir = normalize(rimPos - P);
      float keyFall = clamp(.72 + .34 * dot(P, normalize(vec3(-.68, .56, .46))), .46, 1.18);
      float topGrad = clamp(.56 + .52 * dot(P, normalize(vec3(-.58, .35, .74))), .30, 1.16);
      float key = max(0., dot(n, keyDir)) * keyFall;
      float topL = pow(max(0., dot(n, topDir)), 1.35) * topGrad;
      float rim = max(0., dot(n, rimDir));
      float sky = max(0., n.y) * (.22 + .78 * topGrad);

      float dryBlur = sticker ? mix(.24, .18, uMetalness) : mix(.22, .17, uMetalness);
      float blur = mix(dryBlur, .058, wet * .88);
      float side = softboxGrad(ray, window, vec2(.34, 2.35), blur, vec2(-1., .4), .55);
      float topBox = softboxGrad(ray, ceiling, vec2(1.45, .58), blur * 1.15, vec2(-.75, -.66), .78);
      float bounce = softboxGrad(ray, vec3(5.4, .9, -1.6) - shift * .5, vec2(.24, 1.95), blur * .75, vec2(1., .3), .45);
      float fill = softboxGrad(ray, vec3(-4.8, -1.2, .6), vec2(.85, 1.8), .88, vec2(0., 1.), .30);
      vec3 room = mix(uAmbient * .02, uAmbient * .16, smoothstep(-.25, .95, ray.y))
        + side * (uKeyColor * (1.55 + .48 * wet))
        + topBox * (uKeyColor * (.72 + .42 * wet))
        + bounce * (uRimColor * (3.10 + .85 * wet))
        + fill * (uAmbient * .36);

      float facing = clamp(dot(n, eye), 0., 1.);
      float omf = 1. - facing;
      float omf2 = omf * omf;
      float fresnel5 = omf2 * omf2 * omf;
      float f0 = mix(mix(.034, .082, uMetalness), .068, wet * .75);
      float fresnel = f0 + (1. - f0) * fresnel5;
      vec3 hKey = normalize(keyDir + eye);
      vec3 hTop = normalize(topDir + eye);
      vec3 hRim = normalize(rimDir + eye);
      float ndhKey = max(0., dot(n, hKey));
      float ndhTop = max(0., dot(n, hTop));
      float ndhRim = max(0., dot(n, hRim));
      float expKey = mix(sticker ? 96. : 68., 190., wet);
      float expRim = mix(sticker ? 72. : 54., 155., wet);
      float coatKey = pow(ndhKey, mix(sticker ? 280. : 210., 420., wet)) * mix(sticker ? .24 : .44, .68, wet);
      float coatTop = pow(ndhTop, mix(sticker ? 190. : 140., 310., wet)) * mix(sticker ? .16 : .26, .48, wet) * topGrad;
      float specKey = pow(ndhKey, expKey) * mix(sticker ? .20 : .36, .58, wet) * keyFall;
      float specRim = pow(ndhRim, expRim) * mix(sticker ? .16 : .34, .50, wet);
      vec3 sheen = (specKey + coatKey) * (uKeyColor * 1.45)
        + coatTop * (uKeyColor * 1.15)
        + specRim * (uRimColor * 3.8);

      // Subtle inter-cubie crevice depth and bevel edge catch.
      vec3 ap = abs(vLocalP);
      float edgeProx = max(max(ap.x, ap.y), ap.z);
      float seamDist = smoothstep(.42, .498, edgeProx);
      float bevelCurve = 1. - max(max(an.x, an.y), an.z);
      float creviceAO = sticker
        ? (1. - .11 * smoothstep(.38, .465, max(ap.x * (1. - an.x), max(ap.y * (1. - an.y), ap.z * (1. - an.z)))))
        : mix(.68, 1.0, smoothstep(.43, .496, edgeProx));
      float edgeCatch = smoothstep(.04, .32, bevelCurve) * (.35 + .65 * key + .85 * rim) * (1. - .35 * seamDist);

      vec3 albedo = sticker ? pow(texture2D(swatches, sampleUV).rgb, vec3(2.2)) : uBodyColor;
      vec3 illumination = (uAmbient * .78 + key * (uKeyColor * 1.08) + topL * (uKeyColor * .36) + sky * (uKeyColor * .14) + rim * (uRimColor * 1.15)) * creviceAO;
      vec3 pigment = pow(max(albedo, vec3(.0001)), vec3(sticker ? 1.08 + .16 * omf : 1.));
      vec3 wetPigment = pow(max(pigment, vec3(.0001)), vec3(1.18)) * .76;
      pigment = mix(pigment, wetPigment, wet * .82);

      vec3 specTint = mix(vec3(1.), mix(vec3(1.), pigment * 1.35 + .28, sticker ? .62 : .15), uMetalness * (1. - wet * .55));
      vec3 lit = pigment * illumination * (1. - fresnel)
        + (room * fresnel + sheen) * specTint
        + edgeCatch * (uKeyColor * .038 + uRimColor * .065) * (sticker ? .45 : 1.15);

      if (vReflected < .5) {
        float ld = hAboveWater / .042;
        float lip = exp(-ld * ld);
        lit += lip * (uKeyColor * .22 + uRimColor * .28) * (.35 + .65 * fresnel);
      }

      if (uCelebrate > 0.001 && uCelebrate < 0.999) {
        float sweep = mix(-3.4, 3.4, uCelebrate);
        float d = (P.x * .72 + P.y * .69 - sweep) * 1.65;
        float band = exp(-d * d);
        float env = sin(uCelebrate * 3.1415926);
        lit += band * env * vec3(1.25, 1.04, .68) * (.38 + .92 * fresnel);
      }
      vec3 exposed = acesFilm(max(lit, vec3(0.)) * (uExposure * .92));
      gl_FragColor = vec4(pow(exposed, vec3(1. / 2.2)) * reflFade, reflFade);
    }`;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Cube shader compile error:", gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("Cube shader link error:", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const attributes = ["position", "normal", "texcoord"].map(name => gl.getAttribLocation(program, name));
  attributes.forEach(i => gl.enableVertexAttribArray(i));
  const uniform = name => gl.getUniformLocation(program, name);
  const orientation = uniform("orientation"), center = uniform("center"), scale = uniform("scale");
  const uHover = uniform("uHover"), uPoolHalf = uniform("uPoolHalf"), uGround = uniform("uGround");
  const uLightShift = uniform("uLightShift"), uCelebrate = uniform("uCelebrate");
  const uKeyColor = uniform("uKeyColor"), uRimColor = uniform("uRimColor"), uAmbient = uniform("uAmbient");
  const uBodyColor = uniform("uBodyColor"), uMetalness = uniform("uMetalness"), uExposure = uniform("uExposure");
  const uWetPos = uniform("uWetPos"), uWetNeg = uniform("uWetNeg");

  // Full-screen per-pixel water reflection refraction shader (1:1 ray-plane aligned with water.js).
  const reflVert = `
    attribute vec2 corner;
    varying mediump vec2 uv;
    void main() {
      uv = corner * .5 + .5;
      gl_Position = vec4(corner, 0., 1.);
    }`;
  const reflFrag = `
    precision highp float;
    varying mediump vec2 uv;
    uniform sampler2D uReflTex, uWaterTex;
    uniform vec2 uScale, uLightShift;
    uniform float uTime, uGround, uPoolHalf;

    void main() {
      // Exact 3D camera ray-plane intersection matching water.js pixel for pixel.
      vec2 ndc = uv * 2. - 1.;
      vec3 ro = vec3(0., 0., 20.);
      vec3 rd = vec3(ndc.x / max(.001, uScale.x), (ndc.y - .07) / max(.001, uScale.y), -1.);
      vec3 floorN = vec3(0., .952334, .305059);
      vec3 tz = vec3(0., .305059, -.952334);
      float w = (uGround - dot(ro, floorN)) / min(-.001, dot(rd, floorN));
      vec3 Q = ro + w * rd;
      vec3 origin = uGround * floorN;
      vec2 wxz = vec2(Q.x, dot(Q - origin, tz));
      vec2 simUV = wxz / (2. * uPoolHalf) + .5;

      vec4 wS = texture2D(uWaterTex, clamp(simUV, .01, .99));
      float inPool = smoothstep(0., .12, simUV.x) * smoothstep(1., .88, simUV.x)
                   * smoothstep(0., .12, simUV.y) * smoothstep(1., .88, simUV.y);
      float wH = ((wS.r - .502) * 3.05) * inPool;
      vec2 wG = ((wS.gb - .502) * 4.38) * inPool;
      float chop = wS.a * inPool;

      // Whisper-soft ambient capillary breath matching water.js.
      float farFade = exp(-length(wxz) * .055);
      float p1 = dot(wxz, vec2(.55, .42)) - uTime * .75;
      float p2 = dot(wxz, vec2(-.48, .68)) - uTime * .92;
      vec2 capG = (vec2(.55, .42) * cos(p1) * .0038 + vec2(-.48, .68) * cos(p2) * .0028) * farFade;
      vec2 totalG = wG + capG * 1.4;

      // Keep the bottom contact tip cleanly pinned to the cube while allowing violent splashes
      // (high chop) to ripple even the waterline and deeply distort the rest of the reflection.
      float baseA = texture2D(uReflTex, uv).a;
      float contactPin = smoothstep(.62, .98, baseA);
      float anchor = mix(1.0, mix(.14, .46, chop), contactPin);

      // Speed- & splash-responsive optical refraction:
      // - Calm / slow turn: silky 2-8px ripple bend, razor-sharp mirror reflection.
      // - Rapid row spins / splashing: dramatic 30-75px wave distortion + choppy liquid breakup.
      float slopeMag = length(wG);
      float agitation = clamp(chop * 1.20 + slopeMag * .42, 0., 2.4);
      float gain = (.55 + 1.25 * agitation) * anchor;
      vec2 refractOff = vec2(
        -totalG.x * .024 * gain,
        (totalG.y * .048 - wH * .022) * gain
      );

      // High-frequency splash chop shear (strictly zero when water is calm).
      float chop2 = chop * chop;
      if (chop2 > .008) {
        float micro = sin(wxz.x * 5.6 - uTime * 9.8 + wH * 4.5) * cos(wxz.y * 5.1 + uTime * 8.4);
        refractOff += vec2(micro * .009, -micro * .016) * chop2 * anchor;
      }

      vec2 samplePos = clamp(uv + refractOff, vec2(.001), vec2(.999));

      // Dynamic liquid ribbon breakup when water is churning; crisp single tap when calm.
      vec4 col;
      if (chop2 > .012) {
        vec2 dir = normalize(wG + vec2(.0001, .001));
        vec2 spread = vec2(dir.x * .013, dir.y * .025 + .010) * chop2 * anchor;
        vec2 ortho = vec2(-spread.y * .45, spread.x * .45);
        col  = texture2D(uReflTex, samplePos) * .34;
        col += texture2D(uReflTex, clamp(samplePos + spread, vec2(.001), vec2(.999))) * .21;
        col += texture2D(uReflTex, clamp(samplePos - spread, vec2(.001), vec2(.999))) * .21;
        col += texture2D(uReflTex, clamp(samplePos + spread * 1.85 + ortho, vec2(.001), vec2(.999))) * .12;
        col += texture2D(uReflTex, clamp(samplePos - spread * 1.85 - ortho, vec2(.001), vec2(.999))) * .12;
      } else {
        col = texture2D(uReflTex, samplePos);
      }

      // Wave-crest lighting modulation synchronized with water.js studio key light.
      float slopeCatch = dot(wG, normalize(vec2(-.62 + uLightShift.x * .2, .78)));
      float crestMod = clamp(1.0 + slopeCatch * .58 + wH * .32 - chop2 * .26, .20, 1.80);
      float reflIntensity = .30 * crestMod;
      float glint = max(0., slopeCatch) * chop * .14 * col.a;
      vec3 outRgb = col.rgb * reflIntensity + vec3(glint);
      float outA = clamp(col.a * reflIntensity + glint * .65, 0., 1.);
      gl_FragColor = vec4(min(outRgb, vec3(outA)), outA);
    }`;
  const reflProgram = gl.createProgram();
  let reflOk = true;
  for (const [type, source] of [[gl.VERTEX_SHADER, reflVert], [gl.FRAGMENT_SHADER, reflFrag]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Reflection shader compile error:", gl.getShaderInfoLog(shader));
      reflOk = false;
    }
    gl.attachShader(reflProgram, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(reflProgram);
  if (!gl.getProgramParameter(reflProgram, gl.LINK_STATUS)) {
    console.error("Reflection shader link error:", gl.getProgramInfoLog(reflProgram));
    reflOk = false;
  }
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const quadCorner = gl.getAttribLocation(reflProgram, "corner");
  const rLoc = name => gl.getUniformLocation(reflProgram, name);
  const rScale = rLoc("uScale"), rLightShift = rLoc("uLightShift");
  const rTime = rLoc("uTime"), rGround = rLoc("uGround"), rPoolHalf = rLoc("uPoolHalf");
  if (reflOk) {
    gl.useProgram(reflProgram);
    gl.uniform1i(rLoc("uReflTex"), 2);
    gl.uniform1i(rLoc("uWaterTex"), 1);
    gl.uniform1f(rPoolHalf, 10.5);
    gl.useProgram(program);
  }

  const reflFBO = gl.createFramebuffer();
  const reflTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, reflTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const reflDepth = gl.createRenderbuffer();
  let reflW = 0, reflH = 0, fboReady = false;
  function ensureReflFBO(pw, ph) {
    if (!reflOk) return false;
    const fScale = Math.min(1, 1440 / Math.max(1, pw, ph));
    const tw = Math.max(1, Math.round(pw * fScale));
    const th = Math.max(1, Math.round(ph * fScale));
    if (tw === reflW && th === reflH) return fboReady;
    reflW = tw; reflH = th;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, reflTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, reflDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, tw, th);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflDepth);
    fboReady = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fboReady;
  }

  const anisoExt = gl.getExtension("EXT_texture_filter_anisotropic") ||
    gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic") ||
    gl.getExtension("MOZ_EXT_texture_filter_anisotropic");
  const maxAniso = anisoExt ? Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;

  const texture = gl.createTexture();
  function uploadAtlas(sheet) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (anisoExt && maxAniso > 1) {
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }
  }
  uploadAtlas(atlas);
  gl.uniform1i(uniform("swatches"), 0);

  const waterTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, waterTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
  gl.uniform1i(uniform("uWaterTex"), 1);
  gl.uniform1f(uPoolHalf, 10.5);
  let waterTexSize = 0;

  const floorPass = uniform("floorPass");
  function setTheme(theme) {
    gl.useProgram(program);
    gl.uniform3fv(uKeyColor, theme.key);
    gl.uniform3fv(uRimColor, theme.rim);
    gl.uniform3fv(uAmbient, theme.ambient);
    gl.uniform3fv(uBodyColor, theme.body);
    gl.uniform1f(uMetalness, theme.metalness);
    gl.uniform1f(uExposure, theme.exposure);
  }
  setTheme({
    key:[.68,.63,.56], rim:[.17,.19,.23], ambient:[.18,.19,.21],
    body:[.004,.005,.006], metalness:0, exposure:1.42
  });

  const meshes = new Map();
  // Light-tight 0.498 inner shell closes microscopic 1px see-through slits between adjacent cubies.
  const outer = .49, tileHeight = .022, lip = .011;
  const radius = .068, inner = outer - radius;
  // Higher-resolution edge and rounded-corner tessellation for crisp silhouettes even on Retina/zoomed views.
  const edge = [-1, -.833, -.667, -.5, -.333, -.167, 0].map(t => -inner + t * radius);
  const grid = [...edge, ...edge.map(t => -t).reverse()];
  function mesh(origin) {
    const key = origin.join();
    if (meshes.has(key)) return meshes.get(key);
    const vertices = [], indices = [];
    function point(p, n, uv = [-1, -1]) {
      vertices.push(...p, ...n, ...uv);
      return vertices.length / 8 - 1;
    }
    function tri(a, b, c, flip) {
      if (flip) indices.push(a, c, b);
      else indices.push(a, b, c);
    }
    function quad(a, b, c, d, flip) { tri(a, b, c, flip); tri(a, c, d, flip); }
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const flip = sign < 0;
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const start = vertices.length / 8;
      for (let i = 0; i < grid.length; i++) for (let j = 0; j < grid.length; j++) {
        const p = [0, 0, 0]; p[axis] = sign * outer; p[u] = grid[i]; p[v] = grid[j];
        const core = p.map(x => Math.max(-inner, Math.min(inner, x)));
        const direction = p.map((x, k) => x - core[k]);
        const n = direction.map(x => x / Math.hypot(...direction));
        point(core.map((x, k) => x + radius * n[k]), n);
        const k = start + i * grid.length + j;
        if (i && j) quad(k - grid.length - 1, k - 1, k, k - grid.length, flip);
      }
      if (origin[axis] !== sign) continue;
      const index = stickerIndex(origin, axis, sign);
      const uv = p => [((index % 8) * 256 + 2 + (p[u] / .916 + .5) * 252) / 2048,
        (Math.floor(index / 8) * 256 + 2 + (p[v] / .916 + .5) * 252) / 2048];
      const faceCenter = [0, 0, 0], faceNormal = [0, 0, 0];
      const cornerRadius = origin.filter(Boolean).length === 1 ? .17 : .103;
      const straight = .439 - cornerRadius;
      faceCenter[axis] = sign * (outer + tileHeight + .003); faceNormal[axis] = sign;
      const middle = point(faceCenter, faceNormal, uv(faceCenter));
      let previous = [];
      for (let ring = 0; ring <= 6; ring++) {
        const angle = Math.min(ring, 5) * Math.PI / 10, ringIndices = [];
        for (let corner = 0; corner < 4; corner++) for (let j = 0; j <= 11; j++) {
          const theta = (corner + j / 11) * Math.PI / 2;
          const dx = Math.cos(theta), dy = Math.sin(theta);
          const p = [0, 0, 0], n = [0, 0, 0], arc = cornerRadius + lip * Math.sin(angle);
          p[u] = (corner === 0 || corner === 3 ? straight : -straight) + dx * arc;
          p[v] = (corner < 2 ? straight : -straight) + dy * arc;
          p[axis] = sign * (outer + (ring === 6 ? 0 : tileHeight - lip + lip * Math.cos(angle)));
          const flat = Math.cos(angle);
          n[axis] = sign * flat;
          n[u] = Math.sin(angle) * dx + .026 * p[u] * flat;
          n[v] = Math.sin(angle) * dy + .026 * p[v] * flat;
          ringIndices.push(point(p, n, uv(p)));
        }
        for (let i = 0; i < ringIndices.length; i++) {
          const j = (i + 1) % ringIndices.length;
          if (ring) quad(previous[i], ringIndices[i], ringIndices[j], previous[j], flip);
          else tri(middle, ringIndices[i], ringIndices[j], flip);
        }
        previous = ringIndices;
      }
    }
    function buffer(target, data) {
      const result = gl.createBuffer(); gl.bindBuffer(target, result); gl.bufferData(target, data, gl.STATIC_DRAW); return result;
    }
    const result = {
      vertices: buffer(gl.ARRAY_BUFFER, new Float32Array(vertices)),
      indices: buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices)),
      count: indices.length
    };
    meshes.set(key, result); return result;
  }

  surface.className = "geometry"; surface.setAttribute("aria-hidden", "true");
  document.querySelector("#scene").after(surface);
  const items = [];
  const fnY = Math.cos(.31), fnZ = Math.sin(.31);
  const extentSum = 1 + outer + tileHeight;
  const locPos = attributes[0], locNorm = attributes[1], locUv = attributes[2];

  function draw(pieces, turn, width, height, size, pixelWidth, pixelHeight, fx) {
    if (surface.width !== pixelWidth || surface.height !== pixelHeight) {
      surface.width = pixelWidth; surface.height = pixelHeight;
    }
    const sx = 40 * size / width, sy = 40 * size / height;
    const tSec = fx ? (fx.time % 628.3185) : 0;
    const hover = fx ? fx.hover : 0;
    const lx = fx ? fx.lightShift[0] : 0, ly = fx ? fx.lightShift[1] : 0;

    if (window.studioWater && window.studioWater.texData) {
      const wN = window.studioWater.N;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, waterTex);
      if (waterTexSize !== wN) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, wN, wN, 0, gl.RGBA, gl.UNSIGNED_BYTE, window.studioWater.texData);
        gl.useProgram(program);
        gl.uniform1f(uPoolHalf, window.studioWater.POOL_HALF);
        if (reflOk) {
          gl.useProgram(reflProgram);
          gl.uniform1f(rPoolHalf, window.studioWater.POOL_HALF);
        }
        waterTexSize = wN;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, wN, wN, gl.RGBA, gl.UNSIGNED_BYTE, window.studioWater.texData);
      }
    }

    const b0 = basis[0], b1 = basis[1], b2 = basis[2];
    const b00 = b0[0], b01 = b0[1], b02 = b0[2];
    const b10 = b1[0], b11 = b1[1], b12 = b1[2];
    const b20 = b2[0], b21 = b2[1], b22 = b2[2];
    const ground = -extentSum * (
      Math.abs(b01 * fnY + b02 * fnZ) +
      Math.abs(b11 * fnY + b12 * fnZ) +
      Math.abs(b21 * fnY + b22 * fnZ)
    );

    const hasTurn = Boolean(turn);
    const tAxis = hasTurn ? turn.axis : -1;
    const tLayer = hasTurn ? turn.layer : 0;
    const cA = hasTurn ? Math.cos(turn.angle) : 1;
    const sA = hasTurn ? Math.sin(turn.angle) : 0;

    let rMinX = 2, rMaxX = -2, rMinY = 2, rMaxY = -2;
    items.length = pieces.length;
    for (let idx = 0; idx < pieces.length; idx++) {
      const piece = pieces[idx];
      let entry = items[idx];
      if (!entry) {
        entry = {
          center: new Float32Array(3), matrix: new Float32Array(9),
          wetPos: new Float32Array(3), wetNeg: new Float32Array(3), mesh: null
        };
        items[idx] = entry;
      }
      const active = hasTurn && piece.pos[tAxis] === tLayer;
      const p = piece.pos, d0 = piece.dirs[0], d1 = piece.dirs[1], d2 = piece.dirs[2];
      const mat = entry.matrix, cen = entry.center;

      let px = p[0], py = p[1], pz = p[2];
      let d0x = d0[0], d0y = d0[1], d0z = d0[2];
      let d1x = d1[0], d1y = d1[1], d1z = d1[2];
      let d2x = d2[0], d2y = d2[1], d2z = d2[2];
      if (active) {
        let tx, ty, tz;
        if (tAxis === 0) {
          ty = py * cA - pz * sA; tz = py * sA + pz * cA; py = ty; pz = tz;
          ty = d0y * cA - d0z * sA; tz = d0y * sA + d0z * cA; d0y = ty; d0z = tz;
          ty = d1y * cA - d1z * sA; tz = d1y * sA + d1z * cA; d1y = ty; d1z = tz;
          ty = d2y * cA - d2z * sA; tz = d2y * sA + d2z * cA; d2y = ty; d2z = tz;
        } else if (tAxis === 1) {
          tx = px * cA + pz * sA; tz = -px * sA + pz * cA; px = tx; pz = tz;
          tx = d0x * cA + d0z * sA; tz = -d0x * sA + d0z * cA; d0x = tx; d0z = tz;
          tx = d1x * cA + d1z * sA; tz = -d1x * sA + d1z * cA; d1x = tx; d1z = tz;
          tx = d2x * cA + d2z * sA; tz = -d2x * sA + d2z * cA; d2x = tx; d2z = tz;
        } else {
          tx = px * cA - py * sA; ty = px * sA + py * cA; px = tx; py = ty;
          tx = d0x * cA - d0y * sA; ty = d0x * sA + d0y * cA; d0x = tx; d0y = ty;
          tx = d1x * cA - d1y * sA; ty = d1x * sA + d1y * cA; d1x = tx; d1y = ty;
          tx = d2x * cA - d2y * sA; ty = d2x * sA + d2y * cA; d2x = tx; d2y = ty;
        }
      }
      const cx = px * b00 + py * b10 + pz * b20;
      const cy = px * b01 + py * b11 + pz * b21;
      const cz = px * b02 + py * b12 + pz * b22;
      cen[0] = cx; cen[1] = cy; cen[2] = cz;
      mat[0] = d0x * b00 + d0y * b10 + d0z * b20;
      mat[1] = d0x * b01 + d0y * b11 + d0z * b21;
      mat[2] = d0x * b02 + d0y * b12 + d0z * b22;
      mat[3] = d1x * b00 + d1y * b10 + d1z * b20;
      mat[4] = d1x * b01 + d1y * b11 + d1z * b21;
      mat[5] = d1x * b02 + d1y * b12 + d1z * b22;
      mat[6] = d2x * b00 + d2y * b10 + d2z * b20;
      mat[7] = d2x * b01 + d2y * b11 + d2z * b21;
      mat[8] = d2x * b02 + d2y * b12 + d2z * b22;

      // Track conservative reflected cubie screen bounds for hardware scissor-clipping Pass 2.
      const hy = cy + fnY * hover, hz = cz + fnZ * hover;
      const hRefl = hy * fnY + hz * fnZ - ground;
      const ry = hy - 2 * hRefl * fnY, rz = hz - 2 * hRefl * fnZ;
      const rw = 20 - rz;
      const ndx = cx * sx / rw, ndy = ry * sy / rw + .07;
      if (ndx < rMinX) rMinX = ndx; if (ndx > rMaxX) rMaxX = ndx;
      if (ndy < rMinY) rMinY = ndy; if (ndy > rMaxY) rMaxY = ndy;

      const wet = piece.wet;
      if (wet) {
        entry.wetPos[0] = wet[0]; entry.wetPos[1] = wet[1]; entry.wetPos[2] = wet[2];
        entry.wetNeg[0] = wet[3]; entry.wetNeg[1] = wet[4]; entry.wetNeg[2] = wet[5];
      }
      if (!piece._mesh) piece._mesh = mesh(piece.origin);
      entry.mesh = piece._mesh;
    }

    function drawCubePass(reflected) {
      gl.uniform2f(floorPass, ground, reflected);
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        gl.uniformMatrix3fv(orientation, false, item.matrix);
        gl.uniform3fv(center, item.center);
        gl.uniform3fv(uWetPos, item.wetPos);
        gl.uniform3fv(uWetNeg, item.wetNeg);
        gl.bindBuffer(gl.ARRAY_BUFFER, item.mesh.vertices);
        gl.vertexAttribPointer(locPos, 3, gl.FLOAT, false, 32, 0);
        gl.vertexAttribPointer(locNorm, 3, gl.FLOAT, false, 32, 12);
        gl.vertexAttribPointer(locUv, 2, gl.FLOAT, false, 32, 24);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, item.mesh.indices);
        gl.drawElements(gl.TRIANGLES, item.mesh.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    const useFBO = ensureReflFBO(pixelWidth, pixelHeight);
    gl.useProgram(program);
    if (quadCorner >= 0 && !attributes.includes(quadCorner)) gl.disableVertexAttribArray(quadCorner);
    gl.enableVertexAttribArray(locPos);
    gl.enableVertexAttribArray(locNorm);
    gl.enableVertexAttribArray(locUv);
    gl.uniform2f(scale, sx, sy);
    gl.uniform1f(uHover, hover);
    gl.uniform2f(uLightShift, lx, ly);
    gl.uniform1f(uCelebrate, fx ? fx.celebrate : 0);
    gl.uniform1f(uGround, ground);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);

    if (useFBO) {
      // Pass 1: Render clean unwarped mirror reflection into offscreen FBO (mirrored winding -> cull FRONT).
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflFBO);
      gl.viewport(0, 0, reflW, reflH);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.cullFace(gl.FRONT);
      drawCubePass(1);

      // Pass 2: Composite refracted reflection strictly inside the reflection scissor bounding box.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pixelWidth, pixelHeight);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);

      // Generous NDC padding covers cubie half-diagonal + maximum splash screen-space refraction.
      const padX = 1.25 * sx / 17.5 + .26;
      const padY = 1.25 * sy / 17.5 + .32;
      const scX = Math.max(0, Math.floor((rMinX - padX) * .5 * pixelWidth + .5 * pixelWidth));
      const scY = Math.max(0, Math.floor((rMinY - padY) * .5 * pixelHeight + .5 * pixelHeight));
      const scR = Math.min(pixelWidth, Math.ceil((rMaxX + padX) * .5 * pixelWidth + .5 * pixelWidth));
      const scT = Math.min(pixelHeight, Math.ceil((rMaxY + padY) * .5 * pixelHeight + .5 * pixelHeight));
      const scW = scR - scX, scH = scT - scY;
      if (scW > 0 && scH > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(scX, scY, scW, scH);
        gl.useProgram(reflProgram);
        for (const i of attributes) if (i !== quadCorner) gl.disableVertexAttribArray(i);
        gl.enableVertexAttribArray(quadCorner);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.vertexAttribPointer(quadCorner, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, reflTex);
        gl.uniform2f(rScale, sx, sy);
        gl.uniform2f(rLightShift, lx, ly);
        gl.uniform1f(rTime, tSec);
        gl.uniform1f(rGround, ground);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }

      // Pass 3: Render main 3D cube cleanly on top with full MSAA, depth test & back-face culling.
      gl.useProgram(program);
      if (quadCorner >= 0 && !attributes.includes(quadCorner)) gl.disableVertexAttribArray(quadCorner);
      gl.enableVertexAttribArray(locPos);
      gl.enableVertexAttribArray(locNorm);
      gl.enableVertexAttribArray(locUv);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      drawCubePass(0);
    } else {
      gl.viewport(0, 0, pixelWidth, pixelHeight);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.cullFace(gl.FRONT);
      drawCubePass(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.cullFace(gl.BACK);
      drawCubePass(0);
    }
  }
  draw.setAtlas = uploadAtlas;
  draw.setTheme = setTheme;
  return draw;
}
