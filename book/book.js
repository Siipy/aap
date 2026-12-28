// The "Request a date" page: shows the days we're free and sends a request for one.
// Free days are set in the Calendar tab of the dashboard. A request is never a booking: it waits there to be confirmed.
(() => {
    'use strict';

    // Same database as the client portal. The publishable key is meant to be public:
    // visitors can only read the list of free days and send a request.
    const DB = { url: 'https://heeucijwwrmswehrhhyi.supabase.co', key: 'sb_publishable_gZzhCQRqSJFPXVeTNf9WBA_c4Sjsh9Q' };
    const FORMSPREE = 'https://formspree.io/f/mljbyngv';
    const EMAIL = 'hello@ascotphotography.uk';
    const PARTS = { any: '', morning: ', in the morning', afternoon: ', in the afternoon', sunset: ', around sunset' };

    const $ = id => document.getElementById(id);
    const form = $('book-form');
    const fields = form.elements;
    const sendButton = form.querySelector('[type=submit]');

    let free = [];                              // the free days in order, like '2027-01-15'
    let month = '';                             // the month on show, like '2027-01'
    let picking = 'first';                      // which choice the next click sets
    const chosen = { first: '', second: '' };

    // ---------- Days ----------
    // Days are plain text like '2027-01-15', so the visitor's own time zone can't shift them.
    const asDate = day => new Date(`${day}T12:00:00Z`);
    const words = (day, options) => asDate(day).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options }).replace(',', '');
    const longDay = day => words(day, { weekday: 'long', day: 'numeric', month: 'long' });
    function addDays(day, n) {
        const d = asDate(day);
        d.setUTCDate(d.getUTCDate() + n);
        return d.toISOString().slice(0, 10);
    }

    // When the sun sets near Ascot, to within a few minutes (the usual sunrise equation).
    function sunset(day) {
        const rad = Math.PI / 180, lat = 51.41 * rad, start = Date.UTC(2000, 0, 1, 12);
        const n = Math.round((asDate(day) - start) / 864e5) + 0.68 / 360;
        const m = (357.5291 + 0.98560028 * n) * rad;
        const sun = m + (282.9372 + 1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m)) * rad;
        const tilt = Math.asin(Math.sin(sun) * Math.sin(23.44 * rad));
        const turn = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))) / rad;
        const time = start + (n + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * sun) + turn / 360) * 864e5;
        return new Date(Math.round(time / 3e5) * 3e5)      // to the nearest five minutes
            .toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Europe/London' });
    }

    // ---------- The database ----------
    async function ask(name, body = {}) {
        const res = await fetch(`${DB.url}/rest/v1/rpc/${name}`, {
            method: 'POST',
            headers: { apikey: DB.key, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined
        });
        const text = await res.text();
        const data = text ? JSON.parse(text) : null;
        if (!res.ok) throw Object.assign(new Error((data && data.message) || res.status), { status: res.status });
        return data;
    }

    // Shows one thing at a time: a note, the form or the thank-you.
    function show(id) {
        ['note-loading', 'note-off', 'note-full', 'note-failed', 'book-form', 'book-done'].forEach(other => { $(other).hidden = other !== id; });
    }

    async function loadDays() {
        let answer;
        try {
            answer = await ask('get_free_dates');
        } catch (err) {
            console.error('Free days failed to load:', err);
            show(err.status === 404 ? 'note-off' : 'note-failed');      // 404: the database isn't set up for this yet
            return false;
        }
        free = (answer && answer.dates) || [];
        if (!answer || !answer.on) { show('note-off'); return false; }
        if (!free.length) { show('note-full'); return false; }
        if (!free.includes(chosen.first)) chosen.first = '';
        if (!free.includes(chosen.second)) chosen.second = '';
        if (!chosen.first) picking = 'first';
        month = (chosen.first || free[2] || free[0]).slice(0, 7);       // skips a month with only a day or two left
        drawMonth();
        show('book-form');
        return true;
    }

    // ---------- Calendar ----------
    function drawMonth() {
        const first = `${month}-01`;
        const body = $('cal-days');
        body.textContent = '';
        let day = addDays(first, -((asDate(first).getUTCDay() + 6) % 7));    // back to the Monday
        while (day.slice(0, 7) <= month) {
            const row = body.insertRow();
            for (let i = 0; i < 7; i++) {
                const cell = row.insertCell();
                if (day.slice(0, 7) === month) {
                    const mark = document.createElement(free.includes(day) ? 'button' : 'span');
                    mark.textContent = Number(day.slice(8));
                    if (mark.type) { mark.type = 'button'; mark.dataset.day = day; }
                    cell.append(mark);
                }
                day = addDays(day, 1);
            }
        }
        $('cal-title').textContent = words(first, { month: 'long', year: 'numeric' });
        $('cal-back').disabled = month <= free[0].slice(0, 7);
        $('cal-on').disabled = month >= free[free.length - 1].slice(0, 7);
        markChoices();
    }

    const dayButtons = () => [...$('cal-days').querySelectorAll('button')];

    // Brings everything that depends on the chosen days up to date.
    function markChoices() {
        const buttons = dayButtons();
        buttons.forEach(b => {
            const which = b.dataset.day === chosen.first ? 'first' : b.dataset.day === chosen.second ? 'second' : '';
            b.className = which;
            b.tabIndex = -1;                    // the arrow keys move between days, so Tab only stops here once
            b.setAttribute('aria-pressed', which !== '');
            b.setAttribute('aria-label', longDay(b.dataset.day) + (which ? `, ${which} choice` : ''));
        });
        const stop = buttons.find(b => b.dataset.day === chosen[picking]) || buttons.find(b => b.className) || buttons[0];
        if (stop) stop.tabIndex = 0;
        $('cal-key').textContent = buttons.length ? 'Days in white are free.' : 'Nothing free this month.';

        for (const which of ['first', 'second']) {
            $(`pick-${which}`).setAttribute('aria-pressed', which === picking);
        }
        $('pick-first').lastElementChild.textContent = chosen.first ? longDay(chosen.first) : 'Pick a day above';
        $('pick-second').hidden = !chosen.first;
        $('pick-second').lastElementChild.textContent = chosen.second ? longDay(chosen.second)
            : picking === 'second' ? 'Now pick another day above' : 'Add one, in case the weather turns';
        $('drop-second').hidden = !chosen.second;

        $('sunset-note').hidden = !chosen.first;
        if (chosen.first) $('sunset-note').textContent = `The sun sets at about ${sunset(chosen.first)} that day.`;
        $('book-summary').textContent = chosen.first ? `You're asking for ${askedFor()}.` : 'Pick a day in the calendar first.';
    }

    const askedFor = () => longDay(chosen.first) + PARTS[fields.part.value] + (chosen.second ? `, or ${longDay(chosen.second)}` : '');

    function pickDay(day) {
        const other = picking === 'first' ? 'second' : 'first';
        if (day === chosen[other]) {
            if (other === 'first' && !chosen.second) return;    // already the first choice
            chosen[other] = chosen[picking];                    // swap them round
        }
        chosen[picking] = day;
        tell('');
        markChoices();
    }

    function goTo(day) {
        if (day.slice(0, 7) !== month) { month = day.slice(0, 7); drawMonth(); }
        const buttons = dayButtons();
        buttons.forEach(b => { b.tabIndex = b.dataset.day === day ? 0 : -1; });
        const button = buttons.find(b => b.dataset.day === day);
        if (button) button.focus();
    }

    function moveMonth(n) {
        const d = asDate(`${month}-01`);
        d.setUTCMonth(d.getUTCMonth() + n);
        month = d.toISOString().slice(0, 7);
        drawMonth();
    }

    $('cal-back').addEventListener('click', () => moveMonth(-1));
    $('cal-on').addEventListener('click', () => moveMonth(1));
    $('cal-days').addEventListener('click', e => { if (e.target.dataset.day) pickDay(e.target.dataset.day); });
    $('cal-days').addEventListener('keydown', e => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (!step || !e.target.dataset.day) return;
        e.preventDefault();
        let day = addDays(e.target.dataset.day, step);
        while (!free.includes(day) && day >= free[0] && day <= free[free.length - 1]) day = addDays(day, step);
        if (free.includes(day)) goTo(day);
    });

    $('pick-first').addEventListener('click', () => { picking = 'first'; markChoices(); });
    $('pick-second').addEventListener('click', () => { picking = 'second'; markChoices(); });
    $('drop-second').addEventListener('click', () => { chosen.second = ''; picking = 'first'; markChoices(); $('pick-second').focus(); });
    form.addEventListener('change', e => { if (e.target.name === 'part') markChoices(); });
    $('try-again').addEventListener('click', () => { show('note-loading'); loadDays(); });

    // ---------- Sending ----------
    // The line under the button. withEmail adds a link that opens an email with everything already typed.
    function tell(text, withEmail) {
        const line = $('book-status');
        line.textContent = text;
        if (!withEmail) return;
        const body = [`Date: ${chosen.first ? askedFor() : 'not picked yet'}`, `Job: ${fields.job.value || 'Not specified'}`, `Where: ${fields.place.value}`,
            `Phone: ${fields.phone.value || 'Not given'}`, '', fields.details.value, '', fields.name.value].join('\n');
        const link = document.createElement('a');
        link.href = `mailto:${EMAIL}?subject=${encodeURIComponent('Shoot date request')}&body=${encodeURIComponent(body)}`;
        link.textContent = 'Email it to us instead';
        line.append(' ', link, '.');
    }

    // What the database says when it turns a request away, in plain words.
    const FIELD_PROBLEMS = {
        name: 'Please add your name.',
        email: "That email address doesn't look right. Please check it.",
        place: 'Please add where the shoot is. A postcode or the nearest town is fine.',
        details: 'That description is a bit long. Please keep it under 3,000 characters.'
    };
    async function explain(err) {
        const taken = { 'date taken': 'first', 'backup taken': 'second' }[err.message];
        if (taken) {
            const day = longDay(chosen[taken]);
            chosen[taken] = '';
            if (!await loadDays()) return;
            tell(taken === 'first'
                ? `Sorry, ${day} has just gone. Pick another day and send it again. Everything else you typed is still here.`
                : `Sorry, your second choice (${day}) has just gone. Pick another, or send it with just the first.`);
            $('book').scrollIntoView();
            const stop = $('cal-days').querySelector('[tabindex="0"]');
            if (stop) stop.focus({ preventScroll: true });
        } else if (FIELD_PROBLEMS[err.message]) {
            tell(FIELD_PROBLEMS[err.message]);
            fields[err.message].focus();
        } else if (err.message === 'already waiting') {
            tell("You already have three requests with us, and we'll reply to those first. Need to add something?", true);
        } else if (err.message === 'requests are off') {
            tell("We've just stopped taking date requests online.", true);
        } else if (err.message === 'too many requests') {
            tell("We've had a lot of requests in the last hour, so this one didn't go through.", true);
        } else {
            tell("That didn't send. Check your connection and try again.", true);
        }
    }

    // Email the request through Formspree too, so it lands in the inbox like a form enquiry.
    // It's already saved by now, so nothing is lost if this doesn't go.
    function emailUs(r) {
        fetch(FORMSPREE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                name: r.p_name,
                email: r.p_email,
                phone: r.p_phone || 'Not given',
                job: r.p_service || 'Not specified',
                where: r.p_place,
                when: askedFor(),
                message: r.p_details || 'No details given',
                next: 'Nothing is booked yet. Confirm it or turn it down in the Calendar tab of the dashboard.',
                _subject: `New date request from ${r.p_name} (ascotvisuals): ${longDay(r.p_date)}`
            })
        }).catch(err => console.error('Date request email failed:', err));
    }

    function thank(name, email) {
        $('done-title').textContent = `Thanks${name ? `, ${name.split(/\s+/)[0]}` : ''}. We've got your request.`;
        $('done-asked').textContent = `You asked for ${askedFor()}. It isn't booked yet. Here's what happens next.`;
        $('done-email').textContent = email;
        show('book-done');
        $('book').scrollIntoView();
        $('book-done').focus({ preventScroll: true });
    }

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (!chosen.first) {
            tell('Pick a day in the calendar first.');
            $('book').scrollIntoView();
            const stop = $('cal-days').querySelector('[tabindex="0"]');
            if (stop) stop.focus({ preventScroll: true });
            return;
        }
        const text = name => fields[name].value.trim();
        if (fields._gotcha.value) { thank(text('name'), text('email')); return; }   // a bot: pretend it worked, send nothing

        const request = {
            p_date: chosen.first,
            p_backup: chosen.second || null,
            p_part_of_day: fields.part.value,
            p_service: text('job') || null,
            p_place: text('place'),
            p_details: text('details') || null,
            p_name: text('name'),
            p_email: text('email'),
            p_phone: text('phone') || null
        };
        sendButton.disabled = true;
        tell('Sending…');
        try {
            await ask('request_shoot', request);
            emailUs(request);
            if (window.track) window.track('Enquiry sent', { form: 'date request' }, true);
            thank(request.p_name, request.p_email);
        } catch (err) {
            console.error('Date request failed:', err);
            await explain(err);
        } finally {
            sendButton.disabled = false;
        }
    });

    // ---------- Start ----------
    // Links like /book/?job=property open with the type of job already chosen.
    const job = (new URLSearchParams(location.search).get('job') || '').toLowerCase();
    const match = job && [...fields.job.options].find(o => o.text.toLowerCase().startsWith(job));
    if (match) match.selected = true;

    show('note-loading');
    loadDays();
})();
