# AI 语音唤醒测试系统

当前交付阶段：**M1–M6**（数据库、协议导入、比对引擎、用例/上报服务、汇总统计、H5 上传、CSV 导出）。数据库为 **MySQL**（mysql2 驱动）。

## 目录

```text
voice-wakeup-test/
├── src/
│   ├── app.js                 # Express 应用组装（路由/鉴权/错误处理）
│   ├── server.js              # 启动入口（连接池 + 定时任务 + 优雅退出）
│   ├── config/index.js        # 环境配置（.env）
│   ├── logger.js              # winston 日志
│   ├── db/
│   │   ├── index.js           # mysql2 连接池 + 事务助手
│   │   └── repos/             # 各表 SQL 访问层
│   ├── middleware/auth.js     # 终端 Bearer(API Key) / 管理端 JWT 鉴权
│   ├── routes/                # protocols/commands/voices/test-cases/records/uploads/export/statistics/auth
│   ├── services/
│   │   ├── compareEngine.js   # L1/L2/L3 比对引擎（默认 combo D1 D1/D0 D0 + LRC，兼容 5A/A5 + CRC16）
│   │   ├── protocolImporter.js
│   │   ├── protocolService.js # 协议/指令导入入库
│   │   ├── voiceService.js
│   │   ├── caseService.js     # 用例生成、任务领取、超时回收
│   │   ├── recordService.js   # 上报接收（幂等 + 事务 + 触发汇总）
│   │   ├── summaryService.js  # 用例完成汇总
│   │   ├── statisticsService.js
│   │   ├── uploadService.js   # H5 上传编排（自动 + 重试 + 手动重传）
│   │   ├── h5Uploader.js      # 通用 HTTP 上传适配器（配置化）
│   │   ├── csvExporter.js     # 流式 CSV（UTF-8 BOM）
│   │   ├── cryptoUtil.js      # AES-256-GCM（H5 凭据加密）
│   │   └── retentionService.js # 数据保留清理（Q-08：30 天）
│   └── jobs/retryJobs.js      # node-cron：上传重试 + 用例超时回收 + 数据保留清理
├── scripts/
│   ├── init-db.sql            # MySQL 建表 + 种子数据（M1）
│   ├── init-db.js             # MySQL 初始化执行器（npm run init-db）
│   ├── import-protocol.js     # 协议规则导入 CLI（M2）
│   ├── seed-demo.js           # 演示数据：导入协议 + 生成用例
│   └── sample-rules.json
├── public/                    # 管理端前端（登录/统计/用例/测试执行/记录/报告/上传/配置）
├── test/                      # 12 个测试文件（node:test）
└── .env.example
```

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 配置环境变量（默认 root 空密码连本机 MySQL 3306）
copy .env.example .env

# 3. 初始化数据库（建库 VoiceWakeupTest + 种子数据）
npm run init-db

# 4. 导入示例协议 + 生成演示用例
npm run seed

# 5. 启动服务
npm start

# 6. 运行单元测试（无需数据库）
npm test

