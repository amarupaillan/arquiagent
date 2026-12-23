import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/**
 * Draws the live view with the corners and the underside of things a little darker, as they are in
 * a real room: without it, pieces float over the floor. The rest is AgX and nothing more.
 */
export class Film {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly light: THREE.WebGLRenderTarget;
  private readonly corners: THREE.WebGLRenderTarget;
  private readonly soft: THREE.WebGLRenderTarget;
  private readonly find: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly print: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.light = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.light.depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    const plain = { depthBuffer: false, format: THREE.RedFormat };
    this.corners = new THREE.WebGLRenderTarget(4, 4, plain);
    this.soft = new THREE.WebGLRenderTarget(4, 4, plain);
    const depth = { value: this.light.depthTexture };
    const inverse = { value: new THREE.Matrix4() };
    const projection = { value: new THREE.Matrix4() };
    this.find = pass(FIND, { depth, inverse, projection });
    this.blur = pass(BLUR, { depth, inverse, corners: { value: this.corners.texture } });
    this.print = pass(PRINT, {
      light: { value: this.light.texture },
      corners: { value: this.soft.texture },
    });
  }

  setSize(width: number, height: number, ratio: number): void {
    const [w, h] = [
      Math.max(1, Math.round(width * ratio)),
      Math.max(1, Math.round(height * ratio)),
    ];
    this.light.setSize(w, h);
    const half = [Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))] as const;
    this.corners.setSize(...half);
    this.soft.setSize(...half);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const { renderer } = this;
    renderer.setRenderTarget(this.light);
    renderer.render(scene, camera);
    this.find.uniforms["inverse"]?.value.copy(camera.projectionMatrixInverse);
    this.find.uniforms["projection"]?.value.copy(camera.projectionMatrix);
    this.blur.uniforms["inverse"]?.value.copy(camera.projectionMatrixInverse);
    this.draw(this.find, this.corners);
    this.draw(this.blur, this.soft);
    this.draw(this.print, null);
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(to);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  dispose(): void {
    this.light.depthTexture?.dispose();
    for (const target of [this.light, this.corners, this.soft]) target.dispose();
    for (const material of [this.find, this.blur, this.print]) material.dispose();
    this.quad.dispose();
  }
}

const pass = (
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader:
      "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });

const PLACE = /* glsl */ `
  varying vec2 at;
  uniform highp sampler2D depth;
  uniform mat4 inverse;
  vec3 placeOf(vec2 uv) {
    vec4 p = inverse * vec4(vec3(uv, texture2D(depth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }`;

/** For each point, how much of what is around it is closed by something near. */
const FIND = /* glsl */ `
  ${PLACE}
  uniform mat4 projection;
  const int RAYS = 20;
  const float REACH = 0.5;
  void main() {
    if (texture2D(depth, at).r >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec2 px = 1.0 / vec2(textureSize(depth, 0));
    // This picture is half as big: its points fall right between two of the depth, and which one is
    // read changes from one to the next. In the middle of one of them, a flat ceiling has no stripes.
    vec2 here = (floor(at / px + 0.25) + 0.5) * px;
    vec3 p = placeOf(here);
    // The side of the point with the smaller step: across an edge the other one belongs to something else.
    vec3 r = placeOf(here + vec2(px.x, 0.0)) - p, l = p - placeOf(here - vec2(px.x, 0.0));
    vec3 u = placeOf(here + vec2(0.0, px.y)) - p, d = p - placeOf(here - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    vec3 side = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
    vec3 other = cross(n, side);
    float turn = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float closed = 0.0;
    for (int i = 0; i < RAYS; i++) {
      float k = (float(i) + 0.5) / float(RAYS);
      float a = turn + float(i) * 2.3999632;
      float flat_ = sqrt(k);
      vec3 way = side * cos(a) * flat_ + other * sin(a) * flat_ + n * sqrt(1.0 - k);
      float far = REACH * mix(0.08, 1.0, fract(float(i) * 0.618034 + turn));
      vec3 q = p + n * 0.012 + way * far;
      vec4 s = projection * vec4(q, 1.0);
      vec2 uv = s.xy / s.w * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      float gap = placeOf(uv).z - q.z;
      closed += step(0.004, gap) * smoothstep(1.0, 0.0, gap / (REACH * 1.6));
    }
    gl_FragColor = vec4(1.0 - closed / float(RAYS));
  }`;

/** Takes the grain away without crossing from one thing to another. */
const BLUR = /* glsl */ `
  ${PLACE}
  uniform sampler2D corners;
  void main() {
    vec2 px = 1.0 / vec2(textureSize(corners, 0));
    float here = placeOf(at).z;
    float sum = 0.0, all = 0.0;
    for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
      vec2 uv = at + vec2(float(x), float(y)) * px;
      float w = exp(-abs(placeOf(uv).z - here) * 14.0 / max(0.4, -here * 0.35));
      sum += texture2D(corners, uv).r * w;
      all += w;
    }
    gl_FragColor = vec4(sum / all);
  }`;

const PRINT = /* glsl */ `
  varying vec2 at;
  uniform sampler2D light;
  uniform sampler2D corners;
  void main() {
    float open = texture2D(corners, at).r;
    gl_FragColor = vec4(texture2D(light, at).rgb * mix(0.1, 1.0, open), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
