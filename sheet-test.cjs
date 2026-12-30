// node sheet-test.cjs: synthetic ZIPs and isolated parser checks, no browser.
// node sheet-test.cjs --browser: additional Playwright checks on the local packaged page.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const runtime = createRequire(path.resolve(path.dirname(process.execPath), '..', 'package.json'));
function dependency(name) {
  try { return runtime(name); }
  catch { return require(name); }
}
const JSZip = dependency('jszip');
const M = require('./sheet.js');
const { parseRoster } = require('./engine.js');
let checks = 0;
const eq = (v, expected) => { assert.deepEqual(v, expected); checks++; };
const match = (text, re) => { assert.match(text, re); checks++; };
const rejects = async (task, re) => { await assert.rejects(task, re); checks++; };
const browserMode = process.argv.slice(2).join(' ');
if (!['', '--browser'].includes(browserMode)) throw Error('node sheet-test.cjs [--browser]');
if (browserMode && process.platform === 'darwin' && process.env.CODEX_SANDBOX === 'seatbelt') {
  console.error('未启动图形验收，请在获准的 Mac 图形会话运行 --browser。');
  process.exit(77);
}

// The CLI adapter is deliberately test-only. The real page uses DOMParser.
class XmlAdapter {
  parseFromString(text) {
    const parser = dependency('sax').parser(true, { xmlns: true });
    let documentElement;
    const stack = [];
    parser.onopentag = tag => {
      const el = { localName: tag.local, namespaceURI: tag.uri, children: [], textContent: '',
        attributes: Object.values(tag.attributes).map(a => ({ localName:a.local, namespaceURI:a.uri, value:a.value })),
        getAttribute: key => tag.attributes[key]?.value ?? null };
      if (stack.length) stack.at(-1).children.push(el);
      else documentElement = el;
      stack.push(el);
    };
    parser.onclosetag = () => {
      const el = stack.pop();
      if (stack.length) stack.at(-1).textContent += el.textContent;
    };
    parser.ontext = parser.oncdata = text => { if (stack.length) stack.at(-1).textContent += text; };
    try { parser.write(text).close(); }
    catch { documentElement = { localName:'parsererror' }; }
    return { documentElement, getElementsByTagNameNS: () => [] };
  }
}
global.DOMParser = XmlAdapter;
const s = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/';
const kind = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function cell(addr, value, type='inlineStr', style=0) {
  const payload = type === 'inlineStr' ? '<is><t>' + esc(value) + '</t></is>' : '<v>' + esc(value) + '</v>';
  return '<c r="' + addr + '" t="' + type + '" s="' + style + '">' + payload + '</c>';
}
const row = (n, cells, attribute='') => '<row r="' + n + '" ' + attribute + '>' + cells + '</row>';
const formula = ref => '<c r="' + ref + '"><f>1+2</f><v>3</v></c>';
const standard = row(1, cell('A1','学号') + cell('B1','姓名'));
const spec = [
  ['报到表', row(1,cell('A1','春季名单')) +
    row(2,cell('A2','班级') + cell('B2',0,'s') + cell('D2','姓名') + cell('F2','备注')) +
    row(3,cell('B3','0007') + cell('D3',1,'s') + formula('F3')) +
    row(5,cell('B5',13,'n',1) + cell('D5','林杉')) +
    row(6,cell('D6','阿曼 达')) +
    row(7,cell('B7','0099') + cell('D7','隐藏项'),'hidden="1"') +
    row(8,cell('B8','1234','n') + cell('D8','云齐')) +
    row(9,cell('B9','0001234567890123456789') + cell('D9','方一'))],
  ['隐藏表', standard, 'veryHidden'],
  ['无表头', row(1,cell('A1','周宁') + cell('B1','R01')) + row(2,cell('A2','贺文') + cell('B2','R02'))],
  ['待修正', standard +
    row(2, formula('A2') + cell('B2','钟南')) +
    row(3, cell('A3','1.207E+9','n') + cell('B3','苏凡')) +
    row(4, cell('A4','1234567890123456','n') + cell('B4','曾立')) +
    row(5, cell('A5','0077')) +
    row(6, cell('A6','1480','n',2) + cell('B6','潘怡')) +
    row(7, cell('A7','=A2') + cell('B7','何盈')) +
    row(8, cell('A8','2E10') + cell('B8','王刚')) +
    row(9, cell('A9','0010') + cell('B9','赵_x000A_一'))],
  ['列名需选', row(1,cell('A1','学号')+cell('AA1','原名')) +
    row(2,cell('A2','0003')+cell('AA2','童安'))],
  ['重复号', standard + row(2,cell('A2','A-1')+cell('B2','康玉')) +
    row(3,cell('A3','a-1')+cell('B3','余江'))],
  ['姓名',row(1,cell('A1','姓名')) + row(2,cell('A2','彭雨')) + row(3,cell('A3','彭雨'))],
  ['空白', ''],
  ['安全显示',standard+row(2,cell('A2','0077')+cell('B2','<img src=x onerror=alert(1)>'))]
];
const wanted = '学号\t姓名\n0007\t林杉\n0013\t林杉\n\t阿曼 达\n1234\t云齐\n0001234567890123456789\t方一';
function packageParts(pages) {
  const parts = {};
  let sheets = '', links = '', content = '';
  const relation = (id, type, target) => '<Relationship Id="' + id + '" Type="' + r + '/' + type + '" Target="' + target + '"/>';
  const relationships = text => '<Relationships xmlns="' + pkg + 'relationships">' + text + '</Relationships>';
  const override = (path, type) => '<Override PartName="/xl/' + path + '" ContentType="' + kind + type + '+xml"/>';
  for (const [j, [name, data, state]] of pages.entries()) {
    const id = 'rId' + (100+j), part = 'worksheets/sheet' + (j+1) + '.xml';
    sheets += '<sheet name="' + esc(name) + '" sheetId="' + (j+20) + '" rel:id="' + id + '" state="' + (state||'visible') + '"/>';
    links += relation(id, 'worksheet', (j%2 ? '/xl/' : '') + part);
    content += override(part, 'worksheet');
    parts['xl/' + part] = '<worksheet xmlns="' + s + '"><sheetData>' + data + '</sheetData></worksheet>';
  }
  parts['[Content_Types].xml'] = '<Types xmlns="' + pkg + 'content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' + override('workbook.xml','sheet.main') +
    override('styles.xml','styles') + override('sharedStrings.xml','sharedStrings') + content + '</Types>';
  parts['_rels/.rels'] = relationships(relation('rId1', 'officeDocument', 'xl/workbook.xml'));
  parts['xl/workbook.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="' + s + '" xmlns:rel="' + r + '"><sheets>' + sheets + '</sheets></workbook>';
  parts['xl/_rels/workbook.xml.rels'] = relationships(links + relation('rId1','styles','styles.xml') +
    relation('rId2','sharedStrings','sharedStrings.xml'));
  parts['xl/sharedStrings.xml'] = '<sst xmlns="' + s + '"><si><t>学号</t></si>' +
    '<si><r><t>林</t></r><r><t>杉</t></r><rPh sb="0" eb="1"><t>lin</t></rPh></si></sst>';
  parts['xl/styles.xml'] = '<styleSheet xmlns="' + s + '"><numFmts count="1">' +
    '<numFmt numFmtId="164" formatCode="0000"/></numFmts><cellXfs count="3">' +
    '<xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>';
  return parts;
}
async function bundle(parts=packageParts(spec), compression='DEFLATE', streamFiles=false) {
  const archive = new JSZip();
  for (const [name, body] of Object.entries(parts)) {
    archive.file(name, body, {date:new Date('2025-01-01T00:00:00Z'),createFolders:false});
  }
  return archive.generateAsync({type:'nodebuffer',compression,streamFiles});
}
const asFile = (buffer, name='合成名单.xlsx') => new File([buffer], name);
const primary = data => {
  const header = M.guessHeader(data), columns = M.guessColumns(data, header);
  return M.preview(data, header, columns.name, columns.id, parseRoster);
};
async function samples() {
  const simple = () => packageParts([['名册',standard + row(2,cell('A2','001') + cell('B2','李九'))]]);
  const demo = await bundle();
  const bad = {};
  let p = simple();
  p['xl/vbaProject.bin'] = 'inactive';
  bad.macro = [await bundle(p), /宏/];
  p = simple();
  p['[Content_Types].xml'] = p['[Content_Types].xml'].replace('sheet.main', 'sheet.macroEnabled.main');
  bad.disguised = [await bundle(p), /宏/];
  p = simple();
  p['xl/embeddings/other.zip'] = 'unopened';
  bad.embedded = [await bundle(p), /嵌入/];
  p = simple();
  p['xl/_rels/workbook.xml.rels'] = p['xl/_rels/workbook.xml.rels'].replace('Target="worksheets/sheet1.xml"', 'TargetMode="External" Target="https://invalid.example/data"');
  bad.link = [await bundle(p), /外部/];
  p = simple();
  p['xl/workbook.xml'] = p['xl/workbook.xml'].replace('<workbook ', '<!DOCTYPE workbook><workbook ');
  bad.dtd = [await bundle(p), /外部/];
  p = simple();
  p['xl/../other.xml'] = '<ignored/>';
  bad.traversal = [await bundle(p), /损坏/];
  p = simple();
  p['xl/worksheets/sheet1.xml'] = ' '.repeat(6*1024*1024+1);
  bad.oversize = [await bundle(p), /内容过多/];
  p = simple();
  const damaged = await bundle(p, 'STORE');
  damaged[damaged.indexOf(Buffer.from('sheetData'))] ^= 1;
  const lied = await bundle(p);
  const central = lied.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));
  lied.writeUInt32LE(32,central+24);
  lied.writeUInt32LE(32,22);
  const cases = { damaged:[damaged,/损坏/], lied:[lied,/内容过多/], truncated:[demo.subarray(0,-7),/损坏/] };
  return { demo, bad, cases, simple };
}
async function checkLibrary({demo,bad,cases,simple}) {
  const book = await M.openBook(asFile(demo));
  eq(book.pages,spec.filter(p=>!p[2]).map(p=>p[0]));
  const first = await book.read(0);
  eq(M.guessHeader(first),2);
  const ready = primary(first);
  eq(ready.text,wanted);
  eq([ready.names,ready.ids,ready.numeric,ready.blank,ready.padded,ready.missing],[1,0,1,1,1,1]);
  eq(first.hiddenRows,[7]);
  eq(primary(await book.read(1)).text,'学号\t姓名\nR01\t周宁\nR02\t贺文');
  const issues = primary(await book.read(2));
  eq([issues.text,issues.issues],['',8]);
  [/公式/,/科学/,/15 位/,/缺姓名/,/数字格式/,/公式/,/科学/,/控制字符|隐藏字符/].forEach((regex,i)=>match(issues.entries[i].problem,regex));
  const custom = await book.read(3);
  assert.throws(()=>primary(custom),/姓名列/); checks++;
  eq(M.preview(custom,1,27,1,parseRoster).text, '学号\t姓名\n0003\t童安');
  assert.throws(()=>M.preview(custom,1,27,27,parseRoster),/不同的列/); checks++;
  eq(primary(await book.read(4)).ids,1);
  eq(primary(await book.read(5)).text,'学号\t姓名\n\t彭雨\n\t彭雨');
  const empty = await book.read(6);
  assert.throws(()=>primary(empty),/可见内容/); checks++;
  eq(primary(await book.read(7)).entries[0].name,'<img src=x onerror=alert(1)>');
  for (const [bytes, regex] of Object.values({...bad,...cases})) await rejects(async () => {
    const candidate = await M.openBook(asFile(bytes));
    await candidate.read(0);
  },regex);
  for (const [method, streaming] of [['STORE',false],['DEFLATE',true]]) {
    const local = await M.openBook(asFile(await bundle(simple(),method,streaming)));
    eq(primary(await local.read(0)).text,'学号\t姓名\n001\t李九');
  }
  await rejects(()=>M.openBook(asFile(demo,'文件.xlsm')),/只支持/);
  await rejects(()=>M.openBook({name:'大表.xlsx',size:8*1024*1024+1}),/8 MB/);
  await rejects(()=>M.openBook(asFile(Buffer.from('unsupported'))),/未加密/);
  // Some writers put the number mask on a column or a row instead of each cell.
  const inherited = packageParts([['班级', standard +
    row(2, '<c r="A2"><v>17</v></c>'+cell('B2','夏荷')) +
    row(3, '<c r="A3"><v>8</v></c>'+cell('B3','向竹'),'s="0" customFormat="1"') +
    row(4,cell('A4',12,'n',0)+cell('B4','田小'))]]);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  inherited[sheetPath] = inherited[sheetPath].replace('<sheetData>',
    '<cols><col min="1" max="1" style="1"/></cols><sheetData>');
  const formatted = await M.openBook(asFile(await bundle(inherited)));
  eq(primary(await formatted.read(0)).text, '学号\t姓名\n0017\t夏荷\n8\t向竹\n12\t田小');
  const duplicate = packageParts([['复核', row(1,cell('A1','学号')+cell('B1','姓名')+cell('C1','编号'))+
    row(2,cell('A2','0001')+cell('B2','刘年')+cell('C2','025'))]]);
  const dual = await M.openBook(asFile(await bundle(duplicate)));
  const dualRows = await dual.read(0);
  assert.throws(()=>primary(dualRows),/多个编号列/); checks++;
  eq(M.preview(dualRows,1,2,3,parseRoster).text,'学号\t姓名\n025\t刘年');
  duplicate[sheetPath] = duplicate[sheetPath].replace('<sheetData>',
    '<cols><col min="3" max="3" hidden="1"/></cols><sheetData>');
  const visibleOnly = await M.openBook(asFile(await bundle(duplicate)));
  eq(primary(await visibleOnly.read(0)).text,'学号\t姓名\n0001\t刘年');
  const many = standard + Array.from({length:2001},(_,i)=>row(i+2,cell('B'+(i+2),'合成人'))).join('');
  const full = await M.openBook(asFile(await bundle(packageParts([['超限',many]]))));
  const data = await full.read(0);
  assert.throws(()=>primary(data),/2,000/); checks++;
}

