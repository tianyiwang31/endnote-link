"""Deterministic, dependency-free desktop bundle builder (Python 3.9+)."""
from pathlib import Path
import json
ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'src/main.cjs').read_text(encoding='utf-8')
core = (ROOT / 'src/notes.cjs').read_text(encoding='utf-8')
bridge = (ROOT / 'src/bridge.py').read_text(encoding='utf-8')
source = source.replace("const core=require('./notes.cjs');", "const core=(()=>{const module={exports:{}};\n" + core + "\nreturn module.exports;})();")
source = source.replace('__PYTHON_BRIDGE__', json.dumps(bridge, ensure_ascii=True))
(ROOT / 'main.js').write_text(source, encoding='utf-8')
print('Built main.js; Python helper is embedded. No extra runtime plugin files required.')
