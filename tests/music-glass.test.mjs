import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
test('Music Glass settings are isolated; disabling restores root and intensity is bounded', () => {
  let listener;
  let defaults;
  const toggles = [];
  const opacity = [];
  const root = {
    classList: {
      toggle: (name, on) => {
        if (name === 'music-glass') toggles.push(on);
      }
    },
    style: {setProperty: (key, value) => opacity.push(value), removeProperty() {}}
  };
  const c = vm.createContext({
    document: {documentElement: root, body: null, addEventListener() {}},
    chrome: {
      storage: {
        local: {
          get: (d, cb) => {
            const {appleShellEnabled, ...theme} = d;
            defaults = theme;
            cb({...d, appleShellEnabled: false});
          }
        },
        onChanged: {addListener: f => (listener = f)}
      }
    },
    MutationObserver: class {
      observe() {}
    },
    setInterval() {},
    setTimeout,
    URL
  });
  vm.runInContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), c);
  assert.deepEqual(Object.keys(defaults), [
    'musicGlassEnabled',
    'musicGlassArtwork',
    'musicGlassIntensity',
    'musicGlassHideScrollbar'
  ]);
  const count = toggles.length;
  listener({enabled: {newValue: false}}, 'local');
  assert.equal(toggles.length, count);
  listener({musicGlassEnabled: {newValue: false}, musicGlassIntensity: {newValue: 999}}, 'local');
  assert.equal(toggles.at(-1), false);
  assert.equal(opacity.at(-1), '1');
  listener({musicGlassEnabled: {newValue: true}}, 'local');
  assert.equal(toggles.at(-1), true);
});
test('Quick toggle state follows saved settings, rollback, and external changes', () => {
  const toggle = {checked: false, addEventListener: (name, f) => (toggle.change = f)};
  const status = {textContent: ''};
  let changed;
  const runtime = {};
  let fail = false;
  const scrollbar = {addEventListener() {}};
  const chrome = {
    runtime,
    storage: {
      local: {
        get: (d, cb) => cb({...d, musicGlassEnabled: false}),
        set: (data, cb) => {
          assert.deepEqual(Object.keys(data), ['musicGlassEnabled']);
          runtime.lastError = fail ? {message: 'failed'} : undefined;
          cb();
          runtime.lastError = undefined;
        }
      },
      onChanged: {
        addListener: f => {
          if (!changed) changed = f;
        }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/popup/music-glass-quick.js', import.meta.url), 'utf8'), {
    chrome,
    document: {
      getElementById: id =>
        ({
          musicGlassArtworkToggle: {addEventListener() {}},
          musicGlassScrollbarToggle: scrollbar,
          musicGlassQuickToggle: toggle,
          musicGlassQuickStatus: status
        })[id]
    }
  });
  assert.equal(toggle.checked, false);
  assert.equal(toggle.disabled, false);
  toggle.checked = true;
  toggle.change();
  assert.equal(toggle.checked, true);
  fail = true;
  toggle.checked = false;
  toggle.change();
  assert.equal(toggle.checked, true);
  assert.ok(status.textContent);
  changed({musicGlassEnabled: {newValue: false}}, 'local');
  assert.equal(toggle.checked, false);
});
test('Artwork is baked once per URL and stale image loads cannot redraw', () => {
  let poll;
  let listener;
  let draws = 0;
  const images = [];
  let url = 'https://i.ytimg.com/a.jpg';
  const body = {
    prepend(el) {
      el.parentNode = body;
    }
  };
  const document = {
    hidden: false,
    body,
    documentElement: {classList: {toggle() {}}, style: {setProperty() {}, removeProperty() {}}},
    addEventListener() {},
    querySelector() {
      return {src: url};
    },
    createElement() {
      return {
        setAttribute() {},
        remove() {},
        getContext() {
          return {
            clearRect() {},
            drawImage() {
              draws++;
            }
          };
        }
      };
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document,
    Image: class {
      constructor() {
        this.naturalWidth = 400;
        this.naturalHeight = 400;
        images.push(this);
      }
    },
    chrome: {storage: {local: {get: (d, cb) => cb(d)}, onChanged: {addListener: f => (listener = f)}}},
    setInterval: f => (poll = f),
    setTimeout,
    URL
  });
  assert.equal(images.length, 1);
  images[0].onload();
  poll();
  assert.equal(images.length, 1);
  assert.equal(draws, 1);
  url = 'https://i.ytimg.com/b.jpg';
  poll();
  assert.equal(images.length, 2);
  listener({musicGlassArtwork: {newValue: false}}, 'local');
  images[1].onload();
  assert.equal(draws, 1);
});
test('Artwork activation is blocked only while theme is enabled; controls remain usable', () => {
  const handlers = {};
  let changed;
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: {
      body: null,
      documentElement: {classList: {toggle() {}}, style: {setProperty() {}, removeProperty() {}}},
      addEventListener: (name, fn) => (handlers[name] = fn)
    },
    chrome: {
      storage: {
        local: {get: (d, cb) => cb({...d, appleShellEnabled: false})},
        onChanged: {addListener: f => (changed = f)}
      }
    },
    setInterval() {},
    setTimeout,
    URL
  });
  let stopped = 0;
  const event = {
    type: 'click',
    composedPath: () => [{matches: () => true}],
    preventDefault() {
      stopped++;
    },
    stopImmediatePropagation() {
      stopped++;
    }
  };
  handlers.click(event);
  assert.equal(stopped, 2);
  handlers.click({...event, composedPath: () => [{matches: () => false}]});
  assert.equal(stopped, 2);
  changed({musicGlassEnabled: {newValue: false}}, 'local');
  handlers.click(event);
  assert.equal(stopped, 2);
});
test('theme reset writes only theme keys and shows the defaults', () => {
  const nodes = {};
  for (const id of ['musicGlassReset', 'musicGlassQuickStatus', 'musicGlassQuickToggle', 'musicGlassScrollbarToggle']) {
    nodes[id] = {
      dataset: {},
      addEventListener(name, fn) {
        this[name] = fn;
      }
    };
  }
  const writes = [];
  let fail = false;
  const runtime = {};
  vm.runInNewContext(
    fs.readFileSync(new URL('../extension/popup/music-glass-popup-details.js', import.meta.url), 'utf8'),
    {
      document: {getElementById: id => nodes[id]},
      chrome: {
        runtime,
        storage: {
          local: {
            get: (d, cb) => cb(d),
            set: (d, cb) => {
              writes.push(d);
              runtime.lastError = fail ? {} : undefined;
              cb();
              runtime.lastError = undefined;
            }
          },
          onChanged: {addListener() {}}
        }
      }
    }
  );
  nodes.musicGlassScrollbarToggle.checked = true;
  nodes.musicGlassReset.click();
  assert.ok(Object.keys(writes.at(-1)).every(k => k.startsWith('musicGlass') || k === 'appleAmbientEnabled'));
  assert.equal(writes.at(-1).appleAmbientEnabled, true, 'ジャケット背景 back to 動く');
  assert.equal(writes.at(-1).musicGlassIntensity, 65);
  assert.equal(nodes.musicGlassQuickToggle.checked, true);
  // It stands under 背景: a setting of another group is left as it is.
  assert.equal('musicGlassHideScrollbar' in writes.at(-1), false);
  assert.equal(nodes.musicGlassScrollbarToggle.checked, true);
  fail = true;
  nodes.musicGlassReset.click();
  assert.match(nodes.musicGlassQuickStatus.textContent, /リセットできません/);
});
test('Scrollbar setting saves and applies independently of the theme', () => {
  const handlers = {};
  const nodes = {};
  let changed;
  for (const id of [
    'musicGlassQuickToggle',
    'musicGlassQuickStatus',
    'musicGlassScrollbarToggle',
    'musicGlassArtworkToggle'
  ]) {
    nodes[id] = {
      dataset: {},
      addEventListener(name, fn) {
        this[name] = fn;
      }
    };
  }
  const state = {musicGlassEnabled: false, appleShellEnabled: false};
  const listeners = [];
  const chrome = {
    runtime: {},
    storage: {
      local: {
        get: (d, cb) => cb({...d, ...state}),
        set: (d, cb) => {
          Object.assign(state, d);
          cb();
          for (const f of listeners) {
            f(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, {newValue: v}])), 'local');
          }
        }
      },
      onChanged: {addListener: f => listeners.push(f)}
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: {
      body: null,
      documentElement: {
        classList: {toggle: (k, v) => (handlers[k] = v)},
        style: {setProperty() {}, removeProperty() {}}
      },
      addEventListener() {}
    },
    chrome,
    setInterval() {},
    setTimeout,
    URL
  });
  vm.runInNewContext(fs.readFileSync(new URL('../extension/popup/music-glass-quick.js', import.meta.url), 'utf8'), {
    document: {getElementById: id => nodes[id]},
    chrome
  });
  nodes.musicGlassScrollbarToggle.checked = true;
  nodes.musicGlassScrollbarToggle.change();
  assert.equal(handlers['music-glass-hide-scrollbar'], true);
  assert.equal(handlers['music-glass'], false);
  nodes.musicGlassScrollbarToggle.checked = false;
  nodes.musicGlassScrollbarToggle.change();
  assert.equal(handlers['music-glass-hide-scrollbar'], false);
});
test('Expanded controls follow rendered visibility rather than stale ARIA', () => {
  const classes = {};
  let observe;
  const style = {display: 'block', visibility: 'visible', opacity: '1'};
  const menu = {getClientRects: () => (style.display === 'none' ? [] : [{}])};
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: {
      body: null,
      documentElement: {
        classList: {toggle: (k, v) => (classes[k] = v)},
        style: {setProperty() {}, removeProperty() {}}
      },
      querySelector: s => (s === 'ytmusic-player-expanding-menu#expanding-menu' ? menu : null),
      addEventListener() {}
    },
    chrome: {storage: {local: {get: (d, cb) => cb(d)}, onChanged: {addListener() {}}}},
    MutationObserver: class {
      constructor(f) {
        observe = f;
      }
      observe() {}
      disconnect() {}
    },
    getComputedStyle: () => style,
    setInterval() {},
    setTimeout,
    URL
  });
  assert.equal(classes['music-glass-controls-open'], true);
  style.display = 'none';
  observe();
  assert.equal(classes['music-glass-controls-open'], false);
  style.display = 'block';
  style.opacity = '0';
  observe();
  assert.equal(classes['music-glass-controls-open'], true);
  style.opacity = '1';
  observe();
  assert.equal(classes['music-glass-controls-open'], true);
});

