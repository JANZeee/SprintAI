#!/bin/zsh
cd -- "${0:A:h}" || exit 1
pidfile="../../work/sprintai-qwen4.pid"
if [[ -f "$pidfile" ]]; then
    server=$(cat "$pidfile")
    if [[ "$server" == <-> ]] && /bin/ps -p "$server" -o command= | grep -q -F '/qwen4-local-test/runtime/llama-b12973/llama-server' && /usr/sbin/lsof -nP -a -p "$server" -iTCP:18087 -sTCP:LISTEN | grep -q -F '127.0.0.1:18087'; then
        kill -TERM "$server"
        echo '已请求停止由 SprintAI 启动的 Qwen4 服务。'
        exit 0
    fi
fi
echo '未找到由 SprintAI 启动的 Qwen4 服务，其他服务保持原状。'
