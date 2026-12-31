# 这些文件是副本，不是真源

本目录下的部署文件全部**复制自后端仓 `ragent-service`**，为的是让快速开始文档
自成一体（照着走的人不必先拿到后端仓的访问权）。

真源在那边，这里的是某一时刻的快照：

| 这里 | 真源（ragent-service） |
|---|---|
| `schema.sql` | `docker/db/schema.sql` |
| `seed.sql` | `docker/db/seed.sql` |
| `env.example` | `env.example` |
| `backend-docker/docker-compose*.yml` | `docker/docker-compose*.yml` |
| `backend-docker/skill-runner/*.Dockerfile` | `docker/skill-runner/*.Dockerfile` |

`backend-docker/docker-compose.windows.yml` 是**例外**：真源没有这个文件，
它只为这份文档而写。

## SQL 同步

`schema.sql` 和 `seed.sql` 以 2026-12-24 的后端 `dev` 提交 `224a6f2` 为基准。2026-12-25 两仓同步移除了 `seed.sql` 中的 Skill 分类，改由后端启动时补齐。其余文件沿用下方记录。

2026-12-31 同步了后端 Skill 列表功能分支的 `schema.sql`，新增按用户和工作区区分的技能收藏表、绑定关系与调用统计索引，并为旧库补齐调用记录的工作区字段。本次未修改 `seed.sql`。

在本仓根目录执行以下命令。后端仓库默认位于同级目录，可通过 `RAGENT_SERVICE_DIR` 指定。

```bash
git -C "${RAGENT_SERVICE_DIR:-../ragent-service}" fetch origin dev:refs/remotes/origin/dev
bash scripts/sync-quickstart-sql.sh --check
# 有差异时，核对上游变更适合公开后再同步
bash scripts/sync-quickstart-sql.sh --write
git diff -- docs/assets/quickStart/schema.sql docs/assets/quickStart/seed.sql
```

检查仅使用本地已抓取的 `origin/dev`，任一文件不同即返回非零。写入后更新上方 SQL 版本记录。

## 其他文件上次同步

**`ragent-service` dev @ `6f9e363`（2026-09-03）**

改后端不会自动更新这里，也不会有任何报错。上一次就漂了：文档写于 2026-09-03，
到 09-04 时 `general.Dockerfile` 的 Node 版本和 `docs.Dockerfile` 的 PDF 工具链
都已经变过，而副本毫无察觉。**照着旧副本搭出来的环境跟实际的不一样，且看不出来。**

## 怎么刷新其他文件

在两个仓都 clone 好的机器上：

```bash
S=/path/to/ragent-service
Q=docs/assets/quickStart
(cd "$S" && git show dev:env.example)           > "$Q/env.example"
for f in docker-compose.yml docker-compose.dev.yml docker-compose.prod.yml docker-compose.gpu.yml; do
  (cd "$S" && git show "dev:docker/$f") > "$Q/backend-docker/$f"
done
for f in basic docs general; do
  (cd "$S" && git show "dev:docker/skill-runner/$f.Dockerfile") > "$Q/backend-docker/skill-runner/$f.Dockerfile"
done
```

以 **`dev`** 为基准，不要用本地工作区——未合并的改动会把还没上线的结构写进公开文档。
（这一条踩过：`created_by` 那次差点把未发布的 schema 同步进来。）

刷新后把上面的「上次同步」改成新的 commit。
