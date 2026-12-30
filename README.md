# 收齐

**[在线试一份名单](https://damocles1-study.github.io/shouqi/#sample)** · [下载离线网页和样例](https://github.com/Damocles1-study/shouqi/releases/download/v1.1.3-preview.1/Shouqi-Web.zip) · [下载 Mac 预览版](https://github.com/Damocles1-study/shouqi/releases/download/v1.1.3-preview.1/Shouqi-Mac-arm64.zip) · [校验与版本说明](https://github.com/Damocles1-study/shouqi/releases/tag/v1.1.3-preview.1)

名单上有两个叶青，文件却只交来一份 `叶青.txt`。该提醒谁补交？收齐把**已经对上、还缺一份、得先问清楚**的情况分开。可用来核对作业、报名材料和团队交付物。它会整理提醒文字，发送由经办人决定。

[![合成名单和四份文件，待核对、重名和缺交分开列出](docs/screenshots/example.jpg)](https://damocles1-study.github.io/shouqi/#sample)

*网页里的 8 人样例。切换列表看具体原因，再点「开始自己的批次」清空练习。*

## 用一包文件试一次

1. 从空白页开始。把[合成名单](示例/名单.tsv)连表头粘到名单框，确认有 12 人。Mac 也可以用「照片识别」选[同一份名单图](示例/名单.png)，对照原图核对首尾、同名、编号和总数，再导入。「试用示例」是另一组 8 人材料，点过的话先选「开始自己的批次」。
2. 点「选 ZIP」，选[收到的文件.zip](示例/收到的文件.zip)。也可单独拖入这个包。预览会列出 4 份，**2 人已对上、2 人待核对、8 人缺交**。按取消可原样返回，按「加入 4 份」才会计入本批。

[![预览收到的文件，检查路径、大小、匹配情况，再决定是否加入](docs/screenshots/preview.jpg)](https://damocles1-study.github.io/shouqi/)

*离线样例用另一份 12 人名单。包里有 4 份文件，目前只能确定 2 个人。*

0006 和 0009 都叫叶青。已有一份带 0006 的文件，另一份只写「叶青.txt」，仍有可能是 0006 重交。点「核对归属」再选「选人关联」。本例假定经办人已核实，选 0009 并确认。现在 **4 人已对上、8 人缺交**。

[![在两个同名候选人之间输入 0009 查找对应的编号](docs/screenshots/verify.jpg)](https://damocles1-study.github.io/shouqi/)

*经办人核实后，输入编号，选中明确的归属。这一步不能靠文件名猜。*

[![确认归属后已对上四人，还缺八人](docs/screenshots/matched.jpg)](https://damocles1-study.github.io/shouqi/)

*确认后 4 人对上，8 人缺交。点「撤销」会回到刚才的两个待核对项。*

再选[只有系统文件的反例](示例/反例-只有系统文件.zip)。收齐会说明原因，返回后仍有 4 人已对上。撤销一次回到 2 人待核，再撤销一次只留下名单。此时选[原文件夹](示例/收到的文件)即可对照。直接叠加两个来源会算作重复提交。

只留名单再选[同号不同班](示例/反例-同号不同班.zip)。学号相同，旁边的姓名却不同。两份都不能认领，页面不统计整班缺交。若只有学号没有名字，文件名本身无法证明班级，仍需查原始来源。

## 为什么先预览，再加入

最早把 ZIP 交给普通文件入口时，页面只能看见外层的一个文件名。包内已经交过的人也会被算进缺交。现在「选 ZIP」先读目录，把冲突摆在眼前。预览阶段取消，原批次保持原样。核对完成前，先暂停生成催交单。

## 拿到真实 ZIP 时

- 一次选一个普通 ZIP。只核对包内文件名和声明大小，不解压、不打开或执行提交件。姓名和编号从文件名判断。不同文件夹里的同名文件分别保留，在「文件」页能按包内路径查找。零字节会标明空文件，系统项和临时文件会计数后跳过。内层 ZIP 只算一份。
- 有中文名却没标明编码时，先检查预览有没有乱码，再勾选确认。名字不对就取消，请对方改用 UTF-8 重新打包。无法读出目录、路径有冲突、加密或超限时，整包不加入，原批次仍可撤销。具体上限与支持格式见[ZIP 验收和限制](ZIP验收.md)。
- 当前批次含 ZIP 且仍有待认领文件时，先核对归属或忽略已确认无关的文件，再生成催交单。没有一份能确认归属时，先核对名单和文件名。文件是否能打开、内容是否正确、哪份重传有效，仍要经办人判断。
- 「选人和预览」默认遮住部分姓名。复制只写剪贴板。核对表 CSV 含完整姓名、编号和文件名，包内路径只留在本机界面。刷新网页或关掉 Mac 窗口会清空这一批。需保留结果时先导出，妥善保存。

## 其他输入与隐私

可粘贴一列姓名或「编号、姓名」两列，可选择 .xlsx 名单。编号有前导零时在表格里用文本保存。姓名相同请带编号。选文件夹只核对文件名和大小，里面的 ZIP 各算一份。粘贴文件名时无法分辨空文件。名单照片尽可能用单列印刷字，反光会漏掉整行，见[实测与限制](mac/拍照.md)。

程序不申请相机或全盘权限，用户主动挑选照片、表格、文件、文件夹或 ZIP。不保存上次名单。WebKit 在本机缺少客户端网络授权会拒绝启动子进程，所以 Mac 构建含沙盒、选择文件读写、网络客户端三项声明。应用内只允许打开展示页，页面拒绝网络请求，另用 [WebKit 内容规则](https://developer.apple.com/documentation/webkit/wkcontentruleliststore)阻止 HTTP、HTTPS、WS、WSS 和 FTP。预览和文字来自同一次本机读图，使用 [Apple Vision](https://developer.apple.com/documentation/vision/recognizing-text-in-images)。不能把页面限制说成系统层物理断网。不要将真实名单、导出结果或照片发到公开仓库。

## 打开与构建

- 在线版建议只用合成样例。处理实际名单时，下载并完整解压离线包，双击 `收齐.html`。名单 TSV、模拟交件和反例都在 `示例` 中。
- Mac 版额外提供本机名单图片识别。支持 Apple Silicon，编译目标 macOS 13，1.1.3（5）已在本机解包校验。应用只有 ad hoc 签名，未公证。若系统拒绝打开，可用离线网页或自行构建。
- [本地调用约定](API.md)说明怎样复用核对规则。核心用 JavaScript，Python 3 负责生成单页。以下命令在仓库根目录执行，实测 Node.js 24。

```sh
python3 -B build.py
python3 -B build.py --check
python3 -B site.py --check
python3 -B zip-samples.py
node example.js
node verify.cjs
node session.cjs
node zip-test.cjs
node zip-session.cjs
```

表格与浏览器测试需要额外依赖。在独立测试副本中运行 `npm install --no-save --package-lock=false jszip sax playwright`，在已安装 Chrome 的 Mac 图形会话里执行以下检查。

```sh
node sheet-test.cjs
node browser-test.cjs --browser
node zip-browser.cjs --browser
```

要复验 Vision 与应用壳，还需带 macOS SDK 的 Xcode 命令行工具。在新的临时目录生成应用，不会替换已安装的副本。

```sh
bash mac/test-ocr.sh
out="$(mktemp -d)"
python3 -B mac/make.py --sample 示例/名单.png --output "$out/收齐.app"
python3 -B mac/make.py --verify "$out/收齐.app"
```

所有示例均为合成数据。开发与回归脚本有 AI 协助，最重要的判断仍留给经办人。
