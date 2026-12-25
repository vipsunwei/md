---
title: Node.js 服务部署实践
date: 2026-12-25
aside: true
tags:
  - nodejs
  - docker
  - 部署
---

# Node.js 服务部署实践

一个 Node 服务写完之后, 真正麻烦的是怎么让它**长期稳定地跑在服务器上**: 挂了能自动起来, 日志不能塞满磁盘, 重启时不能把正在处理的请求掐断, 内存涨上去要能查到原因.

这篇按"从裸机到容器"的顺序串一遍, 前面几篇的 [Docker 命令](../docker/docker命令)、[Docker Compose 使用教程](../docker/docker-compose)、[Nginx 配置实战](../nginx/nginx配置)、[Linux 服务器常用命令](../linux/linux常用命令) 里的东西这里会直接用, 不再重复解释.

## 先选部署方式

| 方式 | 适合场景 | 优点 | 缺点 |
| --- | --- | --- | --- |
| PM2 | 传统云服务器, 只有 Node, 不装 Docker | 上手最快, 自带守护/日志/集群 | 依赖宿主机环境, 换机器要重装一遍 |
| systemd | 追求"系统原生", 不想装额外工具 | 系统自带, 日志进 journald 自动轮转(`SystemMaxUse` 管容量, `MaxRetentionSec` 管时间) | 配置要手写, 轮转粒度比 logrotate 粗 |
| Docker + Compose | 多服务, 要可复现, 要 CI/CD | 环境一致, 依赖一起编排 | 多一层容器, 排错要懂网络和卷 |

判断标准很简单: **一个服务跑在一台机器上, 用 PM2 就够; 服务和 MySQL/Redis/Nginx 一起上线, 用 Compose**. 下面两种都写, 最后给迁移路径.

:::warning
不管哪种方式, 都**不要**用 `node app.js &` 或者 `nohup node app.js &` 长期跑. 机器重启就没了, 进程挂了也没人拉起来, 日志还会无限增长.
:::

## 裸机部署: 环境准备

### Node 版本管理

不要用系统包管理器装的 Node(版本太老, 且不好切). 用 nvm 或 fnm:

```bash
# 安装 nvm 后(生产用维护期内的 LTS; Node 20 已于 2026-04 停止维护, 此处以 24 为例)
nvm install 24
nvm use 24
nvm alias default 24   # 新开的 shell 默认用 24

node -v
```

:::tip
`nvm alias default` 这一步经常被漏掉, 结果是登录服务器后 `node -v` 又变回老版本, 服务启动报语法错误.
:::

### 目录约定

```
/opt/myapp/
├── current -> releases/20261225-1530  # 软链接, 指向当前版本
├── releases/
│   ├── 20261225-1530/   # 目录名带时分秒: 同日多次发版互不覆盖, 见下面流程
│   └── 20261218-0900/
└── shared/
    ├── .env                    # 环境变量, 不进代码仓库
    ├── ecosystem.config.cjs    # PM2 生态配置, 见下面"用 PM2 守护"一节
    └── logs/
```

好处是回滚只是"把软链接指回上一个目录"再重载一次进程, 不用重新拷代码. 但"重载"用什么方式有讲究, 见下面 PM2 一节的说明.

:::warning
注意 `process.cwd()` 返回的是**解析软链后的真实路径**(即 `releases/20261225-1530`), 不是 `/opt/myapp/current`. 所以共享目录要用绝对路径 `/opt/myapp/shared/.env` 去读, 写 `../shared` 只会找到 `releases/shared`.
:::

```bash
# 全新机器先建好目录骨架
mkdir -p /opt/myapp/{releases,shared/logs}

# 部署一个新版本的大致流程
# 版本目录带时分秒(如 20261225-1530): 同日发多次版时 mkdir -p 不会清空旧目录,
# 固定用日期的话, tar 只覆盖同名文件, 上一版删掉的文件会残留下来继续参与运行
cd /opt/myapp/releases
mkdir -p 20261225-1530               # tar -C 不会自动建目录
# 约定: 打包用 tar -czf myapp.tar.gz -C myapp .(包里没有顶层目录)
# 打包时带了顶层目录的话, 解包要加 --strip-components=1, 否则会多一层 myapp/
tar -xzf /tmp/myapp.tar.gz -C ./20261225-1530

# 先在版本目录里把依赖装好, 成功了再切软链, 避免"切到一半失败"
cd /opt/myapp/releases/20261225-1530
npm ci --omit=dev

ln -sfn /opt/myapp/releases/20261225-1530 /opt/myapp/current

# 必须从绝对路径重载生态配置: 有同名进程就重载, 没有就新建
# (单实例 fork 下这个"重载"实际是重启, 有几百毫秒中断, 见下面 PM2 一节)
pm2 startOrReload /opt/myapp/shared/ecosystem.config.cjs --update-env
pm2 save
```

