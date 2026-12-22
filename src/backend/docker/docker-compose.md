---
title: Docker Compose 使用教程
date: 2026-12-18
aside: true
tags:
  - docker
  - docker-compose
---

# Docker Compose 使用教程

前面 [Docker 命令](./docker命令.md) 里那条"生产级"的 `docker run` 已经很长了, 如果再加上一个数据库、一个 Redis、一个 Nginx, 每次部署都要复制粘贴一堆命令, 改一个参数还得挨个容器重来.

`Docker Compose` 就是解决这个问题的: 用一个 YAML 文件把整套服务描述清楚, 一条命令启动全部, 一条命令停止全部.

## 为什么需要 Compose

不用 Compose 时, 一套"应用 + 数据库 + 缓存 + Nginx"大概是这样的:

```bash
docker network create blog_network

docker run -d --name mysql --network blog_network --restart unless-stopped \
  -v mysql_data:/var/lib/mysql \
  -e MYSQL_ROOT_PASSWORD=123456 \
  -m 1g mysql:5.7

docker run -d --name redis --network blog_network --restart unless-stopped \
  -v redis_data:/data redis:7-alpine

docker run -d --name app --network blog_network --restart unless-stopped \
  -p 3000:3000 -e REDIS_HOST=redis blog-app:1.0

docker run -d --name nginx --network blog_network --restart unless-stopped \
  -p 80:80 -v /mnt/nginx/conf.d:/etc/nginx/conf.d:ro nginx:1.25-alpine
```

用 Compose 之后, 上面这一整段就是一个 `compose.yaml`, 然后:

```bash
docker compose up -d
```

对比一下差别:

| 维度 | `docker run` 一把梭 | `Docker Compose` |
| --- | --- | --- |
| 配置存放 | 散落在命令历史 / 脚本里 | 一个 YAML 文件, 可以进 Git |
| 启动顺序 | 手动按依赖顺序敲 | `depends_on` 声明依赖 |
| 服务发现 | 手动建网络、记容器名 | 服务名即域名, 自动建网络 |
| 批量操作 | 循环 / 脚本 | `up`、`down`、`logs`、`restart` 一把梭 |
| 环境区分 | 改命令 | 多文件覆盖 + `.env` 变量 |

:::tip
`Compose` 负责的是**单机多容器编排**. 跨多台机器、要做集群调度时, 那是 Kubernetes / Swarm 的活. 日常开发和小型部署, Compose 足够.
:::

## 版本说明与安装

`Compose` 有两代, 命令别搞混:

| 版本 | 命令 | 说明 |
| --- | --- | --- |
| V1 | `docker-compose` | Python 写的独立二进制, **已停止维护**, 不建议再用 |
| V2 | `docker compose` | 作为 Docker CLI 插件, Go 重写, 现在的主流 |

```bash
# 检查是否已安装(V2)
docker compose version

# 查看帮助
docker compose --help
```

大多数情况下, 用官方脚本装的 Docker 已经自带 V2 插件. Linux 上如果是 apt / yum 装的 Docker, 可能需要单独装插件:

```bash
# Debian / Ubuntu
apt install docker-compose-plugin

# 或者手动下载到插件目录
mkdir -p /usr/local/lib/docker/cli-plugins
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
```

:::warning
网上很多老教程还在用 `docker-compose`(带横线)和 `version: "3"` 这种写法, 那是 V1 时代的. V2 里 `version` 字段已经完全过时, 写了只会在启动时收到一条 `the attribute version is obsolete` 的警告.
:::

## 核心概念

| 概念 | 说明 |
| --- | --- |
| 项目 `project` | 一个 compose 文件的运行单元, 默认名字取所在**目录名**, 所有容器/网络/卷都带这个前缀 |
| 服务 `service` | compose 文件里的一个 `services.xxx`, 描述"要跑一个什么样的容器" |
| 容器 `container` | 服务启动后的实际容器, 一个服务默认对应一个容器(可以扩多个) |
| 网络 `network` | Compose 自动创建一个默认网络, 同项目内所有服务自动加入 |
| 卷 `volume` | 声明式数据卷, 首次 `up` 时自动创建 |

项目名很重要, 因为它决定了资源命名. 项目名是 `blog`, 那容器名就是 `blog-app-1`, 网络是 `blog_default`, 卷是 `blog_mysql_data`. 两个不同的项目各自独立, 互不干扰.

```bash
# 查看项目名, 一般就是当前目录名
docker compose ls
```

## 第一个例子

目录结构:

```
demo/
├── compose.yaml
└── html/
    └── index.html
```

`compose.yaml`:

```yaml
services:
  web:
    image: nginx:1.25-alpine
    ports:
      - "8080:80"
    volumes:
      - ./html:/usr/share/nginx/html:ro
    restart: unless-stopped
```

```bash
# 进入目录后启动, -d 表示后台
cd demo
docker compose up -d

# 浏览器访问 http://localhost:8080 即可
# 查看状态
docker compose ps

# 看日志
docker compose logs -f

# 停止并删除容器和网络(不会删数据卷)
docker compose down
```

