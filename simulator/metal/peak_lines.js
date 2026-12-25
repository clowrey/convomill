// Second pass over the visible surface. A convex crest is where the two
// projected normals turn away from each other, unlike the bottom of a trough.
// Use neighbour samples instead of dFdx on 2x2 quads to avoid broken lines.
const VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(2.0*p-1.0,0.0,1.0);
}`;
const FS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uImage, uSlope, uDepth;
out vec4 color;
vec3 slopeAt(ivec2 p) {
#ifdef FLOAT_PEAKS
  uint w = uint(texelFetch(uImage,p,0).a);
  return vec3(w&255u,(w>>8u)&255u,(w>>16u)&63u)/vec3(255.0,255.0,63.0);
#else
  return texelFetch(uSlope,p,0).xyz;
#endif
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uImage,p,0);
  gl_FragDepth = texelFetch(uDepth,p,0).r;
  if (gl_FragDepth >= 1.0) discard;
#ifdef FLOAT_PEAKS
  base.a = (floor(base.a/4194304.0)+1.0)*0.25;
#endif
  vec3 n = slopeAt(p);
  if (n.z == 0.0) { color = base; return; }
  ivec2 limit = textureSize(uImage,0)-1;
  vec3 r = slopeAt(min(limit,p+ivec2(1,0)));
  vec3 t = slopeAt(min(limit,p+ivec2(0,1)));
  vec3 l = slopeAt(max(ivec2(0),p-ivec2(1,0)));
  vec3 b = slopeAt(max(ivec2(0),p-ivec2(0,1)));
  vec2 tr = slopeAt(min(limit,p+ivec2(1,1))).xy;
  vec2 bl = slopeAt(max(ivec2(0),p-ivec2(1,1))).xy;
  vec2 tl = slopeAt(clamp(p+ivec2(-1,1),ivec2(0),limit)).xy;
  vec2 br = slopeAt(clamp(p+ivec2(1,-1),ivec2(0),limit)).xy;
  float dx = (2.0*(r.x-l.x)+tr.x+br.x-tl.x-bl.x)*min(l.z,r.z);
  float dy = (2.0*(t.y-b.y)+tr.y+tl.y-br.y-bl.y)*min(b.z,t.z);
  float ridge = smoothstep(0.01,0.09,length(max(vec2(dx,dy),0.0))*0.25*n.z);
  color = vec4(base.rgb*(1.0-0.34*ridge),base.a);
}`;

export function createPeakLines(gl,link,floatPeaks) {
  const program = link(VS,floatPeaks ? FS.replace('#version 300 es','#version 300 es\n#define FLOAT_PEAKS') : FS);
  const names = floatPeaks ? ['uImage','uDepth'] : ['uImage','uSlope','uDepth'];
  const locations = names.map(name=>gl.getUniformLocation(program,name));
  const fb = gl.createFramebuffer();
  let w = 0, h = 0, textures = [];
  function begin(width,height) {
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    if (width !== w || height !== h) {
      w = width;
      h = height;
      for (const texture of textures) gl.deleteTexture(texture);
      gl.activeTexture(gl.TEXTURE1);
      const formats = floatPeaks ? [gl.RGBA32F] : [gl.RGBA8,gl.RGBA8];
      textures = [...formats,gl.DEPTH_COMPONENT24].map((type,i) => {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texStorage2D(gl.TEXTURE_2D,1,type,w,h);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        const target = i === formats.length ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0+i;
        gl.framebufferTexture2D(gl.FRAMEBUFFER,target,gl.TEXTURE_2D,texture,0);
        return texture;
      });
      gl.bindTexture(gl.TEXTURE_2D,null);
      gl.drawBuffers(formats.map((_,i)=>gl.COLOR_ATTACHMENT0+i));
    }
    gl.colorMask(true,true,true,true);
    gl.clearBufferfv(gl.COLOR,0,[0,0,0,0]);
    if (!floatPeaks) gl.clearBufferfv(gl.COLOR,1,[0,0,0,0]);
    gl.clearBufferfv(gl.DEPTH,0,[1]);
  }
  function composite() {
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.useProgram(program);
    textures.forEach((texture,i)=>{
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.uniform1i(locations[i],i);
    });
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(true,true,true,false);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  return { begin, composite };
}
