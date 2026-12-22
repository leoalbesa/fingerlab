"""Shared helpers for the FingerLab browser tests (Playwright, Python).

The app is served from the repo folder at http://fingerlab.test/ so it loads exactly like on GitHub Pages,
including any extra .js files next to index.html. Nothing else on the network is reached.
"""
import json
import os
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = 'http://fingerlab.test/'
PROFILES_KEY = 'progressor-tracker-profiles'
DATA_KEY = 'progressor-tracker-v1'
LANGS = ['en', 'es', 'ca', 'va', 'eu', 'gl', 'fr', 'de']
VIEWS = ['train', 'history', 'weight', 'skills', 'trophies', 'taping', 'profile', 'settings']
CHROME = shutil.which('google-chrome') or shutil.which('chromium') or None


def _serve(route):
    url = route.request.url
    if not url.startswith(BASE):
        return route.abort()
    rel = url[len(BASE):].split('?')[0].split('#')[0] or 'index.html'
    f = ROOT / rel
    if not f.is_file():
        return route.fulfill(status=404, body='not found')
    types = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
             '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css'}
    route.fulfill(path=str(f), content_type=types.get(f.suffix, 'application/octet-stream'))


class App:
    """One browser with helpers to open the app with given data and language."""

    def __enter__(self):
        self.pw = sync_playwright().start()
        kw = {'args': ['--no-sandbox']}
        if CHROME:
            kw['executable_path'] = CHROME
        self.browser = self.pw.chromium.launch(**kw)
        return self

    def __exit__(self, *a):
        self.browser.close()
        self.pw.stop()

    def open(self, data=None, lang='en', fixed_time=None, viewport=(1300, 900)):
        page = self.browser.new_page(viewport={'width': viewport[0], 'height': viewport[1]}, locale='en-US', timezone_id='Europe/Madrid')
        page.errors = []
        page.on('pageerror', lambda e: page.errors.append(str(e) + (' @ ' + e.stack.split(chr(10))[1].strip() if getattr(e, 'stack', None) and chr(10) in e.stack else '')))
        page.route('**/*', _serve)
        if fixed_time:
            page.clock.set_fixed_time(fixed_time)
        page.goto(BASE)
        page.evaluate("""([d, lang, pk, dk]) => { localStorage.clear(); localStorage.setItem('progressor-lang', lang);
            if (d) { localStorage.setItem(pk, JSON.stringify({ active: 'default', list: [{ id: 'default', name: 'Main', emoji: '🧗' }] }));
                     localStorage.setItem(dk, JSON.stringify(d)); } }""", [data, lang, PROFILES_KEY, DATA_KEY])
        page.goto(BASE)
        page.wait_for_timeout(900)
        page.evaluate("() => document.querySelectorAll('.celebrate').forEach(e => e.remove())")
        # badge and level popups stay in the page (tests can count them) but never cover a button: a secret badge for
        # logging at night must not make a test depend on the time it runs
        page.add_style_tag(content='.celebrate{display:none !important}')
        return page


def load_fixture():
    return json.loads((ROOT / 'tests' / 'fixture.json').read_text(encoding='utf-8'))
