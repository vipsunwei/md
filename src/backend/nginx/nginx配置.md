---
title: Nginx 配置实战
date: 2026-12-21
aside: true
tags:
  - nginx
  - 运维
---

# Nginx 配置实战

`Nginx` 是部署环节绕不开的一环: 静态资源托管、反向代理、负载均衡、HTTPS 终止、gzip 压缩、缓存控制, 一个人能把这几件事配明白, 部署就没什么大坑了.

这篇按"能直接抄"的思路写: 先讲配置文件结构, 再逐个讲清 `location`、反向代理、负载均衡、HTTPS、缓存, 最后是完整的部署示例和 502/504/413 这些绕不过去的排查流程.

## Nginx 能干什么

| 能力 | 说明 | 典型场景 |
| --- | --- | --- |
| 静态资源服务 | 直接返回文件, 性能极高 | 前端打包产物、图片、下载文件 |
| 反向代理 | 接收请求后转发给后端应用, 再把结果返回 | 前后端同域、隐藏后端端口 |
| 负载均衡 | 把请求分发到多个上游实例 | 多副本部署、灰度 |
| HTTPS 终止 | 由 Nginx 完成 TLS 加解密 | 证书统一管理, 后端只跑 HTTP |
| gzip / 缓存控制 | 压缩响应、设置浏览器缓存头 | 首屏加载优化 |
| 限流 / 访问控制 | 限制连接数与速率、IP 黑白名单 | 防刷、内网限制 |

## 安装与常用命令

```bash
# Debian / Ubuntu
apt install nginx

# CentOS / RHEL
yum install nginx

# 用 Docker 跑(后面会单独讲)
docker run -d --name nginx -p 80:80 nginx:1.25-alpine
```

服务管理(和 Docker 那篇里的 `systemctl` 套路一致):

```bash
systemctl start nginx
systemctl stop nginx
systemctl restart nginx
systemctl status nginx
systemctl enable nginx
```

改完配置后, 这几个命令才是日常用的:

```bash
# 校验配置语法, 改完配置第一步永远是它
nginx -t

# 输出完整生效配置(会把 include 的文件都展开, 排查"到底哪份配置生效了"神器)
nginx -T

# 平滑重载, 不断连接, 改配置后首选
nginx -s reload

# 停止 / 快速停止
nginx -s quit
nginx -s stop

# 重新打开日志文件, 日志被 logrotate 切割后用
nginx -s reopen

# 查看版本和编译参数
nginx -V
```

:::tip
改配置的固定动作是: `nginx -t` 校验 → `nginx -s reload` 生效. 直接 `restart` 也没问题, 但会中断正在处理的请求, 生产环境优先 `reload`.
:::

### 配置文件都在哪

| 路径 | 说明 |
| --- | --- |
| `/etc/nginx/nginx.conf` | 主配置, 一般只放全局配置和 `include` |
| `/etc/nginx/conf.d/*.conf` | CentOS 风格, 主配置会自动 include 整个目录 |
| `/etc/nginx/sites-available/` | Debian 风格, 可用站点 |
| `/etc/nginx/sites-enabled/` | Debian 风格, 真正生效的站点(软链到 available) |
| `/var/log/nginx/access.log` | 访问日志 |
| `/var/log/nginx/error.log` | 错误日志, 排查 502/504 就看它 |

## 配置文件的层级结构

`Nginx` 配置是嵌套的, 先记住这个骨架:

```
main                       # 全局: worker_processes、user、error_log
├── events                 # 连接处理: worker_connections
└── http                   # HTTP 相关: mime、log_format、gzip
    ├── upstream           # 上游服务器组
    ├── server             # 一个虚拟主机(一个域名 / 一组端口)
    │   └── location       # 按 URL 路径匹配的处理规则
    └── server ...
```

一个最小可用的配置:

```nginx
user  nginx;
worker_processes  auto;

error_log  /var/log/nginx/error.log warn;
pid        /var/run/nginx.pid;

events {
    worker_connections  1024;
}

http {
    include       /etc/nginx/mime.types;
    default_type  application/octet-stream;

    log_format  main  '$remote_addr - $remote_user [$time_local] "$request" '
                      '$status $body_bytes_sent "$http_referer" '
                      '"$http_user_agent" "$http_x_forwarded_for" $request_time';

    access_log  /var/log/nginx/access.log  main;

    sendfile        on;
    keepalive_timeout  65;

    server {
        listen       80;
        server_name  localhost;

        location / {
            root   /usr/share/nginx/html;
            index  index.html index.htm;
        }
    }
}
```

