"use strict";
const canvas = document.querySelector("#scene"), ctx = canvas.getContext("2d");
const dot = (a,b) => a.reduce((s,n,i) => s+n*b[i],0);
const add = (a,b) => a.map((n,i) => n+b[i]);
const mul = (a,s) => a.map(n => n*s);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const units = [[1,0,0],[0,1,0],[0,0,1]];
const quarter = Math.PI/2;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function rotate(p,axis,angle){
  const c=Math.cos(angle);
  return add(add(mul(p,c),mul(cross(axis,p),Math.sin(angle))),mul(axis,dot(axis,p)*(1-c)));
}
function slerpBasis(from,to,t){
  let x=add(mul(from[0],1-t),mul(to[0],t));
  if(Math.hypot(...x)<1e-3)x=add(x,[0,.02,0]);
  x=mul(x,1/Math.hypot(...x));
  let y=add(mul(from[1],1-t),mul(to[1],t));
  y=add(y,mul(x,-dot(y,x)));
  if(Math.hypot(...y)<1e-3)y=cross(x,[0,0,1]);
  y=mul(y,1/Math.hypot(...y));
  return [x,y,cross(x,y)];
}
function hexToRgb(hex){
  return [1,3,5].map(k=>parseInt(hex.slice(k,k+2),16));
}

const THEMES = {
  obsidian: {
    label: "Obsidian",
    colors: [["#f06b12","#bb2634"],["#126fa7","#168552"],["#eac411","#ece8dc"]],
    cube: { key:[.78,.71,.62], rim:[.2,.24,.3], ambient:[.12,.13,.15], body:[.003,.004,.005], metalness:0, exposure:1.38 },
    water: { low:[.007,.011,.017], mist:[.046,.058,.074], edge:[.003,.005,.008], sheen:[.058,.066,.078] }
  },
  champagne: {
    label: "Champagne",
    colors: [["#cf6820","#9e2230"],["#1a4c78","#186949"],["#d8ad3b","#efe6d3"]],
    cube: { key:[.86,.7,.48], rim:[.28,.22,.16], ambient:[.12,.1,.09], body:[.011,.008,.006], metalness:.30, exposure:1.4 },
    water: { low:[.011,.009,.007], mist:[.068,.056,.042], edge:[.005,.004,.003], sheen:[.072,.058,.040] }
  },
  glacier: {
    label: "Glacier",
    colors: [["#eb6b24","#c72844"],["#1a7bc4","#12916b"],["#e8c528","#edf2f7"]],
    cube: { key:[.66,.74,.84], rim:[.24,.3,.4], ambient:[.11,.14,.18], body:[.008,.011,.015], metalness:.24, exposure:1.4 },
    water: { low:[.006,.014,.024], mist:[.048,.074,.104], edge:[.003,.006,.012], sheen:[.052,.078,.108] }
  },
  noir: {
    label: "Noir",
    colors: [["#26282e","#838a96"],["#7c5d3c","#d6b472"],["#4a505c","#eae4d8"]],
    cube: { key:[.84,.78,.68], rim:[.26,.28,.34], ambient:[.11,.11,.13], body:[.002,.002,.003], metalness:.42, exposure:1.42 },
    water: { low:[.005,.006,.009], mist:[.044,.048,.056], edge:[.002,.003,.004], sheen:[.064,.068,.076] }
  }
};

const PATTERNS = {
  checkerboard: { label: "Checkerboard", alg: "R2 L2 U2 D2 F2 B2", stepMs: 92 },
  cubeInCube:   { label: "Cube in a Cube", alg: "F L F U' R U F2 L2 U' L' B D' B' L2 U", stepMs: 74 },
  cross:        { label: "Cross", alg: "U F B' L2 U2 L2 F' B U2 L2 U", stepMs: 80 },
  superflip:    { label: "Superflip", alg: "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2", stepMs: 68 }
};

let themeKey = "obsidian";
try {
  const saved = localStorage.getItem("cubeStudio.theme");
  if (saved && THEMES[saved]) themeKey = saved;
} catch {}

let stats = { bestTimeMs: null, bestMoves: null, solves: 0 };
try {
  const raw = localStorage.getItem("cubeStudio.stats");
  if (raw) stats = { ...stats, ...JSON.parse(raw) };
} catch {}

const home = units.map(p=>rotate(rotate(rotate(p,units[1],-.72),units[0],.38),units[2],.16));
let basis=home, pieces=[], faces=[], width=1, height=1, size=100, glWidth=1, glHeight=1, gesture, turn, snap=null;
let moves=0, start=null, elapsed=0, autoStartArmed=true, zenMode=false;
let zoom=1, targetZoom=1;
let moveStack=[], userUndo=[], queue=null, cameraReset=null;
let lightTarget=[0,0], lightShift=[0,0];
let waveAmp=0, settleDip=0, celebrateStart=-1, toastTimer=0, lastQueuePulse=0, lastGlowSample=0, lastBreathCos=1;
let glowRgb=[120,120,120], targetGlow=[120,120,120], shadowBox=null;

let colors = THEMES[themeKey].colors;
let colorRgb = colors.map(pair => pair.map(hexToRgb));
let atlas = makeStickerAtlas(colors);
let studio = createStudioRenderer(atlas);
if(studio){
  document.querySelector(".geometry").addEventListener("webglcontextlost",e=>{
    studio=null;e.target.remove();render();
  });
}

function normalizeSteps(n){
  const m=((n%4)+4)%4;
  return m===3?-1:m;
}
function pushStack(stack,axis,layer,n){
  const step=normalizeSteps(n);
  if(!step)return;
  const top=stack[stack.length-1];
  if(top&&top.axis===axis&&top.layer===layer){
    const merged=normalizeSteps(top.n+step);
    if(!merged)stack.pop();
    else top.n=merged;
  }else stack.push({axis,layer,n:step});
}
function parseAlgorithm(alg){
  return alg.trim().split(/\s+/).map(move=>{
    const idx="LRDUBF".indexOf(move[0]);
    const side=idx%2?1:-1;
    const steps=move[1]==="2"?2:move[1]==="'"?1:-1;
    return {axis:Math.floor(idx/2), layer:side, n:side*steps};
  });
}

function fresh(){
  pieces=[];
  moveStack=[];
  userUndo=[];
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    const pos=[x,y,z];
    if(pos.some(Boolean)) pieces.push({pos,dirs:units.map(v=>v.slice()),origin:pos.slice(),wet:[0,0,0,0,0,0],lastW:null});
  }
}

