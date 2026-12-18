#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
base="http://127.0.0.1:18087"
runtime="${SPRINTAI_QWEN_DIR:-$PWD/../../work/qwen4-local-test}"
if [[ -z "${SPRINTAI_QWEN_DIR:-}" && ! -d "$runtime" ]]; then
    candidates=("$HOME"/Documents/Codex/*/*/work/qwen4-local-test(N/))
    if (( ${#candidates} == 1 )); then runtime="${candidates[1]}"; fi
fi
if curl --noproxy '*' -s -o /dev/null --max-time 2 "$base/health"; then
  echo "18087 端口已有服务。请在 SprintAI 教练设置中查看状态。"
  exit 0
fi
mkdir -p ../../work
python3.12 - "$runtime" <<'PY'
from pathlib import Path
import sys,subprocess
root=Path(sys.argv[1])
binary=root/'runtime/llama-b12973/llama-server'
model=root/'Qwen4-35B-A3B-Uncensored-AD-IQ2_XXS.gguf'
if not model.is_file() or not binary.is_file():
    raise SystemExit("请核对本机原有 Qwen4 目录和模型文件。")
params=[str(binary),'-m',str(model),'--alias','qwen4-35b-a3b-uncensored','--host','127.0.0.1','--port','18087',
        '--offline','-ngl','0','--load-mode','mmap','--lazy-mode','on','--no-warmup','--jinja','--no-mmproj','--reasoning','off',
        '-t','6','-tb','6','-b','128','-ub','128','-c','16384','-np','1','--sleep-idle-seconds','300',
        '--no-agent','--no-ui-mcp-proxy','--fit','off']
with open('../../work/sprintai-qwen4.log','ab') as logfile:
    proc=subprocess.Popen(params,stdin=subprocess.DEVNULL,stdout=logfile,stderr=logfile,start_new_session=True,cwd=root)
Path('../../work/sprintai-qwen4.pid').write_text(str(proc.pid))
PY
if [[ $? != 0 ]]; then exit 1; fi
echo "正在加载本机 Qwen4…"
for i in {1..120}; do
    if curl --noproxy '*' -fsS --max-time 2 "$base/health" 2>/dev/null | grep -q 'ok';then
        echo "Qwen4 本机服务已就绪  $base"
        exit 0
    fi
    sleep 1
done
echo "服务尚未就绪，请检查工作目录中的 sprintai-qwen4.log。"
exit 1