就这三步: 写文件、`up`、`down`.

## 文件命名与结构

Compose 默认会按这个顺序去找配置文件:

```
compose.yaml
compose.yml
docker-compose.yaml
docker-compose.yml
```

推荐用 `compose.yaml`(官方现在的首选), 老项目里 `docker-compose.yml` 也完全没问题.

顶层结构大概长这样:

```yaml
# 项目名, 不写就取目录名
name: blog

services:
  app:
    # 每个服务下的具体配置
    image: nginx:1.25-alpine

networks:
  # 自定义网络
  blog_net:
    driver: bridge

volumes:
  # 命名卷
  mysql_data:

configs:
  # 配置文件(较少用, 一般直接 bind mount 更方便)
  nginx_conf:
    file: ./nginx/default.conf

secrets:
  # 敏感信息
  db_password:
    file: ./secrets/db_password.txt
```

| 顶层字段 | 作用 |
| --- | --- |
| `name` | 项目名, 影响容器 / 网络 / 卷的前缀 |
| `services` | **必填**, 所有服务定义 |
| `networks` | 自定义网络, 不写则用自动创建的默认网络 |
| `volumes` | 命名卷声明, 不写则用匿名卷 |
| `configs` / `secrets` | 配置文件和敏感信息, 以文件形式挂进容器 |
| `include` | 引入其它 compose 文件(Compose 2.20+) |

## services 常用字段速查

这是最常用的部分, 记不住字段名的时候看这张表:

| 字段 | 作用 | 常用写法 |
| --- | --- | --- |
| `image` | 使用的镜像 | `mysql:5.7` |
| `build` | 现场构建镜像 | `build: ./app` 或长语法 |
| `container_name` | 指定容器名 | 不建议设, 会阻碍扩缩容 |
| `ports` | 端口映射 | `"8080:80"` |
| `expose` | 只对内暴露端口 | `"3000"` |
| `volumes` | 挂载 | `"./data:/data"` |
| `environment` | 环境变量 | `KEY: value` |
| `env_file` | 从文件读环境变量 | `./.env` |
| `command` | 覆盖启动命令 | `node src/index.js` |
| `entrypoint` | 覆盖入口程序 | `["/bin/sh", "-c"]` |
| `depends_on` | 启动依赖 | 短语法或带 `condition` |
| `healthcheck` | 健康检查 | `test` / `interval` / `retries` |
| `restart` | 重启策略 | `unless-stopped` |
| `networks` | 加入网络 | `blog_net` |
| `profiles` | 按需启用的分组 | `["debug"]` |
| `deploy` | 资源限制 / 副本数 | `resources.limits` |
| `logging` | 日志驱动与滚动 | `max-size: "50m"` |
| `user` | 运行用户 | `"1000:1000"` |
| `working_dir` | 工作目录 | `/app` |
| `extra_hosts` | 追加 hosts | `"host.docker.internal:host-gateway"` |
| `dns` | 指定 DNS | `8.8.8.8` |
| `ulimits` | 资源上限 | `nofile: 65535` |
| `cap_add` | 追加权限 | `SYS_PTRACE` |
| `platform` | 指定架构 | `linux/amd64` |
| `init` | 用 tini 接管 1 号进程 | `true` |
| `stop_grace_period` | 停止前等待时间 | `30s` |
| `tmpfs` | 内存文件系统挂载 | `/tmp` |

## 关键字段详解

### image 与 build

```yaml
services:
  # 直接用现成镜像
  redis:
    image: redis:7-alpine

  # 从 Dockerfile 构建
  app:
    build: ./app            # 简写: 等价于 context: ./app

    # 完整写法
    # build:
    #   context: ./app           # 构建上下文目录
    #   dockerfile: Dockerfile   # 相对 context 的 Dockerfile 路径
    #   args:                    # 构建参数, 对应 ARG
    #     NODE_ENV: production
    #   target: builder          # 多阶段构建时指定构建到哪一阶段
    #   cache_from:
    #     - blog-app:latest
    image: blog-app:1.0      # 构建出来的镜像名和 tag
```

:::tip
`build` 和 `image` 同时写时, `image` 是构建产物的名字. 不写 `image` 的话, 镜像名会自动生成成 `项目名-服务名`, 又长又难认, 建议显式写上.
:::

### ports 与 expose

```yaml
services:
  app:
    # 短语法: "宿主机端口:容器端口"
    ports:
      - "3000:3000"
      # 只绑定到宿主机某个 IP, 不对外暴露
      - "127.0.0.1:3306:3306"
      # 只写容器端口, 宿主机端口随机分配
      - "80"
      # 指定协议
      - "53:53/udp"
      # 端口区间
      - "9000-9005:9000-9005"

    # 长语法, 可读性更好
    # ports:
    #   - target: 3000
    #     published: 3000
    #     protocol: tcp
    #     mode: host

    # expose 只对同网络内的其它容器可见, 不会映射到宿主机
    expose:
      - "3000"
```