function camera(p){return [0,1,2].map(i=>dot(p,basis.map(v=>v[i])))}
function project(p){
  const [x,y,z]=camera(p),s=size*20/(20-z);
  return [width/2+x*s,height*.465-y*s];
}
function rounded(points,r){
  ctx.beginPath();
  for(let i=0;i<4;i++){
    const p=points[i],before=points[(i+3)%4],after=points[(i+1)%4];
    const a=add(mul(p,1-r),mul(before,r)),b=add(mul(p,1-r),mul(after,r));
    if(i===0)ctx.moveTo(...a);else ctx.lineTo(...a);
    ctx.quadraticCurveTo(...p,...b);
  }
  ctx.closePath();
}
function panel(center,u,v,extent){return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>project(add(center,add(mul(u,i*extent),mul(v,j*extent)))))}

const FLOOR_NORMAL = [0, Math.cos(.31), Math.sin(.31)];
const FLOOR_TZ = [0, Math.sin(.31), -Math.cos(.31)];
const HALF_EXTENT = 1 + .49 + .022;

function currentGround(){
  const fnY = FLOOR_NORMAL[1], fnZ = FLOOR_NORMAL[2];
  return -HALF_EXTENT * (
    Math.abs(basis[0][1] * fnY + basis[0][2] * fnZ) +
    Math.abs(basis[1][1] * fnY + basis[1][2] * fnZ) +
    Math.abs(basis[2][1] * fnY + basis[2][2] * fnZ)
  );
}

// Pre-wet faces that start resting in contact with the water pool, and seed positions cleanly.
function initRestingWetness(){
  const ground = currentGround();
  for(const piece of pieces){
    const P = camera(piece.pos);
    const h = dot(P, FLOOR_NORMAL) - ground;
    const wx = P[0], wz = dot(P, FLOOR_TZ);
    piece.lastW = [wx, wz, h];
    for(let f=0; f<6; f++){
      const a = f % 3, sign = f < 3 ? 1 : -1;
      const d = camera(piece.dirs[a]);
      const faceH = h + sign * .50 * dot(d, FLOOR_NORMAL);
      piece.wet[f] = faceH <= .46 ? 1.0 : (faceH <= .74 && h <= 1.12 ? .48 : 0);
    }
  }
}

function computeHover(now){
  if(reducedMotion.matches)return 0;
  // Serene breathing cycle (~4.7s): hovers softly above water and gently kisses the surface at each nadir.
  const breath=.5+.5*Math.sin(now*.00134);
  return Math.pow(breath, 1.15)*.086 - settleDip;
}

// Emits a gentle, serene concentric ripple right from the cube's lowest point(s) kissing the water.
function triggerHoverTouchRipple(){
  const sim = window.studioWater;
  if(!sim || !sim.emitPerimeterWave) return;
  const ground = currentGround();
  let minH = Infinity;
  const entries = [];
  for(const piece of pieces){
    const P = camera(piece.pos);
    const h = dot(P, FLOOR_NORMAL) - ground;
    if(h < minH) minH = h;
    entries.push({wx: P[0], wz: dot(P, FLOOR_TZ), h});
  }
  const pts = [];
  for(const e of entries){
    if(e.h <= minH + .42){
      if(Math.hypot(e.wx, e.wz) > .45 || pts.length === 0) pts.push([e.wx, e.wz]);
    }
  }
  if(pts.length) sim.emitPerimeterWave(pts, .115, .92);
}

// Push a cubie's contact point outward to its true outer waterline silhouette so ripples appear with zero delay.
function outerContactPoint(wx, wz, pad = .42){
  const len = Math.hypot(wx, wz);
  if(len < .05) return [wx, wz];
  return [wx + (wx / len) * pad, wz + (wz / len) * pad];
}

