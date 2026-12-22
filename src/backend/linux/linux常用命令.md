---
title: Linux 服务器常用命令与排错
date: 2026-12-22
aside: true
tags:
  - linux
  - 运维
---

# Linux 服务器常用命令与排错

部署完 [Docker 命令](../docker/docker命令.md) 和 [Nginx 配置实战](../nginx/nginx配置.md), 问题往往不在配置里, 而在服务器本身: 端口被占、磁盘写满、进程被 OOM 杀掉、服务起不来又不知道看哪.

这篇按"先能查, 再能改"的顺序整理: 系统信息 → 进程与端口 → 磁盘与内存 → 日志 → 权限与文本处理 → 传输、定时等日常操作, 最后是几个高频故障的分层排查流程.

## 排障的基本思路

大部分线上问题都能用固定顺序收敛, 别一上来就重启:

```
服务起不来?      → systemctl status / journalctl
端口通不通?      → ss -tunlp / nc / curl
机器卡不卡?      → top / free / df
慢在哪一环?      → 应用日志 + Nginx 日志 + 系统日志
```

:::tip
先**取证**再动手. `systemctl restart` 之前先 `journalctl -u 服务名 -n 100` 看一眼, 否则重启完日志一冲, 现场就没了.
:::

## 系统信息

```bash
# 发行版与内核
cat /etc/os-release
uname -a

# 主机名 / 运行时长 / 负载
hostname
uptime

# CPU 信息(核心数)
lscpu
nproc

# 内存概览
free -h

# 磁盘分区与挂载
lsblk
df -h

# 谁在线
who
last -n 10
```

## 进程管理

```bash
# 看所有进程(常用这两条)
ps aux
ps -ef

# 按 CPU / 内存排序, 看前 10
ps -eo pid,ppid,user,%cpu,%mem,cmd --sort=-%cpu | head -10
ps -eo pid,ppid,user,%cpu,%mem,cmd --sort=-%mem | head -10

# 找某个进程
ps -ef | grep nginx | grep -v grep    # grep -v grep 排除掉 grep 自己
pgrep -af node                        # 更省事, 直接不匹配自身

# 进程树, 看父子关系
pstree -p

# 实时监控(htop 更好用)
top
htop

# 结束进程: 先温和, 再强杀
kill -15 <pid>
kill -9 <pid>

# 按名字杀(谨慎)
pkill -f "node src/index.js"
killall nginx

# 后台跑命令, 断开 SSH 也不退出
nohup node app.js > app.log 2>&1 &

# 查看后台任务
jobs
fg %1
bg %1

# 调整优先级(-20 最高, 19 最低)
nice -n 10 tar -czf backup.tar.gz /data
renice -n 5 -p <pid>
```

### systemd 服务管理

```bash
# 启停与状态
systemctl start nginx
systemctl stop nginx
systemctl restart nginx
systemctl reload nginx        # 平滑重载, 支持的服务才有

# 开机自启
systemctl enable nginx
systemctl disable nginx
systemctl enable --now nginx  # 启用并立即启动

# 看状态(最常用, 末尾会带最近几行日志)
systemctl status nginx

# 看服务的完整配置文件(会把 override 一起展开)
systemctl cat nginx

# 列出运行中的服务 / 失败的服务
systemctl list-units --type=service --state=running
systemctl --failed

# 改了自己的 unit 文件后
systemctl daemon-reload
```

:::tip
`systemctl status` 只给最近几行, 真正的错误在 `journalctl -u 服务名 -n 100 --no-pager` 里. 服务起不来先看这个.
:::

## 端口与网络

这部分是"网站打不开"的第一现场.

```bash
# 看谁在监听端口(最常用, 需要 root 才能看到进程名)
ss -tunlp

# 只看某个端口(\b 防止把 13000、30001 也匹配进来)
ss -tunlp | grep ':3000\b'

# 连接数统计
ss -s
ss -tnp state established | head -20

# 老系统习惯用 netstat(新系统默认没装 net-tools)
netstat -tunlp

# 按端口找进程
lsof -i:3000
fuser -n tcp 3000

# 本机能不能连通目标端口(nc 最省事, 没装就用 telnet)
nc -zv 127.0.0.1 3306
telnet 127.0.0.1 3306

# HTTP 层面验证
curl -I http://127.0.0.1:3000
curl -o /dev/null -s -w "code=%{http_code} time=%{time_total}\n" http://127.0.0.1:3000

# 网卡与路由
ip -br a
ip route
```

