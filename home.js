// Home page extras: the 3D flight, photos with depth, the photo viewer, the film stage and the
// flight plans. The page's own script in index.html does the essentials (form, WhatsApp, menu),
// so those keep working even if nothing here can run.

import { createFlight, aim, seen, whole } from './flight.js';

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
    return { button, src: img.getAttribute('src'), alt: img.alt, title: [...find('figcaption', button.parentNode).childNodes].map(n => n.textContent.trim()).filter(Boolean).join(', ') };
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

// Small screens and people saving data get the lighter copy of a clip
const light = innerWidth * (devicePixelRatio || 1) < 1300 || navigator.connection?.saveData === true;
const clipOf = el => (light && el.dataset.small) || el.dataset.clip;

const video = find('#stage-video');
const toggle = find('#stage-toggle');
const clips = all('.clips button');
let wanted = !calm && !navigator.connection?.saveData, onScreen = false;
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
new IntersectionObserver(([e], watch) => {
    if (!e.isIntersecting) return;
    video.poster = video.dataset.poster;
    watch.disconnect();
}, { rootMargin: '800px' }).observe(video);

// The showreel, full size, from the button at the top
const reel = find('#reel'), reelVideo = find('#reel-video');
find('#watch-reel').addEventListener('click', e => {
    if (!reel.showModal) return;                    // an old browser follows the link to the film section instead
    e.preventDefault();
    if (!reelVideo.src) {
        reelVideo.poster = video.dataset.poster;
        reelVideo.src = clipOf(reelVideo);
    }
    reelVideo.currentTime = 0;
    reel.showModal();
    reelVideo.play().catch(() => {});
    if (window.track) window.track('Showreel opened');
});
find('#reel-close').addEventListener('click', () => reel.close());
reel.addEventListener('click', e => { if (e.target.matches('.viewer-stage')) reel.close(); });
reel.addEventListener('close', () => reelVideo.pause());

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
const canvas = find('#sky');

let flight = null;
if (root.classList.contains('flying')) {
    try { flight = createFlight(canvas); } catch (err) { console.error('3D views are off:', err); }
}
if (flight) start3D(); else plain();

// Plain photos: the header only has to turn solid once the first one is out of the way
function plain() {
    root.classList.remove('flying');
    header.classList.remove('on-paper');
    all('.flight [style], .route [style]').forEach(el => el.removeAttribute('style'));
    all('.steps .now, .steps .done', find('.route')).forEach(li => li.removeAttribute('class'));
    const solid = () => header.classList.toggle('scrolled', scrollY > innerHeight * 0.6);
    solid();
    addEventListener('scroll', solid, { passive: true });
}

// A smooth line through a list of camera positions, each at its own moment ("at")
function between(keys, t) {
    const last = keys.length - 1;
    t = clamp(t, keys[0].at, keys[last].at);
    let i = 0;
    while (i < last - 1 && t > keys[i + 1].at) i++;
    const a = keys[i], b = keys[i + 1], gap = b.at - a.at, u = (t - a.at) / gap, u2 = u * u, u3 = u2 * u;
    const value = (key, name) => key[name] ?? (name === 'zoom' ? 1 : 0);
    // level off at each high and low point, so the camera never drifts past where it should stop
    const slope = (j, name) => {
        if (j <= 0 || j >= last) return 0;
        const before = value(keys[j], name) - value(keys[j - 1], name), after = value(keys[j + 1], name) - value(keys[j], name);
        return before * after <= 0 ? 0 : (before + after) / (keys[j + 1].at - keys[j - 1].at);
    };
    const out = {};
    for (const name of ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY']) {
        out[name] = (2 * u3 - 3 * u2 + 1) * value(a, name) + (u3 - 2 * u2 + u) * gap * slope(i, name)
            + (3 * u2 - 2 * u3) * value(b, name) + (u3 - u2) * gap * slope(i + 1, name);
    }
    return out;
}