// Continuous 3D cubie-water coupling: velocity-scaled edge wakes, plunges, soaking & evaporation.
// Zero-allocation scalar math eliminates per-frame GC churn on 60/120Hz displays.
function updateWaterPhysics(dt, hover){
  const b0 = basis[0], b1 = basis[1], b2 = basis[2];
  const fnY = FLOOR_NORMAL[1], fnZ = FLOOR_NORMAL[2];
  const tzY = FLOOR_TZ[1], tzZ = FLOOR_TZ[2];
  const n0 = b0[1] * fnY + b0[2] * fnZ, n1 = b1[1] * fnY + b1[2] * fnZ, n2 = b2[1] * fnY + b2[2] * fnZ;
  const z0 = b0[1] * tzY + b0[2] * tzZ, z1 = b1[1] * tzY + b1[2] * tzZ, z2 = b2[1] * tzY + b2[2] * tzZ;
  const b00 = b0[0], b10 = b1[0], b20 = b2[0];
  const ground = -HALF_EXTENT * (Math.abs(n0) + Math.abs(n1) + Math.abs(n2));

  const sim = window.studioWater;
  const hasSim = Boolean(sim && sim.dragWake && sim.disturb);
  const hasSample = Boolean(sim && sim.sampleHeight);
  const dtSec = Math.max(.004, dt * .001);
  const invDt = 1 / dtSec;
  const frameNorm = dt / 16.667;
  const soakRate = dt * .018;
  const dryRate = dt * .000044; // ~22s natural evaporation once lifted out of the water

  const hasTurn = Boolean(turn);
  const tAxis = hasTurn ? turn.axis : -1;
  const tLayer = hasTurn ? turn.layer : 0;
  const cA = hasTurn ? Math.cos(turn.angle) : 1;
  const sA = hasTurn ? Math.sin(turn.angle) : 0;

  for(let idx=0; idx<pieces.length; idx++){
    const piece = pieces[idx];
    const active = hasTurn && piece.pos[tAxis] === tLayer;
    let px = piece.pos[0], py = piece.pos[1], pz = piece.pos[2];
    if(active){
      if(tAxis === 0){ const ty = py * cA - pz * sA; pz = py * sA + pz * cA; py = ty; }
      else if(tAxis === 1){ const tx = px * cA + pz * sA; pz = -px * sA + pz * cA; px = tx; }
      else { const tx = px * cA - py * sA; py = px * sA + py * cA; px = tx; }
    }
    const h = px * n0 + py * n1 + pz * n2 + hover - ground;
    const wx = px * b00 + py * b10 + pz * b20;
    const wz = px * z0 + py * z1 + pz * z2;
    const waveH = hasSample ? sim.sampleHeight(wx, wz) * .35 : 0;
    const hEff = h - waveH;

    // 1. Velocity-scaled physical wave displacement emitted right at the cubie's outer waterline edge.
    // Bottom-layer cubies sit in h ∈ [0.28, 1.06] while middle (>=1.60) and top (>=2.59) stay completely clear.
    if(active && piece.lastW && hasSim){
      const lw = piece.lastW;
      const dwx = wx - lw[0], dwz = wz - lw[1], dh = h - lw[2];
      const immersion = Math.max(0, Math.min(1, (1.22 - hEff) / .88));
      if(immersion > .02){
        const rLen = Math.sqrt(wx * wx + wz * wz);
        const ox = rLen < .05 ? wx : wx + (wx / rLen) * .40;
        const oz = rLen < .05 ? wz : wz + (wz / rLen) * .40;
        const vx = dwx * invDt, vz = dwz * invDt, vy = dh * invDt;
        const vHoriz = Math.sqrt(vx * vx + vz * vz);
        if(vHoriz > .16){
          const hNorm = Math.min(2.2, vHoriz / 7.8);
          const hEnergy = .18 * hNorm + .82 * hNorm * hNorm;
          const wakeRadius = .88 - .46 * Math.min(1, hNorm * .72);
          const wakeStr = Math.min(.62, hEnergy * immersion * .28 * frameNorm);
          sim.dragWake(ox, oz, vx, vz, wakeStr, wakeRadius);
        }
        if(vy < -.14){
          // Downward plunge scales nonlinearly with speed & launches sharp choppy waves when spinning fast.
          const dNorm = Math.min(2.2, -vy / 7.2);
          const dEnergy = .18 * dNorm + .82 * dNorm * dNorm;
          const plungeRadius = .90 - .48 * Math.min(1, dNorm * .72);
          const plunge = -Math.min(.78, dEnergy * (.42 + immersion) * .36 * frameNorm);
          sim.disturb(ox, oz, plungeRadius, plunge, .25);
          settleDip = Math.min(.038, settleDip + Math.abs(plunge) * .018);
        }else if(vy > .20 && immersion > .10){
          const uNorm = Math.min(1.8, vy / 7.5);
          sim.disturb(ox, oz, .68 - .22 * Math.min(1, uNorm * .6), Math.min(.32, uNorm * uNorm * immersion * .16 * frameNorm), .16);
        }
      }
    }
    if(!piece.lastW) piece.lastW = [wx, wz, h];
    else { piece.lastW[0] = wx; piece.lastW[1] = wz; piece.lastW[2] = h; }

    // 2. Real per-face soaking & drying based on exact 3D height above the undulating waterline.
    const wetArr = piece.wet;
    for(let a=0; a<3; a++){
      const dir = piece.dirs[a];
      let dx = dir[0], dy = dir[1], dz = dir[2];
      if(active){
        if(tAxis === 0){ const ty = dy * cA - dz * sA; dz = dy * sA + dz * cA; dy = ty; }
        else if(tAxis === 1){ const tx = dx * cA + dz * sA; dz = -dx * sA + dz * cA; dx = tx; }
        else { const tx = dx * cA - dy * sA; dy = dx * sA + dy * cA; dx = tx; }
      }
      const halfNy = .50 * (dx * n0 + dy * n1 + dz * n2);
      // Positive face (s=0, sign=+1)
      let faceH = hEff + halfNy;
      if(faceH <= .46){
        wetArr[a] = Math.min(1, wetArr[a] + soakRate);
      }else if(faceH <= .72 && hEff < 1.15){
        const capTarget = .62 * (1 - (faceH - .46) / .26);
        if(wetArr[a] < capTarget) wetArr[a] = Math.min(capTarget, wetArr[a] + soakRate * .35);
      }else if(wetArr[a] > 0){
        wetArr[a] = Math.max(0, wetArr[a] - dryRate);
      }
      // Negative face (s=1, sign=-1)
      const fn = a + 3;
      faceH = hEff - halfNy;
      if(faceH <= .46){
        wetArr[fn] = Math.min(1, wetArr[fn] + soakRate);
      }else if(faceH <= .72 && hEff < 1.15){
        const capTarget = .62 * (1 - (faceH - .46) / .26);
        if(wetArr[fn] < capTarget) wetArr[fn] = Math.min(capTarget, wetArr[fn] + soakRate * .35);
      }else if(wetArr[fn] > 0){
        wetArr[fn] = Math.max(0, wetArr[fn] - dryRate);
      }
    }
  }
  return ground;
}

// Speed-dependent landing impact when a spinning row locks/slaps back onto the water surface.
function triggerLandingWave(axis, layer, landingOmega, scale = 1){
  const sim = window.studioWater;
  if(!sim || !sim.disturb) return;
  // Gentle, slow placements (< 0.85 rad/s) settle softly with zero landing splash; rapid flicks splash sharply.
  const intensity = Math.max(0, Math.min(1.85, (Math.abs(landingOmega) - .85) / 10.2)) * scale;
  if(intensity <= .02) return;

  const ground = currentGround();
  const isVertical = Math.abs(dot(basis[axis], FLOOR_NORMAL)) < .72;
  const energy = .20 * intensity + .80 * intensity * intensity;
  let sumX = 0, sumZ = 0, hits = 0;

  for(const piece of pieces){
    if(piece.pos[axis] !== layer) continue;
    const P = camera(piece.pos);
    const h = dot(P, FLOOR_NORMAL) - ground;
    // Bottom-layer cubies sit in h <= 1.18 (middle >= 1.60, top >= 2.59 stay completely clear).
    if(h > 1.18) continue;
    const depthWeight = Math.max(.35, Math.min(1, (1.22 - h) / .65));
    const wx = P[0], wz = dot(P, FLOOR_TZ);
    const [ox, oz] = outerContactPoint(wx, wz, .44);
    sumX += ox; sumZ += oz; hits++;

    if(isVertical){
      const tightR = .84 - .42 * Math.min(1, intensity * .75);
      sim.disturb(ox, oz, tightR, -Math.min(.72, .26 * energy * depthWeight), .26);
      for(let f=0; f<6; f++){
        const a = f % 3, sign = f < 3 ? 1 : -1;
        const ny = dot(camera(piece.dirs[a]), FLOOR_NORMAL) * sign;
        if(ny < .25) piece.wet[f] = Math.min(1, piece.wet[f] + .28 * Math.min(1, energy) * depthWeight);
      }
    }else{
      const edgeWeight = (Math.abs(wx) + Math.abs(wz)) > .8 ? 1 : .35;
      const ringR = .78 - .34 * Math.min(1, intensity * .75);
      sim.disturb(ox, oz, ringR, -Math.min(.42, .16 * energy * edgeWeight * depthWeight), .20);
    }
  }

  if(hits > 0){
    const cx = sumX / hits, cz = sumZ / hits;
    if(isVertical){
      sim.disturb(cx, cz, 1.05 - .28 * Math.min(1, intensity * .7), Math.min(.38, .18 * energy), .24);
      settleDip = Math.min(.040, settleDip + .018 * Math.min(1.3, energy));
    }else{
      settleDip = Math.min(.026, settleDip + .009 * Math.min(1.2, energy));
    }
  }
}