:::warning
端口被占用时容器起不来, 报 `port is already allocated`. 排查用 `docker ps --filter "publish=3306"`, 或者 `lsof -i:3306`.
:::

### volumes

```yaml
services:
  mysql:
    volumes:
      # 具名卷, 需要在顶层 volumes 里声明
      - mysql_data:/var/lib/mysql
      # 绑定挂载宿主机目录
      - ./mysql/conf:/etc/mysql/conf.d
      # 绑定挂载单个文件
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf
      # 只读
      - ./html:/usr/share/nginx/html:ro

    # 长语法
    # volumes:
    #   - type: volume
    #     source: mysql_data
    #     target: /var/lib/mysql
    #   - type: bind
    #     source: ./html
    #     target: /usr/share/nginx/html
    #     read_only: true

volumes:
  # 不写配置就是默认本地驱动
  mysql_data:
  # 也可以显式配置
  redis_data:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /mnt/redis
```

区分一下三种写法:

| 写法 | 类型 | 说明 |
| --- | --- | --- |
| `data:/data` | 具名卷 | 需要顶层 `volumes` 声明, Docker 管理, 删容器不删数据 |
| `./data:/data` | 绑定挂载 | 宿主机路径, 目录不存在会自动创建(属主是 root) |
| `/data` | 匿名卷 | 每次 `up` 可能生成新的卷, 基本不用 |

:::warning
`docker compose down` 默认**不会**删除具名卷, 数据是安全的. 但 `docker compose down -v` 会把卷一起删掉, 数据库机器上执行前务必确认.
:::

### environment 与 env_file

```yaml
services:
  app:
    # 直接写死(适合不敏感的配置)
    environment:
      TZ: Asia/Shanghai
      NODE_ENV: production
      # 引用 .env 里的变量
      DB_HOST: ${DB_HOST}

    # 也支持列表写法
    # environment:
    #   - TZ=Asia/Shanghai
    #   - NODE_ENV=production

    # 从文件读取, 文件里一行一个 KEY=VALUE
    env_file:
      - ./.env
      - ./.env.local
```

`environment` 和 `env_file` 同时存在时, `environment` 的优先级更高.

### depends_on

```yaml
services:
  app:
    depends_on:
      # 短语法: 只保证"先启动 mysql 容器", 不保证 mysql 已经能连
      - mysql
      - redis

  # 长语法: 带条件, 更可靠
  web:
    depends_on:
      mysql:
        # 等 mysql 健康检查通过再启动
        condition: service_healthy
        # 依赖的服务重启时, 自己也跟着重启(Compose 2.17+)
        restart: true
      migrate:
        # 等一次性任务跑完再启动
        condition: service_completed_successfully
```

`condition` 三个可选值:

| 值 | 含义 |
| --- | --- |
| `service_started` | 容器启动了就行(默认行为) |
| `service_healthy` | 健康检查通过才算就绪 |
| `service_completed_successfully` | 一次性任务正常退出(退出码 0) |

:::warning
`depends_on` 只控制**启动顺序**. 短语法下 MySQL 容器起来了但还没初始化完, 应用照样会连不上. 想真正"等就绪", 必须给被依赖的服务写 `healthcheck`, 再配合 `condition: service_healthy`.
:::

### healthcheck

```yaml
services:
  mysql:
    image: mysql:5.7
    environment:
      MYSQL_ROOT_PASSWORD: 123456
    healthcheck:
      # CMD 直接执行数组里的命令, 不经过 shell
      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-uroot", "-p123456"]
      interval: 10s        # 检查间隔
      timeout: 5s          # 单次超时
      retries: 10          # 连续失败多少次判定 unhealthy
      start_period: 30s    # 启动宽限期, 这段时间内失败不计入 retries

  redis:
    image: redis:7-alpine
    environment:
      REDIS_PASSWORD: redis123
    healthcheck:
      # CMD-SHELL 会经过 shell, 可以用管道和变量
      test: ["CMD-SHELL", "redis-cli -a $$REDIS_PASSWORD ping | grep PONG"]
      interval: 10s
      timeout: 3s
      retries: 5

  # 禁用镜像自带的健康检查
  app:
    healthcheck:
      disable: true
```

:::tip
注意 Redis 那句里的 `$$REDIS_PASSWORD`. Compose 会对 `${...}` 做变量替换, 如果想让 `$` 原样传给容器内的 shell, 必须写成 `$$`. 这是写 healthcheck 时最常见的坑.
:::

### restart

```yaml
services:
  app:
    # no            默认, 不自动重启
    # always        总是重启
    # on-failure    非 0 退出码时重启
    # unless-stopped 除非手动停止, 否则总是重启(最常用)
    restart: unless-stopped
```

### command 与 entrypoint

```yaml
services:
  app:
    image: blog-app:1.0
    # 覆盖 Dockerfile 里的 CMD, 相当于 docker run 镜像 后面的参数
    command: node src/index.js
    # 或者列表写法
    # command: ["node", "src/index.js"]

  debug:
    image: blog-app:1.0
    # 覆盖 ENTRYPOINT, 常用于改了入口又想保留原 CMD 的场景
    entrypoint: ["/bin/sh", "-c"]
    command: ["echo hello"]
```

