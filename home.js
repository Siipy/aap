// Home page extras: the 3D flight, photos with depth, the photo viewer, the film stage and the
// flight plans. The page's own script in index.html does the essentials (form, WhatsApp, menu),
// so those keep working even if nothing here can run.

import { createFlight } from './flight.js';

const root = document.documentElement;
const find = (selector, from = document) => from.querySelector(selector);
const all = (selector, from = document) => [...from.querySelectorAll(selector)];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const part = (v, from, to) => clamp((v - from) / (to - from));      // how far v is from one point to another
const soft = t => t * t * (3 - 2 * t);
const fade = (v, from, to) => soft(part(v, from, to));

/* ---------- Photo viewer ---------- */

const viewer = find('#viewer');
const photos = all('.open-photo').map(button => {
    const img = find('img', button);
    return { button, src: img.getAttribute('src'), alt: img.alt, title: find('figcaption', button.parentNode).textContent.trim().replace(/\s+/g, ' ') };
});
let open = 0;
function show(i) {
    open = (i + photos.length) % photos.length;
    const p = photos[open], img = find('#viewer-photo');
    img.src = p.src;
    img.alt = p.alt;
    find('#viewer-title').textContent = p.title;
    find('#viewer-count').textContent = `${open + 1} of ${photos.length}`;
    [open + 1, open - 1].forEach(n => { new Image().src = photos[(n + photos.length) % photos.length].src; });
}
photos.forEach((p, i) => {
    p.button.setAttribute('aria-label', `Open photo: ${p.title}`);
    p.button.addEventListener('click', () => { show(i); viewer.showModal(); });
});
find('#viewer-close').addEventListener('click', () => viewer.close());
find('#viewer-prev').addEventListener('click', () => show(open - 1));
find('#viewer-next').addEventListener('click', () => show(open + 1));
viewer.addEventListener('close', () => photos[open].button.focus({ preventScroll: true }));
viewer.addEventListener('click', e => { if (e.target.matches('.viewer-stage')) viewer.close(); });
viewer.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') show(open - 1);
    if (e.key === 'ArrowRight') show(open + 1);
});
let swipe = null;
viewer.addEventListener('touchstart', e => { swipe = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
viewer.addEventListener('touchend', e => {
    const by = swipe === null ? 0 : e.changedTouches[0].clientX - swipe;
    if (Math.abs(by) > 45) show(open + (by < 0 ? 1 : -1));
    swipe = null;
});

/* ---------- Film ---------- */

const video = find('#stage-video');
const toggle = find('#stage-toggle');
const clips = all('.clips button');
let wanted = !calm, onScreen = false;
const playIfWanted = () => { if (wanted && onScreen) video.play().catch(() => {}); else video.pause(); };
const label = () => { toggle.textContent = video.paused ? 'Play' : 'Pause'; };
['play', 'pause'].forEach(e => video.addEventListener(e, label));
label();
toggle.addEventListener('click', () => { wanted = video.paused; playIfWanted(); });
clips.forEach(button => button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') { wanted = true; playIfWanted(); return; }
    clips.forEach(b => b.setAttribute('aria-pressed', b === button));
    video.classList.add('changing');
    video.src = button.dataset.clip;
    video.setAttribute('aria-label', button.textContent.trim().replace(/\s+/g, ' '));
    video.addEventListener('loadeddata', () => video.classList.remove('changing'), { once: true });
    wanted = true;
    playIfWanted();
}));
new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; playIfWanted(); }, { threshold: 0.35 }).observe(video);

/* ---------- Flight plans on the service cards ---------- */

