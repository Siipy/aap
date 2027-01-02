// The "Your shoot" card in the client portal: the date, time and place, and the forecast once the day is close.
// It's an extra: if anything here fails, the card or the forecast just doesn't show and the rest of the portal works.
// Uses DB, $ and el from index.html.
(() => {
    'use strict';

    const FORECAST_DAYS = 8;            // the forecast is only worth showing this close to the day
    const DAYTIME = [9, 17];            // hours to look at when the shoot has no time yet
    const SHOOT_HOURS = 3;              // hours to look at when it does
    const MPH = 2.237;                  // metres a second to miles an hour
    let latest = '';

    // Days are plain text like '2027-01-15', so the visitor's own time zone can't shift them.
    const asDate = day => new Date(`${day}T12:00:00Z`);
    const londonDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(time);
    const daysAway = day => Math.round((asDate(day) - asDate(londonDay(new Date()))) / 864e5);
    const longDay = day => asDate(day).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');

    async function getJson(url, options) {
        const res = await fetch(url, options);
        if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
        return res.json();
    }

    window.showShoot = async code => {
        latest = code;
        $('shoot').hidden = true;
        try {
            const shoot = await getJson(`${DB.url}/rest/v1/rpc/get_shoot_by_code`, {
                method: 'POST',
                headers: { apikey: DB.key, 'Content-Type': 'application/json' },
                body: JSON.stringify({ p_code: code })
            });
            if (shoot && code === latest) showCard(shoot, code);
        } catch (err) {
            console.error('Shoot date failed to load:', err);
        }
    };

    function showCard(shoot, code) {
        const away = daysAway(shoot.date);
        const list = $('shootFacts');
        list.textContent = '';
        const add = (label, text, more) => {
            if (!text) return;
            const value = el('dd', '', text);
            if (more) value.append(' ', el('span', '', more));
            list.append(el('dt', '', label), value);
        };
        add('Date', longDay(shoot.date), away === 0 ? 'today' : away === 1 ? 'tomorrow' : away > 1 ? `in ${away} days` : '');
        add('Time', shoot.time);
        add('Place', shoot.area && !shoot.area.includes(' ') && /\d/.test(shoot.area) ? `${shoot.area} area` : shoot.area);

        $('shootTemp').textContent = '';
        $('shootSky').textContent = '';
        $('shootCredit').hidden = true;
        $('shootMove').hidden = away < 0;
        $('shootMove').firstChild.textContent = away > 2 ? "Need to move it? It's free up to 48 hours before. " : 'Has something changed? Let us know as soon as you can. ';
        $('shootEmail').href = `mailto:hello@ascotphotography.uk?subject=${encodeURIComponent(`My shoot on ${longDay(shoot.date)} (${code})`)}`;
        $('shoot').hidden = false;

        if (away < 0 || !shoot.area) return;
        if (away > FORECAST_DAYS) {
            const from = asDate(shoot.date);
            from.setUTCDate(from.getUTCDate() - FORECAST_DAYS);
            $('shootSky').textContent = `The forecast shows here from ${longDay(from.toISOString().slice(0, 10))}.`;
            return;
        }
        getForecast(shoot).then(f => {
            if (!f || code !== latest) return;
            $('shootTemp').textContent = `${f.temp}°`;
            $('shootSky').textContent = describe(f, shoot.windLimitMph || 20, away);
            $('shootCredit').hidden = false;
        }).catch(err => {
            console.error('Forecast failed to load:', err);
            if (code === latest) $('shootSky').textContent = "We're watching the forecast and will get in touch if the day needs to move.";
        });
    }

    // ---------- Forecast ----------
    // Only the town or first half of the postcode is ever looked up, never the full address.
    async function findPlace(area) {
        const half = /[A-Z]{1,2}\d[A-Z\d]?$/.exec(area);
        if (half) return (await getJson(`https://api.postcodes.io/outcodes/${half[0]}`)).result;
        const found = (await getJson(`https://api.postcodes.io/places?limit=20&q=${encodeURIComponent(area)}`)).result || [];
        const same = found.filter(p => (p.name_1 || '').toLowerCase() === area.toLowerCase());
        const fromAscot = p => Math.hypot(p.latitude - 51.41, (p.longitude + 0.68) * 0.62);
        const place = (same.length ? same : found).sort((a, b) => fromAscot(a) - fromAscot(b))[0];
        if (!place) throw new Error(`Couldn't find ${area}`);
        return place;
    }

    // An hour of the day in London, as a moment in time.
    function londonTime(day, hour) {
        const guess = Date.parse(`${day}T00:00:00Z`) + hour * 36e5;
        const shown = new Date(guess).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
        const [h, m] = shown.split(':').map(Number);
        return guess - (h + m / 60 - hour) * 36e5;
    }

    // "10:00", "2.30pm" and "10am" are understood. Anything else counts as no time.
    function startHour(time) {
        const t = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i.exec(time || '');
        if (!t || (!t[2] && !t[3])) return null;
        const hour = Number(t[1]) % (t[3] ? 12 : 24) + (/pm/i.test(t[3]) ? 12 : 0);
        return hour + Number(t[2] || 0) / 60;
    }

    async function getForecast(shoot) {
        const start = startHour(shoot.time);
        const from = londonTime(shoot.date, start === null ? DAYTIME[0] : start);
        const to = from + (start === null ? DAYTIME[1] - DAYTIME[0] : SHOOT_HOURS) * 36e5;
        if (to < Date.now()) return null;       // it's later the same day: the shoot is done

        const place = await findPlace(shoot.area);
        const data = await getJson(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${place.latitude.toFixed(2)}&lon=${place.longitude.toFixed(2)}`);

        // Entries are hourly for the first few days, then every six hours. Each one lasts until the next begins.
        const all = data.properties.timeseries.map(entry => ({ at: Date.parse(entry.time), ...entry.data }));
        const during = all.filter((entry, i) => all[i + 1] && entry.at < to && all[i + 1].at > from);
        if (!during.length) throw new Error('No forecast for that day yet');
        const next = during.map(entry => entry.next_1_hours || entry.next_6_hours).filter(Boolean);
        const mean = list => list.reduce((sum, n) => sum + n, 0) / list.length;
        return {
            temp: Math.round(mean(during.map(entry => entry.instant.details.air_temperature))),
            wind: Math.max(...during.map(entry => entry.instant.details.wind_speed)) * MPH,
            rain: next.reduce((sum, n) => sum + ((n.details && n.details.precipitation_amount) || 0), 0),
            sky: next.map(n => n.summary.symbol_code).join(' ')
        };
    }

    // One calm sentence about the weather, and one about what it means for the day.
    function describe(f, windLimit, away) {
        const has = pattern => pattern.test(f.sky);
        const sky = has(/thunder/) ? 'Thunder about' : has(/snow|sleet/) ? 'Snow or sleet about' : has(/rain/) ? (f.rain < 1 ? 'A little rain about' : 'Rain about')
            : has(/fog/) ? 'Fog about' : has(/partlycloudy/) || (has(/clearsky|fair/) && has(/cloudy/)) ? 'Dry with some cloud' : has(/cloudy/) ? 'Dry but cloudy' : 'Dry and clear';
        const wind = f.wind > windLimit ? 'strong wind' : f.wind > windLimit * .6 ? 'a breeze' : 'light wind';
        const poor = f.wind > windLimit || has(/thunder|snow|sleet|fog/) || (has(/rain/) && f.rain >= 1);
        const mixed = f.wind > windLimit * .8 || has(/rain/);
        const verdict = poor ? "It might not suit the shoot. We'll get in touch if the day needs to move, and that won't cost you anything."
            : mixed ? "We're keeping an eye on it and will get in touch if the day needs to move."
            : 'Looks good for the shoot.';
        return `${sky}, ${wind}. ${verdict}${away > 3 ? ' It can still change this far ahead.' : ''}`;
    }
})();