### networks

```yaml
services:
  app:
    networks:
      - blog_net
      # 也可以用长语法配置别名
      # networks:
      #   blog_net:
      #     aliases:
      #       - api

  mysql:
    networks:
      blog_net:
        # 给这个服务起个额外的域名, 其它容器用 mysql 或 db 都能访问
        aliases:
          - db

networks:
  blog_net:
    driver: bridge
    # 默认网段和宿主机 / 其它项目冲突时, 手动指定
    ipam:
      config:
        - subnet: 172.28.0.0/16
```

:::tip
`web`、`mysql` 这种服务名, 在同网络内直接就是域名. 应用里连数据库写 `mysql:3306` 即可, 不用写 IP. 这是 Compose 最省心的一点.
:::

### deploy 资源限制

```yaml
services:
  app:
    deploy:
      # 注意: 在 docker compose up 场景下, 只有 resources 生效
      resources:
        limits:
          cpus: "1.0"
          memory: 512M
        reservations:
          cpus: "0.25"
          memory: 128M
      # replicas / placement / update_config 只在 swarm 模式下生效
      # replicas: 2
```

`docker compose up --scale app=3` 也能起多个副本, 但前提是这个服务没写 `container_name`, 也没写固定的宿主机端口.

### logging

```yaml
services:
  app:
    logging:
      driver: json-file
      options:
        max-size: "50m"   # 单个日志文件最大 50M
        max-file: "3"     # 最多保留 3 个
```

不配这个, 容器日志会无限增长, 最后把磁盘写满 —— 这是生产环境最常见的翻车现场之一.

### profiles

`profiles` 用来把"默认不需要, 需要时才启动"的服务分组, 比如调试工具、数据库管理界面、一次性迁移脚本.

```yaml
services:
  app:
    image: blog-app:1.0

  mysql:
    image: mysql:5.7
    profiles: ["dev"]

  adminer:
    image: adminer
    ports:
      - "8080:8080"
    profiles: ["debug"]

  migrate:
    build: ./app
    command: sh -c "npm run migrate"
    profiles: ["tools"]
```

```bash
# 默认只启动没写 profiles 的服务(这里是 app)
docker compose up -d

# 启动 app + dev 组
docker compose up -d --profile dev

# 同时启用多组
docker compose up -d --profile dev --profile debug

# 只跑一次迁移任务, 跑完自动删除容器
docker compose run --rm migrate
```

### 其它常用字段

```yaml
services:
  app:
    # 拉取策略: missing(默认, 本地没有再拉) / always(每次都拉) / never(只用本地)
    pull_policy: missing

    # 运行用户, 解决挂载目录权限问题
    user: "1000:1000"
    working_dir: /app

    # 用 tini 接管 1 号进程, 正确处理信号量, 避免容器停不下来
    init: true

    # 停止前给主进程多少时间优雅退出
    stop_grace_period: 30s

    # 追加 hosts, 让容器能访问宿主机服务
    extra_hosts:
      - "host.docker.internal:host-gateway"

    # DNS
    dns:
      - 114.114.114.114
    dns_search:
      - example.com

    # 文件句柄上限, 高并发场景常需要调
    ulimits:
      nofile:
        soft: 65535
        hard: 65535

    # 追加内核能力, 比如 strace 调试需要
    cap_add:
      - SYS_PTRACE

    # 内存临时目录
    tmpfs:
      - /tmp

    # 指定架构, 在 M 系列 Mac 上跑 amd64 镜像时需要
    platform: linux/amd64

    # 保持 stdin 打开 + 分配终端, 类似 docker run -it
    stdin_open: true
    tty: true
```

## 变量与 .env

Compose 支持在 YAML 里做变量替换, 优先级从高到低:

1. 当前 shell 的环境变量(最高)
2. 指定了 `--env-file` 时, 就是那个文件; 没有指定时才读项目目录下的 `.env`
3. 两者都没有, 变量就是空值

:::warning
`--env-file` 是**替代**默认的 `.env`, 不是叠加. 所以写了 `--env-file .env.production` 之后, 项目目录的 `.env` 完全不参与替换.
:::

`.env`:

```
MYSQL_ROOT_PASSWORD=123456
MYSQL_DATABASE=blog
REDIS_PASSWORD=redis123
APP_PORT=3000
```

`compose.yaml` 里引用:

```yaml
services:
  app:
    ports:
      - "${APP_PORT}:3000"
    environment:
      DB_PASSWORD: ${MYSQL_ROOT_PASSWORD}
```

常用替换语法:

| 写法 | 含义 |
| --- | --- |
| `${VAR}` | 取值, 未定义则为空 |
| `$VAR` | 同上, 简写 |
| `${VAR:-default}` | 未定义或为空时用默认值 |
| `${VAR-default}` | 只在未定义时用默认值(空值不算) |
| `${VAR:?error message}` | 未定义则直接报错退出 |
| `${VAR:+alt}` | 已定义则用 alt |
| `$$` | 转义, 输出一个真正的 `$` |

