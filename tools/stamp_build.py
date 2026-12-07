"""Stamp a new build id before every commit:  python3 tools/stamp_build.py

The app compares its BUILD with the one in the live index.html to show "New version available", and the
?v= on the script tags (and on the import of climber3d.js) makes browsers fetch the new files instead of a cached copy.
The id is a hash of the app files, so it changes whenever any of them changes.
"""
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_FILES = ['index.html', 'i18n.js', 'translations.js', 'climber3d.js']

index = (ROOT / 'index.html').read_text(encoding='utf-8')
neutral = re.sub(r"const BUILD = '[0-9a-f]{12}'", "const BUILD = ''", index)
neutral = re.sub(r'\?v=[0-9A-Za-z]+"', '?v="', neutral)
h = hashlib.sha1(neutral.encode('utf-8'))
for f in APP_FILES[1:]:
    h.update((ROOT / f).read_bytes())
build = h.hexdigest()[:12]

out, n1 = re.subn(r"const BUILD = '[0-9a-f]{12}'", f"const BUILD = '{build}'", index)
out, n2 = re.subn(r'(src="(?:i18n|translations)\.js)\?v=[0-9A-Za-z]+"', rf'\1?v={build}"', out)
assert n1 == 1 and n2 == 2, (n1, n2)
(ROOT / 'index.html').write_text(out, encoding='utf-8')
print('BUILD', build)
