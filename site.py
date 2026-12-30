"""Build a hosted entry point and a link to the synthetic sample."""
import sys
from build import ROOT, build
entry = ROOT / 'index.html'
content = build()
assert content.count(b'</body>')==1
content = content.replace(b'</body>', b'''<script>
if (location.hash === '#sample') {
  window.addEventListener('DOMContentLoaded', () => {
    const sample = document.getElementById('sample');
    if (sample && !sample.hidden && !document.getElementById('roster').value) sample.click();
  }, {once:true});
}
</script>
</body>''')
if sys.argv[1:] == ['--check']:
    if entry.read_bytes() != content:
        raise SystemExit('stale index.html')
elif not sys.argv[1:]:
    entry.write_bytes(content)
else:
    raise SystemExit('site.py [--check]')
print('index.html',len(content))
