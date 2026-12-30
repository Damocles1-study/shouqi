# 收齐的本地调用约定

用来核对收件，直接打开 [网页](https://damocles1-study.github.io/shouqi/) 即可。想把相同规则放进自己的本地工具，可以复用 [engine.js](engine.js) 和 [example.js](example.js)。引擎只吃文字和文件元数据，既不打开路径，也不维护批次。示例不依赖网络、包管理器或后台服务。

## 跑一遍

准备 Node.js 18 或更新版本，在本目录执行下面的命令。

~~~sh
node example.js
~~~

六个人、六份合成文件中，有一份没按要求命名，一份只有同名者的姓名，还有两份属于同一个人。程序先把冲突保留下来，随后用三个模拟的人工决定再算一次。最初 1 人已对上、3 人待核对、2 人缺交。处理后 4 人已对上、1 人需补交、1 人缺交。示例打印脱敏文字，生成的完整 CSV 只留在内存中。

在自己的 CommonJS 脚本里可以这样使用。浏览器中用 engine.js 暴露的 window.Receipt，省去 require 那一行。引擎函数均同步返回，独立的 ZIP 读取接口为异步。

~~~js
const Receipt = require('./engine.js')

const input = {
  roster: '学号\t姓名\n001\t云舒\n002\t何叶\n003\t郁青',
  files: [
    { name: '001_云舒.pdf', size: 4812 },
    { name: '修改后.pdf', size: 2893 },
    '003_郁青.png'
  ],
  allow: 'pdf docx'
}

const first = Receipt.analyze(input)
console.log(first.counts)
console.log(first.unmatched.map(f => [f.k, f.reason]))

// 只有在何叶本人确认“修改后.pdf”是他交的时，才做这次关联。
const reviewed = Receipt.analyze({ ...input, overrides: { 1: 3 } })
const reminder = Receipt.message(reviewed, { groups: ['repair'], mask: true })
const privateCsv = Receipt.csv(reviewed)

// 撤销时重新运行原输入即可。
const reset = Receipt.analyze(input)
~~~

调用方只需要待办和计数时，可用示例导出的 reviewBatch(input)。它有意省略完整姓名、编号、文件名和原始名单行。名单行号和文件序号仍可能与原表对应，留在本机使用。

## 输入

| 字段 | 类型 | 约定 |
|---|---|---|
| roster | 字符串 | 一人一行。可只填姓名，或用制表符分隔学号和姓名。建议保留「学号」「姓名」列名，方便定位额外列。也认工号、编号、ID、Name 等常用列名。最多 2,000 个非空数据行，20 万个 UTF-16 单元。 |
| files | 数组 | 每项为文件名字符串，或含 name 和 size 的对象。最多 5,000 份。大小单位字节，未知可省略或填 null，数字 0 代表实测空文件。只取路径末段，不打开文件。 |
| allow | 字符串 | 留空不限格式。可填 pdf docx、.PDF, .docx、tar.gz 等，最多 32 个扩展名。按文件名末尾判断，无法识别伪装内容。 |
| overrides | 普通对象 | 手动决定。键是文件序号 k，从 0 开始。值是名单的原始行号 line，从 1 开始且计入表头和空行，或字符串 ignore。删除该键并重算即恢复自动判断。 |

**不要将行号和文件下标混用。** 例子中的 1:3 把第二份文件关联给名单第三行的何叶。名单换行、排序或增删文件后，旧序号可能仍在范围内却已指向别人。请同步丢弃旧映射。越界或非整数映射会抛错。页面在改名单时自动重置映射。

建议调用前只拷贝提交文件的 name、size。收件页不会读取提交文件内容。用户明确选作名单的 .xlsx 属于另一条输入路径，由 sheet.js 在本机读取并预览，经确认后才传给名单入口。该入口与普通文件选择相互独立。

## 大批量同名文件

页面和 ZIP 预览调用 Receipt.analyze(input, {compact:true})。同一批里，候选行号和关联文件的相同列表可以共享，数组只读。要就地排序时先复制数组。缓存只在本次分析内存在，实际文件大小、格式、人工归属和忽略仍逐件判断。省略第二个参数保留原调用约定，各条记录的数组仍可单独修改。

## 返回结果

- Receipt.parseRoster(text) 返回 people、issues 和两个 Map 索引 names、ids。每个人的 key 与 line 均是原始行号，id 是保留前导零的字符串，name 是姓名，flags 列出重复编号等问题。常规坏行保存在 issues，各含 line、reason 和 source。不要直接记录 source。
- Receipt.fileRecord(name, size) 得到只含 name 和 size 的元数据。Receipt.namesFromText(text) 按行解析文件名并将大小设为 null。Receipt.formats(text) 得到标准化的扩展名数组。
- Receipt.analyze(input) 返回 people、issues、rows、records、unmatched、ignored、counts 和 accepted。rows 是按原始行号查人的 Map，直接序列化 Map 会丢索引。records 完整保留输入顺序和重传。unmatched 是待认领的文件子集，ignored 是临时文件及手动排除的子集。accepted 是已解析格式。
- 每个名单项有 state、reason、next、files 和 doubts。files 只含已归属的文件，doubts 是因同名或冲突可能与此人有关的文件。一个待认领文件可以影响多人，不能把所有 doubts 的条数相加当文件数。
- 每条文件记录含 k、name、size、owner、candidates、reason、fail、temporary、repeat、manual、ignored。owner 是原始名单行号或 null，candidates 是可能相关的行号数组。fail 记录空文件、格式问题或隐藏字符。手动改归属不会消除实际文件问题。repeat 只是一条文件名线索，不能用它推断最新版本。
- counts 的四种状态互斥，总和等于有效名单人数。ignored 文件不会计作提交。姓名相同但有不同编号时，清晰的编号可分人。完全相同且都无编号的行需要先补编号或更正名单。

| 状态 | 页面显示 | 处理建议 |
|---|---|---|
| missing | 缺交 | 先看是否还有未认领文件，再确认是否已交。 |
| repair | 需补交 | 核实空文件、格式不符等明确问题。 |
| check | 待核对 | 解决同名、身份冲突、名单重复或多个版本。 |
| ok | 已对上 | 已关联一份符合当前规则的文件，内容仍需另查。 |

有个别名单行无法理解时，正常行仍会计算，坏行在 issues。集成方应先处理坏行，再生成催交单。格式配置不合法、名单超限或映射越界等错误抛出 Error，适合向本机操作者展示 error.message。

## 脱敏、导出与页面接入

Receipt.message(result, options) 返回一段纯文字。默认 groups 为 ['missing', 'repair']，可选 check。omit 填要排除的名单行号数组，mask 默认 true。关闭 mask 才会保留完整姓名中的非数字字符。任何选项下都不会主动拼入编号或文件名。没有选中人员时返回空字符串。脱敏简称可能重复，先预览再转交。调用不会复制或发送消息。

Receipt.csv(result) 返回带 UTF-8 BOM 的 CSV 字符串。每个归属文件一行，没有文件的成员保留一行。待认领、被忽略及名单错误分别附后。所有字段用双引号包裹，字段内双引号翻倍。非空编号、以公式标记开头的可疑字段加单引号，控制字符替换为空格。部分软件会显示保护用的单引号。**这份表包含完整姓名、编号和文件名，建议只用于内部核对。**

打包页的 window.receiveRoster(text) 接收制表符分隔的名单并重算。成功返回 { ok: true, people: 人数, issues: 坏行数 }，失败返回 { ok: false, error: 提示 }。实际名单替换示例时会先去掉示例文件。普通批次换名单保留原文件，重置旧的人工决定。此方法不会发起网络请求。页面清空时向 window 发送 receiptclear 事件，附加组件应清掉自己的预览和临时引用。

## 选中 ZIP 后如何预览

先加载 [zip.js](zip.js) 和 [engine.js](engine.js)。浏览器调用 window.ReceiptZip，Node 可用 require('./zip.js')。下例中的 file 是用户明确选中的单个 File。预览对象只在当前操作中有效。

~~~js
async function preview(file, roster, existing, signal, progress) {
  const capacity = Receipt.limits.files - existing.length
  const zip = await ReceiptZip.read(file, { capacity, signal, progress })
  const visible = zip.files.filter(f => !Receipt.isTemporary(f.name))
  if (!visible.length) throw new Error('没有可核对的文件')
  const draft = existing.concat(visible)
  return { zip, draft, result: Receipt.analyze({ roster, files: draft }) }
}
~~~

read 接受一个普通 .zip 文件，支持 File.slice 区间读取。capacity 为剩余份数，默认 5,000，在跳过隐藏项之后、过滤临时件之前校验。signal 为可选的 AbortSignal。progress(已核记录数, 总记录数) 按本地头核验进度通知，包含目录。取消、超限、没有有效文件或结构冲突时拒绝整个 Promise。不能把部分读取写回批次。

返回对象含 files、hidden、directories、unmarked。files 各项有 name、size 和 path，依次是末段文件名、声明字节数和包内相对路径。后面三个字段是跳过的隐藏文件数、目录数及可见记录中非 ASCII 名称未标明编码的数量。遇到 unmarked 先让用户对照预览。页面在确认加入前还检查批次是否变化，并保留来源、格式与人工决定。完整流程见 [zip-ui.js](zip-ui.js) 与 [app.js](app.js)。Receipt.isTemporary(name) 仅判断常见临时文件名，不等同于目录和路径校验。

分析引擎不记录是否来自 ZIP。无任何归属时 Receipt.message 返回空串。Receipt.csv 本身仍能构造诊断表。页面另在已有名单却全无归属时禁用导出、催交并暂不统计缺交。有名单解析问题，或批次含 ZIP 且仍有未认领文件，也先暂停催交。集成方要保留同等检查，不能只调用 message 就认定可以联系所有人。

只读提交包元数据的约束适用于 read。用户明确选择 XLSX 作为名单时，[sheet.js](sheet.js) 在内存中用 workbook 校验表格目录并读出所需表格内容。这条路径不用于提交件。[格式边界与实测](ZIP验收.md)。

## 构建和检查

~~~sh
python3 -I -B -S -X utf8 build.py
python3 -I -B -S -X utf8 build.py --check
node verify.cjs
node session.cjs
node zip-test.cjs
node zip-session.cjs
node sample.cjs
node example.js
~~~

build.py 将 page.html、style.css、engine.js、app.js、zip.js、zip-ui.js、zip.css 和表格组件内嵌到收齐.html。在完整交付目录保留 sheet.css、sheet.js。verify.cjs 覆盖归属、格式、脱敏、注入防护和 2,000 人合成批次。session.cjs 用最小 DOM 模拟真实处理器，并禁止普通文件入口读取提交文件的其他属性。

维护环境已有 JSZip 和 sax 时还可运行 node sheet-test.cjs。获准的图形会话中可用 node browser-test.cjs --browser 与 node sheet-test.cjs --browser 复验打包页面，需要 Playwright 和可用 Chromium。这些工具只用于维护，发给同学时只需收齐.html。