```bash
# 校验变量替换后的最终配置, 排查"变量没生效"的第一招
docker compose config

# 只校验不输出
docker compose config -q

# 用别的 env 文件
docker compose --env-file .env.production up -d
```

:::warning
`env_file` 是给**容器内进程**用的环境变量; 项目根目录的 `.env` 是给 **compose 文件做变量替换**用的. 两者互不相干 —— `.env` 里的变量不会自动进容器, 除非你显式在 `environment` 里引用.
:::

## 敏感信息与配置文件

`environment` 里写的密码, 一条 `docker inspect` 或 `docker compose config` 就能看到明文. 更稳妥的做法是用 `secrets`, 它会把内容以文件形式挂进容器, 不再出现在环境变量里.

```yaml
services:
  mysql:
    image: mysql:5.7
    environment:
      # MySQL 镜像原生支持从文件读取密码, 不需要把密码写进环境变量
      MYSQL_ROOT_PASSWORD_FILE: /run/secrets/mysql_root_password
    secrets:
      - mysql_root_password

  app:
    build: ./app
    secrets:
      - db_password

secrets:
  # 从本地文件读
  mysql_root_password:
    file: ./secrets/mysql_root_password.txt
  # 也可以直接取宿主机上的环境变量
  db_password:
    environment: DB_PASSWORD
```

```bash
# 容器内读取, 默认挂载到 /run/secrets/<名称>
docker compose exec app cat /run/secrets/db_password
```

`configs` 则是把一段配置以文件形式提供给容器, 适合"配置内容跟着 compose 文件走"的场景:

```yaml
services:
  nginx:
    image: nginx:1.25-alpine
    configs:
      - source: nginx_conf
        target: /etc/nginx/nginx.conf
        mode: 0444   # 只读

configs:
  nginx_conf:
    file: ./nginx/nginx.conf
```

:::tip
日常项目里 `configs` 能做的事, 用 bind mount(`./nginx/nginx.conf:/etc/nginx/nginx.conf:ro`)更直观, 改完文件 reload 一下就行. `secrets` 才是真正解决"密码在 `docker inspect` / `docker compose config` 里裸奔"的手段.
:::

## 多文件与环境覆盖

Compose 默认会自动加载 `compose.override.yaml`(如果存在), 并把两个文件合并. 所以最常见的做法是:

```
compose.yaml            # 基础配置, 提交到 Git
compose.override.yaml   # 本地开发覆盖, 加进 .gitignore
```

`compose.override.yaml`:

```yaml
services:
  app:
    # 本地开发用 bind mount 挂代码, 改完刷新即可
    volumes:
      - ./app:/app
      - /app/node_modules   # 用匿名卷盖掉宿主机上不存在的依赖目录
    command: npm run dev
    environment:
      NODE_ENV: development
```

也可以手动指定多文件, 后加载的覆盖先加载的:

```bash
# 基础 + 生产覆盖
docker compose -f compose.yaml -f compose.prod.yaml up -d

# 指定项目名, 避免和同目录其它环境冲突
docker compose -p blog_prod -f compose.yaml -f compose.prod.yaml up -d
```

合并规则(记住这几点就够用):

| 类型 | 合并行为 |
| --- | --- |
| 标量字段(`image`、`restart` 等) | 后者覆盖前者 |
| 列表字段(`ports`、`volumes`、`environment` 列表形式) | **追加** |
| 映射字段(`environment` 字典形式、`labels`) | 按键合并 |
| `command` / `entrypoint` | 整体覆盖 |

:::tip
Compose 2.24+ 支持 `!reset` 和 `!override` 标记. 比如覆盖文件里想彻底清空基础配置的 `ports`, 可以写 `ports: !reset []`; 想替换而不是追加, 写 `ports: !override ["8080:80"]`.
:::

## 常用命令速查

### 生命周期

```bash
# 启动全部服务(后台)
docker compose up -d

# 启动并重新构建镜像
docker compose up -d --build

# 强制重新创建所有容器(改了配置但没检测到变化时用)
docker compose up -d --force-recreate

# 只启动指定服务, 连同它依赖的服务
docker compose up -d app

# 缩放副本数
docker compose up -d --scale app=3

# 启动并等所有带 healthcheck 的服务变成 healthy 才返回(部署脚本 / CI 里必用)
docker compose up -d --wait

# 等待超时时间, 默认 60 秒
docker compose up -d --wait --wait-timeout 120

# 停止容器但保留容器和网络
docker compose stop

# 启动已停止的容器
docker compose start

# 重启
docker compose restart

# 重启单个服务
docker compose restart app

# 停止并删除容器/网络(保留卷)
docker compose down

# 连卷一起删(危险)
docker compose down -v

# 顺带删掉不属于本项目的孤儿容器
docker compose down --remove-orphans

# 删除已停止的服务容器
docker compose rm
```

### 查看与进入