:::warning
`pm2 start app.js` 之后切软链再 `pm2 reload myapp` 是**没用的**: 启动时如果你 `cd` 进的是软链目录, shell 给出的 cwd 已经是解析后的物理路径(`releases/20261218`), PM2 按这个 cwd 去解析 `./app.js`, 记进 `pm_exec_path` / `pm_cwd` 的自然就是那个具体版本目录, 切完 `current` 它重载的还是旧版本那份. 所以入口要用下面那种 `cwd: '/opt/myapp/current'` 的生态配置, 每次发版从绝对路径 `startOrReload` 它. 想确认当前到底跑的是哪份代码:

```bash
pm2 jlist | tr ',' '\n' | grep -E 'pm_exec_path|pm_cwd'
```

输出里应该含 `/opt/myapp/current/`, 而不是某个写死的 `releases/20261225`.
:::

### 环境变量

```bash
# 新机器上建好空文件并带权限; 幂等写法, 已存在时不会把内容清空
[ -f /opt/myapp/shared/.env ] || install -m 600 /dev/null /opt/myapp/shared/.env
# 进程以非 root 用户运行时(PM2 以 nodeapp 跑, 或 --env-file 写进 ExecStart),
# 是进程自己去 open 这个文件, root 属主 + 600 会直接 EACCES, 把属主改成运行用户:
# chown nodeapp:nodeapp /opt/myapp/shared/.env
# (systemd 的 EnvironmentFile= 由 root 在降权前读, 那条路径可以保持 root 属主)
```

```bash
# Node 20.6+ 自带 --env-file, 不需要 dotenv
node --env-file=/opt/myapp/shared/.env app.js
```

:::warning
`NODE_ENV=production` 不只是"标记", 它会改变很多库的行为(比如 Express 关闭详细错误栈, React 走生产构建). 但它**不能**用来代替配置管理, 别把密钥写死在判断 `NODE_ENV` 的代码分支里.
:::

:::warning
这份 `.env` 会被 Node 的 `--env-file` 和 systemd 的 `EnvironmentFile=` 共用, 两边对复杂语法的解析规则不同. 统一只写最简单的 `KEY=VALUE`, 注释单独成行(不写行内注释和 `export`).
:::

## 用 PM2 守护

```bash
npm i -g pm2
```

启动参数写成生态配置文件, 放在 `shared/` 下(别放进 `releases/`, 否则每次发版都要重新维护一份):

```js
// /opt/myapp/shared/ecosystem.config.cjs
// cwd 指向软链而不是 releases 里的具体版本, 切完软链重载拿到的才是新代码
module.exports = {
  apps: [
    {
      name: 'myapp',                        // 名字自己定, 后面所有命令都用这个名字
      cwd: '/opt/myapp/current',
      script: './app.js',
      // 想零停机就起多实例: instances: 'max' 并切到 cluster 模式(要配合无状态设计)
      instances: 1,
      exec_mode: 'fork',
      // PM2 默认只等 1.6 秒就 SIGKILL, 必须比代码里的 15 秒优雅退出兜底更长
      kill_timeout: 20000,
      // PM2 自己没有 --env-file, 靠 Node 参数传进去(Node 20.6+ 支持)
      node_args: '--env-file=/opt/myapp/shared/.env',
      // 不写这两项, 日志默认落在 ~/.pm2/logs 下, 目录约定里的 shared/logs/ 就没人用了
      out_file: '/opt/myapp/shared/logs/out.log',
      error_file: '/opt/myapp/shared/logs/error.log'
    }
  ]
}
```

```bash
# 首次启动和每次发版都用这一条: 没进程就 start, 有进程就按当前 exec_mode 重新加载
# 但上面是 fork + instances: 1, 这时 reload 会退化为 restart, 部署窗口内有几百毫秒级连接中断
# 要真正平滑(一个 worker 一个 worker 地替换), 得改 exec_mode: 'cluster' + instances 至少 2
pm2 startOrReload /opt/myapp/shared/ecosystem.config.cjs --update-env

# 保存进程列表, 开机自启按这份清单恢复
pm2 save
```

常用命令:

```bash
pm2 list                 # 看状态/重启次数/内存/CPU
pm2 logs myapp           # 实时日志(合并 stdout 和 stderr)
pm2 logs myapp --lines 200 --err
pm2 restart myapp        # 重启(会中断正在处理的请求)
pm2 reload myapp         # 平滑重启(集群模式下逐个替换, 不中断)
pm2 stop myapp
pm2 delete myapp
pm2 monit                # 终端里的监控面板
```