// Average bounce color of the stickers currently facing down toward the water (zero-allocation).
function sampleBottomColor(out){
  const fnY = FLOOR_NORMAL[1], fnZ = FLOOR_NORMAL[2];
  const n0 = basis[0][1] * fnY + basis[0][2] * fnZ;
  const n1 = basis[1][1] * fnY + basis[1][2] * fnZ;
  const n2 = basis[2][1] * fnY + basis[2][2] * fnZ;
  const hasTurn = Boolean(turn);
  const tAxis = hasTurn ? turn.axis : -1;
  const tLayer = hasTurn ? turn.layer : 0;
  const cA = hasTurn ? Math.cos(turn.angle) : 1;
  const sA = hasTurn ? Math.sin(turn.angle) : 0;
  let r=0, g=0, b=0, weight=0;
  for(let idx=0; idx<pieces.length; idx++){
    const piece = pieces[idx];
    const active = hasTurn && piece.pos[tAxis] === tLayer;
    for(let a=0; a<3; a++){
      const sign = piece.origin[a];
      if(!sign) continue;
      const dir = piece.dirs[a];
      let dx = dir[0], dy = dir[1], dz = dir[2];
      if(active){
        if(tAxis === 0){ const ty = dy * cA - dz * sA; dz = dy * sA + dz * cA; dy = ty; }
        else if(tAxis === 1){ const tx = dx * cA + dz * sA; dz = -dx * sA + dz * cA; dx = tx; }
        else { const tx = dx * cA - dy * sA; dy = dx * sA + dy * cA; dx = tx; }
      }
      const down = -(dx * n0 + dy * n1 + dz * n2) * sign;
      if(down > .22){
        const w = (down - .22) ** 1.4;
        const rgb = colorRgb[a][(sign + 1) / 2];
        r += rgb[0] * w; g += rgb[1] * w; b += rgb[2] * w; weight += w;
      }
    }
  }
  if(out){
    if(weight > 0){ out[0] = r / weight; out[1] = g / weight; out[2] = b / weight; }
    else { out[0] = 90; out[1] = 95; out[2] = 105; }
    return out;
  }
  return weight > 0 ? [r / weight, g / weight, b / weight] : [90, 95, 105];
}

// Dynamic silhouette-aware contact shadow + whisper-soft colored water underglow.
// Clears only the local shadow region on a 1x canvas to avoid full-screen 2D GPU uploads in Chrome.
function drawShadow(hover=0){
  if(!studio)return;
  if(shadowBox)ctx.clearRect(shadowBox[0],shadowBox[1],shadowBox[2],shadowBox[3]);
  else ctx.clearRect(0,0,width,height);
  const [fx,fy]=cubeFootprint(width,height);
  const spanX=basis.reduce((s,d)=>s+Math.abs(d[0]),0)/1.414;
  const spanY=basis.reduce((s,d)=>s+Math.abs(dot(d,FLOOR_NORMAL)),0);
  const tiltFactor=Math.max(0,Math.min(1,(spanY-1)/0.732));
  const lift=1+hover*1.6;
  const [gr,gg,gb]=glowRgb.map(Math.round);

  const rx=size*(1.85+.30*spanX)*lift;
  const ry=size*(.30+.05*tiltFactor)*lift;
  const pad=6;
  shadowBox=[Math.floor(fx-rx-pad), Math.floor(fy-ry-pad), Math.ceil((rx+pad)*2), Math.ceil((ry+pad)*2+size*.12)];

  // Subtle colored water underglow bouncing off bottom-facing tiles
  ctx.save();
  ctx.translate(fx, fy + size*.08);
  ctx.scale(rx, ry);
  const glowAlpha=Math.max(.04,(.135-.035*tiltFactor)*(1-hover*1.6));
  const glow=ctx.createRadialGradient(0,0,0,0,0,1);
  glow.addColorStop(0,`rgba(${gr},${gg},${gb},${glowAlpha.toFixed(3)})`);
  glow.addColorStop(.52,`rgba(${gr},${gg},${gb},${(glowAlpha*.42).toFixed(3)})`);
  glow.addColorStop(1,`rgba(${gr},${gg},${gb},0)`);
  ctx.fillStyle=glow;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();

  // Dynamic contact shadow: tighter & deeper when flat, softer & wider when tilted or elevated
  ctx.save();
  ctx.translate(fx, fy);
  ctx.scale(size*(1.55+.36*spanX)*lift, size*(.21+.06*tiltFactor)*lift);
  const coreAlpha=Math.max(.42,(.82-.20*tiltFactor)*(1-hover*1.8));
  const shade=ctx.createRadialGradient(0,0,0,0,0,1);
  shade.addColorStop(0,`rgba(1,3,6,${coreAlpha.toFixed(3)})`);
  shade.addColorStop(.48,`rgba(1,3,6,${(coreAlpha*.48).toFixed(3)})`);
  shade.addColorStop(1,"rgba(1,3,6,0)");
  ctx.fillStyle=shade;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();
}

function render(picking=false, now=performance.now()){
  if(studio&&!picking){
    const sec=now*.001;
    const hover=computeHover(now);
    let celebrate=0;
    if(celebrateStart>0){
      celebrate=(now-celebrateStart)/1350;
      if(celebrate>=1){celebrate=0;celebrateStart=-1;}
    }
    drawShadow(hover);
    studio(pieces,turn,width,height,size,glWidth,glHeight,{
      time:sec, hover, waveAmp, lightShift, celebrate
    });
    return;
  }
  if(!studio){
    ctx.clearRect(0,0,width,height);
    ctx.save();
    ctx.translate(...cubeFootprint(width,height));
    ctx.scale(size*1.85,size*.23);
    const shadow=ctx.createRadialGradient(0,0,0,0,0,1);
    shadow.addColorStop(0,"#020407b8");shadow.addColorStop(.5,"#02040758");shadow.addColorStop(1,"#02040700");
    ctx.fillStyle=shadow;ctx.fillRect(-1,-1,2,2);ctx.restore();
  }
  faces=[];
  for(const piece of pieces){
    const active=turn && piece.pos[turn.axis]===turn.layer;
    const transform=p=>active?rotate(p,units[turn.axis],turn.angle):p;
    const pos=transform(piece.pos),dirs=piece.dirs.map(transform);
    for(let a=0;a<3;a++)for(const sign of [-1,1]){
      const normal=mul(dirs[a],sign),center=add(pos,mul(normal,.496)),cn=camera(normal),cc=camera(center);
      if(dot(cn,[-cc[0],-cc[1],20-cc[2]])<=0)continue;
      const u=dirs[(a+1)%3],v=dirs[(a+2)%3];
      faces.push({center,normal,piece,u,v,z:cc[2],outline:panel(center,u,v,.496),
        swatch:stickerIndex(piece.origin,a,sign),color:piece.origin[a]===sign?colors[a][(sign+1)/2]:null,light:dot(cn,[-.36,.72,.44])});
    }
  }
  faces.sort((a,b)=>a.z-b.z);
  if(studio)return;
  for(const f of faces){
    const rim=ctx.createLinearGradient(...f.outline[0],...f.outline[2]);
    rim.addColorStop(0,"#536575");rim.addColorStop(.11,"#253944");
    rim.addColorStop(.26,"#10181b");rim.addColorStop(.83,"#141c1f");rim.addColorStop(1,"#344149");
    rounded(f.outline,.16);ctx.fillStyle=rim;ctx.fill();
    if(!f.color)continue;
    const edge=panel(add(f.center,mul(f.normal,.009)),f.u,f.v,.454);
    rounded(edge,.25);ctx.fillStyle=f.color;ctx.fill();
    ctx.fillStyle="rgba(9,14,19,.34)";ctx.fill();
    const sticker=panel(add(f.center,mul(f.normal,.032)),f.u,f.v,.442);
    rounded(sticker,.25);ctx.fillStyle=f.color;ctx.fill();
    ctx.save();ctx.clip();
    const [tl,tr,,bl]=sticker,id=f.swatch;
    ctx.transform((tr[0]-tl[0])/256,(tr[1]-tl[1])/256,(bl[0]-tl[0])/256,(bl[1]-tl[1])/256,tl[0],tl[1]);
    ctx.drawImage(atlas,(id%8)*256,Math.floor(id/8)*256,256,256,0,0,256,256);
    ctx.restore();
    ctx.fillStyle='rgba(16,17,30,'+Math.max(.02,.24-.22*f.light)+')';ctx.fill();
  }
}

