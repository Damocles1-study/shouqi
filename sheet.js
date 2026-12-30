;(() => {
  'use strict';

  // Narrow, read-only OOXML import. No HTML rendering of cells, package extraction,
  // formula evaluation, network access, object URLs or browser storage.
  const MiB = 1024 * 1024;
  const LIMIT = { file: 8 * MiB, entry: 6 * MiB, total: 24 * MiB, entries: 256,
    sheets: 40, rows: 5000, columns: 256, cells: 60000, strings: 50000, people: 2000 };
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const damaged = '工作簿不完整或已损坏，请重新另存为 .xlsx。';
  const unsafe = '不导入含宏、嵌入程序或外部数据连接的工作簿。请另存一份纯名单。';
  const tooLarge = '工作簿内容过多，请只保留名单所在的工作表和必要列。';
  class SheetError extends Error {}
  function check(ok, message = damaged) {
    if (!ok) throw new SheetError(message);
  }
  function decode(bytes) {
    try { return utf8.decode(bytes); }
    catch { throw new SheetError('工作簿文字编码无法读取，请重新另存为 .xlsx。'); }
  }
  function positiveInt(text, limit) {
    check(/^\d{1,9}$/.test(text));
    const n = Number(text);
    check(n > 0 && n <= limit, tooLarge);
    return n;
  }
  const zip = typeof module === 'object' && module.exports ? require('./zip.js') : window.ReceiptZip;
  function directory(bytes) {
    try { return zip.workbook(bytes, LIMIT); }
    catch (err) {
      if (!(err instanceof zip.ZipError)) throw err;
      const message = {
        kind: unsafe, count: tooLarge, large: tooLarge, metadata: tooLarge,
        encoding: '工作簿文字编码无法读取，请重新另存为 .xlsx。'
      }[err.code];
      const format = ['type','protected','split','method'].includes(err.code);
      throw new SheetError(message || (format ? '请选择未加密的普通 .xlsx 工作簿。' : damaged));
    }
  }

  async function inflate(entry) {
    check(entry);
    let result = entry.data;
    if (entry.method === 8) {
      let codec;
      try { codec = new DecompressionStream('deflate-raw'); }
      catch { throw new SheetError('这个浏览器暂不支持读取 .xlsx，请用新版浏览器打开或粘贴名单。'); }
      // Feed bounded input chunks too, so a false ZIP size cannot make the
      // native decoder process an entire compressed file before cancellation.
      let offset = 0;
      const source = new ReadableStream({
        pull(controller) {
          if (offset >= entry.data.length) { controller.close(); return; }
          controller.enqueue(entry.data.subarray(offset, offset + 4096));
          offset += 4096;
        }
      });
      const reader = source.pipeThrough(codec).getReader();
      result = new Uint8Array(entry.size);
      let used = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          check(used + value.byteLength <= result.length, tooLarge);
          result.set(value, used);
          used += value.byteLength;
        }
        check(used === entry.size);
      } catch (e) {
        await reader.cancel().catch(() => {});
        throw e instanceof SheetError ? e : new SheetError(damaged);
      } finally { reader.releaseLock(); }
    }
    check(zip.crc32(result) === entry.crc);
    return result;
  }

  const sheetNS = /^(?:http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/spreadsheetml\/main)$/;
  function kids(node, tag) {
    return Array.from(node.children).filter(el => el.localName === tag && el.namespaceURI === node.namespaceURI);
  }
  function one(node, tag) {
    const found = kids(node, tag);
    check(found.length <= 1);
    return found[0];
  }
  function xmlRoot(text, expected) {
    // No DTD, entity declarations or processing instructions. A bound on markup
    // also caps DOM allocation for short, heavily repeated XML fragments.
    check(!/<!\s*(?:DOCTYPE|ENTITY)|<\?(?!xml\s)/i.test(text), unsafe);
    let count = 0, pos = -1;
    while ((pos = text.indexOf('<', pos + 1)) >= 0) check(++count <= 270000, tooLarge);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const root = doc.documentElement;
    check(root && root.localName === expected && !doc.getElementsByTagNameNS('*', 'parsererror').length);
    if (expected === 'Types' || expected === 'Relationships') {
      const type = expected === 'Types' ? 'content-types' : 'relationships';
      check(root.namespaceURI === 'http://schemas.openxmlformats.org/package/2006/' + type);
    } else check(sheetNS.test(root.namespaceURI));
    return root;
  }
  function packagePath(target, dir) {
    check(target && !/[\x00-\x1f\\:%?#]|(?:^|\/)\.\.(?:\/|$)|\/\//.test(target), unsafe);
    return target.startsWith('/') ? target.slice(1) : dir + target.replace(/^\.\//, '');
  }
  function relationships(root, base) {
    const rels = new Map();
    for (const rel of kids(root, 'Relationship')) {
      const type = rel.getAttribute('Type') || '';
      const id = rel.getAttribute('Id'), target = rel.getAttribute('Target');
      check(id && !rels.has(id) && type);
      check((rel.getAttribute('TargetMode') || 'Internal') === 'Internal' &&
        !/macro|vba|externalLink|connection|activeX|oleObject/i.test(type), unsafe);
      rels.set(id, { type: type.split('/').pop(), path: packagePath(target, base) });
    }
    return rels;
  }
  function onlyRel(rels, type) {
    const found = Array.from(rels.values()).filter(v => v.type === type);
    check(found.length <= 1);
    return found[0]?.path;
  }
  const escapes = text => text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
  function rich(node) {
    let text = '';
    for (const child of node.children) {
      if (child.namespaceURI !== node.namespaceURI) continue;
      if (child.localName === 't') text += child.textContent;
      if (child.localName === 'r') text += one(child, 't')?.textContent || '';
    }
    return escapes(text);
  }
  function numberFormats(root) {
    const format = new Map([[0, 'General'], [1, '0'], [49, '@']]);
    const custom = one(root, 'numFmts');
    if (custom) for (const fmt of kids(custom, 'numFmt')) {
      const id = Number(fmt.getAttribute('numFmtId'));
      check(Number.isInteger(id) && id >= 0 && !format.has(id));
      format.set(id, fmt.getAttribute('formatCode') || '');
    }
    const styles = one(root, 'cellXfs');
    if (!styles) return ['General'];
    return kids(styles, 'xf').map(xf => format.get(Number(xf.getAttribute('numFmtId'))) || '?');
  }

  async function openBook(file) {
    check(/\.xlsx$/i.test(file.name), '只支持 .xlsx 工作簿，请先另存为这个格式。');
    check(file.size <= LIMIT.file, '工作簿超过 8 MB，请只保留需要的名单。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    check(bytes.length === file.size && bytes.length <= LIMIT.file);
    const files = directory(bytes);
    const xml = async (path, tag) => xmlRoot(decode(await inflate(files.get(path))), tag);
    const types = await xml('[Content_Types].xml', 'Types');
    let ordinary = false;
    for (const part of types.children) {
      const type = part.getAttribute('ContentType') || '';
      check(!/macro|vba|activeX|oleObject|binary|externalLink/i.test(type), unsafe);
      if (part.getAttribute('PartName') === '/xl/workbook.xml') {
        ordinary = /^(?:application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\.main\+xml|application\/vnd\.ms-excel\.sheet\.main\+xml)$/i.test(type);
      }
    }
    check(ordinary, '请选择普通 .xlsx 工作簿。模板、二进制表格和含宏的文件无法导入。');
    const top = relationships(await xml('_rels/.rels', 'Relationships'), '');
    check(onlyRel(top, 'officeDocument') === 'xl/workbook.xml');
    const rels = relationships(await xml('xl/_rels/workbook.xml.rels', 'Relationships'), 'xl/');
    const workbook = await xml('xl/workbook.xml', 'workbook');
    const list = one(workbook, 'sheets');
    check(list && !one(workbook, 'externalReferences'), unsafe);
    const all = kids(list, 'sheet');
    check(all.length <= LIMIT.sheets, '工作表超过 40 张，请单独保存名单页。');
    const pages = [], used = new Set();
    for (const sheet of all) {
      const id = Array.from(sheet.attributes).find(a => a.localName === 'id' && /\/relationships$/.test(a.namespaceURI));
      const item = id && rels.get(id.value);
      check(item);
      if (item.type !== 'worksheet' || (sheet.getAttribute('state') || 'visible') !== 'visible') continue;
      const name = sheet.getAttribute('name');
      check(name && name.length <= 128 && !control.test(name) && !used.has(name) && item.path.startsWith('xl/') && files.has(item.path));
      used.add(name);
      pages.push({ name, path: item.path });
    }
    check(pages.length, '没有可以读取的可见工作表。');
    const shared = onlyRel(rels, 'sharedStrings'), styles = onlyRel(rels, 'styles');
    const strings = [];
    if (shared) {
      const table = await xml(shared, 'sst');
      for (const item of kids(table, 'si')) {
        check(strings.length < LIMIT.strings, tooLarge);
        strings.push(rich(item));
      }
    }
    const formats = styles ? numberFormats(await xml(styles, 'styleSheet')) : ['General'];
    return {
      pages: pages.map(p => p.name),
      async read(index) {
        check(pages[index]);
        return readRows(await xml(pages[index].path, 'worksheet'), strings, formats);
      }
    };
  }

  // Keep identifiers as strings at every stage. Only a simple all-zero number
  // mask proves a display width. Never invent a width from neighbouring IDs.
  const scientific = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)e[+-]?\d+$/i;
  const control = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u;
  const clean = s => s.trim().normalize('NFKC').replace(/ +/g, ' ');
  function readCell(cell, strings, formats, inheritedStyle) {
    if (one(cell, 'f')) return { text: '公式', error: '含公式，请先将对应列粘贴为值' };
    const kind = cell.getAttribute('t') || 'n';
    let text = one(cell, 'v')?.textContent || '';
    if (kind === 'inlineStr') {
      const inline = one(cell, 'is');
      text = inline ? rich(inline) : '';
    } else if (kind === 's') {
      check(/^\d{1,8}$/.test(text) && strings[Number(text)] !== undefined);
      text = strings[Number(text)];
    } else if (kind === 'str') text = escapes(text);
    if (!text) return null;
    check(text.length <= 32768, tooLarge);
    if (control.test(text)) return { text: '含控制字符', error: '含换行、制表符或隐藏字符' };
    text = clean(text);
    if (!text) return null;
    if (scientific.test(text.replace(/^'/, ''))) return { text, error: '是科学计数法，请核对原始学号并改为文本' };
    if (kind === 'n') {
      if (!/^\d+(?:\.0+)?$/.test(text)) return { text, error: '不是整数，请核对原表并改为文本' };
      text = text.split('.')[0];
      if (text.length > 15) return { text, error: '数字超过 15 位，精度可能已丢失，请从原始名单恢复为文本' };
      const style = cell.getAttribute('s') || inheritedStyle || '0';
      const format = /^\d{1,6}$/.test(style) ? formats[Number(style)] : '';
      if (/^0{2,48}$/.test(format)) return { text: text.padStart(format.length, '0'), padded: true };
      if (!['General', '0', '@'].includes(format)) return { text, error: '数字格式不明确，请用文本保存原值' };
      return { text, numeric: true };
    }
    if (!['inlineStr', 's', 'str'].includes(kind)) return { text, error: '含日期、布尔值或错误值，请核对原表' };
    if (/^[=+@-]/.test(text)) return { text, error: '内容像公式，请改为普通姓名或学号' };
    return { text };
  }
  function columnLabel(number) {
    let name = '';
    while (number) {
      number--;
      name = String.fromCharCode(65 + number % 26) + name;
      number = Math.floor(number / 26);
    }
    return name;
  }
  function readRows(root, strings, formats) {
    const data = one(root, 'sheetData');
    check(data);
    const rows = [], columns = new Set(), hiddenRows = [], hiddenColumns = new Set();
    const colStyles = new Map();
    const isHidden = el => ['1', 'true'].includes(el.getAttribute('hidden'));
    for (const group of kids(root, 'cols')) for (const col of kids(group, 'col')) {
      const start = positiveInt(col.getAttribute('min'), 16384);
      const end = Math.min(positiveInt(col.getAttribute('max'), 16384), LIMIT.columns);
      const style = col.getAttribute('style'), hidden = isHidden(col);
      for (let i = start; i <= end; i++) {
        if (hidden) hiddenColumns.add(i);
        if (style) colStyles.set(i, style);
      }
    }
    let last = 0, count = 0, characters = 0;
    for (const row of kids(data, 'row')) {
      const number = positiveInt(row.getAttribute('r') || String(last + 1), LIMIT.rows);
      check(number > last);
      last = number;
      if (isHidden(row)) { hiddenRows.push(number); continue; }
      const rowStyle = ['false','0'].includes(row.getAttribute('customFormat')) ? '' : row.getAttribute('s');
      const values = new Map();
      let col = 0;
      for (const cell of kids(row, 'c')) {
        check(++count <= LIMIT.cells, tooLarge);
        const address = cell.getAttribute('r');
        if (address) {
          const match = /^([A-Z]{1,3})(\d{1,7})$/.exec(address);
          check(match && Number(match[2]) === number);
          const next = Array.from(match[1]).reduce((acc, c) => acc * 26 + c.charCodeAt(0) - 64, 0);
          check(next > col);
          col = next;
        } else col++;
        if (hiddenColumns.has(col)) continue;
        const value = readCell(cell, strings, formats, rowStyle || colStyles.get(col));
        if (!value) continue;
        characters += value.text.length;
        check(col <= LIMIT.columns && characters <= 2 * MiB, tooLarge);
        columns.add(col);
        values.set(col, value);
      }
      if (values.size) rows.push({ number, values });
    }
    return { rows, columns: Array.from(columns).sort((a,b) => a-b), hiddenRows,
      hiddenColumns: hiddenColumns.size };
  }
  const nameWords = new Set(['姓名','名字','学生姓名','学生名字','同学姓名','学员姓名','真实姓名',
    '成员姓名','组员姓名','员工姓名','name','fullname','studentname']);
  const idWords = new Set(['学号','学籍号','学生学号','编号','工号','员工号','学生编号','成员编号',
    '员工编号','id','studentid','studentno','学号/工号','工号/学号']);
  const word = cell => cell?.error ? '' : (cell?.text || '').toLowerCase()
    .replace(/[\s_＊*\-]/g, '').replace(/\(必填\)$/, '');
  function headings(row) {
    const names = [], ids = [];
    if (row) for (const [col, cell] of row.values) {
      if (nameWords.has(word(cell))) names.push(col);
      if (idWords.has(word(cell))) ids.push(col);
    }
    return { name: names.length === 1 ? names[0] : 0, id: ids.length > 1 ? -1 : ids[0] || 0,
      score: Number(names.length > 0) * 2 + Number(ids.length > 0) };
  }
  function guessHeader(data) {
    let score = 0, header = 0;
    for (const row of data.rows.slice(0, 20)) {
      const result = headings(row);
      if (result.score > score) { score = result.score; header = row.number; }
    }
    return header;
  }
  function guessColumns(data, header) {
    const first = data.rows.find(r => r.number === header);
    if (first) return headings(first);
    const values = data.rows[0]?.values;
    if (!values) return { name: 0, id: 0 };
    if (data.columns.length === 1) return { name: data.columns[0], id: 0 };
    if (data.columns.length === 2) {
      const looksLikeID = n => /^(?=.*\d)'?[a-z0-9-]+$/i.test(values.get(n)?.text || '');
      const [a, b] = data.columns;
      if (looksLikeID(a) !== looksLikeID(b)) return looksLikeID(a) ? { id:a, name:b } : { id:b, name:a };
    }
    return { name: 0, id: 0 };
  }

  function preview(data, header, nameCol, idCol, parseRoster) {
    check(data.rows.length, '这张表没有可见内容，请换一张工作表。');
    check(nameCol && data.columns.includes(nameCol), '没有识别到姓名列，请选择对应列。');
    check(idCol === 0 || data.columns.includes(idCol), '有多个编号列，请选择要使用的学号列。');
    check(!idCol || idCol !== nameCol, '姓名和学号需要选不同的列。');
    const rows = data.rows.filter(r => r.number > header);
    check(rows.length, '表头下没有名单，请检查表头行。');
    check(rows.length <= LIMIT.people, '每批最多 2,000 人，请拆成几批。');
    const entries = [], lines = ['学号\t姓名'];
    let numeric = 0, padded = 0, issues = 0;
    for (const row of rows) {
      const name = row.values.get(nameCol), id = row.values.get(idCol);
      const problem = name?.error || id?.error || (!name ? '缺姓名' : '');
      if (id?.numeric) numeric++;
      if (id?.padded) padded++;
      const entry = { number: row.number, name: name?.text || '', id: id?.text || '', problem };
      entries.push(entry);
      lines.push(entry.id + '\t' + entry.name);
    }
    const text = lines.join('\n');
    check(text.length <= 200000, '名单超过 20 万字符，请分批导入。');
    const parsed = parseRoster(text);
    for (const issue of parsed.issues) {
      const entry = entries[issue.line - 2];
      check(entry);
      if (!entry.problem) entry.problem = issue.reason;
    }
    for (const p of parsed.people) {
      const entry = entries[p.line - 2];
      check(entry);
      entry.id = p.id;
      entry.name = p.name;
      entry.same = p.sameName;
      entry.repeat = p.code && parsed.ids.get(p.code)?.length > 1;
    }
    for (const entry of entries) if (entry.problem) issues++;
    const blank = rows[rows.length - 1].number - header - rows.length -
      data.hiddenRows.filter(n => n > header && n < rows[rows.length - 1].number).length;
    const repeated = map => Array.from(map.values()).filter(group => group.length > 1).length;
    return { entries, numeric, padded, issues, blank, missing: entries.filter(r => !r.id).length,
      names: repeated(parsed.names), ids: repeated(parsed.ids),
      text: !issues && parsed.people.length === rows.length ? text : '' };
  }

  // CommonJS is only for the synthetic, browser-free verification harness.
  if (typeof document === 'undefined') {
    if (typeof module === 'object') module.exports = { openBook, guessHeader, guessColumns, preview };
    return;
  }
  const entry = document.getElementById('sheetEntry');
  if (!entry) return;
  function element(tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const choose = element('button', '导入 .xlsx');
  choose.type = 'button';
  choose.className = 'text';
  choose.setAttribute('aria-haspopup', 'dialog');
  const fileInput = element('input');
  fileInput.type = 'file';
  fileInput.accept = '.xlsx';
  fileInput.hidden = true;
  fileInput.id = 'sheetFile';
  entry.append(choose, fileInput);
  const dialog = element('dialog');
  dialog.id = 'sheetDialog';
  dialog.setAttribute('aria-labelledby', 'sheetTitle');
  // Static interface only. File names, headings, worksheet and cell data use textContent.
  dialog.innerHTML = [
    '<div class="sheetHead"><h2 id="sheetTitle">核对名单</h2><span>仅在本机读取</span></div>',
    '<div id="sheetFilename"></div>',
    '<div id="sheetFields" hidden>',
    '<label>工作表<select id="sheetPage"></select></label>',
    '<label>表头行<select id="sheetHeader"></select></label>',
    '<label>姓名列<select id="sheetName"></select></label>',
    '<label>学号列<select id="sheetID"></select></label>',
    '</div>',
    '<div id="sheetStatus" role="status" aria-live="polite"></div>',
    '<div id="sheetScroll" hidden tabindex="0" aria-label="导入预览">',
    '<table aria-label="待导入的名单"><thead><tr>',
    '<th scope="col">原行</th><th scope="col">学号</th><th scope="col">姓名</th><th scope="col">核对</th>',
    '</tr></thead><tbody id="sheetRows"></tbody></table></div>',
    '<div class="sheetFoot"><span id="sheetReplace"></span>',
    '<button type="button" id="sheetCancel">取消</button>',
    '<button type="button" id="sheetConfirm" class="primary" disabled>确认导入</button></div>'
  ].join('');
  document.body.append(dialog);
  const find = suffix => dialog.querySelector('#sheet' + suffix);
  const page = find('Page'), header = find('Header'), names = find('Name'), ids = find('ID');
  const fields = find('Fields'), status = find('Status'), scroll = find('Scroll'), body = find('Rows');
  const confirm = find('Confirm'), replace = find('Replace');
  let book, data, ready = '', generation = 0;
  function message(text, warning = false) {
    status.textContent = text;
    status.classList.toggle('sheetWarning', warning);
  }
  function resetPreview() {
    ready = '';
    confirm.disabled = true;
    confirm.textContent = '确认导入';
    replace.textContent = '';
    body.replaceChildren();
    scroll.hidden = true;
  }
  function error(err) {
    resetPreview();
    message(err instanceof SheetError ? err.message : damaged, true);
  }
  function options(select, values, chosen) {
    select.replaceChildren(...values.map(([value, label]) => {
      const option = element('option', label);
      option.value = String(value);
      return option;
    }));
    select.value = String(chosen);
  }
  function display() {
    resetPreview();
    if (!data) return;
    try {
      const result = preview(data, +header.value, +names.value, +ids.value, window.Receipt.parseRoster);
      const notes = [result.entries.length + ' 条名单'];
      if (result.names) notes.push(result.names + ' 组重名');
      if (result.ids) notes.push(result.ids + ' 组学号重复');
      if (!+ids.value) notes.push('仅导入姓名');
      else if (result.missing) notes.push(result.missing + ' 人缺学号');
      if (result.blank) notes.push('跳过 ' + result.blank + ' 个空行');
      if (data.hiddenRows.length || data.hiddenColumns) notes.push('已跳过隐藏行列');
      if (result.padded) notes.push(result.padded + ' 个学号按原格式补零');
      let summary = notes.join(' · ');
      if (result.numeric) summary += '。' + result.numeric + ' 个学号为数值，原表可能已丢失前导零，请核对。';
      if (result.issues) {
        const first = result.entries.find(item => item.problem);
        summary = '第 ' + first.number + ' 行' + first.problem + '。共 ' + result.issues + ' 行需修正。' + summary;
      }
      message(summary, !!(result.issues || result.numeric || result.ids));
      const fragment = document.createDocumentFragment();
      for (const item of result.entries) {
        const row = element('tr');
        const marks = [];
        if (item.same) marks.push('重名');
        if (item.repeat) marks.push('学号重复');
        if (!item.id && +ids.value) marks.push('缺学号');
        row.append(element('td', item.number), element('td', item.id || '—'),
          element('td', item.name || '—'), element('td', item.problem || marks.join('、')));
        if (item.problem || marks.length) row.className = 'sheetMarked';
        fragment.append(row);
      }
      body.append(fragment);
      scroll.hidden = false;
      scroll.scrollTop = 0;
      ready = result.text;
      confirm.disabled = !ready;
      if (ready) {
        replace.textContent = '确认后替换当前名单';
        confirm.textContent = '导入 ' + result.entries.length + ' 人';
      }
    } catch (err) { error(err); }
  }
  function columnChoices() {
    if (!data) return;
    const row = data.rows.find(r => r.number === +header.value);
    const candidates = data.columns.map(c => {
      const sample = row?.values.get(c)?.text || data.rows.find(r => r.number > +header.value && r.values.has(c))?.values.get(c).text;
      return [c, columnLabel(c) + (sample ? ' · ' + sample.slice(0, 32) : '')];
    });
    const suggested = guessColumns(data, +header.value);
    options(names, [[0, '请选择姓名列'], ...candidates], suggested.name);
    const idChoices = [[0, '不含学号'], ...candidates];
    if (suggested.id === -1) idChoices.unshift([-1, '请选择学号列']);
    options(ids, idChoices, suggested.id);
    display();
  }
  async function selectPage() {
    const key = ++generation;
    resetPreview();
    data = null;
    for (const select of [header, names, ids]) { select.disabled = true; select.replaceChildren(); }
    message('正在读取工作表…');
    try {
      const rows = await book.read(+page.value);
      if (key !== generation || !dialog.open) return;
      data = rows;
      const suggestions = rows.rows.slice(0, 20).map(row => [row.number, '第 ' + row.number + ' 行 · ' +
        Array.from(row.values.values()).slice(0, 3).map(c => c.text.slice(0, 16)).join(' / ')]);
      options(header, [[0, '无表头'], ...suggestions], guessHeader(rows));
      for (const select of [header, names, ids]) select.disabled = false;
      columnChoices();
    } catch (err) {
      if (key === generation && dialog.open) error(err);
    }
  }
  async function selectFile() {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const key = ++generation;
    book = data = null;
    resetPreview();
    fields.hidden = true;
    find('Filename').textContent = Array.from(file.name, ch => control.test(ch) ? '▧' : ch).join('');
    message('正在读取工作簿…');
    if (!dialog.open) dialog.showModal();
    try {
      const loaded = await openBook(file);
      if (key !== generation || !dialog.open) return;
      book = loaded;
      options(page, loaded.pages.map((name, i) => [i, name]), 0);
      fields.hidden = false;
      await selectPage();
    } catch (err) {
      if (key === generation && dialog.open) error(err);
    }
  }
  choose.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', selectFile);
  page.addEventListener('change', selectPage);
  header.addEventListener('change', columnChoices);
  names.addEventListener('change', display);
  ids.addEventListener('change', display);
  find('Cancel').addEventListener('click', () => dialog.close());
  function clearSelection() {
    generation++;
    fileInput.value = '';
    data = book = null;
    resetPreview();
    fields.hidden = true;
    for (const select of [page, header, names, ids]) select.replaceChildren();
    find('Filename').textContent = '';
    message('');
  }
  window.addEventListener('receiptclear', () => {
    if (dialog.open) dialog.close();
    clearSelection();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearSelection();
    choose.focus();
  });
  confirm.addEventListener('click', () => {
    if (!dialog.open || !ready || confirm.disabled) return;
    confirm.disabled = true;
    let result;
    try { result = window.receiveRoster(ready); }
    catch { result = { ok: false }; }
    if (!result?.ok) {
      message(result?.error || '名单未导入，请重新核对。', true);
      confirm.disabled = false;
      return;
    }
    ready = '';
    dialog.close();
    window.receiptNotice?.('已导入 ' + result.people + ' 人');
  });
})();