:::tip
`pm2 reload` 只在 `-i` 起了多个实例(集群模式)时才是真正的平滑; 单实例 `fork` 模式下它会退化成 restart, 请求还是会断. 所以要"零停机", 必须 `-i` 起多实例.
:::

### 开机自启

```bash
# 生成并安装 systemd 服务, 需要 root
pm2 startup
# 按提示执行它输出的那行命令

# 保存当前进程列表, 开机按这份清单恢复
pm2 save

# 以后改了进程列表, 记得重新 save
```

### 日志切割

PM2 默认日志**不会自己切割**, 长期跑必然把磁盘写满(排查方法见 [Linux 常用命令](../linux/linux常用命令) 的磁盘一节):

```bash
pm2 install pm2-logrotate

# 单个文件最大 10M, 保留 7 份, 每天凌晨压缩
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
pm2 set pm2-logrotate:compress true
```

上面 `out_file` / `error_file` 已经指到 `/opt/myapp/shared/logs/`, 轮转不用自己写 logrotate, 仍然交给 pm2-logrotate 处理. 目录通常不用手动建: PM2 解析生态配置时发现父目录不存在, 会自己 `mkdirSync(dir, { recursive: true })` 兜住(先打 `Folder does not exist`, 再 `Creating folder`), 日志文件也由 PM2 打开. 有两种情况会写失败: `pm2 resurrect` 时 dump 里存的绝对路径目录已经被删掉, 或者同一份配置换了用户、换了容器跑, 那个目录根本不在. 所以首次部署显式建一次更稳:

```bash
mkdir -p /opt/myapp/shared/logs
```

## 用 systemd 直接托管

不想装 PM2 的话, systemd 也能守护, 而且日志自动进 journald 并自动轮转: 容量上限由 `SystemMaxUse` 控制, 保留时长由 `MaxRetentionSec` 控制(粒度比 logrotate 粗, 但多数服务够用).

```ini
# /etc/systemd/system/myapp.service
[Unit]
Description=My Node App
After=network.target

[Service]
Type=simple
User=nodeapp
WorkingDirectory=/opt/myapp/current
EnvironmentFile=/opt/myapp/shared/.env
ExecStart=/usr/bin/node app.js
# 崩溃后自动重启, 5 秒间隔
Restart=always
RestartSec=5
# 信号只发给主进程(node), 由它自己收尾; 主进程退出后立即、或 TimeoutStopSec 到期后 SIGKILL 整个 cgroup
KillMode=mixed
# 显式声明优雅退出窗口. 默认值是 90s, 写 30s 是比代码里的 15 秒兜底更长、留出余量;
# 若写成小于 15 秒, systemd 会在代码收尾前就 SIGKILL
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now myapp
systemctl status myapp
journalctl -u myapp -f

# 注意: 后面改了 unit(ExecStart 等)或改了 .env 内容, 都要再 restart 才生效,
# enable --now 对已在运行的服务不会重启; 改 .env 甚至不需要 daemon-reload(systemd 启动进程前才读文件), 但 restart 不能省
```

:::warning
`ExecStart` 里的 `/usr/bin/node` 是系统包管理器装的路径. 用 nvm / fnm 装的 Node 在用户 home 下(例如 `/home/你的用户名/.nvm/versions/node/v24.x.x/bin/node`), 直接在 `ExecStart` 里写这个**绝对路径**, 别依赖 PATH(systemd 不读你的 shell 环境, 否则报 `status=203/EXEC`). 如果 `User=nodeapp` 不是装 Node 的那个用户, 还要确认 home 及其父目录对它有 `x` 权限(很多发行版 home 默认是 `700`).
:::

`KillMode=mixed` 和 `TimeoutStopSec` 这两行是为下面的"优雅退出"服务的: 默认的 `control-group` 会把 SIGTERM 发给 cgroup 里的**所有**进程(连子进程一起), `mixed` 只发给主进程, 更适合"主进程统一收尾"的写法; `TimeoutStopSec` 默认是 90 秒, 这里显式写成 30 秒既是别让 systemd 干等一个已经卡死的进程, 也要比代码里的 15 秒兜底更长、留出余量——写成小于 15 秒, systemd 会在代码收尾前就 SIGKILL.

## 优雅退出(最容易被忽略的一步)

默认情况下, 收到 `SIGTERM` 时 Node 会直接退出, 正在处理的请求全部断开. 表现就是"每次发版, 都有几个用户报 502 或请求失败".

