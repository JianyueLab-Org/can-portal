# can-portal

**教员与管理门户** — `portal.ceruleanavi.net`

Cerulean Aviation Network 的管理面：带学员、审晋升、办活动、发奖品、公示处理结果。
一部分页面从 can-web 的 `/instr/*` 和 `/super/*` 搬来，其余是这里新写的。

工程约定给人和模型看的那一份在 [`AGENTS.md`](AGENTS.md)（`CLAUDE.md` 是它的软链
接）。这份 README 只讲怎么跑起来。

## 页面

| 地址                | 做什么                                     | 最低等级 |
| ------------------- | ------------------------------------------ | -------- |
| `/`                 | 302 到当前等级看得见的第一页               | 8 (I1)   |
| `/instr/roster`     | 花名册 —— 看和改管制员的分部权限           | 8 (I1)   |
| `/instr/promote`    | 晋升 —— 为够格的学员提交申请               | 8 (I1)   |
| `/instr/sweatbox`   | 模拟机场景生成器                           | 8 (I1)   |
| `/super/activities` | 活动管理 —— 开活动、点名、结算积分         | 11 (SUP) |
| `/super/prizes`     | 奖品管理 —— 积分商城和兑换                 | 11 (SUP) |
| `/super/lottery`    | 抽奖管理 —— 开草稿、发布、取消、看中奖名单 | 11 (SUP) |
| `/super/polls`      | 投票管理 —— 开草稿、发布、关闭、看结果     | 11 (SUP) |
| `/super/points`     | 积分调整 —— 手动发放、扣除、撤销           | 11 (SUP) |
| `/super/feedback`   | 处理结果公示                               | 11 (SUP) |
| `/super/promotions` | 晋升审批                                   | 11 (SUP) |
| `/super/servers`    | 服务器目录                                 | 11 (SUP) |
| `/super/aip-access` | 航行资料库访问授权                         | 12 (ADM) |
| `/super/developers` | 开发者授权                                 | 12 (ADM) |
| `/super/audit`      | 操作审计日志                               | 12 (ADM) |

等级门槛在两个地方生效，而且读的是同一组常量：中间件（进不去）、侧栏（看不见）。
**真正拦住数据的是 can-api**，这两处都只是不给人看点下去必然 403 的东西。

## 跑起来

需要 Bun ≥ 1.3 和一个带 `read:packages` 的 GitHub 令牌 —— 设计系统
`@jianyuelab-org/can-ui` 装在 GitHub Packages 上，而 GitHub 的 npm registry 即使是
公开包也要求带令牌。

```bash
export GITHUB_TOKEN=$(gh auth token)   # 或者一个 read:packages 的 PAT
bun install
cp .env.example .env                   # 至少要设 PUBLIC_ORIGIN
bun run dev                            # http://localhost:4328
```

`.env` 里的值都不是密钥，是各站的地址。**但要注意默认值指的是线上的 can-api** ——
这个站的写操作会真的晋升一个人、真的结算一场活动的积分。

登录：这个站没有登录页。它认 can-api 签在父域 `.ceruleanavi.net` 上的会话
cookie，本地开发时那枚 cookie 不会跟到 `localhost`，所以本地会一直被 302 去主站的
`/signin`。要在本地看页面，最省事的办法是在浏览器里把 `.ceruleanavi.net` 的
`can_session` 复制到 `localhost`。

## 门禁

```bash
bun run lint     # format:check + astro check + vue-tsc + bun test + check:pages
bun run build
```

CI 跑的是同样这些（`.github/workflows/check.yml`）。测试就在 `src/` 旁边，`bun test` 跑。

## SweatBox 参考数据

数据**不在这个仓库**：站位、跑道头和定位点由 can-db 提供，页面运行时向
`/api/v1/aip/*` 取，`src/lib/sweatboxPerf.ts` 里只有十四张性能表。这个仓库没有一个
字节的 AIRAC 派生数据，所以它是公开仓库。

## 投票

官方投票的标题必填，说明选填，最多 2000 个 Unicode 码点。
说明按纯文本显示，保留换行，不渲染 HTML。
先更新 can-api 的可空说明列，再部署 can-api，最后部署前端。

发起时可以勾选「允许多选」，默认关闭，发起后不能更改。
多选的部署顺序：先推送 can-api 的 `poll.multiple` 和 `pollVote.optionMask` 两列，再部署 can-api，最后部署本站。

## 部署

`.dockerignore` 从构建上下文排除所有层级的 `.env*`、`.npmrc`、本地依赖、构建产物、Git 元数据和
`navdata/`（包括 `data/navdata/`）。源码（含 SweatBox 性能表）、`public/`、词典、脚本、`Dockerfile`、`.dockerignore` 和 `deploy/` 保留。
构建阶段生成无凭据的 `.npmrc`，其中令牌为字面的 `${GITHUB_TOKEN}` 占位符。
运行配置由容器环境变量提供，包令牌仅通过 BuildKit 的 `github_token` secret 传入；运行镜像不复制 `.npmrc`。

本地构建需启用 BuildKit，并先导出具有 `read:packages` 权限的 `GITHUB_TOKEN` 环境变量：

```bash
DOCKER_BUILDKIT=1 docker build --secret id=github_token,env=GITHUB_TOKEN -t can-portal .
```

`deploy/k8s.yaml`，jyl-tyo 集群，namespace `can-portal`，Ingress 走
`cloudflare-tunnel`。推 `main` 就部署（`.github/workflows/deploy.yml`）。

**这个站没有任何应用级 Secret。**

## 相关仓库

- **can-api** — 会话、成员数据和所有写操作。管理接口是它的 `/api/v1/super/*`。
- **can-db** — SweatBox 参考数据和活动席位的来源，只读。
- **can-web** — 主站。登录页在那儿，旧的 `/instr/*` 和 `/super/*` 地址在那儿转发到这里。
- **can-controller** — 管制员中心。这里的页面经网络切换器进入，它的侧栏不链到这里。
- **can-ui** — 设计系统。这个站的每一个组件都来自它。