function displayScale(w,h){return .74*zoom*Math.min(w*.193,h*.13,142)}
function cubeFootprint(w,h){
  const g=typeof currentGround==="function"?currentGround():-1.528;
  const s=displayScale(w,h);
  const py=g*FLOOR_NORMAL[1], pz=g*FLOOR_NORMAL[2];
  return [w*.5, h*.465 - py*s*20/(20-pz)];
}
function resize(){
  width=canvas.clientWidth||1;height=canvas.clientHeight||1;size=displayScale(width,height);
  const rawDpr=devicePixelRatio||1;
  // Full native Retina resolution on the cube (up to 2.5x) for ultra-crisp edges.
  const glDpr=Math.min(rawDpr, 2.5);
  glWidth=Math.round(width*glDpr);glHeight=Math.round(height*glDpr);
  // Keep 2D shadow canvas at 1x when WebGL is active (soft gradients look identical at 4x less GPU bandwidth).
  const d2=studio?1:Math.min(rawDpr,2);
  canvas.width=Math.round(width*d2);canvas.height=Math.round(height*d2);ctx.setTransform(d2,0,0,d2,0,0);
  shadowBox=null;
  drawShadow(0);
  if(window.studioWater)window.studioWater.sync();
  render();
}

// Returns ripple strength (0 if the turned slice does not contact or dip into the water floor).
function floorContactStrength(axis, layer) {
  const ground = -HALF_EXTENT * basis.reduce((s, dir) => s + Math.abs(dot(dir, FLOOR_NORMAL)), 0);
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const aRange = [layer - .528, layer + .528];
  const uvRange = [-HALF_EXTENT, HALF_EXTENT];
  let minH = Infinity;
  for (const angle of [0, quarter * .5, -quarter * .5]) {
    for (const a of aRange) for (const b of uvRange) for (const c of uvRange) {
      const p = [0, 0, 0];
      p[axis] = a; p[u] = b; p[v] = c;
      const rotated = angle ? rotate(p, units[axis], angle) : p;
      const h = dot(camera(rotated), FLOOR_NORMAL);
      if (h < minH) minH = h;
    }
  }
  if (minH > ground + .08) return 0;
  const dip = Math.max(0, ground - minH);
  return Math.min(1.0, .58 + dip * .55);
}

function pulseFX(strength=0.65, dip=0.018){
  if (strength <= 0) return;
  waveAmp=Math.min(1.2, waveAmp + strength*.65);
  settleDip=Math.min(.035, settleDip + dip);
  if(window.studioWater)window.studioWater.pulse(strength);
}

function commit(axis,layer,n,record=true){
  const step=normalizeSteps(n);
  if(!step)return;
  for(const p of pieces.filter(p=>p.pos[axis]===layer)){
    const spin=v=>rotate(v,units[axis],step*quarter).map(Math.round);
    p.pos=spin(p.pos);p.dirs=p.dirs.map(spin);
  }
  if(record)pushStack(moveStack,axis,layer,step);
}
function solved(){
  const sides=new Map();
  for(const p of pieces)for(let a=0;a<3;a++)if(p.origin[a]){
    const side=mul(p.dirs[a],p.origin[a]).join(),color=a+','+p.origin[a];
    if(sides.has(side)&&sides.get(side)!==color)return false;
    sides.set(side,color);
  }
  return true;
}

const timerControl=document.querySelector("#timer-control");
const timerIdleIcon=document.querySelector("#timer-idle-icon");
const timerPauseIcon=document.querySelector("#timer-pause-icon");
const timerPlayIcon=document.querySelector("#timer-play-icon");
const timerDisplay=document.querySelector("#timer");
const timerReset=document.querySelector("#timer-reset");
const movesEl=document.querySelector("#moves");
const movesLiveEl=document.querySelector("#moves-live");
const statusEl=document.querySelector("#status");
const pbReadout=document.querySelector("#pb-readout");
const undoBtn=document.querySelector("#undo");
const solveBtn=document.querySelector("#solve");
const solveToast=document.querySelector("#solve-toast");
const zenToggle=document.querySelector("#zen-toggle");
const zenExit=document.querySelector("#zen-exit");
let timerUsed=false;

function formatMs(ms){
  const sec=Math.floor(ms/1000);
  return [Math.floor(sec/60),sec%60].map(v=>String(v).padStart(2,"0")).join(":");
}
function renderPB(){
  if(stats.bestTimeMs==null&&stats.bestMoves==null){
    pbReadout.textContent="—";
  }else{
    const parts=[];
    if(stats.bestTimeMs!=null)parts.push(formatMs(stats.bestTimeMs));
    if(stats.bestMoves!=null)parts.push(`${stats.bestMoves} moves`);
    pbReadout.textContent=parts.join(" · ");
  }
}
function recordSolve(solveMs, moveCount){
  let isNewBest=false;
  stats.solves=(stats.solves||0)+1;
  if(solveMs>0&&(stats.bestTimeMs==null||solveMs<stats.bestTimeMs)){
    stats.bestTimeMs=Math.round(solveMs);
    isNewBest=true;
  }
  if(moveCount>0&&(stats.bestMoves==null||moveCount<stats.bestMoves)){
    stats.bestMoves=moveCount;
    isNewBest=true;
  }
  try{localStorage.setItem("cubeStudio.stats",JSON.stringify(stats));}catch{}
  renderPB();
  return isNewBest;
}
renderPB();

function showToast(text){
  clearTimeout(toastTimer);
  solveToast.textContent=text;
  solveToast.hidden=false;
  requestAnimationFrame(()=>solveToast.classList.add("visible"));
  toastTimer=setTimeout(hideToast, 4600);
}
function hideToast(){
  clearTimeout(toastTimer);
  solveToast.classList.remove("visible");
  setTimeout(()=>{ if(!solveToast.classList.contains("visible")) solveToast.hidden=true; }, 300);
}