```js
// 如果要在创建时传 options(见下面"长连接和超时对齐"), 换成
// const server = http.createServer({ ... }, app).listen(3000)
const server = app.listen(3000, () => {
  console.log('listening on 3000')
})

// 标记是否已经不接受新请求
let shuttingDown = false

function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[${signal}] 开始优雅退出`)

  // 1. 停止接收新连接, 等已有请求处理完
  server.close(async () => {
    console.log('HTTP 服务已关闭, 开始清理资源')
    try {
      await db.end()        // 关数据库连接池
      await redis.quit()    // 关 Redis
    } catch (err) {
      // 清理失败要留下痕迹, 不能一律按成功退出
      console.error('资源清理失败', err)
      process.exit(1)
    }
    process.exit(0)
  })

  // 2. 兜底: 15 秒还没退干净就强退, 避免容器/PM2 一直等
  setTimeout(() => {
    console.error('优雅退出超时, 强制退出')
    process.exit(1)
  }, 15000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))  // docker stop / systemctl stop
process.on('SIGINT', () => shutdown('SIGINT'))    // Ctrl+C

// 未捕获异常打日志再退出, 至少要知道为什么死的
process.on('uncaughtException', (err) => {
  console.error('uncaughtException', err)
  process.exit(1)
})
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection', reason)
  process.exit(1)
})
```

:::warning
`docker stop` 默认只等 **10 秒**就 `SIGKILL`, 你代码里写 15 秒根本用不上. 要么把超时时间调到 10 秒以内, 要么在 Compose 里加 `stop_grace_period: 30s`. 两者任选一个, 别只改代码.
:::

还有个坑: 如果入口是 `npm start`, 或者 Dockerfile 里写成 `CMD node app.js` 这种 shell 形式(等价于 `sh -c "node app.js"`), 信号就要多经过一层 npm/sh 才到 node, **中间这一层不保证转发**, 结果是 `SIGTERM` 被吞掉, 10 秒后仍然被强杀. 注意问题不在"PID 1 一定是 sh": 用了 `tini` 时 PID 1 是 tini, sh 只是夹在 tini 和 node 之间; 而且单条简单命令时某些 `/bin/sh`(如 dash)会把自己 exec 成 node, 所以这个行为不能依赖. 稳妥写法是 exec 形式 `CMD ["node", "app.js"]`, 需要转发/回收进程时再叠 `ENTRYPOINT ["/sbin/tini", "--"]`.

## 放在 Nginx 后面要注意什么

### 让服务知道真实客户端 IP

经过 Nginx 反代后, Node 看到的 `req.ip` 取决于 Nginx 跑在哪: 同一台机器上走回环代理, 是 `127.0.0.1`; Nginx 是 Compose 里的另一个容器, 是那个容器的内网地址(通常是 `172.x`); Nginx 在另一台机器上, 就是那台机器的 IP. 三种情况都拿不到真实客户端 IP, 限流、风控、日志全部失真. 所以**别把 `req.ip === '127.0.0.1'` 当成"前面有代理"的通用判据**——容器化部署下它永远不成立; 正确做法是配好 `trust proxy`, 然后**直接用 `req.ip` 取值**: Express 会按信任层数自己从 `X-Forwarded-For` 里挑出客户端地址, 不需要也不应该自己去解析这个头(手动取最左段等于把伪造入口还给客户端).

```nginx
# Nginx 侧: 把真实 IP 传下去
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Host $host;
```

```js
// Express 侧: 信任一层代理后, req.ip / req.ips 就是真实地址, 不用自己解析头
app.set('trust proxy', 1)   // 只在确实有代理时开
```

:::warning
`trust proxy` 开成 `true` 是危险的: 客户端可以自己伪造 `X-Forwarded-For`, 伪造 IP 就绕过限流. 正确做法是信任**明确的一层**(`1`)或者具体的代理网段.
:::

### 长连接和超时对齐

超时要按**阶段**配对, 不能笼统地比两个数字: `client_header_timeout` / `client_body_timeout` 管的是客户端到 Nginx 这一段, Node 的 `headersTimeout` / `requestTimeout` 管的是 Nginx(或客户端)把请求送进 Node 这一段, 两边各自只需 ≥ 该阶段真实耗时; Node 通常只看到 Nginx 缓冲后的完整请求(Nginx 默认 `proxy_request_buffering on`, body 收完才转发), 这两个值的作用是防慢速攻击, 不必和 Nginx 的 `client_*` 比大小; 而 handler 跑多久(慢 SQL、慢下游)这两个超时都管不着, 真正会先断的是 Nginx 的 `proxy_read_timeout`, 所以**应用内的处理超时必须设在它之内**, 否则 Nginx 先断、Node 还在算, 日志里就是一堆"写响应失败".

```nginx
proxy_read_timeout 60s;
proxy_send_timeout 60s;
proxy_connect_timeout 5s;
```

`req.on('timeout')` 在现代 Node 里**默认永远不触发**(`server.timeout` 默认 0), 所以要显式设 `requestTimeout` / `headersTimeout`. 但先认清它们管的是**接收阶段**: 只约束"客户端(或 Nginx)把请求头和 body 发完"这一段, 请求收齐、进入 handler 之后就不再计时. 也就是说它们防的是慢速上传、慢速发请求头这类占着连接不放的行为, **不是接口总耗时上限**, 慢查询不会因为它们被中断:

```js
// 把上一段的 const server = app.listen(...) 整行换成下面这段
// 传 options, 而不是 listen 之后再逐个赋值, 这样才能把巡检间隔一起改掉
const server = http.createServer(
  {
    requestTimeout: 30000,             // 收齐整个请求(含 body)的时限, 默认 300s
    headersTimeout: 20000,             // 只等请求头的时限, 默认 60s, 防慢速攻击
    connectionsCheckingInterval: 5000  // 多久巡检一次超时, 默认 30s
  },
  app
).listen(3000, () => {
  console.log('listening on 3000')
})
```

这两个值靠定时器巡检生效, `connectionsCheckingInterval` 默认 30 秒, 所以实际断开时间会比设定值晚, 最多晚一个巡检周期, 上面的示例把它收紧到 5 秒就是这个原因. 慢查询、慢 handler 要在别的层兜:

```js
// 1) 数据库层: 让 MySQL 服务端自己中止超时的语句(仅对 SELECT 生效, 单位毫秒)
pool.on('connection', (conn) => {
  conn.query('SET SESSION max_execution_time = 2000')
})
// 2) 应用层: 给单次请求一个总时限, 超时直接返回 504, 不要等 Nginx 先断
//    (只保证客户端拿到响应, handler 里的计算不会因此停, 所以要配合 1) 一起用)
//    handler 里必须检查 req.timedOut 提前返回, 否则超时后继续写响应会抛 ERR_HTTP_HEADERS_SENT
app.use((req, res, next) => {
  req.timedOut = false
  const timer = setTimeout(() => {
    req.timedOut = true
    // 三个状态要分开处理, 只判 writableEnded 会漏掉"头已发出、body 没写完"的流式场景:
    // 那时 writableEnded 还是 false, 直接 res.json 会抛 ERR_HTTP_HEADERS_SENT,
    // 而且异常发生在 setTimeout 回调里, 会被下面的 uncaughtException 接住直接把进程打掉
    if (res.writableEnded) return              // 已正常结束, 什么都不用做
    if (!res.headersSent) {
      res.status(504).json({ error: 'handler timeout' })
      return                                   // 504 分支不要 destroy, 免得丢掉还没刷出的尾段
    }
    res.destroy()                              // 头已发出, 只能断开让客户端立刻失败
  }, 5000).unref()          // 要小于 proxy_read_timeout 的 60s
  // finish 只覆盖正常写完; 客户端断开走的是 close, 两个都要清
  res.on('finish', () => clearTimeout(timer))
  res.on('close', () => clearTimeout(timer))
  next()
})
```

### 静态资源别让 Node 扛

JS/CSS/图片交给 Nginx 直接读磁盘, Node 只处理接口. 既省 CPU, 也能用上 Nginx 的缓存头配置(见 [Nginx 配置实战](../nginx/nginx配置)).

## 容器化: 写一个能上生产的 Dockerfile

```Dockerfile
FROM node:24-alpine AS base
WORKDIR /app
# 用 non-root 用户跑, 少一层风险
RUN addgroup -S nodeapp && adduser -S nodeapp -G nodeapp

