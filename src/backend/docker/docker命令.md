---
title: Docker 命令
aside: true
tags:
  - docker
---

# Docker 命令

## 核心概念

在背命令之前先建立三个概念, 后面所有的命令都是在操作它们:

| 概念 | 说明 | 类比 |
| --- | --- | --- |
| 镜像 `Image` | 只读模板, 包含运行应用所需的文件系统和配置 | 类 / 安装包 |
| 容器 `Container` | 镜像运行起来的实例, 在镜像之上多了一层可写层 | 对象 / 进程 |
| 仓库 `Registry` | 存放镜像的地方, `Docker Hub` 是最常用的公共仓库 | 应用商店 |

一条完整的链路是:

`Dockerfile` --`docker build`--> 镜像 --`docker run`--> 容器 --`docker push`--> 仓库

:::tip
镜像分层: `Dockerfile` 里每条指令(`RUN`/`COPY` 等)都会生成一层, 层是只读且可复用的. 所以把不常变动的指令写在前面, 才能最大化利用构建缓存.
:::

## 服务相关命令

### 启动 `docker` 服务

```bash

systemctl start docker

```

### 停止 `docker` 服务

```bash

systemctl stop docker

```

### 重启 `docker` 服务

```bash

systemctl restart docker

```

### 查看 `docker` 服务状态

```bash

systemctl status docker

```

### 设置开机启动 `docker` 服务

```bash

systemctl enable docker

```

## 镜像相关命令

### 搜索镜像

```bash

docker search tomcat

```

搜索结果如下:

![docker-search-result](./assets/docker-search-result.png)

### 拉取镜像

```bash

docker pull tomcat

```

我已经拉取过 `tomcat`,所以这里用拉取 `mysql` 来截个图, 不加 `tag` 的情况下, 默认拉取的就是 `latest`(最新版本) 拉取过程是有进度条的

![docker-pull-1](./assets/docker-pull-1.png)

拉取完成就是下面这样

![docker-pull-2](./assets/docker-pull-2.png)

:::tip

指定版本号, 格式如下:

`docker pull` _镜像名:版本号_