async function checkBrowser({demo,bad,cases}) {
  const local = path.join(__dirname, '收齐.html');
  const built = fs.readFileSync(local, 'utf8');
  for (const filename of ['sheet.js','sheet.css']) {
    assert(built.includes(fs.readFileSync(path.join(__dirname,filename),'utf8').trim()),
      '先打包当前收齐.html，再运行浏览器测试。');
  }
  const root = pathToFileURL(local).href;
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const options = { headless:true };
  if (process.platform === 'darwin' && fs.existsSync(chrome)) options.executablePath = chrome;
  const browser = await dependency('playwright').chromium.launch(options);
  const errors = [], connections = [];
  try {
    const context = await browser.newContext({ viewport:{width:1230,height:900}, serviceWorkers:'block' });
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === root) return route.continue();
      connections.push(url);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => { errors.push('unexpected prompt'); await dialog.dismiss(); });
    await page.goto(root);
    await page.evaluate(() => {
      const original = window.receiveRoster;
      window.sheetTestCalls = [];
      window.receiveRoster = text => { window.sheetTestCalls.push(text); return original(text); };
    });
    const pick = page.locator('#sheetFile'), confirm = page.locator('#sheetConfirm');
    const roster = page.locator('#roster'), pageChoice = page.locator('#sheetPage');
    const nameChoice = page.locator('#sheetName'), idChoice = page.locator('#sheetID');
    const status = page.locator('#sheetStatus');
    const text = () => status.innerText();
    const input = (buffer=demo,name='合成名单.xlsx') => ({buffer,name,
      mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const loaded = () => page.waitForFunction(() => {
      const modal = document.getElementById('sheetDialog');
      const msg = document.getElementById('sheetStatus').textContent;
      return modal.open && msg && !msg.startsWith('正在');
    });
    const sheet = async index => {
      await pageChoice.selectOption(String(index));
      await loaded();
    };
    const cleared = async () => {
      await page.waitForFunction(() => !document.querySelector('#sheetDialog').open &&
        document.querySelector('#sheetFilename').textContent === '' && !document.querySelector('#sheetRows tr'));
      eq(await pick.inputValue(),'');
      eq(await page.locator('#sheetPage option').count(),0);
    };
    const cancel = async () => { await page.locator('#sheetCancel').click(); await cleared(); };
    const count = () => page.evaluate(() => window.sheetTestCalls.length);
    const layout = async (width,height) => {
      await page.setViewportSize({width,height});
      const ok = await page.locator('#sheetDialog').evaluate(el => {
        const box = el.getBoundingClientRect();
        const rects = Array.from(el.querySelectorAll('button,select'), v => v.getBoundingClientRect());
        return box.left >= 0 && box.right <= window.innerWidth+.5 && el.scrollWidth <= el.clientWidth+1 &&
          rects.every(rect => rect.width > 0 && rect.left >= box.left && rect.right <= box.right+.5);
      });
      eq(ok,true);
    };
    await roster.fill('学号\t姓名\n0099\t原名单');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.locator('#sheetEntry button').click()]);
    await chooser.setFiles(input()); await loaded();
    eq(await count(),0);
    eq(await roster.inputValue(),'学号\t姓名\n0099\t原名单');
    eq(await page.locator('#sheetRows tr').count(),5);
    eq(await page.locator('#sheetPage option').count(),8);
    eq([await nameChoice.inputValue(),await idChoice.inputValue()],['4','2']);
    match(await text(),/重名/);
    match(await text(),/空行/);
    match(await text(),/前导零/);
    eq(await confirm.isEnabled(),true);
    await layout(1230,900); await layout(360,740);
    await page.keyboard.press('Escape'); await cleared();
    eq(await roster.inputValue(),'学号\t姓名\n0099\t原名单');
    await pick.setInputFiles(input()); await loaded();
    await sheet(1);
    eq(await page.locator('#sheetHeader').inputValue(),'0');
    eq(await page.locator('#sheetRows tr').count(),2);
    await sheet(2);
    eq(await confirm.isEnabled(),false);
    match(await text(),/公式/);
    match(await page.locator('#sheetRows').innerText(),/科学计数法/);
    await sheet(3); eq(await confirm.isEnabled(),false); match(await text(),/姓名列/);
    await nameChoice.selectOption('27'); eq(await confirm.isEnabled(),true);
    await idChoice.selectOption('27'); eq(await confirm.isEnabled(),false);
    await sheet(4); match(await text(),/学号重复/);
    await sheet(5); match(await text(),/仅导入姓名/);
    await sheet(6); eq(await confirm.isEnabled(),false);
    await sheet(7);
    eq(await page.locator('#sheetRows img').count(),0);
    match(await page.locator('#sheetRows').innerText(),/img src=x/);
    await cancel();
    for (const key of ['macro','oversize','link','dtd','lied','damaged']) {
      const [file,re] = bad[key] || cases[key];
      await pick.setInputFiles(input(file)); await loaded();
      eq(await confirm.isEnabled(),false);
      match(await text(),re);
      await cancel();
    }
    eq(await count(),0);
    await pick.setInputFiles(input()); await loaded();
    await page.evaluate(()=>window.dispatchEvent(new Event('receiptclear')));
    await cleared();
    eq(await count(),0);
    await pick.setInputFiles(input()); await loaded();
    await confirm.click(); await cleared();
    eq(await page.evaluate(()=>window.sheetTestCalls),[wanted]);
    eq(await roster.inputValue(),wanted);
    await pick.setInputFiles(input()); await loaded();
    await sheet(3); await nameChoice.selectOption('27');
    await confirm.click(); await cleared();
    eq(await roster.inputValue(),'学号\t姓名\n0003\t童安');
    eq(await count(),2);
    eq(connections,[]);
    eq(errors,[]);
  } finally { await browser.close(); }
}
(async()=>{
  const fixtures = await samples();
  await checkLibrary(fixtures);
  const local = checks;
  if (browserMode) await checkBrowser(fixtures);
  console.log(JSON.stringify({synthetic:true, localChecks:local, browserChecks:checks-local, browserRan:!!browserMode}));
})().catch(error=>{ console.error(error); process.exitCode=1; });
