# SprintAI · 短跑动作复盘

在浏览器里导入侧面跑步视频，用本机 CPU 做人体检测和姿态估计。逐帧检查触地与离地，查看关节角曲线，对齐两趟跑步的骨架，生成带关键帧的教练报告。

仓库不包含运动员视频、历史记录、模型权重或 API 密钥。首次使用需自行导入有权使用的视频。动捕、回放和对比可独立于语言模型运行。

## 安装与启动

以下命令适用于 macOS 和 Linux 的终端。在项目根目录下使用 Python 3.12，并确保系统命令 `ffmpeg` 和 `ffprobe` 可用。视频转码需要支持 H.264 的 FFmpeg。

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/prepare_models.py
python scripts/prepare_models.py --check
python semantic.py
python -m uvicorn app:app --host 127.0.0.1 --port 8765
```

打开 [本机工作台](http://127.0.0.1:8765/)。要停止服务，在终端按 Ctrl+C。下次启动只需重新激活虚拟环境并执行最后一条命令。

- 首次准备模型需要联网，安装后约占 202 MiB。脚本会核对每个文件的 SHA-256，对 OpenMMLab 压缩包额外校验后再读取其中的模型。已有匹配文件会跳过。下载中断可重跑同一命令。
- 只用动捕可执行 `python scripts/prepare_models.py --only pose`，跳过 `python semantic.py`。此时知识库使用关键词检索。之后可通过 `--only e5` 补齐检索模型，执行 `python semantic.py` 生成向量并重启服务。
- `--check` 只做离线检查。上游地址、固定版本和哈希见 [模型准备脚本](scripts/prepare_models.py) 和 [模型说明](models/README.md)。旧版离线分发说明里提到的预装权重不包含在仓库内。

完整说明见[操作手册](使用说明.md)，含数据边界、知识库来源、对比和导出操作。

## 第一次复盘

1. 导入一段单人侧拍、全身入画、能看清鞋底的视频，选择与片段对应的跑段。优先用原片，叠过骨架的导出视频可能干扰再次识别。
2. 检查左右脚标记。暂停在鞋底首次接触跑道和刚完全离地的画面，必要时手动调整事件。
3. 有可靠采样率时再确认计时。分段均速还需要标定距离和用时。慢放视频的播放帧率可能与真实采样率不同。
4. 对比两趟时先对齐同侧脚的同一动作时刻。髋角还受上身姿势影响，左右角度差本身不能说明哪条腿需要纠正。

参阅[测量定义](metrics.md)、[双视频对齐原理](对齐原理.md)和[本地知识库](library/README.md)。

## 可选的 AI 教练

| 选项 | 运行条件 |
| --- | --- |
| Qwen4 | 另行准备 llama.cpp 服务。默认地址为 `http://127.0.0.1:18087`，模型标识须匹配 [llama_service.py](llama_service.py) 中的 `MODEL`。 |
| Ollama | 独立启动本机 Ollama，模型名称和地址见 [coach.py](coach.py)。 |
| OpenAI | 在教练设置中输入自己的密钥。密钥只保留在服务进程内，重启后重新设置。 |

选择云端教练并提交问题时，会向服务商发送问题、选取的测量摘要和相关资料片段。视频和完整关键点序列留在本机。问题中请避免填写姓名、联系方式和凭据。分析记录及教练问答保存在 `data/`，分享报告前请检查其中的个人信息。

## 验证安装

无需训练视频即可运行服务测试。测试会在临时目录创建合成姿态数据和纯色视频。完整 Python 测试还要求 E5 和由 `python semantic.py` 生成的向量缓存。前端测试使用 Node.js 内置的测试运行器。

```sh
python -m unittest discover -s tests -p 'test_app.py'
python -m unittest discover -s tests
node --test tests/*.test.cjs
```

## 资料与许可

模型、原文和第三方组件各自保留原有使用条件。书刊库包含限非商业使用的教材节选，详见[各资料的来源、许可与修改说明](library/README.md)。另见 [E5 许可证](models/e5/LICENSE) 和 [Lucide 许可证](static/lucide-LICENSE.txt)。