如果不知道 `tag` 有哪些, 可以去 [`Dockerhub`](https://hub.docker.com) 查看

:::

打开网站直接搜索目标镜像, 比如 `tomcat` 就会搜到如下结果:

![dockerhub-search-tomcat](./assets/dockerhub-search-tomcat.png)

点击结果进入详情页就可以查看到 `tag` 相关信息:

![tomcat-supported-tag](./assets/tomcat-supported-tag.png)

### 使用`Dockerfile`构建镜像

```bash

# docker build -t 镜像名:版本号 .  注意最后边的点 `.` 表示当前目录, 别丢了.
docker build -t my_image:1.0 .

```

`Docker` `build` 命令可以使用 `Dockerfile` 来构建镜像。默认情况下，`Dockerfile` 文件位于构建上下文的根目录下，因此 `docker build` 命令会自动读取上下文根路径下名为 `Dockerfile` 的文件。如果 `Dockerfile` 文件不在根目录下，可以使用 `-f` 选项来指定 `Dockerfile` 文件的路径。例如，以下命令将使用 `/path/to/Dockerfile` 文件构建镜像：

```bash

docker build -f /path/to/Dockerfile -t image_name:tag .

```

其中，

- `.` 表示当前目录.
- `-f` , `--file` Name of the Dockerfile (Default is PATH/Dockerfile)
- `-t` , `--tag` Name and optionally a tag in the name:tag format

[docker build [OPTIONS]文档](https://docs.docker.com/engine/reference/commandline/build/#options)

`Dockerfile` 简单列举几个指令:

- `FROM` : 指定基础镜像
- `WORKDIR` : 指定工作目录
- `COPY` : 将文件或者目录从构建上下文复制到容器中(推荐)
- `ADD` : 将文件或者目录从构建上下文复制到容器中,并且会将压缩文件解压缩,支持 `URL`
- `RUN` : 在容器中执行命令
- `CMD` : 容器启动时执行的命令
- `EXPOSE` : 指定要监听的端口以实现与外部通信

举个例子:

```Dockerfile
# nodejs server Dockerfile

# FROM node
# or
FROM node:16

WORKDIR /nodeApp

# COPY <宿主机目录或文件路径> <容器内目录或文件路径>
COPY ./package.json .
# ADD <宿主机目录或文件路径> <容器内目录或文件路径>
# ADD ./package.json .

# shell格式：就像在命令行中输入的Shell脚本命令一样。
RUN npm install

COPY ./src ./server

EXPOSE 8000

CMD ["node", "./server/index.js"]
```

详细了解请查看这篇[纯干货！Docker Dockerfile 指令大全](https://zhuanlan.zhihu.com/p/419175543)

### 查看本地镜像

```bash

docker images

```

该命令将会列出从`Dockerhub`拉取的镜像和你自己使用 `docker build` 构建的镜像列表

![docker-images](./assets/docker-images.png)

查看本地镜像 `ID`

```bash

docker images -q

```

### 删除本地镜像

```bash

docker rmi mysql:5.7

# or

docker rmi 2be84dd575ee

```

:::tip

为了准确删除你的目标镜像, 建议删除有多个版本存在的镜像时, 使用镜像名:版本号, 如果二者镜像 `ID` 不同也可以使用镜像 `ID` 进行删除, 防止误删

:::

删除`tag`为`none`的镜像

```bash

docker rmi `docker images -f "dangling=true" -q`

```

全部删除本地镜像

```bash

docker rmi `docker images -q`

```

解释一下, `docker images -q` 这个命令可以列出全部本地镜像的 `ID`, 相当于把全部镜像 `ID` 传给了`docker rmi` 就实现全部删除效果了.

![docker-images-q](./assets/docker-images-q.png)

![docker-rmi-result](./assets/docker-rmi-result.png)

![container-id](./assets/container-id.png)

:::tip

如上图所示: `Error response from daemon: conflict: unable to delete eb4a57159180 (cannot be forced) - image is being used by running container 8e27f3c57145`

报了个错: 不能删除`ID`为`eb4a57159180`的镜像(是`nginx`镜像), 这个镜像被一个`ID`为`8e27f3c57145`正在运行的容器使用着.

我使用`nginx`镜像启动了一个容器, 此时`nginx`镜像是不可以被删除的, 如果确实想要删除`nginx`, 需要先停止所有使用这个镜像的容器, 并且将这些容器删除, 才可以删除`nginx`镜像

:::

### 导出镜像

```bash
# docker save -o 给导出的镜像压缩包起个文件名 要导出的镜像名:版本号(推荐) 或者 镜像ID也可以
docker save -o image.tar target_image:tag

```

### 导入镜像

```bash
# docker load -i 指定要导入的镜像压缩包文件名
docker load -i image.tar

```

导入成功后就可以使用

```bash
docker images
```

查看一下啦

:::tip
如果用镜像 `ID` 导出的镜像在导入之后是没有名字和`tag`的, 这种情况我们可以使用 `docker tag` 给镜像改名字
:::

```bash
docker tag 镜像ID new_image_name:tag

```

## 容器相关命令

### 创建容器

```bash

docker run -d --name=my_container -p 8080:8080 tomcat:latest

```

`Docker` 创建容器的命令是 `docker run`。以下是一些常用的参数：

- `-d`: 后台运行容器，并返回容器`ID`；
- `-p`: 指定端口映射，格式为：主机(宿主)端口:容器端口；
- `-i`: 以交互模式运行容器，通常与 `-t` 同时使用；
- `-t`: 为容器重新分配一个伪输入终端，通常与 `-i` 同时使用；
- `--name=my_container`: 为容器指定一个名称；
- `--dns 8.8.8.8`: 指定容器使用的`DNS`服务器，默认和宿主一致；
- `--rm`: 退出容器后会自动删除该容器；

你可以根据你的需求来选择相应的参数。最后是使用的镜像名和版本号

:::tip

使用交互模式运行容器时, 会直接进入容器内部, 退出交互模式后, 该容器自动停止运行

:::

### 查看容器列表

```bash
# 查看正在运行的容器列表
docker ps

# 查看最近一次创建的容器
docker ps -l

# 查看正在运行的容器ID列表
docker ps -q

# 查看全部容器(包括已经停止的容器)
docker ps -a

# 查看全部容器ID列表
docker ps -aq

```

查看正在运行的容器列表
![docker-ps](./assets/docker-ps.png)

查看正在运行的容器 `ID` 列表
![docker-ps-q](./assets/docker-ps-q.png)

### 停止运行的容器

```bash
# 使用容器名停止
docker stop my_container

# or
# 使用容器ID停止
docker stop container_id

# 使用容器ID停止多个正在运行的容器
docker stop `docker ps -q`

```

使用容器 `ID` 停止多个正在运行的容器
![docker-stop-q](./assets/docker-stop-q.png)

### 启动已停止的容器

```bash
# 容器名
docker start my_container

# or
# 容器ID
docker start container_id

# 使用容器ID启动多个已停止的容器
docker start `docker ps -aq`

```

使用容器名启动
![docker-start](./assets/docker-start.png)

使用多个容器 `ID` 启动
![docker-start-aq](./assets/docker-start-aq.png)

### 删除容器

```bash
# 用容器名删除
docker rm my_container

# or
# 用容器ID删除
docker rm container_id

# 删除多个未运行的容器, 运行中的无法删除
docker rm `docker ps -aq`

```

![docker-rm-aq](./assets/docker-rm-aq.png)

### 进入容器(正在运行的容器才可以进入)

```bash
# 使用容器名
docker exec -it my_container /bin/bash

# or
# 使用容器ID
docker exec -it container_id /bin/bash

```

进入容器后
![docker-exec-it](./assets/docker-exec-it.png)

### 查看容器信息

```bash
# 容器名
docker inspect my_container

# or
# 容器ID
docker inspect container_id

```

内容很多一张截图放不下, 自己查查看吧
![docker-inspect](./assets/docker-inspect.png)

### 容器与宿主机之间的数据拷贝

- 将容器中目录或文件拷贝到宿主机

```bash
# 将容器中 /app/html 目录拷贝到宿主机 /mnt/ 目录中
docker cp container_id:/app/html /mnt/
# 将容器中 /app/html/index.html 文件拷贝到宿主机 /mnt/dist/ 目录中
docker cp container_id:/app/html/index.html /mnt/dist/
```

- 将宿主机目录或文件拷贝到容器中

```bash
# 将宿主机 /mnt/dist 目录拷贝到容器的 /app 目录中
docker cp /mnt/dist container_id:/app/
# 将宿主机 /mnt/dist/index.html 文件拷贝到容器的 /app/html 目录中
docker cp /mnt/dist/index.html container_id:/app/html/
```

- 将宿主机`/mnt/dist`目录拷贝到容器中, 并重命名为`html`

```bash
# 将宿主机 /mnt/dist 目录拷贝到容器的 /app/ 中重命名为 html
docker cp /mnt/dist container_id:/app/html
# 将宿主机 /mnt/dist/index1.html 文件拷贝到容器的 /app/html/ 中重命名为 index.html
docker cp /mnt/dist/index1.html container_id:/app/html/index.html
```

## 容器常用命令补充

### 重启容器

```bash
# 容器名
docker restart my_container

# or
# 容器ID
docker restart container_id

```

### 强制停止容器

```bash
# 相当于给容器内主进程发送 SIGKILL, 不给清理时间, 慎用
docker kill my_container

# 指定信号, 默认 SIGKILL
docker kill -s HUP my_container

```

`stop` 是先发 `SIGTERM` 等进程自己退出(默认等 10 秒), 等不到再 `SIGKILL`; `kill` 则是直接 `SIGKILL`.

### 暂停 / 恢复容器

```bash
# 暂停容器内所有进程, 挂起而不是停止
docker pause my_container

# 恢复
docker unpause my_container

```

### 重命名容器

```bash
docker rename old_name new_name

```

### 查看容器日志

```bash
# 一次性输出全部日志
docker logs my_container

# 实时跟踪日志(最常用)
docker logs -f my_container

# 只看最后 100 行并跟踪
docker logs -f --tail 100 my_container

# 带上时间戳, 方便对齐时间线
docker logs -f -t my_container

# 只看某个时间段, 支持绝对时间和相对时间
docker logs --since 2026-12-18T10:00:00 --until 2026-12-18T11:00:00 my_container
docker logs --since 30m my_container

```

:::tip
排查"容器启动就退出"时, 顺序是: `docker ps -a` 找到状态为 `Exited` 的容器, 再 `docker logs 容器名` 看退出原因. 日志是第一现场.
:::

### 实时查看资源占用

```bash
# 类似 top, 查看所有运行中容器的 CPU/内存/网络/磁盘 IO
docker stats

# 只看指定容器
docker stats my_container

# 只输出一次, 适合脚本里采样
docker stats --no-stream

```

### 查看容器内进程

```bash
docker top my_container

```

### 查看端口映射

```bash
docker port my_container

```

### 查看容器内文件变更

```bash
# 列出容器可写层相对镜像的变更: A 新增, C 修改, D 删除
docker diff my_container

```

### 把容器保存成镜像

```bash
# docker commit 容器名 新镜像名:版本号
docker commit my_container my_image:1.1

```

:::warning
`commit` 只适合临时保存现场. 正式环境请用 `Dockerfile` + `docker build` 构建镜像, 否则镜像不可复现, 体积也会越滚越大.
:::

### 导出 / 导入容器

```bash
# 把容器导出成 tar 包(只含文件系统, 不含镜像历史和元信息)
docker export my_container -o container.tar

# 从 tar 包导入为镜像
docker import container.tar my_image:latest

```

:::tip
`docker save` / `docker load` 作用于**镜像**, 保留完整历史和 tag; `docker export` / `docker import` 作用于**容器**, 只导出当时的文件系统快照. 迁移镜像优先用前者.
:::

### 等待容器退出

```bash
# 阻塞直到容器退出, 并打印它的退出码
docker wait my_container

```

## 容器运行参数补充

前面只列了 `docker run` 的基础参数, 下面这些在真实项目里几乎每天都会用到.

### 环境变量

```bash
# 单个变量
docker run -d -e MYSQL_ROOT_PASSWORD=123456 mysql:5.7

# 多个变量
docker run -d -e TZ=Asia/Shanghai -e NODE_ENV=production my_image:1.0

# 从文件读取, 文件里一行一个 KEY=VALUE
docker run -d --env-file ./.env my_image:1.0

```

### 自动重启策略

```bash
# 除非手动 stop, 否则总是重启(生产最常用)
docker run -d --restart unless-stopped nginx

# 其它可选值
# no           默认值, 不重启
# always       总是重启(包括宿主机重启后)
# on-failure   非 0 退出码时重启, 可限制次数: --restart on-failure:3

```

### 资源限制

```bash
# 限制内存 512M, 最多使用 1.5 个 CPU 核心
docker run -d -m 512m --cpus=1.5 my_image:1.0

# 绑定到指定 CPU 核心(只用第 0、1 核)
docker run -d --cpuset-cpus="0,1" my_image:1.0

# 限制内存 + 交换分区
docker run -d -m 512m --memory-swap=1g my_image:1.0

# 修改正在运行的容器的资源限制(不用重建容器)
docker update -m 1g --cpus=2 my_container

```

:::warning
不限制内存时, 容器可以把宿主机内存吃光, 触发 OOM Killer 后可能连带杀掉宿主机上的其它服务. 生产环境务必设置 `-m`.
:::

### 网络与主机名

```bash
# 加入自定义网络, 同网络内容器可以直接用容器名互访
docker run -d --network my_network --name mysql mysql:5.7

# 指定容器主机名
docker run -d --hostname my-app my_image:1.0

# 让容器能访问宿主机上的服务
# Docker Desktop(Mac/Windows) 自带 host.docker.internal
# Linux 需要显式把 host.docker.internal 指向宿主机网关
docker run -d --add-host=host.docker.internal:host-gateway my_image:1.0

```

### 时区

```bash
# 大部分官方镜像默认 UTC, 日志时间会差 8 小时
docker run -d -e TZ=Asia/Shanghai my_image:1.0

# 镜像里没有时区数据时, 挂载宿主机的时区文件
docker run -d -v /etc/localtime:/etc/localtime:ro -e TZ=Asia/Shanghai my_image:1.0

```

### 日志滚动

```bash
# 限制单个日志文件 50M, 最多保留 3 个, 防止日志把磁盘写满
docker run -d \
  --log-opt max-size=50m \
  --log-opt max-file=3 \
  nginx

```

### 一个"生产级"的启动命令

```bash
docker run -d \
  --name mysql \
  --restart unless-stopped \
  -p 3306:3306 \
  -v mysql_data:/var/lib/mysql \
  -e MYSQL_ROOT_PASSWORD=123456 \
  -e TZ=Asia/Shanghai \
  -m 1g --cpus=2 \
  --log-opt max-size=50m --log-opt max-file=3 \
  mysql:5.7

```

参数一多就该考虑用 `Docker Compose` 了, 见文末.

## 数据卷(Volume)管理

容器删除后, 可写层里的数据会一起消失. 需要持久化的数据(数据库文件、上传文件)必须放在数据卷或绑定挂载里.

### 两种挂载方式

| 方式 | 写法 | 数据实际位置 | 适用场景 |
| --- | --- | --- | --- |
| 具名卷 `volume` | `-v mysql_data:/var/lib/mysql` | Docker 管理的目录 | 数据库等需要长期保存、由 Docker 托管的数据 |
| 绑定挂载 `bind` | `-v /mnt/data:/var/lib/mysql` | 宿主机指定目录 | 配置文件、代码目录、需要直接在宿主机查看修改的文件 |

```bash
# 具名卷, 不存在会自动创建
docker run -d -v mysql_data:/var/lib/mysql mysql:5.7

# 绑定挂载
docker run -d -v /mnt/nginx/conf.d:/etc/nginx/conf.d nginx

# 只读挂载, 容器内无法修改
docker run -d -v /mnt/nginx/nginx.conf:/etc/nginx/nginx.conf:ro nginx

# --mount 写法更啰嗦但更明确
docker run -d --mount type=volume,src=mysql_data,dst=/var/lib/mysql mysql:5.7
docker run -d --mount type=bind,src=/mnt/nginx/conf.d,dst=/etc/nginx/conf.d,readonly nginx

```

:::tip
`-v` 的源路径以 `/`、`./`、`../` 开头就是绑定挂载(用的是宿主机路径), 其余情况(像 `data`)才是具名卷. 用 `-v data:/xxx` 和 `-v ./data:/xxx` 行为完全不同, 别写错.
:::

### 数据卷常用命令

```bash
# 查看所有数据卷
docker volume ls

# 创建数据卷
docker volume create mysql_data

# 查看详情, 可以拿到它在宿主机上的真实路径
docker volume inspect mysql_data

# 删除数据卷(没有容器在使用才能删)
docker volume rm mysql_data

# 删除所有没有被容器使用的数据卷
docker volume prune

```

:::warning
`docker volume prune` 会删掉没有被容器引用的卷. 如果卷里是你唯一一份数据库数据, 删了就找不回来. 执行前先 `docker volume ls` 确认.
:::

### 备份与恢复数据卷

```bash
# 备份: 起一个临时容器, 把卷打包到当前目录
docker run --rm \
  -v mysql_data:/data \
  -v ${PWD}:/backup \
  alpine tar czf /backup/mysql_data.tar.gz -C /data .

# 恢复: 把压缩包解回卷里
docker run --rm \
  -v mysql_data:/data \
  -v ${PWD}:/backup \
  alpine tar xzf /backup/mysql_data.tar.gz -C /data

```

## 网络(Network)管理

### 默认的三种网络

| 网络 | 说明 |
| --- | --- |
| `bridge` | 默认网络, 容器要通过 `-p` 映射端口才能被外部访问; 默认 bridge 上容器之间只能用 IP 互访 |
| `host` | 容器直接使用宿主机网络, 不需要 `-p`, 端口直接占用宿主机端口(Linux) |
| `none` | 不配置网络, 容器完全隔离 |

### 常用命令

```bash
# 查看网络列表
docker network ls

# 创建自定义网络
docker network create my_network

# 查看网络详情(子网、网关、已接入的容器)
docker network inspect my_network

# 把运行中的容器接入 / 断开网络
docker network connect my_network my_container
docker network disconnect my_network my_container

# 删除网络(有容器在用会失败)
docker network rm my_network

# 清理没有被使用的网络
docker network prune

```

### 为什么推荐自定义网络

```bash
# 1. 创建网络
docker network create blog_network

# 2. 两个容器加入同一网络
docker run -d --name mysql --network blog_network mysql:5.7
docker run -d --name app --network blog_network -p 3000:3000 my_image:1.0

# 3. 在 app 容器内直接用容器名访问 mysql
docker exec -it app ping mysql

```

:::tip
自定义网络里 Docker 内置了 DNS, 容器名就是域名. 所以代码里连数据库写 `mysql:3306` 就行, 不用关心 IP 变化. 这也是 `Docker Compose` 中服务之间互相访问的基础.
:::

## Dockerfile 进阶补充

### `CMD` 与 `ENTRYPOINT` 的区别

| 指令 | 作用 | 是否容易被覆盖 |
| --- | --- | --- |
| `CMD` | 容器的默认命令 / 默认参数 | `docker run 镜像 命令` 会直接覆盖它 |
| `ENTRYPOINT` | 容器的入口程序, 相当于固定"这个镜像是干什么的" | 需要 `--entrypoint` 才能覆盖 |

```Dockerfile
# 常见组合: ENTRYPOINT 固定程序, CMD 提供默认参数
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]

# 运行时追加的参数会替换掉 CMD 部分
# docker run my_nginx -t
```

### 其它常用指令

```Dockerfile
# 设置环境变量, 容器运行时可见
ENV NODE_ENV=production

# 构建参数, 只在构建阶段可见, 通过 --build-arg 传入
ARG NODE_VERSION=16
FROM node:${NODE_VERSION}

# 声明数据卷(只是声明, 不会自动创建挂载, 主要用于文档说明)
VOLUME ["/data"]

# 指定运行用户, 生产环境不要用 root
USER node

# 元信息
LABEL maintainer="maintainer@example.com"

# 健康检查: 每 30 秒检查一次, 连续 3 次失败标记为 unhealthy
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD curl -f http://localhost:8000/health || exit 1
```

### `.dockerignore`

构建时并不是所有文件都需要发送给 `Docker daemon`. 在项目根目录放一个 `.dockerignore`, 可以显著加快构建, 并避免把敏感文件打进镜像:

```
node_modules
.git
.env
dist
*.log
```

### 多阶段构建

一个 `Dockerfile` 里分多个阶段, 只把最终需要的产物复制到运行镜像, 体积能小一个数量级:

```Dockerfile
# 阶段一: 构建
FROM node:16 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

# 阶段二: 运行, 只带走构建产物和运行依赖
FROM node:16-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["node", "./dist/index.js"]
```

```bash
# 只构建到某个阶段, 常用于调试构建失败
docker build --target builder -t my_image:debug .

```

### 构建缓存

```bash
# 不使用缓存, 从头构建
docker build --no-cache -t my_image:1.0 .

# 指定 Dockerfile 路径, 注意最后的 . 是构建上下文, 不是 Dockerfile 所在目录
docker build -f ./docker/Dockerfile -t my_image:1.0 .

# 传入构建参数
docker build --build-arg NODE_VERSION=18 -t my_image:1.0 .

```

:::tip
`COPY package.json` + `RUN npm install` 要放在 `COPY . .` 之前. 这样只改业务代码时依赖层还能命中缓存; 顺序反过来, 每次改一行代码都要重新装依赖.
:::

## 磁盘占用与清理

```bash
# 查看镜像 / 容器 / 数据卷 / 构建缓存各占多少空间
docker system df

# 详细列出每一项
docker system df -v

# 清理已停止的容器、悬空镜像、未使用的网络和构建缓存
docker system prune

# 连同未被容器使用的镜像一起清理(危险)
docker system prune -a

# 分类清理
docker container prune    # 已停止的容器
docker image prune        # 悬空镜像 <none>:<none>
docker image prune -a     # 所有没被容器使用的镜像
docker volume prune       # 未使用的数据卷
docker network prune      # 未使用的网络
docker builder prune      # 构建缓存

```

:::warning
`docker system prune -a`、`docker volume prune` 属于删了就回不来的操作. 执行前先 `docker system df -v` 看清对象. 有数据库卷的机器上, 不要顺手加 `--volumes`.
:::

## 常见问题排查

### 端口被占用: `port is already allocated`

```bash
# 看是谁占用了 8080
lsof -i:8080
# or
netstat -tunlp | grep 8080

# 查哪个容器映射了这个端口
docker ps --filter "publish=8080"

# 换一个宿主机端口即可, 容器内端口不用动
docker run -d -p 8081:80 nginx

```

### 磁盘满了: `no space left on device`

```bash
# 先看空间都被什么占了
docker system df -v

# 再清理
docker system prune -a

```

如果清理后仍然没空间, 重点检查容器日志 `/var/lib/docker/containers/*/*-json.log`, 并给容器加上 `--log-opt max-size`.

### 容器启动后立刻退出

```bash
# 1. 看状态和退出码
docker ps -a

# 2. 看日志, 大多数答案在这里
docker logs 容器名

# 3. 以前台交互方式跑一次, 直接看输出
docker run -it --rm my_image:1.0 /bin/sh

```

常见原因: 主进程在前台执行完了、配置文件路径写错、连不上数据库、内存不足被 OOM Kill(可以用 `docker inspect 容器名 | grep -i oom` 确认).

### 容器内无法联网 / DNS 解析失败

```bash
# 在容器里测网络
docker exec -it my_container ping -c 1 8.8.8.8
docker exec -it my_container cat /etc/resolv.conf

# 指定 DNS 启动容器
docker run -d --dns 114.114.114.114 nginx

```

宿主机能上网、容器不行, 一般是宿主机 DNS 或防火墙 / 代理配置导致.

### 时间差 8 小时

```bash
docker run -d -e TZ=Asia/Shanghai my_image:1.0
```

`TZ` 不生效说明镜像里没有时区数据, 挂载宿主机的时区文件即可:

```bash
docker run -d -v /etc/localtime:/etc/localtime:ro -e TZ=Asia/Shanghai my_image:1.0

```

### 挂载目录权限不足: `Permission denied`

容器内进程的 UID 和宿主机文件属主对不上时会出现. 两种解法:

```bash
# 1. 启动时指定用户(让容器用当前用户身份写文件)
docker run -d --user $(id -u):$(id -g) -v ${PWD}/data:/data my_image:1.0

# 2. 直接调整宿主机目录属主
chown -R 1000:1000 /mnt/data

```

### 拉取镜像很慢 / 超时

在 `/etc/docker/daemon.json` 中配置镜像加速器:

```json
{
  "registry-mirrors": ["https://你的加速器地址"]
}
```

```bash
# 改 daemon.json 不需要 daemon-reload, 直接重启 docker 即可
systemctl restart docker

# 验证是否生效
docker info | grep -A 5 "Registry Mirrors"

```

### 删除镜像报 `image is being referenced`

说明还有容器(包括已停止的)在用这个镜像. 先把容器清掉:

```bash
# 找到使用该镜像的容器
docker ps -a --filter ancestor=nginx

# 停掉并删除, 再删镜像
docker stop 容器ID
docker rm 容器ID
docker rmi nginx

```

## Docker Compose

单机跑一两个容器用 `docker run` 就够, 但一旦服务变多(应用 + 数据库 + 缓存 + Nginx), 命令会又长又难维护. `Docker Compose` 用一个 YAML 文件描述整套服务, 一条命令就能启动 / 停止全部.

完整用法见教程: [Docker Compose 使用教程](./docker-compose.md)