```bash
# 服务状态
docker compose ps

# 包含已停止的容器
docker compose ps -a

# 查看各服务资源占用
docker compose top

# 查看日志(全部服务)
docker compose logs -f

# 只看某个服务, 并显示最后 100 行
docker compose logs -f --tail 100 app

# 进容器, 等价于 docker exec -it
docker compose exec app sh

# 在容器里执行一次性命令
docker compose exec app npm run build

# 以服务配置为准新起一个容器跑命令, 跑完删除(不影响正在运行的服务)
docker compose run --rm migrate

# 拷贝文件
docker compose cp app:/app/dist ./dist

# 查看服务使用的镜像
docker compose images

# 查看端口映射
docker compose port app 3000
```

### 构建与配置

```bash
# 构建所有服务的镜像
docker compose build

# 只构建某个服务, 且不用缓存
docker compose build --no-cache app

# 拉取镜像
docker compose pull

# 校验并输出最终合并后的配置
docker compose config

# 列出本机所有 compose 项目
docker compose ls

# 监听文件变化自动重建/重启(Compose 2.17+)
docker compose watch
```

:::tip
`docker compose` 的命令基本遵循"`up` 之后用 `exec`/`logs`/`ps` 排查看状态, 改配置用 `up -d`, 改 Dockerfile 用 `up -d --build`"这个套路.
:::

## 实战: Nginx + Node + MySQL + Redis

### 目录结构

```
blog/
├── compose.yaml
├── .env
├── nginx/
│   └── default.conf
├── mysql/
│   └── init/
│       └── 01-schema.sql
└── app/
    ├── Dockerfile
    ├── package.json
    └── src/
        └── index.js
```

### .env

```
MYSQL_ROOT_PASSWORD=123456
MYSQL_DATABASE=blog
REDIS_PASSWORD=redis123
```

### app/Dockerfile

```Dockerfile
# 开发阶段: 装全量依赖, 供 nodemon 这类开发工具使用
FROM node:16-alpine AS development

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000

CMD ["npx", "nodemon", "src/index.js"]


# 生产阶段: 放在最后, 它就是默认构建目标
FROM node:16-alpine AS production

# 对应 compose 里 build.args 的 NODE_ENV, 不声明会报 build-arg 未被消费
ARG NODE_ENV=production
ENV NODE_ENV=$NODE_ENV

WORKDIR /app

COPY package*.json ./
RUN npm install --production

COPY . .

EXPOSE 3000

CMD ["node", "src/index.js"]
```

:::tip
两个阶段顺序不能反: 不指定 `target` 时, Compose 构建**最后一个**阶段, 也就是生产镜像. 本地开发靠下面的 `compose.override.yaml` 里 `target: development` 切到开发阶段.
:::

### nginx/default.conf

```nginx
upstream node_app {
    server app:3000;
}

server {
    listen 80;
    server_name localhost;

    location / {
        proxy_pass http://node_app;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

注意 `server app:3000` 里的 `app` 就是 compose 里的服务名, 靠 Compose 的内置 DNS 解析.

### compose.yaml

```yaml
name: blog

services:
  nginx:
    image: nginx:1.25-alpine
    ports:
      - "80:80"
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      app:
        condition: service_healthy
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "3"
    networks:
      - blog_net

  app:
    build:
      context: ./app
      args:
        NODE_ENV: production
    image: blog-app:1.0
    environment:
      TZ: Asia/Shanghai
      NODE_ENV: production
      DB_HOST: mysql
      DB_PORT: 3306
      DB_NAME: ${MYSQL_DATABASE}
      DB_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      REDIS_HOST: redis
      REDIS_PASSWORD: ${REDIS_PASSWORD}
    expose:
      - "3000"
    depends_on:
      mysql:
        condition: service_healthy
      redis:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/health || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 20s
    restart: unless-stopped
    deploy:
      resources:
        limits:
          cpus: "1.0"
          memory: 512M
    networks:
      - blog_net

  mysql:
    image: mysql:5.7
    command: --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: ${MYSQL_DATABASE}
      TZ: Asia/Shanghai
    volumes:
      - mysql_data:/var/lib/mysql
      # 首次初始化时自动执行的 SQL
      - ./mysql/init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "mysqladmin ping -h 127.0.0.1 -uroot -p$$MYSQL_ROOT_PASSWORD --silent"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 30s
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "3"
    networks:
      - blog_net

  redis:
    image: redis:7-alpine
    command: redis-server --appendonly yes --requirepass ${REDIS_PASSWORD}
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -a ${REDIS_PASSWORD} ping | grep PONG"]
      interval: 10s
      timeout: 3s
      retries: 5
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "3"
    networks:
      - blog_net

volumes:
  mysql_data:
  redis_data:

networks:
  blog_net:
    driver: bridge
```

### 启动与验证

```bash
# 构建并启动
docker compose up -d --build

# 看启动过程和健康状态
docker compose ps

# 如果 app 一直是 starting / unhealthy, 看日志
docker compose logs -f app

