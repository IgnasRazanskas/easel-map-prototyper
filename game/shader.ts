/**
 * What the engine calls to get the color of a pixel, in both of its shader languages. They have to stay the
 * same, line by line. Everything is measured in metres of the world:
 *
 * - `across` and `up` are the directions on the surface in which numbers are read. Flat sides have their
 *   own, so that a metre is a metre on turned walls and on slopes too. Round sides would twist them, so
 *   those take the nearest axis.
 * - Lines are as thin as asked for, but never thinner than a pixel. They get fainter instead, or they would
 *   flicker far away (“The Best Darn Grid Shader”, Ben Golus).
 * - Numbers have seven segments, like those of a clock, so they are sharp from near and need no image.
 */
export const GLSL = /* glsl */ `
uniform vec3 material_diffuse;
uniform vec4 prototype_look;

float prototypeLines(vec2 place, vec2 pixel, float thickness) {
  vec2 width = clamp(pixel, vec2(thickness), vec2(max(thickness, 0.5)));
  vec2 soft = max(pixel, vec2(1e-6)) * 1.5;
  vec2 away = 1.0 - abs(fract(place) * 2.0 - 1.0);
  vec2 line = 1.0 - smoothstep(width - soft, width + soft, away);
  line *= clamp(thickness / width, 0.0, 1.0);
  line = mix(line, vec2(thickness), clamp(pixel * 2.0 - 1.0, 0.0, 1.0));
  return mix(line.x, 1.0, line.y);
}

float prototypeStroke(vec2 point, vec2 start, vec2 end) {
  vec2 along = end - start;
  vec2 offset = point - start;
  return length(offset - along * clamp(dot(offset, along) / dot(along, along), 0.0, 1.0));
}

float prototypeDigit(vec2 point, int digit) {
  int segments[11] = int[11](63, 6, 91, 79, 102, 109, 125, 7, 127, 111, 64);
  int on = segments[digit];
  float away = 1.0;
  if ((on & 1) != 0) away = min(away, prototypeStroke(point, vec2(0.0, 0.14), vec2(0.07, 0.14)));
  if ((on & 2) != 0) away = min(away, prototypeStroke(point, vec2(0.07, 0.07), vec2(0.07, 0.14)));
  if ((on & 4) != 0) away = min(away, prototypeStroke(point, vec2(0.07, 0.0), vec2(0.07, 0.07)));
  if ((on & 8) != 0) away = min(away, prototypeStroke(point, vec2(0.0, 0.0), vec2(0.07, 0.0)));
  if ((on & 16) != 0) away = min(away, prototypeStroke(point, vec2(0.0, 0.0), vec2(0.0, 0.07)));
  if ((on & 32) != 0) away = min(away, prototypeStroke(point, vec2(0.0, 0.07), vec2(0.0, 0.14)));
  if ((on & 64) != 0) away = min(away, prototypeStroke(point, vec2(0.0, 0.07), vec2(0.07, 0.07)));
  return away;
}

float prototypeNumber(vec2 place, float pixel) {
  vec2 point = fract(place) - vec2(0.08, 0.08);
  if (point.x < -0.02 || point.y < -0.02 || point.y > 0.16) return 0.0;
  int value = int(floor(place.y));
  int size = abs(value);
  int count = size > 99 ? 3 : (size > 9 ? 2 : 1);
  int first = value < 0 ? 1 : 0;
  int index = int(floor((point.x + 0.02) / 0.11));
  if (index >= count + first) return 0.0;
  int digit = 10;
  if (index >= first) {
    int right = count + first - 1 - index;
    digit = (right == 2 ? size / 100 : (right == 1 ? size / 10 : size)) % 10;
  }
  float away = prototypeDigit(point - vec2(float(index) * 0.11, 0.0), digit);
  float soft = max(pixel, 1e-6);
  return (1.0 - smoothstep(0.01 - soft, 0.01 + soft, away)) * clamp(0.04 / soft, 0.0, 1.0);
}

void getAlbedo() {
  dAlbedo = material_diffuse.rgb;
  #ifdef LIT_NEEDS_NORMAL
    vec3 normal = dVertexNormalW;
    vec3 stepX = dFdx(vPositionW);
    vec3 stepY = dFdy(vPositionW);
    float bend = length(dFdx(normal)) + length(dFdy(normal));
    bool isRound = bend > 0.01 * (length(stepX) + length(stepY));
    bool isLevel = abs(normal.y) > (isRound ? 0.7 : 0.999);

    vec3 across = vec3(1.0, 0.0, 0.0);
    vec3 up = vec3(0.0, 0.0, -1.0);
    if (!isLevel && isRound) {
      bool isAlongX = abs(normal.x) > abs(normal.z);
      across = isAlongX ? vec3(0.0, 0.0, normal.x > 0.0 ? -1.0 : 1.0) : vec3(normal.z > 0.0 ? 1.0 : -1.0, 0.0, 0.0);
      up = vec3(0.0, 1.0, 0.0);
    } else if (!isLevel) {
      across = normalize(vec3(normal.z, 0.0, -normal.x));
      up = cross(normal, across);
    }
    vec2 place = vec2(dot(vPositionW, across), dot(vPositionW, up));
    vec2 pixel = vec2(
      length(vec2(dot(stepX, across), dot(stepY, across))),
      length(vec2(dot(stepX, up), dot(stepY, up)))
    );

    vec3 part = normal * normal;
    vec3 side = mix(vec3(0.7), vec3(1.0), step(vec3(0.0), normal));
    vec3 tint = part.x * side.x * vec3(1.0, 0.25, 0.22) + part.y * side.y * vec3(0.35, 0.9, 0.3) + part.z * side.z * vec3(0.22, 0.42, 1.0);
    dAlbedo *= mix(vec3(1.0), tint, prototype_look.z);

    float thin = prototypeLines(place * 4.0, pixel * 4.0, 0.03);
    float thick = prototypeLines(place, pixel, 0.025);
    dAlbedo *= 1.0 - prototype_look.x * max(thin * 0.22, thick * 0.6);
    if (prototype_look.y > 0.5 && abs(normal.y) < 0.1) {
      dAlbedo *= 1.0 - 0.7 * prototypeNumber(place, max(pixel.x, pixel.y));
    }
  #endif
}
`;