test('Scrolling home content is never clipped using a stale measured rectangle', () => {
  const css = fs.readFileSync(new URL('../extension/styles/music-glass.css', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /--mg-content-(?:top|bottom)-clip/);
  assert.doesNotMatch(js, /--mg-content-(?:top|bottom)-clip/);
  assert.match(css, /--mg-guide-bottom-clip/);
});

test('hidden Music Glass intervals perform no DOM queries', () => {
  const intervals = [];
  let queries = 0;
  const document = {
    hidden: true,
    documentElement: {classList: {toggle() {}}, style: {setProperty() {}, removeProperty() {}}},
    addEventListener() {},
    querySelector() {
      queries++;
      return null;
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document,
    chrome: {storage: {local: {get: (d, f) => f(d)}, onChanged: {addListener() {}}}},
    setInterval: f => intervals.push(f),
    setTimeout() {},
    URL
  });
  queries = 0;
  for (let i = 0; i < 100; i++) for (const f of intervals) f();
  assert.equal(queries, 0);
  document.hidden = false;
  for (const f of intervals) f();
  assert.ok(queries > 0);
});

test('master switch restores saved theme preferences and respects individual theme OFF', () => {
  let changed;
  let writes = 0;
  let removed = 0;
  const classes = {};
  const doc = {
    body: {
      prepend(el) {
        el.parentNode = this;
      }
    },
    documentElement: {classList: {toggle: (k, v) => (classes[k] = v)}, style: {setProperty() {}, removeProperty() {}}},
    addEventListener() {},
    querySelector() {
      return null;
    },
    createElement() {
      return {
        setAttribute() {},
        remove() {
          removed++;
        }
      };
    }
  };
  const chrome = {
    storage: {
      sync: {get: (d, f) => f({enabled: false})},
      local: {
        get: (d, f) => f({...d, musicGlassHideScrollbar: true, appleShellEnabled: false}),
        set() {
          writes++;
        }
      },
      onChanged: {addListener: f => (changed = f)}
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: doc,
    chrome,
    setInterval() {},
    setTimeout() {},
    URL
  });
  assert.equal(classes['music-glass'], false);
  assert.equal(classes['music-glass-hide-scrollbar'], false);
  changed({enabled: {newValue: true}}, 'sync');
  assert.equal(classes['music-glass'], true);
  assert.equal(classes['music-glass-hide-scrollbar'], true);
  changed({enabled: {newValue: false}}, 'sync');
  assert.equal(classes['music-glass'], false);
  assert.ok(removed > 0);
  changed({musicGlassEnabled: {newValue: false}}, 'local');
  changed({enabled: {newValue: true}}, 'sync');
  assert.equal(classes['music-glass'], false);
  assert.equal(writes, 0);
});

test('artwork requests CORS and retries without it; old accent clears on disable', () => {
  const images = [];
  const removed = [];
  const props = {};
  const contexts = [];
  let changed;
  const body = {
    prepend(el) {
      el.parentNode = this;
    }
  };
  const root = {
    classList: {toggle() {}},
    style: {
      setProperty(k, v) {
        props[k] = v;
      },
      removeProperty(k) {
        removed.push(k);
        delete props[k];
      }
    }
  };
  const ctx = {
    clearRect() {},
    drawImage() {},
    getImageData() {
      throw new Error('tainted');
    }
  };
  const doc = {
    hidden: false,
    body,
    documentElement: root,
    addEventListener() {},
    querySelector() {
      return {src: 'https://i.ytimg.com/a.jpg'};
    },
    createElement() {
      return {
        setAttribute() {},
        remove() {},
        getContext(type, options) {
          contexts.push({type, options});
          return ctx;
        }
      };
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: doc,
    Image: class {
      constructor() {
        this.naturalWidth = 100;
        this.naturalHeight = 100;
        images.push(this);
      }
    },
    chrome: {storage: {local: {get: (d, cb) => cb(d)}, onChanged: {addListener: f => (changed = f)}}},
    setInterval() {},
    setTimeout,
    URL
  });
  assert.equal(contexts[0].type, '2d');
  assert.equal(contexts[0].options.willReadFrequently, true);
  assert.equal(images[0].crossOrigin, 'anonymous');
  images[0].onerror();
  assert.equal(images.length, 2);
  assert.equal(images[1].crossOrigin, undefined);
  images[1].onload();
  assert.ok(removed.includes('--ytmls-art-accent'));
  props['--ytmls-art-accent'] = 'old';
  changed({musicGlassArtwork: {newValue: false}}, 'local');
  assert.equal(props['--ytmls-art-accent'], undefined);
});

test('Bright covers are darkened in the backdrop bitmap; dark covers are left as they are', () => {
  const shadeFor = value => {
    const fills = [];
    const images = [];
    const pixels = new Uint8ClampedArray(96 * 96 * 4).fill(value);
    const context = {
      clearRect() {},
      drawImage() {},
      getImageData: () => ({data: pixels}),
      fillRect() {
        fills.push(this.fillStyle);
      }
    };
    const document = {
      hidden: false,
      body: {
        prepend(el) {
          el.parentNode = this;
        }
      },
      documentElement: {classList: {toggle() {}}, style: {setProperty() {}, removeProperty() {}}},
      addEventListener() {},
      querySelector() {
        return {src: 'https://i.ytimg.com/a.jpg'};
      },
      createElement() {
        return {setAttribute() {}, remove() {}, dataset: {}, getContext: () => context};
      },
      dispatchEvent() {}
    };
    vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
      document,
      Event: class {},
      Image: class {
        constructor() {
          this.naturalWidth = 400;
          this.naturalHeight = 400;
          images.push(this);
        }
      },
      chrome: {storage: {local: {get: (d, cb) => cb(d)}, onChanged: {addListener() {}}}},
      setInterval() {},
      setTimeout,
      URL
    });
    images[0].onload();
    return fills;
  };
  const bright = shadeFor(230);
  assert.equal(bright.length, 1);
  assert.match(bright[0], /^rgba\(0,0,0,0\.(?:1\d*|2[0-5]?)\)$/);
  assert.deepEqual(shadeFor(40), []);
});
test('cover colors feed the drifting haze, which is added to the player page and removed with the theme', () => {
  const vars = {};
  let listener;
  const images = [];
  const pixels = new Uint8ClampedArray(96 * 96 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 200;
    pixels[i + 1] = 60;
    pixels[i + 2] = 40;
  }
  const context = {clearRect() {}, drawImage() {}, getImageData: () => ({data: pixels}), fillRect() {}};
  const page = {
    children: [],
    prepend(el) {
      el.parentNode = page;
      page.children.unshift(el);
    },
    getBoundingClientRect: () => ({width: 800, height: 600}),
    clientWidth: 800,
    clientHeight: 600,
    offsetLeft: 0,
    offsetTop: 0
  };
  const make = () => ({
    style: {},
    dataset: {},
    setAttribute() {},
    remove() {
      if (this.parentNode === page) page.children.splice(page.children.indexOf(this), 1);
      this.parentNode = null;
    },
    getContext: () => context,
    after(el) {
      el.parentNode = page;
      page.children.push(el);
    }
  });
  const document = {
    hidden: false,
    body: {
      prepend(el) {
        el.parentNode = this;
      }
    },
    documentElement: {
      classList: {toggle() {}},
      style: {
        setProperty: (k, v) => {
          vars[k] = v;
        },
        removeProperty() {}
      }
    },
    addEventListener() {},
    querySelector: s =>
      s === 'ytmusic-player-page' ? page : s.includes('img') ? {src: 'https://i.ytimg.com/a.jpg'} : null,
    createElement: make,
    dispatchEvent() {}
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document,
    Event: class {},
    Image: class {
      constructor() {
        this.naturalWidth = 400;
        this.naturalHeight = 400;
        images.push(this);
      }
    },
    globalThis: {innerWidth: 1600, innerHeight: 900},
    chrome: {
      storage: {
        local: {get: (d, cb) => cb({...d, appleShellEnabled: false})},
        onChanged: {addListener: f => (listener = f)}
      }
    },
    setInterval() {},
    setTimeout,
    URL
  });
  images[0].onload();
  for (const key of ['--mg-aurora-1', '--mg-aurora-2', '--mg-aurora-3']) assert.match(vars[key], /^\d+ \d+ \d+$/);
  assert.ok(page.children.some(el => el.className === 'music-glass-aurora'));
  listener({musicGlassEnabled: {newValue: false}}, 'local');
  assert.ok(!page.children.some(el => el.className === 'music-glass-aurora'));
});
test('haze colors are cleared when the cover pixels cannot be read', () => {
  const removed = [];
  const images = [];
  const context = {
    clearRect() {},
    drawImage() {},
    getImageData: () => {
      throw new Error('tainted');
    },
    fillRect() {}
  };
  const document = {
    hidden: false,
    body: {
      prepend(el) {
        el.parentNode = this;
      }
    },
    documentElement: {classList: {toggle() {}}, style: {setProperty() {}, removeProperty: k => removed.push(k)}},
    addEventListener() {},
    querySelector: s => (s.includes('img') ? {src: 'https://i.ytimg.com/a.jpg'} : null),
    createElement: () => ({style: {}, dataset: {}, setAttribute() {}, remove() {}, getContext: () => context}),
    dispatchEvent() {}
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document,
    Event: class {},
    Image: class {
      constructor() {
        this.naturalWidth = 400;
        this.naturalHeight = 400;
        images.push(this);
      }
    },
    chrome: {storage: {local: {get: (d, cb) => cb({...d, appleShellEnabled: false})}, onChanged: {addListener() {}}}},
    setInterval() {},
    setTimeout,
    URL
  });
  removed.length = 0;
  images[0].onload();
  assert.ok(['--mg-aurora-1', '--mg-aurora-2', '--mg-aurora-3'].every(k => removed.includes(k)));
});