排查顺序通常是"本机 → 内网 → 外网":

```bash
# 1. 服务自己活着吗
ss -tunlp | grep ':80\b'

# 2. 本机访问通不通
curl -I http://127.0.0.1:80

# 3. 内网另一台机器通不通(注意监听地址)
nc -zv 192.168.1.10 80

# 4. DNS 解析对不对
dig example.com +short
nslookup example.com

# 5. 链路在哪一跳断了
mtr -rw example.com
traceroute example.com
```

:::warning
服务只能本机访问, 大多数情况是监听地址写成了 `127.0.0.1`. 用 `ss -tunlp` 看 `Local Address`:

- `0.0.0.0:80` 或 `*:80` → 所有网卡都能访问
- `127.0.0.1:80` → **只有本机能访问**

Node 的 `app.listen(3000)` 默认监听所有网卡, 但如果代码里把地址写死成 `127.0.0.1` / `localhost`(`app.listen(3000, '127.0.0.1')`), 外面同样访问不到.
:::

### 防火墙

```bash
# Ubuntu / Debian: ufw
ufw status verbose
ufw allow 80,443/tcp
ufw allow from 10.0.0.0/8 to any port 3306
ufw delete allow 8080
ufw enable

# CentOS / RHEL: firewalld
firewall-cmd --state
firewall-cmd --list-ports
firewall-cmd --add-port=8080/tcp --permanent
firewall-cmd --reload

# 最底层: iptables(看清楚再改, 容易把自己关在外面)
iptables -L -n -v
```

云服务器还要额外看**安全组**是否放行, 这是"防火墙开了但还连不上"最常见的原因.

## 磁盘与文件

磁盘满是最容易被忽略的故障源: 服务会以各种奇怪的方式挂掉.

```bash
# 各分区使用率
df -h

# inode 使用率(文件数太多也会满, 报 "no space left on device" 但 df -h 显示有空间)
df -i

# 找出谁占空间: 逐层下钻
du -sh /var/* | sort -hr | head -10
du -sh /var/log/* | sort -hr | head -10

# 找大文件(超过 500M)
find / -xdev -type f -size +500M -exec ls -lh {} \; 2>/dev/null

# 目录下所有文件按大小排序
ls -lhS /var/log | head

# 找最近修改的大文件
find /var -xdev -type f -mtime -1 -size +100M -exec ls -lh {} \;
```

排查完记得确认空间是否真的释放了, 因为有一种情况是"删了文件但空间没回来":

```bash
# 有进程还握着已删除的文件时, 空间不会释放
lsof | grep deleted
lsof +L1

# 处理方式: 重启相关进程, 而不是继续删文件
systemctl restart nginx
```

如果空间是被日志吃掉的, 优先用 `journalctl` 自带的方式清理, 比手删安全:

```bash
# 日志目录的日常维护
journalctl --disk-usage
journalctl --vacuum-size=200M
journalctl --vacuum-time=7d

# 按时间清理老日志
find /var/log -name "*.log.*" -mtime +7 -delete
```

:::warning
千万别在 `/` 下直接 `rm -rf *` 或者给日志目录 `rm -rf /var/log/*`, 前者会删掉系统, 后者会让正在写的进程报错. 先 `du` 定位, 再按文件类型清理, 能用 `journalctl --vacuum-*` 就不要手删.
:::

## 内存与负载

```bash
# 内存与 swap
free -h

# 实时看进程和负载
top
# 第一行 load average 三个数分别是 1 / 5 / 15 分钟平均负载

# 判断标准: load 持续高于 CPU 核数就说明排不上队
nproc

# 内存/CPU/IO 采样
vmstat 1 5

# IO 排行(sysstat 包)
iostat -x 1
iotop

# 谁在吃内存
ps -eo pid,user,rss,cmd --sort=-rss | head -10
```

