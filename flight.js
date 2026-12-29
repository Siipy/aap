// Turns an aerial photo and its depth map into ground you can fly a camera over.
//
// The depth map (images/depth/*.png) says how near each part of the photo is. Every point of it
// becomes a point in 3D and the photo is projected back over the top, so from where the drone
// was the view is exactly the photo, and from anywhere nearby it has real depth.
//
// One canvas draws every 3D view on the page. Where WebGL 2 is missing, createFlight returns
// null and the page keeps its plain photos.

const VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec2 aCell;     // column and row in the depth map
uniform sampler2D uDepth;
uniform vec2 uCells;                    // columns and rows
uniform vec2 uLens;                     // half width and height of the photo at distance 1
uniform float uFar;                     // distance of the farthest things; the nearest are at 1
uniform mat4 uCamera;
uniform vec4 uFrame;                    // centre and half size of what the canvas shows
out vec3 vPlace;
out float vNear;

void main() {
    vec4 t = texelFetch(uDepth, ivec2(aCell), 0);
    vNear = (t.r * 65280.0 + t.g * 255.0) / 65535.0;
    float dist = 1.0 / mix(1.0 / uFar, 1.0, vNear);
    vec2 uv = aCell / (uCells - 1.0);
    vPlace = vec3((uv.x * 2.0 - 1.0) * uLens.x, (1.0 - uv.y * 2.0) * uLens.y, -1.0) * dist;
    vec3 p = (uCamera * vec4(vPlace, 1.0)).xyz;
    const float n = 0.02, f = 200.0;
    gl_Position = vec4((p.xy + uFrame.xy * p.z) / uFrame.zw, -(f + n) / (f - n) * p.z - 2.0 * f * n / (f - n), -p.z);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPlace;
in float vNear;
uniform sampler2D uPhoto;
uniform sampler2D uTrail;
uniform vec2 uLens;
uniform vec3 uPaper;
uniform vec3 uAccent;
uniform float uClear;                   // 0: lost in mist, 1: clear
uniform float uTime;
uniform float uLit;                     // how much of the trail is lit, 0 to 1
uniform float uFray;                    // above 0, the edges of the photo dissolve into mist
out vec4 colour;

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
    return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.28 + noise(p * 4.3 + 3.1) * 0.17;
}