FROM base AS deps
COPY package*.json ./
# ci 比 install 严格: 严格按 lock 文件装, 版本不会漂移
RUN npm ci --omit=dev

FROM base AS production
# tini 做 PID 1; tzdata 必须装, alpine 默认没有时区数据库, 只设 TZ 不生效
RUN apk add --no-cache tini tzdata
ENV NODE_ENV=production \
    TZ=Asia/Shanghai
COPY --from=deps /app/node_modules ./node_modules
COPY --chown=nodeapp:nodeapp . .
USER nodeapp
EXPOSE 3000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "app.js"]
```

几个关键点:

- **`npm ci --omit=dev`**: 用 lock 文件装且不装开发依赖, 镜像更小, 也不会把 `nodemon` 带上生产
- **`COPY package*.json` 单独一层**: 只要 lock 没变, 改业务代码不会让 `npm ci` 重新跑, 构建快很多
- **`tini` 做 PID 1**: 解决前面说的"信号传不到 node"问题, 是最省事的方案
- **`TZ=Asia/Shanghai`**: 否则容器内是 UTC, 日志时间和数据库时间都差 8 小时(alpine 还得装 `tzdata`, 只设环境变量不生效)
- **`USER nodeapp`**: 非 root 起进程, 被攻破时影响面小

```text
# .dockerignore 必须有, 否则 node_modules 和 .env 会被打进镜像
node_modules
.git
.env
*.log
coverage
# 下面这行按情况取舍: 镜像里跑源码(app.js)就忽略 dist;
# 如果镜像里跑的是编译产物(node dist/main.js), 就**不能**忽略
dist
```

:::tip
镜像里**不要写日志文件**, 一律输出到 stdout/stderr. 容器日志由 Docker 的 `json-file` + `max-size` 管(写法见 [Docker Compose 使用教程](../docker/docker-compose) 的 `logging` 一节), 你在代码里再写一份 `app.log`, 等于把同一个问题解两遍, 还容易把容器磁盘写满.
:::

## 用 Compose 编排

```yaml
services:
  app:
    build: .
    # 只在内网暴露: 同一个 compose 网络里的服务(如 nginx 容器)能直连 app:3000
    # 但 Nginx 跑在宿主机上时它连不到, 那种情况改成 ports: - "127.0.0.1:3000:3000"
    expose:
      - "3000"
    environment:
      NODE_ENV: production
      TZ: Asia/Shanghai
    env_file:
      - .env
    depends_on:
      mysql:
        condition: service_healthy
      redis:
        condition: service_started
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 10s
      timeout: 3s
      retries: 5
      start_period: 20s
    # 给优雅退出留时间, 默认 10s 往往不够
    stop_grace_period: 30s
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "3"
```

健康检查用 `node -e` 而不是 `curl`, 因为 alpine 镜像里默认没有 curl, 装了也是白占体积.

:::warning
这段只写了 `app`, `mysql` / `redis` 的完整定义见 [Docker Compose 使用教程](../docker/docker-compose). 如果单独把这段拷走, `docker compose config` 会报 `depends_on` 引用了未定义的服务.
:::

:::warning
`depends_on` 只保证**启动顺序**, 不保证对方"能用". 所以 MySQL 要配 `healthcheck` + `condition: service_healthy`; 应用侧仍然要有重连逻辑, 不能假设第一次连接就成功.
:::

## 内存与性能

### 堆上限要显式设置

Node 12 起会读 cgroup 的内存限制来决定默认堆大小, 大约是限制的一半(512M 的容器, 默认堆约 256M). 所以"不设置就一定会涨到 OOM"是不成立的, 真正容易出事的是**手动设过头**: 把堆上限顶到容器内存的 90%, 剩下那点空间连 Buffer、栈和 V8 自身都不够, 同样会被内核 OOM Kill——而且日志里连报错都没有, 只有 `exit code 137`.

下面只列和内存相关的字段, 完整服务定义见上一节, 单独拷走跑不起来:

```yaml
services:
  app:
    command: ["node", "--max-old-space-size=320", "app.js"]
    deploy:
      resources:
        limits:
          memory: 512M