### 进程被 OOM 杀掉

表现是"服务莫名其妙没了", 日志里没有正常退出记录.

```bash
# 看内核有没有杀进程
dmesg -T | grep -i "out of memory"
dmesg -T | grep -i "killed process"

# 服务重启过几次(反复重启往往就是被 OOM 杀了)
systemctl show 服务名 -p NRestarts
journalctl -k | grep -i oom
```

处理方向: 加内存 / 限制进程内存(Docker 用 `-m`, Node 用 `--max-old-space-size`) / 排查内存泄漏.

:::tip
`free -h` 里 `available` 才是真正可用的内存, `free` 少不代表有问题 —— Linux 会把空闲内存拿去做缓存, 需要时会自动回收.
:::

## 日志

```bash
# 系统日志集中在哪
ls /var/log/

# journalctl 常用操作
journalctl -u nginx                 # 某个服务
journalctl -u nginx -f              # 实时跟踪
journalctl -u nginx -n 100          # 最近 100 行
journalctl -u nginx --since "1 hour ago"
journalctl -u nginx --since "2026-12-22 09:00" --until "2026-12-22 10:00"
journalctl -p err -b                # 本次启动以来的错误级别日志
journalctl -k                       # 内核日志
journalctl --disk-usage             # 日志占了多少磁盘

# 传统日志文件
tail -f /var/log/nginx/error.log
tail -n 200 /var/log/messages
less +F /var/log/syslog
```

`-p` 的级别从高到低: `emerg` > `alert` > `crit` > `err` > `warning` > `notice` > `info` > `debug`.

## 文件与权限

```bash
# 权限位: r=4 w=2 x=1, 三个数字分别是属主 / 属组 / 其他人
chmod 644 file        # rw-r--r--
chmod 755 dir         # rwxr-xr-x
chmod +x script.sh
chmod -R 755 /opt/app

# 属主与属组
chown -R www-data:www-data /opt/www
chgrp docker /var/run/docker.sock

# 默认权限掩码
umask
umask 022

# 软链接(可跨分区) 与 硬链接(同一 inode, 不能跨分区)
ln -s /opt/app-1.2 /opt/app
ln /opt/app/app.log /opt/app/logs/app.log

# 批量改属主
find /opt/www -type f -exec chown www-data:www-data {} \;

# 特殊权限: 脚本有执行权限但仍报 Permission denied, 先看挂载是否 noexec
mount | grep noexec
```

:::warning
`chmod -R 777` 是最常见的错误解法. 权限问题的正解是让"运行服务的用户"对目录有读写权限(比如 Nginx 用 `www-data`, Docker 容器里的 UID 要匹配), 而不是把权限全放开.
:::

## 文本处理与日志统计

排查时真正省时间的是这几条组合.

```bash
# 全局搜关键字(带行号、跳过二进制)
grep -rn "ERROR" /var/log/app
grep -rn --include="*.log" "timeout" /var/log

# 实时过滤(不加 --line-buffered, grep 会攒一批才输出, 看起来"不实时")
tail -f app.log | grep --line-buffered -i error

# 统计状态码分布(Nginx access.log)
awk '{print $9}' access.log | sort | uniq -c | sort -rn | head

# 访问量 Top 10 IP
awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -10

# 找最慢的请求(request_time 在最后一列时)
awk '{print $NF, $0}' access.log | sort -rn | head -10

# 按小时统计请求量(输出是 日期:小时, 且只对默认 combined 格式成立)
awk -F'[:[]' '{print $2":"$3}' access.log | sort | uniq -c

# 只要小时, 不带日期(跨天的数据会混在一起)
awk -F'[:[]' '{print $3}' access.log | sort | uniq -c

# 替换文本(先备份)
sed -i.bak 's/old/new/g' config.conf

# 取第 3 列
awk '{print $3}' file.txt

# 打印某一区间
sed -n '100,200p' app.log

# 把结果批量交给下一条命令
grep -rl "deprecated" src | xargs sed -i 's/deprecated/legacy/g'
```