function clearTimer(){
  start=null;elapsed=0;timerUsed=false;updateTimerControl();
}
timerReset.onclick=()=>{
  clearTimer();
  timerControl.focus();
};
function currentElapsedMs(){
  return elapsed+(start===null?0:performance.now()-start);
}
function formatClock(){
  return formatMs(currentElapsedMs());
}
function updateTimerControl(){
  const running=start!==null;
  const label=running?"Pause timer":timerUsed?"Resume timer":"Start timer";
  if(timerIdleIcon)timerIdleIcon.toggleAttribute("hidden",running||timerUsed);
  if(timerPauseIcon)timerPauseIcon.toggleAttribute("hidden",!running);
  if(timerPlayIcon)timerPlayIcon.toggleAttribute("hidden",running||!timerUsed);
  timerDisplay.hidden=!timerUsed;
  timerReset.hidden=!timerUsed;
  timerControl.setAttribute("aria-label",label);
  timerControl.setAttribute("title",label);
  clock();
}
function startTimer(){
  if(start===null){timerUsed=true;start=performance.now();updateTimerControl();}
}
function pauseTimer(){
  if(start!==null){elapsed+=performance.now()-start;start=null;}
}
timerControl.onclick=()=>{
  if(start===null)startTimer();
  else{pauseTimer();updateTimerControl();}
};
function clock(){
  timerDisplay.textContent=formatClock();
}
function syncButtons(){
  const busy=Boolean(queue&&(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern"));
  undoBtn.disabled=busy||userUndo.length===0;
  solveBtn.disabled=busy||solved();
}
function status(label){
  statusEl.textContent=label;
  const formatted=String(moves).padStart(3,"0");
  movesEl.textContent=formatted;
  movesLiveEl.textContent=formatted;
  clock();
  syncButtons();
}

function triggerCelebrate(message){
  celebrateStart=performance.now();
  if(message)showToast(message);
}

function finishMove(axis,layer,n,{fromUndo=false, alreadyPulsed=false}={}){
  hideToast();
  if(!fromUndo){
    if(autoStartArmed&&start===null&&!solved()){
      autoStartArmed=false;
      startTimer();
    }
    moves++;
    userUndo.push({axis,layer,n:normalizeSteps(n)});
  }else{
    moves=Math.max(0,moves-1);
  }
  if(!alreadyPulsed){
    // Real continuous 3D cubie displacement handles waves automatically; keep subtle dip only if needed.
  }
  if(solved()){
    const solveMs=currentElapsedMs();
    const timeStr=formatMs(solveMs);
    const moveCount=moves;
    pauseTimer();updateTimerControl();
    moveStack=[];userUndo=[];autoStartArmed=false;
    const isBest=moveCount>0?recordSolve(solveMs,moveCount):false;
    status("Solved");
    const prefix=isBest?"New Best":"Solved";
    triggerCelebrate(`${prefix} · ${timeStr} · ${moveCount} ${moveCount===1?"move":"moves"}`);
  }else status("In play");
}

function flushSnap(){
  if(!snap)return;
  const s=snap;
  snap=null;turn=null;
  if(s.n){
    commit(s.axis,s.layer,s.n);
    triggerLandingWave(s.axis,s.layer,s.landingOmega||0,1);
    finishMove(s.axis,s.layer,s.n,{alreadyPulsed:Boolean(s.pulsed)});
  }else if(s.landingOmega>1.5){
    triggerLandingWave(s.axis,s.layer,s.landingOmega*.6,.65);
  }
}

function cancelQueue(){
  flushSnap();
  if(queue){queue=null;turn=null;}
  syncButtons();
}

function enqueueMoves(list, stepMs, {mode="shuffle", onDone=null, append=false}={}){
  if(append&&queue&&queue.mode===mode){
    queue.list.push(...list);
    return;
  }
  cancelQueue();
  if(!list.length){if(onDone)onDone();return;}
  queue={list:list.slice(), index:0, stepMs:reducedMotion.matches?16:stepMs, mode, started:performance.now(), pulsed:false, onDone};
  syncButtons();
}

function stepQueue(now){
  if(!queue)return;
  const item=queue.list[queue.index];
  const remaining=queue.list.length-queue.index;
  const speedBoost=queue.mode==="key"&&remaining>1?Math.max(.62,1-(remaining-1)*.16):1;
  const duration=queue.stepMs*speedBoost*(Math.abs(item.n)===2?1.32:1);
  const progress=Math.min(1,(now-queue.started)/duration);
  const eased=1-(1-progress)**4;
  turn={axis:item.axis,layer:item.layer,angle:item.n*quarter*eased};
  if(progress>=1){
    const record=queue.mode!=="solve";
    commit(item.axis,item.layer,item.n,record);
    const stepOmega=(Math.abs(item.n)*quarter)/Math.max(.03,duration*.001);
    const waveScale=(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern")?.48:.85;
    triggerLandingWave(item.axis,item.layer,stepOmega,waveScale);
    turn=null;
    if(queue.mode==="undo"){
      finishMove(item.axis,item.layer,item.n,{fromUndo:true,alreadyPulsed:true});
    }else if(queue.mode==="key"){
      finishMove(item.axis,item.layer,item.n,{alreadyPulsed:true});
    }
    queue.index++;
    queue.started=now;
    queue.pulsed=false;
    if(queue.index>=queue.list.length){
      const done=queue.onDone;
      queue=null;
      syncButtons();
      if(done)done();
    }
  }
}

function stepSnap(now){
  if(!snap)return;
  const p=Math.min(1,(now-snap.started)/snap.duration);
  const eased=1-(1-p)**4;
  snap.angle=snap.from+(snap.target-snap.from)*eased;
  turn=snap;
  if(p>=1)flushSnap();
}

function pointer(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
let coast=null;
function orbit(dx,dy){
  const length=Math.hypot(dx,dy);
  if(!length)return;
  const axis=[dy/length,dx/length,0];
  const angle=length*2.8/Math.min(width,height);
  basis=basis.map(v=>rotate(v,axis,angle));
}

// Single VSync loop: hover, dynamic underglow, light drift, zoom, Zen turntable, snaps, queues.
let lastFrame=performance.now();
function loop(now){
  const dt=Math.min(50,Math.max(1,now-lastFrame));
  lastFrame=now;
  const smooth=1-Math.exp(-dt/120);

  if(Math.abs(targetZoom-zoom)>.0005){
    zoom+=(targetZoom-zoom)*Math.min(1,dt/70);
    size=displayScale(width,height);
    if(window.studioWater)window.studioWater.sync();
  }

  lightShift[0]+=(lightTarget[0]-lightShift[0])*smooth;
  lightShift[1]+=(lightTarget[1]-lightShift[1])*smooth;
  if(window.studioWater)window.studioWater.setLightShift(lightShift[0],lightShift[1]);

  // Sample bottom underglow color periodically or during turns to avoid per-frame overhead
  if(turn||coast||zenMode||now-lastGlowSample>140){
    sampleBottomColor(targetGlow);
    lastGlowSample=now;
  }
  const glowSmooth=1-Math.exp(-dt/180);
  for(let i=0;i<3;i++)glowRgb[i]+=(targetGlow[i]-glowRgb[i])*glowSmooth;

  waveAmp*=Math.exp(-dt/1350);
  settleDip*=Math.exp(-dt/160);

  if(cameraReset){
    const p=Math.min(1,(now-cameraReset.start)/360);
    basis=slerpBasis(cameraReset.from,home,1-(1-p)**3);
    if(p>=1){basis=home;cameraReset=null;}
  }

  if(coast){
    const fade=Math.exp(-dt/105);
    orbit(coast.vx*105*(1-fade),coast.vy*105*(1-fade));
    coast.vx*=fade;coast.vy*=fade;
    if(Math.hypot(coast.vx,coast.vy)<.012)coast=null;
  }

  // Serene pedestal turntable spin in Zen showcase mode when idle
  if(zenMode&&!gesture&&!coast&&!cameraReset&&!reducedMotion.matches){
    const angle=dt*.000095;
    basis=basis.map(v=>rotate(v,FLOOR_NORMAL,angle));
  }

  if(snap)stepSnap(now);
  if(queue)stepQueue(now);

  if(!document.hidden){
    const phase=now*.00134;
    const breathCos=Math.cos(phase);
    // Exact nadir touch-down: sin(phase) == -1 (cos crosses from negative to >= 0).
    if(!reducedMotion.matches && lastBreathCos<0 && breathCos>=0 && Math.sin(phase)<-.5 && !turn && !queue){
      triggerHoverTouchRipple();
    }
    lastBreathCos=breathCos;
    const hover=computeHover(now);
    const ground=updateWaterPhysics(dt, hover);
    if(window.studioWater&&window.studioWater.step)window.studioWater.step(now, ground);
    render(false,now);
  }
  requestAnimationFrame(loop);
}

window.addEventListener("pointermove",e=>{
  if(reducedMotion.matches)return;
  lightTarget=[(e.clientX/Math.max(1,innerWidth))*2-1, (e.clientY/Math.max(1,innerHeight))*2-1];
},{passive:true});

canvas.addEventListener("wheel",e=>{
  e.preventDefault();
  targetZoom=Math.max(.76,Math.min(1.26,targetZoom*Math.exp(-e.deltaY*.0011)));
},{passive:false});

canvas.onpointerdown=e=>{
  if(gesture||e.button!==0)return;
  if(queue&&(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern"))return;
  // Interrupt any settling snap cleanly so back-to-back row turns never get dropped.
  flushSnap();
  if(queue)cancelQueue();
  hideToast();
  const pt=pointer(e);
  coast=null;cameraReset=null;
  if(studio)render(true);
  const face=faces.slice().reverse().find(f=>{rounded(f.outline,.16);return ctx.isPointInPath(pt[0]*canvas.width/width,pt[1]*canvas.height/height)});
  gesture={id:e.pointerId,pt,face,last:pt,time:e.timeStamp,vx:0,vy:0};canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  const g=gesture;if(!g||g.id!==e.pointerId)return;
  const pt=pointer(e),delta=add(pt,mul(g.pt,-1));
  if(!g.face){
    const dx=pt[0]-g.last[0],dy=pt[1]-g.last[1];
    const dt=Math.max(1,e.timeStamp-g.time),weight=1-Math.exp(-dt/28);
    orbit(dx,dy);
    g.vx+=(dx/dt-g.vx)*weight;g.vy+=(dy/dt-g.vy)*weight;
    g.last=pt;g.time=e.timeStamp;
  }else{
    if(!turn){
      const dist=Math.hypot(...delta);
      // Firm 6px dead zone + directional clarity check prevents accidental wrong-row locks.
      if(dist<6)return;
      const f=g.face,choices=units.map((axis,i)=>{
        if(Math.abs(dot(axis,f.normal))>.5)return null;
        const sample=add(f.center,mul(cross(axis,f.normal),.1));
        const vec=add(project(sample),mul(project(f.center),-1)),dir=mul(vec,1/Math.hypot(...vec));
        return {axis:i,layer:f.piece.pos[i],angle:0,omega:0,lastTime:g.time,dir,score:Math.abs(dot(dir,delta))};
      }).filter(Boolean).sort((a,b)=>b.score-a.score);
      if(choices.length>=2&&dist<15&&choices[0].score<choices[1].score*1.42)return;
      turn=choices[0];
    }
    const nextAngle=Math.max(-Math.PI,Math.min(Math.PI,dot(delta,turn.dir)/size*.83));
    const dtMs=Math.max(4,e.timeStamp-turn.lastTime);
    const instOmega=(nextAngle-turn.angle)/(dtMs*.001);
    const w=1-Math.exp(-dtMs/26);
    turn.omega+=(instOmega-turn.omega)*w;
    turn.angle=nextAngle;
    turn.lastTime=e.timeStamp;
  }
};
function release(e,cancel){
  if(!gesture||gesture.id!==e.pointerId)return;
  const g=gesture;gesture=null;
  if(!g.face && !cancel && e.timeStamp-g.time<70 && !reducedMotion.matches){
    const speed=Math.hypot(g.vx,g.vy);
    if(speed>.035){
      const limit=Math.min(1,1.4/speed)*Math.exp(-Math.max(0,e.timeStamp-g.time)/40);
      coast={vx:g.vx*limit,vy:g.vy*limit};
    }
  }
  if(!turn)return;
  const activeTurn=turn;
  const from=activeTurn.angle,sign=Math.sign(from);
  const n=cancel||Math.abs(from)<.13?0:sign*Math.max(1,Math.round(Math.abs(from)/quarter));
  const stale=Math.max(0,e.timeStamp-(activeTurn.lastTime||e.timeStamp));
  const releaseOmega=cancel?0:Math.abs(activeTurn.omega||0)*Math.exp(-stale/45);
  const snapDist=Math.abs(n*quarter-from);
  // Faster release -> snappier landing; careful slow placement near 90° -> gentle landing.
  const duration=Math.round(Math.max(82,Math.min(126,120-releaseOmega*2.4)));
  const snapOmega=snapDist/(duration*.001);
  const landingOmega=Math.max(releaseOmega*.85, snapOmega*.78);
  if(reducedMotion.matches){
    turn=null;
    if(n){
      commit(activeTurn.axis,activeTurn.layer,n);
      triggerLandingWave(activeTurn.axis,activeTurn.layer,landingOmega,1);
      finishMove(activeTurn.axis,activeTurn.layer,n,{alreadyPulsed:true});
    }
    return;
  }
  snap={
    axis:activeTurn.axis,
    layer:activeTurn.layer,
    from,
    angle:from,
    target:n*quarter,
    n,
    landingOmega,
    pulsed:true,
    started:performance.now(),
    duration
  };
  turn=snap;
}
canvas.onpointerup=e=>release(e,false);canvas.onpointercancel=e=>release(e,true);

function reset(smoothCam=true){
  cancelQueue();
  hideToast();
  coast=null;gesture=null;turn=null;
  const prevBasis=basis.map(v=>v.slice());
  fresh();
  initRestingWetness();
  if(smoothCam&&!reducedMotion.matches)cameraReset={from:prevBasis,start:performance.now()};
  else{cameraReset=null;basis=home;}
  targetZoom=1;
  moves=0;autoStartArmed=false;clearTimer();status("Solved");
}

document.querySelector("#reset").onclick=()=>reset(true);

document.querySelector("#shuffle").onclick=()=>{
  cancelQueue();
  hideToast();
  coast=null;gesture=null;turn=null;
  fresh();
  initRestingWetness();
  moves=0;clearTimer();autoStartArmed=true;
  status("Shuffling");
  const scramble=[];
  let last=-1;
  for(let i=0;i<18;i++){
    const axis=(last+1+Math.floor(Math.random()*(last<0?3:2)))%3;
    scramble.push({axis,layer:Math.random()<.5?-1:1,n:Math.random()<.5?-1:1});
    last=axis;
  }
  enqueueMoves(scramble, 74, {
    mode: "shuffle",
    onDone(){
      userUndo=[];
      status("Shuffled");
    }
  });
};

undoBtn.onclick=()=>{
  if(gesture)return;
  if(queue&&(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern"))return;
  flushSnap();
  if(!userUndo.length)return;
  const last=userUndo.pop();
  enqueueMoves([{axis:last.axis,layer:last.layer,n:-last.n}], 108, {mode:"undo"});
};

solveBtn.onclick=()=>{
  if(gesture)return;
  if(queue&&(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern"))return;
  flushSnap();
  if(solved()||!moveStack.length)return;
  hideToast();
  pauseTimer();updateTimerControl();
  const reverse=moveStack.slice().reverse().map(m=>({axis:m.axis,layer:m.layer,n:-m.n}));
  const stepMs=reverse.length>30?36:66;
  status("Solving");
  enqueueMoves(reverse, stepMs, {
    mode: "solve",
    onDone(){
      moveStack=[];userUndo=[];autoStartArmed=false;
      status("Solved");
      triggerCelebrate("Cube solved");
    }
  });
};

// Sculptural Pattern Gallery
const patternsMenu=document.querySelector("#patterns-menu");
document.querySelectorAll(".pattern-option").forEach(btn=>{
  btn.onclick=()=>{
    const def=PATTERNS[btn.dataset.pattern];
    if(!def)return;
    if(patternsMenu.matches(":popover-open"))patternsMenu.hidePopover();
    cancelQueue();
    hideToast();
    coast=null;gesture=null;turn=null;
    fresh();
    initRestingWetness();
    moves=0;clearTimer();autoStartArmed=true;
    status(def.label);
    const seq=parseAlgorithm(def.alg);
    enqueueMoves(seq, def.stepMs, {
      mode: "pattern",
      onDone(){
        userUndo=[];
        status(def.label);
        showToast(def.label);
      }
    });
  };
});

// Zen / Showcase Mode
function setZen(on){
  zenMode=Boolean(on);
  document.documentElement.classList.toggle("zen", zenMode);
  zenExit.hidden=!zenMode;
  if(zenMode){
    for(const el of document.querySelectorAll("[popover]")){
      if(el.matches(":popover-open"))el.hidePopover();
    }
  }
}
zenToggle.onclick=()=>setZen(true);
zenExit.onclick=()=>setZen(false);

// Studio Finish switcher
const finishLabel=document.querySelector("#finish-label");
const finishMenu=document.querySelector("#finish-menu");
const finishOptions=[...document.querySelectorAll(".finish-option")];
function applyTheme(key){
  if(!THEMES[key])return;
  themeKey=key;
  const t=THEMES[key];
  document.documentElement.dataset.theme=key;
  colors=t.colors;
  colorRgb=colors.map(pair=>pair.map(hexToRgb));
  atlas=makeStickerAtlas(colors);
  if(studio){
    studio.setAtlas(atlas);
    studio.setTheme(t.cube);
  }
  const waterPalette={...t.water, key:t.cube.key, rim:t.cube.rim};
  if(window.studioWater)window.studioWater.setTheme(waterPalette);
  else window.initialWaterTheme=waterPalette;
  finishLabel.textContent=t.label;
  finishOptions.forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.theme===key)));
  try{localStorage.setItem("cubeStudio.theme",key);}catch{}
}
finishOptions.forEach(btn=>{
  btn.onclick=()=>{
    applyTheme(btn.dataset.theme);
    if(finishMenu.matches(":popover-open"))finishMenu.hidePopover();
  };
});

// Keyboard shortcuts: R/L/U/D/F/B (+Shift), Cmd/Ctrl+Z undo, Space timer, H Zen mode
window.addEventListener("keydown",e=>{
  if(e.target.closest("input,textarea,select"))return;
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="z"){
    e.preventDefault();
    undoBtn.click();
    return;
  }
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==="Escape"&&zenMode){
    e.preventDefault();
    setZen(false);
    return;
  }
  if(e.key.toLowerCase()==="h"){
    e.preventDefault();
    setZen(!zenMode);
    return;
  }
  if(e.code==="Space"){
    if(document.activeElement&&document.activeElement.tagName==="BUTTON")return;
    e.preventDefault();
    timerControl.click();
    return;
  }
  if(gesture)return;
  if(queue&&(queue.mode==="shuffle"||queue.mode==="solve"||queue.mode==="pattern"))return;
  const idx="LRDUBF".indexOf(e.key.toUpperCase());
  if(idx<0)return;
  e.preventDefault();
  flushSnap();
  const side=idx%2?1:-1;
  const dir=e.shiftKey?1:-1;
  enqueueMoves([{axis:Math.floor(idx/2),layer:side,n:side*dir}], 105, {mode:"key", append:true});
});

fresh();
// Balanced, high-contrast opening layout featuring crisp white, crimson red, and blue alongside warm accents.
const openingAlgorithm="D L' U B' D' B2 L' F2 R2 F U R' U R U B2";
for(const m of parseAlgorithm(openingAlgorithm)){
  commit(m.axis,m.layer,m.n,true);
}
initRestingWetness();
applyTheme(themeKey);
glowRgb=sampleBottomColor();
status("Shuffled");
resize();
new ResizeObserver(resize).observe(canvas);
setInterval(clock,250);
requestAnimationFrame(loop);
