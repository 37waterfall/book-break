# 豆包拆书库 · BookBreak

> 在线访问：https://37waterfall.github.io/book-break/

一个纯静态、零构建的拆书笔记库。无需 `npm install`，无需后端服务与数据库，**直接双击 `index.html` 即可在浏览器本地完整运行**，也可直接推送至 GitHub Pages 免费托管。

---

## 目录结构

```text
.
├── index.html          # 主页面（含防闪烁深色脚本、Tailwind 配置与 Markdown 排版样式）
├── js/
│   ├── marked.min.js   # 本地 Markdown 解析库（离线可用，不依赖 CDN）
│   └── main.js         # 渲染、搜索、标签筛选、弹窗与 URL Hash 路由逻辑
├── data/
│   └── books.js        # 拆书笔记数据文件（window.BOOKS 全局变量）
└── README.md           # 使用与维护说明
```

> **提示**：脚本在 `index.html` 中严格按 `data/books.js` → `js/marked.min.js` → `js/main.js` 顺序加载，请勿调换顺序，也不要改用 `fetch` 加载 JSON（否则双击 `index.html` 在 `file://` 协议下会因 CORS 限制导致无法读取）。

---

## 数据结构说明（`data/books.js`）

`data/books.js` 通过全局数组 `window.BOOKS` 维护所有拆书笔记，每条记录为如下结构（**无封面图字段**）：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `string` | 是 | 唯一标识，建议按 `book001`、`book002` 递增；用于 URL 锚点分享（如 `index.html#book001`） |
| `title` | `string` | 是 | 书名 |
| `author` | `string` | 是 | 作者名 |
| `tags` | `string[]` | 是 | 标签数组，建议每篇控制在 `2~4` 个 |
| `summary` | `string` | 是 | 简短摘要（建议 `40~60` 字），首页卡片默认两行截断展示 |
| `createTime` | `string` | 是 | 创建或更新日期，格式 `YYYY-MM-DD`，首页默认按此字段倒序排列 |
| `content` | `string` | 是 | 完整拆书正文，支持标准 Markdown（标题、列表、金句 `>`、表格、代码块等），换行使用 `\n` |

> **安全说明**：正文渲染前会自动转义原始 HTML 并过滤危险链接协议，防止 HTML 注入，同时保留完整 Markdown 语法能力。

---

## 新增笔记步骤

1. 打开 `data/books.js`。
2. 复制下方模板对象，追加到 `window.BOOKS = [ ... ]` 数组内（注意前一条末尾的英文逗号 `,`）：

```js
  {
    "id": "book004",
    "title": "在这里填写书名",
    "author": "作者名",
    "tags": ["认知思维", "个人成长"],
    "summary": "用 40~60 字概括本书最核心的收获与观点。",
    "createTime": "2026-12-01",
    "content": "# 书名：一句话核心命题\n\n## 核心观点\n- 要点一\n- 要点二\n\n> 摘录一句最打动你的金句。"
  }
```

3. 保存文件，**双击 `index.html`** 在本地浏览器中检查排版、字数统计与弹窗显示是否正常。
4. 确认无误后提交并推送到 GitHub：

```bash
git add data/books.js
git commit -m "docs: 新增《xxx》拆书笔记"
git push origin main
```

---

## 标签维护建议

为避免长期积累出现「心理 / 心理学 / 心理成长」这类近义词泛滥（标签爆炸），建议维护一份**固定可用标签清单**，新增笔记时优先复用已有标签；只有当某个新领域预计会有 3 篇以上笔记时，再新增标签并同步更新下表。

### 当前可用标签清单

| 标签 | 适用主题 |
| :--- | :--- |
| `心声流` | 心声预知、信息差吐槽与被动破局类爽文/短剧拆解 |
| `豪门宅斗` | 真假继承人、家族博弈、身份清算题材 |
| `先知苟系女主` | 预知剧情、拒绝圣母、以自保为动机的反套路主角 |
| `第三人称` | 第三人称叙事视角作品 |
| `红果短剧/番茄短篇` | 适配短篇爽文与竖屏短剧改编的爆款拆书 |
| `硬科幻` | 硬核科幻经典及降维网文/短剧改编拆解 |
| `高维干预` | 造物者视角、规则载体、文明/认知跃迁题材 |
| `AI信息隔离` | 中控/执行系统因指令冲突或保密密令失控的博弈结构 |
| `密闭惊悚` | 封闭空间求生、被监视焦虑与智商反杀题材 |
| `知乎悬疑/番茄脑洞` | 适配知乎盐选悬疑、番茄脑洞短篇与密闭短剧赛道 |
| `乡村商战` | 农产收购、基层供销、契约与行情博弈题材 |
| `天灾预判` | 提前预知自然灾害或行业黑天鹅的避险爽文结构 |
| `信任反转` | 好心被误解网暴、结果验证后舆论彻底反转的爽点结构 |
| `爽向现实向` | 偏现实商业逻辑、少悬浮感的高情绪爽文/短剧 |
| `家庭伦理` | 家庭矛盾、代际冲突、破除愚孝与道德绑架题材 |
| `憋屈打脸+温情和解` | 前期积蓄委屈反击、后期揭开心结或转向和解的情绪弧线 |

> **小建议**：每篇笔记聚焦 2~3 个最核心的标签即可，过多标签反而会稀释筛选价值。

---

## GitHub Pages 部署步骤

1. 在 GitHub 新建仓库（例如命名为 `book-break`）。
2. 将本项目推送到仓库的 `main` 分支根目录：

```bash
git init
git branch -M main
git add .
git commit -m "feat: 初始化 BookBreak 拆书笔记库"
git remote add origin https://github.com/<你的用户名>/book-break.git
git push -u origin main
```

3. 打开仓库页面，进入 **Settings → Pages**：
   - **Source** 选择 `Deploy from a branch`
   - **Branch** 选择 `main`，目录选择 `/ (root)`，点击 **Save**
4. 等待 **1~2 分钟** 部署生效，刷新页面即可看到访问链接。

### 访问路径与子路径 404 注意事项

- 项目仓库的默认访问地址通常是：`https://<你的用户名>.github.io/book-break/`（带 `/book-break/` 子路径）。
- 若资源路径写成以 `/` 开头的绝对根路径（如 `/js/main.js`、`/data/books.js`），浏览器会去请求 `https://<用户名>.github.io/js/main.js`，从而在子路径站点下出现 **404 白屏**。
- 本项目所有静态脚本均已使用相对路径（`./data/books.js`、`./js/marked.min.js`、`./js/main.js`），且 favicon 使用内联 SVG Data URI，可直接兼容本地 `file://` 与 GitHub Pages 子路径部署，后续维护请继续保持相对路径写法。
- 分享单篇笔记时，可直接使用弹窗顶部的「复制链接」按钮，或在地址后拼接 `#book001`（例如 `https://<你的用户名>.github.io/book-break/#book001`）。