## 传输与远程

```bash
# 传文件
scp app.tar.gz root@192.168.1.10:/opt/
scp -r dist root@192.168.1.10:/opt/www/

# 增量同步(推荐, 可断点续传)
rsync -avz --progress ./dist/ root@192.168.1.10:/opt/www/
rsync -avz --delete ./dist/ root@192.168.1.10:/opt/www/   # 注意 --delete 会删目标端多余文件

# 免密登录
ssh-keygen -t ed25519 -C "sunwei"
ssh-copy-id root@192.168.1.10

# 本地端口转发: 把远端 3306 映射到本地 13306
ssh -L 13306:127.0.0.1:3306 root@192.168.1.10

# 长任务用 tmux, 断线不中断
tmux new -s deploy
# Ctrl+b 然后 d 脱离
tmux ls
tmux attach -t deploy
```

## 压缩与解压

```bash
# tar 打包 / 解包(最常用)
tar -czf app.tar.gz ./app
tar -xzf app.tar.gz
tar -xzf app.tar.gz -C /opt/
tar -tzf app.tar.gz | head        # 先看内容再解压

# zip
zip -r app.zip ./app
unzip app.zip -d /opt/

# 单文件压缩
gzip app.log
gunzip app.log.gz
```

## 定时任务

```bash
# 编辑当前用户的定时任务
crontab -e
crontab -l
```

格式是五个时间字段加命令:

```
# 分  时  日  月  周   命令
  0   3   *   *   *    /opt/backup.sh >> /var/log/backup.log 2>&1
  */5 *   *   *   *    curl -s http://127.0.0.1:3000/health > /dev/null
  0   4   *   *   1    /opt/weekly-report.sh          # 每周一 4 点
```

| 符号 | 含义 |
| --- | --- |
| `*` | 任意值 |
| `*/5` | 每 5 个单位 |
| `1-5` | 范围 |
| `1,15` | 枚举 |

:::tip
定时任务不执行, 先查三件事: 脚本有执行权限、命令用**绝对路径**、`cron` 服务在跑(`systemctl status cron` / `crond`). 另外 `cron` 的环境变量和登录 shell 不一样, 脚本里别依赖 `PATH` 之外的东西.
:::

## 时间与时区

```bash
date
timedatectl
timedatectl set-timezone Asia/Shanghai

# 时间同步(chrony 用 chronyc, systemd-timesyncd 看 timedatectl)
timedatectl set-ntp true
chronyc sources -v
```

时间不准会引发一堆玄学问题: HTTPS 证书校验失败、JWT 过期、日志时间对不上、数据库主从延迟判断异常.

## 用户与安全基础

```bash
# 用户与组
useradd -m -s /bin/bash deploy
passwd deploy
usermod -aG docker deploy
id deploy

# sudo 权限
visudo

# 登录记录, 排查是否被爆破(CentOS 把 auth.log 换成 /var/log/secure)
last -n 20
lastb -n 20
grep "Failed password" /var/log/auth.log | tail

# SSH 加固(/etc/ssh/sshd_config)
# PermitRootLogin no
# PasswordAuthentication no
# 改完先确认密钥能登, 再重启
# CentOS / RHEL 服务名是 sshd, Ubuntu / Debian 是 ssh
systemctl reload ssh
```

:::warning
改 SSH 配置后**不要直接断开当前会话**. 新开一个终端验证能登录, 再关掉旧的, 否则配置写错就把自己锁在门外了.
:::

## 常见故障排查流程

### 网站打不开

按链路一层层往下, 每层都有明确的验证命令:

```bash
# 1. DNS 解析对不对
dig example.com +short

# 2. 端口通不通
nc -zv example.com 443

# 3. Nginx 在不在跑, 配置对不对
systemctl status nginx
nginx -t

# 4. 上游服务活着吗
ss -tunlp | grep ':3000\b'
curl -I http://127.0.0.1:3000

# 5. 报错在哪一层
tail -50 /var/log/nginx/error.log

# 6. 磁盘 / 内存是否已经耗尽
df -h
free -h
```

