const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
function setup(mode = 'saveas') {
    const events = [], trace = [], messages = [], fields = new Set();
    const window = { favicondlTrack(event) { events.push(event); } };
    const navigator = { clipboard: { async writeText() { throw Error('denied'); } } };
    const document = {
        readyState: 'loading', addEventListener() {},
        querySelector: () => ({ value: mode }),
        getElementById: () => null,
        createElement: () => ({ style: {}, select() {}, remove() { fields.delete(this); } }),
        body: { appendChild(el) { fields.add(el); }, removeChild(el) { fields.delete(el); } },
        execCommand: () => false
    };
    const sandbox = { window, navigator, document, URL, setTimeout() {}, clearTimeout() {},
        async fetch(url) {
            trace.push('fetch ' + url);
            return { ok: url !== 'bad', blob: async () => new Blob(['icon']) };
        } };
    const Tool = vm.runInNewContext(source + '\nFaviconTool', sandbox);
    const tool = Object.assign(Object.create(Tool.prototype), {
        currentDomain: 'example.org', selectedIconUrl: 'chosen', currentSize: 32, currentLang: 'en',
        showToast(s) { messages.push(s); },
        setDownloadButtonLoading(b) { this.busy = b; },
        async normalizeIconBlob(blob) { return blob; },
        async fetchFaviconViaWorker() { return { proxyUrl: 'proxy' }; },
        triggerDownload() { trace.push('browser'); },
    });
    const stream = {
        async write(bytes) { trace.push('write ' + bytes.byteLength); },
        async close() { trace.push('close'); },
        async abort() { trace.push('abort'); }
    };
    window.showSaveFilePicker = async () => {
        trace.push('picker');
        return { async createWritable() { trace.push('open'); return stream; } };
    };
    return { tool, events, window, trace, messages, stream, fields, document, navigator };
}

test('Save As opens first and commits the selected icon once', async () => {
    const s = setup();
    await s.tool.downloadFavicon();
    assert.deepEqual(s.trace, ['picker','fetch chosen','open','write 4','close']);
    assert.deepEqual(s.events, ['favicon_download']);
    assert.equal(s.tool.busy, false);
});

test('picker cancellation stops before network or download', async () => {
    const s = setup();
    s.window.showSaveFilePicker = async () => { throw Object.assign(Error(), {name:'AbortError'}); };
    await s.tool.downloadFavicon();
    assert.deepEqual([s.trace,s.events,s.messages], [[],[],[]]);
    assert.equal(s.tool.busy, false);
});

test('picker unavailable or denied gives guidance without starting another download', async () => {
    for (const picker of [undefined, async () => { throw Error('permission'); }]) {
        const s = setup();
        s.window.showSaveFilePicker = picker;
        await s.tool.downloadFavicon();
        assert.deepEqual([s.trace,s.events], [[],[]]);
        assert.equal(s.messages.length, 1);
        assert.equal(s.tool.busy, false);
    }
});

test('failed write or close aborts without reopening or counting', async () => {
    for (const action of ['write', 'close']) {
        const s = setup();
        s.stream[action] = async () => { throw Error('disk'); };
        await s.tool.downloadFavicon();
        assert.equal(s.trace.filter(x => x === 'open').length, 1);
        assert.equal(s.trace.at(-1),'abort');
        assert.deepEqual(s.events, []);
        assert.equal(s.messages.length,1);
        assert.equal(s.tool.busy, false);
    }
});

test('source fallback reuses the original picker handle', async () => {
    const s = setup();
    s.tool.selectedIconUrl = 'bad';
    await s.tool.downloadFavicon();
    assert.deepEqual(s.trace, ['picker','fetch bad','fetch proxy','open','write 4','close']);
    assert.deepEqual(s.events, ['favicon_download']);
});

test('no usable source leaves the destination untouched in either mode', async () => {
    for (const mode of ['browser', 'saveas']) {
        const s = setup(mode);
        s.tool.selectedIconUrl = 'bad';
        s.tool.fetchFaviconViaWorker = async () => null;
        s.tool.getFaviconSources = () => [];
        await s.tool.downloadFavicon();
        assert.deepEqual(s.trace, mode === 'browser' ? ['fetch bad'] : ['picker', 'fetch bad']);
        assert.deepEqual(s.events, []);
        assert.equal(s.messages.length, 1);
        assert.equal(s.tool.busy, false);
    }
});

test('write stream failure cannot trigger a second attempt or an ordinary download', async () => {
    const s = setup();
    s.window.showSaveFilePicker = async () => ({
        async createWritable() { s.trace.push('failed'); throw Error('denied'); }
    });
    await s.tool.downloadFavicon();
    assert.deepEqual(s.trace, ['fetch chosen','failed']);
    assert.deepEqual(s.events, []);
    assert.equal(s.messages.length,1);
});

test('failed copy hides the green check and success restores it', async () => {
    const s = setup();
    const check = {style:{}};
    const toast = {style:{},querySelector() { return check; }};
    s.document.getElementById = id => id === 'success-toast' ? toast : {};
    delete s.tool.showToast;
    await s.tool.copyToClipboard('example');
    assert.equal(check.style.display,'none');
    s.navigator.clipboard.writeText = async () => {};
    await s.tool.copyToClipboard('example');
    assert.equal(check.style.display,'');
});

test('browser mode preserves direct download without claiming a disk save', async () => {
    const s = setup('browser');
    await s.tool.downloadFavicon();
    assert.deepEqual(s.trace, ['fetch chosen','browser']);
    assert.deepEqual(s.events, ['favicon_download']);
    assert.doesNotMatch(s.messages[0],/^Saved/);
});

test('clipboard rejected and fallback false or throwing never counts a copy', async () => {
    for (const exec of [() => false, () => { throw Error('denied'); }]) {
        const s = setup();
        s.document.execCommand = exec;
        await s.tool.copyToClipboard('example', {event:'copy_snippet'});
        assert.deepEqual(s.events, []);
        assert.equal(s.fields.size,0);
        assert.equal(s.messages.length,1);
        assert.doesNotMatch(s.messages[0], /^Copied/);
    }
});

test('successful clipboard and fallback paths count once and clean up', async () => {
    for (const native of [true,false]) {
        const s = setup();
        if (native) s.navigator.clipboard.writeText = async () => {};
        else s.document.execCommand = () => true;
        await s.tool.copyToClipboard('example', {event:'copy_snippet'});
        assert.deepEqual(s.events,['copy_snippet']);
        assert.equal(s.fields.size,0);
    }
});
