"""Build the personal, sandboxed Apple Silicon app. No external dependencies."""
from pathlib import Path
import argparse,hashlib,os,plistlib,runpy,shutil,subprocess as sp,tempfile
HERE=Path(__file__).resolve().parent
page=runpy.run_path(str(HERE/'pack.py'))['page']
VERSION='1.1.3'
BUILD='5'
entitlements={'com.apple.security.app-sandbox':True,'com.apple.security.network.client':True,'com.apple.security.files.user-selected.read-write':True}
def run(*args,**kw):return sp.run(list(map(str,args)),check=True,**kw)
def verify(app):
    run('/usr/bin/codesign','--verify','--strict','--deep',app)
    blob=sp.check_output(['/usr/bin/codesign','-d','--entitlements',':-',str(app)],stderr=sp.DEVNULL)
    if plistlib.loads(blob)!=entitlements:raise ValueError('沙盒范围不匹配')
    record=plistlib.loads((app/'Contents/Info.plist').read_bytes())
    if record['CFBundleIdentifier']!='cn.qishan.shouqi' or record['CFBundleVersion']!=BUILD or record['CFBundleShortVersionString']!=VERSION:raise ValueError('版本不符')
    resources=app/'Contents/Resources'
    if {x.name for x in resources.iterdir()}!={'desk.html','Lake.icns'}:raise ValueError('内容范围变化')
    data=(resources/'desk.html').read_bytes()
    if data!=page() or b'!event.isTrusted)return;' not in data or b'4371)return;' in data:raise ValueError('正式页不符')
    print(f'收齐 {VERSION}（{BUILD}） · Mac 13+ arm64 · 正式页',hashlib.sha256(data).hexdigest(),'· 已校验签名、权限和页面')
def build(dest,sample,check_only=False):
    if dest.exists() or dest.is_symlink():raise ValueError('不覆盖已有入口')
    with tempfile.TemporaryDirectory(dir=dest.parent,prefix='.qishan-shouqi-') as d:
        work=Path(d)
        (work/'main.swift').write_bytes((HERE/'Host.swift').read_bytes())
        ent=work/'entitlements.plist'
        ent.write_bytes(plistlib.dumps(entitlements))
        def bundle(check):
            checks=['-D','CHECK',HERE/'check.swift'] if check else ['-O']
            name='收齐验证' if check else '收齐'
            app=work/(name+'.app')
            root=app/'Contents'
            files=root/'Resources'
            files.mkdir(parents=True)
            binary=root/'MacOS'/'Shouqi'
            binary.parent.mkdir()
            meta=dict(CFBundleName=name,CFBundleDisplayName=name,CFBundleDevelopmentRegion='zh_CN',
                CFBundleExecutable='Shouqi',CFBundleIdentifier='cn.qishan.shouqi'+('.fixture' if check else ''),
                CFBundleInfoDictionaryVersion='6.0',CFBundlePackageType='APPL',CFBundleShortVersionString=VERSION,
                CFBundleVersion=BUILD,NSPrincipalClass='NSApplication',LSMinimumSystemVersion='13.0',
                NSHighResolutionCapable=True,CFBundleLocalizations=['zh_CN'])
            if check:
                for label,data in runpy.run_path(str(HERE.parent/'zip-samples.py'))['samples']():
                    if (HERE.parent/'示例'/label).read_bytes()!=data:raise ValueError('合成压缩包不符')
                    (files/label).write_bytes(data)
                demo=files/'收到的文件'
                demo.mkdir()
                original=runpy.run_path(str(HERE.parent/'zip-samples.py'))
                for name in original['NAMES']:(demo/name).write_bytes(original['TEXT'])
                if not sample:
                    run('bash',HERE/'test-ocr.sh','--sample',files/'名单.png')
                else:
                    content=sample.read_bytes()
                    expected='b88c5df65387c9b1e02e5fd85c8d50d60fdd17b62f8a0b8cfc692b159ce0c1b4'
                    if hashlib.sha256(content).hexdigest()!=expected:raise ValueError('仅允许项目合成名单图')
                    (files/'名单.png').write_bytes(content)
            else:
                run('swift',HERE/'icon.swift',work/'Lake.iconset')
                run('/usr/bin/iconutil','-c','icns',work/'Lake.iconset','-o',files/'Lake.icns')
                meta['CFBundleIconFile']='Lake'
            (root/'Info.plist').write_bytes(plistlib.dumps(meta))
            (files/'desk.html').write_bytes(page(fixture=check))
            run('xcrun','swiftc','-parse-as-library','-swift-version','5','-target','arm64-apple-macos13.0',*checks,work/'main.swift',HERE/'OCR.swift','-o',binary)
            # Only the newly created bundle. Finder may set metadata in synced directories.
            if b'com.apple.FinderInfo' in sp.check_output(['/usr/bin/xattr',str(app)]).splitlines():
                run('/usr/bin/xattr','-d','com.apple.FinderInfo',app)
            run('/usr/bin/codesign','--sign','-','--timestamp=none','--entitlements',ent,app)
            run('/usr/bin/codesign','--verify','--strict','--deep',app)
            if check:
                run(binary,timeout=66)
            return app
        bundle(True)
        if check_only:return
        app=bundle(False)
        verify(app)
        if dest.exists() or dest.is_symlink():raise ValueError('目标已存在')
        app.rename(dest)
        # Finder at rename can add directory attributes again on cloud-backed volumes.
        if b'com.apple.FinderInfo' in sp.check_output(['/usr/bin/xattr',str(dest)]).splitlines():
            run('/usr/bin/xattr','-d','com.apple.FinderInfo',dest)
        verify(dest)
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--verify',type=Path)
    cli.add_argument('--output',type=Path)
    cli.add_argument('--sample',type=Path)
    cli.add_argument('--check-only',action='store_true',help='只跑隔离验收，不生成正式版')
    cfg=cli.parse_args()
    if cfg.verify:verify(cfg.verify)
    elif cfg.output and cfg.output.name=='收齐.app':
        if os.environ.get('CODEX_SANDBOX')=='seatbelt' or sp.check_output(['launchctl','managername']).strip()!=b'Aqua':raise SystemExit(77)
        build(cfg.output.absolute(),cfg.sample,cfg.check_only)
    else:cli.error('请选择 --output <新目录>/收齐.app 或 --verify <路径>/收齐.app')
