document.addEventListener("DOMContentLoaded", () => {
    
    // --- STATE MANAGEMENT ---
    const getLocalData = () => JSON.parse(localStorage.getItem('naamjap_counts')) || {};
    const saveLocalData = (data) => localStorage.setItem('naamjap_counts', JSON.stringify(data));
    
    const getDateKey = (date) => {
        const d = new Date(date);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const countStat = (period) => {
        const data = getLocalData();
        let total = 0;
        const now = new Date();
        if (period === 'today') {
            return data[getDateKey(now)] || 0;
        } else if (period === 'week') {
            const currentDay = now.getDay() === 0 ? 6 : now.getDay() - 1;
            for (let i = 0; i <= currentDay; i++) {
                let d = new Date(now); d.setDate(now.getDate() - i);
                total += (data[getDateKey(d)] || 0);
            }
            return total;
        } else if (period === 'month') {
            const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            for (const key in data) { if (key.startsWith(monthKey)) total += data[key]; }
            return total;
        } else if (period === 'year') {
            const year = now.getFullYear();
            for (const key in data) { if (key.startsWith(year.toString())) total += data[key]; }
            return total;
        }
        return 0;
    };

    // --- UI ELEMENTS ---
    const sessionCountEl = document.getElementById('session-count');
    const sessionMalaEl = document.getElementById('session-mala');
    const todayEl = document.getElementById('today-count');
    const todayMalaEl = document.getElementById('today-mala');
    const weekEl = document.getElementById('week-count');
    const weekMalaEl = document.getElementById('week-mala');
    const monthEl = document.getElementById('month-count');
    const monthMalaEl = document.getElementById('month-mala');
    const yearEl = document.getElementById('year-count');
    const yearMalaEl = document.getElementById('year-mala');
    const micBtn = document.getElementById('mic-btn');
    const statusText = document.getElementById('status-text');
    const transcriptFeed = document.getElementById('transcript-feed');
    const beep = document.getElementById('beep-sound');
    const tapZone = document.getElementById('tap-zone');
    const resetSessionBtn = document.getElementById('reset-session-btn');

    // --- SESSION STATE ---
    let sessionCount = parseInt(sessionStorage.getItem('naamjap_session') || '0');
    const formatMala = (count) => `${Math.floor(count / 108)} Mala`;

    const renderStats = () => {
        if (sessionCountEl) sessionCountEl.innerText = sessionCount;
        if (sessionMalaEl) sessionMalaEl.innerText = formatMala(sessionCount);
        const tc = countStat('today'); if (todayEl) todayEl.innerText = tc; if (todayMalaEl) todayMalaEl.innerText = formatMala(tc);
        const wc = countStat('week');  if (weekEl)  weekEl.innerText = wc;  if (weekMalaEl)  weekMalaEl.innerText = formatMala(wc);
        const mc = countStat('month'); if (monthEl) monthEl.innerText = mc; if (monthMalaEl) monthMalaEl.innerText = formatMala(mc);
        const yc = countStat('year');  if (yearEl)  yearEl.innerText = yc;  if (yearMalaEl)  yearMalaEl.innerText = formatMala(yc);
    };

    const updateCount = (amount = 1) => {
        const data = getLocalData();
        const todayKey = getDateKey(new Date());
        data[todayKey] = (data[todayKey] || 0) + amount;
        saveLocalData(data);
        sessionCount += amount;
        sessionStorage.setItem('naamjap_session', sessionCount);
        if (window.pushDateToCloud) window.pushDateToCloud(todayKey, data[todayKey]);
        renderStats();
    };

    const triggerPopAnimation = () => {
        if (!sessionCountEl) return;
        sessionCountEl.classList.add('pop');
        try { beep.volume = 0.2; beep.currentTime = 0; beep.play().catch(()=>{}); } catch(e){}
        setTimeout(() => sessionCountEl.classList.remove('pop'), 150);
    };

    // ═══════════════════════════════════════════════════════════════
    //  VOICE RECOGNITION ENGINE
    //  Two strategies to handle speech-commands IndexedDB load bug:
    //  Strategy A: Patch transferRecognizer.words, use native listen()
    //  Strategy B: Load raw TF.js model, manual spectrogram inference
    // ═══════════════════════════════════════════════════════════════

    let activeListenRef = null;   // reference to whichever recognizer is listening
    let isListening = false;
    let lastCountedAt = 0;
    let callbacksFired = 0;       // self-verification counter
    const COUNT_COOLDOWN_MS = 1200;
    const DETECTION_THRESHOLD = 0.70;

    // Get saved labels (or use default)
    function getLabels() {
        try {
            const saved = localStorage.getItem('radha-naamjap-labels');
            if (saved) return JSON.parse(saved);
        } catch(e) {}
        return ['_background_noise_', 'radha'];
    }

    // Shared scoring handler
    function handleScores(scores, labels, radhaIdx) {
        callbacksFired++;
        const radhaScore = scores[radhaIdx] || 0;
        const pct = (radhaScore * 100).toFixed(0);

        // Show live confidence
        transcriptFeed.innerText = `Radha: ${pct}%`;

        // Log periodically
        if (callbacksFired % 30 === 1) {
            const all = Array.from(scores).map((s,i) => `${labels[i]||i}=${(s*100).toFixed(0)}%`).join(', ');
            console.log(`[NAAMJAP] frame#${callbacksFired} ${all}`);
        }

        // Count if above threshold + cooldown
        if (radhaScore > DETECTION_THRESHOLD) {
            const now = Date.now();
            if (now - lastCountedAt > COUNT_COOLDOWN_MS) {
                lastCountedAt = now;
                transcriptFeed.innerText = `🔔 Radha! (${pct}%)`;
                console.log(`[NAAMJAP] ✓ COUNTED! ${pct}%`);
                updateCount(1);
                triggerPopAnimation();
                document.body.style.transition = 'background .15s';
                document.body.style.background = 'rgba(240,155,48,0.12)';
                setTimeout(() => document.body.style.background = '', 400);
            }
        }
    }

    // ── STRATEGY A: speech-commands with words patch ──────────────
    async function tryStrategyA(baseRecognizer, labels, radhaIdx) {
        console.log('[NAAMJAP] Trying Strategy A (speech-commands + words patch)...');
        const tr = baseRecognizer.createTransfer('radha-naamjap');
        await tr.load('indexeddb://radha-naamjap');
        console.log('[NAAMJAP] Model loaded. wordLabels():', tr.wordLabels());

        // Patch internal words property if null
        if (!tr.wordLabels() || tr.wordLabels().length === 0) {
            tr.words = labels;
            console.log('[NAAMJAP] Patched words →', tr.wordLabels());
        }

        // Also try patching dataset.getVocabulary if it exists
        try {
            if (tr.dataset && typeof tr.dataset.getVocabulary === 'function') {
                console.log('[NAAMJAP] Dataset vocabulary:', tr.dataset.getVocabulary());
            }
        } catch(e) {}

        // Try listen() — this will throw if words is still broken
        await tr.listen(result => {
            handleScores(result.scores, labels, radhaIdx);
        }, {
            probabilityThreshold: 0,
            overlapFactor: 0.5,
            includeSpectrogram: false
        });

        activeListenRef = tr;
        console.log('[NAAMJAP] ✓ Strategy A: listen() started successfully');
        return true;
    }

    // ── STRATEGY B: raw TF.js model + manual inference ───────────
    async function tryStrategyB(baseRecognizer, labels, radhaIdx) {
        console.log('[NAAMJAP] Trying Strategy B (raw TF.js model)...');
        
        // Load the raw combined model
        let rawModel;
        try {
            rawModel = await tf.loadLayersModel('indexeddb://radha-raw-model');
            console.log('[NAAMJAP] Raw model loaded from IndexedDB');
        } catch(e1) {
            // Fallback: extract model from speech-commands load
            console.log('[NAAMJAP] Raw model not found, extracting from speech-commands...');
            const tr = baseRecognizer.createTransfer('radha-naamjap');
            await tr.load('indexeddb://radha-naamjap');
            rawModel = tr.model;
            // Save as raw for next time
            try { await rawModel.save('indexeddb://radha-raw-model'); } catch(e) {}
            console.log('[NAAMJAP] Extracted and saved raw model');
        }

        // Log model input shape for debugging
        const inputShape = rawModel.inputs[0].shape;
        console.log('[NAAMJAP] Raw model input shape:', inputShape);

        // Use base recognizer for audio capture with spectrograms
        await baseRecognizer.listen(result => {
            const specData = result.spectrogram.data;
            const frameSize = result.spectrogram.frameSize;
            const numFrames = Math.floor(specData.length / frameSize);

            tf.tidy(() => {
                // Create input tensor from spectrogram
                let input = tf.tensor(specData, [1, numFrames, frameSize, 1]);

                // Normalize (same as speech-commands library internally does)
                const moments = tf.moments(input);
                input = tf.div(
                    tf.sub(input, moments.mean),
                    tf.sqrt(tf.add(moments.variance, tf.scalar(0.001)))
                );

                // Run inference
                const output = rawModel.predict(input);
                const scores = Array.from(output.dataSync());
                handleScores(scores, labels, radhaIdx);
            });
        }, {
            includeSpectrogram: true,
            probabilityThreshold: 0,
            overlapFactor: 0.5,
            invokeCallbackOnNoiseAndUnknown: true
        });

        activeListenRef = baseRecognizer;
        console.log('[NAAMJAP] ✓ Strategy B: listening with raw model');
        return true;
    }

    // ── MAIN START FUNCTION ──────────────────────────────────────
    async function startSensing() {
        statusText.innerText = 'Loading AI model…';
        callbacksFired = 0;

        try {
            // Load base recognizer (needed for both strategies)
            const baseRecognizer = speechCommands.create('BROWSER_FFT');
            await baseRecognizer.ensureModelLoaded();
            console.log('[NAAMJAP] Base model loaded');

            const labels = getLabels();
            const radhaIdx = Math.max(labels.indexOf('radha'), 0);
            console.log('[NAAMJAP] Labels:', labels, 'radhaIdx:', radhaIdx);

            let success = false;

            // Try Strategy A first (simpler, lower overhead)
            try {
                success = await tryStrategyA(baseRecognizer, labels, radhaIdx);
            } catch(e) {
                console.warn('[NAAMJAP] Strategy A failed:', e.message);
            }

            // If Strategy A failed, try Strategy B
            if (!success) {
                try {
                    success = await tryStrategyB(baseRecognizer, labels, radhaIdx);
                } catch(e) {
                    console.error('[NAAMJAP] Strategy B failed:', e.message);
                }
            }

            if (!success) {
                throw new Error('All model loading strategies failed. Please re-train the model.');
            }

            isListening = true;
            micBtn.classList.add('listening');
            statusText.innerText = '🎤 AI Listening (Offline)';
            transcriptFeed.innerText = 'Listening for "Radha"…';
            requestWakeLock();

            // ── SELF-VERIFICATION ──
            // Check after 4 seconds that callbacks are actually firing
            setTimeout(() => {
                if (isListening && callbacksFired === 0) {
                    console.error('[NAAMJAP] ⚠ No callbacks fired after 4s! Model may be broken.');
                    statusText.innerText = '⚠ Model not responding — retrying…';
                    // Stop current listener and retry with Strategy B
                    try { activeListenRef.stopListening(); } catch(_) {}
                    tryStrategyB(baseRecognizer, labels, radhaIdx).then(() => {
                        statusText.innerText = '🎤 AI Listening (Offline)';
                        console.log('[NAAMJAP] ✓ Retry with Strategy B succeeded');
                    }).catch(e => {
                        statusText.innerText = '⚠ Voice detection failed. Re-train model.';
                        console.error('[NAAMJAP] Retry also failed:', e.message);
                    });
                } else if (isListening) {
                    console.log(`[NAAMJAP] ✓ Self-test passed: ${callbacksFired} callbacks in 4s`);
                }
            }, 4000);

        } catch (err) {
            console.error('[NAAMJAP] Error:', err);
            if (err.message && (err.message.includes('Cannot find') || err.message.includes('failed'))) {
                statusText.innerText = '⚠ No trained model found!';
                transcriptFeed.innerHTML = '';
                const trainLink = document.createElement('a');
                trainLink.href = './train.html';
                trainLink.style.cssText = 'display:block;text-align:center;color:#f09b30;margin-top:12px;font-weight:600;text-decoration:none;font-size:1.1rem;padding:12px;border:1.5px solid #f09b30;border-radius:12px;';
                trainLink.textContent = '🎤 Train Your "Radha" Model First';
                transcriptFeed.parentNode.insertBefore(trainLink, transcriptFeed.nextSibling);
            } else {
                statusText.innerText = 'Error: ' + err.message;
            }
        }
    }

    async function stopSensing() {
        isListening = false;
        if (activeListenRef) {
            try { activeListenRef.stopListening(); } catch(_) {}
            activeListenRef = null;
        }
        micBtn.classList.remove('listening');
        statusText.innerText = 'Tap Mic to Start Voice Counting';
        transcriptFeed.innerText = '';
        releaseWakeLock();
    }

    micBtn.addEventListener('click', () => {
        if (isListening) stopSensing();
        else startSensing();
    });

    // --- TAP ZONE ---
    if (tapZone) {
        tapZone.addEventListener('click', () => {
            updateCount(1);
            triggerPopAnimation();
        });
    }

    // --- RESET SESSION ---
    resetSessionBtn.addEventListener('click', () => {
        if(confirm("Reset current session counter?")) {
            sessionCount = 0;
            sessionStorage.setItem('naamjap_session', 0);
            renderStats();
        }
    });

    // --- HISTORY MODAL ---
    const historyBtn = document.getElementById('history-btn');
    const historyModal = document.getElementById('history-modal');
    const closeModal = document.getElementById('close-modal');
    const monthList = document.getElementById('month-list');
    const dateList = document.getElementById('date-list');

    const renderHistory = () => {
        const data = getLocalData();
        const sortedDates = Object.keys(data).sort((a, b) => new Date(b) - new Date(a));
        dateList.innerHTML = '';
        sortedDates.forEach(date => {
            const li = document.createElement('li');
            const dStr = new Date(date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
            const malas = Math.floor(data[date] / 108);
            li.innerHTML = `<span>${dStr}</span> <span class="count">${data[date]} <small>(${malas} Mala)</small></span>`;
            dateList.appendChild(li);
        });
        const monthlyData = {};
        for(const date in data) {
            const d = new Date(date);
            const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            monthlyData[mKey] = (monthlyData[mKey] || 0) + data[date];
        }
        const sortedMonths = Object.keys(monthlyData).sort((a, b) => b.localeCompare(a));
        monthList.innerHTML = '';
        sortedMonths.forEach(mKey => {
            const [y, m] = mKey.split('-');
            const mStr = new Date(y, m - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
            const malas = Math.floor(monthlyData[mKey] / 108);
            const li = document.createElement('li');
            li.innerHTML = `<span>${mStr}</span> <span class="count">${monthlyData[mKey]} <small>(${malas} Mala)</small></span>`;
            monthList.appendChild(li);
        });
    };

    historyBtn.addEventListener('click', () => { renderHistory(); historyModal.classList.remove('hidden'); });
    closeModal.addEventListener('click', () => { historyModal.classList.add('hidden'); });
    historyModal.addEventListener('click', (e) => { if(e.target === historyModal) historyModal.classList.add('hidden'); });

    // --- SCREEN WAKE LOCK ---
    let wakeLock = null;
    const requestWakeLock = async () => {
        try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch(e) {}
    };
    const releaseWakeLock = () => {
        if (wakeLock) { wakeLock.release().then(() => { wakeLock = null; }); }
    };

    renderStats();
    window.forceAppRender = () => { renderStats(); };
});