```

经验值: 堆上限放在容器内存的 **50%–70%**, 512M 的容器给 256–320M; 只在确实需要大堆(比如读大文件、批量计算)时才往上调, 且要同步扩大容器配额.

```bash
# 确认是不是被 OOM 杀了
docker inspect 容器名 --format '{{.State.OOMKilled}} {{.State.ExitCode}}'
# 宿主机上也可以看内核 OOM 日志
dmesg -T | grep -i "out of memory"
```

### 定位内存泄漏

```bash
# 1. 先看趋势, 不涨就不用怀疑泄漏
docker stats --no-stream

# 2. 启动参数加下面两个参数后重启服务:
#    --heapsnapshot-signal=SIGUSR2 允许用信号触发快照
#    --diagnostic-dir 指定快照落盘目录: 默认写 cwd(容器里是 root 建的 /app), 非 root 用户写不进去会 EACCES
#    node --heapsnapshot-signal=SIGUSR2 --diagnostic-dir=/tmp app.js
kill -USR2 <pid>        # 往 /tmp 落一份 .heapsnapshot
# 3. 用 Chrome DevTools 的 Memory 面板 Load 这个文件
```

`--heapsnapshot-signal` 是 Node 内置能力, 不用装任何包(别装早已停更的 `heapdump`). 也别用 `node --inspect app.js` 去抓线上进程, 那是新起一个实例, 会撞端口, 还可能先连库/跑迁移产生副作用.

:::warning
PM2 部署就把这几个参数写进生态配置的 `node_args` 并一起带上 `--env-file`. 没加启动参数时进程没注册信号处理, `kill -USR2` 会直接终止进程, 被 PM2 拉起来看着像"一打快照就重启".
:::

常见泄漏源: 全局数组/Map 只增不减、事件监听器重复注册(`on` 写成循环里)、定时器没 `clearInterval`、闭包持有大对象、Redis/DB 连接池没复用而是每次 new.

:::warning
**不要把 Inspector 暴露到公网**: `--inspect=0.0.0.0:9229` 没有任何认证, 等于开放远程代码执行. 非容器部署绑 `127.0.0.1` 并用 `ssh -L 9229:127.0.0.1:9229 用户@服务器` 隧道连接. 容器里临时调试要绑 `0.0.0.0`, 同时只在 compose 映射到宿主机回环 `ports: ["127.0.0.1:9229:9229"]` 再走 ssh 隧道(因为容器内的 `127.0.0.1` 宿主机摸不到). 调完立刻删掉映射和 `--inspect` 参数.
:::

### CPU 100% 与事件循环阻塞

Node 单线程, 一个同步大计算就能把整个服务卡住, 表现是"所有接口都变慢", 但 CPU 看起来不高或者刚好 100%.

```js
// 加一个事件循环延迟监控, 超过阈值就打日志
const { monitorEventLoopDelay } = require('node:perf_hooks')
const h = monitorEventLoopDelay({ resolution: 20 })
h.enable()
setInterval(() => {
  const p99 = h.percentile(99) / 1e6   // 毫秒
  if (p99 > 200) console.warn('事件循环阻塞 p99=%dms', p99.toFixed(0))
}, 10000)
```

排查手段:

```bash
# 看是哪一行在阻塞: 抓 CPU 火焰图
# 它会新起一个进程跑分析, 只适合本地/预发复现, 线上直接跑会撞端口
npx clinic flame -- node app.js
```

## 时区与时间

这是上线后最常见的"低级但难查"的问题, 四个地方要一起对齐:

```bash
# 1. 宿主机
timedatectl set-timezone Asia/Shanghai

