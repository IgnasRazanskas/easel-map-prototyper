/**
 * What the engine calls to get the color of a pixel, in both of its shader languages. They have to stay the
 * same, line by line. Places are in the world, and measured in squares of the grid:
 *
 * - `across` and `up` are the directions on the surface in which numbers are read. Flat sides have their
 *   own, so that squares are as large on turned walls and on slopes too. Round sides would twist them, so
 *   those take the nearest axis.
 * - On sides, squares start at `prototype_bottom`: how high the bottom of the block is. Each mesh has its
 *   own, and those with the same one can still be drawn together.
 * - Lines are as thin as asked for, but never thinner than a pixel. They get fainter instead, or they would
 *   flicker far away (“The Best Darn Grid Shader”, Ben Golus).
 * - Numbers have seven segments, like those of a clock, so they are sharp from near and need no image.
 */
export const GLSL = /* glsl */ `
uniform vec3 material_diffuse;
uniform vec4 prototype_look;
uniform float prototype_bottom;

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

float prototypeNumber(vec2 place, float pixel, float size, float bottom) {
  vec2 point = fract(place) - vec2(0.08, 0.08);
  if (point.x < -0.02 || point.y < -0.02 || point.y > 0.16) return 0.0;
  int height = int(floor((floor(place.y) * size + bottom) * 100.0 + 0.5));
  int first = height < 0 ? 1 : 0;
  int rest = abs(height);
  int decimals = rest % 100 == 0 ? 0 : (rest % 10 == 0 ? 1 : 2);
  int whole = first + (rest >= 100000 ? 4 : (rest >= 10000 ? 3 : (rest >= 1000 ? 2 : 1)));
  rest = decimals == 0 ? rest / 100 : (decimals == 1 ? rest / 10 : rest);
  float end = float(whole) * 0.11;
  float away = 1.0;
  if (decimals > 0 && abs(point.x - end) < 0.02) {
    away = length(point - vec2(end, 0.0)) - 0.004;
  } else {
    if (decimals > 0 && point.x > end) point.x -= 0.04;
    int index = int(floor((point.x + 0.02) / 0.11));
    int right = whole + decimals - 1 - index;
    if (right < 0) return 0.0;
    for (int i = 0; i < right; i++) rest /= 10;
    int digit = index < first ? 10 : rest % 10;
    away = prototypeDigit(point - vec2(float(index) * 0.11, 0.0), digit);
  }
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
    float size = prototype_look.w;
    float along = isLevel ? dot(vPositionW, up) : (vPositionW.y - prototype_bottom) / up.y;
    vec2 place = vec2(dot(vPositionW, across), along) / size;
    vec2 pixel = vec2(
      length(vec2(dot(stepX, across), dot(stepY, across))),
      length(vec2(dot(stepX, up), dot(stepY, up)))
    ) / size;

    vec3 part = normal * normal;
    vec3 side = mix(vec3(0.7), vec3(1.0), step(vec3(0.0), normal));
    vec3 tint = part.x * side.x * vec3(1.0, 0.25, 0.22) + part.y * side.y * vec3(0.35, 0.9, 0.3) + part.z * side.z * vec3(0.22, 0.42, 1.0);
    dAlbedo *= mix(vec3(1.0), tint, prototype_look.z);

    float thin = prototypeLines(place * 4.0, pixel * 4.0, 0.03);
    float thick = prototypeLines(place, pixel, 0.025);
    dAlbedo *= 1.0 - prototype_look.x * max(thin * 0.22, thick * 0.6);
    if (prototype_look.y > 0.5 && abs(normal.y) < 0.1) {
      dAlbedo *= 1.0 - 0.7 * prototypeNumber(place, max(pixel.x, pixel.y), size, prototype_bottom);
    }
  #endif
}
`;

export const WGSL = /* wgsl */ `
uniform material_diffuse: vec3f;
uniform prototype_look: vec4f;
uniform prototype_bottom: f32;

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

fn prototypeNumber(place: vec2f, pixel: f32, size: f32, bottom: f32) -> f32 {
  var point = fract(place) - vec2f(0.08, 0.08);
  if (point.x < -0.02 || point.y < -0.02 || point.y > 0.16) { return 0.0; }
  let height = i32(floor((floor(place.y) * size + bottom) * 100.0 + 0.5));
  let first = select(0, 1, height < 0);
  var rest = abs(height);
  let decimals = select(select(2, 1, rest % 10 == 0), 0, rest % 100 == 0);
  let whole = first + select(select(select(1, 2, rest >= 1000), 3, rest >= 10000), 4, rest >= 100000);
  rest = select(select(rest, rest / 10, decimals == 1), rest / 100, decimals == 0);
  let end = f32(whole) * 0.11;
  var away = 1.0;
  if (decimals > 0 && abs(point.x - end) < 0.02) {
    away = length(point - vec2f(end, 0.0)) - 0.004;
  } else {
    if (decimals > 0 && point.x > end) { point.x -= 0.04; }
    let index = i32(floor((point.x + 0.02) / 0.11));
    let right = whole + decimals - 1 - index;
    if (right < 0) { return 0.0; }
    for (var i = 0; i < right; i++) { rest /= 10; }
    let digit = select(rest % 10, 10, index < first);
    away = prototypeDigit(point - vec2f(f32(index) * 0.11, 0.0), digit);
  }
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
    let size = uniform.prototype_look.w;
    let along = select((vPositionW.y - uniform.prototype_bottom) / up.y, dot(vPositionW, up), isLevel);
    let place = vec2f(dot(vPositionW, across), along) / size;
    let pixel = vec2f(
      length(vec2f(dot(stepX, across), dot(stepY, across))),
      length(vec2f(dot(stepX, up), dot(stepY, up)))
    ) / size;

    let part = normal * normal;
    let side = mix(vec3f(0.7), vec3f(1.0), step(vec3f(0.0), normal));
    let tint = part.x * side.x * vec3f(1.0, 0.25, 0.22) + part.y * side.y * vec3f(0.35, 0.9, 0.3) + part.z * side.z * vec3f(0.22, 0.42, 1.0);
    dAlbedo = dAlbedo * mix(vec3f(1.0), tint, uniform.prototype_look.z);

    let thin = prototypeLines(place * 4.0, pixel * 4.0, 0.03);
    let thick = prototypeLines(place, pixel, 0.025);
    dAlbedo = dAlbedo * (1.0 - uniform.prototype_look.x * max(thin * 0.22, thick * 0.6));
    if (uniform.prototype_look.y > 0.5 && abs(normal.y) < 0.1) {
      dAlbedo = dAlbedo * (1.0 - 0.7 * prototypeNumber(place, max(pixel.x, pixel.y), size, uniform.prototype_bottom));
    }
  #endif
}
`;