# 7. 端到端自检（需要先 init-db + seed，真实 MySQL 全流程）
node scripts/e2e-mysql.js
```

## 鉴权说明

- 管理端：`POST /api/auth/login` 换取 JWT，之后请求头带 `Authorization: Bearer <token>`；默认账号 `123456` / `123456`（通过 `.env` 的 ADMIN_USER / ADMIN_PASSWORD 修改）；
- 终端：`Authorization: Bearer <API Key>`，库中只存 SHA-256 哈希。种子设备：
  - `SOFA-01` → `dev-key-sofa-01`
  - `SOFA-02` → `dev-key-sofa-02`

## 核心流程（一次完整测试）

1. `POST /api/protocols/import` 导入协议规则（或 `npm run seed`）；
2. `POST /api/test-cases` 按 `commandIds × voiceIds` 批量生成用例（默认每个用例 5 次）；
3. 终端 `GET /api/test-cases/next` 领取任务（协议、音色、第 N 次）；
4. 真机操作完成后 `POST /api/records` 上报（`requestId` 幂等，断网重传不重复计数）；
5. 后端事务内完成 L1/L2/L3 协议比对（L3 默认 combo D1 D1/D0 D0 帧 + LRC）+ 入库 + 进度更新；凑满 5 次自动 DONE 并生成汇总；
6. 事务提交后异步上传云端 H5（失败自动指数退避重试，可手动重传）；
7. `GET /api/records/export.csv` 导出 UTF-8 BOM 测试台账；`GET /api/statistics` 查看统计；超期测试记录按保留周期（默认 30 天）每日自动清理。

## 接口清单

| 接口 | 方法 | 说明 | 鉴权 |
| --- | --- | --- | --- |
| `/api/auth/login` | POST | 管理端登录 | 无 |
| `/api/health` | GET | 健康检查 | 无 |
| `/api/protocols` | GET | 协议列表 | 管理端 |
| `/api/protocols/import` | POST | 协议规则 JSON 导入 | 管理端 |
| `/api/commands` | GET/POST | 指令规则查询/新增 | 管理端 |
| `/api/voices` | GET/POST | 音色管理 | 管理端 |
| `/api/test-cases` | GET/POST | 用例列表/批量生成 | 管理端 |
| `/api/test-cases/next` | GET | 终端领取任务 | 终端 |
| `/api/test-cases/:id` | GET | 用例详情（含进度/汇总/最近记录） | 管理端 |
| `/api/test-cases/:id/expected-frame` | GET | 按模版规则生成测试数据（期望帧 + 下发 JSON 样例） | 管理端 |
| `/api/records` | POST | 终端自动上报（幂等） | 终端 |
| `/api/records` | GET | 记录多条件查询 | 管理端 |
| `/api/records/:id` | GET | 记录详情（含比对差异明细） | 管理端 |
| `/api/records/:id/upload` | POST | 单条 H5 重传 | 管理端 |
| `/api/records/export.csv` | GET | CSV 导出（UTF-8 BOM） | 管理端 |
| `/api/uploads` | GET | 上传状态列表 | 管理端 |
| `/api/uploads/batch` | POST | 批量重传 FAILED 记录 | 管理端 |
| `/api/upload-targets` | GET/POST/PATCH | H5 平台配置（凭据加密存储） | 管理端 |
| `/api/statistics` | GET | 按协议/音色统计（支持时间范围） | 管理端 |

## 里程碑状态

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| M1 | 数据库建表 + 种子数据（MySQL） | ✅ |
| M2 | 协议导入 + 比对引擎 + 单测 | ✅ |
| M3 | 用例生成 + 上报接口（鉴权/幂等） | ✅ |
| M4 | 完成汇总 + 统计 | ✅ |
| M5 | H5 上传适配 + 重试/手动重传 | ✅ |
| M6 | CSV 流式导出（UTF-8 BOM）+ 数据保留清理（30 天） | ✅ |
| M7 | 终端缓存重传联调 + 真机全流程 | 待联调 |
| M8 | 上线验收 | 待进行 |

## 已知占位与待确认事项

- `sample-rules.json` 的 L1 字段名（`feature`/`action`）为占位，真实下发 JSON 样例到位后校准；
- 帧格式已确认（Q-01）：默认 combo（D1 D1/D0 D0 + LRC）帧，5A/A5 + CRC16 保留为兼容格式；
- 设备帧已确认（Q-06）：由测试终端抓包提供，后端按实际帧比对；
- 比对范围已确认（Q-07）：包含基础协议（配网、网络状态等），示例规则已补充；
- 数据保留已确认（Q-08）：30 天，通过 `RETENTION_DAYS` / `RETENTION_CRON` 配置，每日自动清理；
- 上报通道（Q-05）：默认 HTTP 直连，WebSocket 预留待确认；
- H5 平台对接文档缺失，上传器按通用 HTTP POST JSON 实现，地址/鉴权/字段映射通过 `/api/upload-targets` 配置；
- Q-02/Q-03/Q-04 仍待确认：真实下发 JSON 样例、H5 对接文档、音色清单来源。