# 验证 app 能否连通 mysql
docker compose exec app sh -c "nc -zv mysql 3306"

# 从外网访问
curl http://localhost/
```

启动顺序是这样自动拉起来的: `mysql`、`redis` 先起来 → 健康检查通过 → `app` 启动 → `app` 健康检查通过 → `nginx` 启动.

### 数据初始化

`./mysql/init/*.sql` 只在**数据卷为空**时执行一次. 想重新初始化:

```bash
# 会删掉数据库数据, 谨慎
docker compose down -v
docker compose up -d
```

## 实战: 本地开发环境

开发和生产的差别主要是"代码怎么进去":

| 场景 | 代码来源 | 更新方式 |
| --- | --- | --- |
| 生产 | 打进镜像(`COPY . .`) | 重新构建镜像 + 重建容器 |
| 开发 | bind mount 挂进容器 | 改文件即生效(配合 nodemon / HMR) |

用覆盖文件实现, 基础 `compose.yaml` 不动, 新增 `compose.override.yaml`:

```yaml
services:
  app:
    build:
      # 切到 Dockerfile 里的 development 阶段, 才有 nodemon
      target: development
    # 本地直接通过宿主机 3000 访问, 不用绕 Nginx
    ports:
      - "3000:3000"
    volumes:
      # 挂源码, 改完立即生效
      - ./app:/app
      # 关键: 用匿名卷盖住宿主机的 node_modules, 保证容器里用自己装的那份
      - /app/node_modules
    command: npx nodemon src/index.js
    environment:
      NODE_ENV: development

  mysql:
    # 开发环境把端口暴露出来, 方便用客户端连
    ports:
      - "3306:3306"

  redis:
    ports:
      - "6379:6379"

  # 本地不需要 Nginx, 直接访问 3000
  nginx:
    profiles: ["nginx"]
```

```bash
# 日常开发: 起来了就能改代码
docker compose up -d

# 需要走 Nginx 联调时
docker compose up -d --profile nginx

# 彻底重置
docker compose down -v && docker compose up -d --build
```

:::warning
`- /app/node_modules` 这行很关键. 宿主机上的 `node_modules` 是 Mac/Windows 编译的, 直接挂进 Linux 容器会报原生模块错误. 用匿名卷把它盖掉, 容器才会用自己 `npm install` 出来的那份.
:::

### 更现代的方式: `develop.watch`

Compose 2.17+ 提供了 `watch`, 用文件监听代替 bind mount: 改代码只同步文件, 改依赖才重建镜像.

```yaml
services:
  app:
    build: ./app
    develop:
      watch:
        # 源码变更: 同步进容器, 不重启(配合 nodemon / HMR 即可热更新)
        - action: sync
          path: ./app
          target: /app
          ignore:
            - node_modules/
            - .git/
        # 依赖变更: 重新构建镜像并重建容器
        - action: rebuild
          path: ./app/package.json
```

```bash
docker compose watch
```

两种方式怎么选:

| 方式 | 优点 | 缺点 |
| --- | --- | --- |
| bind mount | 最直接, 改完立刻可见 | 宿主机与容器文件系统差异会带来权限 / 原生模块问题 |
| `develop.watch` | 只同步必要文件, 不污染容器文件系统 | 需要 Compose 2.17+, 大项目首次同步稍慢 |

## 生产使用注意事项

- **镜像 tag 固定**: 别用 `latest`, 用 `mysql:5.7.44` 这种明确版本, 否则某天自动拉下来一个新版本就炸了.
- **不要写 `container_name`**: 写了就没法 `--scale`, 也容易和别的项目冲突.
- **日志必须滚动**: 每个服务都配 `logging.options.max-size`, 否则迟早把磁盘写满.
- **资源必须限制**: `deploy.resources.limits` 限制内存, 避免一个服务拖垮整台机器.
- **密码不要进 Git**: 用 `.env` 并加进 `.gitignore`, 或者用 `secrets`.
- **时区统一**: 每个服务都加 `TZ: Asia/Shanghai`, 不然日志时间对不上.
- **`restart: unless-stopped`**: 宿主机重启后服务能自己回来.
- **别用 `down -v`**: 数据库机器上这个命令等于删库.

### 开机自启

一般情况 `systemctl enable docker` 加上 `restart: unless-stopped` 就够了: Docker 服务起来后, 容器会自己回来. 但如果需要保证启动顺序(比如等网络就绪、等所有服务健康)或者一台机器上有多个 compose 项目, 用 systemd 托管更稳:

```ini
# /etc/systemd/system/blog.service
[Unit]
Description=Blog Docker Compose
Requires=docker.service
After=docker.service network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=/opt/blog
ExecStart=/usr/bin/docker compose up -d --wait
ExecStop=/usr/bin/docker compose down
TimeoutStartSec=0

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now blog

# 看状态 / 看日志
systemctl status blog
journalctl -u blog -f
```

## 常见报错与排查

### `docker: 'compose' is not a docker command`

装的是老版 Docker, 没有 V2 插件. 按前面"版本说明与安装"装 `docker-compose-plugin`.

### `no configuration file provided: not found`

当前目录下没有 compose 文件, 或者文件名不对(比如写成了 `docker_compose.yml`). 用 `-f` 显式指定:

```bash
docker compose -f /path/to/compose.yaml up -d
```

### `Unsupported config option for services`

字段名写错或缩进错了, 比如把 `environment` 写成 `env`, 或者把 `ports` 写到了 `services` 外面. 先用 `docker compose config` 校验, 报错会指到具体行.

### `port is already allocated`

宿主机端口被占了.

```bash
docker ps --filter "publish=8080"
lsof -i:8080
```

换宿主机端口, 或者停掉占用者.

### `container name "/blog-app-1" is already in use`

上一次的容器没清干净, 常见于手动改过项目名或 `container_name`.

```bash
docker compose down --remove-orphans
docker compose up -d
```

### `pull access denied for xxx, repository does not exist`

两种可能:

1. 服务本该用 `build` 构建, 却写了 `image`;
2. 私有仓库需要先登录: `docker login registry.example.com`.

### `.env` 里的变量没生效

```bash
# 看最终替换结果, 变量是否为空一目了然
docker compose config
```

常见原因: `.env` 不在 compose 文件同级目录、变量名拼错、`$` 忘了写 `$$`(该转义的没转义)、或者容器内的环境变量本该由 `env_file` 提供却写进了 `.env`.

### 容器内要用的 `$` 被 Compose 吃掉了

YAML 里所有 `${...}` 都会被 Compose 替换. 想让容器内的 shell 拿到 `$VAR`, 写成 `$$VAR`:

```yaml
healthcheck:
  test: ["CMD-SHELL", "mysqladmin ping -uroot -p$$MYSQL_ROOT_PASSWORD"]
```

### `depends_on` 写了但应用还是连不上数据库

`depends_on` 只保证启动顺序. MySQL 容器起来了不代表初始化完了. 必须给 MySQL 加 `healthcheck`, 并把依赖改成 `condition: service_healthy`.

### 改了 compose.yaml 但没生效

```bash
# 普通配置改动, up -d 会自动重建有变化的服务
docker compose up -d

# 改了 Dockerfile / 构建上下文, 必须重新构建
docker compose up -d --build

# 改了挂载的配置文件(nginx.conf 之类), 多数服务需要 reload 或重启
docker compose exec nginx nginx -s reload

# 还有问题就强制重建
docker compose up -d --force-recreate
```

### MySQL 改了密码不生效

`MYSQL_ROOT_PASSWORD` **只在数据目录为空时初始化一次**. 数据卷里已有数据, 改环境变量没有任何效果. 要么进容器改密码, 要么 `down -v` 重建(会丢数据).

### 网络网段冲突

报错类似 `Pool overlaps with other one on this address space`.

```yaml
networks:
  blog_net:
    ipam:
      config:
        - subnet: 172.28.0.0/16
```

手动指定一个不冲突的网段即可.

### 容器起来了但访问不了

按这个顺序查:

```bash
# 1. 容器真的在跑吗
docker compose ps

# 2. 端口映射对吗
docker compose port nginx 80

# 3. 服务监听的是 0.0.0.0 还是 127.0.0.1? 后者容器外访问不到
docker compose exec app netstat -tunlp

# 4. 应用日志有没有报错
docker compose logs --tail 100 app

# 5. 宿主机防火墙 / 安全组是否放行
```

## 一页速查表

```bash
# ===== 生命周期 =====
docker compose up -d              # 启动
docker compose up -d --build      # 重新构建并启动
docker compose up -d --wait       # 启动并等待全部 healthy
docker compose ps                 # 状态
docker compose stop               # 停止(保留容器)
docker compose start              # 启动已停止的容器
docker compose restart app        # 重启单个服务
docker compose down               # 停止并删除容器/网络
docker compose down -v            # 连数据卷一起删(危险)
docker compose down --remove-orphans

# ===== 查看 =====
docker compose logs -f --tail 100 app
docker compose exec app sh
docker compose run --rm migrate
docker compose top
docker compose images
docker compose cp app:/app/dist ./dist
docker compose watch              # 文件变更自动同步 / 重建

# ===== 配置 =====
docker compose config             # 校验并输出最终配置
docker compose ls                 # 列出所有项目
docker compose --profile dev up -d
docker compose -f compose.yaml -f compose.prod.yaml up -d
docker compose -p blog_prod up -d

# ===== 构建 =====
docker compose build --no-cache app
docker compose pull
```

字段速记:

- 镜像: `image` / `build`
- 端口: `ports`(对外) / `expose`(对内)
- 挂载: `volumes`
- 变量: `environment` / `env_file`
- 依赖: `depends_on` + `condition: service_healthy`
- 健康: `healthcheck.test` / `interval` / `retries` / `start_period`
- 重启: `restart: unless-stopped`
- 资源: `deploy.resources.limits`
- 日志: `logging.options.max-size` / `max-file`
- 分组: `profiles`
- 网络: `networks` + 服务名即域名