function start3D() {
    const ground = {};                              // photos ready to fly over
    const pointer = { x: 0, y: 0, toX: 0, toY: 0 };
    const scenes = [];
    const loaded = [];                              // kept so everything can be rebuilt if the browser drops the canvas
    let last = 0, queued = false, asleep = false;
    let busy = false, lag = 0;                      // drawing one frame after another, and how far behind it is

    const picture = async src => { const i = new Image(); i.src = src; await i.decode(); return i; };
    const wholeFile = async img => { img.loading = 'eager'; await img.decode(); return img; };
    const shape = () => canvas.width / canvas.height;
    const show = (el, amount, rise = 0) => {
        el.style.opacity = amount;
        el.style.transform = rise ? `translateY(${rise}px)` : '';
        el.style.pointerEvents = amount > 0.5 ? 'auto' : 'none';
    };

    /* The opening. Moments are in screens scrolled. Camera positions are measured from where the
       photo was taken, in units of the distance to the nearest ground: z -0.5 is half way there. */

    const VALLEY = [
        { at: 0, z: -0.07, y: 0.012, zoom: 1.02 },
        { at: 0.7, z: -0.32, y: 0.05, x: -0.02, yaw: 0.015, roll: 0.012, zoom: 1.02 },
        { at: 1.55, z: -0.8, y: 0.16, x: -0.1, yaw: 0.07, pitch: 0.03, roll: 0.03, zoom: 1.02 }
    ];
    const HILL = [
        { at: 1.45, y: -0.54, z: -0.74, pitch: 0.77 },
        { at: 2.3, y: -0.5, z: -0.73, pitch: 0.7 },
        { at: 2.95, y: -0.29, z: -0.52, pitch: 0.33 },
        { at: 3.65, panY: -0.8 },
        { at: 4.3, panY: -0.8 }
    ];
    const MIST_CLOSES = [0.9, 1.5], HILL_FROM = 1.47, MIST_OPENS = [1.47, 2.05];

    // The White Horse photo is the first frame of this clip. Once the camera reaches the spot where the
    // photo was taken, the clip fades in exactly on top of it, and the real drone flies on round the horse.
    const orbit = {
        video: find('#orbit'), toggle: find('#orbit-toggle'),
        wanted: true, here: false, blocked: false, covers: false,

        prepare() {
            if (this.video.src || navigator.connection?.saveData) return;
            this.video.src = clipOf(this.video);
            this.video.preload = 'auto';
            this.video.addEventListener('transitionend', () => { this.covers = this.video.classList.contains('on'); wake(); });
            this.toggle.addEventListener('click', () => {
                this.wanted = !this.wanted;
                this.toggle.textContent = this.wanted ? 'Pause' : 'Play';
                if (this.wanted) this.video.play().catch(() => {}); else this.video.pause();
            });
        },
        arrive(camera) {
            const [left, top] = seen(ground.horse, shape(), [0, 0, 1], camera), [right, bottom] = seen(ground.horse, shape(), [1, 1, 1], camera);
            const w = canvas.clientWidth, h = canvas.clientHeight;
            Object.assign(this.video.style, { left: `${left * w}px`, top: `${top * h}px`, width: `${(right - left) * w}px`, height: `${(bottom - top) * h}px` });
            if (this.here || this.blocked || !this.video.src) return;
            this.here = true;
            const show = () => { if (this.here) [this.video, this.toggle].forEach(el => el.classList.add('on')); };
            // play() waits for the clip to load. iPhones don't load any of it before that.
            if (this.wanted) this.video.play().then(show, err => { this.blocked = err.name !== 'AbortError'; }); else show();
        },
        leave() {
            if (!this.here) return;
            this.here = this.covers = false;
            [this.video, this.toggle].forEach(el => el.classList.remove('on'));
            setTimeout(() => { if (!this.here) { this.video.pause(); this.video.currentTime = 0; } }, 500);
        }
    };

    const opening = {
        away: () => orbit.leave(),
        section: find('.flight'), view: find('.flight-view'),
        valley: find('.valley'), words: find('.valley-text'), shade: find('.valley .shade'), cue: find('.cue'),
        fromGround: find('.from-ground'), fromAir: find('.from-air'), airShade: find('.horse .shade'),
        landed: 0,                                  // when the first photo was ready, which starts the mist lifting
        skyline: Infinity,

        draw(s, now) {
            const lift = this.landed ? 1 - (1 - clamp((now - this.landed) / 3800)) ** 2.2 : 0;
            const tall = shape() < 0.95, time = now / 1000, clear = fade(s, ...MIST_OPENS);
            if (s < HILL_FROM && ground.valley) {
                const camera = between(VALLEY, s);
                camera.z += (1 - lift) * 0.05;
                camera.x += pointer.x * 0.022;
                camera.y -= pointer.y * 0.012;
                if (tall) { camera.yaw = 0; camera.x *= 0.4; camera.panX = -0.04 - 0.05 * s; } else camera.panX = 0.2;
                flight.draw(ground.valley, camera, { clear: Math.min(lift, 1 - fade(s, ...MIST_CLOSES)), time });
            } else if (s >= HILL_FROM && ground.horse) {
                // an upright screen can't hold the whole horse, so pull back until it fits, with mist around it
                const end = tall ? whole(ground.horse, shape(), 0.7, [0.515, 0.58], 0.24) : {};
                const camera = between([...HILL.slice(0, 3), { ...HILL[3], ...end }, { ...HILL[4], ...end }], s);
                if (s >= HILL[3].at) orbit.arrive(camera); else orbit.leave();
                // how far down the screen the top of the photo is, under the logo and under the menu
                this.skyline = Math.max(...[[0.1, 0, 0], [0.9, 0, 0.11]].map(spot => seen(ground.horse, shape(), spot, camera)[1])) * canvas.clientHeight;
                if (!orbit.covers) flight.draw(ground.horse, camera, { clear, time, fray: tall ? fade(s, 2.5, 3.1) : 0.6 * (1 - fade(s, 2.95, 3.55)) });
            }
            if (s > MIST_CLOSES[0]) orbit.prepare();
            if (s < HILL_FROM) orbit.leave();
            this.write(s, lift, tall);
            return lift < 1 || (s > MIST_CLOSES[0] && s < MIST_OPENS[1]);       // mist drifts, so keep drawing
        },

        write(s, lift, tall) {
            const lit = lift > 0.34 && s < 1.12;
            const gone = fade(s, 0.12, 0.6), below = 1 - fade(s, 1.28, 1.62), above = fade(s, 3.4, 3.72);
            this.valley.classList.toggle('lit', lit);
            show(this.words, 1 - gone, -60 * gone);
            show(this.cue, fade(lift, 0.8, 1) * (1 - fade(s, 0.02, 0.2)));
            this.shade.style.opacity = fade(lift, 0.3, 0.75) * (1 - fade(s, 0.2, 0.9));
            const foot = this.fromGround.offsetTop + this.fromGround.offsetHeight;      // gone before the hill reaches it
            show(this.fromGround, (1 - below) * (s < HILL_FROM ? 1 : fade(this.skyline, foot - 20, foot + 60)), 26 * below);
            show(this.fromAir, above, 30 * (1 - above));
            this.airShade.style.opacity = tall ? 0 : above;
            header.classList.toggle('on-paper', !(lit && lift > 0.7) && (tall || s < HILL_FROM || this.skyline > 28));
        }
    };
    // Tabbing to a link in the opening text after it has faded brings it back
    opening.words.addEventListener('focusin', () => { if (scrollY > innerHeight * 0.5) scrollTo({ top: 0 }); });

    /* How a job runs: the camera follows the path uphill while it lights up behind the marker */

    // The middle of the path in the photo, bottom to top: across, down, how near
    const PATH = [[.1155, .9955, .9517], [.1293, .9584, .9165], [.1414, .9197, .8821], [.1487, .878, .8425], [.1538, .8354, .8052], [.1592, .793, .7625], [.1619, .7499, .7232], [.169, .708, .6895], [.1757, .6661, .6516], [.1797, .6233, .6179], [.1974, .6044, .5984], [.2237, .6007, .5947], [.2502, .6042, .5955], [.2746, .6149, .6011], [.3003, .6249, .6074], [.324, .6444, .6192], [.3469, .6666, .6321], [.3721, .6783, .6384], [.3958, .6616, .6206], [.4129, .6284, .5869], [.4218, .5878, .554], [.4237, .5446, .5198], [.4252, .5013, .4876], [.4349, .4616, .457], [.4592, .4474, .438], [.4848, .4585, .4465], [.5093, .4754, .4539], [.5344, .49, .4612], [.5595, .5044, .4656], [.5843, .5021, .4624], [.5916, .461, .429], [.5947, .4178, .3992], [.5995, .3754, .3669], [.6208, .3539, .3469], [.645, .3699, .3562], [.6691, .3872, .3657], [.6924, .3686, .3477], [.7112, .3379, .324], [.7274, .3036, .2915], [.7403, .2656, .2585], [.7622, .2411, .2317]];
    const along = t => {
        const at = clamp(t) * (PATH.length - 1), i = Math.min(Math.floor(at), PATH.length - 2);
        return PATH[i].map((v, n) => v + (PATH[i + 1][n] - v) * (at - i));
    };
    const STOPS = [0.1, 0.262, 0.596, 0.985];       // where each step sits along the path
    const LIT = [[0, 0.03], [0.05, STOPS[0]], [0.17, STOPS[0]], [0.33, STOPS[1]], [0.43, STOPS[1]], [0.6, STOPS[2]], [0.68, STOPS[2]], [0.86, 1], [1, 1]];
    // moment, spot on the path, how close, and where on screen it should sit (across, up)
    const FOLLOW = {
        wide: [[0, 0.1, -0.06, -0.6, -0.5], [0.17, 0.12, -0.24, -0.6, -0.4], [0.38, 0.262, -0.4, -0.45, -0.1], [0.64, 0.596, -0.62, -0.3, 0], [0.84, 0.97, -0.85, -0.05, 0.3], [1, 0.5, -0.12, -0.3, 0]],
        tall: [[0.27, 0.19, -0.26, -0.1, 0.42], [0.38, 0.262, -0.34, -0.1, 0.42], [0.51, 0.4, -0.42, 0, 0.36], [0.64, 0.596, -0.5, 0, 0.4], [0.75, 0.73, -0.56, 0, 0.36], [0.86, 0.96, -0.62, 0.05, 0.42]]
    };

    const route = {
        away() { this.numbers.classList.remove('on'); },
        section: find('.route'), view: find('.route-view'), numbers: find('.pins'),
        steps: all('.tracker .steps li'), pins: all('.pins span'), marker: find('.marker'), ring: find('.ring'), percent: find('.ring span'),

        draw(s) {
            const g = ground.path;
            if (!g) return false;
            const q = clamp(s / (this.section.offsetHeight / this.view.offsetHeight - 1)), wide = shape() > 0.95;
            let i = LIT.length - 2;
            while (i > 0 && q < LIT[i][0]) i--;
            const lit = LIT[i][1] + (LIT[i + 1][1] - LIT[i][1]) * fade(q, LIT[i][0], LIT[i + 1][0]);
            const keys = FOLLOW[wide ? 'wide' : 'tall'].map(([at, t, z, across, up]) => ({ at, ...aim(g, shape(), along(t), z, across, up, !wide) }));
            if (!wide) {
                // an upright screen starts and ends far enough back to show the whole path above the card.
                // Until the card reaches its place, the photo comes up the screen with it.
                const all = whole(g, shape(), 0.8, [0.44, 0.6], 0.36 + 1.3 * Math.min(0, s));
                keys.unshift({ at: 0, ...all }, { at: 0.13, ...all });
                keys.push({ at: 0.95, ...all }, { at: 1, ...all });
            }
            const camera = between(keys, q);
            flight.draw(g, camera, { lit, fray: wide ? 0 : 1 });

            const done = q > 0.93 ? 4 : Math.max(0, STOPS.findLastIndex(stop => lit >= stop - 0.02));
            this.steps.forEach((li, n) => { li.className = n < done ? 'done' : n === done ? 'now' : ''; });
            const percent = Math.round((done + (done < 4 ? 0.5 : 0)) * 25);      // counted the way the portal does
            this.ring.style.setProperty('--p', percent);
            this.percent.textContent = `${percent}%`;
            const put = (el, t) => {
                const [x, y] = seen(g, shape(), along(t), camera);
                el.style.transform = `translate(${x * canvas.clientWidth}px, ${y * canvas.clientHeight}px)`;
            };
            this.pins.forEach((pin, n) => { pin.className = n < done ? 'done' : n === done ? 'now' : ''; put(pin, STOPS[n]); });
            put(this.marker, lit);
            this.marker.style.opacity = STOPS.some(stop => Math.abs(lit - stop) < 0.022) ? 0 : 1;
            this.numbers.classList.add('on');
            return false;
        }
    };
    scenes.push(opening, route);
    for (const scene of scenes) scene.place = null;

    /* Photos with depth: as each one scrolls past, or under the pointer, the drone shifts a little */

    const shots = all('[data-depth]').map(figure => {
        const button = find('.open-photo', figure), img = find('img', button);
        const copy = button.appendChild(document.createElement('canvas'));
        const [across = 50, down = 50] = getComputedStyle(img).objectPosition.split(' ').map(parseFloat);
        const shot = { figure, button, img, copy, near: false, x: 0, y: 0, toX: 0, toY: 0, pan: [across / 50 - 1, 1 - down / 50] };
        button.addEventListener('pointermove', e => {
            if (e.pointerType !== 'mouse') return;
            const box = button.getBoundingClientRect();
            shot.toX = (e.clientX - box.left) / box.width * 2 - 1;
            shot.toY = (e.clientY - box.top) / box.height * 2 - 1;
            wake();
        });
        button.addEventListener('pointerleave', () => { shot.toX = shot.toY = 0; wake(); });
        return shot;
    });
    const watch = new IntersectionObserver(entries => entries.forEach(async e => {
        const shot = shots.find(s => s.figure === e.target);
        shot.near = e.isIntersecting;
        if (!shot.near || shot.asked) { wake(); return; }
        shot.asked = true;
        const [photo, depth] = await Promise.all([wholeFile(shot.img), picture(`images/depth/${e.target.dataset.depth}.webp`)]);
        const build = () => { shot.ground = flight.ground({ photo, depth, far: 10 }); };
        loaded.push(build);
        build();
        wake();
    }), { rootMargin: '60% 0px' });
    shots.forEach(s => watch.observe(s.figure));

    function drawShot(shot, ease) {
        const box = shot.button.getBoundingClientRect();
        if (!shot.ground || box.bottom < 0 || box.top > innerHeight) return false;
        shot.x += (shot.toX - shot.x) * ease;
        shot.y += (shot.toY - shot.y) * ease;
        const fit = Math.min(devicePixelRatio || 1, 2, canvas.width / box.width, canvas.height / box.height);
        const w = Math.round(box.width * fit), h = Math.round(box.height * fit);
        if (shot.copy.width !== w || shot.copy.height !== h) { shot.copy.width = w; shot.copy.height = h; }
        const passing = clamp((box.top + box.height / 2) / innerHeight * 2 - 1, -1, 1);
        flight.draw(shot.ground, {
            z: -0.13, x: shot.x * 0.05, y: 0.035 - passing * 0.06 - shot.y * 0.03, panX: shot.pan[0], panY: shot.pan[1]
        }, { width: w, height: h });
        shot.copy.getContext('2d', { alpha: false }).drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
        shot.copy.classList.add('ready');
        return Math.abs(shot.toX - shot.x) + Math.abs(shot.toY - shot.y) > 0.004;
    }

    /* Drawing: only when something moved */

    function measure() {
        const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5e6 / (canvas.clientWidth * canvas.clientHeight)));
        const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }

    function frame(now) {
        queued = false;
        if (asleep) return;
        // A computer that can't get near 10 frames a second, once loading is over, gets the plain photos
        // instead. Only at the top of the page, where the two look the same, so nothing jumps.
        const settled = opening.landed && now > opening.landed + 500;
        lag = busy && settled ? Math.max(0, lag + Math.min(now - last, 600) - 70) : 0;
        if (lag > 1500 && scrollY < innerHeight / 2) { giveUp('too slow on this device'); return; }
        const gap = Math.min(60, now - last || 16), ease = 1 - Math.exp(-gap / 220);
        last = now;
        let more = false;

        for (const shot of shots) if (shot.near) { flight.clear(); more = drawShot(shot, ease) || more; }

        flight.clear();
        pointer.x += (pointer.toX - pointer.x) * ease;
        pointer.y += (pointer.toY - pointer.y) * ease;
        for (const scene of scenes) {
            const box = scene.section.getBoundingClientRect();
            if (box.bottom < -40 || box.top > innerHeight) { scene.place = null; scene.away?.(); continue; }
            const goal = -box.top / scene.view.offsetHeight;
            scene.place ??= goal;
            scene.place += (goal - scene.place) * (1 - Math.exp(-gap / 110));
            if (Math.abs(goal - scene.place) < 0.0005) scene.place = goal;
            more = scene.draw(scene.place, now) || scene.place !== goal || more;
        }
        header.classList.toggle('scrolled', opening.section.getBoundingClientRect().bottom < 80);
        if (opening.place !== null && opening.place < HILL_FROM) {
            more = more || Math.abs(pointer.toX - pointer.x) + Math.abs(pointer.toY - pointer.y) > 0.002;
        }
        busy = more;
        if (more) wake();
    }
    function wake() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(frame);
    }

    const load = async (name, img, far, trail) => {
        const [photo, depth, path] = await Promise.all([wholeFile(img), picture(`images/depth/${name}.webp`), trail && picture(trail)]);
        const build = () => { ground[name] = flight.ground({ photo, depth, trail: path, far }); };
        loaded.push(build);
        build();
        wake();
    };
    const giveUp = err => {
        if (!root.classList.contains('flying')) return;
        console.warn('3D views are off:', err);
        asleep = true;
        plain();
    };

    measure();
    flight.clear();
    addEventListener('resize', () => { measure(); wake(); });
    addEventListener('scroll', wake, { passive: true });
    if (matchMedia('(hover: hover)').matches) {
        addEventListener('pointermove', e => {
            pointer.toX = e.clientX / innerWidth * 2 - 1;
            pointer.toY = e.clientY / innerHeight * 2 - 1;
            if (opening.place !== null && opening.place < HILL_FROM) wake();
        }, { passive: true });
    }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); asleep = true; route.away(); });
    canvas.addEventListener('webglcontextrestored', () => {
        try { flight = createFlight(canvas); loaded.forEach(build => build()); } catch (err) { giveUp(err); return; }
        asleep = false;
        wake();
    });

    load('valley', find('#valley-photo'), 14)
        .then(() => { opening.landed = performance.now(); return load('horse', find('#horse-photo'), 3); })
        .catch(giveUp);
    new IntersectionObserver(([e], watcher) => {
        if (!e.isIntersecting) return;
        watcher.disconnect();
        load('path', find('#path-photo'), 3, 'images/depth/path-trail.webp').catch(giveUp);
    }, { rootMargin: '200% 0px' }).observe(route.section);
    wake();
}