`502` 说明 Nginx 活着但连不上后端, `504` 说明连上了但后端超时, 具体对照可以看 [Nginx 配置实战](../nginx/nginx配置.md) 里的状态码表.

### 服务器整体变慢

```bash
# 1. 先看负载和 CPU
uptime
top

# 2. 内存够不够, 有没有 swap 抖动
free -h
vmstat 1 5          # si/so 持续不为 0 说明在换页, 性能会很差

# 3. IO 是否打满
iostat -x 1         # %util 接近 100 说明磁盘扛不住

# 4. 谁在吃 CPU
ps -eo pid,user,%cpu,cmd --sort=-%cpu | head

# 5. 是不是被 OOM 了
dmesg -T | grep -i oom
```

### 磁盘满了

```bash
df -h               # 哪个分区满了
df -i               # 是不是 inode 满了
du -sh /* 2>/dev/null | sort -hr | head
du -sh /var/* | sort -hr | head
lsof | grep deleted  # 有没有已删除但被占用的文件
```

处理优先级: `journalctl --vacuum-size` → 清理老日志/备份 → 清理 Docker(`docker system prune`), 最后才考虑扩容.

### 服务启动失败

```bash
# 1. 看状态和退出码
systemctl status 服务名

# 2. 看完整日志
journalctl -u 服务名 -n 100 --no-pager

# 3. 配置文件是否可读、路径是否存在
ls -l /opt/app/config.yaml
sudo -u 服务用户 cat /opt/app/config.yaml

# 4. 端口是否被占(把 8080 换成实际端口)
ss -tunlp | grep ':8080\b'

# 5. 权限, 尤其是挂载目录和 1024 以下端口
```

### CPU 突然 100%

```bash
top                 # 记住 PID
top -H -p <pid>     # 看是哪个线程
ps -L -p <pid> -o pid,tid,pcpu,cmd --sort=-pcpu | head

# 进程像卡住一样不动, 看它停在哪一步系统调用
strace -p <pid> -f -tt

# 看这个进程打开了哪些文件、连了哪些端口
lsof -p <pid>
```

Node 应用可以用 `node --inspect` 或 `clinic` 抓火焰图; Java 应用用 `jstack` 打线程栈看卡在哪.

## 一页速查表

```bash
# ===== 系统 =====
uname -a && cat /etc/os-release
uptime && nproc && free -h && df -h

# ===== 进程 =====
ps aux | grep 关键词
ps -eo pid,user,%cpu,%mem,cmd --sort=-%cpu | head
kill -15 <pid>            # 先温和
kill -9 <pid>             # 再强杀
nohup cmd > app.log 2>&1 &

# ===== 服务 =====
systemctl status nginx
systemctl restart nginx
journalctl -u nginx -n 100 --no-pager
systemctl daemon-reload

# ===== 端口 =====
ss -tunlp
ss -tunlp | grep ':80\b'
lsof -i:80
nc -zv 127.0.0.1 3306
curl -I http://127.0.0.1:3000

# ===== 磁盘 =====
df -h && df -i
du -sh /* | sort -hr | head
find / -xdev -type f -size +500M -exec ls -lh {} \;
lsof | grep deleted
journalctl --vacuum-size=200M

# ===== 日志统计 =====
tail -f /var/log/nginx/error.log
awk '{print $9}' access.log | sort | uniq -c | sort -rn
awk '{print $1}' access.log | sort | uniq -c | sort -rn | head

# ===== 传输 =====
rsync -avz ./dist/ root@ip:/opt/www/
scp -r dist root@ip:/opt/
ssh -L 13306:127.0.0.1:3306 root@ip
```

命令速记:

- 看进程: `ps` / `top` / `pstree`
- 看端口: `ss -tunlp` / `lsof -i:端口`
- 看资源: `free -h` / `df -h` / `vmstat` / `iostat`
- 看日志: `journalctl -u` / `tail -f`
- 看服务: `systemctl status` / `systemctl cat`
- 改权限: `chmod` / `chown`, 别用 777
- 找文件: `find`, 找内容: `grep -rn`
- 搬运文件: `scp` / `rsync`
