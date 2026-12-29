// Website chat. Talks to the ascot-chat Supabase Edge Function (see CHAT-SETUP.md),
// which holds the OpenAI key. Nothing secret lives in this file.
(function () {
    'use strict';

    const config = window.ASCOT_CHAT || {};
    const ENDPOINT = config.endpoint;
    const FORMSPREE = config.formspree;           // emails each chat enquiry, like the contact form
    const CONTACT_EMAIL = 'hello@ascotphotography.uk';
    const STORE_KEY = 'ascot-chat-v1';
    const GREETING = "Hi. Ask anything about drone photography or film for your project, or tell us what you need and we'll put a quote together.";
    const STARTERS = ['What does a property shoot include?', 'Do you travel outside Berkshire?', "I'd like a quote"];

    if (!ENDPOINT) return;

    let messages = [];      // { role: 'user' | 'assistant', content }
    let leadSent = false;
    let conversationId = null;
    let busy = false;

    try {
        const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
        if (saved && Array.isArray(saved.messages)) {
            messages = saved.messages;
            leadSent = Boolean(saved.leadSent);
            conversationId = saved.conversationId || null;
        }
    } catch (e) { /* private mode: start fresh */ }

    function newId() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
    }
    if (!conversationId) conversationId = newId();

    function persist() {
        try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ messages, leadSent, conversationId })); } catch (e) { /* ignore */ }
    }

    // ---------- Build the widget ----------
    const launch = document.createElement('button');
    launch.className = 'chat-launch';
    launch.type = 'button';
    launch.setAttribute('aria-controls', 'chat-panel');
    launch.setAttribute('aria-expanded', 'false');
    launch.innerHTML = 'Ask us a question <span class="mono">Chat</span>';

    const panel = document.createElement('section');
    panel.className = 'chat-panel';
    panel.id = 'chat-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Chat with ascotvisuals');
    panel.innerHTML = `
        <div class="chat-head">
            <div>
                <h2>Ask us anything</h2>
                <p class="mono">Automated replies, real people behind them</p>
            </div>
            <button class="chat-close" type="button">Close</button>
        </div>
        <div class="chat-log" aria-live="polite"></div>
        <form class="chat-form">
            <textarea rows="1" maxlength="1200" placeholder="Type your question" aria-label="Your message"></textarea>
            <button class="btn" type="submit">Send</button>
        </form>
        <p class="chat-foot">An AI (OpenAI) answers, and chats are saved so we can follow up. <a href="/privacy/">Privacy</a>. Prefer email? <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>`;

    document.body.append(launch, panel);

    const log = panel.querySelector('.chat-log');
    const form = panel.querySelector('.chat-form');
    const input = form.querySelector('textarea');
    const sendBtn = form.querySelector('button');

    function addBubble(role, text, extraClass = '') {
        const el = document.createElement('div');
        el.className = `chat-msg ${role === 'user' ? 'from-you' : 'from-us'} ${extraClass}`.trim();
        const label = document.createElement('span');
        label.className = 'mono';
        label.textContent = 'ascotvisuals';
        el.append(label, document.createTextNode(text));
        log.appendChild(el);
        log.scrollTop = log.scrollHeight;
        return el;
    }

    function addNote(text) {
        const el = document.createElement('div');
        el.className = 'chat-msg note';
        el.textContent = text;
        log.appendChild(el);
        log.scrollTop = log.scrollHeight;
    }

    function render() {
        log.innerHTML = '';
        addBubble('assistant', GREETING);
        if (!messages.length) {
            const starters = document.createElement('div');
            starters.className = 'chat-starters';
            STARTERS.forEach(text => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = text;
                b.addEventListener('click', () => send(text));
                starters.appendChild(b);
            });
            log.appendChild(starters);
        }
        messages.forEach(m => addBubble(m.role, m.content));
        if (leadSent) addNote('Your enquiry has been sent. We usually reply within a day.');
    }

    function open() {
        if (panel.hidden && window.track) window.track('Chat opened');
        panel.hidden = false;
        launch.hidden = true;
        launch.setAttribute('aria-expanded', 'true');
        document.body.classList.add('chat-open');
        render();
        input.focus();
    }

    function close() {
        panel.hidden = true;
        launch.hidden = false;
        launch.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('chat-open');
        launch.focus();
    }

    // Email the enquiry through Formspree too, so it lands in the inbox like a form enquiry.
    function emailLead(lead) {
        if (!FORMSPREE) return;
        const transcript = messages.map(m => `${m.role === 'user' ? 'Visitor' : 'Chat'}: ${m.content}`).join('\n\n');
        fetch(FORMSPREE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                name: lead.name,
                email: lead.email,
                phone: lead.phone || 'Not given',
                job: lead.service || 'Not specified',
                where: lead.location || 'Not given',
                when: lead.timing || 'Not given',
                message: lead.details || '',
                transcript,
                _subject: `New chat enquiry from ${lead.name} (ascotvisuals)`
            })
        }).catch(err => console.error('Chat enquiry email failed:', err));
    }

    async function send(text) {
        text = String(text || '').trim();
        if (!text || busy) return;
        busy = true;
        sendBtn.disabled = true;
        const starters = log.querySelector('.chat-starters');
        if (starters) starters.remove();

        messages.push({ role: 'user', content: text });
        if (window.track) window.track('Chat message sent');
        persist();
        const mine = addBubble('user', text);
        input.value = '';
        input.style.height = '';
        const typing = addBubble('assistant', '', 'chat-typing');

        try {
            const res = await fetch(ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messages: messages.slice(-24), leadSent, conversationId })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.reply) throw new Error(data.detail || data.error || res.status);
            typing.remove();
            messages.push({ role: 'assistant', content: data.reply });
            addBubble('assistant', data.reply);
            if (data.lead) {
                leadSent = true;
                emailLead(data.lead);
                if (window.track) window.track('Chat enquiry', null, true);
                addNote('Your enquiry has been sent. We usually reply within a day.');
            }
            persist();
        } catch (err) {
            console.error('Chat failed:', err);
            typing.remove();
            mine.remove();
            messages.pop();   // let them try the same message again
            persist();
            addNote(`Sorry, the chat isn't working right now. Please email ${CONTACT_EMAIL} or use the form on this page.`);
            // Open the site with #chat-debug to see the reason (handy when setting up).
            if (location.hash === '#chat-debug') addNote(`Reason: ${err.message}`);
            input.value = text;
        } finally {
            busy = false;
            sendBtn.disabled = false;
        }
    }

    launch.addEventListener('click', open);
    panel.querySelector('.chat-close').addEventListener('click', close);
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    form.addEventListener('submit', e => {
        e.preventDefault();
        send(input.value);
    });
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send(input.value);
        }
    });
    input.addEventListener('input', () => {
        input.style.height = '';
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    });
})();