export const WGSL = /* wgsl */ `
uniform material_diffuse: vec3f;
uniform prototype_look: vec4f;

fn prototypeLines(place: vec2f, pixel: vec2f, thickness: f32) -> f32 {
  let width = clamp(pixel, vec2f(thickness), vec2f(max(thickness, 0.5)));
  let soft = max(pixel, vec2f(1e-6)) * 1.5;
  let away = 1.0 - abs(fract(place) * 2.0 - 1.0);
  var line = 1.0 - smoothstep(width - soft, width + soft, away);
  line = line * clamp(thickness / width, vec2f(0.0), vec2f(1.0));
  line = mix(line, vec2f(thickness), clamp(pixel * 2.0 - 1.0, vec2f(0.0), vec2f(1.0)));
  return mix(line.x, 1.0, line.y);
}

fn prototypeStroke(point: vec2f, start: vec2f, end: vec2f) -> f32 {
  let along = end - start;
  let offset = point - start;
  return length(offset - along * clamp(dot(offset, along) / dot(along, along), 0.0, 1.0));
}

fn prototypeDigit(point: vec2f, digit: i32) -> f32 {
  var segments = array<i32, 11>(63, 6, 91, 79, 102, 109, 125, 7, 127, 111, 64);
  let on = segments[digit];
  var away = 1.0;
  if ((on & 1) != 0) { away = min(away, prototypeStroke(point, vec2f(0.0, 0.14), vec2f(0.07, 0.14))); }
  if ((on & 2) != 0) { away = min(away, prototypeStroke(point, vec2f(0.07, 0.07), vec2f(0.07, 0.14))); }
  if ((on & 4) != 0) { away = min(away, prototypeStroke(point, vec2f(0.07, 0.0), vec2f(0.07, 0.07))); }
  if ((on & 8) != 0) { away = min(away, prototypeStroke(point, vec2f(0.0, 0.0), vec2f(0.07, 0.0))); }
  if ((on & 16) != 0) { away = min(away, prototypeStroke(point, vec2f(0.0, 0.0), vec2f(0.0, 0.07))); }
  if ((on & 32) != 0) { away = min(away, prototypeStroke(point, vec2f(0.0, 0.07), vec2f(0.0, 0.14))); }
  if ((on & 64) != 0) { away = min(away, prototypeStroke(point, vec2f(0.0, 0.07), vec2f(0.07, 0.07))); }
  return away;
}

fn prototypeNumber(place: vec2f, pixel: f32) -> f32 {
  let point = fract(place) - vec2f(0.08, 0.08);
  if (point.x < -0.02 || point.y < -0.02 || point.y > 0.16) { return 0.0; }
  let value = i32(floor(place.y));
  let size = abs(value);
  let count = select(select(1, 2, size > 9), 3, size > 99);
  let first = select(0, 1, value < 0);
  let index = i32(floor((point.x + 0.02) / 0.11));
  if (index >= count + first) { return 0.0; }
  var digit = 10;
  if (index >= first) {
    let right = count + first - 1 - index;
    digit = select(select(size, size / 10, right == 1), size / 100, right == 2) % 10;
  }
  let away = prototypeDigit(point - vec2f(f32(index) * 0.11, 0.0), digit);
  let soft = max(pixel, 1e-6);
  return (1.0 - smoothstep(0.01 - soft, 0.01 + soft, away)) * clamp(0.04 / soft, 0.0, 1.0);
}

fn getAlbedo() {
  dAlbedo = uniform.material_diffuse.rgb;
  #ifdef LIT_NEEDS_NORMAL
    let normal = dVertexNormalW;
    let stepX = dpdx(vPositionW);
    let stepY = dpdy(vPositionW);
    let bend = length(dpdx(normal)) + length(dpdy(normal));
    let isRound = bend > 0.01 * (length(stepX) + length(stepY));
    let isLevel = abs(normal.y) > select(0.999, 0.7, isRound);

    var across = vec3f(1.0, 0.0, 0.0);
    var up = vec3f(0.0, 0.0, -1.0);
    if (!isLevel && isRound) {
      let isAlongX = abs(normal.x) > abs(normal.z);
      across = select(vec3f(select(-1.0, 1.0, normal.z > 0.0), 0.0, 0.0), vec3f(0.0, 0.0, select(1.0, -1.0, normal.x > 0.0)), isAlongX);
      up = vec3f(0.0, 1.0, 0.0);
    } else if (!isLevel) {
      across = normalize(vec3f(normal.z, 0.0, -normal.x));
      up = cross(normal, across);
    }
    let place = vec2f(dot(vPositionW, across), dot(vPositionW, up));
    let pixel = vec2f(
      length(vec2f(dot(stepX, across), dot(stepY, across))),
      length(vec2f(dot(stepX, up), dot(stepY, up)))
    );

    let part = normal * normal;
    let side = mix(vec3f(0.7), vec3f(1.0), step(vec3f(0.0), normal));
    let tint = part.x * side.x * vec3f(1.0, 0.25, 0.22) + part.y * side.y * vec3f(0.35, 0.9, 0.3) + part.z * side.z * vec3f(0.22, 0.42, 1.0);
    dAlbedo = dAlbedo * mix(vec3f(1.0), tint, uniform.prototype_look.z);

    let thin = prototypeLines(place * 4.0, pixel * 4.0, 0.03);
    let thick = prototypeLines(place, pixel, 0.025);
    dAlbedo = dAlbedo * (1.0 - uniform.prototype_look.x * max(thin * 0.22, thick * 0.6));
    if (uniform.prototype_look.y > 0.5 && abs(normal.y) < 0.1) {
      dAlbedo = dAlbedo * (1.0 - 0.7 * prototypeNumber(place, max(pixel.x, pixel.y)));
    }
  #endif
}
`;
