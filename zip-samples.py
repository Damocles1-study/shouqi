"""Reproduce four known synthetic hand-ins and two counterexamples."""
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile, ZipInfo
import argparse
import hashlib

HERE = Path(__file__).resolve().parent / '示例'
NAMES = ('0001_林杉.txt', '0006_叶青.txt', '0012_许星.txt', '叶青.txt')
TEXT = '演示材料 · 合成文件，不含真实交件。\n'.encode()


def samples():
    root = HERE / '收到的文件'
    for name in NAMES:
        p = root / name
        if p.resolve() != p or p.stat().st_size != len(TEXT) or p.read_bytes() != TEXT:
            raise ValueError('示例与原合成材料不符')
    for label, items in (
        ('收到的文件.zip', [('收到的文件/' + name, TEXT) for name in NAMES]),
        ('反例-只有系统文件.zip', [('.DS_Store', b''), ('__MACOSX/._demo.txt', b'')]),
        ('反例-同号不同班.zip', [('甲班/0001_甲一一作业.txt', TEXT), ('甲班/0002_甲二二实验报告.txt', TEXT)]),
    ):
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as out:
            for name, payload in items:
                entry = ZipInfo(name, (2026, 12, 29, 12, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                out.writestr(entry, payload)
        yield label, buffer.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--build', action='store_true', help='仅新建示例，不覆盖文件')
    args = parser.parse_args()
    for label, data in samples():
        path = HERE / label
        if args.build and not path.exists():
            with path.open('xb') as f:
                f.write(data)
        if path.resolve() != path or path.stat().st_size != len(data) or path.read_bytes() != data:
            raise ValueError('合成 ZIP 已变化，请先核实来源')
        print(label, len(data), hashlib.sha256(data).hexdigest())