## 核心指令速查

| 指令 | 作用 | 常用值 |
| --- | --- | --- |
| `listen` | 监听端口 | `80`、`443 ssl`、`443 ssl http2` |
| `server_name` | 匹配的域名 | `example.com www.example.com` |
| `root` | 静态文件根目录 | `/usr/share/nginx/html` |
| `index` | 默认首页 | `index.html` |
| `location` | 路径匹配规则 | 见下一节 |
| `try_files` | 按顺序找文件, 找不到走兜底 | `$uri $uri/ /index.html` |
| `proxy_pass` | 反向代理目标 | `http://127.0.0.1:3000` |
| `return` | 直接返回状态码或跳转 | `301 https://$host$request_uri` |
| `rewrite` | URL 重写 | `rewrite ^/old/(.*)$ /new/$1 permanent` |
| `include` | 引入其它配置 | `conf.d/*.conf` |
| `client_max_body_size` | 请求体大小上限 | `20m` |
| `gzip` | 是否开启压缩 | `on` |
| `expires` | 浏览器缓存时间 | `7d`、`1y` |
| `add_header` | 添加响应头 | `Cache-Control "no-cache"` |
| `access_log` / `error_log` | 日志 | 路径 + 格式 / 级别 |

## location 匹配规则(最容易搞混)

```nginx
# 精确匹配, 只有 /health 这个路径命中
location = /health {
    return 200 "ok";
}

# 前缀匹配, 命中后不再尝试正则
location ^~ /static/ {
    root /data/www;
}

# 正则匹配, 区分大小写(比如只代理 /api 下的版本化路径)
location ~ ^/api/v[0-9]+/ {
    proxy_pass http://127.0.0.1:3000;
}

# 正则匹配, 不区分大小写
location ~* \.(png|jpg|jpeg|gif|webp|svg)$ {
    expires 30d;
}

# 普通前缀匹配, 多个命中时取最长
location /api/ {
    proxy_pass http://127.0.0.1:3000/;
}

# 兜底
location / {
    try_files $uri $uri/ /index.html;
}
```

优先级从高到低:

| 顺序 | 类型 | 说明 |
| --- | --- | --- |
| 1 | `=` | 精确匹配成功, 立刻返回, 不再看别的 |
| 2 | `^~` | 最长前缀匹配命中, 且不再检查正则 |
| 3 | `~` / `~*` | 正则匹配, **按配置文件里出现的顺序**第一个命中即用 |
| 4 | 普通前缀 | 最长匹配优先 |

:::warning
正则 `location` 是按书写顺序生效的, 不是"最精确优先". 所以 `location ~ \.js$` 写在 `location ~ \.(js|css)$` 前面, 前者会先命中. 排错时先看顺序.
:::

## 反向代理

最核心的一段配置:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000/;

    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # 超时
    proxy_connect_timeout 5s;
    proxy_send_timeout    60s;
    proxy_read_timeout    60s;

    # 大文件上传
    client_max_body_size 20m;
}
```

### `proxy_pass` 结尾那个斜杠(超高频坑)

```nginx
# 带斜杠: 请求 /api/user/1 -> 后端收到 /user/1 (把 /api/ 替换掉)
location /api/ {
    proxy_pass http://127.0.0.1:3000/;
}

# 不带斜杠: 请求 /api/user/1 -> 后端收到 /api/user/1 (原样转发)
location /api/ {
    proxy_pass http://127.0.0.1:3000;
}
```

规则可以这样记: **`location` 和 `proxy_pass` 都以 `/` 结尾时, 前缀会被替换掉**. 前端项目里 `/api` 前缀通常由后端自己处理, 那就别写结尾斜杠.

### WebSocket 代理

```nginx
location /ws/ {
    proxy_pass http://127.0.0.1:3000;

    # 必须: 升级协议
    proxy_http_version 1.1;
    proxy_set_header Upgrade    $http_upgrade;
    proxy_set_header Connection "upgrade";

    # 长连接, 别让 Nginx 60 秒就断开
    proxy_read_timeout 3600s;
}
```

### 常用转发头

| Header | 作用 |
| --- | --- |
| `Host` | 后端拿到的域名, 影响生成绝对 URL、多租户判断 |
| `X-Real-IP` | 客户端真实 IP |
| `X-Forwarded-For` | 代理链 IP 列表, 后端取第一个 |
| `X-Forwarded-Proto` | 原始协议(`http` / `https`), 后端判断是否需要跳转 |

:::tip
后端拿到的 `remote_addr` 永远是 Nginx 的 IP. 想拿到真实 IP 必须靠上面这几个头, 而且后端要显式信任代理(http 框架一般要配 `trust proxy`).
:::

## 负载均衡

```nginx
upstream node_app {
    # 默认轮询; weight 控制权重
    server 127.0.0.1:3001 weight=3;
    server 127.0.0.1:3002;
    server 127.0.0.1:3003 backup;   # 备用, 前面全挂了才用
    # server 127.0.0.1:3004 down;   # 手动下线

    # 失败处理
    # max_fails=3 fail_timeout=30s 表示 30 秒内失败 3 次就暂时摘掉

    # 保持长连接, 减少握手开销(必须配合下面两行 header)
    keepalive 32;
}