# 2. 容器(见上面 Dockerfile 的 TZ), MySQL 容器的 TZ 也要一起对齐
# 3. MySQL 会话时区(SET SESSION time_zone)
# 4. 驱动侧序列化时区(mysql2 的 timezone), 3 和 4 见下面代码
```

```js
// mysql2 的 timezone 只管**驱动侧**的 Date 序列化/反序列化,
// 它不会对服务端执行 SET time_zone: SQL 里的 NOW()、DEFAULT CURRENT_TIMESTAMP、
// TIMESTAMP 列的存储换算仍然用服务端时区(容器里常是 UTC), 照样差 8 小时
mysql.createPool({
  timezone: '+08:00',
  // 连接建立后把服务端会话时区也设掉, 和上面 max_execution_time 放同一处
}).on('connection', (conn) => {
  conn.query("SET SESSION time_zone = '+08:00'")
})
```

:::tip
`new Date()` 本身没有时区概念, 出问题的永远是**格式化**和**数据库存储**这两步. 统一策略: 数据库存 UTC 或存 `datetime` + 明确约定, 接口返回 ISO 8601 字符串, 前端自己转本地时间.
:::

## 常见故障排查

| 现象 | 常见原因 | 怎么确认 |
| --- | --- | --- |
| 容器启动即退出 | 入口命令错、缺少环境变量、端口被占 | `docker logs 容器名` 看第一条报错 |
| `exit code 137` | 被 OOM 杀 | `docker inspect ... OOMKilled` |
| 502 Bad Gateway | Node 没起来 / 只监听 `127.0.0.1` / 端口写错 | `ss -tunlp \| grep ':3000\b'`, 进容器 `wget -qO- 127.0.0.1:3000` |
| 504 Gateway Timeout | 后端处理超过 Nginx 超时 | 对比 `request_time` 与 `upstream_response_time` |
| 内存只涨不降 | 泄漏(见上一节) | 长时间 `docker stats` 观察 |
| 所有接口一起变慢 | 事件循环被同步代码阻塞 | 事件循环延迟监控 + `clinic flame` |
| 连接 MySQL 超时 | 用了 `localhost` 而不是服务名 / 没等 healthy | 容器内用 `node -e` 探端口(见速查表, alpine 的 nc 没有 `-z`) |
| 文件上传 413 | Nginx `client_max_body_size` 太小 | 看 Nginx error.log |
| 日志时间差 8 小时 | 容器 `TZ` 没设, 或 alpine 没装 `tzdata` | 容器内 `date`(两者表现一样, 先看 `ls /usr/share/zoneinfo` 有没有这个目录) |
| 发版时零星 502 | 没有优雅退出 / 超时太短 | 对照"优雅退出"一节 |

:::tip
排查顺序固定: **容器是否在跑 → 进程是否在听端口 → 容器内能否自访问 → 同网络内能否访问 → Nginx 能否访问**. 一层层往外走, 比乱翻日志快得多.
:::

## 上线检查清单

- [ ] `NODE_ENV=production`, 且没有把密钥写进代码或镜像
- [ ] `npm ci --omit=dev`, lock 文件已提交
- [ ] `.dockerignore` 排除了 `node_modules`、`.env`、`.git`
- [ ] 非 root 用户运行, `tini` 或 `--init` 做 PID 1
- [ ] 处理了 `SIGTERM`/`SIGINT`, 且代码兜底(如 15s) < `kill_timeout` / `TimeoutStopSec` / `stop_grace_period`
- [ ] `--max-old-space-size` 已按容器内存设置
- [ ] 日志输出到 stdout, 配了 `max-size` / `max-file`
- [ ] `TZ` 在宿主机、容器(含 MySQL 容器)、MySQL 会话(`SET SESSION time_zone`)、驱动(`timezone`)四处一致
- [ ] 有 `/health` 健康检查, 且 `healthcheck` 不依赖镜像里没有的工具
- [ ] 端口只 `expose` 不 `ports`(前提: Nginx 也在同一个 compose 网络里; Nginx 在宿主机上则要 `127.0.0.1:3000:3000`)
- [ ] `trust proxy` 设为明确层数, 不是 `true`

## 从 PM2 迁到 Docker 的路径

不用一次全搬, 按这个顺序风险最低:

1. 先把**代码**改成"12-Factor"的样子: 配置全走环境变量、日志走 stdout、无本地状态(不往容器磁盘写业务数据)
2. 写 Dockerfile, 本地 `docker run` 能跑通, 用同一份 `.env` 对比行为
3. 用 Compose 把 app + 依赖一起编排, 先并行跑在另一个端口, 用 Nginx upstream 切一部分流量验证
4. 观察一两天(内存曲线、错误日志、优雅退出是否生效), 再切全量
5. 最后收掉旧的守护, 避免两套互相打架: `pm2 delete all && pm2 save`(或直接 `pm2 kill`), 再 `systemctl disable --now 旧服务名`

:::warning
迁移期间**不要**让 PM2 和容器同时监听同一个端口, 也不要两套都在往同一个数据库写定时任务, 否则会出现重复执行.
:::

## 一页速查表

```bash
# ---- 进程 ----
pm2 list                               # 看状态/重启次数/内存/CPU
pm2 logs myapp --lines 200             # 跟日志
pm2 save                               # 保存进程清单(开机自启按它恢复)
pm2 startOrReload /opt/myapp/shared/ecosystem.config.cjs --update-env   # 发版用这个
pm2 reload myapp                       # 仅 cluster 多实例才真平滑, 单实例等于 restart
pm2 startup                            # 开机自启
pm2 install pm2-logrotate              # 日志切割
systemctl status myapp; journalctl -u myapp -f

# ---- 容器 ----
docker compose up -d --wait           # 起来并等健康检查通过
docker compose logs -f app            # 跟日志
docker compose restart app
docker inspect 容器名 --format '{{.State.OOMKilled}} {{.State.ExitCode}}'
docker stats --no-stream

# ---- 排错 ----
ss -tunlp | grep ':3000\b'            # 端口有没有在听
docker exec -it 容器名 sh -c 'wget -qO- 127.0.0.1:3000/health'
docker exec -it 容器名 node -e "require('net').connect(3306,'mysql',()=>{console.log('ok');process.exit(0)}).on('error',e=>{console.error(e.code);process.exit(1)})"
kill -USR2 <pid>                       # 落 .heapsnapshot(启动参数需带 --heapsnapshot-signal=SIGUSR2 --diagnostic-dir=/tmp)
node --inspect=127.0.0.1:9229 app.js  # 仅本地或新起实例调试用, 不要绑 0.0.0.0
```

```text
部署三件事: 信号要接住(tini + SIGTERM), 内存要有上限(--max-old-space-size), 时间要统一(TZ 四处一致)
```