// Each drawing shows the finished flight. Once it scrolls into view, and again on hover, the drone flies it.
all('.plan').forEach(plan => {
    if (calm) return;
    const flown = find('.flown', plan), craft = find('.craft', plan), subject = find('.subject', plan);
    const track = find('.track', plan), look = plan.dataset.look;
    const length = flown.getTotalLength(), end = track ? length / track.getTotalLength() : 1;
    const ahead = 0.15;
    let run = 0;
    const heading = (path, at) => {
        const a = path.getPointAtLength(Math.max(0, at - 1)), b = path.getPointAtLength(at + 1);
        return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    };
    const place = t => {
        const at = length * t, p = flown.getPointAtLength(at);
        let turn = 0;
        if (look && look !== 'down') { const [x, y] = look.split(' '); turn = Math.atan2(y - p.y, x - p.x) * 180 / Math.PI; }
        else if (track) turn = heading(track, at + 24);
        craft.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${turn})`);
        flown.style.strokeDasharray = `${at} ${length}`;
        if (subject) {
            const far = track.getTotalLength() * clamp(end * t + ahead), q = track.getPointAtLength(far);
            subject.setAttribute('transform', `translate(${q.x} ${q.y}) rotate(${heading(track, far)})`);
        }
    };
    const fly = () => {
        const mine = ++run, from = performance.now(), takes = 4600;
        const step = now => {
            if (mine !== run) return;
            const t = clamp((now - from) / takes);
            place(t < 1 ? soft(t) * 0.5 + t * 0.5 : 1);
            if (t < 1) requestAnimationFrame(step); else run = 0;
        };
        requestAnimationFrame(step);
    };
    place(1);
    new IntersectionObserver(([e], watch) => { if (e.isIntersecting) { fly(); watch.disconnect(); } }, { threshold: 0.6 }).observe(plan);
    plan.closest('.offer').addEventListener('pointerenter', () => { if (!run) fly(); });
});

/* ---------- 3D ---------- */

const header = find('.site-header');
const flightSection = find('.flight'), flightView = find('.flight-view');
const canvas = find('#sky');

// Without the 3D views the header only has to turn solid once the first photo is out of the way
const plainHeader = () => header.classList.toggle('scrolled', scrollY > innerHeight * 0.6);

let flight = null;
if (root.classList.contains('flying')) {
    try { flight = createFlight(canvas); } catch (err) { console.error('3D views are off:', err); }
    if (!flight) root.classList.remove('flying');
}
if (flight) {
    start3D();
} else {
    plainHeader();
    addEventListener('scroll', plainHeader, { passive: true });
}

// A smooth line through a list of camera positions. Each has "at" and any of the numbers below.
function between(keys, t) {
    const names = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY'];
    const value = (k, n) => k[n] ?? (n === 'zoom' ? 1 : 0);
    if (t <= keys[0].at) t = keys[0].at;
    if (t >= keys.at(-1).at) t = keys.at(-1).at;
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].at) i++;
    const a = keys[i], b = keys[i + 1], gap = b.at - a.at, u = (t - a.at) / gap;
    const slope = (j, n) => (j <= 0 || j >= keys.length - 1) ? 0
        : (value(keys[j + 1], n) - value(keys[j - 1], n)) / (keys[j + 1].at - keys[j - 1].at);
    const out = {};
    for (const n of names) {
        const u2 = u * u, u3 = u2 * u;
        out[n] = (2 * u3 - 3 * u2 + 1) * value(a, n) + (u3 - 2 * u2 + u) * gap * slope(i, n)
            + (3 * u2 - 2 * u3) * value(b, n) + (u3 - u2) * gap * slope(i + 1, n);
    }
    return out;
}

function start3D() {
    // Distances are in "nearest ground" units: 1 is how far the closest part of the photo was from the drone.
    // "at" is in screens scrolled since the top of the section.
    const VALLEY = {
        wide: [
            { at: 0, z: -0.07, y: 0.012, zoom: 1.02, panX: 0.2, panY: 0.2 },
            { at: 0.7, z: -0.3, y: 0.05, x: -0.02, yaw: 0.015, roll: 0.012, zoom: 1.02 },
            { at: 1.7, z: -0.8, y: 0.16, x: -0.1, yaw: 0.07, pitch: 0.03, roll: 0.03, zoom: 1.02 }
        ],
        tall: [
            { at: 0, z: -0.07, y: 0.012, zoom: 1.02, panX: 0.02 },
            { at: 0.7, z: -0.3, y: 0.05, zoom: 1.02, panX: -0.04, roll: 0.012 },
            { at: 1.7, z: -0.8, y: 0.16, x: -0.04, pitch: 0.03, roll: 0.03, zoom: 1.02, panX: -0.08 }
        ]
    };
    const HILL = {
        wide: [
            { at: 1.5, y: -0.55, z: -0.8, x: -0.02, pitch: 0.74 },
            { at: 2.45, y: -0.52, z: -0.8, x: -0.02, pitch: 0.7 },
            { at: 3.1, y: -0.3, z: -0.55, pitch: 0.34 },
            { at: 3.9, z: 0, zoom: 1 },
            { at: 4.6, z: 0, zoom: 1 }
        ],
        tall: [
            { at: 1.5, y: -0.55, z: -0.8, x: -0.02, pitch: 0.7 },
            { at: 2.45, y: -0.52, z: -0.8, x: -0.02, pitch: 0.66 },
            { at: 3.1, y: -0.3, z: -0.55, pitch: 0.34 },
            { at: 3.9, z: 0, zoom: 1 },
            { at: 4.6, z: 0, zoom: 1 }
        ]
    };

    const text = {
        valley: find('.valley'), valleyText: find('.valley-text'), valleyShade: find('.valley .shade'), cue: find('.cue'),
        ground: find('.from-ground'), air: find('.from-air'), airShade: find('.horse .shade')
    };
    const see = (el, amount, rise = 0) => {
        el.style.opacity = amount;
        el.style.transform = rise ? `translateY(${rise}px)` : '';
        el.style.pointerEvents = amount > 0.5 ? 'auto' : 'none';
    };
    const picture = async src => { const i = new Image(); i.src = src; await i.decode(); return i; };
    const photo = async img => { img.loading = 'eager'; await img.decode(); return img; };

    const ground = {};
    const load = {
        valley: async () => { ground.valley = flight.ground({ photo: await photo(find('#valley-photo')), depth: await picture('images/depth/valley.webp'), far: 14 }); },
        horse: async () => { ground.horse = flight.ground({ photo: await photo(find('#horse-photo')), depth: await picture('images/depth/horse.webp'), far: 3 }); }
    };

    let landed = 0;                 // when the first photo was ready, which starts the mist clearing
    let place = -1, goal = 0;       // eased and real scroll position, in screens
    let last = 0, queued = false;
    const pointer = { x: 0, y: 0, toX: 0, toY: 0 };

    const measure = () => {
        const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5e6 / (canvas.clientWidth * canvas.clientHeight)));
        const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    };

    function drawFlight(s, now) {
        const shape = canvas.width / canvas.height, keys = shape > 0.95 ? 'wide' : 'tall';
        const intro = landed ? 1 - Math.pow(1 - clamp((now - landed) / 3800), 2.2) : 0;
        const leaving = fade(s, 0.95, 1.65);
        flight.clear();
        if (s < 1.66 && ground.valley) {
            const cam = between(VALLEY[keys], s);
            cam.z += (1 - intro) * 0.05;
            cam.x += pointer.x * 0.022;
            cam.y -= pointer.y * 0.012;
            flight.draw(ground.valley, cam, { clear: Math.min(intro, 1 - leaving), time: now / 1000 });
        } else if (s >= 1.66 && ground.horse) {
            flight.draw(ground.horse, between(HILL[keys], s), { clear: fade(s, 1.66, 2.3), time: now / 1000 });
        }

        const lit = intro > 0.34 && s < 1.2;
        text.valley.classList.toggle('lit', lit);
        const gone = fade(s, 0.12, 0.6);
        see(text.valleyText, 1 - gone, -60 * gone);
        text.valleyShade.style.opacity = fade(intro, 0.3, 0.75) * (1 - fade(s, 0.2, 0.9));
        see(text.cue, fade(intro, 0.8, 1) * (1 - fade(s, 0.02, 0.2)));
        see(text.ground, fade(s, 1.85, 2.2) * (1 - fade(s, 2.7, 3.05)), 26 * (1 - fade(s, 1.85, 2.25)));
        const air = fade(s, 3.55, 3.95);
        see(text.air, air, 30 * (1 - air));
        text.airShade.style.opacity = air;
        header.classList.toggle('on-paper', !lit && s < 3.35);
        header.classList.toggle('scrolled', s > 4.62);
        return intro < 1 || (s > 0.9 && s < 2.4);      // mist drifts, so keep drawing while there is any
    }

    function frame(now) {
        queued = false;
        const gap = Math.min(60, now - last || 16);
        last = now;
        const screen = flightView.offsetHeight;
        goal = -flightSection.getBoundingClientRect().top / screen;
        if (place < 0) place = goal;
        place += (goal - place) * (1 - Math.exp(-gap / 110));
        if (Math.abs(goal - place) < 0.0005) place = goal;
        pointer.x += (pointer.toX - pointer.x) * (1 - Math.exp(-gap / 260));
        pointer.y += (pointer.toY - pointer.y) * (1 - Math.exp(-gap / 260));
        const drifting = Math.abs(pointer.toX - pointer.x) + Math.abs(pointer.toY - pointer.y) > 0.002;

        let more = false;
        if (goal < 5.7) more = drawFlight(place, now) || drifting;
        if (more || place !== goal) wake();
    }
    function wake() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(frame);
    }

    measure();
    flight.clear();
    addEventListener('resize', () => { measure(); wake(); });
    addEventListener('scroll', wake, { passive: true });
    if (matchMedia('(hover: hover)').matches) {
        addEventListener('pointermove', e => {
            pointer.toX = e.clientX / innerWidth * 2 - 1;
            pointer.toY = e.clientY / innerHeight * 2 - 1;
            if (goal < 1.7) wake();
        }, { passive: true });
    }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); location.reload(); });

    load.valley().then(() => { landed = performance.now(); last = 0; wake(); return load.horse(); }).then(wake)
        .catch(err => { console.error('3D views are off:', err); root.classList.remove('flying'); });
    wake();
    window.homeFlight = { frame: t => { queued = true; place = -1; frame(t); }, ground };
}