test('the theme stays on under the Mac-style screen, even with its own switch off', () => {
  let changed;
  const classes = {};
  const store = {musicGlassEnabled: false, appleShellEnabled: true};
  const doc = {
    body: {
      prepend(el) {
        el.parentNode = this;
      }
    },
    documentElement: {classList: {toggle: (k, v) => (classes[k] = v)}, style: {setProperty() {}, removeProperty() {}}},
    addEventListener() {},
    querySelector() {
      return null;
    },
    createElement() {
      return {setAttribute() {}, remove() {}};
    }
  };
  const chrome = {
    storage: {
      local: {
        get: (d, f) =>
          f({
            ...d,
            ...Object.fromEntries(
              Object.keys(d)
                .filter(k => k in store)
                .map(k => [k, store[k]])
            )
          })
      },
      onChanged: {addListener: f => (changed = f)}
    }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../extension/page/music-glass.js', import.meta.url), 'utf8'), {
    document: doc,
    chrome,
    setInterval() {},
    setTimeout() {},
    URL
  });
  assert.equal(classes['music-glass'], true);
  changed({appleShellEnabled: {newValue: false}}, 'local');
  assert.equal(classes['music-glass'], false);
  changed({appleShellEnabled: {newValue: true}}, 'local');
  assert.equal(classes['music-glass'], true);
});

test("YouTube Music's notes (nothing to show) are light enough to read on the coloured background", async () => {
  const {readFileSync} = await import('node:fs');
  const css = readFileSync(new URL('../extension/styles/music-glass.css', import.meta.url), 'utf8');
  const block = css.match(/ytmusic-message-renderer:not\(\[render-style='RENDER_STYLE_DIALOG'\]\) \{[\s\S]*?\n\}/)[0];
  for (const [part, least] of [
    ['text', 0.9],
    ['subtext', 0.7]
  ]) {
    const [, alpha] = block.match(
      new RegExp(`> \\.${part}\\.ytmusic-message-renderer \\{\\s*color: rgb\\(255 255 255 / ([\\d.]+)\\)`)
    );
    assert.ok(Number(alpha) >= least, part);
  }
});
