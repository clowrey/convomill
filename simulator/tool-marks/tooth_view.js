import { PASSES, wallModel, wallPasses, curvature } from './tooth_cut.js';

// Orthographic relief of the unrolled wall. All heights reaching this
// renderer are real residuals divided by the predicted central cusp height.
function surfaceRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  function shader(type, text) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  shader(gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec4 pos;
    uniform bool section;
    out vec3 wall;
    flat out float material;
    void main() {
      material = pos.w;
      wall = vec3(8.0*pos.x, 2.5*pos.y, 0.23*pos.z);
      float x = 0.045 + 0.8*pos.x + 0.11*pos.y;
      float y = 0.19 + 0.385*pos.y + pos.z*0.12;
      if (section) { x = 0.045 + 0.91*pos.x; y = 0.27 + 0.205*pos.z; }
      // The contact marker stays visible even behind the uncut lip.
      float depth = material == 2.0 ? -0.97 : material == 5.0 ? -0.95 : 0.8*pos.y-0.08*pos.z-0.3;
      gl_Position = vec4(2.0*x-1.0, 2.0*y-1.0, depth, 1.0);
    }`);
  shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    in vec3 wall;
    flat in float material;
    out vec4 color;
    void main() {
      vec3 n = normalize(cross(dFdx(wall),dFdy(wall)));
      float light = max(dot(n,normalize(vec3(-0.83,-0.3,0.62))),0.0);
      float shine = pow(max(dot(n,normalize(vec3(-0.26,-0.05,1.0))),0.0),32.0);
      vec3 steel = vec3(0.59,0.72,0.85)*(0.36 + 0.64*light) + vec3(0.32*shine);
      // A moving cut splits adjacent rows at different columns. Shade the
      // temporary steep face uniformly to avoid alternating triangle glints.
      if (abs(n.z) < 0.24) steel = vec3(0.26,0.36,0.48)*(0.75+0.4*wall.z);
      if (wall.z >= 0.6899) steel = vec3(0.28,0.35,0.43);
      if (material == 1.0) steel = vec3(0.16,0.28,0.39)*(0.76+0.34*wall.z);
      if (material == 2.0) steel = vec3(1.0,0.72,0.18);
      if (material == 3.0) steel = vec3(0.52,0.88,1.0);
      if (material == 4.0) steel = vec3(0.105,0.19,0.26);
      if (material == 5.0) steel = vec3(0.89,0.54,0.98);
      color = vec4(steel,1.0);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const sectionLoc = gl.getUniformLocation(program,'section');
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
  let buffer;
  return (model, time, section, pin) => {
    const dpr = Math.min(devicePixelRatio,2);
    const w = Math.round(canvas.clientWidth*dpr), h = Math.round(canvas.clientHeight*dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const { rows, columns } = model;
    const crest = section && pin ? Math.max(model.crest,pin.crest) : model.crest;
    const { stock, contact } = model.sample(time);
    const size = 8*(columns*(rows+2) + 4*rows + 8);
    if (!buffer || buffer.length < size) buffer = new Float32Array(size);
    let at = 0;
    function vertex(x,y,z,m) {
      buffer[at++] = x; buffer[at++] = y; buffer[at++] = z; buffer[at++] = m;
    }
    gl.viewport(0,0,w,h);
    gl.uniform1i(sectionLoc,section);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const ranges = [];
    let start = 0;
    function strip() {
      if (at-start >= 16) ranges.push(start/4, (at-start)/4);
      start = at;
    }
    if (!section) {
      for (let j = 0; j < rows-1; j++) {
        for (let i = 0; i < columns; i++) {
          const x = i/(columns-1);
          vertex(x,j/(rows-1),stock[j*columns+i]/crest,0);
          vertex(x,(j+1)/(rows-1),stock[(j+1)*columns+i]/crest,0);
        }
        strip();
      }
      for (let j = 0; j < rows; j++) {
        vertex(0,j/(rows-1),-1.2,4);
        vertex(0,j/(rows-1),stock[j*columns]/crest,4);
      }
      strip();
    }
    const front = section ? (rows-1)/2 : 0;
    for (const face of [1,3]) {
      for (let i = 0; i < columns; i++) {
        const x = i/(columns-1), z = stock[front*columns+i]/crest;
        vertex(x,0,face === 1 ? -1.2 : z-0.015,face);
        vertex(x,0,face === 1 ? z-0.015 : z+0.005,face);
      }
      strip();
    }
    // Gold follows just the part of the helical lip removing stock.
    if (section) {
      // Compare both profiles on the same horizontal and vertical scales.
      // Equal teeth make the steady section periodic over one pitch.
      if (pin) {
        const steps = Math.min(4096,Math.max(columns, Math.ceil(64*model.width/pin.pitch)));
        for (let i = 0; i <= steps; i++) {
          const x = i/steps;
          const f = ((x*model.width/pin.pitch)%1)*(pin.curve.length-1);
          const j = Math.floor(f);
          const z = (pin.curve[j] + (pin.curve[j+1]-pin.curve[j])*(f-j))/crest;
          vertex(x,0,z-0.014,5);
          vertex(x,0,z+0.014,5);
        }
        strip();
      }
      const x = contact[2*front], z = contact[2*front+1]/crest;
      if (Number.isFinite(x)) {
        vertex(x,0,z,2); vertex(x-0.009,0,z+0.21,2); vertex(x+0.009,0,z+0.21,2);
        vertex(x-0.009,0,3.45,2); vertex(x+0.009,0,3.45,2);
        strip();
      }
    } else {
      for (let j = 0; j < rows; j++) {
        const x = contact[2*j], z = contact[2*j+1]/crest;
        if (!Number.isFinite(x)) { strip(); continue; }
        vertex(x-0.003,j/(rows-1),z,2);
        vertex(x+0.003,j/(rows-1),z+0.055,2);
      }
      strip();
    }
    gl.bufferData(gl.ARRAY_BUFFER,buffer.subarray(0,at),gl.DYNAMIC_DRAW);
    for (let i = 0; i < ranges.length; i+=2) gl.drawArrays(gl.TRIANGLE_STRIP,ranges[i],ranges[i+1]);
  };
}

export function createToothView(currentCut, helix, changed) {
  const el = key => document.getElementById('tooth-'+key);
  const canvas = el('canvas'), play = el('play'), step = el('step'), pass = el('pass');
  const slider = el('time'), section = el('section'), height = el('height'), side = el('side');
  let render, model, running = false, flat = false, frame = 0, last = 0, time = 3.45;
  let src, tool, passes = [], selected = null, pin = null;
  const um = v => Number((v*25400).toPrecision(4));
  function draw() {
    if (!model || el('view').hidden) return;
    render(model,time,flat,pin);
    slider.value = String(Math.round(time*1000));
    slider.style.setProperty('--f',slider.value/slider.max);
    el('number').textContent = time >= PASSES ? 'DONE' : 'CUT ' + Math.ceil(time) + '/' + PASSES;
  }
  function tick(now) {
    if (last) time += Math.min(100,now-last)/1400;
    if (time > PASSES+1.1) time = 0;
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function run(on) {
    cancelAnimationFrame(frame);
    running = on && !!model;
    play.textContent = running ? 'PAUSE' : 'PLAY';
    last = 0;
    if (running) frame = requestAnimationFrame(tick);
  }
  function rebuild() {
    selected = passes[+pass.value];
    const cut = selected && currentCut(selected);
    if (!render) render = surfaceRenderer(canvas);
    model = render && wallModel(src, selected, cut, +side.value, +height.value, helix);
    const error = el('error');
    error.hidden = !!model;
    canvas.hidden = !model;
    for (const control of [play,step,slider,section,el('pin')]) control.disabled = !model;
    pass.disabled = !passes.length;
    if (!model) {
      error.textContent = !render ? 'Wall view needs WebGL2.' : !selected ?
        'Choose a tool with a level side cut below the stock top and a programmed feed and RPM.' :
        'No regular sidewall here. Check tool shape, wall side, chip load and cut height.';
      el('stats').textContent = '';
      el('number').textContent = '';
      run(false);
      return;
    }
    el('stats').textContent = 'PITCH ' + um(model.pitch) + ' µm   ·   CUSP ' + um(model.crest) +
      ' µm   ·   Z +' + model.height.toFixed(4) + ' in';
    el('stats').title = 'Centre section above the tip. Axial band ' + um(model.span) +
      ' µm. Initial radial allowance ' + um(model.allowance) + ' µm. Ideal equal teeth, ' + helix + '° helix.';
    time = Math.min(time, PASSES);
    draw();
  }
  slider.max = String(PASSES*1000);
  slider.oninput = () => { run(false); time = +slider.value/1000; draw(); };
  play.onclick = () => { if (!running && time >= PASSES) time=0; run(!running); };
  step.onclick = () => { run(false); time = time >= PASSES ? 0 : Math.floor(time)+1; draw(); };
  function setSection(value) {
    flat = value;
    section.textContent = flat ? '3D WALL' : 'SECTION';
    el('ref').hidden = !pin || !flat;
    draw();
  }
  section.onclick = () => setSection(!flat);
  function clearPin() {
    pin = null;
    el('pin').textContent = 'PIN PROFILE';
    el('ref').hidden = true;
  }
  el('pin').onclick = () => {
    if (pin) { clearPin(); draw(); return; }
    const { columns, rows, pitch, crest } = model;
    const start = (rows-1)/2*columns;
    const curve = model.sample(PASSES).stock.slice(start, start+(columns-1)/(PASSES-1)+1);
    pin = { pitch, crest, curve };
    el('pin').textContent = 'UNPIN';
    el('ref').textContent = 'Pinned ' + um(pitch) + ' / ' + um(crest) + ' µm';
    run(false);
    time = PASSES;
    setSection(true);
  };
  side.onchange = height.onchange = rebuild;
  pass.onchange = () => { rebuild(); changed(); };
  new ResizeObserver(draw).observe(canvas);
  return {
    get selected() { return selected; },
    close() {
      run(false); clearPin(); selected = null; model = null; src = null; passes = [];
      time = 3.45;
      setSection(false);
    },
    show(source, toolNumber, live) {
      if (source !== src || tool !== toolNumber) {
        src = source;
        tool = toolNumber;
        passes = wallPasses(src,tool);
        pass.replaceChildren();
        let best = 0;
        passes.forEach((s,i) => {
          const k = curvature(s);
          const name = (k ? (k>0?'CCW':'CW') + ' R' + Number(Math.abs(1/k).toFixed(4)) : 'LINE') +
            ' Z' + Number(s.start[2].toFixed(4));
          pass.add(new Option(name + ' F' + s.feed_ipm + ' S' + s.rpm,String(i)));
          if (s.start[2] < passes[best].start[2]) best = i;
        });
        const match = live && passes.findIndex(s => s.tool === live.tool && s.start[2] === live.start[2] &&
          s.feed_ipm === live.feed_ipm && s.rpm === live.rpm && Math.abs(curvature(s)-curvature(live)) < 1e-8);
        pass.value = String(match >= 0 && match != null ? match : best);
      }
      rebuild();
    },
    run,
  };
}
