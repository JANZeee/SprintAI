#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1
base="http://127.0.0.1:8765"
work="$PWD/../../work"
runtime="$work/venv"
function sprintai_ready {
    curl -sSf --noproxy '*' -m 1 "$base/api/ping" 2>/dev/null | grep -q '"service":"SprintAI"'
}
function sprintai_open {
    if ! curl -sSf --noproxy '*' -m 5 "$base/api/status" 2>/dev/null | grep -q '"briefVersion":2'; then
      echo "当前会话保留旧版后端。结束使用后重新启动可加载新版后台，临时密钥需要重新填写。"
    fi
    echo "分析工作台已就绪  $base"
    if [[ "${1:-}" != "--no-open" ]]; then /usr/bin/open "$base/"; fi
}
if sprintai_ready; then sprintai_open "$@"; exit 0; fi
if ! command -v python3.12 >/dev/null || ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
  echo '请先安装 Python 3.12 和 FFmpeg，详见使用说明。'
  exit 1
fi
mkdir -p "$work"
if [[ ! -x "$runtime/bin/python" ]] || ! "$runtime/bin/python" -c 'import fastapi,cv2,scipy,onnxruntime,uvicorn,multipart,tokenizers' 2>/dev/null; then
    echo '正在准备隔离的 Python 环境，首次安装需要联网。'
    python3.12 -m venv "$runtime" && "$runtime/bin/python" -m pip install -r requirements.txt || exit 1
fi
echo "正在启动 SprintAI…"
"$runtime/bin/python" - "$work" <<'PY'
import os, subprocess, sys
from pathlib import Path
work=Path(sys.argv[1])
with (work/'sprintai.log').open('ab') as log:
    proc=subprocess.Popen([sys.executable,'-u','app.py'],start_new_session=True,
                          stdout=log,stderr=log,stdin=subprocess.DEVNULL)
(work/'sprintai.pid').write_text(str(proc.pid))
PY
for i in {1..90}; do
    if sprintai_ready; then sprintai_open "$@"; exit 0; fi
    sleep .4
done
echo '没有检测到本机服务，请确认 8765 端口可用。'
tail -n 12 "$work/sprintai.log"
exit 1
