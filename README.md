# SprintAI · 短跑动作复盘

导入一段侧面跑步视频，工作台会在本机识别动作并自动生成一份总评。先看跑动中最值得练的一点，再分别检查摆臂、落脚、躯干和换腿，按教练给的练习和复测办法试一趟。再同步看原片和纯骨架，用关节曲线与步态事件核对。也可以对齐两段录像、叠加骨架或保存 PDF 报告。

## 打开工作台

已安装好依赖和模型的 Mac，双击 `启动 SprintAI 新版.command`，打开[新版工作台](http://127.0.0.1:8766/)。新版使用 8766 端口，保留原来的 8765 服务。两个端口共用训练记录，请避免同时修改同一条记录。关闭新版用 `停止 SprintAI 新版.command`。

从源码安装时，先备好 Python 3.12、支持 H.264 的 FFmpeg 和 ffprobe。仓库不含视频、运行记录、模型权重和密钥。在项目根目录执行以下命令，适用于 macOS 和 Linux。

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python scripts/prepare_models.py
python scripts/prepare_models.py --check
python semantic.py
python -m uvicorn app:app --host 127.0.0.1 --port 8766
```

首次下载模型需联网，脚本会核对文件哈希。只做动捕可用 `python scripts/prepare_models.py --only pose`，跳过向量生成，书刊库仍可按关键词检索。之后用 `--only e5` 补齐检索模型，运行 `python semantic.py` 并重启服务。终端启动后按 Ctrl+C 停止。下次只需激活环境并执行最后一条命令。

## 第一次复盘

1. **导入视频**。选单人、全身入画、能看清鞋底的侧拍原片，选好跑段。已有记录从「训练记录」打开，手动生成或更新分析。
2. **读总评，核对关键帧**。动捕完成后先显示本机结果。默认优先选可用的 Qwen4，其次是 Ollama，两者均不可用时保留规则分析。看不清动作或模型回复未通过检查时，以本机观察和限制提示为准。
3. **核对计时**。检查触地和离地标记，再确认真实采样率。要看区间均速，还需标定实际距离及用时。可手填同一区间的实测用时。校正后更新分析。
4. **导出报告**。四项报告首页是动作观察、提示、练习和复测方法，第二页是关键帧、角度曲线和依据。聊天问答不进入正文。打印时选择存储为 PDF。比较两趟时，先对齐同侧脚的同类事件，再看骨架和曲线。

## 模型与检索

- 自动分析默认在本机运行。可另行启动 [Qwen4 的 llama.cpp 服务](llama_service.py) 或 [Ollama](coach.py)。没有语言模型也能做动捕、对比和规则复核。
- 如需 OpenAI，在教练设置中配置密钥，导入视频或更新分析时选择一个云端模型。默认只发送文字。另行勾选看图后，最多附一张含四组同帧裁剪原图与纯骨架的拼图。云端调用可能产生费用。
- [本地书刊库](library/README.md)含 46 篇论文全文、4 本书的章节节选、1,787 个原文片段和 92 条中文书刊笔记。另有 12 条[测量与复核笔记](knowledge/README.md)。可单独开启 Europe PMC 联网检索，为当次总评补充论文摘要。

详见[使用说明](使用说明.md)、[测量定义](metrics.md)、[双视频对齐原理](对齐原理.md)与[模型说明](models/README.md)。

## 验证安装

完整测试需要模型和向量缓存，前端测试使用 Node.js 内置测试运行器。

```sh
python -m unittest discover -s tests
python tests/assess_rag.py
node --test tests/*.test.cjs
```

## 资料与许可

模型、书刊和第三方组件各有使用条件。书刊库含限非商业使用的教材节选，详见[来源、许可与修改说明](library/README.md)、[E5 许可证](models/e5/LICENSE)和 [Lucide 许可证](static/lucide-LICENSE.txt)。