void main() {
    vec2 uv = vPlace.xy / (-vPlace.z * uLens) * 0.5 + 0.5;
    uv.y = 1.0 - uv.y;
    vec3 c = texture(uPhoto, uv).rgb;

    if (uLit > 0.0) {
        vec4 trail = texture(uTrail, uv);
        float on = trail.r * smoothstep(uLit + 0.004, uLit - 0.03, trail.g);
        float light = dot(c, vec3(0.3, 0.59, 0.11));
        c = mix(c, uAccent * (0.62 + 0.62 * light), on);
    }

    // mist sits in the distance first and last
    if (uClear < 1.0) {
        float away = 1.0 - vNear;
        float front = mix(-0.55, 1.5, uClear);
        float wisps = cloud(uv * vec2(3.2, 6.5) + vec2(uTime * 0.05, uTime * 0.012)) - 0.5;
        c = mix(c, uPaper, smoothstep(front - 0.42, front + 0.12, away + wisps * 0.55));
    }

    if (uFray > 0.0) {
        vec2 inside = min(uv, 1.0 - uv) * vec2(uLens.x / uLens.y, 1.0);
        float edge = min(inside.x, inside.y) * (0.5 + cloud(uv * vec2(7.0, 4.0) + 3.0));
        c = mix(uPaper, c, smoothstep(0.0, 0.17 * uFray, edge));
    }
    colour = vec4(c, 1.0);
}`;

const PAPER = [243 / 255, 241 / 255, 236 / 255];
const ACCENT = [196 / 255, 80 / 255, 29 / 255];

export function createFlight(canvas) {
    // With no graphics chip to draw on this would stutter, so those browsers get null and the page shows plain photos
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
    if (!gl) return null;

    const build = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, build(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, build(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);

    const at = {};
    for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const { name } = gl.getActiveUniform(program, i);
        at[name] = gl.getUniformLocation(program, name);
    }
    gl.uniform1i(at.uPhoto, 0);
    gl.uniform1i(at.uDepth, 1);
    gl.uniform1i(at.uTrail, 2);
    gl.uniform3fv(at.uPaper, PAPER);
    gl.uniform3fv(at.uAccent, ACCENT);
    gl.clearColor(...PAPER, 1);
    gl.enable(gl.DEPTH_TEST);

    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const texture = (image, smooth) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, smooth ? gl.BROWSER_DEFAULT_WEBGL : gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (smooth) {
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
        } else {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        return t;
    };
    const blank = texture(new ImageData(1, 1), false);

    // One grid of points per depth map size, shared between photos that match
    const grids = {};
    const grid = (cols, rows) => {
        const key = `${cols}x${rows}`;
        if (grids[key]) return grids[key];
        const cells = new Uint16Array(cols * rows * 2);
        const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
        let c = 0, i = 0;
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { cells[c++] = x; cells[c++] = y; }
        for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols - 1; x++) {
            const a = y * cols + x;
            index[i++] = a; index[i++] = a + cols; index[i++] = a + 1;
            index[i++] = a + 1; index[i++] = a + cols; index[i++] = a + cols + 1;
        }
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return grids[key] = { vao, count: index.length };
    };

    return {
        gl,

        // photo, depth, trail: loaded images. lens: half height of the photo at distance 1. far: see uFar.
        ground({ photo, depth, trail, lens = 0.42, far = 12 }) {
            const aspect = (photo.naturalWidth || photo.width) / (photo.naturalHeight || photo.height);
            const cols = depth.naturalWidth || depth.width, rows = depth.naturalHeight || depth.height;
            return {
                photo: texture(photo, true), depth: texture(depth, false), trail: trail ? texture(trail, true) : null,
                cols, rows, aspect, lens: [lens * aspect, lens], far, ...grid(cols, rows)
            };
        },

        clear() {
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        },

        // camera: x right, y up, z back, all from where the photo was taken; yaw, pitch, roll in radians.
        // zoom 1 fills the canvas with the photo; panX, panY (-1 to 1) choose which part when it doesn't all fit.
        // Below zoom 1 the edges of the photo show, so give those views some fray.
        draw(ground, camera, { clear = 1, time = 0, lit = 0, fray = 0, width = canvas.width, height = canvas.height } = {}) {
            const { x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, zoom = 1, panX = 0, panY = 0 } = camera;
            const [lx, ly] = ground.lens;
            const [hw, hh] = frameOf(ground, width / height, zoom);

            gl.viewport(0, 0, width, height);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ground.photo);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ground.depth);
            gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ground.trail || blank);
            gl.activeTexture(gl.TEXTURE0);
            gl.uniform2f(at.uCells, ground.cols, ground.rows);
            gl.uniform2f(at.uLens, lx, ly);
            gl.uniform1f(at.uFar, ground.far);
            gl.uniform4f(at.uFrame, panX * (lx - hw), panY * (ly - hh), hw, hh);
            gl.uniformMatrix4fv(at.uCamera, false, look(x, y, z, yaw, pitch, roll));
            gl.uniform1f(at.uClear, clear);
            gl.uniform1f(at.uTime, time);
            gl.uniform1f(at.uLit, lit);
            gl.uniform1f(at.uFray, fray);
            gl.bindVertexArray(ground.vao);
            gl.drawElements(gl.TRIANGLES, ground.count, gl.UNSIGNED_INT, 0);
        },

        free(ground) {
            [ground.photo, ground.depth, ground.trail].forEach(t => t && gl.deleteTexture(t));
        }
    };
}

// The part of the view that fills a window of this shape: half width and half height at distance 1
const frameOf = (ground, shape, zoom = 1) => {
    const hw = (shape > ground.aspect ? ground.lens[0] : ground.lens[1] * shape) / zoom;
    return [hw, hw / shape];
};

// A point of the photo (u, v from 0 to 1, and how near it is) as a point in space
export function spot(ground, [u, v, near]) {
    const dist = 1 / (near + (1 - near) / ground.far);
    return [(u * 2 - 1) * ground.lens[0] * dist, (1 - v * 2) * ground.lens[1] * dist, -dist];
}

// Where to put a level camera so that the spot appears at (across, up), each from -1 to 1,
// or as near to that as it can without the edge of the photo coming into view. Pass low = true when
// the photo fades out at the edges, so that it may end part way down the canvas.
export function aim(ground, shape, point, z, across, up, low = false) {
    const [px, py, pz] = spot(ground, point), [hw, hh] = frameOf(ground, shape), dist = z - pz;
    const roomX = ground.lens[0] - hw - hw * z, roomY = ground.lens[1] - hh - hh * z;
    const within = (v, room, least = -room) => Math.min(room, Math.max(least, v));
    return { x: within(px - across * hw * dist, roomX), y: within(py - up * hh * dist, roomY, low ? -Infinity : -roomY), z };
}

// Where a spot appears on the canvas, from 0 to 1 across and down
export function seen(ground, shape, point, { x, y, z, yaw = 0, pitch = 0, roll = 0, zoom = 1, panX = 0, panY = 0 }) {
    const [px, py, pz] = spot(ground, point), [hw, hh] = frameOf(ground, shape, zoom), m = look(x, y, z, yaw, pitch, roll);
    const [cx, cy, cz] = [0, 1, 2].map(i => m[i] * px + m[4 + i] * py + m[8 + i] * pz + m[12 + i]);
    return [
        (cx / -cz - panX * (ground.lens[0] - hw)) / hw * 0.5 + 0.5,
        0.5 - (cy / -cz - panY * (ground.lens[1] - hh)) / hh * 0.5
    ];
}

// The view from where the photo was taken, pulled back until a given share of its width fits the
// canvas, with the point (u, v) of the photo sitting "up" the canvas (-1 to 1)
export function whole(ground, shape, width, [u, v], up) {
    const [lx, ly] = ground.lens, hw = lx * width, hh = hw / shape;
    return {
        zoom: frameOf(ground, shape)[0] / hw,
        panX: (u * 2 - 1) * lx / (lx - hw),
        panY: ((1 - v * 2) * ly - up * hh) / (ly - hh)
    };
}

// World to camera: undo the move, then the turn (column-major for WebGL)
export function look(x, y, z, yaw, pitch, roll) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    // camera axes in world space: right, up, back
    const r = [cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr];
    const u = [-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr];
    const b = [sy * cp, -sp, cy * cp];
    const d = v => -(v[0] * x + v[1] * y + v[2] * z);
    return new Float32Array([r[0], u[0], b[0], 0, r[1], u[1], b[1], 0, r[2], u[2], b[2], 0, d(r), d(u), d(b), 1]);
}