server {
    location / {
        proxy_pass http://node_app;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
    }
}
```

调度算法:

| 方式 | 配置 | 说明 |
| --- | --- | --- |
| 轮询 | 默认 | 按权重轮流分发 |
| 加权 | `weight=3` | 权重越高分到越多 |
| IP 哈希 | `ip_hash;` | 同一 IP 固定打到同一台, 解决 session 问题 |
| 最少连接 | `least_conn;` | 分给当前连接数最少的 |
| 一致性哈希 | `hash $request_uri consistent;` | 缓存场景常用 |

:::tip
`ip_hash` 能解决会话粘性问题, 但扩缩容后分布会变. 更推荐把 session 放到 Redis, 让后端无状态, 这样才能随便扩副本.
:::

## HTTPS 配置

证书用 `certbot` 申请最省事, 它会自动改配置并配置续期:

```bash
# Debian / Ubuntu
apt install certbot python3-certbot-nginx
certbot --nginx -d example.com -d www.example.com

# 测试续期
certbot renew --dry-run
```

手写配置时是这样:

```nginx
# HTTP 全部跳转到 HTTPS
server {
    listen 80;
    server_name example.com www.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;                     # Nginx 1.25.1+ 的写法; 更早版本写在 listen 后面: 443 ssl http2
    server_name example.com www.example.com;

    ssl_certificate     /etc/nginx/certs/example.com.pem;
    ssl_certificate_key /etc/nginx/certs/example.com.key;

    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;
    ssl_session_cache   shared:SSL:10m;
    ssl_session_timeout 10m;

    # 常用安全头
    add_header Strict-Transport-Security "max-age=31536000" always;

    location / {
        root  /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

:::warning
`add_header` 有个继承陷阱: 一旦某个 `location` 里写了 `add_header`, 就不会再继承 `server` 层的 `add_header`. 常见现象是"安全头在首页有, 在接口上没了". 解决方式是在需要的层级重复写一遍.
:::

## gzip 与缓存

```nginx
# 放在 http 块里
gzip              on;
gzip_vary         on;              # 给 CDN / 代理用, 响应加 Vary: Accept-Encoding
gzip_comp_level   5;               # 1-9, 5 左右性价比最高
gzip_min_length   1k;              # 太小的文件压缩反而更慢
gzip_types        text/plain text/css application/json application/javascript
                  application/xml image/svg+xml;

# 已经有 .gz 静态文件时直接发(打包时预压缩)
gzip_static on;
```

缓存是前端部署最容易配错的地方, 关键是**按文件是否带 hash 区分**:

```nginx
# 带 hash 的静态资源: 强缓存一年, immutable 表示内容永不变化
# 只留 add_header, 不要再叠加 expires, 否则响应里会出现两条 Cache-Control
location ~* \.(js|css|woff2?|png|jpg|jpeg|gif|svg|ico)$ {
    root /usr/share/nginx/html;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

# index.html 绝不缓存, 否则发版后用户还在用旧页面
location = /index.html {
    root /usr/share/nginx/html;
    add_header Cache-Control "no-cache, no-store, must-revalidate";
}
```

:::tip
判断标准很简单: 文件名里有 `index-a1b2c3.js` 这种 hash 就能长缓存; 文件名固定的(比如 `index.html`、`config.js`)千万别长缓存, 不然发版后要用户手动清缓存.
:::

## 单页应用(SPA)配置

`Vue Router` / `React Router` 的 history 模式, 刷新 `/user/1` 会 404, 因为服务器上没这个文件. 用 `try_files` 兜底到 `index.html`:

```nginx
server {
    listen 80;
    server_name example.com;
    root /usr/share/nginx/html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 接口走反向代理
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host            $host;
        proxy_set_header X-Real-IP       $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

## 完整部署示例

一个"前端静态 + 后端 API + 上传目录"的常见形态:

```nginx
server {
    listen 80;
    server_name blog.example.com;

    root /opt/blog/dist;
    index index.html;

    charset utf-8;
    client_max_body_size 20m;

    access_log /var/log/nginx/blog.access.log main;
    error_log  /var/log/nginx/blog.error.log warn;

    # 1. 静态资源长缓存
    location ~* \.(js|css|woff2?|png|jpg|jpeg|gif|svg|ico)$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # 2. 上传的文件由 Nginx 直接读, 不经过后端
    location /uploads/ {
        alias /opt/blog/uploads/;
        expires 7d;
    }

    # 3. 接口反向代理
    location /api/ {
        proxy_pass http://127.0.0.1:3000;

        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout 5s;
        proxy_read_timeout    60s;
    }

    # 4. SPA 兜底
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

:::warning
`root` 和 `alias` 的区别是本篇最容易踩的坑:

```nginx
# 用 root: 实际找的是 /data/www/static/a.png
location /static/ {
    root /data/www;
}

# alias 会把匹配到的 /static/ 替换掉: 实际找的是 /data/www/a.png
location /static/ {
    alias /data/www/;
}
```

`alias` 结尾写不写 `/` 也影响结果, 建议统一写成 `alias /path/to/dir/;` 这种以 `/` 结尾的形式.
:::

## Docker 里跑 Nginx

配合 [Docker Compose 教程](../docker/docker-compose.md) 的部署方式:

```yaml
services:
  nginx:
    image: nginx:1.25-alpine
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/conf.d:/etc/nginx/conf.d:ro
      - ./nginx/certs:/etc/nginx/certs:ro
      - ./dist:/usr/share/nginx/html:ro
      - ./nginx/logs:/var/log/nginx
    restart: unless-stopped
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "3"
```

几个容器环境下的注意点:

- 官方镜像自带 `/etc/nginx/conf.d/default.conf`, 挂载自己的配置时要么**同名覆盖**它, 要么先删掉它. 否则它仍然是**默认 server**, 没匹配到 `server_name` 的请求会落到它上面, 表现就是"访问域名进了 Nginx 欢迎页".
- `proxy_pass http://127.0.0.1:3000` 在容器里指向的是 **Nginx 容器自己**, 要改成 compose 里的服务名, 比如 `http://app:3000`.
- 改配置后用 `docker compose exec nginx nginx -t` 校验, 再 `nginx -s reload`.
- 日志挂到宿主机方便排查, 同时配 `logging` 做大小限制, 否则日志会一直涨.

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
docker compose logs -f nginx
```

## 日志与状态码排查

```nginx
# 在 log_format 里补上 $request_time 和 $upstream_response_time
# 注意保留 $remote_user, 否则后面的字段整体前移一位, 状态码就不是第 9 列了
# 耗时字段不要加引号, 否则 awk 的 sort -rn 会把它当成 0
log_format main '$remote_addr - $remote_user [$time_local] "$request" $status '
                '$body_bytes_sent "$http_referer" "$http_user_agent" '
                '$request_time $upstream_response_time';

access_log /var/log/nginx/access.log main;
error_log  /var/log/nginx/error.log warn;
```

`request_time` 是 Nginx 处理总耗时, `upstream_response_time` 是后端耗时. 两个一比就知道慢在 Nginx 还是慢在后端.

```bash
# 实时看错误日志
tail -f /var/log/nginx/error.log

# 统计状态码分布(状态码固定在第 9 列)
awk '{print $9}' /var/log/nginx/access.log | sort | uniq -c | sort -rn

# 找最慢的请求(最后一列是后端耗时; 没走上游时会打成 - , 排序时按 0 处理)
awk '{print $NF, $0}' /var/log/nginx/access.log | sort -rn | head -20
```

| 状态码 | 常见原因 |
| --- | --- |
| `403` | 目录没有 `index` 且没开 `autoindex`、路径权限不对、`root` 指错 |
| `404` | 文件真不存在、`root`/`alias` 路径错、SPA 没配 `try_files` |
| `413` | `client_max_body_size` 太小(默认只有 1m) |
| `499` | 客户端主动断开, 通常是后端太慢用户等不及 |
| `500` | 后端或 Nginx 自身内部错误, 看 error.log |
| `502` | 连不上上游: 后端没起、端口错、容器网络不通 |
| `504` | 连上了但上游超时, `proxy_read_timeout` 太短或后端卡住 |

## 常见问题排查

### 502 Bad Gateway

按顺序查, 基本三步定位:

```bash
# 1. 后端真的在跑吗
ss -tunlp | grep ':3000\b'
docker ps | grep app

# 2. 从 Nginx 所在环境能不能连通上游
curl -v http://127.0.0.1:3000/
# 容器里要测服务名, 不是 127.0.0.1
docker compose exec nginx wget -qO- http://app:3000/

# 3. 看错误日志的具体原因
tail -50 /var/log/nginx/error.log
```

`error.log` 里如果是 `upstream sent too big header while reading response header`, 不是后端挂了, 而是后端返回的响应头太大(常见于超长 Cookie / JWT), 需要调大缓冲:

```nginx
proxy_buffer_size       16k;
proxy_buffers           4 32k;
proxy_busy_buffers_size 64k;
```

### 504 Gateway Timeout

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000;
    # 后端某个接口要跑 3 分钟, 就得把读超时调大
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
}
```

先确认慢的是不是后端: 看 `upstream_response_time`, 如果它接近超时值, 说明是后端慢, 光调 Nginx 只是掩盖问题.

### 上传大文件报 413

```nginx
client_max_body_size 100m;
```

这个指令可以放在 `http`、`server`、`location` 任意层, 就近生效. 如果前面还有一层网关(比如云厂商的 SLB / CDN), 那里的限制也要一起改.

### 改了配置没生效

```bash
# 1. 语法对不对
nginx -t

# 2. 到底加载了哪些文件
nginx -T | grep -n "server_name"

# 3. 重新加载
nginx -s reload

# 4. 容器里跑的话, 别 reload 了宿主机的 nginx
docker compose exec nginx nginx -s reload
```

还有一种情况: 配置看着改了, 但浏览器走了缓存(尤其是 301 跳转会被浏览器长期记住), 用无痕窗口或者 `curl -I` 验证.

### 中文乱码

```nginx
charset utf-8;
```

如果只有某些静态文件乱码, 检查 `mime.types` 是否被正确 `include`, 以及文件本身编码.

### 端口被占用 / 启动失败

```bash
# 看 80 端口被谁占了
ss -tunlp | grep ':80\b'
lsof -i:80

# 看 Nginx 启动失败的具体原因
nginx -t
journalctl -u nginx -n 50
```

### 静态资源 404 但文件明明存在

八成是 `root` / `alias` 用错, 或者 `location` 的正则先命中了别的规则. 用 `nginx -T` 确认最终生效的 `location`, 再对照 `error.log` 里记录的实际文件路径.

## 一页速查表

```bash
# ===== 常用命令 =====
nginx -t                 # 校验配置
nginx -T                 # 输出完整生效配置
nginx -s reload          # 平滑重载
nginx -s quit            # 优雅停止
nginx -s reopen          # 重开日志文件
nginx -V                 # 版本 + 编译参数

# ===== 排错 =====
tail -f /var/log/nginx/error.log
awk '{print $9}' /var/log/nginx/access.log | sort | uniq -c | sort -rn
curl -I http://example.com
ss -tunlp | grep ':80\b'

# ===== Docker =====
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

配置速记:

- 静态文件: `root` / `alias`(注意结尾 `/`)
- 路径匹配: `=` > `^~` > `~` / `~*` > 最长前缀
- 反向代理: `proxy_pass` + `Host` / `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto`
- 结尾斜杠: 都带 `/` 会替换前缀, 都不带则原样转发
- 负载均衡: `upstream` + `weight` / `ip_hash` / `least_conn` / `keepalive`
- 长连接: `proxy_http_version 1.1` + `proxy_set_header Connection ""`
- HTTPS: `listen 443 ssl` + `ssl_certificate` + `return 301 https://$host$request_uri`
- 缓存: 带 hash 的资源 `Cache-Control: max-age + immutable`, `index.html` 必须 `no-cache`
- 上传: `client_max_body_size`
- SPA: `try_files $uri $uri/ /index.html`
- 压缩: `gzip on` + `gzip_types` + `gzip_static on`
