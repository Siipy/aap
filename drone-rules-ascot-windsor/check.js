/* "Check a postcode" box on the drone guide.
   Looks the postcode up with postcodes.io, puts a pin on the map and says which zone it falls in.
   The zones are the shapes drawn in the page, so the answer always matches the map. */
(() => {
    const form = document.getElementById('check');
    const out = document.getElementById('check-result');
    const map = document.getElementById('zone-map');
    const pin = document.getElementById('pin');
    const input = form.elements.postcode;
    const button = form.querySelector('button');

    // The map is Web Mercator, 1000 units wide, with its top left corner at 51.545 N, 0.90 W.
    const SCALE = 133245.99887;
    const rad = deg => deg * Math.PI / 180;
    const north = lat => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2));
    const METRES = 29.84;          // one map unit on the ground
    const NEAR = 300 / METRES;     // closer to an edge than this and the exact spot matters

    const toMap = (lat, lon) => {
        const point = map.createSVGPoint();
        point.x = SCALE * rad(lon + 0.90);
        point.y = SCALE * (north(51.545) - north(lat));
        return point;
    };

    const shape = name => map.querySelector(`[data-zone="${name}"]`);

    const distanceToEdge = (path, point) => {
        const length = path.getTotalLength();
        let nearest = Infinity;
        for (let at = 0; at <= length; at += 2) {
            const edge = path.getPointAtLength(at);
            nearest = Math.min(nearest, Math.hypot(edge.x - point.x, edge.y - point.y));
        }
        return nearest;
    };

    const ZONES = {
        windsor: ['the restricted area around Windsor Castle', 'No drone can fly here without permission from the Metropolitan Police, whatever it weighs.'],
        sandhurst: ['the no-drone area around the Royal Military Academy Sandhurst', 'It started on 24 December 2026. Flying here without permission is an offence.'],
        heathrow: ['Heathrow’s flight restriction zone', 'Flights need a permit, and Heathrow asks for at least 14 days’ notice.'],
        waltham: ['White Waltham Airfield’s flight restriction zone', 'Flights need the airfield’s approval first. It replies within three days, or the next day for a higher fee.'],
        fairoaks: ['Fairoaks Airport’s flight restriction zone', 'Flights need the airport’s approval first, which can take three working days.'],
        blackbushe: ['Blackbushe Airport’s flight restriction zone', 'Flights need the airport’s approval first, with 72 hours’ notice.'],
        farnborough: ['Farnborough Airport’s flight restriction zone', 'Flights need the airport’s approval first.']
    };

    const say = (heading, lines, link) => {
        out.replaceChildren();
        const strong = document.createElement('strong');
        strong.textContent = heading;
        out.append(strong);
        lines.filter(Boolean).forEach(line => {
            const p = document.createElement('p');
            p.textContent = line;
            out.append(p);
        });
        if (link) {
            const p = document.createElement('p');
            const a = document.createElement('a');
            a.href = '../#contact';
            a.textContent = link;
            p.append(a);
            out.append(p);
        }
        out.hidden = false;
    };

    const describe = (postcode, point) => {
        const inside = [], near = [];
        for (const [name, [label, detail]] of Object.entries(ZONES)) {
            const path = shape(name);
            const isIn = path.isPointInFill(point);
            if (isIn) inside.push([name, label, detail]);
            if (distanceToEdge(path, point) < NEAR) near.push([name, label, isIn]);
        }
        const inRaceArea = shape('race').isPointInFill(point);
        const inPark = shape('greatpark').isPointInFill(point);
        const race = inRaceArea && 'In Royal Ascot week a temporary restriction has covered this postcode as well. The 2027 meeting runs from 15 to 19 June.';
        const park = inPark && 'It is also in or beside Windsor Great Park, where drones need the estate’s permission.';

        if (inside.length) {
            const edge = near.some(zone => zone[2]) && 'It is close to the edge, so the exact address matters.';
            say(`${postcode} is inside ${inside.map(zone => zone[1]).join(' and ')}.`,
                [...inside.map(zone => zone[2]), edge, park, race], 'Need photos here? Send us the address');
            return inside.map(zone => zone[0]).join(' and ');
        }
        if (near.length) {
            say(`${postcode} is just outside ${near.map(zone => zone[1]).join(' and ')}.`,
                ['It is within about 300 metres of the edge, so the exact address needs checking before anyone flies.', park, race], 'Send us the address and we’ll check it');
            return `near ${near.map(zone => zone[0]).join(' and ')}`;
        }
        say(`${postcode} is outside every permanent zone on this map.`,
            ['The normal rules below still apply, and you need the landowner’s permission to take off.', park, race], 'Need photos here? Get a quote');
        return race ? 'clear, Royal Ascot week only' : 'clear';
    };

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const typed = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        pin.setAttribute('hidden', '');
        if (!/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(typed)) {
            say('That doesn’t look like a full postcode.', ['Type the whole thing, for example SL5 7JX.']);
            input.focus();
            return;
        }
        button.disabled = true;
        let result = 'not found';
        try {
            const response = await fetch(`https://api.postcodes.io/postcodes/${typed}`);
            if (response.status === 404) {
                say('We couldn’t find that postcode.', ['Check the spelling and try again. Very new postcodes can be missing.']);
            } else if (!response.ok) {
                throw new Error(response.status);
            } else {
                const { postcode, latitude, longitude } = (await response.json()).result;
                const point = latitude === null ? null : toMap(latitude, longitude);
                if (!point || point.x < 0 || point.x > 1000 || point.y < 0 || point.y > 858) {
                    result = 'off the map';
                    say(`${postcode} is off this map.`, ['Send us the address and we’ll check the airspace there for you.'], 'Send us the address');
                } else {
                    pin.setAttribute('transform', `translate(${point.x.toFixed(1)} ${point.y.toFixed(1)})`);
                    pin.removeAttribute('hidden');
                    result = describe(postcode, point);
                }
            }
        } catch (error) {
            result = 'lookup failed';
            say('The postcode lookup isn’t answering.', ['Try again in a minute, or find the place in the list below.']);
        }
        button.disabled = false;
        // Counts how often each answer comes up. The postcode itself is never sent.
        if (window.track) window.track('Postcode checked', { result });
    });
})();
